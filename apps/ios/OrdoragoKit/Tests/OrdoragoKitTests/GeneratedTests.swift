import Foundation
import Testing
@testable import OrdoragoKit

/// The texts and colours come from the web's files (scripts/generate.ts): check they reach
/// the package's bundle and keep their meaning.
struct GeneratedTests {
  private func text(_ key: String, in language: String) throws -> String {
    let path = try #require(Bundle.module.path(forResource: language, ofType: "lproj"))
    let bundle = try #require(Bundle(path: path))
    return bundle.localizedString(forKey: key, value: "missing", table: nil)
  }

  @Test(arguments: [
    ("en", "Your order is ready!"),
    ("fr", "Votre commande est prête !"),
  ])
  func `the READY title is in each pilot language`(language: String, expected: String) throws {
    #expect(try text("customer.ready.title", in: language) == expected)
  }

  @Test func `fields keep their place, as numbered arguments`() throws {
    let format = try text("customer.titles.order", in: "en")
    #expect(String(format: format, "034") == "Order #034")
  }

  @Test func `the queue count follows the plural rules`() throws {
    let path = try #require(Bundle.module.path(forResource: "en", ofType: "lproj"))
    let bundle = try #require(Bundle(path: path))
    let format = bundle.localizedString(forKey: "customer.preparing.queue", value: nil, table: nil)
    #expect(String.localizedStringWithFormat(format, 1) == "1 order before yours")
    #expect(String.localizedStringWithFormat(format, 3) == "3 orders before yours")
  }
}
