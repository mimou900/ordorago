import CoreText
import Foundation
import SwiftUI

/// Outfit (headings, numbers) and Inter (UI), from Google Fonts under the SIL Open Font
/// License (Resources/Fonts). A package can't list fonts in Info.plist, so they are
/// registered when the app starts.
public enum Fonts {
  static var urls: [URL] {
    (Bundle.module.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? [])
      + (Bundle.module.urls(forResourcesWithExtension: "ttf", subdirectory: "Fonts") ?? [])
  }

  public static func register() {
    for url in urls { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
  }
}

extension Font {
  /// Outfit: headings and order numbers. Scales with Dynamic Type.
  public static func display(_ size: CGFloat, relativeTo style: Font.TextStyle = .title) -> Font {
    .custom("Outfit", size: size, relativeTo: style).weight(.bold)
  }
  /// Inter: everything else.
  public static func ui(_ size: CGFloat = 16, relativeTo style: Font.TextStyle = .body,
                        weight: Font.Weight = .regular) -> Font {
    .custom("Inter", size: size, relativeTo: style).weight(weight)
  }
}
