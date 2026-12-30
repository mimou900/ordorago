// The customer page's screens as HTML strings (docs/design.md "Customer screens",
// docs/design/customer-states.html). Pure functions with no DOM and no imports: the server
// renders the first paint with them, and the browser script (client.ts) re-renders with the
// same functions on every change, so each screen exists once.
//
// This file and client.ts are inlined into the page by scripts/build-customer-client.mjs:
// they may import only each other, and types.

export type OrderStatus = "WAITING" | "READY" | "COLLECTED" | "CANCELLED" | "EXPIRED";

/** The customer view from the API (GET /v1/public/orders/:token and its stream). */
export interface OrderView {
  number: string;
  status: OrderStatus;
  acknowledged: boolean;
  recalled: boolean;
  queuePosition: number | null;
  cancelReason: string | null;
  /** The customer's own 1-5 star rating once COLLECTED; absent or null before one is given. */
  rating?: number | null;
}

/** A location's public links (packages/shared/src/links.ts), checked by the API. */
export type LinkKind = "review" | "instagram" | "facebook" | "tiktok" | "website";
export type BranchLinks = Partial<Record<LinkKind, string | null>>;

export interface BranchInfo {
  code: string;
  name: string;
  logoUrl: string | null;
  pickupText: string;
  /** Shown on the collected screen; none set means the private star rating instead. */
  links?: BranchLinks;
  /** The server opens the order that waits for its scan (decision 63); absent on an older one. */
  scan?: boolean;
  /** Only phones inside the restaurant may open an order here (decision 72). */
  near?: boolean;
  numberFormat:
    | { kind: "range"; min: number; max: number }
    | { kind: "prefix"; prefix: string; digits: number };
}

export interface LanguageLink {
  locale: string;
  /** Its own name, e.g. "Lietuvių". */
  name: string;
  current: boolean;
}

export type Screen =
  | { kind: "connect"; number: string; error: ConnectError | null; sending: boolean }
  | { kind: "loading" }
  /** The one printed code: is this order yours, which of these, or not added yet. */
  | { kind: "confirm"; number: string; sending: boolean }
  | { kind: "pick"; numbers: string[] }
  /** `long`: waited a while, so typing the number is offered as a button. */
  | { kind: "early"; long: boolean; number?: string }
  /** Scan first (decision 91): the number the counter accepts. `rings`: somebody touched it. */
  | { kind: "show"; number: string; rings: boolean }
  /** Only inside the restaurant: says why before the phone asks, or what went wrong. */
  | { kind: "place"; problem: "denied" | "far" | null; sending: boolean }
  | { kind: "share"; order: OrderView; ticket: string }
  /** Several orders at this counter: the ready ones first. */
  | { kind: "orders" }
  /** After the end screen's one question: thank you, and the restaurant's own pages. */
  | { kind: "after" }
  | { kind: "order"; order: OrderView; comingError: boolean; sending: boolean };

export type ConnectError =
  "empty" | "format" | "rateLimited" | "busy" | "expired" | "paused" | "generic";

/** Another order this phone follows at the same counter. */
export type OtherOrder = Pick<OrderView, "number" | "status" | "acknowledged">;

/** What a screen shows, by name: the page reacts when it changes (motion, sound, focus). */
export type ScreenKey =
  | "connect"
  | "loading"
  | "confirm"
  | "pick"
  | "early"
  | "show"
  | "place"
  | "share"
  | "orders"
  | "after"
  | "preparing"
  | "recalled"
  | "ready"
  | "onTheWay"
  | "collected"
  | "cancelled"
  | "expired";

export function screenKey(screen: Screen): ScreenKey {
  if (screen.kind !== "order") return screen.kind;
  const o = screen.order;
  switch (o.status) {
    case "WAITING":
      return o.recalled ? "recalled" : "preparing";
    case "READY":
      return o.acknowledged ? "onTheWay" : "ready";
    case "COLLECTED":
      return "collected";
    case "CANCELLED":
      return "cancelled";
    case "EXPIRED":
      return "expired";
  }
}

/** Finished for good: nothing more will happen to this order. */
export const isFinal = (o: OrderView) => o.status === "CANCELLED" || o.status === "EXPIRED";

// ---------------------------------------------------------------- messages (ICU subset)

export type Messages = { [key: string]: string | Messages };
export type Values = Record<string, string | number>;
export type Translate = (key: string, values?: Values) => string;

/**
 * Formats the ICU we use: {name} and {name, plural, =N {…} one {…} … other {…}} with #.
 * Tested against next-intl on every customer message, in every language.
 */
