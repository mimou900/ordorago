import Foundation
import Testing
@testable import OrdoragoKit

/// The App Clip opens from a counter QR: `https://<our host>/r/<counter code>`.
/// Anything else must not be read as a code (it would reach the API as a branch lookup).
struct InvocationTests {
  @Test(arguments: [
    "https://ordorago.com/r/gbd7byn4",
    "https://app.ordorago.com/r/gbd7byn4",
    "https://ordorago.com/r/gbd7byn4/",
    "https://ordorago.com/r/gbd7byn4?src=qr",
  ])
  func `reads the counter code from our QR links`(link: String) throws {
    let url = try #require(URL(string: link))
    #expect(branchCode(from: url) == "gbd7byn4")
  }

  @Test(arguments: [
    "http://ordorago.com/r/gbd7byn4",  // not https
    "https://evil.example/r/gbd7byn4",  // another host
    "https://ordorago.com.evil.example/r/gbd7byn4",
    "https://staging.ordorago.com/r/gbd7byn4",  // the live API has no staging codes
    "https://www.ordorago.com/r/gbd7byn4",  // not a host the App Clip is linked to
    "https://ordorago.com/r/gbd7byn",  // too short
    "https://ordorago.com/r/gbd7byn45",  // too long
    "https://ordorago.com/r/GBD7BYN4",  // codes are lowercase
    "https://ordorago.com/r/gbd7by_4",
    "https://ordorago.com/r/gbd7byl4",  // l, o, i, 0 and 1 are never in a code
    "https://ordorago.com/r/gbd7byn4/extra",
    "https://ordorago.com/x/gbd7byn4",
    "https://ordorago.com/",
    "https://user@ordorago.com/r/gbd7byn4",
    "https://ordorago.com:8443/r/gbd7byn4",
  ])
  func `refuses anything that isn't one of our QR links`(link: String) throws {
    let url = try #require(URL(string: link))
    #expect(branchCode(from: url) == nil)
  }
}

struct OrderTicketTests {
  @Test(arguments: [
    ("https://ordorago.com/r/gbd7byn4?s=abcdefgh2345", "abcdefgh2345"),
    ("https://app.ordorago.com/r/gbd7byn4?x=1&s=abcdefgh2345", "abcdefgh2345"),
    ("https://ordorago.com/r/gbd7byn4", nil),  // the printed counter QR
    ("https://ordorago.com/r/gbd7byn4?s=", nil),
    ("https://ordorago.com/r/gbd7byn4?s=abcdefgh234", nil),  // too short
    ("https://ordorago.com/r/gbd7byn4?s=abcdefgh2341", nil),  // no 1, l, o, i or 0
    ("https://evil.example/r/gbd7byn4?s=abcdefgh2345", nil),
  ] as [(String, String?)])
  func `reads the ticket of an order QR screen's code only`(link: String, ticket: String?) throws {
    let url = try #require(URL(string: link))
    #expect(orderTicket(from: url) == ticket)
    #expect(Invocation(url: url)?.ticket == ticket)
  }
}

struct OpeningTests {
  private let scan = Invocation(code: "gbd7byn4", ticket: "abcdefgh2345", scanned: true)
  private let now = Date(timeIntervalSince1970: 1_800_000_000)

  @Test func `a link scanned or pasted inside the app keeps its ticket`() {
    #expect(Invocation(input: " https://ordorago.com/r/gbd7byn4?s=abcdefgh2345 ") == scan)
    #expect(Invocation(input: "GBD7 BYN4") == Invocation(code: "gbd7byn4", scanned: true))
    #expect(Invocation(input: "https://evil.example/r/gbd7byn4?s=abcdefgh2345") == nil)
  }

  @Test func `the same order code scanned again is tried again`() {
    let first = Opening.next(scan, after: nil, now: now)
    #expect(Opening.next(scan, after: first, now: now.addingTimeInterval(10)).id != first.id)
  }

  @Test func `the printed code scanned again opens again: there may be a next order`() {
    let printed = Invocation(code: "gbd7byn4", scanned: true)
    let first = Opening.next(printed, after: nil, now: now)
    #expect(Opening.next(printed, after: first, now: now.addingTimeInterval(0.5)).id == first.id)
    #expect(Opening.next(printed, after: first, now: now.addingTimeInterval(60)).id != first.id)
    // Its alert tapped while it is on screen: nothing starts over
    let alert = Invocation(code: "gbd7byn4")
    #expect(Opening.next(alert, after: first, now: now.addingTimeInterval(60)).id == first.id)
  }

  @Test(arguments: [
    ("https://ordorago.com/r/gbd7byn4?n=34", "34"),
    ("https://ordorago.com/r/gbd7byn4?n=A-34", "A-34"),
    ("https://ordorago.com/r/gbd7byn4", nil),
    ("https://ordorago.com/r/gbd7byn4?n=", nil),
    ("https://ordorago.com/r/gbd7byn4?n=3%2F4", nil),
    ("https://evil.example/r/gbd7byn4?n=34", nil),
  ] as [(String, String?)])
  func `a numbered paper ticket says its number`(link: String, number: String?) throws {
    let url = try #require(URL(string: link))
    #expect(Invocation(url: url)?.number == number)
  }

  @Test func `one link delivered twice opens once`() {
    let first = Opening.next(scan, after: nil, now: now)
    #expect(Opening.next(scan, after: first, now: now.addingTimeInterval(0.5)).id == first.id)
  }

  @Test func `the counter already on screen stays as it is, another one opens`() {
    let first = Opening(Invocation(code: "gbd7byn4"))
    #expect(Opening.next(Invocation(code: "gbd7byn4"), after: first, now: now).id == first.id)
    #expect(Opening.next(Invocation(code: "hhkm3456"), after: first, now: now).id != first.id)
    #expect(Opening.next(scan, after: first, now: now).id != first.id)
  }
}

struct CounterCodeTests {
  @Test(arguments: [
    ("gbd7byn4", "gbd7byn4"),
    ("gbd7byn4?x", nil), ("gbd7byn4#x", nil), ("../orders", nil), ("GBD7BYN4", nil),
    ("gbd7byn", nil), ("gbd7byn40", nil), ("gbd7byl4", nil), ("", nil),
  ] as [(String, String?)])
  func `only a real counter code is accepted, as it is`(raw: String, expected: String?) {
    #expect(counterCode(raw) == expected)
  }

  @Test(arguments: [
    ("gbd7byn4", "gbd7byn4"),
    ("GBD7BYN4", "gbd7byn4"),  // as printed under the QR
    ("  gbd7 byn4 ", "gbd7byn4"),
    ("gbd7-byn4", "gbd7byn4"),
    ("https://ordorago.com/r/gbd7byn4", "gbd7byn4"),  // a pasted link
    ("https://evil.example/r/gbd7byn4", nil),
    ("gbd7byl4", nil),
    ("034", nil),  // an order number is not a counter code
    ("", nil),
  ] as [(String, String?)])
  func `the full app's code field takes the printed code or a pasted link`(
    input: String, expected: String?
  ) {
    #expect(counterCode(fromInput: input) == expected)
  }
}
