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
  public init() {}
}

/// Why a number was refused, for the connect screen's message.
public enum ConnectProblem: Sendable, Equatable {
  case empty, format, rateLimited, busy, expired, generic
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
    timing: OrderTiming = OrderTiming()
  ) {
    self.code = code
    self.service = service
    self.tokens = tokens
    self.timing = timing
  }

  /// After collecting: the Google review link and the restaurant's pages, or the stars.
  public var invitation: Invitation { Invitation(branch?.links) }

  private var following: Bool { token != nil && !screen.isFinal && screen != .connect }

  /// Opens the counter: its details, then the scanned order (`ticket`, from an order QR
  /// screen), the saved order, or the number screen.
  public func start(ticket: String? = nil) async {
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
    token = tokens.load(code: code)
    if token == nil {
      screen = .connect
    } else {
      await resume()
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
    default: .generic
    }
  }

  /// Rule 9: after the phone wakes up, the status first, then the stream.
  public func resume() async {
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
    } catch {
      connectProblem = Self.problem(error)
    }
  }

  /// "I'm coming". Any phone following the order may tap it; a failure can be tapped again.
  public func acknowledge() async {
    guard let token else { return }
    comingFailed = false
    do {
      apply(try await service.acknowledge(token: token))
    } catch {
      comingFailed = true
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
    pause()
    forgetRating()
    tokens.forget(code: code)
    token = nil
    number = nil
    card = nil
    since = nil
    screen = .connect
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
      apply(try await service.order(token: token))
      return true
    } catch APIError.notFound {
      // The server no longer knows this order: ask for the number again
      changeNumber()
      return false
    } catch {
      reconnecting = true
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
