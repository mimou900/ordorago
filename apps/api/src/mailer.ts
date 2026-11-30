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
      `Il ne fonctionne qu'une fois et expire dans ${minutes} minutes. Si vous ne l'avez pas demandé, vous pouvez ignorer cet e‑mail.`,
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

export interface InvitationEmail {
  to: string;
  url: string;
  locale: EmailLocale;
  inviterName: string;
  inviterEmail: string;
  branchName: string;
  orgName: string;
  validDays: number;
}

// Frame O5 (docs/design/owner-settings.html). Drafts: lt and fr need native review (decision 11).
const invitationMessages: Record<
  EmailLocale,
  { subject: (i: InvitationEmail) => string; body: (i: InvitationEmail) => string }
> = {
  en: {
    subject: (i) => `You're invited to manage ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) invited you to manage ${i.branchName} at ${i.orgName} on ORDORAGO: its settings, its tablets and its staff PINs.\n\n` +
      `Accept the invitation:\n${i.url}\n\n` +
      `The link works for ${i.validDays} days, once, for ${i.to} only. If you weren't expecting this, ignore it: nothing happens.`,
  },
  fr: {
    subject: (i) => `Invitation à gérer ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) vous invite à gérer ${i.branchName} (${i.orgName}) sur ORDORAGO : ses réglages, ses tablettes et les codes du personnel.\n\n` +
      `Accepter l'invitation :\n${i.url}\n\n` +
      `Le lien fonctionne ${i.validDays} jours, une seule fois, uniquement pour ${i.to}. Si vous ne l'attendiez pas, ignorez cet e‑mail : rien ne se passera.`,
  },
  lt: {
    subject: (i) => `Kvietimas valdyti ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) kviečia jus valdyti ${i.branchName} (${i.orgName}) ORDORAGO sistemoje: jos nustatymus, planšetes ir darbuotojų PIN kodus.\n\n` +
      `Priimti kvietimą:\n${i.url}\n\n` +
      `Nuoroda galioja ${i.validDays} d., vieną kartą ir tik adresui ${i.to}. Jei jo nelaukėte, ignoruokite šį laišką: nieko neįvyks.`,
  },
};

export function renderInvitationEmail(input: InvitationEmail) {
  const m = invitationMessages[input.locale];
  return { subject: m.subject(input), text: m.body(input) };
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
  /** A manager invitation (Task 18c). */
  sendInvitation(input: InvitationEmail): Promise<void>;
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
      async sendInvitation(input) {
        const { subject, text } = renderInvitationEmail(input);
        const { error } = await resend.emails.send({ from, to: input.to, subject, text });
        if (error) throw new Error(`email not sent: ${error.name}`);
      },
    };
  }
  return {
    async sendMagicLink({ url }) {
      // Development only: parseEnv requires Resend in production
      log.warn({ magicLink: url }, "magic link (development: printed, not emailed)");
    },
    async sendInvitation({ url }) {
      // Development only, like the sign-in link
      log.warn({ invitationLink: url }, "invitation (development: printed, not emailed)");
    },
  };
}
