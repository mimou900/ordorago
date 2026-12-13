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
    let all = Activity<OrderActivity>.activities
    // Another order at this counter (the number was changed): that card goes now
    for old in all where old.attributes.info.code == info.code && old.attributes.info.number != info.number {
      await old.end(nil, dismissalPolicy: .immediate)
    }
    let current = all.first { $0.attributes.info == info }

    guard card.isOpen else {
      // Collected stays for the 2-minute undo, cancelled and expired for 15 minutes
      let keep: TimeInterval = card == .collected ? 120 : 15 * 60
      await current?.end(ActivityContent(state: state, staleDate: nil),
                         dismissalPolicy: .after(.now + keep))
      return
    }
    if let current {
      if current.content.state != state {
        await current.update(ActivityContent(state: state, staleDate: nil))
      }
      watch(current, token: token, language: info.language)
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
      try await PublicAPI.configured.subscribeCard(token: order, pushToken: pushToken, locale: language)
    } catch {
      registration.failed(pending)
    }
  }
}
