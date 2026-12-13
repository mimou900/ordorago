import Foundation

/// The languages customers can choose today (CLAUDE.md rule 5): the other ten follow their
/// flags after native review, as on the web.
public let liveLanguages = ["lt", "fr", "en"]

/// The phone's language if the branch offers it, else the branch's main language, as on the
/// customer page. Only live languages; English when none is.
public func chooseLanguage(preferred: [String], offered: [String], main: String) -> String {
  let available = offered.filter(liveLanguages.contains)
  for tag in preferred {
    let language = String(tag.prefix { $0 != "-" && $0 != "_" }).lowercased()
    if available.contains(language) { return language }
  }
  if available.contains(main) { return main }
  return available.first ?? "en"
}

/// The App Clip's texts in one language, from the String Catalog generated from the web's
/// messages (scripts/generate.ts). Fields are numbered arguments (`%1$@`).
public struct Strings: Sendable {
  public let language: String
  public var locale: Locale { Locale(identifier: language) }

  public init(language: String) { self.language = language }

  private var bundle: Bundle {
    Bundle.module.path(forResource: language, ofType: "lproj").flatMap(Bundle.init(path:))
      ?? .module
  }

  /// A text, with its fields filled in.
  public func callAsFunction(_ key: String, _ fields: any CVarArg...) -> String {
    let format = bundle.localizedString(forKey: key, value: nil, table: nil)
    return fields.isEmpty ? format : String(format: format, locale: locale, arguments: fields)
  }

  /// A plural text, with the language's own plural rules.
  public func plural(_ key: String, _ count: Int) -> String {
    let format = bundle.localizedString(forKey: key, value: nil, table: nil)
    return String(format: format, locale: locale, arguments: [count])
  }
}
