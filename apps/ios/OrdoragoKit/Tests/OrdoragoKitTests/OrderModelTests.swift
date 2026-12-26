import Foundation
import Testing
@testable import OrdoragoKit

/// A server the test drives: it records calls and lets the test push live updates.
@MainActor
final class FakeService: OrderService {
  var calls: [String] = []
  var branchResult: Result<Branch, APIError> = .success(
    Branch(code: "gbd7byn4", name: "Kepykla", logoUrl: nil, pickupText: "Counter",
           defaultLocale: "en", languages: ["en"]))
  var orderResult: Result<OrderView, APIError> = .success(FakeService.view(.waiting))
  var connectResult: Result<Connection, APIError> = .success(
    Connection(token: PublicAPITests.token, order: FakeService.view(.waiting)))
  /// Answers for scanned tickets, in order; then `connectResult`.
  var ticketResults: [Result<Connection, APIError>] = []
  var acknowledgeResult: Result<OrderView, APIError> = .success(
    FakeService.view(.ready, acknowledged: true))
  var rateResult: Result<Void, APIError> = .success(())
  var streams: [AsyncThrowingStream<OrderUpdate, any Error>.Continuation] = []

  static func view(_ status: OrderStatus, acknowledged: Bool = false, recalled: Bool = false)
    -> OrderView
  {
    OrderView(
      number: "034", status: status, acknowledged: acknowledged, recalled: recalled,
      queuePosition: status == .waiting ? 1 : nil, cancelReason: nil,
      branch: .init(code: "gbd7byn4", name: "Kepykla", logoUrl: nil, pickupText: "Counter"))
  }

  func branch(code: String) async throws -> Branch {
    calls.append("branch")
    return try branchResult.get()
  }
  func connect(code: String, number: String) async throws -> Connection {
    calls.append("connect \(number)")
    return try connectResult.get()
  }
  func connect(code: String, ticket: String) async throws -> Connection {
    calls.append("ticket \(ticket)")
    return try (ticketResults.isEmpty ? connectResult : ticketResults.removeFirst()).get()
  }
  /// Answers about a scan, in order; the last one stays.
  var scanAnswers: [Result<ScanAnswer, APIError>] = [.success(.early)]
  private func nextScanAnswer() throws -> ScanAnswer {
    try (scanAnswers.count > 1 ? scanAnswers.removeFirst() : scanAnswers[0]).get()
  }
  func scan(code: String, here: Here?) async throws -> ScanStart {
    calls.append(here == nil ? "scan" : "scan here")
    return ScanStart(scan: "abcdefgh2345", answer: try nextScanAnswer())
  }
  func look(scan: String) async throws -> ScanAnswer {
    calls.append("look")
    return try nextScanAnswer()
  }
  func answer(scan: String, _ action: ScanAction, number: String) async throws -> ScanAnswer {
    calls.append("\(action.rawValue) \(number)")
    return try nextScanAnswer()
  }
  func order(token: String) async throws -> OrderView {
    calls.append("order")
    return try orderResult.get()
  }
  func acknowledge(token: String) async throws -> OrderView {
    calls.append("acknowledge")
    return try acknowledgeResult.get()
  }
  func rate(token: String, rating: Int) async throws {
    calls.append("rate \(rating)")
    try rateResult.get()
  }
  func updates(token: String) -> AsyncThrowingStream<OrderUpdate, any Error> {
    calls.append("stream")
    let (stream, continuation) = AsyncThrowingStream<OrderUpdate, any Error>.makeStream()
    streams.append(continuation)
    return stream
  }
}

@MainActor
final class MemoryTokens: TokenStore {
  var saved: [String: String] = [:]
  func load(code: String) -> String? { saved[code] }
  func save(_ token: String, code: String) { saved[code] = token }
  func forget(code: String) { saved[code] = nil }
}

/// Waits (up to a second) for the model's tasks to catch up.
@MainActor
func eventually(_ condition: () -> Bool) async {
  for _ in 0..<200 where !condition() { try? await Task.sleep(for: .milliseconds(5)) }
}

@MainActor
struct OrderModelTests {
  let service = FakeService()
  let tokens = MemoryTokens()
  var fast: OrderTiming {
    var t = OrderTiming()
    t.firstEvent = .milliseconds(200)
    t.stale = .milliseconds(400)
    t.check = .milliseconds(50)
    t.checkAfterFailure = .milliseconds(50)
    t.reconnect = .milliseconds(20)
    t.ticketRetry = .milliseconds(10)
    return t
  }

