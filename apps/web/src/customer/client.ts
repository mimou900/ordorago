// The customer page in the browser: connect, live updates, recovery after the phone wakes
// (CLAUDE.md rule 9: refetch the status first, then reconnect the stream), the READY moment
// (docs/ux.md §8: one takeover; decision 35: pager beeps and a vibration that repeat until
// "I'm coming"), a status check whenever the stream can't be trusted (decision 35) and the
// mute button. No framework: the page must stay under 100 KB of JavaScript. Screens come
// from view.ts.
//
// Inlined by scripts/build-customer-client.mjs: imports only ./view.ts and ./keyboard.ts.
import { keepTypingInSight } from "./keyboard.ts";
import {
  createTranslate,
  isFinal,
  queueText,
  renderScreen,
  screenKey,
  screenTitle,
  WAIT_CYCLE_MS,
  type AlertState,
  type BranchInfo,
  type ConnectError,
  type LanguageLink,
  type Messages,
  type OrderView,
  type RatingState,
  type Screen,
  type ScreenKey,
} from "./view.ts";

export interface PageConfig {
  apiUrl: string;
  locale: string;
  branch: BranchInfo;
  languages: LanguageLink[];
  messages: Messages;
  /** The server's public VAPID key for web push (Task 15); null when push is off. */
  pushKey?: string | null;
}

type Permission = "default" | "granted" | "denied";

