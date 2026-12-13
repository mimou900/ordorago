import Foundation
import Testing
@testable import OrdoragoKit

struct OrderCardTests {
  /// What the worker sends as the Live Activity's `content-state` (apps/worker/src/apns.ts).
  static let pushed = #"{"status":"READY","acknowledged":false,"recalled":false,"cancelReason":null}"#

  @Test func `the card reads the state the server pushes`() throws {
    let state = try JSONDecoder().decode(OrderCardState.self, from: Data(Self.pushed.utf8))
    #expect(state == OrderCardState(status: .ready, acknowledged: false, recalled: false, cancelReason: nil))
    // And writes it back the same way (iOS stores it between updates)
    let again = try JSONDecoder().decode(OrderCardState.self, from: JSONEncoder().encode(state))
    #expect(again == state)
  }

  @Test func `a status this version doesn't know still decodes`() throws {
    let json = #"{"status":"SOMETHING_NEW","acknowledged":false,"recalled":false}"#
    let state = try JSONDecoder().decode(OrderCardState.self, from: Data(json.utf8))
    #expect(state.status == .unknown)
    #expect(OrderCard(state) == .preparing)  // keeps the waiting look rather than vanishing
  }

  @Test(arguments: [
    (OrderCardState(status: .waiting, acknowledged: false, recalled: false, cancelReason: nil), OrderCard.preparing),
    (OrderCardState(status: .waiting, acknowledged: false, recalled: true, cancelReason: nil), .recalled),
    (OrderCardState(status: .ready, acknowledged: false, recalled: false, cancelReason: nil), .ready),
    (OrderCardState(status: .ready, acknowledged: true, recalled: false, cancelReason: nil), .onTheWay),
    (OrderCardState(status: .collected, acknowledged: true, recalled: false, cancelReason: nil), .collected),
    (OrderCardState(status: .cancelled, acknowledged: false, recalled: false, cancelReason: "out_of_stock"), .cancelled(reason: "out_of_stock")),
    (OrderCardState(status: .cancelled, acknowledged: false, recalled: false, cancelReason: "free text"), .cancelled(reason: nil)),
    (OrderCardState(status: .expired, acknowledged: false, recalled: false, cancelReason: nil), .expired),
  ])
  func `each state has its card, as on the customer page`(state: OrderCardState, card: OrderCard) {
    #expect(OrderCard(state) == card)
  }

  @Test func `Lime only for READY and on the way`() {
    #expect(OrderCard.ready.isLime && OrderCard.onTheWay.isLime)
    for card in [OrderCard.preparing, .recalled, .collected, .cancelled(reason: nil), .expired] {
      #expect(!card.isLime)
    }
  }

  @Test func `the App Clip starts the card from the order it shows`() throws {
    let view = try JSONDecoder().decode(OrderView.self, from: Data(ModelsTests.preparing.utf8))
    #expect(OrderCardState(view) == OrderCardState(status: .waiting, acknowledged: false, recalled: false, cancelReason: nil))
  }

  @Test func `only an open order gets a card`() {
    #expect(OrderCard.preparing.isOpen && OrderCard.ready.isOpen && OrderCard.onTheWay.isOpen && OrderCard.recalled.isOpen)
    #expect(!OrderCard.collected.isOpen && !OrderCard.cancelled(reason: nil).isOpen && !OrderCard.expired.isOpen)
  }
}
