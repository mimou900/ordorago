import type { Locale } from "@ordorago/shared/locales";
import { darkTheme, lightTheme } from "@ordorago/shared/tokens";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Inter, Outfit } from "next/font/google";
import type { ReactNode } from "react";
import { directionOf } from "@/i18n/locales";
import "./globals.css";

// Self-hosted at build time by next/font: no request to Google from the visitor's browser
// `subsets` are the letters fetched ahead; the others (Lithuanian and Polish accents, Cyrillic,
// Greek) load when a page has them. Fetching them all ahead held back the first picture on a
// slow phone by about 2 seconds.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});
const outfit = Outfit({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-outfit",
});

export const metadata: Metadata = {
  title: { default: "ORDORAGO", template: "%s · ORDORAGO" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: lightTheme.ink },
    { media: "(prefers-color-scheme: dark)", color: darkTheme.ink },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("common");
  return (
    <html
      lang={locale}
      dir={directionOf(locale)}
      className={`${inter.variable} ${outfit.variable}`}
    >
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:rounded-pill focus:bg-pearl focus:px-4 focus:py-2 focus:text-ink"
        >
          {t("skipToContent")}
        </a>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
