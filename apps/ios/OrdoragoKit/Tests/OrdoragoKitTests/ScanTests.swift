import Foundation
import Testing
@testable import OrdoragoKit

@MainActor
final class FakePlace: PlaceFinder {
  var granted = false
  var answer: Here? = Here(lat: 54.69, lng: 25.28, accuracy: 20)
  func here() async -> Here? { answer }
}

/// The scan of the one printed code (decision 63) and its rules (decision 72).
@MainActor
struct ScanTests {
  let service = FakeService()
  let tokens = MemoryTokens()
  let place = FakePlace()
  static let connection = Connection(
    token: PublicAPITests.token, order: FakeService.view(.waiting))

  func model(near: Bool = false, grace: Duration = .milliseconds(5)) -> OrderModel {
    service.branchResult = .success(
      Branch(
        code: "gbd7byn4", name: "Kepykla", logoUrl: nil, pickupText: "Counter",
        defaultLocale: "en", languages: ["en"], scan: true, near: near ? true : nil))
    var fast = OrderTiming()
    fast.scanCheck = .milliseconds(20)
    fast.checkAfterFailure = .milliseconds(20)
    fast.ticketRetry = .milliseconds(5)
    fast.linkGrace = grace
    return OrderModel(
      code: "gbd7byn4", service: service, tokens: tokens, places: place, timing: fast)
  }

  @Test func `one tap and the order is theirs, nothing to type`() async {
    service.scanAnswers = [.success(.order(number: "034"))]
    let model = model()
    await model.start(scanned: true)
    #expect(model.screen == .confirm(number: "034"))
    #expect(tokens.saved.isEmpty)
    service.scanAnswers = [.success(.following(Self.connection))]
    await model.answer(.yes, number: "034")
    #expect(model.screen == .preparing(queuePosition: 1))
    #expect(tokens.saved["gbd7byn4"] == PublicAPITests.token)
    #expect(service.calls.contains("yes 034"))
  }

  @Test func `too early: it opens by itself once the counter adds it`() async {
    service.scanAnswers = [.success(.early), .success(.early), .success(.order(number: "034"))]
    let model = model()
    await model.start(scanned: true)
    #expect(model.screen == .early(number: nil))
    await eventually { model.screen == .confirm(number: "034") }
    #expect(model.screen == .confirm(number: "034"))
  }

  @Test func `not theirs: they pick, or type and nothing takes the form away`() async {
    service.scanAnswers = [.success(.order(number: "034")), .success(.pick(["035", "033"]))]
    let model = model()
    await model.start(scanned: true)
    await model.answer(.no, number: "034")
    #expect(model.screen == .pick(["035", "033"]))
    model.typeInstead()
    let calls = service.calls.count
    try? await Task.sleep(for: .milliseconds(80))
    #expect(model.screen == .connect)
    #expect(service.calls.count == calls)
  }

  @Test func `a number nobody added waits, and opens once it is there`() async {
    service.scanAnswers = [.success(.type), .success(.early), .success(.following(Self.connection))]
    service.connectResult = .failure(.notAdded)
    let model = model()
    await model.start(scanned: true)
    #expect(model.screen == .connect)
    await model.connect(number: "34")
    #expect(model.screen == .early(number: "34"))
    await eventually { model.token != nil }
    #expect(model.screen == .preparing(queuePosition: 1))
  }

  @Test func `only inside: our screen first, then iOS asks, then the scan`() async {
    let model = model(near: true)
    await model.start(scanned: true)
    #expect(model.screen == .place(nil))
    #expect(service.calls == ["branch"])
    place.answer = nil
    await model.shareHere()
    #expect(model.screen == .place(.denied))
    place.answer = Here(lat: 54.69, lng: 25.28, accuracy: 20)
    service.scanAnswers = [.failure(.tooFar)]
    await model.shareHere()
    #expect(model.screen == .place(.far))
    service.scanAnswers = [.success(.order(number: "034"))]
    await model.shareHere()
    #expect(model.screen == .confirm(number: "034"))
    #expect(service.calls.filter { $0 == "scan" }.isEmpty)
  }

  @Test func `allowed before: no screen in between`() async {
    place.granted = true
    service.scanAnswers = [.success(.order(number: "034"))]
    let model = model(near: true)
    await model.start(scanned: true)
    #expect(model.screen == .confirm(number: "034"))
  }

