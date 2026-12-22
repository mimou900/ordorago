// A location's public links: the Google Maps review link and its social pages, shown to the
// customer after collecting an order (docs/design/review-links.html). Owners type them; we
// keep only https links on the sites they claim to be, so the customer page never sends
// anyone somewhere unexpected. Also the anonymous 1-5 star rating a customer may give.
import { z } from "zod";

export const LINK_KINDS = ["review", "instagram", "facebook", "tiktok", "website"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export type BranchLinks = Record<LinkKind, string | null>;

export const LINK_MAX_LENGTH = 500;

export type LinkError = "https" | "host" | "invalid" | "tooLong";
export type LinkResult = { ok: true; url: string | null } | { ok: false; error: LinkError };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const GOOGLE = /^(?:www\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

const hasPath = (u: URL) => u.pathname.replace(/\/+$/, "") !== "";
const isHost = (host: string, names: readonly string[]) => names.includes(host);

const allowed: Record<LinkKind, (u: URL) => boolean> = {
  review: (u) => {
    const h = u.hostname;
    if (h === "g.page" || h === "maps.app.goo.gl") return hasPath(u);
    if (h === "goo.gl") return u.pathname.startsWith("/maps/");
    // Not /url and the like: Google pages that send the visitor somewhere else
    if (h === "maps.google.com") return u.pathname === "/" || u.pathname.startsWith("/maps");
    if (h === "search.google.com") return u.pathname.startsWith("/local/writereview");
    if (GOOGLE.test(h)) return u.pathname === "/maps" || u.pathname.startsWith("/maps/");
    return false;
  },
  instagram: (u) => isHost(u.hostname, ["instagram.com", "www.instagram.com"]) && hasPath(u),
  facebook: (u) =>
    isHost(u.hostname, [
      "facebook.com",
      "www.facebook.com",
      "m.facebook.com",
      "web.facebook.com",
      "fb.com",
      "www.fb.com",
    ]) && hasPath(u),
  tiktok: (u) =>
    isHost(u.hostname, ["tiktok.com", "www.tiktok.com", "vm.tiktok.com"]) && hasPath(u),
  website: () => true,
};

/** Checks one link the owner typed. Empty means "no link". */
export function normalizeLink(kind: LinkKind, input: string): LinkResult {
  const text = input.trim();
  if (text === "") return { ok: true, url: null };
  const withScheme = SCHEME.test(text) ? text : `https://${text}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { ok: false, error: "invalid" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "https" };
  const host = u.hostname;
  if (
    u.username !== "" ||
    u.password !== "" ||
    u.port !== "" ||
    host.startsWith("[") ||
    IPV4.test(host) ||
    !host.includes(".") ||
    host.endsWith(".localhost") ||
    /\s/.test(text)
  ) {
    return { ok: false, error: "invalid" };
  }
  if (!allowed[kind](u)) return { ok: false, error: "host" };
  const url = u.href;
  if (url.length > LINK_MAX_LENGTH) return { ok: false, error: "tooLong" };
  return { ok: true, url };
}

const linkField = (kind: LinkKind) =>
  z
    .string()
    .max(LINK_MAX_LENGTH * 2)
    .nullable()
    .transform((value, ctx) => {
      if (value === null) return null;
      const r = normalizeLink(kind, value);
      if (!r.ok) {
        ctx.addIssue({ code: "custom", message: r.error, input: value });
        return z.NEVER;
      }
      return r.url;
    });

/** For the owner's location update: only what is sent; null or "" removes a link. */
export const branchLinksUpdateSchema = z
  .object({
    review: linkField("review"),
    instagram: linkField("instagram"),
    facebook: linkField("facebook"),
    tiktok: linkField("tiktok"),
    website: linkField("website"),
  })
  .partial();

export type BranchLinksUpdate = z.output<typeof branchLinksUpdateSchema>;

/** A customer's private rating of a collected order. */
export const ratingSchema = z.object({ rating: z.int().min(1).max(5) });
