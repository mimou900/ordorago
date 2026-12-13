// Compiled into both the App Clip and its order card extension: iOS matches a Live Activity
// and its buttons by these exact types.
import ActivityKit
import AppIntents
import OrdoragoKit

/// The order card (Live Activity). The fixed part is set by the App Clip; the state comes
/// from the App Clip while open and from the server's pushes while closed.
nonisolated struct OrderActivity: ActivityAttributes {
  typealias ContentState = OrderCardState
  var info: OrderCardInfo
}

/// "I'm coming" on the card. Runs in the App Clip, which finds the order through its counter
/// code: the card never holds the order's token.
struct ComingIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "customer.ready.coming"
  static let isDiscoverable = false

  @Parameter(title: "customer.order.yourOrder")
  var code: String

  init() {}
  init(code: String) { self.code = code }

  @MainActor
  func perform() async throws -> some IntentResult {
    guard let code = counterCode(code), let token = SavedOrders().load(code: code) else {
      return .result()
    }
    let view = try await PublicAPI.configured.acknowledge(token: token)
    await Self.show(OrderCardState(view), code: code)
    return .result()
  }

  /// The card turns to "on the way" at once; the server's push confirms it.
  @concurrent private static func show(_ state: OrderCardState, code: String) async {
    for activity in Activity<OrderActivity>.activities where activity.attributes.info.code == code {
      await activity.update(ActivityContent(state: state, staleDate: nil))
    }
  }
}
