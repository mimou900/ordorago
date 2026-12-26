import OrdoragoKit
import SwiftUI
import UIKit

// The scan of the one printed code until its order is theirs (decisions 63 and 72): the same
// screens and words as the customer page.

/// A text button under the main one.
private struct TextLink: View {
  let title: String
  let action: () -> Void
  var body: some View {
    Button(title, action: action)
      .font(.ui(16, weight: .semibold)).underline()
      .frame(maxWidth: .infinity, minHeight: 44)
  }
}

private struct Heading: View {
  let title: String
  let lede: String
  var body: some View {
    VStack(spacing: 10) {
      Text(title).font(.display(32, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
      Text(lede).font(.ui(17)).foregroundStyle(Brand.textSecondary)
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
  }
}

private struct AnswerFailed: View {
  let t: Strings
  var body: some View {
    Label(t("customer.connect.errors.generic"), systemImage: "exclamationmark.circle")
      .font(.ui(15, weight: .semibold))
      .onAppear {
        AccessibilityNotification.Announcement(t("customer.connect.errors.generic")).post()
      }
  }
}

/// "Is 34 yours?": the number as on their receipt, and one tap.
struct ConfirmScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  let number: String
  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      Centered {
        VStack(spacing: 20) {
          VStack(spacing: 4) {
            Text(t("customer.order.yourOrder")).font(.ui(15)).foregroundStyle(Brand.textSecondary)
            Text(t("customer.order.number", number)).font(.display(96, relativeTo: .largeTitle))
              .minimumScaleFactor(0.5).lineLimit(1)
          }
          .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
          WaitingSceneView(scene: WaitingScene(branchCode: model.branch?.code ?? "", number: number))
          Text(t("customer.preparing.status")).font(.display(26)).foregroundStyle(Brand.amber)
        }
      }
      if model.answerFailed { AnswerFailed(t: t) }
      PrimaryButton(title: t("customer.scan.mine", number), disabled: model.sending) {
        Task { await model.answer(.yes, number: number) }
      }
      TextLink(title: t("customer.scan.notMine")) {
        Task { await model.answer(.no, number: number) }
      }
    }
  }
}

struct PickScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  let numbers: [String]
  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      ScrollView {
        VStack(spacing: 14) {
          Heading(title: t("customer.scan.which"), lede: t("customer.scan.whichHint"))
            .padding(.vertical, 20)
          ForEach(numbers, id: \.self) { number in
            Button { Task { await model.answer(.pick, number: number) } } label: {
              Text(verbatim: number).font(.display(44, relativeTo: .largeTitle))
                .minimumScaleFactor(0.5).lineLimit(1)
                .frame(maxWidth: .infinity, minHeight: 84)
                .background(RoundedRectangle(cornerRadius: 22).fill(Brand.surface))
                .overlay(
                  RoundedRectangle(cornerRadius: 22).strokeBorder(Brand.controlBorder, lineWidth: 1.5))
            }
            .disabled(model.sending)
          }
        }
      }
      .scrollBounceBehavior(.basedOnSize)
      if model.answerFailed { AnswerFailed(t: t) }
      TextLink(title: t("customer.scan.type")) { model.typeInstead() }
    }
  }
}

struct EarlyScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  let number: String?
  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      Centered {
        VStack(spacing: 24) {
          WaitingSceneView(scene: .pan)
          Heading(
            title: number.map { t("customer.scan.notAdded", $0) } ?? t("customer.scan.early"),
            lede: t(number == nil ? "customer.scan.earlyHint" : "customer.scan.notAddedHint"))
        }
      }
      TextLink(title: t("customer.scan.type")) { model.typeInstead() }
    }
  }
}

/// Why the iPhone is about to ask where it is, before it does.
struct PlaceScreen: View {
  @Bindable var model: OrderModel
  let t: Strings
  let problem: PlaceProblem?
  @Environment(\.openURL) private var openURL

  private var words: String {
    switch problem {
    case nil: "ask"
    case .denied: "denied"
    case .far: "far"
    }
  }

  var body: some View {
    Page(name: model.branch?.name ?? "", t: t) {
      Centered {
        VStack(spacing: 20) {
          Image(systemName: "mappin.and.ellipse").font(.system(size: 28, weight: .bold))
            .frame(width: 72, height: 72).background(Circle().fill(Brand.surface))
            .accessibilityHidden(true)
          Heading(
            title: t("customer.scan.place.\(words)"), lede: t("customer.scan.place.\(words)Hint"))
        }
      }
      PrimaryButton(
        title: t(problem == nil ? "customer.scan.place.here" : "customer.scan.place.again"),
        disabled: model.sending
      ) {
        // iOS asks once; after a no, only its Settings can change it
        if problem == .denied, !model.placeGranted,
          let settings = URL(string: UIApplication.openSettingsURLString)
        {
          openURL(settings)
        } else {
          Task { await model.shareHere() }
        }
      }
    }
  }
}
