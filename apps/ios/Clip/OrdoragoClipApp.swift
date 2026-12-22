import OrdoragoKit
import SwiftUI

/// The App Clip a counter QR opens. No install, no account; READY reaches the locked phone.
@main
struct OrdoragoClipApp: App {
  @UIApplicationDelegateAdaptor(OrderDelegate.self) private var delegate
  /// The last counter, so the App Clip reopened from a notification or the App Library
  /// still knows which order to show.
  @AppStorage("ordorago.lastCode") private var lastCode = ""
  @State private var code: String?
  @State private var orders = RecentOrders()

  var body: some Scene {
    WindowGroup {
      Group {
        if let gallery = demoGallery {
          gallery
        } else if let demo = demoRoot {
          demo
        } else if let code = code ?? (lastCode.isEmpty ? nil : lastCode) {
          OrderRoot(code: code, alerts: delegate.alerts).id(code)
            .environment(\.goHome, { goHome() })
        } else {
          // Opened with no link (an App Reviewer, the App Library): scan or type a code,
          // never an empty screen
          HomeScreen(orders: orders, open: open)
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
    code = nil
    lastCode = ""
  }

  private func open(_ code: String?) {
    guard let code else { return }
    self.code = code
    lastCode = code
  }
}