export function formatMessage(locale: string, template: string, values: Values = {}): string {
  let i = 0;
  const rules = new Intl.PluralRules(locale);
  const numbers = new Intl.NumberFormat(locale);

  function text(stopAtBrace: boolean, count: number | null): string {
    let out = "";
    while (i < template.length) {
      const c = template[i] as string;
      if (c === "}" && stopAtBrace) return out;
      if (c === "{") {
        out += argument();
        continue;
      }
      if (c === "#" && count !== null) {
        out += numbers.format(count);
        i += 1;
        continue;
      }
      if (c === "'" && template[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      out += c;
      i += 1;
    }
    return out;
  }

  function word(): string {
    const start = i;
    while (i < template.length && !/[\s,{}]/.test(template[i] as string)) i += 1;
    return template.slice(start, i);
  }
  function spaces() {
    while (/\s/.test(template[i] ?? "")) i += 1;
  }

  function argument(): string {
    i += 1; // {
    spaces();
    const name = word();
    spaces();
    if (template[i] === "}") {
      i += 1;
      return String(values[name] ?? `{${name}}`);
    }
    i += 1; // ,
    spaces();
    const type = word();
    spaces();
    if (type !== "plural") throw new Error(`Unsupported ICU type "${type}" in ${template}`);
    i += 1; // ,
    const n = Number(values[name] ?? 0);
    const category = rules.select(n);
    let chosen: string | null = null;
    let other = "";
    for (;;) {
      spaces();
      if (template[i] === "}") {
        i += 1;
        break;
      }
      const selector = word();
      spaces();
      i += 1; // {
      const branch = text(true, n);
      i += 1; // }
      if (selector === "other") other = branch;
      if (chosen === null && (selector === `=${n}` || selector === category)) chosen = branch;
    }
    return chosen ?? other;
  }

  return text(false, null);
}

export function createTranslate(locale: string, messages: Messages): Translate {
  return (key, values) => {
    let node: string | Messages | undefined = messages;
    for (const part of key.split(".")) {
      node = typeof node === "object" ? node[part] : undefined;
    }
    if (typeof node !== "string") return key;
    return formatMessage(locale, node, values);
  };
}

// ---------------------------------------------------------------- HTML helpers

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ESCAPES[c] as string);

/** Only https images (and http on a local machine) may be shown as the restaurant logo. */
export function safeImageUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return parsed.href;
    if (parsed.protocol === "http:" && parsed.hostname === "localhost") return parsed.href;
  } catch {
    // not a URL
  }
  return null;
}

/** Only https links ever reach the page as a link (the API checks them too). */
export function safeLinkUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return parsed.href;
  } catch {
    // not a URL
  }
  return null;
}

/** A sample order number in the branch's own format, for the input's placeholder. */
export function exampleNumber(format: BranchInfo["numberFormat"]): string {
  if (format.kind === "prefix")
    return `${format.prefix}${"34".padStart(format.digits, "0").slice(-format.digits)}`;
  const value = Math.min(format.max, Math.max(format.min, 34));
  return String(value).padStart(String(format.max).length, "0");
}

