import SwiftUI

/// What doesn't change while the card is up: set by the App Clip when it starts the card.
/// No order token in here: "I'm coming" finds it through the counter code.
public struct OrderCardInfo: Codable, Hashable, Sendable {
  public var code: String
  public var number: String
  public var branchName: String
  public var pickupText: String
  /// The language the App Clip shows (the phone's, if the branch offers it).
  public var language: String
  /// When the order was placed: the waiting time counts up from here, on the phone.
  public var since: Date

  public init(code: String, number: String, branchName: String, pickupText: String,
              language: String, since: Date) {
    self.code = code
    self.number = number
    self.branchName = branchName
    self.pickupText = pickupText
    self.language = language
    self.since = since
  }
}

// The order card on the Lock Screen (docs/design/live-activity.html, approved 2026-12-13).
// Colour means state: Ink with Amber while preparing, all Lime only at READY (rule 8).
// iOS cross-fades between states; we add no animation of our own.

/// The Lock Screen card. `coming` is the "I'm coming" button, which the widget makes from
/// an App Intent; it is only drawn on READY.
public struct OrderCardView<Coming: View>: View {
  let info: OrderCardInfo
  let card: OrderCard
  let coming: Coming

  public init(info: OrderCardInfo, state: OrderCardState, @ViewBuilder coming: () -> Coming) {
    self.info = info
    self.card = OrderCard(state)
    self.coming = coming()
  }

  private var t: Strings { Strings(language: info.language) }
  private var number: String { t("customer.order.number", info.number) }

  public var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      switch card {
      case .preparing, .recalled:
        head(waiting: true)
        HStack(spacing: 12) {
          CardNumber(text: number)
          Spacer(minLength: 0)
          if card == .recalled {
            Titled(title: t("customer.recalled.title"), sub: t("customer.recalled.body"),
                   titleColor: Brand.amber, subColor: Brand.textSecondary)
          } else {
            HStack(spacing: 8) {
              Circle().fill(Brand.amber).frame(width: 12, height: 12).accessibilityHidden(true)
              Text(t("customer.preparing.status")).font(.display(19, relativeTo: .headline))
            }
            .foregroundStyle(Brand.amber)
          }
        }
        if card == .preparing { CardSteps(t: t) }
      case .ready:
        head(waiting: false)
        HStack(spacing: 12) {
          CardNumber(text: number)
          Spacer(minLength: 0)
          Titled(title: t("customer.ready.title"), sub: info.pickupText, titleColor: Brand.ink,
                 subColor: Brand.ink.opacity(0.85))
        }
        coming
      case .onTheWay:
        head(waiting: false)
        HStack(spacing: 12) {
          CardNumber(text: number)
          Spacer(minLength: 0)
          Titled(title: t("customer.ready.onTheWayTitle"), sub: t("customer.ready.onTheWayBody"),
                 titleColor: Brand.ink, subColor: Brand.ink.opacity(0.85))
          Image(systemName: "checkmark").font(.system(size: 14, weight: .heavy))
            .foregroundStyle(Brand.signalLime)
            .frame(width: 30, height: 30).background(Circle().fill(Brand.ink))
            .accessibilityHidden(true)
        }
      case .collected:
        HStack(spacing: 12) {
          Titled(title: t("customer.collected.title"), sub: t("customer.collected.subtitle"),
                 titleColor: Brand.pearl, subColor: Brand.textSecondary, alignment: .leading)
          Spacer(minLength: 0)
          CardNumber(text: number, size: 34).foregroundStyle(Brand.textSecondary)
        }
        HStack {
          Text(verbatim: info.branchName).font(.ui(13)).foregroundStyle(Brand.textSecondary)
          Spacer()
          BrandMark()
        }
      case .cancelled(let reason):
        ended(icon: "exclamationmark", iconColor: Brand.coral,
              title: t("customer.cancelled.title", info.number), sub: t("customer.cancelled.lede"),
              reason: reason.map { t("customer.cancelled.reasons.\($0)") })
      case .expired:
        ended(icon: "clock", iconColor: Brand.textSecondary,
              title: t("customer.expired.title", info.number), sub: t("customer.expired.lede"),
              reason: nil)
      }
    }
    .padding(.vertical, 14).padding(.horizontal, 18)
    .foregroundStyle(card.isLime ? Brand.ink : Brand.pearl)
    .background(card.isLime ? Brand.signalLime : Brand.ink)
    .overlay {
      if card == .recalled {
        RoundedRectangle(cornerRadius: 24).strokeBorder(Brand.amber, lineWidth: 1.5)
      }
    }
    .environment(\.locale, t.locale)
  }

  private func head(waiting: Bool) -> some View {
    HStack(spacing: 8) {
      Text(verbatim: String(info.branchName.prefix(1)).uppercased())
        .font(.display(11, relativeTo: .caption))
        .frame(width: 22, height: 22)
        .background(Circle().fill(card.isLime ? Brand.ink.opacity(0.14) : Color(white: 0.2)))
        .accessibilityHidden(true)
      Text(verbatim: info.branchName).font(.ui(13, weight: .semibold)).lineLimit(1)
      Spacer(minLength: 8)
      if waiting { WaitingTime(since: info.since, t: t) }
    }
  }

  private func ended(icon: String, iconColor: Color, title: String, sub: String, reason: String?)
    -> some View
  {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 12) {
        Image(systemName: icon).font(.system(size: 14, weight: .bold)).foregroundStyle(iconColor)
          .frame(width: 30, height: 30).background(Circle().fill(Brand.surface))
          .accessibilityHidden(true)
        Titled(title: title, sub: sub, titleColor: Brand.pearl, subColor: Brand.textSecondary,
               alignment: .leading)
        Spacer(minLength: 0)
      }
      HStack(spacing: 6) {
        Text(verbatim: info.branchName)
        if let reason {
          Text(verbatim: "·").accessibilityHidden(true)
          Text(reason)
        }
      }
      .font(.ui(13)).foregroundStyle(Brand.textSecondary)
    }
  }
}

