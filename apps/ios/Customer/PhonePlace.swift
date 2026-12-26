import CoreLocation
import OrdoragoKit

/// Where this iPhone is, asked only at a restaurant that takes orders inside (decision 72),
/// after our own screen said why. One answer, then Core Location is left alone.
final class PhonePlace: NSObject, PlaceFinder {
  // Made on first use: SwiftUI builds this view's values far more often than it needs a place
  private lazy var manager: CLLocationManager = {
    let manager = CLLocationManager()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    return manager
  }()
  private var waiting: CheckedContinuation<Here?, Never>?

  /// The exact place only: an approximate one is kilometres wide and can't say who is inside.
  var granted: Bool {
    switch manager.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways: manager.accuracyAuthorization == .fullAccuracy
    default: false
    }
  }

  func here() async -> Here? {
    // Asked again after they left and came back: the new question takes over
    finish(nil)
    return await withCheckedContinuation { continuation in
      waiting = continuation
      if manager.authorizationStatus == .notDetermined {
        manager.requestWhenInUseAuthorization()
      } else {
        locate()
      }
    }
  }

  private func locate() {
    if granted {
      manager.requestLocation()
    } else {
      finish(nil)
    }
  }

  private func finish(_ here: Here?) {
    waiting?.resume(returning: here)
    waiting = nil
  }
}

// Core Location calls its delegate on the thread that made the manager: the main one
extension PhonePlace: CLLocationManagerDelegate {
  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let decided = manager.authorizationStatus != .notDetermined
    MainActor.assumeIsolated {
      if decided, waiting != nil { locate() }
    }
  }

  nonisolated func locationManager(
    _ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]
  ) {
    // A negative accuracy means iOS doesn't know
    let here = locations.last.flatMap { place in
      place.horizontalAccuracy < 0
        ? nil
        : Here(
          lat: place.coordinate.latitude, lng: place.coordinate.longitude,
          accuracy: place.horizontalAccuracy)
    }
    MainActor.assumeIsolated { finish(here) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
    MainActor.assumeIsolated { finish(nil) }
  }
}