/** Sent once to be compared with the restaurant's place; kept nowhere. */
export interface Here {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Web push in this browser (Task 15). Null where it can't work (iPhone Safari in a tab). */
export interface PushBridge {
  permission(): Permission;
  /** Shows the browser's "Allow notifications?" prompt; only works right after a tap. */
  ask(): Promise<Permission>;
  /** Registers the service worker, tells it this order, and subscribes with the server key. */
  subscribe(
    publicKey: string,
    order: { code: string; token: string; at: number },
  ): Promise<unknown>;
  /** Tells the service worker this phone no longer follows this order. */
  forget(code: string, token: string): void;
}

export interface Chime {
  /**
   * Called on every tap: browsers only allow sound after one. Settles once the sound is
   * awake (or could not be woken).
   */
  unlock(): void | Promise<void>;
  play(): void;
  /** Two short beeps: what a touch gives back, so they know the phone will be heard. */
  sample(): void;
  /**
   * True when sound was on but the phone has stopped it (iOS after a lock), so nothing
   * rings until the next tap. False before the first tap.
   */
  asleep(): boolean;
  /** The page was hidden (lock, app switch): on iPhone its sound can no longer be trusted. */
  pageHidden(): void;
}

/** Everything the page touches in the browser, so tests can stand in for it. */
export interface Env {
  fetch: typeof fetch;
  EventSource: new (url: string) => EventSource;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  chime: Chime;
  vibrate: (pattern: number[]) => void;
  reducedMotion: () => boolean;
  push?: PushBridge | null;
  /**
   * Keeps the screen on (Task 16, pager mode). Resolves to a function that lets it sleep
   * again, or null where the phone can't (no Wake Lock, Low Power Mode, page hidden).
   */
  keepAwake?: (() => Promise<(() => void) | null>) | null;
  /** The ticket from an order QR screen's code (`?s=`), if this page was opened by one. */
  ticket?: string | null;
  /** The number on a numbered paper ticket (`?n=`): each ticket has its own code. */
  number?: string | null;
  /** Where the phone is (decision 72), asked only by a restaurant that needs it. */
  place?: {
    /** Allowed before: no question comes up. */
    granted(): Promise<boolean>;
    /** `again`: the last answer was no good, so not one the phone still remembers. */
    here(again: boolean): Promise<Here>;
  } | null;
  /** Sends a link: the phone's own share sheet, else copied. False when neither works. */
  shareLink?(url: string, title: string): Promise<boolean>;
  /** Takes the ticket out of the address once it is settled. */
  dropTicket?(): void;
}

/** How long a saved order is resumed: data is minimal and kept a day at most (rule 4). */
const KEEP_MS = 24 * 60 * 60 * 1000;
/** "Reconnecting…" shows only if the server has not answered within this (customer-states 6). */
const RECONNECTING_AFTER_MS = 2_000;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** docs/ux.md §8: pager-style, buzz-buzz … buzz. */
const READY_VIBRATION = [200, 100, 200, 400, 500];
/** What a first touch gives back: short, nothing like READY. */
const TOUCH_BUZZ_MS = 80;
/** Decision 35: the READY alarm repeats, like a pager, until "I'm coming" or mute. */
const ALARM_EVERY_MS = 3_000;
/** The server sends a snapshot at once: nothing after this means the stream is held back. */
const FIRST_EVENT_WAIT_MS = 6_000;
/** The server pings every 25 s: silence this long means the stream is stuck. */
const STALE_AFTER_MS = 40_000;
/** While the stream can't be trusted, the page checks the status itself this often. */
const CHECK_EVERY_MS = 5_000;
/** After a refused or failed check (e.g. 429 on a crowded shared network), wait longer. */
const CHECK_AFTER_FAILURE_MS = 15_000;

/** An order staff are about to add opens on its own: asked this often (decision 63). */
const SCAN_CHECK_MS = 3_000;
/** After about 20 seconds without an order: typing its number becomes the main button. */
const EARLY_LONG_ANSWERS = 7;
const SCAN_ID = /^[a-z2-9]{12}$/;
/** Scan first (decision 91): the phone's key while it waits at the counter. */
const ARRIVAL_KEY = TOKEN;

/** Waits between tries to open a scanned order when the network fails. */
const TICKET_RETRY_MS = [1_000, 2_000];

const storageKey = (code: string) => `ordorago:order:${code}`;
/** The other orders at the same counter: only their tokens, kept no longer than the first. */
const arrivalKey = (code: string) => `ordorago:arrival:${code}`;
const othersKey = (code: string) => `ordorago:others:${code}`;
/** More than any table orders; the oldest one goes. */
const MAX_OTHERS = 9;
/** Staff can take a Collected back this long (rule 12): until then it is only hidden. */
const TAKE_BACK_MS = 2 * 60 * 1000;
/** The other orders have their own streams; one that went quiet is asked for this often. */
const OTHERS_CHECK_MS = 6_000;
/** A stream that has not said anything yet: checked sooner, as it may be held back. */
const OTHERS_SILENT_MS = 12_000;
/** The stars' thank-you is read before the last screen comes. */
const RATED_PAUSE_MS = 900;
const MUTE_KEY = "ordorago:muted";
/** A chosen star is sent after this pause, so moving through stars with arrow keys sends one. */
const RATING_DEBOUNCE_MS = 400;

export function readSavedToken(env: Pick<Env, "storage" | "now">, code: string): string | null {
  try {
    const raw = env.storage?.getItem(storageKey(code));
    if (!raw) return null;
    const saved = JSON.parse(raw) as { token?: unknown; at?: unknown };
    if (typeof saved.token !== "string" || !TOKEN.test(saved.token)) return null;
    if (typeof saved.at !== "number" || env.now() - saved.at > KEEP_MS) return null;
    return saved.token;
  } catch {
    return null;
  }
}

/** Scan first: `token` once the counter accepted it, `told` when staff know it can ring. */
interface Arrival {
  key: string;
  at: number;
  token: string | null;
  told: boolean;
}

/** An order this phone follows that is not on the screen now. */
interface Other {
  token: string;
  at: number;
  /** Null until the server has answered. */
  order: OrderView | null;
  alertsOn: boolean;
  pushFailed: boolean;
  source: EventSource | null;
  /** Its stream has delivered something since it was opened. */
  live: boolean;
  heard: number;
  /** When it was seen collected: hidden, and dropped once it can't come back. */
  over: number | null;
}

const aside = (token: string, at: number, more: Partial<Other> = {}): Other => ({
  token,
  at,
  order: null,
  alertsOn: false,
  pushFailed: false,
  source: null,
  live: false,
  heard: 0,
  over: null,
  ...more,
});

function readOthers(env: Pick<Env, "storage" | "now">, code: string): Other[] {
  try {
    const saved = JSON.parse(env.storage?.getItem(othersKey(code)) ?? "[]") as unknown;
    if (!Array.isArray(saved)) return [];
    return (saved as Record<string, unknown>[]).flatMap(({ token, at, over }) =>
      typeof token === "string" &&
      TOKEN.test(token) &&
      typeof at === "number" &&
      env.now() - at <= KEEP_MS
        ? [aside(token, at, { over: typeof over === "number" ? over : null })]
        : [],
    );
  } catch {
    return [];
  }
}

export function startCustomerPage(root: HTMLElement, config: PageConfig, env: Env) {
  const doc = root.ownerDocument;
  const t = createTranslate(config.locale, config.messages);
  /** What colours the browser's own bars, light and dark, and the shop's colour in them. */
  const bars = [...doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  const shopColours = bars.map((meta) => meta.content);
  const { branch } = config;
  const api = config.apiUrl.replace(/\/$/, "");

  let screen: Screen = { kind: "loading" };
  let token: string | null = readSavedToken(env, branch.code);
  /** What the server last said about the order on the screen. */
  let latest: OrderView | null = null;
  /** The other orders at this counter, newest first. */
  let others: Other[] = readOthers(env, branch.code);
  let othersTimer: number | null = null;
  /** The next READY screen is news from another order: it rings, whatever was on screen. */
  let ringNext = false;
  /** The last thing that touched the page was a finger, not a key. */
  let touched = false;
  let stream: EventSource | null = null;
  let lastUpdate: number | null = null;
  let reconnecting = false;
  let reconnectTimer: number | null = null;
  let openingTicket = false;
  let muted = safeGet(MUTE_KEY) === "1";
  // Task 16: the alert card. Push confirmed by the server, push failed, and pager mode
  let alertsOn = false;
  let pushFailed = false;
  let pagerOn = false;
  /** "Tap anywhere to turn sound back on" is on screen. */
  let hintShown = false;
  let releaseScreen: (() => void) | null = null;
  /** Set by a tap that changes the card, so only that change animates (one moment). */
  let animateCard = false;
  /** Fires when the stream has said nothing for too long (first event, then pings). */
  let watchdog: number | null = null;
  /** Set while the page checks the status itself because the stream can't be trusted. */
  let checkTimer: number | null = null;
  let checking = false;
  let checkGeneration = 0;
  let alarmTimer: number | null = null;
  /** The scan of the one printed code, until its order is confirmed. */
  let scan: string | null = null;
  let scanTimer: number | null = null;
  let scanGeneration = 0;
  let earlyAnswers = 0;
  /** The last scan of this page: a number typed later goes through it (decision 72). */
  let lastScan: string | null = null;
  /** The order that opened without a question, and its scan: "Not my number" gives it back. */
  let opened: { scan: string; token: string } | null = token ? savedScan(token) : null;
  let givingBack = false;
  /** This phone's place at a counter where people scan first, then its order until it is ready. */
  let arrival: Arrival | null = readArrival();
  /** Somebody touched this page: from then on the browser lets it ring. */
  let touchedOnce = false;
  /** A real tap, even if this phone's sound can't start (a call, no speaker): alerts still can. */
  let pressed = false;
  /** This page subscribed the phone to this order already. */
  let renewed: string | null = null;
  /** Typed, and not added by the counter yet. */
  let wanted: string | null = null;
  // The private star rating on the collected screen (no Google review link set)
  let rating: RatingState = "idle";
  /** The star the customer chose here, kept if the server's view does not have it yet. */
  let chosenRating: number | null = null;
  let ratingTimer: number | null = null;
  let ratingGeneration = 0;

  function clear(timer: number | null) {
    if (timer !== null) env.clearTimeout(timer);
    return null;
  }

  function safeGet(key: string) {
    try {
      return env.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  function safeSet(key: string, value: string | null) {
    try {
      if (value === null) env.storage?.removeItem(key);
      else env.storage?.setItem(key, value);
    } catch {
      // Private mode or full storage: the page still works, it just won't resume
    }
  }

  const announcer = (politeness: "polite" | "assertive") =>
    doc.getElementById(`announce-${politeness}`);
  function announce(text: string, politeness: "polite" | "assertive") {
    const region = announcer(politeness);
    if (!region || !text) return;
    // Clearing first makes screen readers read the same words again if they repeat
    region.textContent = "";
    env.setTimeout(() => {
      region.textContent = text;
    }, 50);
  }

  function timeLabel(at: number) {
    return new Intl.DateTimeFormat(config.locale, { hour: "2-digit", minute: "2-digit" }).format(
      at,
    );
  }

  /** Sound the phone stopped while the order can still ring: the page asks for a tap. */
  function soundAsleep() {
    const open =
      screen.kind === "order" &&
      (screen.order.status === "WAITING" || screen.order.status === "READY");
    hintShown = (open || screen.kind === "orders") && !muted && env.chime.asleep();
    return hintShown;
  }

  /** The READY screen's own colour, read from it: that colour is written in one place only. */
  const readyColour = () => {
    const ready = root.querySelector(".screen.ready");
    return ready ? getComputedStyle(ready).backgroundColor : "";
  };

  function render() {
    const hadFocus = root.contains(doc.activeElement) && doc.activeElement !== root;
    const langs = root.querySelector<HTMLDetailsElement>(".langs");
    const choosing = langs?.open === true;
    const inLangs = langs?.contains(doc.activeElement) === true;
    root.innerHTML = renderScreen(screen, {
      t,
      branch,
      languages: config.languages,
      muted,
      reconnectingSince: reconnecting && lastUpdate !== null ? timeLabel(lastUpdate) : null,
      alerts: alertState(),
      soundAsleep: soundAsleep(),
      mayBeWrong: opened !== null && opened.token === token,
      accepted: arrival !== null && arrival.token === token,
      untouched: !touchedOnce && !pressed,
      rating,
      others: shownOthers().map((o) => o.order),
    });
    // innerHTML draws the shop anew: start it where the old one was (WAIT_CYCLE_MS)
    root.style.setProperty("--wait-phase", `${-(env.now() % WAIT_CYCLE_MS)}ms`);
    doc.title = screenTitle(screen, t, branch);
    // Around the browser's own bars: the shop's colour, and lime with the READY screen
    const ready = root.querySelector(".screen.ready") !== null;
    for (const [i, meta] of bars.entries())
      meta.content = ready ? readyColour() : (shopColours[i] ?? "");
    if (animateCard) {
      animateCard = false;
      cardIn();
    }
    // Somebody is choosing a language: news about the order must not close it under the finger
    const again = choosing ? root.querySelector<HTMLDetailsElement>(".langs") : null;
    if (again) again.open = true;
    // The element that had focus is gone: put it on the new screen's heading
    if (again && inLangs) again.querySelector("summary")?.focus();
    else if (hadFocus) (root.querySelector("[data-focus]") as HTMLElement | null)?.focus();
  }

  // ------------------------------------------------------------ state changes

  function show(next: Screen) {
    const before = screenKey(screen);
    const previousOrder = screen.kind === "order" ? screen.order : null;
    screen = next;
    const after = screenKey(next);
    if (after !== "ready") stopAlarm();
    if (before === after) {
      render();
      // The queue moving is the only news on an unchanged screen
      if (
        next.kind === "order" &&
        previousOrder?.number === next.order.number &&
        after === "preparing"
      ) {
        const was = queueText(t, previousOrder);
        const now = queueText(t, next.order);
        if (now && now !== was) announce(now, "polite");
      }
      return;
    }
    moment(before, after);
  }

  /** One moment per change (docs/ux.md §8), then stillness. */
  function moment(before: ScreenKey, after: ScreenKey) {
    const order = screen.kind === "order" ? screen.order : null;
    const live =
      ringNext ||
      before === "preparing" ||
      before === "recalled" ||
      before === "confirm" ||
      before === "show" ||
      before === "again" ||
      before === "share";
    ringNext = false;
    if (after === "ready" && order) {
      announce(`${t("ready.title")} ${t("order.number", { number: order.number })}`, "assertive");
      if (live) {
        startAlarm();
        takeover(() => {
          render();
          // The number lands once, at this moment only (motion token "bounce")
          root.querySelector(".ready-number")?.classList.add("land");
        });
        return;
      }
    } else if (after === "recalled" && before !== "loading") {
      announce(`${t("web.recalled.title")}. ${t("web.recalled.body")}`, "polite");
      render();
      fadeIn();
      return;
    } else if (after === "show" && screen.kind === "show") {
      announce(`${screen.number}. ${t("web.show.title")}`, "polite");
    } else if (after === "preparing" && before === "show" && order) {
      announce(
        `${t("order.number", { number: order.number })}. ${t("preparing.status")}`,
        "assertive",
      );
    } else if (after === "cancelled" && order) {
      announce(t("cancelled.title", { number: order.number }), "assertive");
    } else if (after === "collected" && order) {
      announce(`${t("collected.title")} ${t("collected.subtitle")}`, "polite");
      render();
      // The invitation rises in once, at this moment only (CSS skips it with reduced motion)
      root.querySelector(".thanks")?.classList.add("rise");
      return;
    }
    render();
  }

  /** Pager beeps and a vibration now and every few seconds, until the READY screen ends. */
  function startAlarm() {
    stopAlarm();
    const ring = () => {
      if (!muted) env.chime.play();
      env.vibrate(READY_VIBRATION);
      alarmTimer = env.setTimeout(ring, ALARM_EVERY_MS);
    };
    ring();
  }

  function stopAlarm() {
    alarmTimer = clear(alarmTimer);
  }

  /** READY: a lime circle grows from the middle and becomes the READY screen. */
  function takeover(then: () => void) {
    if (env.reducedMotion() || typeof root.animate !== "function") {
      then();
      return;
    }
    const circle = doc.createElement("div");
    circle.className = "takeover";
    circle.setAttribute("aria-hidden", "true");
    doc.body.appendChild(circle);
    const animation = circle.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.02)", opacity: 1 },
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
      ],
      { duration: 450, easing: "ease-out", fill: "forwards" },
    );
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      then();
      circle.remove();
    };
    animation.onfinish = finish;
    // Never leave the page under the circle (a background tab may not run the animation)
    env.setTimeout(finish, 700);
  }

