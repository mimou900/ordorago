// The live site has two addresses (decision 52): the website and the counter QR links on
// SITE_ORIGIN (ordorago.com), and everything that talks to the API on APP_ORIGIN
// (app.ordorago.com), the only origin the API accepts. Staging and local development use one
// address for both and set neither.

export interface Origins {
  site: string;
  app: string;
}

function httpsOrigin(name: string, value: string): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== "https:" || url.origin !== value) {
    throw new Error(`${name} must be an https origin such as https://example.com, with no path`);
  }
  return value;
}

/** Both addresses, or null when one address serves everything. */
export function originsFrom(env: Record<string, string | undefined>): Origins | null {
  const site = env.SITE_ORIGIN || null;
  const app = env.APP_ORIGIN || null;
  if (!site && !app) return null;
  if (!site || !app) throw new Error("Set both SITE_ORIGIN and APP_ORIGIN, or neither");
  const origins = {
    site: httpsOrigin("SITE_ORIGIN", site),
    app: httpsOrigin("APP_ORIGIN", app),
  };
  if (origins.site === origins.app) {
    throw new Error("SITE_ORIGIN and APP_ORIGIN must differ; set neither for one address");
  }
  return origins;
}

/** The address printed on stands and put in QR codes: the website's, else this request's. */
export function linkOrigin(
  requestOrigin: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return originsFrom(env)?.site ?? requestOrigin;
}

/** Paths that need the API: opened on the website's address, they move to the app's. */
const APP_PATHS = [
  "/r/:path*",
  "/sign-in/:path*",
  "/owner/:path*",
  "/staff/:path*",
  "/tablet/:path*",
  "/invite/:path*",
];

/** The public website's pages, with and without a language: they live on its address only. */
const SITE_PATHS = [
  "/",
  "/:page(restaurant-pager|support|privacy|terms|legal)",
  "/restaurants/:path*",
  "/:locale([a-z]{2})",
  "/:locale([a-z]{2})/:page(restaurant-pager|support|privacy|terms|legal)",
  "/:locale([a-z]{2})/restaurants/:path*",
];

/**
 * Next.js redirects between the two addresses. Temporary (307), so no phone remembers one for
 * good. The App Clip link file is not among them: Apple wants it on both, with no redirect.
 */
export function originRedirects(origins: Origins | null) {
  if (!origins) return [];
  const on = (origin: string) => [
    { type: "host" as const, value: new URL(origin).host.replaceAll(".", "\\.") },
  ];
  return [
    ...APP_PATHS.map((source) => ({
      source,
      has: on(origins.site),
      destination: `${origins.app}${source}`,
      permanent: false,
    })),
    ...SITE_PATHS.map((source) => ({
      source,
      has: on(origins.app),
      destination: `${origins.site}${source.replace(/\([^)]*\)/g, "")}`,
      permanent: false,
    })),
  ];
}
