import OrdoragoKit
import SwiftUI

// The customer page's look (docs/design.md, docs/design/customer-states.html), in SwiftUI.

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
            .roundControl(onLime: onLime)
        }
        .accessibilityLabel(t("customer.app.home"))
      }
      if !name.isEmpty {
        RestaurantMark(name: name, onLime: onLime)
      }
      Text(verbatim: name).font(.display(18, relativeTo: .headline)).lineLimit(1)
      Spacer(minLength: 0)
      if let muted = mute {
        Button(action: onMute) {
          Image(systemName: muted ? "speaker.slash" : "speaker.wave.2")
            .font(.system(size: 18, weight: .semibold))
            .roundControl(onLime: onLime)
        }
        .accessibilityLabel(t(muted ? "customer.sound.unmute" : "customer.sound.mute"))
      }
    }
  }
}

extension View {
  /// A round button in the top bar, as iOS draws its own back button: Liquid Glass from iOS 26,
  /// a filled circle with an edge before it. 44 points, the smallest target Apple asks for.
  @ViewBuilder func roundControl(onLime: Bool) -> some View {
    let sized = frame(width: 44, height: 44).contentShape(Circle())
    let fill = onLime ? Brand.ink.opacity(0.1) : Brand.surface
    if #available(iOS 26.0, *) {
      sized.glassEffect(.regular.tint(fill).interactive(), in: .circle)
    } else {
      sized
        .background(Circle().fill(fill))
        .overlay(Circle().strokeBorder(onLime ? Brand.ink.opacity(0.35) : Brand.controlBorder, lineWidth: 1))
    }
  }

  /// Back to the app's home the other two ways people know: a swipe from the leading edge, and
  /// VoiceOver's two-finger scrub. In right-to-left languages the button is there for it.
  func goesHome(_ home: @escaping @MainActor () -> Void) -> some View {
    environment(\.goHome, home)
      .simultaneousGesture(
        DragGesture(minimumDistance: 24, coordinateSpace: .global).onEnded { drag in
          let across = drag.translation.width
          if drag.startLocation.x < 24, across > 80, across > abs(drag.translation.height) * 2 { home() }
        })
      .accessibilityAction(.escape, home)
  }
}

/// The restaurant's own logo (Personalised plan, decision 73), or its first letter: also while
/// the logo loads and if it can't.
private struct RestaurantMark: View {
  let name: String
  let onLime: Bool
  @Environment(\.restaurantLogo) private var logo

  var body: some View {
    AsyncImage(url: logo) { image in
      image.resizable().scaledToFill()
    } placeholder: {
      Text(verbatim: String(name.prefix(1)).uppercased()).font(.display(17))
    }
    .frame(width: 44, height: 44)
    .background(onLime ? Brand.ink.opacity(0.12) : Color(white: 0.17))
    .clipShape(Circle())
    .accessibilityHidden(true)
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
      // Wraps instead of being cut off when the screen is busy (the alerts offer, large text)
      .fixedSize(horizontal: false, vertical: true)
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
      Text(t("customer.poweredBy")).font(.ui(13)).foregroundStyle(Brand.textTertiary)
      Wordmark(size: 15, color: Brand.textSecondary)
    }
    .frame(maxWidth: .infinity)
  }
}

/// The ORDORAGO mark: the last O is Lime (the only Lime outside READY, rule 8).
struct Wordmark: View {
  var size: CGFloat = 15
  var color: Color = Brand.pearl
  var body: some View {
    HStack(spacing: size / 15) {
      Text(verbatim: "ORD"); ring(false); Text(verbatim: "RAG"); ring(true)
    }
    .font(.display(size, relativeTo: .footnote)).foregroundStyle(color)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: "ORDORAGO"))
  }
  private func ring(_ ready: Bool) -> some View {
    Circle().strokeBorder(ready ? Brand.signalLime : color, lineWidth: size * 0.12)
      .background(Circle().fill(ready ? Brand.signalLime : .clear))
      .frame(width: size * 0.73, height: size * 0.73)
  }
}