  function fadeIn() {
    if (env.reducedMotion() || typeof root.animate !== "function") return;
    root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: "ease-in-out" });
  }

  function apply(incoming: OrderView) {
    const order =
      incoming.rating == null && chosenRating !== null
        ? { ...incoming, rating: chosenRating }
        : incoming;
    if (arrival?.token && arrival.token === token) {
      if (order.status === "CANCELLED") {
        // Taken back by the counter a moment after accepting it, or really cancelled
        void backAtCounter(order);
        return;
      }
      if (order.status !== "WAITING") keepArrival(null);
    }
    const unchanged = latest?.status === order.status;
    latest = order;
    lastUpdate = env.now();
    setReconnecting(false);
    // They are done with it, and it still is
    if (screen.kind === "after" && order.status === "COLLECTED") return;
    // So does the question about one more order, until there is news
    if (screen.kind === "again" && unchanged) return;
    // The friend's code stays up while the order is still being prepared
    if (screen.kind === "share" && order.status === "WAITING") {
      screen = { ...screen, order };
      return;
    }
    const sameOrder =
      screen.kind === "order" && screen.order.number === order.number ? screen : null;
    const wasRinging = screenKey(screen) === "ready";
    show({ kind: "order", order, comingError: false, sending: sameOrder?.sending ?? false });
    if (isFinal(order)) closeStream();
    // The order is done with: the screen may sleep again
    if ((isFinal(order) || order.status === "COLLECTED") && shownOthers().length === 0) {
      pagerOn = false;
      letScreenSleep();
    }
    // Taken back or collected; "I'm coming" answers the others itself
    if (wasRinging && !order.acknowledged) nextCall();
    else if (wasRinging && order.status !== "READY") nextCall();
  }

  function setReconnecting(value: boolean) {
    if (reconnectTimer !== null) {
      env.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (reconnecting === value) return;
    reconnecting = value;
    if (screen.kind === "order") render();
  }

  /** Shows "Reconnecting…" only if nothing answers within 2 seconds. */
  function reconnectingSoon() {
    if (reconnectTimer !== null || reconnecting) return;
    reconnectTimer = env.setTimeout(() => {
      reconnectTimer = null;
      reconnecting = true;
      if (screen.kind === "order") render();
    }, RECONNECTING_AFTER_MS);
  }

  // ------------------------------------------------------------ server

  // ------------------------------------------------------------ alert card (Task 16)

  /** One option on the card, chosen by what this phone can do right now. */
  function alertState(): AlertState {
    if (pagerOn) return "pagerOn";
    if (alertsOn) return "alertsOn";
    if (!env.push || !config.pushKey || pushFailed) return "offerPager";
    const permission = permissionNow();
    if (permission === "granted") return "none"; // subscribing: the card follows the answer
    return permission === "default" ? "offerPush" : "offerPager";
  }

  /** The card's state changed after a tap: it settles in (motion "micro", opacity only
   * with reduced motion). Live updates re-render without it. */
  function cardIn() {
    const card = root.querySelector(".card.alert") as HTMLElement | null;
    if (!card || typeof card.animate !== "function") return;
    const reduce = env.reducedMotion();
    card.animate(
      reduce
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "translateY(4px)" },
            { opacity: 1, transform: "none" },
          ],
      { duration: 150, easing: "ease-out" },
    );
  }

  function changeCard() {
    animateCard = true;
    if (screen.kind === "order") render();
  }

  /** Pager mode: keep the screen on so the page can ring; asks again when the page returns. */
  async function holdScreen() {
    if (!pagerOn || releaseScreen || !env.keepAwake) return;
    try {
      const release = await env.keepAwake();
      if (!release) return;
      if (pagerOn) releaseScreen = release;
      else release();
    } catch {
      // The phone said no: pager mode still rings while the page is open
    }
  }

  function letScreenSleep() {
    const release = releaseScreen;
    releaseScreen = null;
    try {
      release?.();
    } catch {
      // already released by the system
    }
  }

  function startPager() {
    pagerOn = true;
    changeCard();
    void holdScreen();
  }

  function stopPager() {
    pagerOn = false;
    letScreenSleep();
    changeCard();
  }

  // ------------------------------------------------------------ web push (Task 15)

  function permissionNow(): Permission {
    try {
      return env.push?.permission() ?? "denied";
    } catch {
      return "denied";
    }
  }

  /** Starts the "Allow notifications?" prompt if it can help; resolves to the answer. */
  function askForAlerts(): Promise<Permission> {
    const push = env.push;
    if (!push || !config.pushKey) return Promise.resolve("denied");
    try {
      const now = push.permission();
      return now === "default" ? push.ask().catch(() => "denied" as const) : Promise.resolve(now);
    } catch {
      return Promise.resolve("denied");
    }
  }

  /** Once allowed, subscribes this phone to its order's alerts. Never breaks the page. */
  async function enableAlerts(permission: Promise<Permission>) {
    const push = env.push;
    const key = config.pushKey;
    if (!push || !key || !token || !followingOpenOrder()) return;
    const mine = token;
    // "Change number" while the phone was asking: that order gets no alerts
    const dropped = () => token !== mine && !others.some((o) => o.token === mine);
    const setFailed = () => {
      const other = others.find((o) => o.token === mine);
      if (other) other.pushFailed = true;
      else if (token === mine) pushFailed = true;
    };
    let changed = false;
    try {
      const answer = await permission;
      if (answer !== "granted") {
        // Refused: offer pager mode. Dismissed without an answer: offer alerts again
        if (answer === "denied") setFailed();
        changed = true;
        return;
      }
      if (dropped()) return;
      const at = others.find((o) => o.token === mine)?.at ?? savedAt();
      const subscription = await push.subscribe(key, { code: branch.code, token: mine, at });
      if (dropped()) {
        forgetAlerts(mine);
        return;
      }
      if (!subscription) throw new Error("no subscription");
      const res = await request(`/v1/public/orders/${mine}/subscriptions`, {
        method: "POST",
        body: JSON.stringify({ subscription, locale: config.locale }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const shelved = others.find((o) => o.token === mine);
      if (shelved) shelved.alertsOn = true;
      else if (token === mine) alertsOn = true;
      if (arrival?.token === mine) tellRings();
      changed = true;
    } catch {
      // No alerts on this phone: the page offers pager mode instead
      setFailed();
      changed = true;
    } finally {
      if (changed && token === mine && followingOpenOrder()) changeCard();
    }
  }

  function forget() {
    if (shownOthers().length === 0) {
      pagerOn = false;
      letScreenSleep();
    }
    if (token) {
      forgetAlerts(token);
      unsave(token);
    }
    letGo();
  }

  function forgetAlerts(gone: string) {
    try {
      env.push?.forget(branch.code, gone);
    } catch {
      // the service worker may not exist yet
    }
  }

  /** No order is on the screen any more. */
  function letGo() {
    closeStream();
    setReconnecting(false);
    // Another tab may keep its own order there by now
    if (savedEntry().token === token) safeSet(storageKey(branch.code), null);
    token = null;
    latest = null;
    alertsOn = false;
    pushFailed = false;
    rating = "idle";
    chosenRating = null;
    ratingGeneration += 1;
  }

  /** The order now on the screen. One another tab kept there meanwhile is put aside. */
  function saveCurrent(current: string, at: number) {
    const there = readSavedToken(env, branch.code);
    if (there && there !== current) save(there, savedAt());
    safeSet(
      storageKey(branch.code),
      JSON.stringify({
        token: current,
        at,
        ...(opened?.token === current ? { scan: opened.scan } : {}),
      }),
    );
  }

  // ------------------------------------------------------------ several orders at once

  type Known = Other & { order: OrderView };
  /** The ones with something still to come: ready first. */
  function shownOthers(): Known[] {
    const open = others.filter(
      (o): o is Known => o.order !== null && o.order.status !== "COLLECTED",
    );
    const ready = (o: Known) => o.order.status === "READY";
    return [...open.filter(ready), ...open.filter((o) => !ready(o))];
  }

  // Scanning again opens another tab with the same saved orders: each change is made to what
  // is saved now, so no tab writes over the orders of another
  function writeOthers(kept: { token: string; at: number; over: number | null }[]) {
    const small = kept.map(({ token, at, over }) => ({ token, at, over: over ?? undefined }));
    safeSet(othersKey(branch.code), small.length ? JSON.stringify(small) : null);
  }
  function save(kept: string, at: number, over: number | null = null) {
    const rest = readOthers(env, branch.code).filter((o) => o.token !== kept);
    writeOthers([{ token: kept, at, over }, ...rest]);
  }
  function unsave(gone: string) {
    writeOthers(readOthers(env, branch.code).filter((o) => o.token !== gone));
  }

  function drop(o: Other) {
    o.source?.close();
    o.source = null;
    others = others.filter((x) => x !== o);
    unsave(o.token);
  }

  /** Followed from now on without being on the screen. */
  function putAside(o: Other) {
    others = [o, ...others];
    save(o.token, o.at, o.over);
    for (const old of others.slice(MAX_OTHERS)) {
      forgetAlerts(old.token);
      drop(old);
    }
    listen(o);
    watchOthers();
  }

  /** Puts the order on the screen aside: it is still followed, and still rings. */
  function shelve() {
    if (!token) return;
    if (latest && isFinal(latest)) {
      forget();
      return;
    }
    const over = latest?.status === "COLLECTED" ? env.now() : null;
    const o = aside(token, savedAt(), { order: latest, alertsOn, pushFailed, over });
    letGo();
    putAside(o);
  }

  function openOther(o: Known) {
    stopScan();
    drop(o);
    shelve();
    ({ token, alertsOn, pushFailed } = o);
    saveCurrent(o.token, o.at);
    apply(o.order);
    if (followingOpenOrder()) openStream();
  }

  /** Their orders: the list, or the only one there is. */
  function home() {
    stopScan();
    wanted = null;
    if (!shownOthers().length && over()) {
      // Nothing else is open: a new order is only started by asking for it
      showEnd();
      return;
    }
    shelve();
    const open = shownOthers();
    if (open.length === 1) openOther(open[0] as Known);
    else if (open.length) show({ kind: "orders" });
    else void newVisit();
  }

  /** One more order, from any screen: they say yes first. */
  function askAgain() {
    const from = screen.kind;
    if (from === "order" || from === "orders" || from === "after") show({ kind: "again", from });
  }

  function notAgain() {
    if (screen.kind !== "again") return;
    const { from } = screen;
    if (from === "orders" || !latest) home();
    else if (from === "after") showEnd();
    else show({ kind: "order", order: latest, comingError: false, sending: false });
  }

  /** One more order at this counter; the ones before stay. */
  function addOrder() {
    shelve();
    lastScan = wanted = null;
    keepArrival(null);
    if (branch.scan) void startScan();
    else {
      connectForm();
      focusInput();
    }
  }

  function listen(o: Other) {
    o.source?.close();
    const source = new env.EventSource(`${api}/v1/public/orders/${o.token}/stream`);
    o.source = source;
    o.live = false;
    o.heard = env.now();
    source.addEventListener("order", (event) => {
      if (o.source !== source) return;
      o.live = true;
      try {
        otherChanged(o, JSON.parse((event as MessageEvent<string>).data) as OrderView);
      } catch {
        // A malformed event is ignored; the next check puts things right
      }
    });
    source.addEventListener("ping", () => {
      if (o.source !== source) return;
      o.live = true;
      o.heard = env.now();
    });
    source.addEventListener("end", () => source.close());
  }

  /** Decision 35 for the others too: a stream that says nothing is not trusted. */
  function watchOthers() {
    if (othersTimer !== null || others.length === 0) return;
    othersTimer = env.setTimeout(() => {
      othersTimer = null;
      const quiet = (o: Other) =>
        env.now() - o.heard > (o.live ? STALE_AFTER_MS : OTHERS_SILENT_MS) || tooLate(o);
      void checkOthers(others.filter(quiet), false).then(watchOthers);
    }, OTHERS_CHECK_MS);
  }

  /** Collected, and staff can't take it back any more. */
  const tooLate = (o: Other) => o.over !== null && env.now() - o.over > TAKE_BACK_MS;

  /** Asks for each now. `reopen`: after a lock, no stream from before is trusted. */
  async function checkOthers(which: readonly Other[] = others, reopen = true) {
    await Promise.all(
      which.map(async (o) => {
        // Gone from this phone
        if (tooLate(o)) {
          forgetAlerts(o.token);
          drop(o);
          return;
        }
        try {
          const res = await request(`/v1/public/orders/${o.token}`);
          if (!others.includes(o)) return;
          if (res.status === 404) {
            forgetAlerts(o.token);
            drop(o);
          }
          if (!res.ok) throw new Error(String(res.status));
          // A stream that never spoke is held back on the way: another would be too
          if (reopen || o.live || !o.source || o.source.readyState === 2) listen(o);
          otherChanged(o, (await res.json()) as OrderView);
        } catch {
          // No signal, or asked too often: the next check waits its turn
          o.heard = env.now();
        }
      }),
    );
  }

  function otherChanged(o: Other, order: OrderView) {
    if (!others.includes(o)) return;
    const was = o.order;
    o.order = order;
    o.heard = env.now();
    const known = o as Known;
    // The same order again (a second scan)
    const twice = token !== null && latest?.number === order.number;
    if (twice || order.status === "EXPIRED") {
      if (o.token !== token) forgetAlerts(o.token);
      drop(o);
    } else if (was?.status !== order.status) {
      const ringing = screenKey(screen) === "ready";
      // Collected is hidden at once, and kept until staff can no longer take it back
      const over = order.status === "COLLECTED" ? (o.over ?? env.now()) : null;
      if (over !== o.over) save(o.token, o.at, over);
      o.over = over;
      if (order.status === "READY" && !order.acknowledged && !ringing) {
        // Found when the page opens: it is on the screen, without a sudden noise
        ringNext = was !== null;
        openOther(known);
        return;
      }
      // Bad news is never left in a list; a pickup gets its end screen when nothing else is open
      if (
        (order.status === "CANCELLED" && !ringing) ||
        (order.status === "COLLECTED" &&
          was &&
          (screen.kind === "orders" ||
            (screen.kind === "again" && !token && !shownOthers().length)))
      ) {
        openOther(known);
        return;
      }
    } else if (was?.acknowledged === order.acknowledged) return;
    if (screen.kind === "orders" && shownOthers().length === 0) home();
    else if (["orders", "order", "after"].includes(screen.kind)) render();
  }

  /** One walk to the counter answers every order that waits there. */
  async function comingForAll() {
    await Promise.all(
      calling().map(async (o) => {
        try {
          const res = await request(`/v1/public/orders/${o.token}/acknowledge`, { method: "POST" });
          const order = res.ok ? ((await res.json()) as OrderView) : null;
          // "On the way" only once the counter knows, and never over news that came meanwhile
          if (order && o.order.status === "READY") otherChanged(o, order);
        } catch {
          // It comes on the screen next, with its own button
        }
      }),
    );
    nextCall();
  }

  /** Ready, and nobody has said they are coming. */
  const calling = () =>
    shownOthers().filter((o) => o.order.status === "READY" && !o.order.acknowledged);

  /** An order that turned ready while another one was ringing gets its turn. */
  function nextCall() {
    const [next] = calling();
    if (!next || !token || screenKey(screen) === "ready") return;
    ringNext = true;
    openOther(next);
  }

  /** The end screen's question is answered or not wanted: thank you, and that was it. */
  function finish() {
    if (screen.kind !== "order" || screen.order.status !== "COLLECTED") return;
    if (savedEntry().token === token)
      safeSet(storageKey(branch.code), JSON.stringify({ token, at: savedAt(), done: true }));
    showEnd();
  }

  /**
   * The last page of an order. A refresh or another scan comes back to it (decision 95): a new
   * order starts only with "Order again" and a yes.
   */
  function showEnd() {
    if (latest?.status !== "COLLECTED") {
      // Cancelled or expired: its own screen says what happened
      if (latest) show({ kind: "order", order: latest, comingError: false, sending: false });
      return;
    }
    if (latest.rating) rating = "saved";
    show({ kind: "after" });
  }

  async function request(path: string, init?: RequestInit) {
    return env.fetch(`${api}${path}`, {
      ...init,
      headers: {
        "accept-language": config.locale,
        ...(init?.body ? { "content-type": "application/json" } : {}),
      },
    });
  }

  /** The status from the server. Returns false if the page should keep waiting. */
  async function refresh(): Promise<boolean> {
    const asked = token;
    if (!asked) return false;
    try {
      const res = await request(`/v1/public/orders/${asked}`);
      // Another order came on the screen meanwhile
      if (token !== asked) return false;
      if (res.status === 404) {
        // Deleted a day after it was over: a page left open keeps its last screen
        if (over()) return false;
        forget();
        if (shownOthers().length) home();
        else show({ kind: "connect", number: "", error: null, sending: false });
        return false;
      }
      if (!res.ok) throw new Error(String(res.status));
      const order = (await res.json()) as OrderView;
      if (token !== asked) return false;
      apply(order);
      return true;
    } catch {
      if (token === asked) reconnectingSoon();
      return false;
    }
  }

  /** Read through a function: `screen` changes while a request is in flight. */
  const followingOpenOrder = () => token !== null && latest !== null && !isFinal(latest);

  function closeStream() {
    stream?.close();
    stream = null;
    watchdog = clear(watchdog);
    stopChecking();
  }

  // Decision 35: the stream alone is never trusted. A stream that delivers nothing (held
  // back by a proxy on the phone's network path, or silently dead) is replaced by checking
  // the status every few seconds, until the stream proves itself again.
  function watch(ms: number, source: EventSource) {
    watchdog = clear(watchdog);
    watchdog = env.setTimeout(() => {
      watchdog = null;
      if (stream !== source || !followingOpenOrder()) return;
      if (ms === STALE_AFTER_MS) {
        // Silent for too long: start a fresh stream as well
        openStream();
      }
      startChecking();
    }, ms);
  }

  function delivered(source: EventSource) {
    if (stream !== source) return;
    stopChecking();
    watch(STALE_AFTER_MS, source);
  }

  function startChecking() {
    if (checking) return;
    checking = true;
    // A check still waiting for its answer when checking stops (phone locked mid-request)
    // must not carry on as a second loop: each loop knows its generation
    const generation = ++checkGeneration;
    const check = async () => {
      checkTimer = null;
      const ok = await refresh();
      if (generation !== checkGeneration || !followingOpenOrder()) return;
      // A refused or failed check (429, network) waits longer before the next one
      checkTimer = env.setTimeout(check, ok ? CHECK_EVERY_MS : CHECK_AFTER_FAILURE_MS);
    };
    void check();
  }

  function stopChecking() {
    checking = false;
    checkGeneration += 1;
    checkTimer = clear(checkTimer);
  }

  function openStream() {
    closeStream();
    if (!token || (latest && isFinal(latest))) return;
    const source = new env.EventSource(`${api}/v1/public/orders/${token}/stream`);
    stream = source;
    watch(FIRST_EVENT_WAIT_MS, source);
    source.addEventListener("order", (event) => {
      if (stream !== source) return;
      delivered(source);
      try {
        apply(JSON.parse((event as MessageEvent<string>).data) as OrderView);
      } catch {
        // A malformed event is ignored; the next one or a refetch puts things right
      }
    });
    source.addEventListener("ping", () => delivered(source));
    source.addEventListener("end", () => {
      if (stream === source) closeStream();
    });
    source.onopen = () => {
      if (stream === source) setReconnecting(false);
    };
    source.onerror = () => {
      if (stream !== source) return;
      if (source.readyState === 2) {
        // Closed for good (the order is finished: 204): show its final state
        closeStream();
        void refresh();
      } else {
        // The browser retries by itself; say so only if it takes a while
        reconnectingSoon();
      }
    };
  }

  /** Rule 9: after the phone wakes up, the status first, then the stream. */
  async function resume() {
    // A scanned order is on its way: don't bring back the one it replaces
    if (!token || openingTicket) return;
    closeStream();
    reconnectingSoon();
    await refresh();
    if (followingOpenOrder()) openStream();
  }

  /** From now on this phone follows this order. */
  function follow(answer: { token: string; order: OrderView; direct?: boolean }) {
    // The same check as a saved token: it goes into request paths
    if (typeof answer.token !== "string" || !TOKEN.test(answer.token)) throw new Error("token");
    opened = answer.direct && scan ? { scan, token: answer.token } : null;
    stopScan();
    const again = others.find(
      (o) => o.token === answer.token || o.order?.number === answer.order.number,
    );
    if (again) {
      if (again.token !== answer.token) forgetAlerts(again.token);
      drop(again);
    }
    // The one on the screen stays followed, unless it is this same order
    const same = token === answer.token || latest?.number === answer.order.number;
    if (!same && token && screenKey(screen) === "ready") {
      // An order is ringing: the new one waits its turn behind it
      putAside(aside(answer.token, env.now(), { order: answer.order }));
      env.dropTicket?.();
      render();
      return;
    }
    if (same && token && token !== answer.token) forgetAlerts(token);
    if (same) letGo();
    else shelve();
    token = answer.token;
    saveCurrent(token, env.now());
    // Settled, by scan or by typing: a reload follows this order, not an old code
    env.dropTicket?.();
    apply(answer.order);
    openStream();
  }

  // ------------------------------------------------------------ scan first (91)

  /** Tells the counter this phone will ring, so nobody has to call its number out. */
  function tellRings() {
    const at = arrival;
    if (!at || at.told) return;
    at.told = true;
    void request(`/v1/public/arrivals/${at.key}/rings`, { method: "POST" }).then(
      (res) => {
        if (!res.ok && res.status !== 410) at.told = false;
      },
      () => {
        at.told = false;
      },
    );
  }

  function showArrival(number: string) {
    const same = screen.kind === "show" && screen.number === number && screen.rings === touchedOnce;
    if (!same) show({ kind: "show", number, rings: touchedOnce });
    if (touchedOnce) tellRings();
    scanTimer = clear(scanTimer);
    scanTimer = env.setTimeout(() => void askArrival(), SCAN_CHECK_MS);
  }

  type ArrivalAnswer =
    { state: "show"; number: string } | { state: "following"; token: string; order: OrderView };

  /** What the counter did with this phone; "gone": it waited too long, null: no answer. */
  async function lookArrival(key: string): Promise<ArrivalAnswer | "gone" | null> {
    try {
      const res = await request(`/v1/public/arrivals/${key}`);
      if (res.status === 410) return "gone";
      return res.ok ? ((await res.json()) as ArrivalAnswer) : null;
    } catch {
      return null;
    }
  }

  async function askArrival() {
    const at = arrival;
    if (!at) return;
    stopScan();
    const generation = scanGeneration;
    const answer = await lookArrival(at.key);
    if (generation !== scanGeneration || arrival !== at) return;
    if (answer === null) {
      scanTimer = env.setTimeout(
        () => void askArrival(),
        screen.kind === "show" ? CHECK_AFTER_FAILURE_MS : SCAN_CHECK_MS,
      );
    } else if (answer === "gone") {
      keepArrival(null);
      await startScan();
    } else if (answer.state === "show") {
      showArrival(answer.number);
    } else {
      followAccepted(answer);
    }
  }

  /** The counter accepted this phone: its order from now on. */
  function followAccepted(answer: { token: string; order: OrderView }) {
    if (!arrival) return;
    // Said again even if it was before: an undo this page never saw made the counter forget it
    keepArrival({ ...arrival, token: answer.token, told: false });
    if (touchedOnce) tellRings();
    follow(answer);
    // Allowed before on this phone: nothing left to tap
    if (token === answer.token && permissionNow() === "granted") {
      renewed = token;
      void enableAlerts(Promise.resolve("granted"));
    }
  }

  /** The order was cancelled: by a slip at the counter their number is simply shown again. */
  async function backAtCounter(order: OrderView) {
    const at = arrival;
    if (!at) return;
    const answer = await lookArrival(at.key);
    if (arrival !== at || at.token !== token) return;
    if (answer === null) {
      // No answer is no "cancelled": this key is the only way back to a live order
      scanTimer = clear(scanTimer);
      scanTimer = env.setTimeout(() => void backAtCounter(order), CHECK_AFTER_FAILURE_MS);
      return;
    }
    if (answer !== "gone" && answer.state === "show") {
      forget();
      // Told again: the counter calls this number out until the page says it rings
      keepArrival({ ...at, token: null, told: false });
      showArrival(answer.number);
      return;
    }
    if (answer !== "gone" && answer.token !== at.token) {
      // Taken back and accepted again before this phone looked: a new order, a new token
      forget();
      keepArrival({ ...at, token: null, told: false });
      followAccepted(answer);
      return;
    }
    keepArrival(null);
    apply(order);
  }

  // ------------------------------------------------------------ the one printed code (63)

  type ScanAnswer =
    | { state: "show"; number: string; arrival: string }
    | { state: "order"; number: string }
    | { state: "pick"; numbers: string[] }
    | { state: "early" | "type" }
    | { state: "following"; token: string; order: OrderView; direct?: boolean };

  const connectForm = (error: ConnectError | null = null) =>
    show({ kind: "connect", number: "", error, sending: false });

  function stopScan() {
    scan = null;
    scanGeneration += 1;
    scanTimer = clear(scanTimer);
  }

  /** Something is typed: never take the form away under their fingers. */
  const typing = () =>
    screen.kind === "connect" &&
    ((root.querySelector("#number") as HTMLInputElement | null)?.value ?? "") !== "";

  function showScan(answer: ScanAnswer) {
    if (answer.state === "following") {
      follow(answer);
      // It opened by itself, and this phone allowed alerts before: nothing left to tap
      if (answer.direct && permissionNow() === "granted") {
        renewed = token;
        void enableAlerts(Promise.resolve("granted"));
      }
      return;
    }
    // Only the first answer to a scan can be this one (startScan)
    if (typing() || answer.state === "show") return;
    if (answer.state === "order") {
      const same = screen.kind === "confirm" && screen.number === answer.number;
      if (!same) show({ kind: "confirm", number: answer.number, sending: false });
    } else if (answer.state === "pick") {
      const same = screen.kind === "pick" && screen.numbers.join() === answer.numbers.join();
      if (!same) show({ kind: "pick", numbers: answer.numbers });
    } else if (answer.state === "early") {
      const early = { kind: "early", ...(wanted ? { number: wanted } : {}) } as const;
      if (screen.kind !== "early") {
        earlyAnswers = 0;
        show({ ...early, long: false });
      } else if (!screen.long && ++earlyAnswers >= EARLY_LONG_ANSWERS) {
        show({ ...early, long: true });
      }
    } else if (screen.kind !== "connect") connectForm();
  }

  /** The server's own word for a refusal. */
  const codeOf = async (res: Response) =>
    ((await res.json().catch(() => null)) as { code?: string } | null)?.code;

  async function scanRequest(path: string, body?: object): Promise<ScanAnswer | number | "paused"> {
    const res = await request(
      path,
      body || !scan
        ? { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) }
        : undefined,
    );
    if (res.ok) return (await res.json()) as ScanAnswer & { scan?: string };
    // Not a question about the place: asking again would never end
    if (res.status === 403 && (await codeOf(res)) === "restaurant_paused") return "paused";
    return res.status;
  }

  const askPlace = (problem: "denied" | "far" | null = null) =>
    show({ kind: "place", problem, sending: false });

  /** "I'm here": the phone's own question comes up now, after the reason for it. */
  async function shareHere() {
    const again = screen.kind === "place" && screen.problem !== null;
    if (screen.kind === "place") {
      if (screen.sending) return;
      show({ ...screen, sending: true });
    }
    const generation = scanGeneration;
    const here = await env.place?.here(again).catch(() => null);
    if (generation !== scanGeneration) return;
    if (here) await startScan(here);
    else askPlace("denied");
  }

  /** A fresh scan of the printed code: the server says which order it opens. */
  async function startScan(here?: Here) {
    stopScan();
    const generation = scanGeneration;
    if (branch.near && !here) {
      const granted = await env.place?.granted().catch(() => false);
      if (generation !== scanGeneration) return;
      if (!granted) {
        askPlace();
        return;
      }
      show({ kind: "loading" });
      await shareHere();
      return;
    }
    show({ kind: "loading" });
    let answer: (ScanAnswer & { scan?: string }) | number | "paused" = 0;
    for (const wait of [0, ...TICKET_RETRY_MS]) {
      if (wait) await new Promise<void>((resolve) => env.setTimeout(() => resolve(), wait));
      if (generation !== scanGeneration) return;
      answer = await scanRequest(
        `/v1/public/branches/${encodeURIComponent(branch.code)}/scan`,
        // Without a question where there is no doubt (decision 86)
        { direct: true, ...(here ? { here } : {}) },
      ).catch(() => 0);
      // 404: a server without the printed code; 429: this network asks too often
      if (typeof answer !== "number" || [403, 404, 429].includes(answer)) break;
    }
    if (generation !== scanGeneration) return;
    if (typeof answer === "object" && answer.state === "show" && ARRIVAL_KEY.test(answer.arrival)) {
      lastScan = wanted = null;
      keepArrival({ key: answer.arrival, at: env.now(), token: null, told: false });
      showArrival(answer.number);
      return;
    }
    if (answer === 403) {
      askPlace(here ? "far" : null);
      return;
    }
    if (typeof answer !== "object" || !SCAN_ID.test(answer.scan ?? "")) {
      connectForm(
        answer === 404
          ? null
          : answer === "paused"
            ? "paused"
            : answer === 429
              ? "rateLimited"
              : "generic",
      );
      return;
    }
    scan = lastScan = answer.scan ?? null;
    if (wanted) {
      await typeIntoScan(wanted);
      return;
    }
    // The scan is known now: an answer lost from here on is simply asked for again
    if (!(await askScan()) && screen.kind === "loading") connectForm("generic");
  }

  /**
   * A number the server only takes from a phone that scanned here: the counter has not added
   * it yet, or orders open only inside the restaurant (decision 72).
   */
  async function typeIntoScan(number: string) {
    wanted = number;
    scan = lastScan;
    show({ kind: "loading" });
    if (!scan) {
      await startScan();
      return;
    }
    const generation = ++scanGeneration;
    const answer = await scanRequest(`/v1/public/scans/${scan}`, {
      action: "type",
      number,
    }).catch(() => 0);
    if (generation !== scanGeneration) return;
    if (typeof answer === "object") {
      showScan(answer);
      checkScanSoon(SCAN_CHECK_MS);
      return;
    }
    if (answer === 410 || answer === 403) {
      // Scanned more than half an hour ago, or before the restaurant asked for the place
      lastScan = null;
      await startScan();
      return;
    }
    stopScan();
    const error =
      answer === "paused"
        ? "paused"
        : answer === 400
          ? "format"
          : answer === 429
            ? "rateLimited"
            : "generic";
    show({ kind: "connect", number, error, sending: false });
    focusInput();
  }

  /** Until it is confirmed: the order may be added, cancelled or taken meanwhile. */
  function checkScanSoon(ms: number) {
    scanTimer = clear(scanTimer);
    if (!scan) return;
    scanTimer = env.setTimeout(() => void askScan(), ms);
  }

  /** Asks, or answers (`body`), and shows what the server says now. */
  async function askScan(body?: object): Promise<boolean> {
    if (!scan) return false;
    const generation = ++scanGeneration;
    scanTimer = clear(scanTimer);
    const answer = await scanRequest(`/v1/public/scans/${scan}`, body).catch(() => 0);
    if (generation !== scanGeneration) return false;
    if (typeof answer === "object") {
      showScan(answer);
      checkScanSoon(SCAN_CHECK_MS);
      return true;
    }
    if (answer === 410) {
      // Waited half an hour: start again, unless they are typing the number
      if (typing()) stopScan();
      else await startScan();
      return true;
    }
    checkScanSoon(CHECK_AFTER_FAILURE_MS);
    return false;
  }

  /** "Not my number" about the order that opened by itself: the next one can have it again. */
  async function giveBack() {
    if (!opened || opened.token !== token || !latest || givingBack) return;
    const { scan: from, token: wrong } = opened;
    givingBack = true;
    const answer = await scanRequest(`/v1/public/scans/${from}`, {
      action: "no",
      number: latest.number,
    }).catch(() => 0);
    givingBack = false;
    // They went on to another order meanwhile
    if (token !== wrong) return;
    if (typeof answer === "object" && answer.state === "following") {
      // It is ready at this moment: it stays theirs, and rings
      opened = null;
      follow(answer);
      return;
    }
    if (typeof answer !== "object" && answer !== 410) {
      announce(t("connect.errors.generic"), "assertive");
      return;
    }
    opened = null;
    forget();
    if (typeof answer !== "object") {
      // Scanned too long ago to give it back: they type theirs
      connectForm();
      return;
    }
    scan = lastScan = from;
    showScan(answer);
    checkScanSoon(SCAN_CHECK_MS);
  }

  /** "Yes, 34 is mine. Alert me": the tap also lets the phone ring. */
  async function mine() {
    if (screen.kind !== "confirm" || screen.sending) return;
    const { number } = screen;
    const permission = askForAlerts();
    show({ kind: "confirm", number, sending: true });
    const answered = await askScan({ action: "yes", number });
    if (!answered && screen.kind === "confirm") {
      show({ kind: "confirm", number, sending: false });
      announce(t("connect.errors.generic"), "assertive");
      return;
    }
    if (!followingOpenOrder()) return;
    await enableAlerts(permission);
    // They asked to be alerted: where notifications can't work, the page itself rings
    if (followingOpenOrder() && alertState() === "offerPager") startPager();
  }

  async function shareOrder() {
    if (screen.kind !== "order" || !token) return;
    const { order } = screen;
    const asked = token;
    try {
      const res = await request(`/v1/public/orders/${token}/share`, { method: "POST" });
      const { ticket } = (await res.json()) as { ticket?: string };
      if (!res.ok || !ticket || !SCAN_ID.test(ticket)) throw new Error(String(res.status));
      if (screen.kind === "order" && token === asked) show({ kind: "share", order, ticket });
    } catch {
      announce(t("connect.errors.generic"), "assertive");
    }
  }

  async function sendLink() {
    if (screen.kind !== "share") return;
    const { ticket } = screen;
    const url = `${doc.location.origin}/r/${branch.code}?s=${ticket}`;
    const sent = await env.shareLink?.(url, branch.name).catch(() => false);
    if (sent) announce(t("scan.sent"), "polite");
  }

  /** Opens the order of a typed number or a scanned ticket and follows it; null once done. */
  async function openOrder(
    body: { number: string } | { ticket: string },
  ): Promise<ConnectError | "scan" | null> {
    try {
      const res = await request(`/v1/public/branches/${encodeURIComponent(branch.code)}/connect`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (res.ok) {
        follow((await res.json()) as { token: string; order: OrderView });
        return null;
      }
      if (res.status === 410) return "expired";
      const code = await codeOf(res);
      if (code === "restaurant_paused") return "paused";
      if ("number" in body && (res.status === 403 || res.status === 409)) return "scan";
      if (res.status === 400) return "format";
      if (res.status === 429) {
        // The restaurant is flooded with new numbers (decision 39), or this network is
        return code === "branch_busy" ? "busy" : "rateLimited";
      }
    } catch {
      // network: generic
    }
    return "generic";
  }

  async function connect(number: string) {
    if (!number.trim()) {
      show({ kind: "connect", number, error: "empty", sending: false });
      focusInput();
      return;
    }
    stopScan();
    wanted = null;
    show({ kind: "connect", number, error: null, sending: true });
    const error = await openOrder({ number });
    // Answered, or they went back to another order meanwhile
    if (error === null || screen.kind !== "connect") return;
    if (error === "scan") {
      await typeIntoScan(number);
      return;
    }
    show({ kind: "connect", number, error, sending: false });
    focusInput();
  }

  /**
   * Scanned from the order QR screen (decision 56): the ticket opens the order by itself. An
   * order this phone followed before stays, one tap away. A weak signal gets a few tries; when it
   * can't work, the number form is there as always.
   */
  async function openTicket(ticket: string) {
    openingTicket = true;
    try {
      await tryTicket(ticket);
    } finally {
      openingTicket = false;
    }
  }

  async function tryTicket(ticket: string) {
    let error = await openOrder({ ticket });
    for (const wait of TICKET_RETRY_MS) {
      if (error !== "generic") break;
      await new Promise<void>((resolve) => env.setTimeout(() => resolve(), wait));
      error = await openOrder({ ticket });
    }
    if (error === null) return;
    if (error === "format" || error === "scan") error = "expired";
    // It will never work: a reload must not send it again
    if (error === "expired") env.dropTicket?.();
    // An old code, but this phone still follows an order here: show that one
    if (error === "expired" && token) {
      await refresh();
      if (followingOpenOrder()) openStream();
      return;
    }
    if (error === "expired" && others.length) {
      await checkOthers();
      if (screen.kind !== "loading") return;
      if (shownOthers().length) {
        home();
        return;
      }
    }
    show({ kind: "connect", number: "", error, sending: false });
    focusInput();
  }

  /** A numbered paper ticket opens its own number; the form has it when that fails. */
  async function openNumberedTicket(number: string) {
    const error = await openOrder({ number });
    if (error === null) return;
    if (error === "scan") {
      await typeIntoScan(number);
      return;
    }
    env.dropTicket?.();
    show({ kind: "connect", number, error, sending: false });
  }

  function focusInput() {
    (root.querySelector("#number") as HTMLInputElement | null)?.focus();
  }

  async function coming() {
    if (screen.kind !== "order" || !token) return;
    const asked = token;
    const stopSending = () => {
      if (screen.kind === "order") screen = { ...screen, sending: false };
    };
    screen = { ...screen, sending: true, comingError: false };
    render();
    try {
      const res = await request(`/v1/public/orders/${asked}/acknowledge`, { method: "POST" });
      if (res.ok) {
        const order = (await res.json()) as OrderView;
        if (token === asked) {
          stopSending();
          // Collected or taken back while the answer was on its way: that news is the newer one
          if (latest?.status === "READY") apply(order);
          else render();
        }
        await comingForAll();
        return;
      }
      if (token !== asked) return;
      if (res.status === 409) {
        // No longer READY (recalled meanwhile): show what is true now
        stopSending();
        await refresh();
        return;
      }
      throw new Error(String(res.status));
    } catch {
      if (screen.kind === "order" && token === asked) {
        screen = { ...screen, sending: false, comingError: true };
        render();
      }
    }
  }

  /** A star was chosen: shown at once, sent shortly after (arrow keys move through stars). */
  function rate(value: number) {
    if (!token || screen.kind !== "order" || screen.order.status !== "COLLECTED") return;
    chosenRating = value;
    rating = "saving";
    screen = { ...screen, order: { ...screen.order, rating: value } };
    renderKeepingStar(value);
    ratingTimer = clear(ratingTimer);
    const generation = ++ratingGeneration;
    const sentFor = token;
    ratingTimer = env.setTimeout(() => {
      ratingTimer = null;
      void sendRating(value, generation, sentFor);
    }, RATING_DEBOUNCE_MS);
  }

  async function sendRating(value: number, generation: number, sentFor: string) {
    let saved: boolean;
    try {
      const res = await request(`/v1/public/orders/${sentFor}/rating`, {
        method: "POST",
        body: JSON.stringify({ rating: value }),
      });
      saved = res.ok;
    } catch {
      saved = false;
    }
    // A newer star, or another order, took over while this one was on its way
    if (generation !== ratingGeneration || token !== sentFor) return;
    rating = saved ? "saved" : "error";
    if (!saved) {
      chosenRating = null;
      if (screen.kind === "order") screen = { ...screen, order: { ...screen.order, rating: null } };
    }
    if (screen.kind !== "order") return;
    renderKeepingStar(saved ? value : null);
    if (!saved) return;
    announce(t("thanks.rated", { name: branch.name }), "polite");
    // With the keyboard, arrow keys still move through the stars: the button leads on
    if (touched) {
      env.setTimeout(() => {
        if (generation === ratingGeneration) finish();
      }, RATED_PAUSE_MS);
    }
  }

  /** Re-renders without moving focus off the stars (render() would put it on the heading). */
  function renderKeepingStar(value: number | null) {
    const active = doc.activeElement as HTMLInputElement | null;
    const onStars = active?.name === "rating";
    render();
    if (!onStars) return;
    const selector =
      value === null ? 'input[name="rating"]' : `input[name="rating"][value="${value}"]`;
    (root.querySelector(selector) as HTMLInputElement | null)?.focus();
  }

  /** Collected, cancelled or expired: this order is over. */
  function over() {
    return latest !== null && latest.status !== "WAITING" && latest.status !== "READY";
  }

  const waiting = () => latest?.status === "WAITING";

  function readArrival(): Arrival | null {
    try {
      const saved = JSON.parse(safeGet(arrivalKey(branch.code)) ?? "null") as Arrival | null;
      const good =
        saved !== null &&
        ARRIVAL_KEY.test(saved.key) &&
        env.now() - saved.at < KEEP_MS &&
        (saved.token === null || TOKEN.test(saved.token));
      return good ? { key: saved.key, at: saved.at, token: saved.token, told: false } : null;
    } catch {
      return null;
    }
  }
  function keepArrival(next: Arrival | null) {
    arrival = next;
    safeSet(
      arrivalKey(branch.code),
      next && JSON.stringify({ key: next.key, at: next.at, token: next.token }),
    );
  }

  // `readSavedToken` read the same entry: it is JSON
  function savedEntry() {
    return JSON.parse(safeGet(storageKey(branch.code)) ?? "{}") as {
      token?: unknown;
      /** Rated, or "Not now": nothing is asked again. */
      done?: unknown;
      at?: unknown;
      scan?: unknown;
    };
  }
  /** Kept with the order: "Not my number" is still there after a reload or a new language. */
  function savedScan(of: string) {
    const { token: kept, scan } = savedEntry();
    return kept === of && typeof scan === "string" && SCAN_ID.test(scan)
      ? { scan, token: of }
      : null;
  }
  /** Since when this phone keeps the order: putting it aside never makes that longer. */
  function savedAt(): number {
    const { at } = savedEntry();
    return typeof at === "number" ? at : env.now();
  }

  /** The next order: the printed code's own way to it, or the number screen. */
  async function newVisit() {
    forget();
    lastScan = wanted = null;
    if (arrival && !arrival.token) {
      // Already waiting at the counter: the same number, also after a reload
      await askArrival();
      return;
    }
    keepArrival(null);
    if (shownOthers().length) home();
    else if (branch.scan) await startScan();
    else show({ kind: "connect", number: "", error: null, sending: false });
  }

  /** "Change number": they want to type another one. */
  function startOver() {
    forget();
    // The next order is a new visit: it needs its own scan
    lastScan = wanted = null;
    stopScan();
    connectForm();
    focusInput();
  }

  // ------------------------------------------------------------ events

  root.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = root.querySelector("#number") as HTMLInputElement | null;
    pressed = true;
    unlockSound();
    // Inside the tap, before anything is awaited: browsers show the prompt only here
    const permission = askForAlerts();
    void connect(input?.value ?? "").then(() => enableAlerts(permission));
  });

  root.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement | null;
    if (input?.name !== "rating") return;
    const value = Number(input.value);
    if (Number.isInteger(value) && value >= 1 && value <= 5) rate(value);
  });

  const onTouch = (event: Event) => {
    touched = event.type === "pointerdown";
  };
  root.addEventListener("pointerdown", onTouch);
  root.addEventListener("keydown", onTouch);

  root.addEventListener("click", (event) => {
    const target = (event.target as Element | null)?.closest("[data-action]");
    if (!target || target.tagName === "FORM") return;
    env.chime.unlock();
    switch (target.getAttribute("data-action")) {
      case "mute":
        muted = !muted;
        safeSet(MUTE_KEY, muted ? "1" : null);
        render();
        (root.querySelector('[data-action="mute"]') as HTMLElement | null)?.focus();
        break;
      case "coming":
        void coming();
        break;
      case "alerts":
        // Inside the tap, before anything is awaited: the prompt only shows here
        void enableAlerts(askForAlerts());
        break;
      case "pager":
        startPager();
        break;
      case "pager-off":
        stopPager();
        break;
      case "change":
        startOver();
        break;
      case "home":
        home();
        break;
      case "add":
        askAgain();
        break;
      case "new":
        addOrder();
        break;
      case "open": {
        const number = target.getAttribute("data-number");
        const other = shownOthers().find((o) => o.order.number === number);
        if (other) openOther(other);
        break;
      }
      case "later":
        finish();
        break;
      case "mine":
        void mine();
        break;
      case "not-mine":
        if (screen.kind === "confirm") {
          void askScan({ action: "no", number: screen.number });
        } else void giveBack();
        break;
      case "pick":
        void askScan({ action: "pick", number: target.getAttribute("data-number") ?? "" });
        break;
      case "here":
        void shareHere();
        break;
      case "type":
        stopScan();
        wanted = null;
        connectForm();
        focusInput();
        break;
      case "share":
        void shareOrder();
        break;
      case "back":
        notAgain();
        if (screen.kind === "share")
          show({ kind: "order", order: screen.order, comingError: false, sending: false });
        break;
      case "send":
        void sendLink();
        break;
    }
  });

  const onVisibility = () => {
    if (doc.visibilityState !== "visible") {
      env.chime.pageHidden();
      return;
    }
    // The system lets go of the screen lock when the page hides: take it again
    releaseScreen = null;
    void holdScreen();
    if (scan) void askScan();
    if (arrival && !arrival.token) void askArrival();
    void resume();
    void checkOthers();
  };
  doc.addEventListener("visibilitychange", onVisibility);

  // Browsers allow sound only after a tap. Any tap anywhere counts, so a page reopened from
  // the saved order (no Connect tap this time) can still ring when READY comes.
  const unlockSound = (event?: Event) => {
    // Looked at now: the tap itself may draw another screen before the sound is awake
    const asked = root.querySelector(".ring") !== null;
    // Not a touchend: it may be the end of a scroll, and drawing now would lose its click
    if (!pressed && (event?.type === "click" || event?.type === "keydown")) {
      pressed = true;
      if (asked && screen.kind !== "show") setTimeout(render);
    }
    void Promise.resolve(env.chime.unlock()).then(() => {
      // A finger that only scrolled wakes nothing on Android: the bell stays until one does
      if (env.chime.asleep()) return;
      const first = !touchedOnce;
      touchedOnce = true;
      tellRings();
      if (first && asked) {
        if (!muted) env.chime.sample();
        env.vibrate([TOUCH_BUZZ_MS]);
        announce(t("web.show.rings"), "polite");
      }
      if (screen.kind === "show" && !screen.rings) show({ ...screen, rings: true });
      // The tap woke the sound: take the hint away once it has
      if (hintShown) render();
    });
  };
  const UNLOCK_EVENTS = ["click", "touchend", "keydown"] as const;
  for (const type of UNLOCK_EVENTS) doc.addEventListener(type, unlockSound, true);

  // ------------------------------------------------------------ start

  if (token || others.length || env.ticket || env.number || branch.scan) {
    render();
    const begin = async () => {
      if (env.ticket) await openTicket(env.ticket);
      else if (env.number) await openNumberedTicket(env.number);
      else if (token) {
        await refresh();
        if (followingOpenOrder()) openStream();
        const before = token;
        if (others.length) await checkOthers();
        // Another order called, or they tapped meanwhile: that stays
        if (token !== before) return;
        // Scanned again or refreshed after the end: the same last page (decision 95)
        const done = over() && (savedEntry().done === true || !!latest?.rating);
        // Several, and none is calling them: all of them, not the one seen last
        if (!token) await newVisit();
        else if ((waiting() || done) && shownOthers().length) home();
        else if (done) showEnd();
      } else {
        await checkOthers();
        // One of them was ready: it is on the screen already
        if (!token && screen.kind === "loading") await newVisit();
      }
    };
    void (async () => {
      await begin();
      // What is too old to follow is not kept either
      writeOthers(readOthers(env, branch.code));
      // A ticket or a number opened its own order: now the ones before it
      if (others.some((o) => !o.order)) await checkOthers();
      watchOthers();
      // Allowed before: renew the subscription quietly (the browser may have rotated it)
      if (permissionNow() === "granted" && renewed !== token)
        await enableAlerts(Promise.resolve("granted"));
    })();
  } else {
    show({ kind: "connect", number: "", error: null, sending: false });
  }

  return {
    get screen() {
      return screen;
    },
    get reconnecting() {
      return reconnecting;
    },
    /** Stops listening (tests; the real page lives as long as the tab). */
    stop() {
      doc.removeEventListener("visibilitychange", onVisibility);
      for (const type of UNLOCK_EVENTS) doc.removeEventListener(type, unlockSound, true);
      closeStream();
      for (const o of others) o.source?.close();
      othersTimer = clear(othersTimer);
      others = [];
      stopScan();
      stopAlarm();
      ratingTimer = clear(ratingTimer);
      setReconnecting(false);
    },
  };
}

