import OrdoragoKit
import SwiftUI

// The customer page's look (docs/design.md, docs/design/customer-states.html), in SwiftUI.

extension Font {
  /// Outfit: headings and order numbers. Scales with Dynamic Type.
  static func display(_ size: CGFloat, relativeTo style: Font.TextStyle = .title) -> Font {
    .custom("Outfit", size: size, relativeTo: style).weight(.bold)
  }
  /// Inter: everything else.
  static func ui(_ size: CGFloat = 16, relativeTo style: Font.TextStyle = .body,
                 weight: Font.Weight = .regular) -> Font {
    .custom("Inter", size: size, relativeTo: style).weight(weight)
  }
}

/// The restaurant first, and the mute button once there is something to ring for.
struct TopBar: View {
  let name: String
  var mute: Bool? = nil
  var onMute: () -> Void = {}
  let t: Strings
  var onLime = false

  var body: some View {
    HStack(spacing: 12) {
      Text(verbatim: String(name.prefix(1)).uppercased())
        .font(.display(17))
        .frame(width: 44, height: 44)
        .background(Circle().fill(onLime ? Brand.ink.opacity(0.12) : Color(white: 0.17)))
        .accessibilityHidden(true)
      Text(verbatim: name).font(.display(18, relativeTo: .headline)).lineLimit(1)
      Spacer(minLength: 0)
      if let muted = mute {
        Button(action: onMute) {
          Image(systemName: muted ? "speaker.slash" : "speaker.wave.2")
            .font(.system(size: 18, weight: .semibold))
            .frame(width: 44, height: 44)
            .background(Circle().fill(onLime ? Brand.ink.opacity(0.1) : Brand.surface))
        }
        .accessibilityLabel(t(muted ? "customer.sound.unmute" : "customer.sound.mute"))
      }
    }
  }
}

/// Pearl on Ink: the primary button everywhere except READY (rule 8).
struct PrimaryButton: View {
  let title: String
  var disabled = false
  let action: () -> Void
  var body: some View {
    Button(action: action) {
      Text(title).font(.ui(18, weight: .semibold))
        .frame(maxWidth: .infinity, minHeight: 58)
        .background(Capsule().fill(Brand.pearl))
        .foregroundStyle(Brand.ink)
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
  var iconColor: Color = Brand.pearl
  var border: Color? = nil
  var body: some View {
    HStack(alignment: .top, spacing: 14) {
      Image(systemName: icon).font(.system(size: 18, weight: .semibold))
        .foregroundStyle(iconColor)
        .frame(width: 40, height: 40)
        .background(Circle().fill(Color(white: 0.17)))
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 4) {
        Text(title).font(.display(19, relativeTo: .headline))
        Text(text).font(.ui(15)).foregroundStyle(Brand.textSecondary)
      }
      Spacer(minLength: 0)
    }
    .padding(.vertical, 18).padding(.horizontal, 20)
    .background(RoundedRectangle(cornerRadius: 22).fill(Brand.surface))
    .overlay {
      if let border { RoundedRectangle(cornerRadius: 22).strokeBorder(border, lineWidth: 1.5) }
    }
    .accessibilityElement(children: .combine)
  }
}

/// The preparing dot: the one loop in the product, still when Reduce Motion is on.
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

/// The ORDORAGO mark: the last O is Lime (the only Lime outside READY, rule 8).
struct PoweredBy: View {
  let t: Strings
  var body: some View {
    HStack(spacing: 6) {
      Text(t("customer.poweredBy")).font(.ui(13)).foregroundStyle(Brand.textTertiary)
      HStack(spacing: 1) {
        ring(false); Text(verbatim: "RD"); ring(false); Text(verbatim: "RAG"); ring(true)
      }
      .font(.display(15, relativeTo: .footnote)).foregroundStyle(Brand.textSecondary)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(verbatim: "ORDORAGO"))
    }
    .frame(maxWidth: .infinity)
  }
  private func ring(_ ready: Bool) -> some View {
    Circle().strokeBorder(ready ? Brand.signalLime : Brand.textSecondary, lineWidth: 1.8)
      .background(Circle().fill(ready ? Brand.signalLime : .clear))
      .frame(width: 11, height: 11)
  }
}
