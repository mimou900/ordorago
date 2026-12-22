import OrdoragoKit
import SwiftUI

/// One screen per order state, as on the customer page. Real data only (rule 10).
struct OrderScreens: View {
  @Bindable var model: OrderModel
  @Bindable var alerts: AlertsHub
  let t: Strings

  var body: some View {
    let name = model.branch?.name ?? ""
    switch model.screen {
    case .loading:
      Page(name: name, t: t) {
        Centered { HStack(spacing: 12) { BreathingDot(); Text(t("customer.loading")).font(.display(22)) } }
      }
    case .connect:
      ConnectScreen(model: model, t: t)
    case .notFound:
      Message(title: t("customer.notFound.title"), lede: t("customer.notFound.lede"), icon: "questionmark", t: t)
    case .unavailable:
      Message(title: t("customer.unavailable.title"), lede: t("customer.unavailable.lede"), icon: "wifi.exclamationmark", t: t)
    case .preparing(let queue):
      PreparingScreen(model: model, alerts: alerts, t: t, queue: queue, recalled: false)
    case .recalled:
      PreparingScreen(model: model, alerts: alerts, t: t, queue: nil, recalled: true)
    case .ready, .onTheWay:
      ReadyScreen(model: model, alerts: alerts, t: t)
    case .collected:
      EndScreen(model: model, t: t, icon: "checkmark", title: t("customer.collected.title"),
                subtitle: t("customer.collected.subtitle"),
                lede: t("customer.collected.note", model.number ?? ""), thanks: true)
    case .cancelled(let reason):
      EndScreen(model: model, t: t, icon: "xmark", title: t("customer.cancelled.title", model.number ?? ""),
                subtitle: nil, lede: t("customer.cancelled.lede"), reason: reasonText(reason))
    case .expired:
      EndScreen(model: model, t: t, icon: "clock", title: t("customer.expired.title", model.number ?? ""),
                subtitle: nil, lede: t("customer.expired.lede"))
    }
  }

  /// Only the known reasons are shown: never free text.
  private func reasonText(_ reason: String?) -> String? {
    guard let reason, ["out_of_stock", "kitchen_closed", "order_problem"].contains(reason) else { return nil }
    return t("customer.cancelled.reasons.\(reason)")
  }
}

/// The Ink page with the top bar, a body and a foot pinned within thumb reach.
struct Page<Content: View>: View {
  let name: String
  var mute: Bool? = nil
  var onMute: () -> Void = {}
  let t: Strings
  @ViewBuilder var content: Content
  @Environment(\.goHome) private var goHome
  var body: some View {
    VStack(spacing: 16) {
      if !name.isEmpty || goHome != nil { TopBar(name: name, mute: mute, onMute: onMute, t: t) }
      content
    }
    .padding(.horizontal, 24).padding(.top, 12).padding(.bottom, 20)
    .frame(maxWidth: 432, maxHeight: .infinity, alignment: .top)
    .frame(maxWidth: .infinity)
    .background(Look.ink.ignoresSafeArea())
    .foregroundStyle(Look.pearl)
  }
}

struct Centered<Content: View>: View {
  @ViewBuilder var content: Content
  var body: some View { VStack { Spacer(); content; Spacer() } }
}

struct ConnectScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  @State private var number = ""
  @FocusState private var focused: Bool

  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      VStack(alignment: .leading, spacing: 16) {
        Text(t("customer.connect.title")).font(.display(34, relativeTo: .largeTitle))
          .accessibilityAddTraits(.isHeader)
        Text(t("customer.connect.lede")).font(.ui(17)).foregroundStyle(Look.textSecondary)
        Text(t("customer.connect.label")).font(.ui(15, weight: .semibold)).padding(.top, 8)
        TextField("", text: $number)
          .font(.display(40, relativeTo: .largeTitle))
          .textInputAutocapitalization(.characters)
          .autocorrectionDisabled()
          .keyboardType(.asciiCapable)
          .submitLabel(.go)
          .focused($focused)
          .onSubmit(send)
          .padding(.horizontal, 18).frame(minHeight: 72)
          .cardSurface(RoundedRectangle(cornerRadius: 18))
          .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(
            model.connectProblem == nil ? Look.controlBorder : Look.coralText, lineWidth: 1.5))
          .accessibilityLabel(t("customer.connect.label"))
        if let problem = model.connectProblem {
          Label(t("customer.connect.errors.\(key(problem))"), systemImage: "exclamationmark.circle")
            .font(.ui(15, weight: .medium)).foregroundStyle(Look.coralText)
        }
        Spacer()
        PrimaryButton(title: t(model.sending ? "customer.connect.sending" : "customer.connect.submit"),
                      disabled: model.sending, action: send)
        PoweredBy(t: t)
      }
    }
    .onAppear { focused = true }
  }

  private func send() { Task { await model.connect(number: number) } }

  private func key(_ problem: ConnectProblem) -> String {
    switch problem {
    case .empty: "empty"
    case .format: "format"
    case .rateLimited: "rateLimited"
    case .busy: "busy"
    case .generic: "generic"
    }
  }
}

