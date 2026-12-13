/// One event of a Server-Sent Events stream.
public struct ServerSentEvent: Sendable, Equatable {
  public var event: String
  public var data: String
}

/// Reads a Server-Sent Events stream from raw bytes, however the network splits them
/// (even inside a multi-byte letter). Only `event` and `data` matter here; comments, `id`
/// and `retry` are skipped (the App Clip has its own reconnect timing).
public struct ServerSentEventParser: Sendable {
  private var line: [UInt8] = []
  private var lastWasCR = false
  private var event = ""
  private var data: [String] = []

  public init() {}

  public mutating func feed(_ bytes: some Sequence<UInt8>) -> [ServerSentEvent] {
    var events: [ServerSentEvent] = []
    for byte in bytes {
      if byte == 0x0A, lastWasCR {  // the LF of a CRLF: the line already ended
        lastWasCR = false
        continue
      }
      lastWasCR = byte == 0x0D
      if byte == 0x0A || byte == 0x0D {
        if let finished = endLine() { events.append(finished) }
      } else {
        line.append(byte)
      }
    }
    return events
  }

  private mutating func endLine() -> ServerSentEvent? {
    defer { line.removeAll(keepingCapacity: true) }
    if line.isEmpty {  // a blank line ends the event
      defer {
        event = ""
        data = []
      }
      guard !data.isEmpty else { return nil }
      return ServerSentEvent(event: event.isEmpty ? "message" : event, data: data.joined(separator: "\n"))
    }
    let text = String(decoding: line, as: UTF8.self)
    if text.hasPrefix(":") { return nil }
    let field: Substring
    var value: Substring
    if let colon = text.firstIndex(of: ":") {
      field = text[..<colon]
      value = text[text.index(after: colon)...]
      if value.hasPrefix(" ") { value = value.dropFirst() }
    } else {
      field = text[...]
      value = ""
    }
    switch field {
    case "event": event = String(value)
    case "data": data.append(String(value))
    default: break
    }
    return nil
  }
}