// ---------------------------------------------------------------- the real browser

/** A pager's pitch: high enough to cut through a noisy room. */
const BEEP_HZ = 2_900;
const BEEP_S = 0.09;
const BEEP_GAP_S = 0.06;
const BURST_GAP_S = 0.3;

/**
 * The READY alarm (decision 35): pager beeps from Web Audio, two bursts of four, about
 * 1.5 s in all. Rung again every few seconds by the page until "I'm coming".
 */
export function webAudioChime(win: Window): Chime {
  type AudioCtor = typeof AudioContext;
  const Ctor =
    (win as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }).AudioContext ??
    (win as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  let context: AudioContext | null = null;
  /**
   * iPhone and iPad (every browser there is Safari underneath): after the page has been
   * hidden, the sound may report "running" and play nothing (staging iPhone, 3 December
   * 2026). Only a context made fresh inside a tap rings again, so it is not trusted.
   */
  const nav = win.navigator as Navigator | undefined;
  const ua = nav?.userAgent ?? "";
  const apple =
    /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1);
  let distrusted = false;

  function beeps(ctx: AudioContext, bursts = 2, count = 4) {
    const start = ctx.currentTime + 0.02;
    for (let burst = 0; burst < bursts; burst += 1) {
      for (let beep = 0; beep < count; beep += 1) {
        const at =
          start + burst * (4 * (BEEP_S + BEEP_GAP_S) + BURST_GAP_S) + beep * (BEEP_S + BEEP_GAP_S);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(BEEP_HZ, at);
        // A hard edge like a pager, with a few milliseconds of ramp so it doesn't click
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.5, at + 0.004);
        gain.gain.setValueAtTime(0.5, at + BEEP_S - 0.004);
        gain.gain.linearRampToValueAtTime(0, at + BEEP_S);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + BEEP_S);
      }
    }
  }

  return {
    unlock() {
      if (!Ctor) return;
      // iPhone: play as media, so the ring/silent switch does not mute the alarm
      const session = (win.navigator as { audioSession?: { type: string } } | undefined)
        ?.audioSession;
      if (session) {
        try {
          session.type = "playback";
        } catch {
          // older Safari: Web Audio follows the silent switch
        }
      }
      // After a lock, iOS can leave the sound "interrupted" for good: resume() is accepted
      // and nothing plays (staging iPhone, 2 December 2026). Inside a tap, a new one works
      if (context && (distrusted || context.state !== "running")) {
        void context.close().catch(() => undefined);
        context = null;
      }
      distrusted = false;
      if (!context) {
        context = new Ctor();
        // iPhone only unlocks sound once something has played inside the tap
        const silence = context.createBufferSource();
        silence.buffer = context.createBuffer(1, 1, 22_050);
        silence.connect(context.destination);
        silence.start(0);
      }
      if (context.state !== "running") return context.resume().catch(() => undefined);
      return undefined;
    },
    asleep() {
      return context !== null && (distrusted || context.state !== "running");
    },
    pageHidden() {
      if (apple && context) distrusted = true;
    },
    sample() {
      if (context?.state === "running") beeps(context, 1, 2);
    },
    play() {
      const ctx = context;
      if (!ctx) return;
      // iOS pauses sound while the page is in the background ("suspended" or "interrupted"):
      // wake it first, or the beeps go nowhere
      if (ctx.state === "running") beeps(ctx);
      else
        void ctx
          .resume()
          .then(() => beeps(ctx))
          .catch(() => undefined);
    },
  };
}