struct PreparingScreen: View {
  @Bindable var model: OrderModel
  @Bindable var alerts: AlertsHub
  let t: Strings
  let queue: Int?
  let recalled: Bool
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    Page(name: model.branch?.name ?? "", mute: alerts.muted, onMute: { alerts.muted.toggle() }, t: t) {
      // A small iPhone or large text: the page scrolls, so no button is ever cut off
      ViewThatFits(in: .vertical) {
        content(compact: false)
        content(compact: true)
        ScrollView { content(compact: true) }.scrollIndicators(.hidden)
      }
    }
  }

  /// Older news looks older, and still reaches 4.5:1 on Pearl.
  private var faded: Double { scheme == .light ? 0.92 : 0.7 }

  /// Compact is for a small iPhone: tighter, and the alerts button before the steps, so the
  /// one thing to tap is on screen without scrolling.
  private func content(compact: Bool) -> some View {
    VStack(spacing: compact ? 10 : 16) {
      if model.reconnecting { ReconnectBanner(t: t) }
      VStack(spacing: compact ? 10 : 20) {
        VStack(spacing: compact ? 0 : 4) {
          Text(t("customer.order.yourOrder")).font(.ui(15)).foregroundStyle(Look.textSecondary)
          Text(t("customer.order.number", model.number ?? ""))
            .font(.display(compact ? 72 : 96, relativeTo: .largeTitle))
            .minimumScaleFactor(0.5).lineLimit(1)
            // Smaller only for a long number, never to make room for the scene below
            .fixedSize(horizontal: false, vertical: true)
          Button(t("customer.order.changeNumber")) { model.changeNumber() }
            .font(.ui(16, weight: .semibold)).underline().frame(minHeight: 44)
        }
        .accessibilityElement(children: .contain)
        // One scene per order, the same one the customer page shows (WaitingScene)
        WaitingSceneView(
          scene: WaitingScene(branchCode: model.branch?.code ?? "", number: model.number ?? ""),
          minHeight: compact ? 72 : 88)
          .layoutPriority(-1)  // decoration: it takes only the height the rest leaves
        VStack(spacing: compact ? 2 : 6) {
          Text(t("customer.preparing.status")).font(.display(26))
            .foregroundStyle(Look.amberText)
            .accessibilityAddTraits(.isHeader)
          if let queue, !recalled {
            Text(queue == 0 ? t("customer.preparing.next") : t.plural("customer.preparing.queue", queue))
              .font(.ui(18, weight: .semibold))
          }
        }
        .opacity(model.reconnecting ? faded : 1)
        if recalled {
          InfoCard(icon: "clock", title: t("customer.recalled.title"), text: t("customer.recalled.body"),
                   iconColor: Look.amberText, border: Look.amberText, compact: compact)
        }
        if !compact { Steps(t: t) }
        if !recalled { AlertCard(alerts: alerts, t: t, compact: compact) }
        if compact { Steps(t: t) }
        Spacer(minLength: 0).layoutPriority(-2)
        VStack(spacing: 10) {
          Text(t("customer.preparing.live")).font(.ui(13.5)).foregroundStyle(Look.textTertiary)
          if !recalled, alerts.offersPager {
            PrimaryButton(title: t("customer.alerts.offerPager.action")) { alerts.pager = true }
          }
        }
      }
    }
  }
}

struct Steps: View {
  let t: Strings
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      step(t("customer.steps.received"), done: true, now: false)
      step(t("customer.steps.preparing"), done: false, now: true)
      step(t("customer.steps.ready"), done: false, now: false)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(t("customer.steps.label"))
  }
  private func step(_ text: String, done: Bool, now: Bool) -> some View {
    HStack(spacing: 12) {
      Group {
        if now {
          EdgedCircle(fill: Brand.amber, line: 2.5)
        } else if done {
          Circle().fill(Look.pearl)
        } else {
          Circle().strokeBorder(Look.mutedLine, lineWidth: 2.5)
        }
      }
      .frame(width: 14, height: 14).accessibilityHidden(true)
      Text(text).font(.ui(15, weight: now ? .semibold : .regular))
        .foregroundStyle(done || now ? Look.pearl : Look.textSecondary)
      if now {
        Spacer()
        Text(t("customer.steps.now")).font(.ui(13, weight: .semibold)).foregroundStyle(Look.amberText)
      }
    }
  }
}

