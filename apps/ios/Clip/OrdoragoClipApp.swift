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
        Brand.ink.ignoresSafeArea()
        Text(verbatim: code ?? "ORDORAGO")
          .font(.largeTitle.bold())
          .foregroundStyle(Brand.pearl)
      }
      .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
        if let url = activity.webpageURL { code = branchCode(from: url) }
      }
      .onOpenURL { url in code = branchCode(from: url) }
    }
  }
}
