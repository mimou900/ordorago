import OrdoragoKit
import SwiftUI

// The waiting scene on Preparing (docs/design/waiting-animation.html), as on the customer
// page: the pan toss, the bouncing O or the pot, one per order. Drawn on the same 240 x 190
// grid as the page's SVG, moved only by offset, rotation, scale and opacity (rule 7).
// Each frame comes from the clock, so a redraw never restarts the loop; Reduce Motion
// shows the resting pose.

struct WaitingSceneView: View {
  let scene: WaitingScene
  var minHeight: CGFloat = 88
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    // 160 pt tall where there is room, down to `minHeight` on a small iPhone (the page's clamp)
    GeometryReader { geo in
      TimelineView(.animation(paused: reduceMotion)) { context in
        let t = context.date.timeIntervalSinceReferenceDate
        let phase = reduceMotion ? nil : t.truncatingRemainder(dividingBy: scene.loop) / scene.loop
        Group {
          switch scene {
          case .pan: PanToss(phase: phase)
          case .bounce: BouncingO(phase: phase)
          case .pot: Pot(phase: phase)
          }
        }
        .frame(width: 240, height: 190)
      }
      .scaleEffect(min(geo.size.height / 190, geo.size.width / 240))
      .frame(width: geo.size.width, height: geo.size.height)
    }
    .frame(minHeight: minHeight, maxHeight: 160)
    .accessibilityHidden(true)
  }
}

// MARK: - The scenes (phase: 0..<1 through one loop, nil = still)

private struct PanToss: View {
  let phase: Double?
  var body: some View {
    let p = phase ?? 0
    // The third O leaves 80 ms after the first, as on the page
    let late = (p - 0.08 / 2.6 + 1).truncatingRemainder(dividingBy: 1)
    ZStack {
      Ellipse().fill(.black.opacity(0.22)).frame(width: 156, height: 14).position(x: 120, y: 178)
      ZStack {
        Circle().fill(Look.pearl).frame(width: 30, height: 30)
          .offset(y: toss(p, height: -92)).position(x: 84, y: 120)
        EdgedCircle(fill: Brand.amber, line: 4).frame(width: 40, height: 40)
          .scaleEffect(track(p, [K(0.14, 1), K(0.40, 1.08, .easeOut), K(0.64, 1, .easeIn)]))
          .offset(y: toss(p, height: -118, top: 0.40, land: 0.64)).position(x: 120, y: 114)
        Circle().strokeBorder(Look.pearl, lineWidth: 7).frame(width: 31, height: 31)
          .offset(y: toss(late, height: -92)).position(x: 157, y: 122)
        Path { path in
          path.move(to: .init(x: 44, y: 132))
          path.addLine(to: .init(x: 196, y: 132))
          path.addQuadCurve(to: .init(x: 158, y: 162), control: .init(x: 190, y: 162))
          path.addLine(to: .init(x: 82, y: 162))
          path.addQuadCurve(to: .init(x: 44, y: 132), control: .init(x: 50, y: 162))
          path.closeSubpath()
          path.move(to: .init(x: 196, y: 138))
          path.addLine(to: .init(x: 236, y: 128))
        }
        .stroke(Look.pearl, style: line)
      }
      .rotationEffect(
        .degrees(track(p, [K(0, 0), K(0.10, 7), K(0.18, -9), K(0.28, 0)])),
        anchor: UnitPoint(x: 73.0 / 240, y: 136.0 / 190))
    }
  }

  /// Up fast and slowing, then falling back faster, like a real toss.
  private func toss(_ p: Double, height: Double, top: Double = 0.38, land: Double = 0.62) -> Double {
    track(p, [K(0.14, 0), K(top, height, .easeOut), K(land, 0, .easeIn)])
  }
}

private struct BouncingO: View {
  let phase: Double?
  var body: some View {
    let p = phase
    // Rest pose (Reduce Motion): on the floor, round, its shadow at full size
    let y = p.map { track($0, [K(0, 0), K(0.08, -10, .easeOut), K(0.48, -96, .easeOut), K(0.92, -6, .easeIn), K(1, 0)]) } ?? 0
    let sx = p.map { track($0, [K(0, 1.18), K(0.08, 0.88, .easeOut), K(0.48, 1, .easeOut), K(0.92, 0.92, .easeIn), K(1, 1.18)]) } ?? 1
    let sy = p.map { track($0, [K(0, 0.8), K(0.08, 1.12, .easeOut), K(0.48, 1, .easeOut), K(0.92, 1.08, .easeIn), K(1, 0.8)]) } ?? 1
    let shadow = p.map { track($0, [K(0, 1.15), K(0.48, 0.45, .easeOut), K(1, 1.15, .easeIn)]) } ?? 1
    let shade = p.map { track($0, [K(0, 0.25), K(0.48, 0.06, .easeOut), K(1, 0.25, .easeIn)]) } ?? 0.22
    ZStack {
      Circle().fill(Look.pearl).frame(width: 44, height: 44).position(x: 40, y: 152)
      Ellipse().fill(.black).frame(width: 60, height: 12).scaleEffect(shadow).opacity(shade)
        .position(x: 120, y: 176)
      EdgedCircle(fill: Brand.amber, line: 4).frame(width: 56, height: 56)
        .scaleEffect(x: sx, y: sy, anchor: .bottom).offset(y: y).position(x: 120, y: 146)
      Circle().strokeBorder(Look.pearl, lineWidth: 7).frame(width: 45, height: 45).position(x: 200, y: 152)
    }
  }
}

