import ActivityKit
import OrdoragoKit
import SwiftUI
import WidgetKit

/// The order card on the Lock Screen and in the Dynamic Island
/// (docs/design/live-activity.html, approved 2026-12-13).
@main
struct OrderCardWidgets: WidgetBundle {
  init() { Fonts.register() }
  var body: some Widget { OrderCardWidget() }
}

struct OrderCardWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: OrderActivity.self) { context in
      let info = context.attributes.info
      let card = OrderCard(context.state)
      OrderCardView(info: info, state: context.state) {
        Button(intent: ComingIntent(code: info.code)) { ComingLabel(t: Strings(language: info.language)) }
          .buttonStyle(.plain)
      }
      .activityBackgroundTint(card.isLime ? Brand.signalLime : Brand.ink)
      .activitySystemActionForegroundColor(card.isLime ? Brand.ink : Brand.pearl)
      .widgetURL(orderURL(info.code))
    } dynamicIsland: { context in
      let info = context.attributes.info
      let card = OrderCard(context.state)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.bottom) {
          IslandExpanded(info: info, state: context.state) {
            Button(intent: ComingIntent(code: info.code)) {
              ComingLabel(t: Strings(language: info.language), onBlack: true)
            }
            .buttonStyle(.plain)
          }
        }
      } compactLeading: {
        IslandNumber(info: info, state: context.state)
      } compactTrailing: {
        IslandStatus(info: info, state: context.state)
      } minimal: {
        IslandDot(card: card)
      }
      .keylineTint(card.isLime ? Brand.signalLime : Brand.amber)
      .widgetURL(orderURL(info.code))
    }
  }

  /// Tapping the card opens the App Clip on this counter's order.
  private func orderURL(_ code: String) -> URL? {
    counterCode(code).flatMap { URL(string: "https://ordorago.com/r/\($0)") }
  }
}
