/// What the App Clip shows for an order: the same rules as the customer page.
public enum OrderScreen: Sendable, Equatable {
  case loading
  case connect
  case notFound
  case unavailable
  case preparing(queuePosition: Int?)
  /// READY was taken back ("Almost!", decision 28)
  case recalled
  case ready
  /// READY with "I'm coming" recorded (rule 1)
  case onTheWay
  case collected
  case cancelled(reason: String?)
  case expired

  /// The screen for an order, or nil for a status this version doesn't know.
  public init?(_ view: OrderView) {
    switch view.status {
    case .waiting: self = view.recalled ? .recalled : .preparing(queuePosition: view.queuePosition)
    case .ready: self = view.acknowledged ? .onTheWay : .ready
    case .collected: self = .collected
    case .cancelled: self = .cancelled(reason: view.cancelReason)
    case .expired: self = .expired
    case .unknown: return nil
    }
  }

  /// Nothing can change any more. Collected isn't final: staff can undo it for 2 minutes.
  public var isFinal: Bool {
    switch self {
    case .cancelled, .expired: true
    default: false
    }
  }
}