/** Screen Wake Lock where the browser has it (Chrome, Safari 16.4+, Firefox 126+). */
export function browserKeepAwake(win: Window): (() => Promise<(() => void) | null>) | null {
  const nav = win.navigator as Navigator & {
    wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> };
  };
  const wakeLock = nav.wakeLock;
  if (!wakeLock) return null;
  return async () => {
    try {
      const lock = await wakeLock.request("screen");
      return () => void lock.release().catch(() => undefined);
    } catch {
      return null;
    }
  };
}

/** The browser's web push, or null where it can't work (iPhone Safari outside the Home Screen). */
export function browserPush(win: Window): PushBridge | null {
  const nav = win.navigator;
  if (!("serviceWorker" in nav) || !("PushManager" in win) || !("Notification" in win)) return null;
  const toBytes = (base64url: string) => {
    const raw = win.atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };
  const notification = (win as Window & typeof globalThis).Notification;
  return {
    permission: () => notification.permission,
    ask: () => notification.requestPermission(),
    async subscribe(publicKey, order) {
      await nav.serviceWorker.register("/sw.js", { scope: "/" });
      const registration = await nav.serviceWorker.ready;
      // The worker learns only which order to acknowledge; the API address comes from the
      // server (/sw-config.json), never from the page
      registration.active?.postMessage({ type: "order", ...order });
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: toBytes(publicKey),
        }));
      return subscription.toJSON();
    },
    forget(code, token) {
      // The registration, not the controller: on a first visit no worker controls the page yet
      void nav.serviceWorker
        .getRegistration("/")
        .then((registration) => registration?.active?.postMessage({ type: "forget", code, token }));
    },
  };
}

