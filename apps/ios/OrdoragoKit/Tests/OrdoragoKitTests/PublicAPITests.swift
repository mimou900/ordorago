import Foundation
import Testing
@testable import OrdoragoKit

/// Answers requests for one made-up host per test, so tests can run in parallel.
final class StubProtocol: URLProtocol, @unchecked Sendable {
  struct Reply { var status: Int; var body: String }
  nonisolated(unsafe) private static var replies: [String: (URLRequest) -> Reply] = [:]
  nonisolated(unsafe) private static var seen: [String: [URLRequest]] = [:]
  private static let lock = NSLock()

  static func host(_ answer: @escaping (URLRequest) -> Reply) -> String {
    let host = "t\(UUID().uuidString.prefix(8).lowercased()).test"
    lock.withLock { replies[host] = answer }
    return host
  }

  static func requests(to host: String) -> [URLRequest] { lock.withLock { seen[host] ?? [] } }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    var request = request
    if let stream = request.httpBodyStream {  // URLSession moves the body into a stream
      stream.open()
      var data = Data()
      var buffer = [UInt8](repeating: 0, count: 4096)
      while stream.hasBytesAvailable {
        let n = stream.read(&buffer, maxLength: buffer.count)
        if n <= 0 { break }
        data.append(buffer, count: n)
      }
      stream.close()
      request.httpBody = data
    }
    let host = request.url?.host ?? ""
    let answer = Self.lock.withLock {
      Self.seen[host, default: []].append(request)
      return Self.replies[host]
    }
    let reply = answer?(request) ?? Reply(status: 500, body: "")
    let response = HTTPURLResponse(
      url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1",
      headerFields: ["content-type": "application/json"])!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}
}

