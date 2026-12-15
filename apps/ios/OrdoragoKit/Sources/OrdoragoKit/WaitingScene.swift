/// The three waiting scenes (docs/design/waiting-animation.html): one per order, never
/// swapped mid-wait. The customer page picks with the same sum (`waitingScene` in
/// apps/web/src/customer/view.ts), so a phone and an iPhone following one order agree.
public enum WaitingScene: Int, Sendable, CaseIterable {
  case pan, bounce, pot

  /// FNV-1a over "branch:number" in UTF-8.
  public init(branchCode: String, number: String) {
    var hash: UInt32 = 0x811C_9DC5
    for byte in "\(branchCode):\(number)".utf8 {
      hash = (hash ^ UInt32(byte)) &* 0x0100_0193
    }
    self = WaitingScene(rawValue: Int(hash % 3)) ?? .pan
  }

  /// One loop, in seconds (waitingLoopsMs in packages/shared/src/tokens.ts). Each loop ends
  /// where it began, so nothing reads as progress.
  public var loop: Double {
    switch self {
    case .pan: 2.6
    case .bounce: 1.6
    case .pot: 2.4
    }
  }
}