export function boot() {
  const root = document.getElementById("app");
  const configElement = document.getElementById("ordorago-config");
  if (!root || !configElement?.textContent) return;
  const config = JSON.parse(configElement.textContent) as PageConfig;
  let storage: Env["storage"];
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage (some private modes): the page works, it just won't resume
    storage = null;
  }
  keepTypingInSight(window);
  startCustomerPage(root, config, {
    fetch: window.fetch.bind(window),
    EventSource: window.EventSource,
    storage,
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    chime: webAudioChime(window),
    vibrate: (pattern) => {
      try {
        navigator.vibrate?.(pattern);
      } catch {
        // not allowed here
      }
    },
    reducedMotion: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    keepAwake: browserKeepAwake(window),
    push: browserPush(window),
    place: navigator.geolocation
      ? {
          granted: async () =>
            (await navigator.permissions?.query({ name: "geolocation" }))?.state === "granted",
          here: (again) =>
            new Promise((resolve, reject) =>
              navigator.geolocation.getCurrentPosition(
                ({ coords }) =>
                  resolve({
                    lat: coords.latitude,
                    lng: coords.longitude,
                    accuracy: coords.accuracy,
                  }),
                reject,
                { enableHighAccuracy: true, timeout: 10_000, maximumAge: again ? 0 : 30_000 },
              ),
            ),
        }
      : null,
    ticket: new URLSearchParams(window.location.search).get("s"),
    number: new URLSearchParams(window.location.search).get("n"),
    shareLink: async (url, title) => {
      if (navigator.share) {
        await navigator.share({ url, title });
        return true;
      }
      if (!navigator.clipboard) return false;
      await navigator.clipboard.writeText(url);
      return true;
    },
    dropTicket: () => {
      const url = new URL(window.location.href);
      url.searchParams.delete("s");
      url.searchParams.delete("n");
      window.history.replaceState(null, "", url.toString());
    },
  });
}