const svg = (body: string, size = 20, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}>${body}</svg>`;

const ICONS = {
  soundOn: svg('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>'),
  soundOff: svg('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 5M22 9l-5 5"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 30),
  place: svg(
    '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    30,
  ),
  clockSmall: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 20),
  bell: svg(
    '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    20,
  ),
  phone: svg('<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>', 20),
  friend: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>', 22),
  back: svg('<path d="M15 5l-7 7 7 7"/>', 22, ' class="flip"'),
  go: svg('<path d="M9 5l7 7-7 7"/>', 20, ' class="flip"'),
  plus: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>', 24),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 16),
  cross: svg('<path d="M7 7l10 10M17 7 7 17"/>', 30),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 56, ' class="check"'),
  pin: svg(
    '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  ),
  signal: svg(
    '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01"/>',
  ),
  globe: svg(
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    18,
  ),
  error: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>', 18),
  star: svg(
    '<path d="m12 2.8 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
    22,
  ),
  instagram: svg(
    '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6" fill="currentColor"/>',
    24,
  ),
  facebook: svg(
    '<path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.6 1.6-1.6h1.7V4.4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.3H7.4V14h2.8v8z" fill="currentColor" stroke="none"/>',
    24,
  ),
  tiktok: svg(
    '<path d="M16.6 3c.4 2.2 1.8 3.7 4.2 3.9v3.3c-1.5 0-2.9-.4-4.2-1.2v6.1c0 3.4-2.7 6-6 6s-6-2.6-6-5.9c0-3.5 3-6.2 6.7-5.8v3.4c-1.8-.4-3.3.8-3.3 2.4 0 1.4 1.1 2.5 2.6 2.5s2.6-1.1 2.6-2.7V3z" fill="currentColor" stroke="none"/>',
    24,
  ),
  web: svg(
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    24,
  ),
  walk: svg(
    '<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6 3 3v3M9 11l3-3 3 2 2 3M12 8l-2 6"/>',
    22,
  ),
};

/** The ORDORAGO mark, small, for "Powered by". Its last O is lime: the brand's READY dot. */
function poweredBy(t: Translate) {
  const o = (cls = "") => `<span class="o${cls}" aria-hidden="true"></span>`;
  return `<p class="powered">${escapeHtml(t("poweredBy"))} <span class="mark" role="img" aria-label="ORDORAGO" dir="ltr">${o()}<span aria-hidden="true">RD</span>${o()}<span aria-hidden="true">RAG</span>${o(" ready")}</span></p>`;
}

/**
 * The alert card on Preparing (Task 16, docs/design/customer-states.html frames 1, 2, 2b,
 * 2c): one option, chosen by what the phone can do. "none" until the page knows.
 */
export type AlertState = "none" | "offerPush" | "offerPager" | "alertsOn" | "pagerOn";

export interface RenderContext {
  t: Translate;
  branch: BranchInfo;
  languages: LanguageLink[];
  muted: boolean;
  /** Set while the page is waiting for the server: "Last update at …". */
  reconnectingSince: string | null;
  alerts?: AlertState;
  /** The phone stopped the sound (iOS after a lock): the next tap turns it back on. */
  soundAsleep?: boolean;
  /** The star rating on the collected screen: being sent, sent, or refused. */
  rating?: RatingState;
  /** It opened without a question (decision 86): a quiet way to say it is not theirs. */
  mayBeWrong?: boolean;
  /** The counter accepted this phone: its number is not theirs to change (decision 91). */
  accepted?: boolean;
  /** The other orders this phone follows here (all of them on the "orders" screen). */
  others?: readonly OtherOrder[];
}

export type RatingState = "idle" | "saving" | "saved" | "error";

function restaurant(branch: BranchInfo) {
  const logo = safeImageUrl(branch.logoUrl);
  const mark = logo
    ? `<img class="logo" src="${escapeHtml(logo)}" alt="" width="44" height="44">`
    : `<span class="logo" aria-hidden="true">${escapeHtml(Array.from(branch.name.trim())[0] ?? "")}</span>`;
  return `<div class="rest">${mark}<b>${escapeHtml(branch.name)}</b></div>`;
}

function muteButton(ctx: RenderContext) {
  const label = ctx.t(ctx.muted ? "sound.unmute" : "sound.mute");
  // The label says the state and the action ("Sound on. Mute"), so no aria-pressed as well
  return `<button class="icon-btn" type="button" data-action="mute" aria-label="${escapeHtml(label)}">${ctx.muted ? ICONS.soundOff : ICONS.soundOn}</button>`;
}

const LANGUAGES_IN_A_ROW = 4;

function languagePicker(ctx: RenderContext, small = false) {
  if (ctx.languages.length < 2) return "";
  // More than fit side by side on a phone: a menu, which opens without a script
  if (small || ctx.languages.length > LANGUAGES_IN_A_ROW) {
    const now = ctx.languages.find((l) => l.current)?.locale ?? "";
    const rows = ctx.languages
      .map(
        (l) =>
          `<a href="?lang=${encodeURIComponent(l.locale)}" lang="${escapeHtml(l.locale)}" hreflang="${escapeHtml(l.locale)}"${l.current ? ' aria-current="true"' : ""}>${escapeHtml(l.name)}</a>`,
      )
      .join("");
    return `<details class="langs"><summary aria-label="${escapeHtml(ctx.t("languages"))}">${ICONS.globe}${escapeHtml(now.toUpperCase())}</summary><nav class="langs-menu" aria-label="${escapeHtml(ctx.t("languages"))}">${rows}</nav></details>`;
  }
  const links = ctx.languages
    .map(
      (l) =>
        `<a class="lang" href="?lang=${encodeURIComponent(l.locale)}" lang="${escapeHtml(l.locale)}" hreflang="${escapeHtml(l.locale)}"${l.current ? ' aria-current="true"' : ""}>${escapeHtml(l.locale.toUpperCase())}<span class="sr-only"> ${escapeHtml(l.name)}</span></a>`,
    )
    .join("");
  return `<nav class="langs" aria-label="${escapeHtml(ctx.t("languages"))}">${ICONS.globe}${links}</nav>`;
}

/** With other orders waiting, every screen has the same way back to them, in the same corner. */
const top = (ctx: RenderContext, end: string) => {
  const back = ctx.others?.length
    ? `<button class="icon-btn" type="button" data-action="home" aria-label="${escapeHtml(ctx.t("web.backToOrders"))}">${ICONS.back}</button>`
    : "";
  return `<div class="top${back ? " has-back" : ""}">${back}${restaurant(ctx.branch)}${end}</div>`;
};

/** They chose a language before their first order; the space goes to the way back. */
const topWithLanguages = (ctx: RenderContext) =>
  top(ctx, ctx.others?.length ? "" : languagePicker(ctx));

function steps(t: Translate, dim: boolean) {
  return `<ol class="steps${dim ? " dim" : ""}" aria-label="${escapeHtml(t("steps.label"))}">