struct PublicAPITests {
  static let token = "AbCdEfGhIjKlMnOpQrSt_-"
  static let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubProtocol.self]
    return URLSession(configuration: configuration)
  }()

  private func api(_ answer: @escaping (URLRequest) -> StubProtocol.Reply) -> (PublicAPI, String) {
    let host = StubProtocol.host(answer)
    return (PublicAPI(base: URL(string: "https://\(host)")!, session: Self.session), host)
  }

  @Test func `connect returns the order's token and view`() async throws {
    let (api, host) = api { _ in
      .init(status: 201, body: "{\"token\":\"\(Self.token)\",\"order\":\(ModelsTests.preparing)}")
    }
    let connection = try await api.connect(code: "gbd7byn4", number: "34")
    #expect(connection.token == Self.token)
    #expect(connection.order.number == "034")
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(sent.httpMethod == "POST")
    #expect(sent.url?.path == "/v1/public/branches/gbd7byn4/connect")
    #expect(String(decoding: sent.httpBody ?? Data(), as: UTF8.self) == "{\"number\":\"34\"}")
  }

  @Test func `a scan sends the place only when asked, and reads every answer`() async throws {
    let (api, host) = api { request in
      request.httpMethod == "POST"
        ? .init(status: 200, body: "{\"scan\":\"abcdefgh2345\",\"state\":\"order\",\"number\":\"034\"}")
        : .init(status: 200, body: "{\"state\":\"pick\",\"numbers\":[\"35\",\"34\"]}")
    }
    let start = try await api.scan(code: "gbd7byn4", here: nil)
    #expect(start == ScanStart(scan: "abcdefgh2345", answer: .order(number: "034")))
    _ = try await api.scan(code: "gbd7byn4", here: Here(lat: 54.5, lng: 25.5, accuracy: 20))
    #expect(try await api.look(scan: "abcdefgh2345") == .pick(["35", "34"]))
    let bodies = StubProtocol.requests(to: host).map { String(decoding: $0.httpBody ?? Data(), as: UTF8.self) }
    #expect(bodies == ["{}", "{\"here\":{\"accuracy\":20,\"lat\":54.5,\"lng\":25.5}}", ""])
  }

  @Test(arguments: [
    (403, "place_needed", APIError.placeNeeded), (403, "too_far", .tooFar),
    (409, "not_added", .notAdded), (410, "scan_expired", .scanExpired),
  ])
  func `a refused scan says why`(status: Int, code: String, error: APIError) async throws {
    let (api, _) = api { _ in .init(status: status, body: "{\"code\":\"\(code)\"}") }
    await #expect(throws: error) { try await api.scan(code: "gbd7byn4", here: nil) }
  }

  @Test func `a scanned ticket is sent on its own, without a number`() async throws {
    let (api, host) = api { _ in
      .init(status: 201, body: "{\"token\":\"\(Self.token)\",\"order\":\(ModelsTests.preparing)}")
    }
    _ = try await api.connect(code: "gbd7byn4", ticket: "abcdefgh2345")
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(String(decoding: sent.httpBody ?? Data(), as: UTF8.self) == "{\"ticket\":\"abcdefgh2345\"}")
  }

  @Test func `a token that isn't a token is never used in a request path`() async throws {
    let (api, host) = api { _ in
      .init(status: 201, body: "{\"token\":\"../../x\",\"order\":\(ModelsTests.preparing)}")
    }
    await #expect(throws: APIError.invalidResponse) {
      try await api.connect(code: "gbd7byn4", number: "34")
    }
    await #expect(throws: APIError.notFound) { try await api.order(token: "../branches") }
    #expect(StubProtocol.requests(to: host).count == 1)
  }

  @Test func `a counter code that isn't one is never used in a request path`() async throws {
    let (api, host) = api { _ in .init(status: 200, body: "{}") }
    await #expect(throws: APIError.notFound) { try await api.branch(code: "../orders") }
    await #expect(throws: APIError.notFound) { try await api.connect(code: "gbd7byn4?x", number: "34") }
    #expect(StubProtocol.requests(to: host).isEmpty)
  }

  @Test(arguments: [
    (400, "number_out_of_format", APIError.numberOutOfFormat),
    (410, "ticket_expired", APIError.ticketExpired),
    (429, "rate_limited", APIError.rateLimited),
    (429, "branch_busy", APIError.busy),
    (403, "restaurant_paused", APIError.paused),
    (404, "not_found", APIError.notFound),
    (503, "internal_error", APIError.http(503)),
  ])
  func `the server's refusals become errors the screen can explain`(
    status: Int, code: String, expected: APIError
  ) async throws {
    let (api, _) = api { _ in .init(status: status, body: "{\"code\":\"\(code)\",\"message\":\"x\"}") }
    await #expect(throws: expected) { try await api.connect(code: "gbd7byn4", number: "34") }
  }

  @Test func `I'm coming posts to the order and returns its view`() async throws {
    let (api, host) = api { _ in .init(status: 200, body: ModelsTests.preparing) }
    _ = try await api.acknowledge(token: Self.token)
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(sent.httpMethod == "POST")
    #expect(sent.url?.path == "/v1/public/orders/\(Self.token)/acknowledge")
  }

  @Test func `the App Clip hands over its APNs token in lowercase hex`() async throws {
    let (api, host) = api { _ in .init(status: 201, body: "{\"status\":\"subscribed\"}") }
    try await api.subscribe(token: Self.token, deviceToken: Data([0xAB, 0x01, 0xFF]), locale: "fr")
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(sent.url?.path == "/v1/public/orders/\(Self.token)/subscriptions")
    let body = try JSONSerialization.jsonObject(with: sent.httpBody ?? Data()) as? [String: String]
    #expect(body == ["channel": "appclip", "deviceToken": "ab01ff", "locale": "fr"])
  }

  @Test func `the order card hands over its own push token`() async throws {
    let (api, host) = api { _ in .init(status: 201, body: "{\"status\":\"subscribed\"}") }
    try await api.subscribeCard(token: Self.token, pushToken: Data([0xAB, 0x01, 0xFF]), locale: "lt")
    let sent = try #require(StubProtocol.requests(to: host).first)
    #expect(sent.url?.path == "/v1/public/orders/\(Self.token)/subscriptions")
    let body = try JSONSerialization.jsonObject(with: sent.httpBody ?? Data()) as? [String: String]
    #expect(body == ["channel": "liveactivity", "pushToken": "ab01ff", "locale": "lt"])
  }

  @Test func `the full app says so, for its alerts and its order card`() async throws {
    let (api, host) = api { _ in .init(status: 201, body: "{\"status\":\"subscribed\"}") }
    try await api.subscribe(token: Self.token, deviceToken: Data([0x01]), locale: "en", app: .full)
    try await api.subscribeCard(token: Self.token, pushToken: Data([0x02]), locale: "en", app: .full)
    let bodies = StubProtocol.requests(to: host).map {
      try? JSONSerialization.jsonObject(with: $0.httpBody ?? Data()) as? [String: String]
    }
    #expect(bodies == [
      ["channel": "appclip", "deviceToken": "01", "locale": "en", "app": "full"],
      ["channel": "liveactivity", "pushToken": "02", "locale": "en", "app": "full"],
    ])
  }
}
