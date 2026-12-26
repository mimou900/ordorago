import Foundation

/// Why a request didn't work, in the terms the screens explain.
public enum APIError: Error, Sendable, Equatable {
  case notFound
  case numberOutOfFormat
  /// The order QR screen's code is too old, or not this counter's.
  case ticketExpired
  /// The scan of the printed code is more than half an hour old.
  case scanExpired
  /// Nobody added this number at the counter (decision 72).
  case notAdded
  /// The restaurant only takes orders inside, and doesn't know where this phone is.
  case placeNeeded
  case tooFar
  case rateLimited
  case busy
  /// ORDORAGO paused the restaurant: it takes no new orders.
  case paused
  case conflict(String)
  case invalidResponse
  case http(Int)
}

/// An order's private token: 22 URL-safe characters (apps/api/src/routes/public.ts). It goes
/// into request paths, so nothing else is ever used as one.
public func isOrderToken(_ value: String) -> Bool {
  value.utf8.count == 22
    && value.unicodeScalars.allSatisfy {
      ("A"..."Z").contains($0) || ("a"..."z").contains($0) || ("0"..."9").contains($0)
        || $0 == "_" || $0 == "-"
    }
}

/// An APNs device token as the server stores it: lowercase hex.
public func hexToken(_ data: Data) -> String {
  data.map { String(format: "%02x", $0) }.joined()
}

/// Which iPhone app is asking (Task 21a): Apple delivers a push only to the app it names,
/// so the server must know whether a token is the App Clip's or the full app's.
public enum IosApp: String, Sendable {
  case clip, full
}

/// What the App Clip needs from the server; the screens' logic is tested against a fake.
@MainActor
public protocol OrderService {
  func branch(code: String) async throws -> Branch
  func connect(code: String, number: String) async throws -> Connection
  func connect(code: String, ticket: String) async throws -> Connection
  /// A fresh scan of the printed code (decision 63).
  func scan(code: String, here: Here?) async throws -> ScanStart
  func look(scan: String) async throws -> ScanAnswer
  func answer(scan: String, _ action: ScanAction, number: String) async throws -> ScanAnswer
  func order(token: String) async throws -> OrderView
  func acknowledge(token: String) async throws -> OrderView
  /// The customer's private 1-5 star rating of a collected order, for the owner only.
  func rate(token: String, rating: Int) async throws
  func updates(token: String) -> AsyncThrowingStream<OrderUpdate, any Error>
}

/// The public API, the same one the customer page uses.
public struct PublicAPI: Sendable {
  public let base: URL
  public let session: URLSession

  public init(base: URL, session: URLSession = .shared) {
    self.base = base
    self.session = session
  }

  public func branch(code: String) async throws -> Branch {
    guard let code = counterCode(code) else { throw APIError.notFound }
    return try await send("v1/public/branches/\(code)")
  }

  public func connect(code: String, number: String) async throws -> Connection {
    try await connect(code: code, body: ["number": number])
  }

  /// Opens the order of a scanned order QR screen; scanning the same code again joins it.
  public func connect(code: String, ticket: String) async throws -> Connection {
    try await connect(code: code, body: ["ticket": ticket])
  }

  private func connect(code: String, body: [String: String]) async throws -> Connection {
    guard let code = counterCode(code) else { throw APIError.notFound }
    let connection: Connection = try await send(
      "v1/public/branches/\(code)/connect", method: "POST", body: json(body))
    guard isOrderToken(connection.token) else { throw APIError.invalidResponse }
    return connection
  }

  public func scan(code: String, here: Here?) async throws -> ScanStart {
    guard let code = counterCode(code) else { throw APIError.notFound }
    var body: [String: any Sendable] = [:]
    if let here { body["here"] = ["lat": here.lat, "lng": here.lng, "accuracy": here.accuracy] }
    let start: ScanStart = try await send(
      "v1/public/branches/\(code)/scan", method: "POST", body: json(body))
    guard isScanID(start.scan) else { throw APIError.invalidResponse }
    return ScanStart(scan: start.scan, answer: try checked(start.answer))
  }

  public func look(scan: String) async throws -> ScanAnswer {
    guard isScanID(scan) else { throw APIError.scanExpired }
    return try checked(try await send("v1/public/scans/\(scan)"))
  }

  public func answer(
    scan: String, _ action: ScanAction, number: String
  ) async throws -> ScanAnswer {
    guard isScanID(scan) else { throw APIError.scanExpired }
    return try checked(
      try await send(
        "v1/public/scans/\(scan)", method: "POST",
        body: json(["action": action.rawValue, "number": number])))
  }

  /// A token goes into request paths, so it is checked before anything keeps it.
  private func checked(_ answer: ScanAnswer) throws -> ScanAnswer {
    if case .following(let connection) = answer, !isOrderToken(connection.token) {
      throw APIError.invalidResponse
    }
    return answer
  }

  public func order(token: String) async throws -> OrderView {
    guard isOrderToken(token) else { throw APIError.notFound }
    return try await send("v1/public/orders/\(token)")
  }

  public func acknowledge(token: String) async throws -> OrderView {
    guard isOrderToken(token) else { throw APIError.notFound }
    return try await send("v1/public/orders/\(token)/acknowledge", method: "POST")
  }

