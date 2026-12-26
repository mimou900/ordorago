// Until the live server can keep a restaurant's look (decision 62, docs/production.md), this
// device remembers it, so the shop an owner chose stays theirs. Once the server answers with a
// look of its own, this is not read any more.
import { lookSchema, type Look } from "@ordorago/shared/looks";

const nameOf = (orgId: string) => `look-${orgId}`;
const DAYS_180 = 180 * 24 * 60 * 60;

export function rememberLook(orgId: string, look: Look) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const value = encodeURIComponent(JSON.stringify(look));
  document.cookie = `${nameOf(orgId)}=${value}; Path=/; Max-Age=${DAYS_180}; SameSite=Lax${secure}`;
}

/** Null for nothing chosen here, or anything that is not a look. */
export function rememberedLook(orgId: string, read: (name: string) => string | undefined) {
  try {
    return lookSchema.parse(JSON.parse(read(nameOf(orgId)) ?? "null"));
  } catch {
    return null;
  }
}
