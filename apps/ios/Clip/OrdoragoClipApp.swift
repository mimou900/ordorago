import OrdoragoKit
import SwiftUI

/// The App Clip a counter QR opens. No install, no account; READY reaches the locked phone.
@main
struct OrdoragoClipApp: App {
  @UIApplicationDelegateAdaptor(OrderDelegate.self) private var delegate
  /// The last counter, so the App Clip reopened from a notification or the App Library
  /// still knows which order to show.
  @AppStorage("ordorago.lastCode") private var lastCode = ""
  @State private var opened: Invocation?
  @State private var orders = RecentOrders()

  var body: some Scene {
    WindowGroup {
      Group {
        if let gallery = demoGallery {
          gallery
        } else if let demo = demoRoot {
          demo
        } else if let opened = opened ?? (lastCode.isEmpty ? nil : Invocation(code: lastCode)) {
          // A new scan at the same counter starts afresh: its ticket is another order
          OrderRoot(code: opened.code, ticket: opened.ticket, alerts: delegate.alerts).id(opened)
            .environment(\.goHome, { goHome() })
        } else {
          // Opened with no link (an App Reviewer, the App Library): scan or type a code,
          // never an empty screen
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

  private var demoGallery: AnyView? {
    #if DEBUG
      if let screen = Demo.screen, screen.hasPrefix("cards") { return AnyView(CardGallery(page: screen)) }
      // Preparing in the space an iPhone SE has, for the CI screenshots
      if Demo.screen == "preparingSmall", let root = demoRoot {
        return AnyView(
          root.frame(width: 375, height: 647).clipped()
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.gray))
      }
    #endif
    return nil
  }

  private var demoRoot: OrderRoot? {
    #if DEBUG
      if let screen = Demo.screen {
        if delegate.alerts.asksOnJoin {
          delegate.alerts.status = .authorized
          delegate.alerts.asksOnJoin = false
        }
        return OrderRoot(code: "gbd7byn4", alerts: delegate.alerts,
                        service: DemoService(screen: screen), tokens: DemoTokens(screen: screen))
      }
    #endif
    return nil
  }

  private func goHome() {
    opened = nil
    lastCode = ""
  }

  private func open(_ code: String) { open(Invocation(code: code)) }

  private func open(_ invocation: Invocation?) {
    guard let invocation else { return }
    opened = invocation
    lastCode = invocation.code
  }
}
