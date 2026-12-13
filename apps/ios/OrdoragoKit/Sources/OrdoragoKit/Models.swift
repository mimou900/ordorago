import Foundation

/// An order's state, as the server names it (CLAUDE.md rule 1).
public enum OrderStatus: String, Sendable, Equatable {
  case waiting = "WAITING"
  case ready = "READY"
  case collected = "COLLECTED"
  case cancelled = "CANCELLED"
  case expired = "EXPIRED"
  /// A status this version doesn't know: the screen keeps what it shows.
  case unknown
}

extension OrderStatus: Decodable {
  public init(from decoder: any Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)
    self = OrderStatus(rawValue: raw) ?? .unknown
  }
}

/// The only shape of an order a customer receives (apps/api/src/customer-view.ts).
public struct OrderView: Decodable, Sendable, Equatable {
  public struct BranchSummary: Decodable, Sendable, Equatable {
    public var code: String?
    public var name: String
    public var logoUrl: String?
    public var pickupText: String
  }

  public var number: String
  public var status: OrderStatus
  public var acknowledged: Bool
  public var recalled: Bool
  public var queuePosition: Int?
  public var cancelReason: String?
  public var branch: BranchSummary
  /// When the order was placed (ISO 8601), for the order card's waiting time.
  public var since: String?

  public var sinceDate: Date? {
    guard let since else { return nil }
    return (try? Date(since, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)))
      ?? (try? Date(since, strategy: .iso8601))
  }
}

/// A branch's public details (`GET /v1/public/branches/:code`).
public struct Branch: Decodable, Sendable, Equatable {
  public var code: String
  public var name: String
  public var logoUrl: String?
  public var pickupText: String
  public var defaultLocale: String
  public var languages: [String]
}

/// What connecting with a number returns: the order's private token and its view.
public struct Connection: Decodable, Sendable, Equatable {
  public var token: String
  public var order: OrderView
}

/// One message of the live stream.
public enum OrderUpdate: Sendable, Equatable {
  case order(OrderView)
  case ping
  /// The order is over for good: stop following.
  case end
}
