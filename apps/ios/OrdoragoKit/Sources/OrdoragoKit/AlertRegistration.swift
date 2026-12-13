import Foundation

/// Decides when the App Clip hands its APNs token to the server: once per order and token,
/// again if iOS issues a new token or a hand-over failed.
public struct AlertRegistration: Sendable {
  public struct Pending: Sendable, Equatable {
    public var order: String
    public var device: Data
  }

  private var done: Set<String> = []
  public init() {}

  private func key(_ p: Pending) -> String { "\(p.order):\(hexToken(p.device))" }

  /// What to send now, if anything. Marks it sent; call `failed` if it didn't go through.
  public mutating func next(order: String?, device: Data?) -> Pending? {
    guard let order, let device else { return nil }
    let pending = Pending(order: order, device: device)
    guard done.insert(key(pending)).inserted else { return nil }
    return pending
  }

  public mutating func failed(_ pending: Pending) {
    done.remove(key(pending))
  }
}
