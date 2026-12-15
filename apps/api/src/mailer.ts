// Sign-in emails. Production sends through Resend (EU); development prints the code to the
// API log instead, which parseEnv forbids in production, so codes are never logged there.
import type { FastifyBaseLogger } from "fastify";
import { Resend } from "resend";
import type { Env } from "./env.ts";

export const EMAIL_LOCALES = ["lt", "fr", "en"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

// Drafts: the lt and fr texts need native review before the pilot (decision 11).
// The code leads the subject, so it can be read from the phone's notification.
const messages: Record<
  EmailLocale,
  {
    subject: (code: string) => string;
    intro: string;
    validity: (minutes: number) => string;
    ignore: string;
  }
> = {
  en: {
    subject: (code) => `${code} is your ORDORAGO code`,
    intro: "Enter this code to sign in to ORDORAGO:",
    validity: (minutes) => `It works once and expires in ${minutes} minutes.`,
    ignore: "If you didn't ask for it, you can ignore this email. Never share this code.",
  },
  fr: {
    subject: (code) => `${code} est votre code ORDORAGO`,
    intro: "Saisissez ce code pour vous connecter à ORDORAGO :",
    validity: (minutes) => `Il ne fonctionne qu'une fois et expire dans ${minutes} minutes.`,
    ignore:
      "Si vous ne l'avez pas demandé, vous pouvez ignorer cet e‑mail. Ne communiquez jamais ce code.",
  },
  lt: {
    subject: (code) => `${code} – jūsų ORDORAGO kodas`,
    intro: "Įveskite šį kodą, kad prisijungtumėte prie ORDORAGO:",
    validity: (minutes) => `Jis veikia vieną kartą ir galioja ${minutes} min.`,
    ignore: "Jei jo neprašėte, šį laišką galite ignoruoti. Niekam nesakykite šio kodo.",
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

const CODE_PATTERN = /^\d{4,10}$/;

/** The sign-in email: plain text, plus a simple HTML version with the code set large. */
export function renderSignInCodeEmail(code: string, locale: EmailLocale, minutes: number) {
  // Only digits ever reach the HTML; anything else is a bug, not something to escape
  if (!CODE_PATTERN.test(code)) throw new Error("a sign-in code is digits only");
  const m = messages[locale];
  const text = `${m.intro}\n\n${code}\n\n${m.validity(minutes)} ${m.ignore}`;
  // Brand tokens (docs/design.md): Ink on Pearl. Inline styles: email clients drop <style>.
  const html =
    `<!doctype html><html lang="${locale}"><body style="margin:0;padding:24px;background:#F6F4EE;color:#14161F;font:16px/1.5 Inter,Arial,sans-serif">` +
    `<p style="margin:0 0 16px">${m.intro}</p>` +
    `<p style="margin:0 0 16px;font:700 36px/1.2 Outfit,Arial,sans-serif;letter-spacing:6px">${code}</p>` +
    `<p style="margin:0 0 8px">${m.validity(minutes)}</p>` +
    `<p style="margin:0;color:#5B5F6E;font-size:14px">${m.ignore}</p>` +
    `</body></html>`;
  return { subject: m.subject(code), text, html };
}

export interface Mailer {
  sendSignInCode(input: {
    to: string;
    code: string;
    locale: EmailLocale;
    /** How long the code stays valid, as written in the email. */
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
      async sendSignInCode({ to, code, locale, validMinutes }) {
        const { subject, text, html } = renderSignInCodeEmail(code, locale, validMinutes);
        const { error } = await resend.emails.send({ from, to, subject, text, html });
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
    async sendSignInCode({ code }) {
      // Development only: parseEnv requires Resend in production. The address is not logged.
      log.warn({ signInCode: code }, "sign-in code (development: printed, not emailed)");
    },
    async sendInvitation({ url }) {
      // Development only, like the sign-in code
      log.warn({ invitationLink: url }, "invitation (development: printed, not emailed)");
    },
  };
}
