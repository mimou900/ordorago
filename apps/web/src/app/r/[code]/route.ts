// The customer page, /r/{code} (Blueprint §4 and §7; docs/design.md "Customer screens").
// A route handler, not a React page: the phone gets server-rendered HTML and one small inline
// script, never the Next.js runtime (100 KB budget, decision 31). The server only reads the
// branch (cached); the order itself is fetched by the phone, so the API's per-address limits
// apply per phone.
import type { Locale } from "@ordorago/shared/locales";
import { cookies, headers } from "next/headers";
import type { NextRequest } from "next/server";
import type { PageConfig } from "@/customer/client";
import type { Look } from "@ordorago/shared/looks";
import { customerDocument } from "@/customer/document";
import { sceneOf } from "@/customer/scene";
import {
  createTranslate,
  renderNotFound,
  renderScreen,
  type BranchInfo,
  type Messages,
} from "@/customer/view";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  NATIVE_NAMES,
  directionOf,
  enabledLocales,
  pickLocale,
} from "@/i18n/locales";
import { loadMessages } from "@/i18n/messages";

export const dynamic = "force-dynamic";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const CODE = /^[A-Za-z0-9]{8}$/;
/** The branch's public details change rarely; the page reads them at most once a minute. */
const BRANCH_CACHE_SECONDS = 60;

interface PublicBranch {
  code: string;
  name: string;
  logoUrl: string | null;
  pickupText: string;
  /** Absent from an API older than the review links (it is deployed apart from the web). */
  links?: BranchInfo["links"];
  /** The one printed code (decision 63); absent from an older API. */
  scan?: boolean;
  near?: boolean;
  /** Their own name, and what they cook (null until they said it), for the drawing of their shop. */
  restaurant?: { name: string; look: Look | null };
  defaultLocale: string;
  languages: string[];
  numberFormat: BranchInfo["numberFormat"];
}

type Params = { params: Promise<{ code: string }> };

async function messagesFor(locale: Locale): Promise<Messages> {
  const all = (await loadMessages(locale)) as unknown as {
    customer: Messages;
    customerWeb: Messages;
  };
  // `customer` is shared with the iPhone app; `web` is only on this page
  return { ...all.customer, web: all.customerWeb };
}

async function visitorLocale(options: readonly Locale[], fallback?: string): Promise<Locale> {
  const offered = options.length > 0 ? options : enabledLocales();
  // The branch's main language; with no branch, the site's default
  const main =
    offered.find((l) => l === fallback) ??
    (offered.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : (offered[0] ?? DEFAULT_LOCALE));
  return pickLocale(
    (await cookies()).get(LOCALE_COOKIE)?.value,
    (await headers()).get("accept-language"),
    offered,
    main,
  );
}

function respond(status: number, html: string, csp: string) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Language follows the visitor's cookie, and nothing here is worth caching
      "cache-control": "private, no-store",
      "content-security-policy": csp,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

async function plainPage(status: number, kind: "notFound" | "unavailable") {
  const locale = await visitorLocale([]);
  const t = createTranslate(locale, await messagesFor(locale));
  const doc = customerDocument({
    locale,
    dir: directionOf(locale),
    title: t(`${kind}.title`),
    body: renderNotFound(t, kind),
    production: process.env.NODE_ENV === "production",
  });
  return respond(status, doc.html, doc.csp);
}

export async function GET(request: NextRequest, { params }: Params) {
  const { code: rawCode } = await params;
  if (!CODE.test(rawCode)) return plainPage(404, "notFound");
  const code = rawCode.toLowerCase();

  // ?lang=fr from the language links: remember it like the rest of the site, then show the
  // clean address again
  const lang = request.nextUrl.searchParams.get("lang");
  if (lang !== null) {
    const target = new URL(`/r/${code}`, request.nextUrl.origin);
    const response = new Response(null, { status: 303, headers: { location: target.pathname } });
    if ((enabledLocales() as string[]).includes(lang)) {
      (await cookies()).set(LOCALE_COOKIE, lang, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
      });
    }
    return response;
  }

  let branch: PublicBranch;
  try {
    const res = await fetch(`${API_URL}/v1/public/branches/${code}`, {
      next: { revalidate: BRANCH_CACHE_SECONDS },
    });
    if (res.status === 404) return plainPage(404, "notFound");
    if (!res.ok) throw new Error(`API answered ${res.status}`);
    branch = (await res.json()) as PublicBranch;
  } catch {
    return plainPage(503, "unavailable");
  }

  const enabled = enabledLocales();
  const offered = enabled.filter((l) => branch.languages.includes(l));
  const locale = await visitorLocale(offered, branch.defaultLocale);
  const messages = await messagesFor(locale);
  const t = createTranslate(locale, messages);
  // The restaurant's name; `name` is the location's, all that an older API sends
  const name = branch.restaurant?.name ?? branch.name;
  const scene = sceneOf(branch.restaurant?.look, name);
  const info: BranchInfo = {
    code,
    name,
    logoUrl: branch.logoUrl,
    pickupText: branch.pickupText,
    links: branch.links ?? {},
    shop: scene.shop,
    dish: scene.dish,
    scan: branch.scan === true,
    ...(branch.near === true ? { near: true } : {}),
    numberFormat: branch.numberFormat,
  };
  const languages = (offered.length > 0 ? offered : [locale]).map((l) => ({
    locale: l,
    name: NATIVE_NAMES[l],
    current: l === locale,
  }));
  const config: PageConfig = {
    apiUrl: API_URL,
    locale,
    branch: info,
    languages,
    messages,
    // Public by design: browsers need it to subscribe (Task 15). Unset: push is off.
    pushKey: process.env.VAPID_PUBLIC_KEY || null,
  };
  const ctx = { t, branch: info, languages, muted: false, reconnectingSince: null };

  // First paint: the Connect form, or "Loading your order…" when this phone already follows
  // one (a head script picks which before anything shows)
  const body = `<div class="when-new">${renderScreen({ kind: "connect", number: "", error: null, sending: false }, ctx)}</div><div class="when-resume">${renderScreen({ kind: "loading" }, ctx)}</div>`;
  const doc = customerDocument({
    locale,
    dir: directionOf(locale),
    title: `${t("titles.connect")} · ${name}`,
    body,
    config,
    scene,
    production: process.env.NODE_ENV === "production",
  });
  return respond(200, doc.html, doc.csp);
}
