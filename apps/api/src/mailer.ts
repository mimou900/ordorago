// Sign-in emails. Production sends through Resend (EU); development prints the code to the
// API log instead, which parseEnv forbids in production, so codes are never logged there.
import type { FixField } from "@ordorago/shared/schemas";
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

/** Asks an owner to correct some of what they sent (decision 65). */
export interface FixEmail {
  to: string;
  locale: EmailLocale;
  orgName: string;
  fields: FixField[];
  url: string;
}

// Drafts: lt and fr need native review (decision 11).
const fixMessages: Record<
  EmailLocale,
  {
    subject: (org: string) => string;
    body: (org: string, list: string, url: string) => string;
    fields: Record<FixField, string>;
  }
> = {
  en: {
    subject: (org) => `One more thing for ${org}`,
    body: (org, list, url) =>
      `We're checking ${org}. Please look at this again:\n\n${list}\n\nCorrect it here:\n${url}\n\n` +
      `Questions? Just reply to this email.`,
    fields: {
      companyNumber: "Company number",
      address: "Address",
      websiteUrl: "Website or Google Maps link",
      phone: "Phone number",
    },
  },
  fr: {
    subject: (org) => `Encore une chose pour ${org}`,
    body: (org, list, url) =>
      `Nous vérifions ${org}. Merci de revoir ceci :\n\n${list}\n\nCorrigez ici :\n${url}\n\n` +
      `Une question ? Répondez simplement à cet e‑mail.`,
    fields: {
      companyNumber: "Numéro d'entreprise",
      address: "Adresse",
      websiteUrl: "Site web ou lien Google Maps",
      phone: "Numéro de téléphone",
    },
  },
  lt: {
    subject: (org) => `Dar vienas dalykas: ${org}`,
    body: (org, list, url) =>
      `Tikriname „${org}“. Prašome dar kartą peržiūrėti:\n\n${list}\n\nPataisyti galite čia:\n${url}\n\n` +
      `Turite klausimų? Tiesiog atsakykite į šį laišką.`,
    fields: {
      companyNumber: "Įmonės kodas",
      address: "Adresas",
      websiteUrl: "Svetainė arba „Google Maps“ nuoroda",
      phone: "Telefono numeris",
    },
  },
};

export function renderFixEmail(input: FixEmail) {
  const m = fixMessages[input.locale];
  const org = oneLine(input.orgName);
  const list = input.fields.map((f) => `- ${m.fields[f]}`).join("\n");
  return { subject: m.subject(org), text: m.body(org, list, input.url) };
}

export interface ReviewDecisionEmail {
  to: string;
  locale: EmailLocale;
  orgName: string;
  approved: boolean;
  /** The owner pages, where the setup guide continues. */
  url: string;
}

// Drafts: lt and fr need native review (decision 11).
const reviewMessages: Record<
  EmailLocale,
  {
    approvedSubject: (org: string) => string;
    approvedBody: (org: string, url: string) => string;
    rejectedSubject: (org: string) => string;
    rejectedBody: (org: string) => string;
  }
> = {
  en: {
    approvedSubject: (org) => `${org} is approved on ORDORAGO`,
    approvedBody: (org, url) =>
      `Good news: we checked ${org} and it's ready to take orders.\n\n` +
      `Next, set up your staff tablet and do a test order with your own phone:\n${url}\n\n` +
      `Questions? Just reply to this email.`,
    rejectedSubject: (org) => `We couldn't check ${org} yet`,
    rejectedBody: (org) =>
      `We couldn't confirm the details you sent for ${org}, so it can't take orders yet.\n\n` +
      `Reply to this email and we'll sort it out together.`,
  },
  fr: {
    approvedSubject: (org) => `${org} est validé sur ORDORAGO`,
    approvedBody: (org, url) =>
      `Bonne nouvelle : nous avons vérifié ${org}, qui peut maintenant prendre des commandes.\n\n` +
      `Prochaine étape : installer la tablette de l'équipe et faire une commande test avec votre téléphone :\n${url}\n\n` +
      `Une question ? Répondez simplement à cet e‑mail.`,
    rejectedSubject: (org) => `Nous n'avons pas encore pu vérifier ${org}`,
    rejectedBody: (org) =>
      `Nous n'avons pas pu confirmer les informations envoyées pour ${org} : le restaurant ne peut pas encore prendre de commandes.\n\n` +
      `Répondez à cet e‑mail et nous trouverons une solution ensemble.`,
  },
  lt: {
    approvedSubject: (org) => `${org} patvirtintas ORDORAGO`,
    approvedBody: (org, url) =>
      `Gera žinia: patikrinome ${org} – jau galite priimti užsakymus.\n\n` +
      `Toliau nustatykite darbuotojų planšetę ir atlikite bandomąjį užsakymą savo telefonu:\n${url}\n\n` +
      `Klausimų? Tiesiog atsakykite į šį laišką.`,
    rejectedSubject: (org) => `Dar nepavyko patikrinti ${org}`,
    rejectedBody: (org) =>
      `Nepavyko patvirtinti duomenų, kuriuos atsiuntėte apie ${org}, todėl kol kas negalite priimti užsakymų.\n\n` +
      `Atsakykite į šį laišką ir kartu viską išspręsime.`,
  },
};

