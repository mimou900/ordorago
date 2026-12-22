// Writes the App Clip's texts and brand colours from the web's sources:
//   apps/web/messages/<pilot language>.json ("customer" texts) -> Localizable.xcstrings
//   packages/shared/src/tokens.ts (colours)                     -> Brand.swift, Look.swift
//   "customer.app.cameraReason"                                  -> Customer/InfoPlist.xcstrings
// CI runs it and fails if the committed files differ. Run: pnpm --filter @ordorago/ios generate
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PILOT_LIVE_LOCALES } from "@ordorago/shared/locales";
import { colors, darkTheme, lightTheme } from "@ordorago/shared/tokens";
import { brandSwift, buildCatalog, infoPlistCatalog, lookSwift } from "./catalog.ts";

const kit = new URL("../OrdoragoKit/Sources/OrdoragoKit/", import.meta.url);
const messages = (locale: string) =>
  JSON.parse(readFileSync(new URL(`../../web/messages/${locale}.json`, import.meta.url), "utf8"));

// Only the languages that are live for customers; the other ten follow their flags later
const byLocale = Object.fromEntries(
  PILOT_LIVE_LOCALES.map((locale) => [locale, { customer: messages(locale).customer }]),
);
const en = byLocale["en"];
if (!en) throw new Error("English is the source language and must be live");
const catalog = buildCatalog({ ...byLocale, en });

mkdirSync(new URL("Resources/", kit), { recursive: true });
mkdirSync(new URL("Generated/", kit), { recursive: true });
writeFileSync(
  new URL("Resources/Localizable.xcstrings", kit),
  `${JSON.stringify(catalog, null, 2)}\n`,
);
writeFileSync(new URL("Generated/Brand.swift", kit), brandSwift(colors));
writeFileSync(new URL("Generated/Look.swift", kit), lookSwift(darkTheme, lightTheme));
// The camera prompt of the home screen's QR scanner: iOS reads it from each app's Info.plist
// strings, in the phone's language
writeFileSync(
  new URL("../Customer/InfoPlist.xcstrings", import.meta.url),
  `${JSON.stringify(infoPlistCatalog(byLocale), null, 2)}\n`,
);
console.log(`${Object.keys(catalog.strings).length} texts, ${Object.keys(colors).length} colours`);
