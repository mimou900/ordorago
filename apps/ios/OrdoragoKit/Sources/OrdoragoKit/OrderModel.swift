import Foundation
import Observation

/// How long the App Clip trusts silence. The same values as the customer page.
public struct OrderTiming: Sendable {
  /// The server sends the current state at once: nothing by then means the stream is held back.
  public var firstEvent: Duration = .seconds(6)
  /// The server pings every 25 s: silence this long means the stream is stuck.
  public var stale: Duration = .seconds(40)
  /// While the stream can't be trusted, the status is checked this often.
  public var check: Duration = .seconds(5)
  /// After a refused or failed check, wait longer.
  public var checkAfterFailure: Duration = .seconds(15)
  /// Before reconnecting a dropped stream.
  public var reconnect: Duration = .seconds(3)
  /// A chosen star is sent after this pause, so moving through the stars sends one.
  public var ratingDebounce: Duration = .milliseconds(400)
  /// Between tries to open a scanned order on a weak signal.
  public var ticketRetry: Duration = .seconds(1)
  /// While a scan has no order yet, the server is asked this often.
  public var scanCheck: Duration = .seconds(3)
  /// The App Clip comes back to its last counter a moment before iOS delivers a new link:
  /// starting a scan at once would take an order for nobody.
  public var linkGrace: Duration = .milliseconds(600)
  public init() {}
}

/// Why a number was refused, for the connect screen's message.
public enum ConnectProblem: Sendable, Equatable {
  case empty, format, rateLimited, busy, paused, expired, generic
}

/// The private star rating on the collected screen: being sent, sent, or refused.
public enum RatingState: Sendable, Equatable {
  case idle, saving, saved, error
}

/// The App Clip's state for one counter: which screen, the order it follows, and its live
/// connection. Rule 9: coming back to the foreground reads the status first, then reconnects.
/// Decision 35: the stream alone is never trusted; when it goes quiet the status is checked.
@MainActor
@Observable
public final class OrderModel {
  public let code: String
  public private(set) var branch: Branch?
  public private(set) var screen: OrderScreen = .loading
  public private(set) var number: String?
  public private(set) var pickupText: String?
  public private(set) var reconnecting = false
  public private(set) var sending = false
  public private(set) var connectProblem: ConnectProblem?
  public private(set) var comingFailed = false
  /// Their yes or their pick didn't reach the server; it can be tapped again.
  public private(set) var answerFailed = false
  public private(set) var token: String?
  /// The order card's state and the time the order was placed, for the Live Activity.
  public private(set) var card: OrderCardState?
  public private(set) var since: Date?
  /// The customer's star rating (1-5) once chosen or known from the server.
  public private(set) var rating: Int?
  public private(set) var ratingState: RatingState = .idle

  @ObservationIgnored private let service: any OrderService
  @ObservationIgnored private let tokens: any TokenStore
  @ObservationIgnored private let timing: OrderTiming
  @ObservationIgnored private let places: (any PlaceFinder)?
  /// The scan being settled, and the last one of this visit: a number typed later goes
  /// through it (decision 72).
  @ObservationIgnored private var scanID: String?
  @ObservationIgnored private var lastScan: String?
  /// The number they typed that the counter hasn't added yet.
  @ObservationIgnored private var wanted: String?
  /// Bumped for each question about a scan, so a late answer changes nothing.
  @ObservationIgnored private var scanGeneration = 0
  /// They left before the scan had its first answer: it starts again when they come back.
  @ObservationIgnored private var restartScan = false
  /// A scan of the printed code is starting: nothing shown from it yet.
  @ObservationIgnored private var scanStarting = false
  @ObservationIgnored private var streamTask: Task<Void, Never>?
  @ObservationIgnored private var watchdog: Task<Void, Never>?
  @ObservationIgnored private var checker: Task<Void, Never>?
  /// Bumped whenever the stream is replaced, so late work of an old one is ignored.
  @ObservationIgnored private var generation = 0
  @ObservationIgnored private var ratingTask: Task<Void, Never>?
  /// Bumped for each star chosen, so only the latest one's answer counts.
  @ObservationIgnored private var ratingGeneration = 0

  public init(
    code: String, service: any OrderService, tokens: any TokenStore,
    places: (any PlaceFinder)? = nil, timing: OrderTiming = OrderTiming()
  ) {
    self.code = code
    self.service = service
    self.tokens = tokens
    self.places = places
    self.timing = timing
  }

  /// After collecting: the Google review link and the restaurant's pages, or the stars.
  public var invitation: Invitation { Invitation(branch?.links) }

  private var following: Bool { token != nil && !screen.isFinal && !screen.isBeforeOrder }

