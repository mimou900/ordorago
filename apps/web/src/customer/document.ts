// Server side of the customer page: the whole HTML document, and a Content-Security-Policy
// that allows exactly the inline script and style it carries (by hash), our fonts, images
// over https and the API. No framework runtime is sent to the phone (100 KB budget).
import { createHash } from "node:crypto";
import { APP_CLIP_BUNDLE_ID, APP_STORE_APP_ID } from "@ordorago/shared/apple";
import { darkTheme, lightTheme } from "@ordorago/shared/tokens";
import { CLIENT_SCRIPT } from "./client-script.generated";
import { CUSTOMER_CSS, PRELOAD_FONTS } from "./styles";
import { escapeHtml } from "./view";
import type { PageConfig } from "./client";
import type { Scene } from "./scene";

const sha256 = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/**
 * Hides the Connect form before the first paint when this phone already follows an order, or
 * came from a code that names its order (`?s=`, `?n=`), or the server finds the order itself.
 */
const resumeScript = (code: string, scan: boolean) =>
  `try{var q=/[?&][sn]=/.test(location.search),s=q?null:JSON.parse(localStorage.getItem(${JSON.stringify(`ordorago:order:${code}`)})||"null"),o=localStorage.getItem(${JSON.stringify(`ordorago:others:${code}`)});if(o||${scan ? "1||" : ""}q||s&&typeof s.token==="string"&&Date.now()-s.at<864e5)document.documentElement.setAttribute("data-resume","")}catch(e){}`;

/**
 * Safari's App Clip banner: a phone that opens a counter's page in Safari instead of the App
 * Clip (a scan from another app, a link) is offered the App Clip card. No script; Safari
 * shows it only once a version with the App Clip is on the App Store.
 */
const APP_CLIP_BANNER = `<meta name="apple-itunes-app" content="app-id=${APP_STORE_APP_ID}, app-clip-bundle-id=${APP_CLIP_BUNDLE_ID}, app-clip-display=card">`;

/** JSON that can sit inside a <script> element without ending it. */
const scriptJson = (value: unknown) =>
  Array.from(JSON.stringify(value), (c) => {
    const code = c.charCodeAt(0);
    // "<" could close the element; U+2028 and U+2029 end lines in older JavaScript
    return code === 0x3c || code === 0x2028 || code === 0x2029
      ? `${"\\"}u${code.toString(16).padStart(4, "0")}`
      : c;
  }).join("");

export interface CustomerDocument {
  html: string;
  csp: string;
}

export function customerDocument(options: {
  locale: string;
  dir: "ltr" | "rtl";
  title: string;
  /** Rendered screen(s) for the first paint. */
  body: string;
  /** Present when the page runs the live script; absent for "not found". */
  config?: PageConfig;
  /** The restaurant's own colours (scene.ts); absent for "not found". */
  scene?: Pick<Scene, "card" | "css">;
  production: boolean;
}): CustomerDocument {
  const { config } = options;
  const head = config ? resumeScript(config.branch.code, config.branch.scan === true) : "";
  const css = CUSTOMER_CSS + (options.scene?.css ?? "");
  const scripts = config ? [head, CLIENT_SCRIPT] : [];
  const apiOrigin = config ? new URL(config.apiUrl).origin : null;

  const csp = [
    "default-src 'none'",
    `script-src ${scripts.length ? scripts.map(sha256).join(" ") : "'none'"}`,
    `style-src ${sha256(css)}`,
    "font-src 'self'",
    // The push service worker, /sw.js (Task 15)
    "worker-src 'self'",
    `img-src 'self' https: data:${options.production ? "" : " http://localhost:*"}`,
    `connect-src ${apiOrigin ?? "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  const html = `<!doctype html>
<html lang="${escapeHtml(options.locale)}" dir="${options.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="${options.scene?.card ?? lightTheme.ink}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${options.scene?.card ?? darkTheme.ink}">
<meta name="color-scheme" content="light dark">
${config ? APP_CLIP_BANNER : ""}
<title>${escapeHtml(options.title)}</title>
${PRELOAD_FONTS.map((href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>`).join("\n")}
<style>${css}</style>
${head ? `<script>${head}</script>` : ""}
</head>
<body>
<div id="announce-assertive" class="sr-only" aria-live="assertive" aria-atomic="true"></div>
<div id="announce-polite" class="sr-only" aria-live="polite" aria-atomic="true"></div>
<main id="app">${options.body}</main>
${config ? `<script type="application/json" id="ordorago-config">${scriptJson(config)}</script>\n<script>${CLIENT_SCRIPT}</script>` : ""}
</body>
</html>`;
  return { html, csp };
}