<li class="done"><i aria-hidden="true"></i>${escapeHtml(t("steps.received"))}</li>
<li class="now" aria-current="step"><i aria-hidden="true"></i>${escapeHtml(t("steps.preparing"))}<em>${escapeHtml(t("steps.now"))}</em></li>
<li><i aria-hidden="true"></i>${escapeHtml(t("steps.ready"))}</li>
</ol>`;
}

/** The queue line, or "" when there is nothing to count (real data only). */
export function queueText(t: Translate, order: OrderView): string {
  const ahead = order.queuePosition;
  if (ahead === null || ahead <= 0) return "";
  // "You're next" when exactly one order is still ahead of this one (docs/design.md)
  return ahead === 1 ? t("preparing.next") : t("preparing.queue", { count: ahead });
}

/** The three waiting scenes (docs/design/waiting-animation.html): one per order, never swapped mid-wait. */
export type WaitingScene = "pan" | "bounce" | "pot";
const SCENES: readonly WaitingScene[] = ["pan", "bounce", "pot"];

/**
 * The order's scene, from FNV-1a over "branch:number" in UTF-8. Every phone following the
 * shared order sees the same one, and it survives a reload. OrdoragoKit's WaitingScene
 * does the same sum, so the iPhone app agrees.
 */
export function waitingScene(branchCode: string, number: string): WaitingScene {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(`${branchCode}:${number}`)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }
  return SCENES[hash % SCENES.length] as WaitingScene;
}

/**
 * A common multiple of the three scene loops (waitingLoopsMs; tokens test checks it). The page
 * sets --wait-phase to minus the clock modulo this, so a scene drawn anew carries on mid-loop.
 */
export const WAIT_CYCLE_MS = 62_400;

// Drawn on a 240 x 190 grid. Classes: .ln stroke, .am amber, .so solid, .rg ring, .sh shadow.
const SCENE_ART: Record<WaitingScene, string> = {
  pan: `<ellipse class="sh" cx="120" cy="178" rx="78" ry="7"/><g class="pan"><g class="t1"><circle class="so" cx="84" cy="120" r="15"/></g><g class="t2"><circle class="am" cx="120" cy="114" r="20"/></g><g class="t3"><circle class="rg" cx="157" cy="122" r="12"/></g><path class="ln" d="M44 132h152q-6 30-38 30h-76q-32 0-38-30z"/><path class="ln" d="M196 138l40-10"/></g>`,
  bounce: `<circle class="so" cx="40" cy="152" r="22"/><ellipse class="sh bs" cx="120" cy="176" rx="30" ry="6"/><g class="ball"><circle class="am" cx="120" cy="146" r="28"/></g><circle class="rg" cx="200" cy="152" r="19"/>`,
  pot: `<g class="st"><path d="M92 58q-10-12 0-24q10-12 0-24"/></g><g class="st s2"><path d="M120 54q-10-12 0-24q10-12 0-24"/></g><g class="st s3"><path d="M148 58q-10-12 0-24q10-12 0-24"/></g><ellipse class="sh" cx="120" cy="180" rx="72" ry="7"/><path class="ln" d="M58 104h124v44q0 26-26 26h-72q-26 0-26-26z"/><path class="ln" d="M58 116h-16M182 116h16"/><g class="lid"><path class="ln" d="M52 96q68-34 136 0z"/><circle class="am" cx="120" cy="70" r="9"/></g>`,
};

/** Decoration only: "Being prepared" right under it says the same in words. */
const waitingArt = (scene: WaitingScene) =>
  `<div class="scene" data-scene="${scene}" aria-hidden="true"><svg viewBox="0 0 240 190" focusable="false">${SCENE_ART[scene]}</svg></div>`;

function reconnectBanner(ctx: RenderContext) {
  if (!ctx.reconnectingSince) return "";
  return `<div class="banner" role="status">${ICONS.signal}<div>${escapeHtml(ctx.t("reconnecting.title"))}<small>${escapeHtml(ctx.t("reconnecting.detail", { time: ctx.reconnectingSince }))}</small></div></div>`;
}

/** One banner at a time: while reconnecting, that one says more. */
function soundBanner(ctx: RenderContext) {
  if (!ctx.soundAsleep || ctx.reconnectingSince) return "";
  return `<div class="banner" role="status">${ICONS.soundOff}<div>${escapeHtml(ctx.t("sound.asleep"))}</div></div>`;
}

const numberBlock = (
  t: Translate,
  number: string,
  link: "change" | "not-mine" | null,
  cls = "big",
) =>
  `<div class="numblock"><small>${escapeHtml(t("order.yourOrder"))}</small><div class="${cls}">${escapeHtml(t("order.number", { number }))}</div>${
    link ? textLink(link, t(link === "change" ? "order.changeNumber" : "scan.notMine")) : ""
  }</div>`;

/** "Being prepared" in amber: the screen's heading. */
const statusLine = (t: Translate) => heading(t("preparing.status"), "status");

const heading = (text: string, cls = "") =>
  `<h1 class="${cls}" tabindex="-1" data-focus>${escapeHtml(text)}</h1>`;

// ---------------------------------------------------------------- screens

function connectScreen(ctx: RenderContext, s: Extract<Screen, { kind: "connect" }>) {
  const { t } = ctx;
  const errorId = "number-error";
  const error = s.error
    ? `<p class="error" id="${errorId}">${ICONS.error}<span>${escapeHtml(t(`connect.errors.${s.error}`))}</span></p>`
    : "";
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body">
${heading(t("connect.title"), "title")}
<p class="lede">${escapeHtml(t("connect.lede"))}</p>
<form class="connect" data-action="connect" novalidate>
<label for="number">${escapeHtml(t("connect.label"))}</label>
<input id="number" name="number" class="number-input" inputmode="numeric" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="64" enterkeyhint="go" placeholder="${escapeHtml(t("connect.placeholder", { example: exampleNumber(ctx.branch.numberFormat) }))}" value="${escapeHtml(s.number)}"${s.error ? ` aria-invalid="true" aria-describedby="${errorId}"` : ""}>
${error}
<button class="primary" type="submit"${s.sending ? " disabled" : ""}>${escapeHtml(t(s.sending ? "connect.sending" : "connect.submit"))}</button>
</form>
</div>
<div class="foot">${poweredBy(t)}</div>
</div>`;
}

function loadingScreen(ctx: RenderContext) {
  return `<div class="screen">
${top(ctx, "")}
<div class="body center" role="status"><h1 class="loading" tabindex="-1" data-focus><span class="dot" aria-hidden="true"></span>${escapeHtml(ctx.t("loading"))}</h1></div>
<div class="foot">${poweredBy(ctx.t)}</div>
</div>`;
}

