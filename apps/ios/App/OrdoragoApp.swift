import OrdoragoKit
import SwiftUI

/// The customer app (Task 21a). It does everything the App Clip does, as App Review asks
/// (guideline 2.5.16), and replaces it on this phone once installed: counter links open here.
/// Unlike the App Clip, it asks once for alerts, and its READY rings through Focus modes
/// (Time Sensitive, decision 46). The staff app comes later, as its own app.
@main
struct OrdoragoApp: App {
  @UIApplicationDelegateAdaptor(OrderDelegate.self) private var delegate
  @State private var opened: Invocation?
  @State private var orders = RecentOrders()

  var body: some Scene {
    WindowGroup {
      Group {
        if let demo = demoScreen {
          demo
        } else if let opened {
          // A new scan at the same counter starts afresh: its ticket is another order
          OrderRoot(code: opened.code, ticket: opened.ticket, alerts: delegate.alerts).id(opened)
            .environment(\.goHome, { self.opened = nil })
        } else {
          HomeScreen(orders: orders, open: open)
        }
      }
      .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
        if let url = activity.webpageURL { open(Invocation(url: url)) }
      }
      .onOpenURL { url in open(Invocation(url: url)) }
      .onChange(of: delegate.alerts.openedCode) { _, code in if let code { open(code) } }
    }
  }

  private func open(_ code: String) { open(Invocation(code: code)) }

  private func open(_ invocation: Invocation?) {
    guard let invocation else { return }
    opened = invocation
  }

  /// Debug builds only (`-OrdoragoDemo`): the home screen and the alerts offer, with made-up
  /// data, for CI's screenshots.
  private var demoScreen: AnyView? {
    #if DEBUG
      guard let screen = Demo.screen else { return nil }
      switch screen {
      case "home":
        return AnyView(HomeScreen(orders: RecentOrders(rows: []), open: { _ in }))
      case "homeOrders":
        return AnyView(HomeScreen(orders: RecentOrders(rows: [
          .init(code: "gbd7byn4", number: "034", branch: "Kepykla", status: .ready),
          .init(code: "hhkm3456", number: "112", branch: "Café Rūta", status: .waiting),
          .init(code: "pqrs7892", number: "087", branch: "Kepykla", status: .collected),
        ]), open: { _ in }))
      default:
        // The offer card, not iOS's own question over it
        if delegate.alerts.asksOnJoin { delegate.alerts.asksOnJoin = false }
        return AnyView(
          OrderRoot(code: "gbd7byn4", alerts: delegate.alerts,
                    service: DemoService(screen: screen), tokens: DemoTokens(screen: screen))
            .environment(\.goHome, {}))
      }
    #else
      return nil
    #endif
  }
}