  func model(timing: OrderTiming? = nil) -> OrderModel {
    OrderModel(code: "gbd7byn4", service: service, tokens: tokens, timing: timing ?? fast)
  }

  @Test func `a new phone is asked for its number`() async {
    let model = model()
    await model.start()
    #expect(model.screen == .connect)
    #expect(service.calls == ["branch"])
  }

  @Test func `an unknown counter code shows not found`() async {
    service.branchResult = .failure(.notFound)
    let model = model()
    await model.start()
    #expect(model.screen == .notFound)
  }

  @Test func `a phone coming back reads the status first, then follows live (rule 9)`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start()
    #expect(service.calls == ["branch", "order", "stream"])
    #expect(model.screen == .preparing(queuePosition: 1))
  }

  @Test func `connecting saves the order and follows it live`() async {
    let model = model()
    await model.start()
    await model.connect(number: " 34 ")
    #expect(service.calls == ["branch", "connect 34", "stream"])
    #expect(tokens.saved["gbd7byn4"] == PublicAPITests.token)
    #expect(model.number == "034")
    #expect(model.card == OrderCardState(status: .waiting, acknowledged: false, recalled: false, cancelReason: nil))
  }

  @Test func `a scan from the order QR screen opens the order, nothing to type`() async {
    // It replaces the order this phone followed here before
    tokens.saved["gbd7byn4"] = "ZyXwVuTsRqPoNmLkJiHgFe"
    let model = model()
    await model.start(ticket: "abcdefgh2345")
    #expect(service.calls == ["branch", "ticket abcdefgh2345", "stream"])
    #expect(tokens.saved["gbd7byn4"] == PublicAPITests.token)
    #expect(model.screen == .preparing(queuePosition: 1))
  }

  @Test func `a weak signal gets more tries`() async {
    service.ticketResults = [.failure(.http(503)), .failure(.http(503))]
    let model = model()
    await model.start(ticket: "abcdefgh2345")
    #expect(model.screen == .preparing(queuePosition: 1))
  }

  @Test func `an old code asks for the number and says why`() async {
    service.ticketResults = [.failure(.ticketExpired)]
    let model = model()
    await model.start(ticket: "abcdefgh2345")
    #expect(model.screen == .connect)
    #expect(model.connectProblem == .expired)
    #expect(service.calls == ["branch", "ticket abcdefgh2345"])
  }

  @Test func `after a failed scan, waking the phone brings its saved order back`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.ticketResults = [.failure(.busy)]
    let model = model()
    await model.start(ticket: "abcdefgh2345")
    #expect(model.screen == .connect)
    #expect(model.connectProblem == .busy)
    await model.resume()
    #expect(model.screen == .preparing(queuePosition: 1))
    #expect(model.connectProblem == nil)
  }

  @Test func `an old code keeps the order this phone still follows`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.ticketResults = [.failure(.ticketExpired)]
    let model = model()
    await model.start(ticket: "abcdefgh2345")
    #expect(service.calls == ["branch", "ticket abcdefgh2345", "order", "stream"])
    #expect(model.connectProblem == nil)
  }

  @Test func `an empty number is refused before asking the server`() async {
    let model = model()
    await model.start()
    await model.connect(number: "  ")
    #expect(model.connectProblem == .empty)
    #expect(service.calls == ["branch"])
  }

  @Test(arguments: [
    (APIError.numberOutOfFormat, ConnectProblem.format),
    (APIError.rateLimited, ConnectProblem.rateLimited),
    (APIError.busy, ConnectProblem.busy),
    (APIError.paused, ConnectProblem.paused),
    (APIError.http(503), ConnectProblem.generic),
  ])
  func `a refused number says why`(error: APIError, problem: ConnectProblem) async {
    service.connectResult = .failure(error)
    let model = model()
    await model.start()
    await model.connect(number: "34")
    #expect(model.connectProblem == problem)
    #expect(model.screen == .connect)
  }

  @Test func `live updates change the screen: READY, then I'm coming`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start()
    service.streams.last?.yield(.order(FakeService.view(.ready)))
    await eventually { model.screen == .ready }
    #expect(model.screen == .ready)
    await model.acknowledge()
    #expect(model.screen == .onTheWay)
  }

  @Test func `a failed I'm coming says so and can be tapped again`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.orderResult = .success(FakeService.view(.ready))
    service.acknowledgeResult = .failure(.http(503))
    let model = model()
    await model.start()
    await model.acknowledge()
    #expect(model.comingFailed)
    #expect(model.screen == .ready)
  }

  @Test func `an order the server no longer knows goes back to the number screen`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.orderResult = .failure(.notFound)
    let model = model()
    await model.start()
    #expect(model.screen == .connect)
    #expect(tokens.saved["gbd7byn4"] == nil)
  }

  @Test func `a dropped stream reconnects: the status first, then a new stream`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    // Only the reconnection is tested here. On a slow machine the silent-stream check (its own
    // test below) could fire in the middle and add a status read of its own.
    var timing = fast
    timing.firstEvent = .seconds(60)
    let model = model(timing: timing)
    await model.start()
    service.streams.last?.finish(throwing: URLError(.networkConnectionLost))
    await eventually { service.calls.filter { $0 == "stream" }.count == 2 }
    #expect(service.calls == ["branch", "order", "stream", "order", "stream"])
  }

  @Test func `a silent stream isn't trusted: the status is checked instead (decision 35)`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start()
    service.orderResult = .success(FakeService.view(.ready))
    // The stream never says anything: after firstEvent the model checks the status itself
    await eventually { model.screen == .ready }
    #expect(model.screen == .ready)
  }

  @Test func `a final order stops following`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start()
    service.streams.last?.yield(.order(FakeService.view(.cancelled)))
    await eventually { model.screen == .cancelled(reason: nil) }
    let callsNow = service.calls.count
    try? await Task.sleep(for: .milliseconds(300))
    #expect(service.calls.count == callsNow)
  }

  @Test func `going to the background stops the stream; coming back starts with the status`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start()
    model.pause()
    service.calls.removeAll()
    await model.resume()
    #expect(service.calls == ["order", "stream"])
  }
}

