import AVFoundation
import OrdoragoKit
import SwiftUI
import VisionKit

/// Opened with no QR link (from the Home Screen, the App Library, or by an App Reviewer):
/// scan the counter QR or type the code under it, and the orders of the last 24 hours. Never a
/// spinner or an empty screen (docs/design/app-home.html).
struct HomeScreen: View {
  @Bindable var orders: RecentOrders
  let open: (String) -> Void
  @State private var input = ""
  @State private var invalid = false
  @State private var scanning = false
  @State private var cameraOff = false
  @FocusState private var typing: Bool
  @Environment(\.scenePhase) private var phase

  private let t = Strings(language: chooseLanguage(
    preferred: Locale.preferredLanguages, offered: liveLanguages, main: "en"))

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        Wordmark(size: 22).padding(.top, 8).accessibilityAddTraits(.isHeader)
        if orders.rows.isEmpty {
          VStack(alignment: .leading, spacing: 8) {
            Text(t("customer.app.title")).font(.display(34, relativeTo: .largeTitle))
              .accessibilityAddTraits(.isHeader)
            Text(t("customer.app.lede")).font(.ui(17)).foregroundStyle(Look.textSecondary)
          }
        } else {
          Text(t("customer.app.orders")).font(.ui(15, weight: .semibold))
            .foregroundStyle(Look.textSecondary).accessibilityAddTraits(.isHeader)
          VStack(spacing: 10) {
            ForEach(orders.rows) { row in OrderRow(row: row, t: t) { open(row.code) } }
          }
        }
        PrimaryButton(title: t(orders.rows.isEmpty ? "customer.app.scan" : "customer.app.scanNew"),
                      action: startScan)
        if cameraOff {
          Label(t("customer.app.cameraOff"), systemImage: "camera")
            .font(.ui(15, weight: .medium)).foregroundStyle(Look.textSecondary)
        }
        HStack(spacing: 12) {
          Rectangle().fill(Look.controlBorder).frame(height: 1)
          Text(t("customer.app.orWord")).font(.ui(13)).foregroundStyle(Look.textTertiary)
          Rectangle().fill(Look.controlBorder).frame(height: 1)
        }
        .accessibilityHidden(true)
        codeField
        Spacer(minLength: 24)
        HStack(spacing: 24) {
          Link(t("customer.app.privacy"), destination: URL(string: "https://ordorago.com/privacy")!)
          Link(t("customer.app.help"), destination: URL(string: "https://ordorago.com/support")!)
        }
        .font(.ui(14)).foregroundStyle(Look.textSecondary).underline()
        .frame(maxWidth: .infinity, minHeight: 44)
      }
      .padding(.horizontal, 24).padding(.bottom, 20)
      .frame(maxWidth: 432)
      .frame(maxWidth: .infinity)
    }
    .scrollDismissesKeyboard(.interactively)
    .background(Look.ink.ignoresSafeArea())
    .foregroundStyle(Look.pearl)
    .environment(\.locale, t.locale)
    .task { await orders.refresh() }
    .onChange(of: phase) { _, now in
      if now == .active { Task { await orders.refresh() } }
    }
    .sheet(isPresented: $scanning) {
      ScannerSheet(t: t) { code in
        scanning = false
        open(code)
      }
    }
  }

  private var codeField: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(t("customer.app.codeLabel")).font(.ui(15, weight: .semibold))
      HStack(spacing: 8) {
        TextField("", text: $input)
          .font(.display(22, relativeTo: .title2))
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .keyboardType(.asciiCapable)
          .submitLabel(.go)
          .focused($typing)
          .onSubmit(submit)
          .onChange(of: input) { invalid = false }
          .padding(.horizontal, 16).frame(minHeight: 56)
          .cardSurface(RoundedRectangle(cornerRadius: 14))
          .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(
            invalid ? Look.coralText : Look.controlBorder, lineWidth: 1.5))
          .accessibilityLabel(t("customer.app.codeLabel"))
          .accessibilityHint(t("customer.app.codeHint"))
        Button(action: submit) {
          Image(systemName: "arrow.forward").font(.system(size: 20, weight: .semibold))
            .frame(width: 56, height: 56)
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Look.controlBorder, lineWidth: 1.5))
        }
        .accessibilityLabel(t("customer.app.open"))
      }
      if invalid {
        Label(t("customer.app.codeInvalid"), systemImage: "exclamationmark.circle")
          .font(.ui(15, weight: .medium)).foregroundStyle(Look.coralText)
      } else {
        Text(t("customer.app.codeHint")).font(.ui(13)).foregroundStyle(Look.textTertiary)
      }
    }
  }

  private func submit() {
    guard let code = counterCode(fromInput: input) else {
      invalid = true
      return
    }
    typing = false
    input = ""
    open(code)
  }

  /// The camera only after a tap, and iOS asks for it then. No camera: the code field.
  private func startScan() {
    guard DataScannerViewController.isSupported else {
      cameraOff = true
      return
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      scanning = true
    case .notDetermined:
      Task {
        let allowed = await AVCaptureDevice.requestAccess(for: .video)
        if allowed { scanning = true } else { cameraOff = true }
      }
    default:
      cameraOff = true
    }
  }
}

