// Sign-in emails. Production sends through Resend (EU); development prints the link to the
// API log instead, which parseEnv forbids in production, so links are never logged there.
import type { FastifyBaseLogger } from "fastify";
import { Resend } from "resend";
import type { Env } from "./env.ts";

export const EMAIL_LOCALES = ["lt", "fr", "en"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

// Drafts: the lt and fr texts need native review before the pilot (decision 11).
const messages: Record<
  EmailLocale,
  { subject: string; body: (url: string, minutes: number) => string }
> = {
  en: {
    subject: "Your ORDORAGO sign-in link",
    body: (url, minutes) =>
      `Tap this link to sign in to ORDORAGO:\n${url}\n\n` +
      `It works once and expires in ${minutes} minutes. If you didn't ask for it, you can ignore this email.`,
  },
  fr: {
    subject: "Votre lien de connexion ORDORAGO",
    body: (url, minutes) =>
      `Touchez ce lien pour vous connecter à ORDORAGO :\n${url}\n\n` +
      `Il ne fonctionne qu'une fois et expire dans ${minutes} minutes. Si vous ne l'avez pas demandé, vous pouvez ignorer cet e-mail.`,
  },
  lt: {
    subject: "Jūsų ORDORAGO prisijungimo nuoroda",
    body: (url, minutes) =>
      `Paspauskite šią nuorodą, kad prisijungtumėte prie ORDORAGO:\n${url}\n\n` +
      `Ji veikia vieną kartą ir galioja ${minutes} min. Jei jos neprašėte, šį laišką galite ignoruoti.`,
  },
};

/** First supported language in an Accept-Language header, else English. */
export function pickEmailLocale(acceptLanguage: string | undefined): EmailLocale {
  for (const part of (acceptLanguage ?? "").split(",")) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if ((EMAIL_LOCALES as readonly string[]).includes(code)) return code as EmailLocale;
  }
  return "en";
}

export function renderMagicLinkEmail(url: string, locale: EmailLocale, minutes: number) {
  const m = messages[locale];
  return { subject: m.subject, text: m.body(url, minutes) };
}

export interface Mailer {
  sendMagicLink(input: {
    to: string;
    url: string;
    locale: EmailLocale;
    /** How long the link stays valid, as written in the email. */
    validMinutes: number;
  }): Promise<void>;
}

export function createMailer(env: Env, log: FastifyBaseLogger): Mailer {
  if (env.RESEND_API_KEY && env.EMAIL_FROM) {
    const resend = new Resend(env.RESEND_API_KEY);
    const from = env.EMAIL_FROM;
    return {
      async sendMagicLink({ to, url, locale, validMinutes }) {
        const { subject, text } = renderMagicLinkEmail(url, locale, validMinutes);
        const { error } = await resend.emails.send({ from, to, subject, text });
        if (error) throw new Error(`email not sent: ${error.name}`);
      },
    };
  }
  return {
    async sendMagicLink({ url }) {
      // Development only: parseEnv requires Resend in production
      log.warn({ magicLink: url }, "magic link (development: printed, not emailed)");
    },
  };
}
