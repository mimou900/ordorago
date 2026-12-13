import OrdoragoKit
import SwiftUI

/// The App Clip a counter QR opens. No install, no account; READY reaches the locked phone.
@main
struct OrdoragoClipApp: App {
  @UIApplicationDelegateAdaptor(ClipDelegate.self) private var delegate
  /// The last counter, so the App Clip reopened from a notification or the App Library
  /// still knows which order to show.
  @AppStorage("ordorago.lastCode") private var lastCode = ""
  @State private var code: String?

  var body: some Scene {
    WindowGroup {
      Group {
        if let gallery = demoGallery {
          gallery
        } else if let demo = demoRoot {
          demo
        } else if let code = code ?? (lastCode.isEmpty ? nil : lastCode) {
          ClipRoot(code: code, alerts: delegate.alerts).id(code)
        } else {
          Brand.ink.ignoresSafeArea().preferredColorScheme(.dark)
        }
      }
      .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
        if let url = activity.webpageURL { open(branchCode(from: url)) }
      }
      .onOpenURL { url in open(branchCode(from: url)) }
      .onChange(of: delegate.alerts.openedCode) { _, opened in open(opened) }
    }
  }

  private var demoGallery: AnyView? {
    #if DEBUG
      if let screen = Demo.screen, screen.hasPrefix("cards") { return AnyView(CardGallery(page: screen)) }
    #endif
    return nil
  }

  private var demoRoot: ClipRoot? {
    #if DEBUG
      if let screen = Demo.screen {
        if delegate.alerts.status != .ephemeral { delegate.alerts.status = .ephemeral }
        return ClipRoot(code: "gbd7byn4", alerts: delegate.alerts,
                        service: DemoService(screen: screen), tokens: DemoTokens(screen: screen))
      }
    #endif
    return nil
  }

  private func open(_ code: String?) {
    guard let code else { return }
    self.code = code
    lastCode = code
  }
}

/// One counter's order: the screens, the live connection, and the alert hand-over.
struct ClipRoot: View {
  let code: String
  @Bindable var alerts: AlertsHub
  @State private var model: OrderModel
  @State private var registration = AlertRegistration()
  @State private var cards = OrderCards()
  @Environment(\.scenePhase) private var phase

  private static let api = PublicAPI.configured

  init(code: String, alerts: AlertsHub, service: (any OrderService)? = nil,
       tokens: (any TokenStore)? = nil) {
    self.code = code
    self.alerts = alerts
    _model = State(initialValue: OrderModel(
      code: code, service: service ?? Self.api, tokens: tokens ?? SavedOrders()))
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
      .task {
        if alerts.status != .ephemeral { await alerts.refreshStatus() }
        await model.start()
      }
      .onChange(of: phase) { _, now in
        switch now {
        case .active:
          Task {
            await alerts.refreshStatus()
            await model.resume()  // rule 9: the status first, then the stream
          }
        case .background: model.pause()
        default: break
        }
      }
      .onChange(of: model.screen) { before, after in
        if after == .ready, before != .ready {
          alerts.ringReady()
          AccessibilityNotification.Announcement(t("customer.ready.title")).post()
        }
        if after.isFinal || after == .collected { alerts.orderOver() }
      }
      .task(id: "\(model.token ?? "")|\(alerts.deviceToken.map(hexToken) ?? "")") {
        await handOver()
      }
      .task(id: cardKey) { await syncCard() }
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

  /// READY on the locked phone: the order's server learns this App Clip's APNs token.
  private func handOver() async {
    guard let pending = registration.next(order: model.token, device: alerts.deviceToken) else { return }
    do {
      try await Self.api.subscribe(token: pending.order, deviceToken: pending.device, locale: t.language)
    } catch {
      registration.failed(pending)
    }
  }
}