private struct Pot: View {
  let phase: Double?
  var body: some View {
    let p = phase ?? 0
    ZStack {
      ForEach(0..<3, id: \.self) { i in
        let wisp: Double? = phase.map { ($0 - Double(i) / 3 + 1).truncatingRemainder(dividingBy: 1) }
        steam(x: [92.0, 120, 148][i], baseline: [58.0, 54, 58][i], phase: wisp)
      }
      Ellipse().fill(.black.opacity(0.22)).frame(width: 144, height: 14).position(x: 120, y: 180)
      Path { path in
        path.move(to: .init(x: 58, y: 104))
        path.addLine(to: .init(x: 182, y: 104))
        path.addLine(to: .init(x: 182, y: 148))
        path.addQuadCurve(to: .init(x: 156, y: 174), control: .init(x: 182, y: 174))
        path.addLine(to: .init(x: 84, y: 174))
        path.addQuadCurve(to: .init(x: 58, y: 148), control: .init(x: 58, y: 174))
        path.closeSubpath()
        path.move(to: .init(x: 58, y: 116))
        path.addLine(to: .init(x: 42, y: 116))
        path.move(to: .init(x: 182, y: 116))
        path.addLine(to: .init(x: 198, y: 116))
      }
      .stroke(Look.pearl, style: line)
      ZStack {
        Path { path in
          path.move(to: .init(x: 52, y: 96))
          path.addQuadCurve(to: .init(x: 188, y: 96), control: .init(x: 120, y: 62))
          path.closeSubpath()
        }
        .stroke(Look.pearl, style: line)
        EdgedCircle(fill: Brand.amber, line: 4).frame(width: 18, height: 18).position(x: 120, y: 70)
      }
      // A double rattle, then a long rest
      .rotationEffect(
        .degrees(track(p, [K(0, 0), K(0.06, -6), K(0.12, 0), K(0.18, 5), K(0.24, 0)])),
        anchor: UnitPoint(x: 0.5, y: 96.0 / 190))
      .offset(y: track(p, [K(0, 0), K(0.06, -9), K(0.12, 0), K(0.18, -6), K(0.24, 0)]))
    }
  }

  /// A curl that rises, grows and fades; still and visible under Reduce Motion.
  private func steam(x: Double, baseline: Double, phase q: Double?) -> some View {
    let scale: Double = q.map { track($0, [K(0, 0.8), K(1, 1.15, .easeOut)]) } ?? 1
    let rise: Double = q.map { track($0, [K(0, 10), K(1, -46, .easeOut)]) } ?? 0
    let fade: Double = q.map { track($0, [K(0, 0), K(0.25, 0.95, .easeOut), K(1, 0, .easeOut)]) } ?? 0.9
    return Path { path in
      path.move(to: .init(x: x, y: baseline))
      path.addQuadCurve(to: .init(x: x, y: baseline - 24), control: .init(x: x - 10, y: baseline - 12))
      path.addQuadCurve(to: .init(x: x, y: baseline - 48), control: .init(x: x + 10, y: baseline - 36))
    }
    .stroke(Look.amberText, style: line)
    .scaleEffect(CGFloat(scale), anchor: UnitPoint(x: x / 240, y: (baseline - 24) / 190))
    .offset(y: CGFloat(rise))
    .opacity(fade)
  }
}

// MARK: - Drawing and timing helpers

private var line: StrokeStyle { StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round) }

/// A key in a loop: at this fraction of the loop, this value, reached along this curve.
private struct K {
  let at: Double
  let value: Double
  let curve: UnitCurve
  init(_ at: Double, _ value: Double, _ curve: UnitCurve = .easeInOut) {
    self.at = at
    self.value = value
    self.curve = curve
  }
}

/// The value at `p` (0..<1): held before the first key and after the last, eased between.
private func track(_ p: Double, _ keys: [K]) -> Double {
  guard let first = keys.first, let last = keys.last else { return 0 }
  if p <= first.at { return first.value }
  for (a, b) in zip(keys, keys.dropFirst()) where p <= b.at {
    let local = (p - a.at) / max(b.at - a.at, .ulpOfOne)
    return a.value + (b.value - a.value) * b.curve.value(at: local)
  }
  return last.value
}
