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
