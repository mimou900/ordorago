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

/// What a link opens: a counter, and with an order QR screen's code its order right away.
public struct Invocation: Hashable, Sendable {
  public let code: String
  public let ticket: String?

  public init(code: String, ticket: String? = nil) {
    self.code = code
    self.ticket = ticket
  }

  public init?(url: URL) {
    guard let code = branchCode(from: url) else { return nil }
    self.init(code: code, ticket: orderTicket(from: url))
  }
  /// What was scanned, typed or pasted inside the app: a whole link keeps its ticket.
  public init?(input: String) {
    let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.lowercased().hasPrefix("https://"), let url = URL(string: trimmed) {
      self.init(url: url)
    } else if let code = counterCode(fromInput: trimmed) {
      self.init(code: code)
    } else {
      return nil
    }
  }
}

/// One opening of a link. Its `id` is the screen's identity: scanning an order QR code again
/// (after a weak signal, say) is a new opening, so it is tried again; opening the counter
/// already on screen changes nothing.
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
    if let previous, previous.invocation == invocation {
      // iOS may deliver one link twice (as an activity and as a URL)
      if invocation.ticket == nil || now.timeIntervalSince(previous.at) < 2 { return previous }
    }
    return Opening(id: (previous?.id ?? 0) + 1, invocation: invocation, at: now)
  }
}
