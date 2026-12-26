import Foundation

/// Where this iPhone is, for a restaurant that only takes orders inside (decision 72). Sent
/// once, compared by the server and never kept, there or here.
public struct Here: Sendable, Equatable {
  public var lat: Double
  public var lng: Double
  /// How unsure the iPhone is, in metres.
  public var accuracy: Double

  public init(lat: Double, lng: Double, accuracy: Double) {
    self.lat = lat
    self.lng = lng
    self.accuracy = accuracy
  }
}

/// What the server says about a scan of the one printed code (decision 63).
public enum ScanAnswer: Sendable, Equatable {
  /// "Is 34 yours?": seen, but its token comes only after a yes.
  case order(number: String)
  /// The newest numbers still free: which one is theirs?
  case pick([String])
  /// The counter hasn't added it yet: it opens by itself.
  case early
  /// Only their number can tell.
  case type
  case following(Connection)
}

extension ScanAnswer: Decodable {
  private enum Key: String, CodingKey { case state, number, numbers }

  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: Key.self)
    switch try values.decode(String.self, forKey: .state) {
    case "order": self = .order(number: try values.decode(String.self, forKey: .number))
    case "pick": self = .pick(try values.decode([String].self, forKey: .numbers))
    case "early": self = .early
    case "following": self = .following(try Connection(from: decoder))
    // "type", and any answer a newer server may add: typing the number always works
    default: self = .type
    }
  }
}

/// A new scan: its id, used for every question after it, and its first answer.
public struct ScanStart: Decodable, Sendable, Equatable {
  public var scan: String
  public var answer: ScanAnswer

  private enum Key: String, CodingKey { case scan }

  public init(scan: String, answer: ScanAnswer) {
    self.scan = scan
    self.answer = answer
  }

  public init(from decoder: any Decoder) throws {
    scan = try decoder.container(keyedBy: Key.self).decode(String.self, forKey: .scan)
    answer = try ScanAnswer(from: decoder)
  }
}

/// What the customer says about a scan, always with the number they mean.
public enum ScanAction: String, Sendable {
  case yes, no, pick, type
}

/// A scan's id: the same shape as an order QR screen's ticket. It goes into request paths.
public func isScanID(_ value: String) -> Bool {
  value.count == 12 && value.allSatisfy(counterCodeAlphabet.contains)
}

/// Why "only inside the restaurant" didn't open an order.
public enum PlaceProblem: Sendable, Equatable {
  case denied, far
}

/// Asks the iPhone where it is. The app's own one uses Core Location; tests use a fake.
@MainActor
public protocol PlaceFinder {
  /// Allowed before: iOS shows no question.
  var granted: Bool { get }
  /// Nil when it isn't allowed or can't be found.
  func here() async -> Here?
}