  /// The private star rating (`POST /v1/public/orders/:token/rating`, answers 204). The
  /// server takes it only for a collected order, within a day.
  public func rate(token: String, rating: Int) async throws {
    guard isOrderToken(token) else { throw APIError.notFound }
    guard (1...5).contains(rating) else { throw APIError.invalidResponse }
    let _: Ignored = try await send(
      "v1/public/orders/\(token)/rating", method: "POST", body: json(["rating": rating]))
  }

  /// Hands over the App Clip's APNs token so READY reaches the locked phone (Task 20a).
  public func subscribe(
    token: String, deviceToken: Data, locale: String, app: IosApp = .clip
  ) async throws {
    guard isOrderToken(token) else { throw APIError.notFound }
    var body = ["channel": "appclip", "deviceToken": hexToken(deviceToken), "locale": locale]
    if app == .full { body["app"] = app.rawValue }
    let _: Ignored = try await send(
      "v1/public/orders/\(token)/subscriptions", method: "POST", body: json(body))
  }

  /// The order card's (Live Activity's) own push token, so the server can keep the card
  /// current while the App Clip is closed.
  public func subscribeCard(
    token: String, pushToken: Data, locale: String, app: IosApp = .clip
  ) async throws {
    guard isOrderToken(token) else { throw APIError.notFound }
    var body = ["channel": "liveactivity", "pushToken": hexToken(pushToken), "locale": locale]
    if app == .full { body["app"] = app.rawValue }
    let _: Ignored = try await send(
      "v1/public/orders/\(token)/subscriptions", method: "POST", body: json(body))
  }

  /// The API in the app's Info.plist (`OrdoragoAPIURL`): the live server.
  public static let configured = PublicAPI(
    base: URL(string: Bundle.main.object(forInfoDictionaryKey: "OrdoragoAPIURL") as? String
      ?? "https://api.app.ordorago.com")!)

  /// The live stream: the current view at once, then each change, pings, and `end`.
  public func updates(token: String) -> AsyncThrowingStream<OrderUpdate, any Error> {
    let (stream, continuation) = AsyncThrowingStream<OrderUpdate, any Error>.makeStream()
    guard isOrderToken(token) else {
      continuation.finish(throwing: APIError.notFound)
      return stream
    }
    var request = URLRequest(url: base.appending(path: "v1/public/orders/\(token)/stream"))
    request.setValue("text/event-stream", forHTTPHeaderField: "accept")
    request.timeoutInterval = 60
    let session = session
    let task = Task {
      do {
        let (bytes, response) = try await session.bytes(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 204 {  // the order is already over
          continuation.yield(.end)
          continuation.finish()
          return
        }
        guard status == 200 else { throw APIError.http(status) }
        var parser = ServerSentEventParser()
        var chunk: [UInt8] = []
        for try await byte in bytes {
          chunk.append(byte)
          guard byte == 0x0A else { continue }
          for event in parser.feed(chunk) {
            switch event.event {
            case "order":
              // A malformed event is skipped; the next one or a status check puts it right
              if let view = try? JSONDecoder().decode(OrderView.self, from: Data(event.data.utf8)) {
                continuation.yield(.order(view))
              }
            case "ping": continuation.yield(.ping)
            case "end": continuation.yield(.end)
            default: break
            }
          }
          chunk.removeAll(keepingCapacity: true)
        }
        continuation.finish()  // the server closed it (its maximum lifetime)
      } catch {
        continuation.finish(throwing: error)
      }
    }
    continuation.onTermination = { _ in task.cancel() }
    return stream
  }

  private struct Ignored: Decodable {}
  private struct Refusal: Decodable { var code: String? }

  /// A JSON body, keys sorted so requests are the same every time.
  private func json(_ object: [String: any Sendable]) -> Data? {
    try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
  }

  private func send<T: Decodable>(
    _ path: String, method: String = "GET", body: Data? = nil
  ) async throws -> T {
    var request = URLRequest(url: base.appending(path: path))
    request.httpMethod = method
    request.timeoutInterval = 15
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "content-type")
      request.httpBody = body
    }
    let (data, response) = try await session.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      let code = (try? JSONDecoder().decode(Refusal.self, from: data))?.code
      switch (status, code) {
      case (404, _): throw APIError.notFound
      case (410, "ticket_expired"): throw APIError.ticketExpired
      case (410, _): throw APIError.scanExpired
      case (409, "not_added"): throw APIError.notAdded
      case (403, "place_needed"): throw APIError.placeNeeded
      case (403, "too_far"): throw APIError.tooFar
      case (400, "number_out_of_format"): throw APIError.numberOutOfFormat
      case (403, "restaurant_paused"): throw APIError.paused
      case (429, "branch_busy"): throw APIError.busy
      case (429, _): throw APIError.rateLimited
      case (409, let code?): throw APIError.conflict(code)
      default: throw APIError.http(status)
      }
    }
    // An answer with nothing to read (204), when nothing is expected
    if T.self == Ignored.self, let ignored = Ignored() as? T { return ignored }
    do {
      return try JSONDecoder().decode(T.self, from: data)
    } catch {
      throw APIError.invalidResponse
    }
  }
}

// In an extension, so the protocol's main actor doesn't spread to the whole client
extension PublicAPI: OrderService {}
