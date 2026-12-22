import OrdoragoKit
import SwiftUI

// After collecting (docs/design/review-links.html): a Google review and the restaurant's
// pages, or private stars for the owner when there is no review link. Never both. Pearl on
// Ink only: Lime means READY (rule 8).

/// The invitation under "Enjoy your order!". It rises in once, at the moment the order is
/// collected (one animation, none with Reduce Motion).
struct ThanksSection: View {
  @Bindable var model: OrderModel
  let t: Strings
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = false

  var body: some View {
    let invitation = model.invitation
    let name = model.branch?.name ?? ""
    VStack(alignment: .leading, spacing: 14) {
      Rectangle().fill(Brand.mutedLine).frame(height: 1.5).accessibilityHidden(true)
      switch invitation {
      case .review(let url, _):
        Text(t("customer.thanks.reviewTitle")).font(.display(22, relativeTo: .title2))
          .accessibilityAddTraits(.isHeader)
        Text(t("customer.thanks.reviewBody", name)).font(.ui(15)).foregroundStyle(Brand.textSecondary)
          .fixedSize(horizontal: false, vertical: true)
        ReviewButton(title: t("customer.thanks.reviewAction"), url: url)
      case .stars:
        StarRating(model: model, t: t)
      }
      if !invitation.social.isEmpty {
        SocialRow(links: invitation.social, name: name, t: t)
      }
    }
    .opacity(shown || reduceMotion ? 1 : 0)
    .offset(y: shown || reduceMotion ? 0 : 8)
    .onAppear {
      // Motion token "reveal", after the collected heading has settled
      withAnimation(.easeOut(duration: 0.3).delay(0.5)) { shown = true }
    }
  }
}

/// Opens a checked https link outside the App Clip (Maps, the browser or the network's app).
private struct OutLink<Content: View>: View {
  let url: URL
  @ViewBuilder var label: Content
  @Environment(\.openURL) private var openURL
  var body: some View {
    Button { if safeLinkURL(url.absoluteString) != nil { openURL(url) } } label: { label }
      .accessibilityAddTraits(.isLink)
      .accessibilityRemoveTraits(.isButton)
  }
}

/// The screen's one primary button when a review link is set: Pearl on Ink.
private struct ReviewButton: View {
  let title: String
  let url: URL
  var body: some View {
    OutLink(url: url) {
      HStack(spacing: 10) {
        Image(systemName: "star.fill").font(.system(size: 18, weight: .semibold)).accessibilityHidden(true)
        Text(title).font(.ui(18, weight: .semibold)).multilineTextAlignment(.center)
      }
      .padding(.horizontal, 20)
      .frame(maxWidth: .infinity, minHeight: 58)
      .background(Capsule().fill(Brand.pearl))
      .foregroundStyle(Brand.ink)
    }
  }
}

/// "Follow …" and one tile per page the restaurant set.
private struct SocialRow: View {
  let links: [SocialLink]
  let name: String
  let t: Strings
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text(t("customer.thanks.follow", name)).font(.ui(15, weight: .semibold))
        .accessibilityAddTraits(.isHeader)
      LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 8)], spacing: 8) {
        ForEach(links) { link in
          OutLink(url: link.url) {
            VStack(spacing: 4) {
              SocialIcon(kind: link.kind).frame(width: 24, height: 24).accessibilityHidden(true)
              Text(verbatim: label(link.kind)).font(.ui(13, weight: .medium))
                .multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.8)
            }
            .padding(.vertical, 8).padding(.horizontal, 4)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(RoundedRectangle(cornerRadius: 16).fill(Brand.surface))
            .foregroundStyle(Brand.pearl)
          }
        }
      }
    }
  }

  /// Brand names stay as they are; "Website" is translated.
  private func label(_ kind: SocialLink.Kind) -> String {
    switch kind {
    case .instagram: "Instagram"
    case .facebook: "Facebook"
    case .tiktok: "TikTok"
    case .website: t("customer.thanks.website")
    }
  }
}

/// The networks' marks, drawn from the customer page's 24-point icons.
private struct SocialIcon: View {
  let kind: SocialLink.Kind
  var body: some View {
    switch kind {
    case .instagram:
      GeometryReader { g in
        let s = g.size.width / 24
        ZStack {
          RoundedRectangle(cornerRadius: 5 * s).strokeBorder(lineWidth: 2 * s)
            .frame(width: 18 * s, height: 18 * s)
          Circle().strokeBorder(lineWidth: 2 * s).frame(width: 8 * s, height: 8 * s)
          Circle().frame(width: 1.6 * s, height: 1.6 * s).offset(x: 5.3 * s, y: -5.3 * s)
        }
        .frame(width: g.size.width, height: g.size.height)
      }
    case .facebook: BrandMark(mark: .facebook)
    case .tiktok: BrandMark(mark: .tiktok)
    case .website: Image(systemName: "globe").font(.system(size: 20, weight: .medium))
    }
  }
}