/** Text typed by an owner, made safe for one line of an email (no line breaks or controls). */
export const oneLine = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();

export function renderReviewDecisionEmail(input: ReviewDecisionEmail) {
  const m = reviewMessages[input.locale];
  const org = oneLine(input.orgName);
  return input.approved
    ? { subject: m.approvedSubject(org), text: m.approvedBody(org, input.url) }
    : { subject: m.rejectedSubject(org), text: m.rejectedBody(org) };
}

/** To ORDORAGO (REVIEW_NOTIFY_EMAIL): a new restaurant to check. English only. */
export interface ReviewRequestEmail {
  orgId: string;
  name: string;
  country: string;
  address: string;
  websiteUrl: string;
  phone: string;
  companyNumber: string | null;
  /** The same restaurant had its free days before (decision 64). */
  returning: boolean;
  ownerEmail: string;
}

export function renderReviewRequestEmail(request: ReviewRequestEmail) {
  const r = {
    ...request,
    name: oneLine(request.name),
    address: oneLine(request.address),
    websiteUrl: oneLine(request.websiteUrl),
    phone: oneLine(request.phone),
    companyNumber: request.companyNumber === null ? null : oneLine(request.companyNumber),
  };
  return {
    subject: `New restaurant to check: ${r.name} (${r.country})`,
    text:
      `${r.name} (${r.country}) asks to be checked.\n\n` +
      `Address: ${r.address}\nLink: ${r.websiteUrl}\nPhone: ${r.phone}\n` +
      `Company number: ${r.companyNumber ?? "none given"}\nOwner: ${r.ownerEmail}\n\n` +
      (r.returning ? "This restaurant already had its 30 free days.\n\n" : "") +
      `Approve: pnpm --filter @ordorago/api review approve ${r.orgId}\n` +
      `Reject: pnpm --filter @ordorago/api review reject ${r.orgId}`,
  };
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
  /** Tells an owner their restaurant was approved or rejected (decision 49). */
  sendReviewDecision(input: ReviewDecisionEmail): Promise<void>;
  /** Asks an owner to correct some details before we decide (decision 65). */
  sendFixRequest(input: FixEmail): Promise<void>;
  /** Tells ORDORAGO a new restaurant is waiting; a no-op without REVIEW_NOTIFY_EMAIL. */
  sendReviewRequest(input: ReviewRequestEmail): Promise<void>;
}

/** createMailer only warns: any logger with warn() will do (the API's, or the review CLI's). */
export function createMailer(env: Env, log: Pick<FastifyBaseLogger, "warn">): Mailer {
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
      async sendReviewDecision(input) {
        const { subject, text } = renderReviewDecisionEmail(input);
        const { error } = await resend.emails.send({ from, to: input.to, subject, text });
        if (error) throw new Error(`email not sent: ${error.name}`);
      },
      async sendFixRequest(input) {
        const { subject, text } = renderFixEmail(input);
        const { error } = await resend.emails.send({ from, to: input.to, subject, text });
        if (error) throw new Error(`email not sent: ${error.name}`);
      },
      async sendReviewRequest(input) {
        if (!env.REVIEW_NOTIFY_EMAIL) return;
        const { subject, text } = renderReviewRequestEmail(input);
        const { error } = await resend.emails.send({
          from,
          to: env.REVIEW_NOTIFY_EMAIL,
          subject,
          text,
        });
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
    async sendReviewDecision({ approved }) {
      log.warn({ approved }, "review decision (development: not emailed)");
    },
    async sendFixRequest({ fields }) {
      log.warn({ fields }, "correction asked (development: not emailed)");
    },
    async sendReviewRequest({ orgId }) {
      log.warn({ orgId }, "restaurant to check (development: not emailed)");
    },
  };
}
