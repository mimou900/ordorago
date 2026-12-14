import Foundation

/// Where the App Clip keeps the order it follows, per counter, so reopening it shows the
/// order again instead of asking for the number.
@MainActor
public protocol TokenStore {
  func load(code: String) -> String?
  func save(_ token: String, code: String)
  func forget(code: String)
}

/// One order this phone follows or followed in the last 24 hours.
public struct SavedOrder: Sendable, Equatable, Identifiable {
  public let code: String
  public let token: String
  public let savedAt: Date
  public var id: String { code }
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

  /// Every order still saved on this phone, newest first: the full app's "Your orders".
  /// Expired ones are deleted on the way, as `load` does.
  public func recent() -> [SavedOrder] {
    let prefix = "ordorago.order."
    return defaults.dictionaryRepresentation().keys
      .filter { $0.hasPrefix(prefix) }
      .compactMap { key -> SavedOrder? in
        guard let code = counterCode(String(key.dropFirst(prefix.count))),
              let token = load(code: code),
              let at = defaults.dictionary(forKey: key)?["at"] as? Double
        else { return nil }
        return SavedOrder(code: code, token: token, savedAt: Date(timeIntervalSince1970: at))
      }
      .sorted { $0.savedAt > $1.savedAt }
  }
}
