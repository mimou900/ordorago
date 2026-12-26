import OrdoragoKit
import SwiftUI

/// One counter's order: the screens, the live connection, and the alert hand-over.
struct OrderRoot: View {
  /// The counter, and what its code or link opens there.
  let invocation: Invocation
  @Bindable var alerts: AlertsHub
  @State private var model: OrderModel
  @State private var registration = AlertRegistration()
  @State private var cards = OrderCards()
  @Environment(\.scenePhase) private var phase

  private static let api = PublicAPI.configured

  private var code: String { invocation.code }

  init(_ invocation: Invocation, alerts: AlertsHub, service: (any OrderService)? = nil,
       tokens: (any TokenStore)? = nil) {
    self.invocation = invocation
    self.alerts = alerts
    _model = State(initialValue: OrderModel(
      code: invocation.code, service: service ?? Self.api, tokens: tokens ?? SavedOrders(),
      places: PhonePlace()))
  }

  private var t: Strings {
    let branch = model.branch
    return Strings(language: chooseLanguage(
      preferred: Locale.preferredLanguages,
      offered: branch?.languages ?? liveLanguages,
      main: branch?.defaultLocale ?? "en"))
  }

  var body: some View {
    OrderScreens(model: model, alerts: alerts, t: t)
      .environment(\.locale, t.locale)
      // Dark status bar text on the Lime READY screen, light text on Ink everywhere else
      .preferredColorScheme(model.screen == .ready || model.screen == .onTheWay ? .light : .dark)
      .environment(\.restaurantLogo, model.branch?.logo)
      .task {
        if alerts.status != .ephemeral { await alerts.refreshStatus() }
        await model.start(
          ticket: invocation.ticket, number: invocation.number, scanned: invocation.scanned)
      }
      .onChange(of: phase) { _, now in
        switch now {
        case .active:
          Task {
            await alerts.refreshStatus()
            await model.resume()  // rule 9: the status first, then the stream
            if model.screen == .ready { alerts.startRinging() }
          }
        case .background:
          // The notifications ring from here on; the app can't while it's away
          alerts.stopRinging()
          model.pause()
        default: break
        }
      }
      .onChange(of: model.screen) { before, after in
        if after == .ready, before != .ready {
          alerts.startRinging()
          AccessibilityNotification.Announcement(t("customer.ready.title")).post()
        }
        // "I'm coming", a recall or the end of the order: the ringing stops
        if after != .ready { alerts.stopRinging() }
        if after.isFinal || after == .collected { alerts.orderOver() }
      }
      .task(id: "\(model.token ?? "")|\(alerts.deviceToken.map(hexToken) ?? "")") {
        await handOver()
      }
      .task(id: cardKey) { await syncCard() }
      // Joined (or back to a saved order): iOS's notification question, once
      .task(id: model.token) {
        if model.token != nil { await alerts.askOnJoin() }
      }
  }

  /// What the order card shows; a change brings the card in line.
  private var cardKey: String {
    "\(model.token ?? "")|\(model.number ?? "")|\(String(describing: model.card))|\(t.language)"
  }

  /// The order card on the Lock Screen. Needs the real time the order was placed: without
  /// it there is no card rather than an invented waiting time (rule 10).
  private func syncCard() async {
    guard
      let token = model.token, let number = model.number, let state = model.card,
      let since = model.since, let branch = model.branch
    else { return }
    let info = OrderCardInfo(
      code: code, number: number, branchName: branch.name,
      pickupText: model.pickupText ?? branch.pickupText, language: t.language, since: since)
    await cards.sync(info: info, state: state, token: token)
  }

  /// READY on the locked phone: the order's server learns this app's APNs token, and which
  /// app it is (the App Clip or the full app).
  private func handOver() async {
    guard let pending = registration.next(order: model.token, device: alerts.deviceToken) else { return }
    do {
      try await Self.api.subscribe(
        token: pending.order, deviceToken: pending.device, locale: t.language, app: AppKind.current)
    } catch {
      registration.failed(pending)
    }
  }
}