  /// Opens the counter: its details, then the scanned order (`ticket`, from an order QR
  /// screen, or `number`, from a numbered paper ticket), the saved order, the order the
  /// printed code finds (decision 63), or the number screen.
  public func start(ticket: String? = nil, number: String? = nil, scanned: Bool = false) async {
    do {
      let branch = try await service.branch(code: code)
      self.branch = branch
      pickupText = branch.pickupText
    } catch APIError.notFound {
      screen = .notFound
      return
    } catch {
      screen = .unavailable
      return
    }
    if let ticket, await open(ticket: ticket) { return }
    if let number {
      await connect(number: number)
      if screen == .loading { screen = .connect }
      return
    }
    token = tokens.load(code: code)
    guard token != nil else {
      if branch?.scan == true {
        scanStarting = true
        let current = scanGeneration
        if !scanned { try? await Task.sleep(for: timing.linkGrace) }
        // They left meanwhile: `resume` starts it, so one visit takes one order
        if !Task.isCancelled, current == scanGeneration { await startScan() }
      } else {
        screen = .connect
      }
      return
    }
    await resume()
    // Scanned again with the last order over: they are here for a new one
    // (not from an order's own old code: that is no scan of the printed one)
    if ticket == nil, scanned, token == nil || screen.isFinal || screen == .collected {
      await newOrder()
    }
  }

  // MARK: The one printed code (decision 63)

  /// A fresh scan: the server says which order it opens.
  private func startScan(here: Here? = nil) async {
    stopScan()
    restartScan = false
    scanStarting = true
    let current = scanGeneration
    if branch?.near == true, here == nil {
      guard placeGranted else {
        scanStarting = false
        screen = .place(nil)
        return
      }
      screen = .loading
      await locate()
      return
    }
    screen = .loading
    var failure: APIError?
    for attempt in 0..<3 {
      if attempt > 0 { try? await Task.sleep(for: timing.ticketRetry * attempt) }
      if Task.isCancelled || current != scanGeneration { return }
      do {
        let start = try await service.scan(code: code, here: here)
        guard current == scanGeneration else { return }
        scanStarting = false
        scanID = start.scan
        lastScan = start.scan
        if let wanted { await type(wanted) } else { show(start.answer) }
        return
      } catch {
        failure = error as? APIError
        let settled: [APIError?] = [.placeNeeded, .tooFar, .notFound, .rateLimited]
        if settled.contains(failure) { break }
      }
    }
    guard current == scanGeneration else { return }
    scanStarting = false
    switch failure {
    case .placeNeeded, .tooFar: screen = .place(here == nil ? nil : .far)
    default:
      // A server without the printed code (404) just asks for the number
      connectProblem = failure == .notFound ? nil : failure.map(Self.problem) ?? .generic
      screen = .connect
    }
  }

  public var placeGranted: Bool { places?.granted ?? false }

  /// "I'm here": iOS's own question comes up now, after the reason for it.
  public func shareHere() async {
    guard !sending else { return }
    sending = true
    defer { sending = false }
    await locate()
  }

  private func locate() async {
    let current = scanGeneration
    let here = await places?.here()
    guard current == scanGeneration else { return }
    if let here {
      await startScan(here: here)
    } else {
      scanStarting = false
      screen = .place(.denied)
    }
  }

  /// Yes, no, or this one: about the number they saw, which may have changed meanwhile.
  public func answer(_ action: ScanAction, number: String) async {
    guard !sending else { return }
    sending = true
    defer { sending = false }
    answerFailed = false
    answerFailed = !(await ask { try await $0.answer(scan: $1, action, number: number) })
  }

  /// "Type my number": the scan stops, so nothing takes the form away under their fingers.
  public func typeInstead() {
    stopScan()
    wanted = nil
    connectProblem = nil
    screen = .connect
  }

  /// A number the server only takes from a phone that scanned here: nobody added it yet, or
  /// orders open only inside. It opens by itself once it is there.
  private func type(_ number: String) async {
    wanted = number
    scanID = lastScan
    guard let scan = scanID else {
      await startScan()
      return
    }
    scanGeneration += 1
    let current = scanGeneration
    do {
      let answer = try await service.answer(scan: scan, .type, number: number)
      guard current == scanGeneration else { return }
      show(answer)
    } catch {
      guard current == scanGeneration else { return }
      if let known = error as? APIError, [.scanExpired, .placeNeeded, .tooFar].contains(known) {
        // Scanned more than half an hour ago, or before the restaurant asked for the place
        lastScan = nil
        await startScan()
        return
      }
      stopScan()
      wanted = nil
      connectProblem = Self.problem(error)
      screen = .connect
    }
  }

  private func stopScan() {
    scanID = nil
    scanStarting = false
    answerFailed = false
    scanGeneration += 1
  }