const mainButton = (action: string, label: string) =>
  `<button class="primary" type="button" data-action="${action}">${escapeHtml(label)}</button>`;

/** The alert card and what goes in the footer with it (one option at a time). */
function alertCard(ctx: RenderContext): { card: string; action: string } {
  const { t } = ctx;
  const card = (key: string, icon: string, title: string, body: string) =>
    `<div class="card alert" data-alert="${key}"><span class="ic" aria-hidden="true">${icon}</span><p><b>${escapeHtml(title)}</b><span>${escapeHtml(body)}</span></p></div>`;
  const primary = mainButton;
  switch (ctx.alerts ?? "none") {
    case "offerPush":
      return {
        card: card(
          "offerPush",
          ICONS.bell,
          t("alerts.offerPush.title"),
          t("alerts.offerPush.body"),
        ),
        action: primary("alerts", t("alerts.offerPush.action")),
      };
    case "offerPager":
      return {
        card: card(
          "offerPager",
          ICONS.phone,
          t("alerts.offerPager.title"),
          t("alerts.offerPager.body"),
        ),
        action: primary("pager", t("alerts.offerPager.action")),
      };
    case "alertsOn":
      return {
        card: card("alertsOn", ICONS.bell, t("alerts.on.title"), t("alerts.on.body")),
        action: "",
      };
    case "pagerOn":
      return {
        card: card("pagerOn", ICONS.phone, t("alerts.pager.title"), t("alerts.pager.body")),
        // A quiet text button: the job is done, turning it off is the rare case
        action: `<button class="link quiet" type="button" data-action="pager-off">${escapeHtml(t("alerts.pager.off"))}</button>`,
      };
    default:
      return { card: "", action: "" };
  }
}

// ---------------------------------------------------------------- the one printed code

const textLink = (action: string, label: string) =>
  `<button class="link" type="button" data-action="${action}">${escapeHtml(label)}</button>`;

/** Side by side: a friend follows this order, or this phone follows one more. */
const moreActions = (ctx: RenderContext) => {
  const tile = (action: string, icon: string, label: string) =>
    `<button class="tile" type="button" data-action="${action}">${icon}<span>${escapeHtml(label)}</span></button>`;
  // Only where the server can make a friend's code (decision 63)
  const share = ctx.branch.scan ? tile("share", ICONS.friend, ctx.t("scan.share")) : "";
  return `<div class="duo">${share}${tile("add", ICONS.plus, ctx.t("web.add"))}</div>`;
};

/** Not sure it is theirs: one tap says so and lets the phone ring. Else it opens at once. */
function confirmScreen(ctx: RenderContext, s: Extract<Screen, { kind: "confirm" }>) {
  const { t } = ctx;
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body center">
<div class="numblock"><h1 class="mine" tabindex="-1" data-focus><small>${escapeHtml(t("web.ask"))}</small> <span class="big">${escapeHtml(t("order.number", { number: s.number }))}</span></h1></div>
<p class="lede">${escapeHtml(t("scan.whichHint"))}</p>
</div>
<div class="foot"><button class="primary" type="button" data-action="mine"${s.sending ? " disabled" : ""}>${escapeHtml(t("scan.mine", { number: s.number }))}</button>${textLink("not-mine", t("scan.notMine"))}</div>
</div>`;
}

function pickScreen(ctx: RenderContext, s: Extract<Screen, { kind: "pick" }>) {
  const { t } = ctx;
  const numbers = s.numbers
    .map(
      (n) =>
        `<li><button class="pick" type="button" data-action="pick" data-number="${escapeHtml(n)}">${escapeHtml(n)}</button></li>`,
    )
    .join("");
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body">
<div>${heading(t("scan.which"), "title")}<p class="lede">${escapeHtml(t("scan.whichHint"))}</p></div>
<ul class="picks">${numbers}</ul>
</div>
<div class="foot">${textLink("type", t("scan.type"))}</div>
</div>`;
}

function earlyScreen(ctx: RenderContext, s: Extract<Screen, { kind: "early" }>) {
  const { t } = ctx;
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body center">
${waitingArt("pan")}
<div>${heading(s.number ? t("scan.notAdded", { number: s.number }) : t("scan.early"), "title")}<p class="lede">${escapeHtml(t(s.number ? "scan.notAddedHint" : "scan.earlyHint"))}</p></div>
</div>
<div class="foot">${s.long ? mainButton("type", t("scan.type")) : textLink("type", t("scan.type"))}</div>
</div>`;
}

/** Nothing to press: they say or show the number, and the counter does the rest. */
function showScreen(ctx: RenderContext, s: Extract<Screen, { kind: "show" }>) {
  const { t } = ctx;
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body center">
<h1 class="mine show" tabindex="-1" data-focus><span class="big" dir="ltr">${escapeHtml(s.number)}</span> <span class="title">${escapeHtml(t("web.show.title"))}</span></h1>
<p class="lede">${escapeHtml(t("web.show.hint"))}</p>
</div>
<div class="foot"><p class="sound-line">${s.rings ? ICONS.check : ICONS.bell}<span>${escapeHtml(t(s.rings ? "web.show.rings" : "web.show.touch"))}</span></p></div>
</div>`;
}