@MainActor
struct TokenStoreTests {
  @Test func `a saved order is kept 24 hours, like the customer page`() throws {
    let defaults = try #require(UserDefaults(suiteName: "test-\(UUID().uuidString)"))
    var now = Date(timeIntervalSince1970: 1_000_000)
    let store = SavedOrders(defaults: defaults, now: { now })
    store.save(PublicAPITests.token, code: "gbd7byn4")
    #expect(store.load(code: "gbd7byn4") == PublicAPITests.token)
    now += 24 * 3600 + 1
    #expect(store.load(code: "gbd7byn4") == nil)
  }

  @Test func `an expired saved order is deleted, not only ignored`() throws {
    let defaults = try #require(UserDefaults(suiteName: "test-\(UUID().uuidString)"))
    var now = Date(timeIntervalSince1970: 1_000_000)
    let store = SavedOrders(defaults: defaults, now: { now })
    store.save(PublicAPITests.token, code: "gbd7byn4")
    now += 24 * 3600 + 1
    _ = store.load(code: "gbd7byn4")
    #expect(defaults.dictionary(forKey: "ordorago.order.gbd7byn4") == nil)
  }

  @Test func `a damaged saved token is ignored`() throws {
    let defaults = try #require(UserDefaults(suiteName: "test-\(UUID().uuidString)"))
    let store = SavedOrders(defaults: defaults, now: Date.init)
    store.save("../x", code: "gbd7byn4")
    #expect(store.load(code: "gbd7byn4") == nil)
  }

  @Test func `the full app lists the saved orders newest first, without expired ones`() throws {
    let defaults = try #require(UserDefaults(suiteName: "test-\(UUID().uuidString)"))
    var now = Date(timeIntervalSince1970: 1_000_000)
    let store = SavedOrders(defaults: defaults, now: { now })
    store.save(PublicAPITests.token, code: "aaaa2222")
    now += 3600
    store.save(PublicAPITests.token, code: "bbbb3333")
    now += 600
    store.save(PublicAPITests.token, code: "cccc4444")
    defaults.set("not ours", forKey: "ordorago.order.../x")
    #expect(store.recent().map(\.code) == ["cccc4444", "bbbb3333", "aaaa2222"])
    now += 23 * 3600 + 1  // the first one is now more than 24 hours old
    #expect(store.recent().map(\.code) == ["cccc4444", "bbbb3333"])
    #expect(defaults.dictionary(forKey: "ordorago.order.aaaa2222") == nil)
  }
}
