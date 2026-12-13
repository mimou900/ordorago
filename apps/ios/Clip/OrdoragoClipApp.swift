import OrdoragoKit
import SwiftUI

/// The App Clip a counter QR opens. For now it only reads which counter it was opened for;
/// following the order comes in the next PR.
@main
struct OrdoragoClipApp: App {
  @State private var code: String?

  var body: some Scene {
    WindowGroup {
      ZStack {
        Color(red: 0x14 / 255, green: 0x16 / 255, blue: 0x1F / 255).ignoresSafeArea()
        Text(verbatim: code ?? "ORDORAGO")
          .font(.largeTitle.bold())
          .foregroundStyle(Color(red: 0xF6 / 255, green: 0xF4 / 255, blue: 0xEE / 255))
      }
      .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
        if let url = activity.webpageURL { code = branchCode(from: url) }
      }
      .onOpenURL { url in code = branchCode(from: url) }
    }
  }
}
