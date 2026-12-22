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
  /// Ask iOS's question once, when the customer joins an order (off for the screenshot demos)
  var asksOnJoin = true
  private var asked = false
  /// READY is on screen and the phone rings until "I'm coming".
  private(set) var ringing = false
  private var ringTask: Task<Void, Never>?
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
  /// Not asked yet, or only an App Clip's 8-hour permission: "Turn on alerts" first, pager
  /// mode second. The 8 hours rang silently on a locked iPhone (device test, 14 Dec 2026), so
  /// the App Clip asks like the full app (Apple's "Request explicit permission"); a yes rings.
  var offersPush: Bool { !pager && (status == .notDetermined || status == .ephemeral) }
  /// Without notifications, the phone can still be a pager.
  var offersPager: Bool { !notificationsOn && !pager && status != .notDetermined }

  func refreshStatus() async {
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    status = settings.authorizationStatus
  }

  /// The customer has joined an order: ask iOS's question once, right then, so READY rings
  /// on the locked phone. A no keeps "Turn on alerts" and pager mode on offer (App Review 4.5.4).
  func askOnJoin() async {
    guard asksOnJoin, !asked, !pager, status == .notDetermined || status == .ephemeral else { return }
    asked = true
    await requestAlerts()
  }

  /// iOS's one question: when an order is joined, or when the customer taps "Turn on alerts".
  /// A no leaves pager mode on offer: alerts are never required (App Review 4.5.4).
  func requestAlerts() async {
    _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    await refreshStatus()
  }

  /// READY on screen: the pager sound on repeat unless muted, and a buzz every 2.5 s, until
  /// "I'm coming" (or the reminders' end, as on a locked phone). Mute silences the sound, not
  /// the buzz.
  func startRinging() {
    guard !ringing else { return }
    ringing = true
    ringTask = Task { [weak self] in
      let started = ContinuousClock.now
      while !Task.isCancelled, let self, ContinuousClock.now - started < Self.ringFor {
        // One pager sound (5 s), buzzing at its start and halfway through
        if !self.muted, let chime = Self.chime { AudioServicesPlaySystemSound(chime) }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        try? await Task.sleep(for: .seconds(2.5))
        guard !Task.isCancelled else { break }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        try? await Task.sleep(for: .seconds(2.5))
      }
      // Ran its time out (a stopped ring was cancelled, and a new one may have started)
      if !Task.isCancelled { self?.ringing = false }
    }
  }

  func stopRinging() {
    ringing = false
    ringTask?.cancel()
    ringTask = nil
  }

  /// As long as the server's reminders: the first alert and sixty more, 5 s apart.
  private static let ringFor = Duration.seconds(305)
  private static let chime: SystemSoundID? = {
    guard let url = Bundle.main.url(forResource: "chime", withExtension: "caf") else { return nil }
    var id: SystemSoundID = 0
    return AudioServicesCreateSystemSoundID(url as CFURL, &id) == kAudioServicesNoError ? id : nil
  }()

  /// The order is over: the screen may sleep again.
  func orderOver() {
    pager = false
    stopRinging()
  }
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

  // Both answers go back on the main thread. The async forms of these two methods hand iOS
  // its reply from a background thread, and UIKit stops the app for that ("Call must be made
  // on main thread"): the App Clip closed each time a notification was tapped (device test,
  // 15 Dec 2026).

  /// Open: the READY screen already rings on its own, so the notification stays quiet.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void
  ) {
    Task { @MainActor in
      completionHandler(self.alerts.muted || self.alerts.ringing ? [] : [.sound])
    }
  }

  /// Tapped: open the order of the counter the notification was for.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping @Sendable () -> Void
  ) {
    let code = (response.notification.request.content.userInfo["code"] as? String).flatMap { counterCode($0) }
    Task { @MainActor in
      if let code { self.alerts.openedCode = code }
      completionHandler()
    }
  }
}