/// One order of the last 24 hours. Lime only on a READY one (rule 8).
private struct OrderRow: View {
  let row: RecentOrders.Row
  let t: Strings
  let action: () -> Void
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    Button(action: action) {
      HStack(spacing: 14) {
        Text(verbatim: row.number).font(.display(30, relativeTo: .title)).frame(minWidth: 68, alignment: .leading)
        Text(verbatim: row.branch).font(.ui(15, weight: .semibold)).lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
        if let status = row.status {
          HStack(spacing: 6) {
            Group {
              switch status {
              case .waiting: EdgedCircle(fill: Brand.amber)
              case .ready: EdgedCircle(fill: Brand.signalLime)
              default: Circle().fill(color(status))
              }
            }
            .frame(width: 10, height: 10).accessibilityHidden(true)
            Text(t("customer.app.status.\(status.key)")).font(.ui(14, weight: .semibold))
          }
          .foregroundStyle(color(status))
        }
      }
      .padding(.horizontal, 16).frame(minHeight: 72)
      .cardSurface(RoundedRectangle(cornerRadius: 18))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
  }

  private func color(_ status: RecentOrders.Status) -> Color {
    switch status {
    case .waiting: Look.amberText
    // Lime words are unreadable on Pearl (1.2:1): there the dot carries the Lime
    case .ready: scheme == .light ? Look.pearl : Brand.signalLime
    case .onTheWay: Look.pearl
    case .collected, .cancelled, .expired: Look.textTertiary
    }
  }
}

/// The QR scanner (VisionKit): only our counter links are taken, anything else is ignored.
private struct ScannerSheet: View {
  let t: Strings
  let found: (String) -> Void
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ZStack {
      QRScanner(found: found).ignoresSafeArea()
      VStack {
        Text(t("customer.app.scanHint")).font(.ui(16, weight: .semibold))
          .padding(.horizontal, 18).padding(.vertical, 12)
          .background(Capsule().fill(Brand.ink.opacity(0.85)))
          .padding(.top, 24)
        Spacer()
        PrimaryButton(title: t("customer.app.close")) { dismiss() }
          .padding(.horizontal, 24).padding(.bottom, 20)
      }
      .foregroundStyle(Brand.pearl)
    }
    .background(Brand.ink)
    .preferredColorScheme(.dark)
  }
}

private struct QRScanner: UIViewControllerRepresentable {
  let found: (String) -> Void

  func makeUIViewController(context: Context) -> DataScannerViewController {
    let scanner = DataScannerViewController(
      recognizedDataTypes: [.barcode(symbologies: [.qr])],
      qualityLevel: .balanced,
      recognizesMultipleItems: false,
      isHighFrameRateTrackingEnabled: false,
      isHighlightingEnabled: true)
    scanner.delegate = context.coordinator
    return scanner
  }

  func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {
    if !scanner.isScanning { try? scanner.startScanning() }
  }

  static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
    scanner.stopScanning()
  }

  func makeCoordinator() -> Coordinator { Coordinator(found: found) }

  final class Coordinator: NSObject {
    let found: (String) -> Void
    private var done = false
    init(found: @escaping (String) -> Void) { self.found = found }

    func take(_ items: [RecognizedItem]) {
      guard !done else { return }
      for item in items {
        if case .barcode(let barcode) = item, let text = barcode.payloadStringValue,
           let code = counterCode(fromInput: text) {
          done = true
          UINotificationFeedbackGenerator().notificationOccurred(.success)
          found(code)
          return
        }
      }
    }
  }
}

extension QRScanner.Coordinator: DataScannerViewControllerDelegate {
  func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                   allItems: [RecognizedItem]) {
    take(addedItems)
  }
}
