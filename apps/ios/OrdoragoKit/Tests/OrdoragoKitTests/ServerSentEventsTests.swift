import Testing
@testable import OrdoragoKit

/// The live stream's format (apps/api/src/live/sse.ts): named events, one JSON data line,
/// comments, a retry line, and pings.
struct ServerSentEventsTests {
  private func feed(_ chunks: [String]) -> [ServerSentEvent] {
    var parser = ServerSentEventParser()
    return chunks.flatMap { parser.feed(Array($0.utf8)) }
  }

  @Test func `reads named events and skips comments and retry`() {
    let events = feed(["retry: 3000\n\n:    padding    \n\nevent: order\ndata: {\"a\":1}\n\nevent: ping\ndata: {}\n\n"])
    #expect(events == [
      ServerSentEvent(event: "order", data: "{\"a\":1}"),
      ServerSentEvent(event: "ping", data: "{}"),
    ])
  }

  @Test func `an event split across chunks, even inside a letter, arrives whole`() {
    let bytes = Array("event: order\ndata: {\"name\":\"Kepykla Žirmūnai\"}\n\n".utf8)
    let cut = bytes.firstIndex(of: 0xC5)! + 1  // in the middle of "Ž"
    var parser = ServerSentEventParser()
    let first = parser.feed(Array(bytes[..<cut]))
    let second = parser.feed(Array(bytes[cut...]))
    #expect(first.isEmpty)
    #expect(second == [ServerSentEvent(event: "order", data: "{\"name\":\"Kepykla Žirmūnai\"}")])
  }

  @Test func `accepts CRLF line ends and joins several data lines`() {
    #expect(feed(["event: order\r\ndata: a\r\ndata: b\r\n\r\n"]) == [
      ServerSentEvent(event: "order", data: "a\nb")
    ])
  }

  @Test func `an event without a name is a message, and one without data is dropped`() {
    #expect(feed(["data: x\n\nevent: order\n\n"]) == [ServerSentEvent(event: "message", data: "x")])
  }
}
