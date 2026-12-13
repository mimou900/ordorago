import CoreText
import Foundation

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
