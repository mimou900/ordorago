#if DEBUG
import Foundation
import OrdoragoKit

/// Debug builds only: `-OrdoragoDemo <screen>` shows one screen with made-up data, so CI can
/// take screenshots of every state in the simulator. Never in a TestFlight or App Store build.
enum Demo {
  static var screen: String? {
    let args = ProcessInfo.processInfo.arguments
    guard let i = args.firstIndex(of: "-OrdoragoDemo"), i + 1 < args.count else { return nil }
    return args[i + 1]
  }
}

final class DemoService: OrderService {
  let screen: String
  private var streams: [AsyncThrowingStream<OrderUpdate, any Error>.Continuation] = []
  init(screen: String) { self.screen = screen }

  private func decode<T: Decodable>(_ json: String) -> T {
    try! JSONDecoder().decode(T.self, from: Data(json.utf8))
  }

  private var view: OrderView {
    let (status, ack, recalled, queue, reason): (String, Bool, Bool, String, String) =
      switch screen {
      case "recalled": ("WAITING", false, true, "null", "null")
      case "ready": ("READY", false, false, "null", "null")
      case "onTheWay": ("READY", true, false, "null", "null")
      case "collected": ("COLLECTED", false, false, "null", "null")
      case "cancelled": ("CANCELLED", false, false, "null", "\"out_of_stock\"")
      case "expired": ("EXPIRED", false, false, "null", "null")
      default: ("WAITING", false, false, "2", "null")
      }
    return decode("""
      {"number":"034","status":"\(status)","acknowledged":\(ack),"recalled":\(recalled),
       "queuePosition":\(queue),"cancelReason":\(reason),"branch":{"code":"gbd7byn4",
       "name":"Kepykla","logoUrl":null,"pickupText":"Collect it at the counter"}}
      """)
  }

  func branch(code: String) async throws -> Branch {
    if screen == "notFound" { throw APIError.notFound }
    return decode("""
      {"code":"gbd7byn4","name":"Kepykla","logoUrl":null,"pickupText":"Collect it at the counter",
       "defaultLocale":"en","languages":["lt","fr","en"]}
      """)
  }
  func connect(code: String, number: String) async throws -> Connection { throw APIError.numberOutOfFormat }
  func order(token: String) async throws -> OrderView { view }
  func acknowledge(token: String) async throws -> OrderView { view }
  func updates(token: String) -> AsyncThrowingStream<OrderUpdate, any Error> {
    let (stream, continuation) = AsyncThrowingStream<OrderUpdate, any Error>.makeStream()
    streams.append(continuation)  // kept open: a quiet, healthy stream
    continuation.yield(.order(view))
    return stream
  }
}

final class DemoTokens: TokenStore {
  let screen: String
  init(screen: String) { self.screen = screen }
  func load(code: String) -> String? { screen == "connect" ? nil : "DemoDemoDemoDemoDemo01" }
  func save(_ token: String, code: String) {}
  func forget(code: String) {}
}
#endif
