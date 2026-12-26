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
      case "collected", "collectedStars": ("COLLECTED", false, false, "null", "null")
      case "cancelled": ("CANCELLED", false, false, "null", "\"out_of_stock\"")
      case "expired": ("EXPIRED", false, false, "null", "null")
      default: ("WAITING", false, false, "2", "null")
      }
    return decode("""
      {"number":"034","since":"2026-12-13T12:35:00Z","status":"\(status)","acknowledged":\(ack),"recalled":\(recalled),
       "queuePosition":\(queue),"cancelReason":\(reason),"branch":{"code":"gbd7byn4",
       "name":"Kepykla","logoUrl":null,"pickupText":"\(Demo.pickupText)"}}
      """)
  }

  func branch(code: String) async throws -> Branch {
    if screen == "notFound" { throw APIError.notFound }
    // "collected" has a Google review link; "collectedStars" has none, so it asks for stars
    let review = screen == "collected" ? "\"https://g.page/r/kepykla/review\"" : "null"
    return decode("""
      {"code":"gbd7byn4","name":"Kepykla","logoUrl":null,"pickupText":"\(Demo.pickupText)",
       "defaultLocale":"en","languages":["lt","fr","en"],"scan":\(scanning),"near":\(screen == "place"),
       "links":{"review":\(review),"instagram":"https://www.instagram.com/kepykla",
       "facebook":"https://www.facebook.com/kepykla","tiktok":null,"website":"https://kepykla.lt/"}}
      """)
  }
  func connect(code: String, number: String) async throws -> Connection { throw APIError.numberOutOfFormat }
  func connect(code: String, ticket: String) async throws -> Connection { throw APIError.ticketExpired }
  private var scanning: Bool { ["confirm", "pick", "early", "place"].contains(screen) }
  func scan(code: String, here: Here?) async throws -> ScanStart {
    ScanStart(scan: "abcdefgh2345", answer: try await look(scan: ""))
  }
  func look(scan: String) async throws -> ScanAnswer {
    switch screen {
    case "confirm": .order(number: "034")
    case "pick": .pick(["036", "035", "033"])
    default: .early
    }
  }
  func answer(scan: String, _ action: ScanAction, number: String) async throws -> ScanAnswer {
    try await look(scan: scan)
  }
  func order(token: String) async throws -> OrderView { view }
  func acknowledge(token: String) async throws -> OrderView { view }
  func rate(token: String, rating: Int) async throws {}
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
  func load(code: String) -> String? { ["connect", "confirm", "pick", "early", "place"].contains(screen) ? nil : "DemoDemoDemoDemoDemo01" }
  func save(_ token: String, code: String) {}
  func forget(code: String) {}
}
#endif

#if DEBUG
import SwiftUI

/// Debug builds only: the order card in each state, drawn by the same views as the Live
/// Activity, so CI can screenshot it (the simulator can't be locked from a script).
struct CardGallery: View {
  let page: String
  private static let since = Date().addingTimeInterval(-372)  // "Waiting 6:12"
  private let info = OrderCardInfo(
    code: "gbd7byn4", number: "034", branchName: "Kepykla",
    pickupText: Demo.pickupText, language: Demo.language, since: CardGallery.since)

  private func state(_ status: OrderStatus, ack: Bool = false, recalled: Bool = false,
                     reason: String? = nil) -> OrderCardState {
    OrderCardState(status: status, acknowledged: ack, recalled: recalled, cancelReason: reason)
  }

  var body: some View {
    let t = Strings(language: info.language)
    ScrollView {
      VStack(spacing: 14) {
        if page == "cards" {
          card(state(.waiting))
          card(state(.ready))
          card(state(.ready, ack: true))
          card(state(.waiting, recalled: true))
        } else {
          card(state(.collected, ack: true))
          card(state(.cancelled, reason: "out_of_stock"))
          card(state(.expired))
          VStack(spacing: 12) {
            pill(state(.waiting))
            pill(state(.ready))
            HStack(spacing: 24) {
              IslandDot(card: .preparing).frame(width: 37, height: 37).background(Circle().fill(.black))
              IslandDot(card: .ready).frame(width: 37, height: 37).background(Circle().fill(.black))
            }
            IslandExpanded(info: info, state: state(.ready)) { ComingLabel(t: t, onBlack: true) }
              .padding(20).background(RoundedRectangle(cornerRadius: 44).fill(.black))
          }
          .padding(.vertical, 12).frame(maxWidth: .infinity)
          .background(RoundedRectangle(cornerRadius: 28).fill(Color(white: 0.93)))
        }
      }
      .padding(.horizontal, 15).padding(.top, 70)
    }
    .background(
      RadialGradient(colors: [Color(white: 0.24), Color(white: 0.06)], center: .top,
                     startRadius: 0, endRadius: 900).ignoresSafeArea())
    .preferredColorScheme(.dark)
  }

  private func card(_ s: OrderCardState) -> some View {
    OrderCardView(info: info, state: s) { ComingLabel(t: Strings(language: info.language)) }
      .clipShape(RoundedRectangle(cornerRadius: 24))
  }

  private func pill(_ s: OrderCardState) -> some View {
    HStack {
      IslandNumber(info: info, state: s)
      Spacer()
      IslandStatus(info: info, state: s)
    }
    .padding(.horizontal, 16).frame(width: 252, height: 37)
    .background(Capsule().fill(.black))
  }
}

extension Demo {
  /// The restaurant's own words, so written in the language its customers read.
  static var pickupText: String {
    switch language {
    case "fr": "À retirer au comptoir"
    case "lt": "Atsiimkite prie prekystalio"
    default: "Collect it at the counter"
    }
  }

  static var language: String {
    let args = ProcessInfo.processInfo.arguments
    guard let i = args.firstIndex(of: "-AppleLanguages"), i + 1 < args.count else { return "en" }
    let raw = args[i + 1].trimmingCharacters(in: CharacterSet(charactersIn: "() "))
    return chooseLanguage(preferred: [raw], offered: liveLanguages, main: "en")
  }
}
#endif