function placeScreen(ctx: RenderContext, s: Extract<Screen, { kind: "place" }>) {
  const { t } = ctx;
  const words = s.problem ?? "ask";
  return `<div class="screen">
${topWithLanguages(ctx)}
<div class="body center">
<span class="badge" aria-hidden="true">${ICONS.place}</span>
<div>${heading(t(`scan.place.${words}`), "title")}<p class="lede">${escapeHtml(t(`scan.place.${words}Hint`))}</p></div>
</div>
<div class="foot"><button class="primary" type="button" data-action="here"${s.sending ? " disabled" : ""}>${escapeHtml(t(s.problem ? "scan.place.again" : "scan.place.here"))}</button></div>
</div>`;
}

/** A friend scans this phone, or gets the link: the same order, never its private token. */
function shareScreen(ctx: RenderContext, s: Extract<Screen, { kind: "share" }>) {
  const { t } = ctx;
  const src = `/qr/${encodeURIComponent(ctx.branch.code)}?s=${encodeURIComponent(s.ticket)}`;
  return `<div class="screen">
${top(ctx, "")}
<div class="body center">
${heading(t("scan.shareTitle"), "title")}
<img class="share-code" src="${escapeHtml(src)}" width="240" height="240" alt="${escapeHtml(t("scan.shareCode", { number: s.order.number }))}">
<p class="lede">${escapeHtml(t("scan.shareHint"))}</p>
</div>
<div class="foot"><button class="primary" type="button" data-action="send">${escapeHtml(t("scan.send"))}</button>${textLink("back", t("scan.back", { number: s.order.number }))}</div>
</div>`;
}

function preparingScreen(ctx: RenderContext, o: OrderView, recalled: boolean) {
  const { t } = ctx;
  const dim = ctx.reconnectingSince !== null;
  const queue = recalled ? "" : queueText(t, o);
  // It is their first screen when it opened by itself: the language is chosen here
  const language =
    (ctx.mayBeWrong || ctx.accepted) && !ctx.others?.length ? languagePicker(ctx, true) : "";
  // One message per screen: a recall says its own thing, without the alert card
  const alert = recalled ? { card: "", action: "" } : alertCard(ctx);
  const message = recalled
    ? `<div class="card recalled">${`<span class="ic amber" aria-hidden="true">${ICONS.clockSmall}</span>`}<p><b>${escapeHtml(t("web.recalled.title"))}</b><span>${escapeHtml(t("web.recalled.body"))}</span></p></div>`
    : "";
  return `<div class="screen">
${top(ctx, language ? `<div class="ends">${language}${muteButton(ctx)}</div>` : muteButton(ctx))}
${reconnectBanner(ctx)}${soundBanner(ctx)}
<div class="body spread">
${numberBlock(t, o.number, recalled || ctx.accepted ? null : ctx.mayBeWrong ? "not-mine" : "change")}
${waitingArt(waitingScene(ctx.branch.code, o.number))}
<div class="${dim ? "dim" : ""}">
${statusLine(t)}
${queue ? `<p class="queue">${escapeHtml(queue)}</p>` : ""}
</div>
${message}
${steps(t, dim)}
${alert.card}
<div class="extras" data-slot="waiting-extras" hidden></div>
</div>
<div class="foot"><p class="live">${escapeHtml(t("preparing.live"))}</p>${alert.action}${recalled ? "" : moreActions(ctx)}</div>
</div>`;
}

function readyScreen(ctx: RenderContext, s: Extract<Screen, { kind: "order" }>) {
  const { t } = ctx;
  const o = s.order;
  const action = o.acknowledged
    ? `<div class="ink-card" role="status">${ICONS.walk}<p><b>${escapeHtml(t("ready.onTheWayTitle"))}</b><span>${escapeHtml(t("ready.onTheWayBody"))}</span></p></div>`
    : `${s.comingError ? `<p class="error on-lime">${ICONS.error}<span>${escapeHtml(t("ready.comingError"))}</span></p>` : ""}<button class="coming" type="button" data-action="coming"${s.sending ? " disabled" : ""}>${escapeHtml(t("ready.coming"))}</button>`;
  const number = t("order.number", { number: o.number });
  // "Nr. 034" is wider than "#034": set smaller, it stays on one line and the button stays in place
  const numberClass = number.length > 6 ? "ready-number long" : "ready-number";
  return `<div class="screen ready">
${top(ctx, muteButton(ctx))}
${reconnectBanner(ctx)}${soundBanner(ctx)}
<div class="body center">
<span class="check-circle" aria-hidden="true">${ICONS.check}</span>
${heading(t("ready.title"), "ready-title")}
<div class="${numberClass}">${escapeHtml(number)}</div>
<p class="pickup">${ICONS.pin}<span>${escapeHtml(ctx.branch.pickupText)}</span></p>
</div>
<div class="foot">${action}</div>
</div>`;
}

/** A link that leaves the page: new tab, and the order's address never goes with it. */
const outLink = (t: Translate, href: string, cls: string, inner: string, action = "") =>
  `<a class="${cls}"${action ? ` data-action="${action}"` : ""} href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${inner}<span class="sr-only"> ${escapeHtml(t("thanks.newTab"))}</span></a>`;

