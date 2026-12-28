# Adding a language

Every language is one line in `packages/shared/src/locales.ts`: its name, its countries, whether
it reads right to left, and how far it is. The website, the app, the server, the language picker,
Google's language links and the tests all read that list. Thirty languages are in it; three are
live.

`pnpm lang` shows how far each one is.

## The steps, with German as the example

1. `pnpm lang start de` makes `apps/web/messages/de.json` and marks German as a draft. Nobody sees it.
2. To read it in place, set `LANGUAGE_FLAGS=de` in `.env` (or on staging) and run `pnpm dev`. What is
   not translated yet shows in English.
3. `pnpm lang sheet de` writes `apps/web/translations/de.csv` with the key, the English and the
   German. It opens in Excel or Google Sheets, so a translator needs nothing else. Add `--missing`
   for only what is left.
4. `pnpm lang read de <file.csv>` takes the sheet back. In Excel, save it as
   **CSV UTF-8**: the plain "CSV" loses letters such as ü and ė. A text is refused when a placeholder such as
   `{price}` or a tag such as `<b>` is lost, when a plural form the language needs is missing, or when the English has
   changed since. The rest is saved.
5. A native speaker reads it on real screens (CLAUDE.md rule 5).
6. `pnpm lang live de` offers it to everyone with the next release. It refuses while texts are
   missing, and CI checks the same.

Visitors from its countries then get it when we don't speak their phone's language, new restaurants
there start with it, and every page of the website exists in it, with its own address and its
own entry in the sitemap.

## What is not in the messages file

English is shown until these are written. `pnpm lang` lists what each language still lacks.

- **Emails:** `apps/api/src/mailer.ts`. Add the code to `EMAIL_LOCALES`; TypeScript then points at
  every text to write. Needs a server release.
- **Phone alerts:** `TEXTS` in `packages/shared/src/push.ts`. Needs a server release.
- **Kinds of food:** `packages/shared/src/foods.ts`, one name each.
- **Website pictures and films:** `site:screens`, `site:share` and the films, then `pictures: true` in
  the list. A test checks that the files are there.
- **The iPhone app:** its texts are built in. Add the code to `PILOT_LIVE_LOCALES`, run
  `pnpm --filter @ordorago/ios generate`, and send an app update to Apple.

A language outside the thirty: add its line to the list first. The rest is the same.