/// "Waiting 6:12": counted by the phone from when the order was placed, never estimated.
public struct WaitingTime: View {
  let since: Date
  let t: Strings
  public init(since: Date, t: Strings) {
    self.since = since
    self.t = t
  }
  public var body: some View {
    HStack(spacing: 4) {
      Text(t("customer.liveActivity.waiting")).font(.ui(13))
      Text(timerInterval: since...Date.distantFuture, countsDown: false)
        .font(.ui(13, weight: .semibold)).monospacedDigit()
    }
    .foregroundStyle(Brand.textSecondary)
    .accessibilityElement(children: .combine)
  }
}

public struct CardNumber: View {
  let text: String
  var size: CGFloat = 42
  public init(text: String, size: CGFloat = 42) {
    self.text = text
    self.size = size
  }
  public var body: some View {
    Text(text).font(.display(size, relativeTo: .largeTitle)).lineLimit(1)
      .minimumScaleFactor(0.6).fixedSize(horizontal: true, vertical: false)
  }
}

struct Titled: View {
  let title: String
  let sub: String
  let titleColor: Color
  let subColor: Color
  var alignment: HorizontalAlignment = .trailing
  var body: some View {
    VStack(alignment: alignment, spacing: 2) {
      Text(title).font(.display(18, relativeTo: .headline)).foregroundStyle(titleColor)
      Text(sub).font(.ui(14)).foregroundStyle(subColor)
    }
    .multilineTextAlignment(alignment == .leading ? .leading : .trailing)
    .lineLimit(2)
  }
}

/// The real states as three bars (not a progress bar): the middle one stays Amber until READY.
struct CardSteps: View {
  let t: Strings
  var body: some View {
    HStack(spacing: 6) {
      step(t("customer.steps.received"), color: Brand.pearl, text: Brand.pearl)
      step(t("customer.steps.preparing"), color: Brand.amber, text: Brand.amber)
      step(t("customer.steps.ready"), color: Brand.mutedLine, text: Brand.textTertiary)
    }
    .accessibilityHidden(true)  // the status above already says it
  }
  private func step(_ label: String, color: Color, text: Color) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      Capsule().fill(color).frame(height: 5)
      Text(label).font(.ui(11.5)).foregroundStyle(text).lineLimit(1).minimumScaleFactor(0.8)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// ORDORAGO with its last O in Lime, the one Lime rule 8 allows outside READY.
public struct BrandMark: View {
  public init() {}
  public var body: some View {
    HStack(spacing: 1) {
      ring(false); Text(verbatim: "RD"); ring(false); Text(verbatim: "RAG"); ring(true)
    }
    .font(.display(12, relativeTo: .caption)).foregroundStyle(Brand.textTertiary)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: "ORDORAGO"))
  }
  private func ring(_ ready: Bool) -> some View {
    Circle().strokeBorder(ready ? Brand.signalLime : Brand.textTertiary, lineWidth: 1.4)
      .background(Circle().fill(ready ? Brand.signalLime : .clear))
      .frame(width: 9, height: 9)
  }
}