const SOCIAL: readonly { kind: LinkKind; icon: keyof typeof ICONS; name: string | null }[] = [
  { kind: "instagram", icon: "instagram", name: "Instagram" },
  { kind: "facebook", icon: "facebook", name: "Facebook" },
  { kind: "tiktok", icon: "tiktok", name: "TikTok" },
  // Brand names stay as they are; "Website" is translated
  { kind: "website", icon: "web", name: null },
];

function socialRow(ctx: RenderContext) {
  const { t } = ctx;
  const links = ctx.branch.links ?? {};
  const tiles = SOCIAL.flatMap(({ kind, icon, name }) => {
    const href = safeLinkUrl(links[kind]);
    if (!href) return [];
    const label = escapeHtml(name ?? t("thanks.website"));
    return [`<li>${outLink(t, href, "tile", `${ICONS[icon]}<span>${label}</span>`)}</li>`];
  });
  if (tiles.length === 0) return "";
  return `<p class="follow" id="follow">${escapeHtml(t("thanks.follow", { name: ctx.branch.name }))}</p><ul class="social" aria-labelledby="follow">${tiles.join("")}</ul>`;
}

/**
 * Private 1-5 stars, only when there is no Google review link: asking for stars and then
 * sending only happy customers to Google is "review gating", which Google forbids.
 */
