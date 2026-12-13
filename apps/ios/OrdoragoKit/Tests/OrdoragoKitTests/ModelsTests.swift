import Foundation
import Testing
@testable import OrdoragoKit

/// The App Clip reads the same JSON as the customer page (apps/api/src/customer-view.ts).
struct ModelsTests {
  static let preparing = """
    {"number":"034","status":"WAITING","acknowledged":false,"recalled":false,"queuePosition":2,
     "cancelReason":null,"branch":{"code":"gbd7byn4","name":"Kepykla","logoUrl":null,
     "pickupText":"Collect it at the counter"}}
    """

  @Test func `the time the order was placed, when the server sends it`() throws {
    let json = ModelsTests.preparing.replacingOccurrences(
      of: #""number":"034","#, with: #""number":"034","since":"2026-12-13T12:34:56.789Z","#)
    let view = try JSONDecoder().decode(OrderView.self, from: Data(json.utf8))
    let since = try #require(view.sinceDate)
    #expect(abs(since.timeIntervalSince1970 - 1_797_165_296.789) < 0.001)
    let old = try JSONDecoder().decode(OrderView.self, from: Data(ModelsTests.preparing.utf8))
    #expect(old.sinceDate == nil)  // no time: no waiting time shown, never an invented one
  }

  @Test func `decodes an order view`() throws {
    let view = try JSONDecoder().decode(OrderView.self, from: Data(Self.preparing.utf8))
    #expect(view.number == "034")
    #expect(view.status == .waiting)
    #expect(view.queuePosition == 2)
    #expect(view.branch.pickupText == "Collect it at the counter")
  }

  @Test func `a status it doesn't know yet doesn't break the order`() throws {
    let json = Self.preparing.replacingOccurrences(of: "WAITING", with: "ARCHIVED")
    let view = try JSONDecoder().decode(OrderView.self, from: Data(json.utf8))
    #expect(view.status == .unknown)
  }

  @Test func `decodes a branch and ignores fields it doesn't use`() throws {
    let json = """
      {"code":"gbd7byn4","name":"Kepykla","logoUrl":null,"pickupText":"At the counter",
       "defaultLocale":"lt","languages":["lt","en"],"numberFormat":{"kind":"digits"}}
      """
    let branch = try JSONDecoder().decode(Branch.self, from: Data(json.utf8))
    #expect(branch.languages == ["lt", "en"])
    #expect(branch.defaultLocale == "lt")
  }
}
