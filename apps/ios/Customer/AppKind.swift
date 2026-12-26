import OrdoragoKit
import SwiftUI

/// Which app this build is: the App Clip, or the full app (the `FULL_APP` flag, set only in
/// the Ordorago target). The order screens are the same; the server needs to know which app a
/// push token belongs to, and only the full app asks for alerts and may ring through Focus.
enum AppKind {
  #if FULL_APP
    static let current: IosApp = .full
  #else
    static let current: IosApp = .clip
  #endif
}

/// A way back from an order to the home screen (scan or type a code). Nil where there is no
/// home, as in the demo screens. Main-actor closures are Sendable, so the key is safe to share.
nonisolated private struct GoHomeKey: EnvironmentKey {
  static var defaultValue: (@MainActor () -> Void)? { nil }
}

extension EnvironmentValues {
  var goHome: (@MainActor () -> Void)? {
    get { self[GoHomeKey.self] }
    set { self[GoHomeKey.self] = newValue }
  }
}

nonisolated private struct RestaurantLogoKey: EnvironmentKey {
  static let defaultValue: URL? = nil
}

extension EnvironmentValues {
  /// The logo of the restaurant on screen, if it has its own (decision 73).
  var restaurantLogo: URL? {
    get { self[RestaurantLogoKey.self] }
    set { self[RestaurantLogoKey.self] = newValue }
  }
}
