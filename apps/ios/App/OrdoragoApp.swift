import OrdoragoKit
import SwiftUI

/// The parent app. Customers never need it: the App Clip does their job. It holds the
/// staff app later; for now it shows the logo only.
@main
struct OrdoragoApp: App {
  var body: some Scene {
    WindowGroup {
      ZStack {
        Brand.ink.ignoresSafeArea()
        Text(verbatim: "ORDORAGO")  // the brand name, the same in every language
          .font(.largeTitle.bold())
          .foregroundStyle(Brand.pearl)
      }
    }
  }
}