  /// Asks about the scan and shows what the server says now. False if it couldn't be asked.
  @discardableResult
  private func ask(
    _ question: @MainActor (any OrderService, String) async throws -> ScanAnswer = {
      try await $0.look(scan: $1)
    }
  ) async -> Bool {
    guard let scan = scanID else { return true }
    scanGeneration += 1
    let current = scanGeneration
    do {
      let answer = try await question(service, scan)
      guard current == scanGeneration else { return true }
      show(answer)
    } catch {
      guard current == scanGeneration else { return true }
      if let known = error as? APIError, [.scanExpired, .placeNeeded, .tooFar].contains(known) {
        // Too old, or the restaurant asks for the place since then
        lastScan = nil
        await startScan()
        return true
      }
      askAgain(in: timing.checkAfterFailure)
      return false
    }
    return true
  }

  private func show(_ answer: ScanAnswer) {
    answerFailed = false
    switch answer {
    case .following(let connection):
      follow(connection)
      return
    case .order(let number): screen = .confirm(number: number)
    case .pick(let numbers): screen = .pick(numbers)
    case .early: screen = .early(number: wanted)
    case .type:
      typeInstead()
      return
    }
    askAgain(in: timing.scanCheck)
  }

  /// Until it is theirs: the order may be added, cancelled or taken meanwhile. Never
  /// cancelled, only outdated: the question it asks may be the one that goes on.
  private func askAgain(in wait: Duration) {
    let current = scanGeneration
    Task { [weak self] in
      try? await Task.sleep(for: wait)
      guard let self, self.scanID != nil, self.scanGeneration == current else { return }
      await self.ask()
    }
  }

  /// A scan couldn't be opened, and the number screen says so.
  private var ticketFailed = false

  /// The scanned order replaces the one this phone followed here before. False when it can't
  /// be opened: an old code goes back to the saved order, if any; else the number screen
  /// says why.
  private func open(ticket: String) async -> Bool {
    var problem = ConnectProblem.generic
    for attempt in 0..<3 {
      if attempt > 0 { try? await Task.sleep(for: timing.ticketRetry * attempt) }
      if Task.isCancelled { return true }
      do {
        follow(try await service.connect(code: code, ticket: ticket))
        return true
      } catch {
        problem = Self.problem(error)
        if problem != .generic { break }
      }
    }
    if problem == .expired, tokens.load(code: code) != nil { return false }
    connectProblem = problem
    ticketFailed = true
    screen = .connect
    return true
  }

  private func follow(_ connection: Connection) {
    ticketFailed = false
    stopScan()
    wanted = nil
    lastScan = nil
    connectProblem = nil
    token = connection.token
    tokens.save(connection.token, code: code)
    forgetRating()
    apply(connection.order)
    if following { openStream() }
  }

  private static func problem(_ error: any Error) -> ConnectProblem {
    switch error as? APIError {
    case .numberOutOfFormat: .format
    case .ticketExpired: .expired
    case .rateLimited: .rateLimited
    case .busy: .busy
    case .paused: .paused
    default: .generic
    }
  }

  /// Rule 9: after the phone wakes up, the status first, then the stream.
  public func resume() async {
    if token == nil, scanID != nil {
      // A typed number is said again: it may not have reached the server before they left
      if let wanted { await type(wanted) } else { await ask() }
      return
    }
    if restartScan {
      restartScan = false
      if token == nil { await startScan() }
      return
    }
    if token == nil, ticketFailed, let saved = tokens.load(code: code) {
      // The scan didn't work out: the order this phone already followed comes back
      ticketFailed = false
      connectProblem = nil
      token = saved
    }
    guard token != nil else { return }
    _ = await refresh()
    if following { openStream() }
  }

  /// The App Clip went to the background: iOS stops its network, so stop cleanly.
  public func pause() {
    // A scan being settled is asked about again when they come back
    scanGeneration += 1
    restartScan = scanStarting && token == nil
    closeStream()
    stopChecking()
  }

  public func connect(number raw: String) async {
    let number = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !number.isEmpty else {
      connectProblem = .empty
      return
    }
    connectProblem = nil
    sending = true
    defer { sending = false }
    do {
      follow(try await service.connect(code: code, number: number))
    } catch APIError.notAdded, APIError.placeNeeded {
      await type(number)
    } catch {
      connectProblem = Self.problem(error)
    }
  }

  /// "I'm coming". Any phone following the order may tap it; a failure can be tapped again.
  public func acknowledge() async {
    guard let token else { return }
    comingFailed = false
    do {
      let view = try await service.acknowledge(token: token)
      if self.token == token { apply(view) }
    } catch {
      comingFailed = self.token == token
    }
  }