/// Alerts on (the App Clip's 8 hours of notifications, or the full app's), the full app's
/// offer to turn them on, or pager mode, one at a time.
struct AlertCard: View {
  @Bindable var alerts: AlertsHub
  let t: Strings
  var compact = false
  var body: some View {
    if alerts.pager {
      VStack(spacing: 8) {
        InfoCard(icon: "iphone", title: t("customer.alerts.pager.title"), text: t("customer.alerts.pager.body"), compact: compact)
        Button(t("customer.alerts.pager.off")) { alerts.pager = false }
          .font(.ui(15, weight: .medium)).foregroundStyle(Look.textSecondary).frame(minHeight: 44)
      }
    } else if alerts.offersPush {
      // Not asked yet, or only an App Clip's 8 hours (silent on a locked phone): one tap
      // brings iOS's question; pager mode stays the other way
      VStack(spacing: 10) {
        InfoCard(icon: "bell", title: t("customer.alerts.offerPush.title"), text: t("customer.alerts.offerPush.body"), compact: compact)
        PrimaryButton(title: t("customer.alerts.offerPush.action")) { Task { await alerts.requestAlerts() } }
        Button(t("customer.alerts.offerPager.action")) { alerts.pager = true }
          .font(.ui(15, weight: .medium)).foregroundStyle(Look.textSecondary).frame(minHeight: 44)
      }
    } else if alerts.notificationsOn {
      InfoCard(icon: "bell", title: t("customer.alerts.on.title"), text: t("customer.alerts.on.body"), compact: compact)
    } else if alerts.offersPager {
      InfoCard(icon: "iphone", title: t("customer.alerts.offerPager.title"), text: t("customer.alerts.offerPager.body"), compact: compact)
    }
  }
}

struct ReconnectBanner: View {
  let t: Strings
  var body: some View {
    HStack(spacing: 10) {
      ProgressView().tint(Look.pearl)
      Text(t("customer.reconnecting.title")).font(.ui(15, weight: .semibold))
      Spacer()
    }
    .padding(.vertical, 12).padding(.horizontal, 16)
    .cardSurface(RoundedRectangle(cornerRadius: 16))
    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Look.controlBorder, lineWidth: 1.5))
    .accessibilityElement(children: .combine)
  }
}

/// READY: the whole screen turns Lime, the number lands once, "I'm coming" in thumb reach.
struct ReadyScreen: View {
  @Bindable var model: OrderModel
  @Bindable var alerts: AlertsHub
  let t: Strings
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var landed = false
  @State private var sending = false

