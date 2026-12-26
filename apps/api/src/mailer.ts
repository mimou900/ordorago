// Our emails: their words here, their look in letter.ts. Production sends through Resend (EU);
// development prints the code to the API log instead, which parseEnv forbids in production, so
// codes are never logged there.
import { TRIAL_DAYS } from "@ordorago/shared/plan";
import type { FixField } from "@ordorago/shared/schemas";
import type { FastifyBaseLogger } from "fastify";
import { Resend } from "resend";
import type { Env } from "./env.ts";
import { renderLetter, type Part } from "./letter.ts";

export const EMAIL_LOCALES = ["lt", "fr", "en"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

const FOOTER: Record<EmailLocale, string> = {
  en: "ORDORAGO. Your customers' phones ring when their order is ready.",
  fr: "ORDORAGO. Le téléphone de vos clients sonne quand leur commande est prête.",
  lt: "ORDORAGO. Kliento telefonas suskamba, kai užsakymas paruoštas.",
};

/** Text typed by an owner, made safe for one line of an email (no line breaks or controls). */
export const oneLine = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();

// Drafts: the lt and fr texts need native review before the pilot (decision 11).
// The code leads the subject, so it can be read from the phone's notification.
const messages: Record<
  EmailLocale,
  {
    subject: (code: string) => string;
    title: string;
    intro: string;
    validity: (minutes: number) => string;
    ignore: string;
  }
> = {
  en: {
    subject: (code) => `${code} is your ORDORAGO code`,
    title: "Your sign-in code",
    intro: "Enter this code to sign in to ORDORAGO:",
    validity: (minutes) => `It works once and expires in ${minutes} minutes.`,
    ignore: "If you didn't ask for it, you can ignore this email. Never share this code.",
  },
  fr: {
    subject: (code) => `${code} est votre code ORDORAGO`,
    title: "Votre code de connexion",
    intro: "Saisissez ce code pour vous connecter à ORDORAGO :",
    validity: (minutes) => `Il ne fonctionne qu'une fois et expire dans ${minutes} minutes.`,
    ignore:
      "Si vous ne l'avez pas demandé, vous pouvez ignorer cet e‑mail. Ne communiquez jamais ce code.",
  },
  lt: {
    subject: (code) => `${code} – jūsų ORDORAGO kodas`,
    title: "Jūsų prisijungimo kodas",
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
  {
    subject: (i: InvitationEmail) => string;
    body: (i: InvitationEmail) => string;
    button: string;
    note: (i: InvitationEmail) => string;
  }
> = {
  en: {
    subject: (i) => `You're invited to manage ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) invited you to manage ${i.branchName} at ${i.orgName} on ORDORAGO: its settings, its tablets and its staff PINs.`,
    button: "Accept the invitation",
    note: (i) =>
      `The link works for ${i.validDays} days, once, for ${i.to} only. If you weren't expecting this, ignore it: nothing happens.`,
  },
  fr: {
    subject: (i) => `Invitation à gérer ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) vous invite à gérer ${i.branchName} (${i.orgName}) sur ORDORAGO : ses réglages, ses tablettes et les codes du personnel.`,
    button: "Accepter l'invitation",
    note: (i) =>
      `Le lien fonctionne ${i.validDays} jours, une seule fois, uniquement pour ${i.to}. Si vous ne l'attendiez pas, ignorez cet e‑mail : rien ne se passera.`,
  },
  lt: {
    subject: (i) => `Kvietimas valdyti ${i.branchName}`,
    body: (i) =>
      `${i.inviterName} (${i.inviterEmail}) kviečia jus valdyti ${i.branchName} (${i.orgName}) ORDORAGO sistemoje: jos nustatymus, planšetes ir darbuotojų PIN kodus.`,
    button: "Priimti kvietimą",
    note: (i) =>
      `Nuoroda galioja ${i.validDays} d., vieną kartą ir tik adresui ${i.to}. Jei jo nelaukėte, ignoruokite šį laišką: nieko neįvyks.`,
  },
};

export function renderInvitationEmail(input: InvitationEmail) {
  const m = invitationMessages[input.locale];
  const i = {
    ...input,
    inviterName: oneLine(input.inviterName),
    branchName: oneLine(input.branchName),
    orgName: oneLine(input.orgName),
  };
  const subject = m.subject(i);
  return renderLetter({
    lang: i.locale,
    subject,
    preview: m.body(i),
    title: subject,
    parts: [{ p: m.body(i) }, { button: { label: m.button, url: i.url } }, { note: m.note(i) }],
    footer: FOOTER[i.locale],
  });
}

const CODE_PATTERN = /^\d{4,10}$/;

/** The sign-in email, with the code set large. */
export function renderSignInCodeEmail(code: string, locale: EmailLocale, minutes: number) {
  // A code is only ever digits; anything else is a bug, not something to escape
  if (!CODE_PATTERN.test(code)) throw new Error("a sign-in code is digits only");
  const m = messages[locale];
  return renderLetter({
    lang: locale,
    subject: m.subject(code),
    preview: m.validity(minutes),
    title: m.title,
    parts: [{ p: m.intro }, { code }, { p: m.validity(minutes) }, { note: m.ignore }],
    footer: FOOTER[locale],
  });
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
    intro: (org: string) => string;
    button: string;
    ask: string;
    fields: Record<FixField, string>;
  }
> = {
  en: {
    subject: (org) => `One more thing for ${org}`,
    intro: (org) => `We're checking ${org}. Please look at this again:`,
    button: "Correct it",
    ask: "Questions? Just reply to this email.",
    fields: {
      companyNumber: "Company number",
      address: "Address",
      websiteUrl: "Website or Google Maps link",
      phone: "Phone number",
    },
  },
  fr: {
    subject: (org) => `Encore une chose pour ${org}`,
    intro: (org) => `Nous vérifions ${org}. Merci de revoir ceci :`,
    button: "Corriger",
    ask: "Une question ? Répondez simplement à cet e‑mail.",
    fields: {
      companyNumber: "Numéro d'entreprise",
      address: "Adresse",
      websiteUrl: "Site web ou lien Google Maps",
      phone: "Numéro de téléphone",
    },
  },
  lt: {
    subject: (org) => `Dar vienas dalykas: ${org}`,
    intro: (org) => `Tikriname „${org}“. Prašome dar kartą peržiūrėti:`,
    button: "Pataisyti",
    ask: "Turite klausimų? Tiesiog atsakykite į šį laišką.",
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
  return renderLetter({
    lang: input.locale,
    subject: m.subject(org),
    preview: m.intro(org),
    title: m.subject(org),
    parts: [
      { p: m.intro(org) },
      { list: input.fields.map((f) => m.fields[f]) },
      { button: { label: m.button, url: input.url } },
      { note: m.ask },
    ],
    footer: FOOTER[input.locale],
  });
}

export interface ReviewDecisionEmail {
  to: string;
  locale: EmailLocale;
  orgName: string;
  approved: boolean;
  /** Its free days start with this approval. */
  freeDays: boolean;
  /** The owner pages, where the setup guide continues. */
  url: string;
}

// Drafts: lt and fr need native review (decision 11).
const reviewMessages: Record<
  EmailLocale,
  {
    approved: {
      subject: (org: string) => string;
      body: string[];
      freeDays: (days: number) => string;
      button: string;
      ask: string;
    };
    rejected: { subject: (org: string) => string; body: (org: string) => string[] };
  }
> = {
  en: {
    approved: {
      subject: (org) => `${org} is approved on ORDORAGO`,
      body: [
        "Good news: we checked your restaurant and it's ready to take orders.",
        "Next, download your QR code, connect your staff tablet and do a test order with your own phone.",
      ],
      freeDays: (days) => `Your ${days} free days start today.`,
      button: "Go on setting up",
      ask: "Questions? Just reply to this email.",
    },
    rejected: {
      subject: (org) => `We couldn't check ${org} yet`,
      body: (org) => [
        `We couldn't confirm the details you sent for ${org}, so it can't take orders yet.`,
        "Reply to this email and we'll sort it out together.",
      ],
    },
  },
  fr: {
    approved: {
      subject: (org) => `${org} est validé sur ORDORAGO`,
      body: [
        "Bonne nouvelle : nous avons vérifié votre restaurant, qui peut maintenant prendre des commandes.",
        "Prochaine étape : télécharger votre code QR, connecter la tablette de l'équipe et faire une commande test avec votre téléphone.",
      ],
      freeDays: (days) => `Vos ${days} jours gratuits commencent aujourd'hui.`,
      button: "Continuer l'installation",
      ask: "Une question ? Répondez simplement à cet e‑mail.",
    },
    rejected: {
      subject: (org) => `Nous n'avons pas encore pu vérifier ${org}`,
      body: (org) => [
        `Nous n'avons pas pu confirmer les informations envoyées pour ${org} : le restaurant ne peut pas encore prendre de commandes.`,
        "Répondez à cet e‑mail et nous trouverons une solution ensemble.",
      ],
    },
  },
  lt: {
    approved: {
      subject: (org) => `${org} patvirtintas ORDORAGO`,
      body: [
        "Gera žinia: patikrinome jūsų restoraną – jau galite priimti užsakymus.",
        "Toliau atsisiųskite savo QR kodą, prijunkite darbuotojų planšetę ir atlikite bandomąjį užsakymą savo telefonu.",
      ],
      freeDays: (days) => `Jūsų nemokamos dienos (${days}) prasideda šiandien.`,
      button: "Tęsti nustatymą",
      ask: "Klausimų? Tiesiog atsakykite į šį laišką.",
    },
    rejected: {
      subject: (org) => `Dar nepavyko patikrinti ${org}`,
      body: (org) => [
        `Nepavyko patvirtinti duomenų, kuriuos atsiuntėte apie ${org}, todėl kol kas negalite priimti užsakymų.`,
        "Atsakykite į šį laišką ir kartu viską išspręsime.",
      ],
    },
  },
};

export function renderReviewDecisionEmail(input: ReviewDecisionEmail) {
  const { approved, rejected } = reviewMessages[input.locale];
  const org = oneLine(input.orgName);
  const subject = (input.approved ? approved : rejected).subject(org);
  const body = input.approved ? approved.body : rejected.body(org);
  const parts: Part[] = body.map((p) => ({ p }));
  if (input.approved) {
    if (input.freeDays) parts.push({ p: approved.freeDays(TRIAL_DAYS) });
    parts.push({ button: { label: approved.button, url: input.url } }, { note: approved.ask });
  }
  return renderLetter({
    lang: input.locale,
    subject,
    preview: body[0] ?? "",
    title: subject,
    parts,
    footer: FOOTER[input.locale],
  });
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

/** `webUrl`: where the admin page is; its button asks for a sign-in first when needed. */
export function renderReviewRequestEmail(request: ReviewRequestEmail, webUrl: string) {
  const name = `${oneLine(request.name)} (${request.country})`;
  const url = new URL("/admin", webUrl);
  url.searchParams.set("check", request.orgId);
  const intro = "This restaurant asks to be checked. Approve or refuse it on the admin page.";
  return renderLetter({
    lang: "en",
    subject: `New restaurant to check: ${name}`,
    preview: oneLine(request.address),
    title: name,
    parts: [
      { p: intro },
      ...(request.returning ? [{ p: "It already had its 30 free days before." }] : []),
      { button: { label: "View", url: url.href } },
      {
        facts: [
          ["Address", oneLine(request.address)],
          ["Link", oneLine(request.websiteUrl)],
          ["Phone", oneLine(request.phone)],
          [
            "Company number",
            request.companyNumber === null ? "none given" : oneLine(request.companyNumber),
          ],
          ["Owner", oneLine(request.ownerEmail)],
        ],
      },
    ],
    footer: "ORDORAGO. Only you get this email.",
  });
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
    const send = async (to: string, letter: { subject: string; text: string; html: string }) => {
      const { error } = await resend.emails.send({ from, to, ...letter });
      if (error) throw new Error(`email not sent: ${error.name}`);
    };
    return {
      sendSignInCode: ({ to, code, locale, validMinutes }) =>
        send(to, renderSignInCodeEmail(code, locale, validMinutes)),
      sendInvitation: (input) => send(input.to, renderInvitationEmail(input)),
      sendReviewDecision: (input) => send(input.to, renderReviewDecisionEmail(input)),
      sendFixRequest: (input) => send(input.to, renderFixEmail(input)),
      async sendReviewRequest(input) {
        if (env.REVIEW_NOTIFY_EMAIL) {
          await send(env.REVIEW_NOTIFY_EMAIL, renderReviewRequestEmail(input, env.WEB_URL));
        }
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
