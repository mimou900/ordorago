# Fonts for the customer page

The customer page (`/r/[code]`) is plain server-rendered HTML without the Next.js runtime,
so it cannot use `next/font`. These are the same files `next/font/google` self-hosts for
the other screens, copied under stable names. Served from our own origin: no request to
Google from the visitor's browser.

- Inter (variable, 100–900): latin, latin-ext, cyrillic, cyrillic-ext, greek
- Outfit (variable, 500–700 used): latin, latin-ext

Both are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org).
Inter: https://github.com/rsms/inter. Outfit: https://github.com/Outfitio/Outfit-Fonts.
