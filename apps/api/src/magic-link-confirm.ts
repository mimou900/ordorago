// Two-step magic links. The emailed link opens a confirmation page (GET) that never uses
// the token, so email security scanners that prefetch links cannot sign anyone in or burn
// the link. Only the page's button (a same-origin POST) hands the token to Better Auth.
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { forwardToAuth } from "./auth-forward.ts";
import { CONFIRM_PATH, hashMagicLinkToken, type Auth } from "./auth.ts";
import type { Env } from "./env.ts";
import { ApiError } from "./errors.ts";
import { pickEmailLocale, type EmailLocale } from "./mailer.ts";

const VERIFY_PATH = "/v1/auth/magic-link/verify";

/** Better Auth's identifier for a stored magic-link token (checked by the integration tests). */
const identifierFor = async (token: string) => `magic-link:${await hashMagicLinkToken(token)}`;

// Drafts: lt and fr need native review (fr: founder; lt: native speaker before the pilot)
const copy: Record<
  EmailLocale,
  {
    title: string;
    question: (email: string) => string;
    button: string;
    note: string;
    expired: string;
    expiredHint: string;
    newLink: string;
  }
> = {
  en: {
    title: "Sign in to ORDORAGO",
    question: (email) => `Sign in as ${email}?`,
    button: "Sign in",
    note: "This link works once.",
    expired: "This sign-in link has expired or was already used.",
    expiredHint: "Ask for a new one: it only takes a moment.",
    newLink: "Get a new link",
  },
  fr: {
    title: "Se connecter à ORDORAGO",
    question: (email) => `Se connecter en tant que ${email} ?`,
    button: "Se connecter",
    note: "Ce lien ne fonctionne qu'une fois.",
    expired: "Ce lien de connexion a expiré ou a déjà été utilisé.",
    expiredHint: "Demandez-en un nouveau, cela ne prend qu'un instant.",
    newLink: "Recevoir un nouveau lien",
  },
  lt: {
    title: "Prisijungti prie ORDORAGO",
    question: (email) => `Prisijungti kaip ${email}?`,
    button: "Prisijungti",
    note: "Ši nuoroda veikia vieną kartą.",
    expired: "Ši prisijungimo nuoroda nebegalioja arba jau buvo panaudota.",
    expiredHint: "Paprašykite naujos – tai užtruks akimirką.",
    newLink: "Gauti naują nuorodą",
  },
};

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

// Brand tokens (docs/design.md). The button is Pearl on Ink: lime only ever means READY.
const STYLE = `
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#14161F;color:#F6F4EE;font:17px/1.45 Inter,system-ui,sans-serif}
main{width:100%;max-width:400px;padding:32px 24px;box-sizing:border-box}
h1{font:700 30px/1.15 Outfit,Inter,system-ui,sans-serif;margin:0 0 16px;overflow-wrap:anywhere}
p{margin:0 0 24px;color:#A3A6B4}
button,a.button{display:block;box-sizing:border-box;width:100%;min-height:58px;border:0;border-radius:999px;background:#F6F4EE;color:#14161F;font:600 18px/58px Inter,system-ui,sans-serif;text-align:center;text-decoration:none;cursor:pointer}
button:focus-visible,a.button:focus-visible{outline:3px solid #F6F4EE;outline-offset:3px}
`.trim();
const STYLE_HASH = createHash("sha256").update(STYLE).digest("base64");

function page(locale: EmailLocale, title: string, body: string) {
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function sendPage(reply: FastifyReply, env: Env, html: string) {
  return reply
    .status(200)
    .headers({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      // The token is in this page's URL: never send it anywhere as a referrer
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "content-security-policy": [
        "default-src 'none'",
        `style-src 'sha256-${STYLE_HASH}'`,
        // The POST redirects to the web app after sign-in
        `form-action 'self' ${new URL(env.WEB_URL).origin}`,
        "frame-ancestors 'none'",
        "base-uri 'none'",
      ].join("; "),
    })
    .send(html);
}

const linkFields = z.object({
  token: z.string().min(1).max(200),
  callbackURL: z.string().max(2000).optional(),
  errorCallbackURL: z.string().max(2000).optional(),
  newUserCallbackURL: z.string().max(2000).optional(),
});

export function magicLinkConfirmRoutes(app: FastifyInstance, deps: { env: Env; auth: Auth }) {
  const { env, auth } = deps;
  const apiOrigin = new URL(env.BETTER_AUTH_URL).origin;

  /** Email for a pending, unexpired token, without using it up. */
  async function pendingEmail(token: string): Promise<string | null> {
    const context = await auth.$context;
    const row = await context.internalAdapter.findVerificationValue(await identifierFor(token));
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    try {
      const value = JSON.parse(row.value) as { email?: unknown };
      return typeof value.email === "string" ? value.email : null;
    } catch {
      return null;
    }
  }

  // Scoped plugin: the form-body parser exists only for the button's POST
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 4096 },
      (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    const r = scope.withTypeProvider<ZodTypeProvider>();

    /** The page the emailed link opens. Safe to load any number of times. */
    r.get(CONFIRM_PATH, { schema: { querystring: linkFields } }, async (request, reply) => {
      const locale = pickEmailLocale(request.headers["accept-language"]);
      const t = copy[locale];
      const email = await pendingEmail(request.query.token);
      if (!email) {
        return sendPage(
          reply,
          env,
          page(
            locale,
            t.title,
            `<h1>${escapeHtml(t.expired)}</h1><p>${escapeHtml(t.expiredHint)}</p>` +
              `<a class="button" href="${escapeHtml(`${new URL(env.WEB_URL).origin}/sign-in`)}">${escapeHtml(t.newLink)}</a>`,
          ),
        );
      }
      const hidden = Object.entries(request.query)
        .filter(([, v]) => typeof v === "string")
        .map(
          ([k, v]) =>
            `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(String(v))}">`,
        )
        .join("");
      return sendPage(
        reply,
        env,
        page(
          locale,
          t.title,
          `<h1>${escapeHtml(t.question(email))}</h1><p>${escapeHtml(t.note)}</p>` +
            `<form method="post" action="${CONFIRM_PATH}">${hidden}<button type="submit">${escapeHtml(t.button)}</button></form>`,
        ),
      );
    });

    /** The button. Only a same-origin form post may use the token. */
    r.post(
      CONFIRM_PATH,
      { schema: { body: linkFields } },
      async (request: FastifyRequest<{ Body: z.infer<typeof linkFields> }>, reply) => {
        if (request.headers.origin !== apiOrigin) {
          throw new ApiError(403, "forbidden", "Open the link from your email to sign in.");
        }
        const verify = new URL(VERIFY_PATH, env.BETTER_AUTH_URL);
        for (const [key, value] of Object.entries(request.body)) {
          if (typeof value === "string") verify.searchParams.set(key, value);
        }
        return forwardToAuth({ auth, request, reply, url: verify, method: "GET" });
      },
    );
  });
}
