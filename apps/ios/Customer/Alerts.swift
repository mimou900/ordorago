import AudioToolbox
import OrdoragoKit
import SwiftUI
import UIKit
import UserNotifications

/// The alert state: the APNs token, whether notifications reach the locked phone (an App Clip
/// gets 8 hours without a prompt; the full app asks once), pager mode, and the mute button.
@Observable
final class AlertsHub {
  var deviceToken: Data?
  var status: UNAuthorizationStatus = .notDetermined
  /// The counter a tapped notification was for, when the App Clip opens from it.
  var openedCode: String?

  var muted: Bool = UserDefaults.standard.bool(forKey: "ordorago.muted") {
    didSet { UserDefaults.standard.set(muted, forKey: "ordorago.muted") }
  }

  /// Pager mode: the screen stays on, so READY rings with the App Clip open.
  var pager = false {
    didSet { UIApplication.shared.isIdleTimerDisabled = pager }
  }

  var notificationsOn: Bool { status == .ephemeral || status == .authorized || status == .provisional }
  /// The full app hasn't asked yet: it offers alerts first, pager mode second.
  var offersPush: Bool { AppKind.current == .full && status == .notDetermined && !pager }
  /// Without notifications, the phone can still be a pager.
  var offersPager: Bool { !notificationsOn && !pager && status != .notDetermined }

  func refreshStatus() async {
    status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
  }

  /// The full app's one question, asked only when the customer taps "Turn on alerts". A no
  /// leaves pager mode on offer: alerts are never required (App Review 4.5.4).
  func requestAlerts() async {
    _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    await refreshStatus()
  }

  /// READY while the App Clip is open: a haptic, and a sound unless muted.
  func ringReady() {
    UINotificationFeedbackGenerator().notificationOccurred(.success)
    if !muted { AudioServicesPlayAlertSound(SystemSoundID(1005)) }
  }

  /// The order is over: the screen may sleep again.
  func orderOver() { pager = false }
}

/// Registers for APNs at launch and handles notifications while the app is open or when one
/// is tapped. Shared by the App Clip and the full app.
final class OrderDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  let alerts = AlertsHub()

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    Fonts.register()
    UNUserNotificationCenter.current().delegate = self
    application.registerForRemoteNotifications()
    return true
  }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    alerts.deviceToken = deviceToken
  }

  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
    // No APNs (the simulator, or no network yet): the App Clip still follows the order live
  }

  /// Open: the screen already shows READY and rings; the notification only adds its sound.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    let muted = await MainActor.run { alerts.muted }
    return muted ? [] : [.sound]
  }

  /// Tapped: open the order of the counter the notification was for.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
  ) async {
    let code = (response.notification.request.content.userInfo["code"] as? String).flatMap { counterCode($0) }
    await MainActor.run {
      if let code { alerts.openedCode = code }
    }
  }
}
