// A language's texts. What a draft has not translated yet comes from English, so a language can be
// read in place from its first word on; a live one is complete (test/guards.test.ts).
import { LIVE_LOCALES, type Locale } from "@ordorago/shared/locales";
import type en from "../../messages/en.json";

export type AllMessages = typeof en;
type Texts = { [key: string]: string | Texts };

export function overEnglish(english: Texts, own: Texts): Texts {
  return Object.fromEntries(
    Object.entries(english).map(([key, text]) => {
      const mine = own[key];
      if (typeof text === "string") return [key, typeof mine === "string" && mine ? mine : text];
      return [key, overEnglish(text, typeof mine === "object" ? mine : {})];
    }),
  );
}

const read = async (locale: Locale) =>
  (await import(`../../messages/${locale}.json`)).default as AllMessages;

export async function loadMessages(locale: Locale): Promise<AllMessages> {
  if (LIVE_LOCALES.includes(locale)) return read(locale);
  const [english, own] = await Promise.all([read("en"), read(locale)]);
  return overEnglish(english, own) as AllMessages;
}
