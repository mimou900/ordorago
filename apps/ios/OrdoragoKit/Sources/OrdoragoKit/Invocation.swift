import Foundation

/// Hosts whose `/r/<code>` links open the App Clip (its Associated Domains). Live only: the
/// app talks to the live API, which doesn't know staging's codes; those open in Safari.
let appClipHosts: Set<String> = ["ordorago.com", "app.ordorago.com"]

/// The same alphabet and length as the server's counter codes (`packages/db/src/qr.ts`):
/// no 0, 1, i, l or o, so a code read aloud can't be misheard.
let counterCodeAlphabet = Set("23456789abcdefghjkmnpqrstuvwxyz")
let counterCodeLength = 8

/// The code itself if it is a real counter code (same length and alphabet as the server's),
/// else nil. Everything that puts a code in a request path goes through this.
public func counterCode(_ raw: String) -> String? {
  guard raw.count == counterCodeLength, raw.allSatisfy(counterCodeAlphabet.contains) else {
    return nil
  }
  return raw
}

/// What a customer typed or pasted in the full app's code field: the 8-character code printed
/// under the QR (any case, spaces ignored) or a whole ordorago.com/r/ link. Nil otherwise.
public func counterCode(fromInput input: String) -> String? {
  let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
  if trimmed.lowercased().hasPrefix("https://"), let url = URL(string: trimmed) {
    return branchCode(from: url)
  }
  return counterCode(trimmed.filter { !$0.isWhitespace && $0 != "-" }.lowercased())
}

/// The counter code in a QR link that opened the App Clip, or nil if the link isn't ours.
public func branchCode(from url: URL) -> String? {
  guard
    let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
    parts.scheme == "https",
    let host = parts.host, appClipHosts.contains(host),
    parts.user == nil, parts.password == nil, parts.port == nil
  else { return nil }

  let segments = parts.path.split(separator: "/", omittingEmptySubsequences: true)
  guard segments.count == 2, segments[0] == "r" else { return nil }
  return counterCode(String(segments[1]))
}

/// The ticket on an order QR screen's code (decision 56, `?s=`): it opens one order with no
/// number to type. Same alphabet as the counter code, 12 characters (apps/api/src/order-qr.ts).
/// Nil for the printed counter QR, and for anything else.
public func orderTicket(from url: URL) -> String? {
  guard branchCode(from: url) != nil,
    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
    let ticket = items.first(where: { $0.name == "s" })?.value,
    ticket.count == 12, ticket.allSatisfy(counterCodeAlphabet.contains)
  else { return nil }
  return ticket
}

/// The order number on a numbered paper ticket's own code (`?n=`), or nil. Checked again by
/// the server against the restaurant's own numbers.
public func paperNumber(from url: URL) -> String? {
  guard branchCode(from: url) != nil,
    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
    let number = items.first(where: { $0.name == "n" })?.value,
    (1...12).contains(number.count),
    number.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") })
  else { return nil }
  return number
}

/// What a link opens: a counter, and with an order QR screen's code its order right away.
public struct Invocation: Hashable, Sendable {
  public let code: String
  public let ticket: String?
  public let number: String?
  /// A real scan or link, not an order opened from the app's list or an alert: with the last
  /// order over, the customer is here for a new one.
  public let scanned: Bool

  public init(code: String, ticket: String? = nil, number: String? = nil, scanned: Bool = false) {
    self.code = code
    self.number = number
    self.ticket = ticket
    self.scanned = scanned
  }

  public init?(url: URL) {
    guard let code = branchCode(from: url) else { return nil }
    self.init(
      code: code, ticket: orderTicket(from: url), number: paperNumber(from: url), scanned: true)
  }
  /// What was scanned, typed or pasted inside the app: a whole link keeps its ticket.
  public init?(input: String) {
    let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.lowercased().hasPrefix("https://"), let url = URL(string: trimmed) {
      self.init(url: url)
    } else if let code = counterCode(fromInput: trimmed) {
      self.init(code: code, scanned: true)
    } else {
      return nil
    }
  }
}

/// One opening of a link. Its `id` is the screen's identity: scanning a code again is a new
/// opening, so it is tried again (the printed code may have the next order by now); opening
/// the counter already on screen from the list or an alert changes nothing.
public struct Opening: Identifiable, Sendable {
  public let id: Int
  public let invocation: Invocation
  let at: Date

  public init(_ invocation: Invocation) {
    self.init(id: 0, invocation: invocation, at: .distantPast)
  }

  private init(id: Int, invocation: Invocation, at: Date) {
    self.id = id
    self.invocation = invocation
    self.at = at
  }

  public static func next(_ invocation: Invocation, after previous: Opening?, now: Date = .now) -> Opening {
    if let previous {
      // From the list or an alert: the counter on screen already shows that order
      if !invocation.scanned, previous.invocation.code == invocation.code { return previous }
      // iOS may deliver one link twice (as an activity and as a URL)
      if previous.invocation == invocation, now.timeIntervalSince(previous.at) < 2 { return previous }
    }
    return Opening(id: (previous?.id ?? 0) + 1, invocation: invocation, at: now)
  }
}