/// A filled 24 × 24 mark, scaled to its frame. Not tied to the main actor: SwiftUI may ask a
/// shape for its path on another thread.
nonisolated private struct BrandMark: Shape {
  enum Mark { case facebook, tiktok }
  let mark: Mark

  func path(in rect: CGRect) -> Path {
    var p = Path()
    switch mark {
    case .facebook: Self.facebook(&p)
    case .tiktok: Self.tiktok(&p)
    }
    let s = min(rect.width, rect.height) / 24
    return p.applying(CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: s, y: s))
  }

  private static func facebook(_ p: inout Path) {
    p.move(to: CGPoint(x: 13.5, y: 22))
    p.addLine(to: CGPoint(x: 13.5, y: 14))
    p.addLine(to: CGPoint(x: 16.2, y: 14))
    p.addLine(to: CGPoint(x: 16.6, y: 10.8))
    p.addLine(to: CGPoint(x: 13.5, y: 10.8))
    p.addLine(to: CGPoint(x: 13.5, y: 8.8))
    p.addCurve(to: CGPoint(x: 15.1, y: 7.2), control1: CGPoint(x: 13.5, y: 7.9), control2: CGPoint(x: 13.8, y: 7.2))
    p.addLine(to: CGPoint(x: 16.8, y: 7.2))
    p.addLine(to: CGPoint(x: 16.8, y: 4.4))
    p.addCurve(to: CGPoint(x: 14.3, y: 4.3), control1: CGPoint(x: 16.5, y: 4.4), control2: CGPoint(x: 15.5, y: 4.3))
    p.addCurve(to: CGPoint(x: 10.2, y: 8.5), control1: CGPoint(x: 11.8, y: 4.3), control2: CGPoint(x: 10.2, y: 5.8))
    p.addLine(to: CGPoint(x: 10.2, y: 10.8))
    p.addLine(to: CGPoint(x: 7.4, y: 10.8))
    p.addLine(to: CGPoint(x: 7.4, y: 14))
    p.addLine(to: CGPoint(x: 10.2, y: 14))
    p.addLine(to: CGPoint(x: 10.2, y: 22))
    p.closeSubpath()
  }

  private static func tiktok(_ p: inout Path) {
    p.move(to: CGPoint(x: 16.6, y: 3))
    p.addCurve(to: CGPoint(x: 20.8, y: 6.9), control1: CGPoint(x: 17, y: 5.2), control2: CGPoint(x: 18.4, y: 6.7))
    p.addLine(to: CGPoint(x: 20.8, y: 10.2))
    p.addCurve(to: CGPoint(x: 16.6, y: 9), control1: CGPoint(x: 19.3, y: 10.2), control2: CGPoint(x: 17.9, y: 9.8))
    p.addLine(to: CGPoint(x: 16.6, y: 15.1))
    p.addCurve(to: CGPoint(x: 10.6, y: 21.1), control1: CGPoint(x: 16.6, y: 18.5), control2: CGPoint(x: 13.9, y: 21.1))
    p.addCurve(to: CGPoint(x: 4.6, y: 15.2), control1: CGPoint(x: 7.3, y: 21.1), control2: CGPoint(x: 4.6, y: 18.5))
    p.addCurve(to: CGPoint(x: 11.3, y: 9.4), control1: CGPoint(x: 4.6, y: 11.7), control2: CGPoint(x: 7.6, y: 9))
    p.addLine(to: CGPoint(x: 11.3, y: 12.8))
    p.addCurve(to: CGPoint(x: 8, y: 15.2), control1: CGPoint(x: 9.5, y: 12.4), control2: CGPoint(x: 8, y: 13.6))
    p.addCurve(to: CGPoint(x: 10.6, y: 17.7), control1: CGPoint(x: 8, y: 16.6), control2: CGPoint(x: 9.1, y: 17.7))
    p.addCurve(to: CGPoint(x: 13.2, y: 15), control1: CGPoint(x: 12.1, y: 17.7), control2: CGPoint(x: 13.2, y: 16.6))
    p.addLine(to: CGPoint(x: 13.2, y: 3))
    p.closeSubpath()
  }
}

/// Private 1-5 stars for the owner. Each star is a button VoiceOver reads as "4 stars out of
/// 5", the chosen one marked selected; the answer is shown and announced.
private struct StarRating: View {
  @Bindable var model: OrderModel
  let t: Strings

  var body: some View {
    let value = model.rating ?? 0
    VStack(alignment: .leading, spacing: 10) {
      Text(t("customer.thanks.rateTitle")).font(.display(22, relativeTo: .title2))
        .accessibilityAddTraits(.isHeader)
      HStack(spacing: 4) {
        ForEach(1...5, id: \.self) { n in
          Button { model.rate(n) } label: {
            Image(systemName: n <= value ? "star.fill" : "star")
              .font(.system(size: 34, weight: .regular))
              // Unchosen stars are outlines (>= 3:1 on Ink, WCAG 1.4.11); chosen ones filled
              .foregroundStyle(n <= value ? Brand.pearl : Brand.textTertiary)
              .frame(width: 52, height: 52)
              .contentShape(Rectangle())
          }
          .accessibilityLabel(t.plural("customer.thanks.star", n))
          .accessibilityAddTraits(n == value ? .isSelected : [])
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(t("customer.thanks.rateTitle"))
      status(value)
    }
    .onChange(of: model.ratingState) { _, state in
      switch state {
      case .saved: announce(t("customer.thanks.rated", model.branch?.name ?? ""))
      case .error: announce(t("customer.thanks.rateError"))
      default: break
      }
    }
  }

  @ViewBuilder private func status(_ value: Int) -> some View {
    switch model.ratingState {
    case .error:
      Label(t("customer.thanks.rateError"), systemImage: "exclamationmark.circle")
        .font(.ui(15, weight: .medium)).foregroundStyle(Brand.coral)
        .fixedSize(horizontal: false, vertical: true)
    case .saved, .idle where value > 0:
      Text(t("customer.thanks.rated", model.branch?.name ?? "")).font(.ui(15))
        .foregroundStyle(Brand.textSecondary).fixedSize(horizontal: false, vertical: true)
    default:
      HStack {
        Text(t("customer.thanks.scaleLow"))
        Spacer()
        Text(t("customer.thanks.scaleHigh"))
      }
      .font(.ui(13)).foregroundStyle(Brand.textTertiary)
      .frame(maxWidth: 276)
      .accessibilityHidden(true)
    }
  }

  private func announce(_ text: String) {
    AccessibilityNotification.Announcement(text).post()
  }
}
