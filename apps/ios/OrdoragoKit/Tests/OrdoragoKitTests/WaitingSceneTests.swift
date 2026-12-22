import Testing
@testable import OrdoragoKit

struct WaitingSceneTests {
  @Test func `the same scene as the customer page for the same order`() {
    // The same vectors as apps/web/src/customer/view.test.ts
    #expect(WaitingScene(branchCode: "gbd7byn4", number: "034") == .pan)
    #expect(WaitingScene(branchCode: "gbd7byn4", number: "035") == .bounce)
    #expect(WaitingScene(branchCode: "demqr234", number: "034") == .pot)
    #expect(WaitingScene(branchCode: "demqr234", number: "A07") == .pan)
  }

  @Test func `a day's orders use all three scenes`() {
    let seen = Set((0..<30).map { WaitingScene(branchCode: "demqr234", number: String($0)) })
    #expect(seen == Set(WaitingScene.allCases))
  }

  @Test func `loop lengths match the shared motion tokens`() {
    #expect(WaitingScene.pan.loop == 2.6)
    #expect(WaitingScene.bounce.loop == 1.6)
    #expect(WaitingScene.pot.loop == 2.4)
  }
}
