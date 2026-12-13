import Foundation
import Testing
@testable import OrdoragoKit

struct StringsTests {
  @Test(arguments: [
    (["fr-FR", "en"], ["lt", "fr", "en"], "lt", "fr"),  // the phone's language, offered
    (["de-DE"], ["lt", "en"], "lt", "lt"),  // not offered: the branch's main language
    (["en-GB"], ["lt"], "lt", "lt"),  // offered languages only
    (["lt"], ["lt", "de"], "de", "lt"),
    (["de"], ["de"], "de", "en"),  // nothing live offered: English
  ])
  func `the language follows the phone when the branch offers it, as on the web`(
    preferred: [String], offered: [String], main: String, expected: String
  ) {
    #expect(chooseLanguage(preferred: preferred, offered: offered, main: main) == expected)
  }

  @Test func `texts with fields and plurals, in the chosen language`() {
    let lt = Strings(language: "lt")
    #expect(lt.plural("customer.preparing.queue", 1).contains("užsakymas"))
    #expect(lt.plural("customer.preparing.queue", 3).contains("užsakymai"))
    #expect(lt.plural("customer.preparing.queue", 10).contains("užsakymų"))
    #expect(Strings(language: "en")("customer.titles.order", "034") == "Order #034")
    #expect(Strings(language: "fr")("customer.ready.coming") != "customer.ready.coming")
  }

  @Test func `the brand fonts are in the package`() {
    #expect(Fonts.urls.count == 2)
  }
}

@MainActor
struct AlertRegistrationTests {
  @Test func `each order is handed the phone's APNs token once`() {
    var registration = AlertRegistration()
    #expect(registration.next(order: "A", device: nil) == nil)  // no APNs token yet
    #expect(registration.next(order: nil, device: Data([1])) == nil)  // no order yet
    #expect(registration.next(order: "A", device: Data([1])) == .init(order: "A", device: Data([1])))
    #expect(registration.next(order: "A", device: Data([1])) == nil)
    // A new APNs token (iOS may change it) is handed over again
    #expect(registration.next(order: "A", device: Data([2])) == .init(order: "A", device: Data([2])))
    #expect(registration.next(order: "B", device: Data([2])) == .init(order: "B", device: Data([2])))
  }

  @Test func `a failed hand-over is tried again`() {
    var registration = AlertRegistration()
    let first = registration.next(order: "A", device: Data([1]))
    registration.failed(first!)
    #expect(registration.next(order: "A", device: Data([1])) != nil)
  }
}
