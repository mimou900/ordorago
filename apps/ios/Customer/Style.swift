import OrdoragoKit
import SwiftUI

// The customer page's look (docs/design.md, docs/design/customer-states.html), in SwiftUI.

// `Look` follows the phone's light or dark setting (docs/design/light-mode.html). `Brand` is
// for what never changes: READY, the order card, and the Amber and Lime shapes.

extension View {
  /// A card or round icon. White on Pearl needs an edge to stand out; on Ink the edge has the
  /// surface's own colour.
  func cardSurface(_ shape: some InsettableShape) -> some View {
    background(shape.fill(Look.surface).strokeBorder(Look.cardEdge, lineWidth: 1.5))
  }
}

/// An Amber or Lime dot. Both are too faint on Pearl alone, so light mode adds an Ink edge.
struct EdgedCircle: View {
  let fill: Color
  var line: CGFloat = 1.5
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    Circle().fill(fill).overlay {
      if scheme == .light { Circle().strokeBorder(Look.pearl, lineWidth: line) }
    }
  }
}

/// The restaurant first, and the mute button once there is something to ring for.
struct TopBar: View {
  let name: String
  var mute: Bool? = nil
  var onMute: () -> Void = {}
  let t: Strings
  var onLime = false

  @Environment(\.goHome) private var goHome

  var body: some View {
    HStack(spacing: 12) {
      // The full app only: back to its home (the chevron turns around in Arabic)
      if let goHome {
        Button(action: goHome) {
          Image(systemName: "chevron.backward")
            .font(.system(size: 18, weight: .semibold))
            .frame(width: 44, height: 44)
            .background(Circle().fill(onLime ? Brand.ink.opacity(0.1) : Look.surface)
              .strokeBorder(onLime ? Color.clear : Look.cardEdge, lineWidth: 1.5))
        }
        .accessibilityLabel(t("customer.app.home"))
      }
      if !name.isEmpty {
        Text(verbatim: String(name.prefix(1)).uppercased())
          .font(.display(17))
          .frame(width: 44, height: 44)
          .background(Circle().fill(onLime ? Brand.ink.opacity(0.12) : Look.raised))
          .accessibilityHidden(true)
      }
      Text(verbatim: name).font(.display(18, relativeTo: .headline)).lineLimit(1)
      Spacer(minLength: 0)
      if let muted = mute {
        Button(action: onMute) {
          Image(systemName: muted ? "speaker.slash" : "speaker.wave.2")
            .font(.system(size: 18, weight: .semibold))
            .frame(width: 44, height: 44)
            .background(Circle().fill(onLime ? Brand.ink.opacity(0.1) : Look.surface)
              .strokeBorder(onLime ? Color.clear : Look.cardEdge, lineWidth: 1.5))
        }
        .accessibilityLabel(t(muted ? "customer.sound.unmute" : "customer.sound.mute"))
      }
    }
  }
}

/// Pearl on Ink, Ink on Pearl in light mode: the primary button everywhere except READY (rule 8).
struct PrimaryButton: View {
  let title: String
  var disabled = false
  let action: () -> Void
  var body: some View {
    Button(action: action) {
      Text(title).font(.ui(18, weight: .semibold))
        .frame(maxWidth: .infinity, minHeight: 58)
        .background(Capsule().fill(Look.pearl))
        .foregroundStyle(Look.ink)
    }
    .disabled(disabled)
    .opacity(disabled ? 0.6 : 1)
  }
}

/// A rounded card with an icon, a bold line and a softer one.
struct InfoCard: View {
  let icon: String
  let title: String
  let text: String
  var iconColor: Color = Look.pearl
  var border: Color? = nil
  var compact = false
  var body: some View {
    HStack(alignment: .top, spacing: 14) {
      Image(systemName: icon).font(.system(size: 18, weight: .semibold))
        .foregroundStyle(iconColor)
        .frame(width: 40, height: 40)
        .background(Circle().fill(Look.raised))
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 4) {
        Text(title).font(.display(19, relativeTo: .headline))
        Text(text).font(.ui(15)).foregroundStyle(Look.textSecondary)
      }
      // Wraps instead of being cut off when the screen is busy (the alerts offer, large text)
      .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 0)
    }
    .padding(.vertical, compact ? 12 : 18).padding(.horizontal, 20)
    .cardSurface(RoundedRectangle(cornerRadius: 22))
    .overlay {
      if let border { RoundedRectangle(cornerRadius: 22).strokeBorder(border, lineWidth: 1.5) }
    }
    .accessibilityElement(children: .combine)
  }
}

/// The loading dot, still when Reduce Motion is on. Preparing has its scene (WaitingSceneView).
struct BreathingDot: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var small = false
  var body: some View {
    Circle().fill(Brand.amber).frame(width: 16, height: 16)
      .scaleEffect(small ? 0.7 : 1).opacity(small ? 0.6 : 1)
      .onAppear {
        guard !reduceMotion else { return }
        withAnimation(.easeInOut(duration: 1.5).repeatForever(autoreverses: true)) { small = true }
      }
      .accessibilityHidden(true)
  }
}

/// "Powered by" and the ORDORAGO mark.
struct PoweredBy: View {
  let t: Strings
  var body: some View {
    HStack(spacing: 6) {
      Text(t("customer.poweredBy")).font(.ui(13)).foregroundStyle(Look.textTertiary)
      Wordmark(size: 15, color: Look.textSecondary)
    }
    .frame(maxWidth: .infinity)
  }
}

/// The ORDORAGO mark: the last O is Lime (the only Lime outside READY, rule 8).
struct Wordmark: View {
  var size: CGFloat = 15
  var color: Color = Look.pearl
  var body: some View {
    HStack(spacing: size / 15) {
      Text(verbatim: "ORD"); ring(false); Text(verbatim: "RAG"); ring(true)
    }
    .font(.display(size, relativeTo: .footnote)).foregroundStyle(color)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: "ORDORAGO"))
  }
  private func ring(_ ready: Bool) -> some View {
    Group {
      if ready {
        EdgedCircle(fill: Brand.signalLime, line: size * 0.12)
      } else {
        Circle().strokeBorder(color, lineWidth: size * 0.12)
      }
    }
    .frame(width: size * 0.73, height: size * 0.73)
  }
}
