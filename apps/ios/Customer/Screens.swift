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
    case .confirm(let number):
      ConfirmScreen(model: model, t: t, number: number)
    case .pick(let numbers):
      PickScreen(model: model, t: t, numbers: numbers)
    case .early(let number):
      EarlyScreen(model: model, t: t, number: number)
    case .place(let problem):
      PlaceScreen(model: model, t: t, problem: problem)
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
    .background(Brand.ink.ignoresSafeArea())
    .foregroundStyle(Brand.pearl)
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
        Text(t("customer.connect.lede")).font(.ui(17)).foregroundStyle(Brand.textSecondary)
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
          .background(RoundedRectangle(cornerRadius: 18).fill(Brand.surface))
          .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(
            model.connectProblem == nil ? Brand.controlBorder : Brand.coral, lineWidth: 1.5))
          .accessibilityLabel(t("customer.connect.label"))
        if let problem = model.connectProblem {
          Label(t("customer.connect.errors.\(key(problem))"), systemImage: "exclamationmark.circle")
            .font(.ui(15, weight: .medium)).foregroundStyle(Brand.coral)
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
    case .expired: "expired"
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

  var body: some View {
    Page(name: model.branch?.name ?? "", mute: alerts.muted, onMute: { alerts.muted.toggle() }, t: t) {
      // A small iPhone or large text: the page scrolls, so no button is ever cut off
      ViewThatFits(in: .vertical) {
        content
        ScrollView { content }.scrollIndicators(.hidden)
      }
    }
  }

  @ViewBuilder private var content: some View {
    VStack(spacing: 16) {
      if model.reconnecting { ReconnectBanner(t: t) }
      VStack(spacing: 20) {
        VStack(spacing: 4) {
          Text(t("customer.order.yourOrder")).font(.ui(15)).foregroundStyle(Brand.textSecondary)
          Text(t("customer.order.number", model.number ?? "")).font(.display(96, relativeTo: .largeTitle))
            .minimumScaleFactor(0.5).lineLimit(1)
            // Smaller only for a long number, never to make room for the scene below
            .fixedSize(horizontal: false, vertical: true)
          Button(t("customer.order.changeNumber")) { model.changeNumber() }
            .font(.ui(16, weight: .semibold)).underline().frame(minHeight: 44)
        }
        .accessibilityElement(children: .contain)
        // One scene per order, the same one the customer page shows (WaitingScene)
        WaitingSceneView(scene: WaitingScene(branchCode: model.branch?.code ?? "", number: model.number ?? ""))
          .layoutPriority(-1)  // decoration: it takes only the height the rest leaves
        VStack(spacing: 6) {
          Text(t("customer.preparing.status")).font(.display(26))
            .foregroundStyle(Brand.amber)
            .accessibilityAddTraits(.isHeader)
          if let queue, !recalled {
            Text(queue == 0 ? t("customer.preparing.next") : t.plural("customer.preparing.queue", queue))
              .font(.ui(18, weight: .semibold))
          }
        }
        .opacity(model.reconnecting ? 0.7 : 1)
        if recalled {
          InfoCard(icon: "clock", title: t("customer.recalled.title"), text: t("customer.recalled.body"),
                   iconColor: Brand.amber, border: Brand.amber)
        }
        Steps(t: t)
        if !recalled { AlertCard(alerts: alerts, t: t) }
        Spacer(minLength: 0).layoutPriority(-2)
        VStack(spacing: 10) {
          Text(t("customer.preparing.live")).font(.ui(13.5)).foregroundStyle(Brand.textTertiary)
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
      Circle().strokeBorder(done ? Brand.pearl : now ? Brand.amber : Brand.mutedLine, lineWidth: 2.5)
        .background(Circle().fill(done ? Brand.pearl : now ? Brand.amber : .clear))
        .frame(width: 14, height: 14).accessibilityHidden(true)
      Text(text).font(.ui(15, weight: now ? .semibold : .regular))
        .foregroundStyle(done || now ? Brand.pearl : Brand.textSecondary)
      if now {
        Spacer()
        Text(t("customer.steps.now")).font(.ui(13, weight: .semibold)).foregroundStyle(Brand.amber)
      }
    }
  }
}

/// Alerts on (the App Clip's 8 hours of notifications, or the full app's), the full app's
/// offer to turn them on, or pager mode, one at a time.
struct AlertCard: View {
  @Bindable var alerts: AlertsHub
  let t: Strings
  var body: some View {
    if alerts.pager {
      VStack(spacing: 8) {
        InfoCard(icon: "iphone", title: t("customer.alerts.pager.title"), text: t("customer.alerts.pager.body"))
        Button(t("customer.alerts.pager.off")) { alerts.pager = false }
          .font(.ui(15, weight: .medium)).foregroundStyle(Brand.textSecondary).frame(minHeight: 44)
      }
    } else if alerts.offersPush {
      // Not asked yet, or only an App Clip's 8 hours (silent on a locked phone): one tap
      // brings iOS's question; pager mode stays the other way
      VStack(spacing: 10) {
        InfoCard(icon: "bell", title: t("customer.alerts.offerPush.title"), text: t("customer.alerts.offerPush.body"))
        PrimaryButton(title: t("customer.alerts.offerPush.action")) { Task { await alerts.requestAlerts() } }
        Button(t("customer.alerts.offerPager.action")) { alerts.pager = true }
          .font(.ui(15, weight: .medium)).foregroundStyle(Brand.textSecondary).frame(minHeight: 44)
      }
    } else if alerts.notificationsOn {
      InfoCard(icon: "bell", title: t("customer.alerts.on.title"), text: t("customer.alerts.on.body"))
    } else if alerts.offersPager {
      InfoCard(icon: "iphone", title: t("customer.alerts.offerPager.title"), text: t("customer.alerts.offerPager.body"))
    }
  }
}

struct ReconnectBanner: View {
  let t: Strings
  var body: some View {
    HStack(spacing: 10) {
      ProgressView().tint(Brand.pearl)
      Text(t("customer.reconnecting.title")).font(.ui(15, weight: .semibold))
      Spacer()
    }
    .padding(.vertical, 12).padding(.horizontal, 16)
    .background(RoundedRectangle(cornerRadius: 16).fill(Brand.surface))
    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Brand.controlBorder, lineWidth: 1.5))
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
            Button(t("customer.trackAnother")) { Task { await model.newOrder() } }
              .font(.ui(16, weight: .semibold)).underline()
              .frame(maxWidth: .infinity, minHeight: 44)
          } else {
            PrimaryButton(title: t("customer.trackAnother")) { Task { await model.newOrder() } }
          }
          PoweredBy(t: t)
        }
      } else {
        VStack(alignment: .leading, spacing: 20) {
          Spacer()
          summary
          Spacer()
          PrimaryButton(title: t("customer.trackAnother")) { Task { await model.newOrder() } }
          PoweredBy(t: t)
        }
      }
    }
  }

  /// The icon, what happened and why.
  @ViewBuilder private var summary: some View {
    Image(systemName: icon).font(.system(size: 28, weight: .bold))
      .frame(width: 72, height: 72).background(Circle().fill(Brand.surface)).accessibilityHidden(true)
    VStack(alignment: .leading, spacing: 6) {
      Text(title).font(.display(34, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
      if let subtitle { Text(subtitle).font(.display(22)).foregroundStyle(Brand.textSecondary) }
    }
    Text(lede).font(.ui(17)).foregroundStyle(Brand.textSecondary)
    if let reason {
      VStack(alignment: .leading, spacing: 4) {
        Text(t("customer.cancelled.reasonLabel")).font(.ui(13)).foregroundStyle(Brand.textTertiary)
        Text(reason).font(.ui(18, weight: .semibold))
      }
      .padding(.vertical, 16).padding(.horizontal, 20)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: 22).fill(Brand.surface))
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
            .frame(width: 72, height: 72).background(Circle().fill(Brand.surface)).accessibilityHidden(true)
          Text(title).font(.display(30, relativeTo: .largeTitle)).multilineTextAlignment(.center)
            .accessibilityAddTraits(.isHeader)
          Text(lede).font(.ui(17)).foregroundStyle(Brand.textSecondary).multilineTextAlignment(.center)
        }
      }
    }
  }
}
