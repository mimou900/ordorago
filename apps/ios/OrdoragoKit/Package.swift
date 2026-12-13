// swift-tools-version: 6.0
// Code shared by the parent app, the App Clip and (later) the order card. Foundation only,
// so `swift test` runs it on the Mac runner without a simulator.
import PackageDescription

let package = Package(
  name: "OrdoragoKit",
  defaultLocalization: "en",
  platforms: [.iOS(.v17), .macOS(.v14)],
  products: [.library(name: "OrdoragoKit", targets: ["OrdoragoKit"])],
  targets: [
    // Resources/Localizable.xcstrings and Generated/Brand.swift come from scripts/generate.ts
    .target(name: "OrdoragoKit", resources: [.process("Resources")]),
    .testTarget(name: "OrdoragoKitTests", dependencies: ["OrdoragoKit"]),
  ]
)
