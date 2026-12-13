import Foundation
import Testing
@testable import OrdoragoKit

/// Which screen an order shows: the same rules as the customer page (apps/web/src/customer).
struct OrderScreenTests {
  private func view(
    _ status: OrderStatus, acknowledged: Bool = false, recalled: Bool = false,
    queue: Int? = nil, reason: String? = nil
  ) -> OrderView {
    OrderView(
      number: "034", status: status, acknowledged: acknowledged, recalled: recalled,
      queuePosition: queue, cancelReason: reason,
      branch: .init(code: "gbd7byn4", name: "Kepykla", logoUrl: nil, pickupText: "Counter"))
  }

  @Test func `each state has its screen`() {
    #expect(OrderScreen(view(.waiting, queue: 2)) == .preparing(queuePosition: 2))
    #expect(OrderScreen(view(.waiting, recalled: true)) == .recalled)
    #expect(OrderScreen(view(.ready)) == .ready)
    #expect(OrderScreen(view(.ready, acknowledged: true)) == .onTheWay)
    #expect(OrderScreen(view(.collected)) == .collected)
    #expect(OrderScreen(view(.cancelled, reason: "out_of_stock")) == .cancelled(reason: "out_of_stock"))
    #expect(OrderScreen(view(.expired)) == .expired)
  }

  @Test func `an unknown status keeps the screen it had`() {
    #expect(OrderScreen(view(.unknown)) == nil)
  }

  @Test func `only cancelled and expired are final; collected can still be undone`() {
    #expect(OrderScreen.cancelled(reason: nil).isFinal)
    #expect(OrderScreen.expired.isFinal)
    #expect(!OrderScreen.collected.isFinal)
    #expect(!OrderScreen.ready.isFinal)
  }
}