/// The "I'm coming" look on the card: Ink with Lime text on the Lime card, Lime on the
/// Island's black. The action itself comes from the widget (an App Intent).
public struct ComingLabel: View {
  let t: Strings
  var onBlack = false
  public init(t: Strings, onBlack: Bool = false) {
    self.t = t
    self.onBlack = onBlack
  }
  public var body: some View {
    Text(t("customer.ready.coming")).font(.ui(16, weight: .semibold))
      .frame(maxWidth: .infinity, minHeight: 44)
      .background(Capsule().fill(onBlack ? Brand.signalLime : Brand.ink))
      .foregroundStyle(onBlack ? Brand.ink : Brand.signalLime)
  }
}

/// The Dynamic Island's compact sides and minimal dot.
public struct IslandNumber: View {
  let info: OrderCardInfo
  let card: OrderCard
  public init(info: OrderCardInfo, state: OrderCardState) {
    self.info = info
    self.card = OrderCard(state)
  }
  public var body: some View {
    Text(Strings(language: info.language)("customer.order.number", info.number))
      .font(.display(15, relativeTo: .headline))
      .foregroundStyle(card.isLime ? Brand.signalLime : .white)
      .lineLimit(1)
  }
}

public struct IslandStatus: View {
  let info: OrderCardInfo
  let card: OrderCard
  public init(info: OrderCardInfo, state: OrderCardState) {
    self.info = info
    self.card = OrderCard(state)
  }
  public var body: some View {
    let t = Strings(language: info.language)
    HStack(spacing: 6) {
      IslandDot(card: card)
      if card.isLime {
        Text(t("customer.liveActivity.ready")).font(.ui(14, weight: .semibold))
          .foregroundStyle(Brand.signalLime)
      } else if card.isOpen {
        Text(timerInterval: info.since...Date.distantFuture, countsDown: false)
          .font(.ui(14, weight: .semibold)).monospacedDigit().foregroundStyle(.white)
          .frame(maxWidth: 52)
      }
    }
  }
}

public struct IslandDot: View {
  let card: OrderCard
  public init(card: OrderCard) { self.card = card }
  public var body: some View {
    Circle()
      .fill(card.isLime ? Brand.signalLime : card.isOpen ? Brand.amber : Brand.textTertiary)
      .frame(width: 10, height: 10)
      .accessibilityHidden(true)
  }
}

/// The Dynamic Island, expanded: the card's content on the Island's black. At READY the
/// number and "I'm coming" are Lime, both READY elements (rule 8).
public struct IslandExpanded<Coming: View>: View {
  let info: OrderCardInfo
  let card: OrderCard
  let coming: Coming

  public init(info: OrderCardInfo, state: OrderCardState, @ViewBuilder coming: () -> Coming) {
    self.info = info
    self.card = OrderCard(state)
    self.coming = coming()
  }

  public var body: some View {
    let t = Strings(language: info.language)
    VStack(spacing: 12) {
      HStack(spacing: 12) {
        CardNumber(text: t("customer.order.number", info.number))
          .foregroundStyle(card.isLime ? Brand.signalLime : .white)
        Spacer(minLength: 0)
        switch card {
        case .preparing:
          VStack(alignment: .trailing, spacing: 4) {
            HStack(spacing: 8) {
              IslandDot(card: card)
              Text(t("customer.preparing.status")).font(.display(18, relativeTo: .headline))
            }
            .foregroundStyle(Brand.amber)
            WaitingTime(since: info.since, t: t)
          }
        case .recalled:
          Titled(title: t("customer.recalled.title"), sub: t("customer.recalled.body"),
                 titleColor: Brand.amber, subColor: Brand.textOnInkCard)
        case .ready:
          Titled(title: t("customer.ready.title"), sub: info.pickupText, titleColor: .white,
                 subColor: Brand.textOnInkCard)
        case .onTheWay:
          Titled(title: t("customer.ready.onTheWayTitle"), sub: t("customer.ready.onTheWayBody"),
                 titleColor: .white, subColor: Brand.textOnInkCard)
        case .collected:
          Titled(title: t("customer.collected.title"), sub: t("customer.collected.subtitle"),
                 titleColor: .white, subColor: Brand.textOnInkCard)
        case .cancelled:
          Titled(title: t("customer.cancelled.title", info.number), sub: t("customer.cancelled.lede"),
                 titleColor: .white, subColor: Brand.textOnInkCard)
        case .expired:
          Titled(title: t("customer.expired.title", info.number), sub: t("customer.expired.lede"),
                 titleColor: .white, subColor: Brand.textOnInkCard)
        }
      }
      if card == .ready { coming }
    }
    .foregroundStyle(.white)
    .environment(\.locale, t.locale)
  }
}