function stars(ctx: RenderContext, o: OrderView) {
  const { t } = ctx;
  const value = o.rating ?? 0;
  const state = ctx.rating ?? "idle";
  const inputs = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<label class="${n <= value ? "on" : ""}"><input type="radio" name="rating" value="${n}"${n === value ? " checked" : ""}>${ICONS.star}<span class="sr-only">${escapeHtml(t("thanks.star", { count: n }))}</span></label>`,
    )
    .join("");
  const status =
    state === "error"
      ? `<p class="error" role="alert">${ICONS.error}<span>${escapeHtml(t("thanks.rateError"))}</span></p>`
      : state === "saved" || (state === "idle" && value > 0)
        ? `<p class="saved">${escapeHtml(t("thanks.rated", { name: ctx.branch.name }))}</p>`
        : `<p class="scale" aria-hidden="true"><span>${escapeHtml(t("thanks.scaleLow"))}</span><span>${escapeHtml(t("thanks.scaleHigh"))}</span></p>`;
  return `<fieldset class="stars"><legend>${escapeHtml(t("thanks.rateTitle"))}</legend><div class="row">${inputs}</div>${status}</fieldset>`;
}

/** After collecting, one question: a Google review, or the private stars. "Not now" is as easy. */
function thanks(ctx: RenderContext, o: OrderView): string {
  const { t } = ctx;
  const review = safeLinkUrl(ctx.branch.links?.review);
  const later = `<button class="link quiet" type="button" data-action="later">${escapeHtml(t(ctx.rating === "saved" ? "web.done" : "web.later"))}</button>`;
  if (review) {
    const button = outLink(
      t,
      review,
      "primary",
      `${ICONS.star}<span>${escapeHtml(t("thanks.reviewAction"))}</span>`,
      "review",
    );
    return `<section class="thanks" aria-labelledby="thanks-title"><h2 id="thanks-title">${escapeHtml(t("thanks.reviewTitle"))}</h2><p>${escapeHtml(t("thanks.reviewBody", { name: ctx.branch.name }))}</p>${button}${later}</section>`;
  }
  return `<section class="thanks">${stars(ctx, o)}${later}</section>`;
}

function collectedScreen(ctx: RenderContext, o: OrderView) {
  const { t } = ctx;
  return `<div class="screen past">
<div class="photo" aria-hidden="true"></div>
${top(ctx, "")}
<div class="body">
<p class="got"><i aria-hidden="true">${ICONS.tick}</i>${escapeHtml(t("web.got", { number: o.number }))}</p>
${heading(t("collected.subtitle"), "end-title")}
${thanks(ctx, o)}
${otherOrders(ctx)}
</div>
</div>`;
}

/** The end of the visit: nothing left to answer. */
function afterScreen(ctx: RenderContext) {
  const { t } = ctx;
  const next = ctx.others?.length
    ? mainButton("home", t("web.backToOrders"))
    : `<p class="live">${escapeHtml(t("web.close"))}</p>${poweredBy(t)}`;
  return `<div class="screen past after">
<div class="photo" aria-hidden="true"></div>
${top(ctx, "")}
<div class="body">
<div>${heading(t("web.thanks"), "end-title")}<p class="lede">${escapeHtml(t("web.soon"))}</p></div>
${socialRow(ctx)}
</div>
<div class="foot">${next}</div>
</div>`;
}

const onlyNumber = (o: OtherOrder) =>
  `<b class="${o.status === "READY" ? "on" : o.status === "CANCELLED" ? "off" : ""}">${escapeHtml(o.number)}</b>`;

/** One line at the end of an order: the others, the ready ones in lime. */
function otherOrders(ctx: RenderContext) {
  if (!ctx.others?.length) return "";
  return `<button class="others" type="button" data-action="home"><span>${escapeHtml(ctx.t("web.others"))}</span>${ctx.others.slice(0, 3).map(onlyNumber).join(" ")}${ICONS.go}</button>`;
}

/** Several orders: what is ready is big and first, the rest is one short line each. */
function ordersScreen(ctx: RenderContext) {
  const { t } = ctx;
  const all = ctx.others ?? [];
  const open = (o: OtherOrder, cls: string, inner: string) =>
    `<li><button class="${cls}" type="button" data-action="open" data-number="${escapeHtml(o.number)}">${inner}</button></li>`;
  const group = (
    title: string,
    cls: string,
    orders: OtherOrder[],
    item: (o: OtherOrder) => string,
  ) =>
    orders.length
      ? `<section class="group"><h2>${escapeHtml(title)} <span>${orders.length}</span></h2><ul class="${cls}">${orders.map(item).join("")}</ul></section>`
      : "";
  const ready = all.filter((o) => o.status === "READY");
  const rest = all.filter((o) => o.status !== "READY");
  return `<div class="screen">
${top({ ...ctx, others: [] }, muteButton(ctx))}
${soundBanner(ctx)}
<div class="body list">
${heading(t("web.orders"), "title")}
${group(t("web.ready"), "ready-tiles", ready, (o) =>
  open(
    o,
    "ready-tile",
    `<strong>${escapeHtml(o.number)}</strong><span>${escapeHtml(t(o.acknowledged ? "app.status.onTheWay" : "app.status.ready"))}${ICONS.go}</span>`,
  ),
)}
${group(t("web.waiting"), "rows", rest, (o) =>
  open(
    o,
    "line",
    `<strong>${escapeHtml(o.number)}</strong>${o.status === "CANCELLED" ? `<em>${escapeHtml(t("web.cancelled"))}</em>` : ""}${ICONS.go}`,
  ),
)}
</div>
<div class="foot">${mainButton("add", t("web.add"))}</div>
</div>`;
}

const KNOWN_REASONS = new Set(["out_of_stock", "kitchen_closed", "order_problem"]);

function cancelledScreen(ctx: RenderContext, o: OrderView) {
  const { t } = ctx;
  // "other" (or anything unknown) shows no reason box at all: never free text
  const reason =
    o.cancelReason && KNOWN_REASONS.has(o.cancelReason)
      ? `<div class="reason"><small>${escapeHtml(t("cancelled.reasonLabel"))}</small><b>${escapeHtml(t(`cancelled.reasons.${o.cancelReason}`))}</b></div>`
      : "";
  return `<div class="screen">
${top(ctx, "")}
<div class="body end">
<span class="badge" aria-hidden="true">${ICONS.cross}</span>
<div>${heading(t("cancelled.title", { number: o.number }), "end-title")}<p class="lede">${escapeHtml(t("cancelled.lede"))}</p></div>
${reason}
</div>
<div class="foot">${otherOrders(ctx)}${poweredBy(t)}</div>
</div>`;
}

function expiredScreen(ctx: RenderContext, o: OrderView) {
  const { t } = ctx;
  return `<div class="screen">
${top(ctx, "")}
<div class="body end">
<span class="badge" aria-hidden="true">${ICONS.clock}</span>
<div>${heading(t("expired.title", { number: o.number }), "end-title")}<p class="lede">${escapeHtml(t("expired.lede"))}</p></div>
</div>
<div class="foot">${otherOrders(ctx)}${poweredBy(t)}</div>
</div>`;
}

export function renderScreen(screen: Screen, ctx: RenderContext): string {
  switch (screen.kind) {
    case "connect":
      return connectScreen(ctx, screen);
    case "loading":
      return loadingScreen(ctx);
    case "confirm":
      return confirmScreen(ctx, screen);
    case "pick":
      return pickScreen(ctx, screen);
    case "early":
      return earlyScreen(ctx, screen);
    case "show":
      return showScreen(ctx, screen);
    case "place":
      return placeScreen(ctx, screen);
    case "share":
      return shareScreen(ctx, screen);
    case "orders":
      return ordersScreen(ctx);
    case "after":
      return afterScreen(ctx);
    case "order": {
      const o = screen.order;
      switch (screenKey(screen)) {
        case "preparing":
          return preparingScreen(ctx, o, false);
        case "recalled":
          return preparingScreen(ctx, o, true);
        case "ready":
        case "onTheWay":
          return readyScreen(ctx, screen);
        case "collected":
          return collectedScreen(ctx, o);
        case "cancelled":
          return cancelledScreen(ctx, o);
        default:
          return expiredScreen(ctx, o);
      }
    }
  }
}

/** Shown when the code on the stand leads nowhere, or the page could not load. */
export function renderNotFound(
  t: Translate,
  kind: "notFound" | "unavailable" = "notFound",
): string {
  return `<div class="screen">
<div class="top"></div>
<div class="body end">
<span class="badge" aria-hidden="true">${ICONS.cross}</span>
<div>${heading(t(`${kind}.title`), "end-title")}<p class="lede">${escapeHtml(t(`${kind}.lede`))}</p></div>
</div>
<div class="foot">${poweredBy(t)}</div>
</div>`;
}

/** The document title for a screen. */
export function screenTitle(screen: Screen, t: Translate, branch: BranchInfo): string {
  const page =
    screen.kind === "order" || screen.kind === "share"
      ? t("titles.order", { number: screen.order.number })
      : t(screen.kind === "orders" ? "web.orders" : "titles.connect");
  return `${page} · ${branch.name}`;
}
