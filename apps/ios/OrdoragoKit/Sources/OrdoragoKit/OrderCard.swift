import Foundation

/// The order card's live part (the Live Activity's `content-state`): what the server pushes
/// on every state change, and what the App Clip sets while it is open. Real data only
/// (rule 10): no estimate, no queue position.
public struct OrderCardState: Codable, Hashable, Sendable {
  public var status: OrderStatus
  public var acknowledged: Bool
  public var recalled: Bool
  public var cancelReason: String?

  public init(status: OrderStatus, acknowledged: Bool, recalled: Bool, cancelReason: String?) {
    self.status = status
    self.acknowledged = acknowledged
    self.recalled = recalled
    self.cancelReason = cancelReason
  }

  public init(_ view: OrderView) {
    self.init(status: view.status, acknowledged: view.acknowledged, recalled: view.recalled,
              cancelReason: view.cancelReason)
  }
}

extension OrderStatus: Encodable {
  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()
    try container.encode(rawValue)
  }
}

/// Which card to draw (docs/design/live-activity.html).
public enum OrderCard: Hashable, Sendable {
  case preparing, recalled, ready, onTheWay, collected, cancelled(reason: String?), expired

  /// The reasons staff can pick; anything else shows no reason (never free text).
  static let knownReasons: Set<String> = ["out_of_stock", "kitchen_closed", "order_problem"]

  public init(_ state: OrderCardState) {
    switch state.status {
    case .waiting, .unknown: self = state.recalled ? .recalled : .preparing
    case .ready: self = state.acknowledged ? .onTheWay : .ready
    case .collected: self = .collected
    case .cancelled:
      self = .cancelled(reason: state.cancelReason.flatMap { Self.knownReasons.contains($0) ? $0 : nil })
    case .expired: self = .expired
    }
  }

  /// Lime only ever means READY (rule 8).
  public var isLime: Bool { self == .ready || self == .onTheWay }

  /// Still waiting to be collected: the card is worth starting or keeping.
  public var isOpen: Bool {
    switch self {
    case .preparing, .recalled, .ready, .onTheWay: true
    case .collected, .cancelled, .expired: false
    }
  }
}