  @Test func `a typed number at a restaurant that takes orders inside never sticks on loading`() async {
    place.granted = true
    service.scanAnswers = [.success(.type)]
    service.connectResult = .failure(.placeNeeded)
    let model = model(near: true)
    await model.start(number: "34", scanned: true)
    #expect(service.calls.contains("scan here"))
    #expect(service.calls.contains("type 34"))
    #expect(model.screen == .connect)
  }

  @Test func `a scan that was left waits for them to come back`() async {
    service.scanAnswers = [.success(.early)]
    let model = model()
    await model.start(scanned: true)
    model.pause()
    try? await Task.sleep(for: .milliseconds(60))
    #expect(!service.calls.contains("look"))
    service.scanAnswers = [.success(.order(number: "034"))]
    await model.resume()
    #expect(model.screen == .confirm(number: "034"))
  }

  @Test func `left and back while it opens: one visit takes one order`() async {
    let model = model(grace: .milliseconds(150))
    let opening = Task { await model.start() }
    await eventually { model.branch != nil }
    model.pause()
    await model.resume()
    await opening.value
    #expect(service.calls.filter { $0 == "scan" }.count == 1)
  }

  @Test func `the restaurant asks for the place since the scan: their yes asks for it`() async {
    service.scanAnswers = [.success(.order(number: "034"))]
    let model = model()
    await model.start(scanned: true)
    service.scanAnswers = [.failure(.placeNeeded)]
    await model.answer(.yes, number: "034")
    #expect(model.screen == .place(nil))
  }

  @Test func `a yes that didn't get through says so`() async {
    service.scanAnswers = [.success(.order(number: "034"))]
    let model = model()
    await model.start(scanned: true)
    service.scanAnswers = [.failure(.http(503)), .success(.order(number: "034"))]
    await model.answer(.yes, number: "034")
    #expect(model.answerFailed)
    #expect(model.screen == .confirm(number: "034"))
    await eventually { !model.answerFailed }
    #expect(!model.answerFailed)
  }

  @Test func `an old order's own code never takes a new order`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.ticketResults = [.failure(.ticketExpired)]
    service.orderResult = .success(FakeService.view(.collected))
    let model = model()
    await model.start(ticket: "abcdefgh2345", scanned: true)
    #expect(model.screen == .collected)
    #expect(!service.calls.contains("scan"))
  }

  @Test func `scanned again with the last order over: a new one`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    service.orderResult = .success(FakeService.view(.collected))
    service.scanAnswers = [.success(.order(number: "051"))]
    let scanned = model()
    await scanned.start(scanned: true)
    #expect(scanned.screen == .confirm(number: "051"))
    // Opened from the list instead: the old order, with its stars
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let opened = model()
    await opened.start()
    #expect(opened.screen == .collected)
  }

  @Test func `scanned again while it is being made: the same order`() async {
    tokens.saved["gbd7byn4"] = PublicAPITests.token
    let model = model()
    await model.start(scanned: true)
    #expect(model.screen == .preparing(queuePosition: 1))
    #expect(!service.calls.contains("scan"))
  }

  @Test func `a scan too old starts again; a weak signal is tried again`() async {
    service.scanAnswers = [
      .success(.early), .failure(.http(503)), .failure(.scanExpired), .success(.order(number: "034")),
    ]
    let model = model()
    await model.start(scanned: true)
    await eventually { model.screen == .confirm(number: "034") }
    #expect(model.screen == .confirm(number: "034"))
    #expect(service.calls.filter { $0 == "scan" }.count == 2)
  }

  @Test func `the restaurant's logo comes over HTTPS or not at all`() {
    var branch = Branch(
      code: "gbd7byn4", name: "Kepykla", logoUrl: "https://api.app.ordorago.com/v1/public/logos/a.png",
      pickupText: "", defaultLocale: "en", languages: ["en"])
    #expect(branch.logo != nil)
    branch.logoUrl = "http://api.app.ordorago.com/v1/public/logos/a.png"
    #expect(branch.logo == nil)
    branch.logoUrl = nil
    #expect(branch.logo == nil)
  }

  @Test func `a paper ticket opens its number`() async {
    let model = model()
    await model.start(number: "34", scanned: true)
    #expect(service.calls.prefix(2) == ["branch", "connect 34"])
    #expect(model.screen == .preparing(queuePosition: 1))
  }
}