  var body: some View {
    VStack(spacing: 16) {
      TopBar(name: model.branch?.name ?? "", mute: alerts.muted, onMute: { alerts.muted.toggle() }, t: t, onLime: true)
      if model.reconnecting { ReconnectBanner(t: t).foregroundStyle(Brand.pearl).colorScheme(.dark) }
      Spacer()
      Image(systemName: "checkmark").font(.system(size: 48, weight: .bold))
        .foregroundStyle(Brand.signalLime)
        .frame(width: 112, height: 112).background(Circle().fill(Brand.ink))
        .accessibilityHidden(true)
      Text(t("customer.ready.title")).font(.display(40, relativeTo: .largeTitle))
        .multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
      Text(t("customer.order.number", model.number ?? "")).font(.display(112, relativeTo: .largeTitle))
        .minimumScaleFactor(0.4).lineLimit(1)
        .scaleEffect(landed || reduceMotion ? 1 : 0.85).opacity(landed || reduceMotion ? 1 : 0)
      if let pickup = model.pickupText, !pickup.isEmpty {
        Label(pickup, systemImage: "mappin.and.ellipse").font(.ui(18, weight: .semibold))
      }
      Spacer()
      if model.screen == .onTheWay {
        HStack(alignment: .top, spacing: 14) {
          Image(systemName: "figure.walk").font(.system(size: 22, weight: .semibold))
            .foregroundStyle(Brand.signalLime).accessibilityHidden(true)
          VStack(alignment: .leading, spacing: 4) {
            Text(t("customer.ready.onTheWayTitle")).font(.display(20, relativeTo: .headline))
            Text(t("customer.ready.onTheWayBody")).font(.ui(15)).foregroundStyle(Brand.textOnInkCard)
          }
          Spacer(minLength: 0)
        }
        .padding(20).foregroundStyle(Brand.pearl)
        .background(RoundedRectangle(cornerRadius: 22).fill(Brand.ink))
        .accessibilityElement(children: .combine)
      } else {
        if model.comingFailed {
          Label(t("customer.ready.comingError"), systemImage: "exclamationmark.circle")
            .font(.ui(15, weight: .semibold))
        }
        Button {
          sending = true
          Task {
            await model.acknowledge()
            sending = false
          }
        } label: {
          Text(t("customer.ready.coming")).font(.display(20, relativeTo: .title3))
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(Capsule().fill(Brand.ink)).foregroundStyle(Brand.signalLime)
        }
        .disabled(sending)
      }
    }
    .padding(.horizontal, 24).padding(.top, 12).padding(.bottom, 20)
    .frame(maxWidth: 432, maxHeight: .infinity)
    .frame(maxWidth: .infinity)
    .background(Brand.signalLime.ignoresSafeArea())
    .foregroundStyle(Brand.ink)
    .onAppear {
      // The number lands once, at this moment only (motion token "bounce")
      withAnimation(.spring(duration: 0.35, bounce: 0.3).delay(0.12)) { landed = true }
    }
  }
}

/// Collected, cancelled and expired: what happened, then "Track another order". Collected
/// also invites a Google review or private stars (`ThanksSection`), in a scroll view.
struct EndScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  let icon: String
  let title: String
  let subtitle: String?
  let lede: String
  var reason: String? = nil
  var thanks = false

  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      if thanks {
        VStack(spacing: 16) {
          ScrollView {
            VStack(alignment: .leading, spacing: 20) {
              summary
              ThanksSection(model: model, t: t)
            }
            .padding(.top, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
          }
          .scrollBounceBehavior(.basedOnSize)
          // One primary per screen: with the review button, this one is a text link
          if case .review = model.invitation {
            Button(t("customer.trackAnother")) { model.changeNumber() }
              .font(.ui(16, weight: .semibold)).underline()
              .frame(maxWidth: .infinity, minHeight: 44)
          } else {
            PrimaryButton(title: t("customer.trackAnother")) { model.changeNumber() }
          }
          PoweredBy(t: t)
        }
      } else {
        VStack(alignment: .leading, spacing: 20) {
          Spacer()
          summary
          Spacer()
          PrimaryButton(title: t("customer.trackAnother")) { model.changeNumber() }
          PoweredBy(t: t)
        }
      }
    }
  }

  /// The icon, what happened and why.
  @ViewBuilder private var summary: some View {
    Image(systemName: icon).font(.system(size: 28, weight: .bold))
      .frame(width: 72, height: 72).cardSurface(Circle()).accessibilityHidden(true)
    VStack(alignment: .leading, spacing: 6) {
      Text(title).font(.display(34, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
      if let subtitle { Text(subtitle).font(.display(22)).foregroundStyle(Look.textSecondary) }
    }
    Text(lede).font(.ui(17)).foregroundStyle(Look.textSecondary)
    if let reason {
      VStack(alignment: .leading, spacing: 4) {
        Text(t("customer.cancelled.reasonLabel")).font(.ui(13)).foregroundStyle(Look.textTertiary)
        Text(reason).font(.ui(18, weight: .semibold))
      }
      .padding(.vertical, 16).padding(.horizontal, 20)
      .frame(maxWidth: .infinity, alignment: .leading)
      .cardSurface(RoundedRectangle(cornerRadius: 22))
      .accessibilityElement(children: .combine)
    }
  }
}

struct Message: View {
  let title: String
  let lede: String
  let icon: String
  let t: Strings
  var body: some View {
    Page(name: "", t: t) {
      Centered {
        VStack(spacing: 16) {
          Image(systemName: icon).font(.system(size: 28, weight: .bold))
            .frame(width: 72, height: 72).cardSurface(Circle()).accessibilityHidden(true)
          Text(title).font(.display(30, relativeTo: .largeTitle)).multilineTextAlignment(.center)
            .accessibilityAddTraits(.isHeader)
          Text(lede).font(.ui(17)).foregroundStyle(Look.textSecondary).multilineTextAlignment(.center)
        }
      }
    }
  }
}
