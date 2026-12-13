import SwiftUI

/// The parent app. Customers never need it: the App Clip does their job. It holds the
/// staff app later; for now it shows the logo only.
@main
struct OrdoragoApp: App {
  var body: some Scene {
    WindowGroup {
      ZStack {
        Color(red: 0x14 / 255, green: 0x16 / 255, blue: 0x1F / 255).ignoresSafeArea()
        Text(verbatim: "ORDORAGO")  // the brand name, the same in every language
          .font(.largeTitle.bold())
          .foregroundStyle(Color(red: 0xF6 / 255, green: 0xF4 / 255, blue: 0xEE / 255))
      }
    }
  }
}