  /// A star was chosen: shown at once, sent after a short pause. Only for a collected order
  /// and only without a Google review link (never both, see `Invitation`).
  public func rate(_ value: Int) {
    guard (1...5).contains(value), screen == .collected, let token,
      case .stars = invitation
    else { return }
    rating = value
    ratingState = .saving
    ratingTask?.cancel()
    ratingGeneration += 1
    let current = ratingGeneration
    let wait = timing.ratingDebounce
    ratingTask = Task { [weak self] in
      try? await Task.sleep(for: wait)
      guard let self, !Task.isCancelled, self.ratingGeneration == current else { return }
      let saved: Bool
      do {
        try await self.service.rate(token: token, rating: value)
        saved = true
      } catch {
        saved = false
      }
      // A newer star, or another order, took over while this one was on its way
      guard self.ratingGeneration == current, self.token == token else { return }
      self.ratingState = saved ? .saved : .error
      if !saved { self.rating = nil }
    }
  }

  private func forgetRating() {
    ratingTask?.cancel()
    ratingTask = nil
    ratingGeneration += 1
    rating = nil
    ratingState = .idle
  }

  /// "Change number": forget this order on this phone and ask again.
  public func changeNumber() {
    stopScan()
    pause()
    forgetRating()
    tokens.forget(code: code)
    token = nil
    number = nil
    card = nil
    since = nil
    screen = .connect
  }

  /// The last order is over: the printed code's own way to the next one, where there is one.
  public func newOrder() async {
    changeNumber()
    lastScan = nil
    wanted = nil
    if branch?.scan == true { await startScan() }
  }

  private func apply(_ view: OrderView) {
    number = view.number
    pickupText = view.branch.pickupText
    card = OrderCardState(view)
    if let date = view.sinceDate { since = date }
    // The server's rating counts once known; a star chosen here stays until it is
    if let known = view.rating, ratingState != .saving { rating = known }
    if let next = OrderScreen(view) { screen = next }
    if screen.isFinal {
      closeStream()
      stopChecking()
    }
  }

  /// The status from the server. False if it couldn't be read.
  private func refresh() async -> Bool {
    guard let token else { return false }
    do {
      let view = try await service.order(token: token)
      // Another order, or none, took over while this one was on its way
      guard self.token == token else { return false }
      apply(view)
      return true
    } catch APIError.notFound {
      guard self.token == token else { return false }
      // The server no longer knows this order: ask for the number again
      changeNumber()
      return false
    } catch {
      if self.token == token { reconnecting = true }
      return false
    }
  }

  // MARK: The live stream

  private func openStream() {
    closeStream()
    guard let token, following else { return }
    let current = generation
    let updates = service.updates(token: token)
    streamTask = Task { [weak self] in
      do {
        for try await update in updates {
          guard let self, self.generation == current else { return }
          self.delivered(current)
          switch update {
          case .order(let view): self.apply(view)
          case .ping: break
          case .end:
            self.closeStream()
            return
          }
        }
        // Closed by the server (its maximum lifetime): connect again
        self?.reconnect(after: current)
      } catch {
        guard let self, self.generation == current else { return }
        self.reconnecting = true
        self.reconnect(after: current)
      }
    }
    watch(timing.firstEvent, current)
  }

  private func closeStream() {
    generation += 1
    streamTask?.cancel()
    streamTask = nil
    watchdog?.cancel()
    watchdog = nil
  }

  private func reconnect(after current: Int) {
    guard generation == current else { return }
    let wait = timing.reconnect
    streamTask = Task { [weak self] in
      try? await Task.sleep(for: wait)
      guard let self, !Task.isCancelled, self.generation == current else { return }
      _ = await self.refresh()
      guard self.generation == current, self.following else { return }
      self.openStream()
    }
  }

  private func delivered(_ current: Int) {
    stopChecking()
    reconnecting = false
    watch(timing.stale, current)
  }

  /// When the stream says nothing for `wait`, the status is checked instead; after a long
  /// silence a fresh stream is opened as well.
  private func watch(_ wait: Duration, _ current: Int) {
    watchdog?.cancel()
    let stale = wait == timing.stale
    watchdog = Task { [weak self] in
      try? await Task.sleep(for: wait)
      guard let self, !Task.isCancelled, self.generation == current, self.following else { return }
      if stale { self.openStream() }
      self.startChecking()
    }
  }

  private func startChecking() {
    guard checker == nil else { return }
    let timing = timing
    checker = Task { [weak self] in
      while let self, !Task.isCancelled {
        let ok = await self.refresh()
        if Task.isCancelled { return }
        guard self.following else {
          self.checker = nil  // nothing left to follow; a later start begins afresh
          return
        }
        try? await Task.sleep(for: ok ? timing.check : timing.checkAfterFailure)
      }
    }
  }

  private func stopChecking() {
    checker?.cancel()
    checker = nil
  }
}
