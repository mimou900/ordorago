import Foundation

/// Where the App Clip keeps the order it follows, per counter, so reopening it shows the
/// order again instead of asking for the number.
@MainActor
public protocol TokenStore {
  func load(code: String) -> String?
  func save(_ token: String, code: String)
  func forget(code: String)
}

/// Kept 24 hours, like the customer page (apps/web/src/customer/client.ts).
@MainActor
public final class SavedOrders: TokenStore {
  static let keep: TimeInterval = 24 * 60 * 60
  private let defaults: UserDefaults
  private let now: () -> Date

  public init(defaults: UserDefaults = .standard, now: @escaping () -> Date = Date.init) {
    self.defaults = defaults
    self.now = now
  }

  private func key(_ code: String) -> String { "ordorago.order.\(code)" }

  /// The saved token, if still fresh. An expired or damaged one is deleted (rule 4: nothing
  /// kept past the order).
  public func load(code: String) -> String? {
    guard let saved = defaults.dictionary(forKey: key(code)) else { return nil }
    guard
      let token = saved["token"] as? String, isOrderToken(token),
      let at = saved["at"] as? Double,
      now().timeIntervalSince1970 - at <= Self.keep
    else {
      forget(code: code)
      return nil
    }
    return token
  }

  public func save(_ token: String, code: String) {
    defaults.set(["token": token, "at": now().timeIntervalSince1970], forKey: key(code))
  }

  public func forget(code: String) {
    defaults.removeObject(forKey: key(code))
  }
}
