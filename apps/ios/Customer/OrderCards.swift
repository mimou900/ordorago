import ActivityKit
import Foundation
import OrdoragoKit

/// Keeps the order card (Live Activity) in line with the order the App Clip shows: started
/// when an open order is known, updated on every change while the App Clip runs, ended when
/// the order is over. Its push token goes to the server once, so pushes keep it current
/// while the App Clip is closed.
@MainActor
final class OrderCards {
  private var registration = AlertRegistration()
  private var watching: Set<String> = []

  func sync(info: OrderCardInfo, state: OrderCardState, token: String) async {
    let card = OrderCard(state)
    // Another order at this counter (the number was changed): that card goes now
    await Self.endOthers(code: info.code, keeping: info.number)

    guard card.isOpen else {
      // Collected stays for the 2-minute undo, cancelled and expired for 15 minutes
      let keep: TimeInterval = card == .collected ? 120 : 15 * 60
      await Self.end(info: info, state: state, after: keep)
      return
    }
    if await Self.update(info: info, state: state) {
      if let current = Activity<OrderActivity>.activities.first(where: { $0.attributes.info == info }) {
        watch(current, token: token, language: info.language)
      }
      return
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    do {
      let activity = try Activity.request(
        attributes: OrderActivity(info: info),
        content: ActivityContent(state: state, staleDate: nil),
        pushType: .token)
      watch(activity, token: token, language: info.language)
    } catch {
      // Not allowed now (Live Activities off, too many): the App Clip still alerts
    }
  }

  // iOS's card calls run off the main actor, each on a card it looks up itself, so no card
  // object is shared across actors (Swift 6 data-race safety).

  @concurrent private static func endOthers(code: String, keeping number: String) async {
    for old in Activity<OrderActivity>.activities
    where old.attributes.info.code == code && old.attributes.info.number != number {
      await old.end(nil, dismissalPolicy: .immediate)
    }
  }

  @concurrent private static func end(info: OrderCardInfo, state: OrderCardState, after: TimeInterval) async {
    guard let card = Activity<OrderActivity>.activities.first(where: { $0.attributes.info == info }) else { return }
    await card.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(.now + after))
  }

  /// Brings an existing card up to date. False when there is no card for this order yet.
  @concurrent private static func update(info: OrderCardInfo, state: OrderCardState) async -> Bool {
    guard let card = Activity<OrderActivity>.activities.first(where: { $0.attributes.info == info }) else {
      return false
    }
    if card.content.state != state {
      await card.update(ActivityContent(state: state, staleDate: nil))
    }
    return true
  }

  private func watch(_ activity: Activity<OrderActivity>, token: String, language: String) {
    guard watching.insert(activity.id).inserted else { return }
    Task { [weak self] in
      for await pushToken in activity.pushTokenUpdates {
        await self?.handOver(order: token, pushToken: pushToken, language: language)
      }
    }
  }

  private func handOver(order: String, pushToken: Data, language: String) async {
    guard let pending = registration.next(order: order, device: pushToken) else { return }
    do {
      try await PublicAPI.configured.subscribeCard(
        token: order, pushToken: pushToken, locale: language, app: AppKind.current)
    } catch {
      registration.failed(pending)
    }
  }
}
