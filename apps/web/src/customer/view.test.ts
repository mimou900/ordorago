import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { FOODS } from "@ordorago/shared/foods";
import en from "../../messages/en.json";
import { LIVE_LOCALES } from "@ordorago/shared/locales";
import fr from "../../messages/fr.json";
import lt from "../../messages/lt.json";
import {
  createTranslate,
  escapeHtml,
  exampleNumber,
  formatMessage,
  queueText,
  renderNotFound,
  renderScreen,
  safeImageUrl,
  safeLinkUrl,
  screenKey,
  type BranchInfo,
  type Messages,
  type OrderView,
  type OtherOrder,
  type RatingState,
  type RenderContext,
  type Screen,
  WAIT_CYCLE_MS,
} from "./view";
import { sceneOf } from "./scene";
import { CUSTOMER_CSS, dishLoopsMs } from "./styles";

const ALL = { en, fr, lt } as const;

it("every live language is checked here", () => {
  // Its texts are formatted on the customer's phone by our own small formatter, so each counts
  expect(Object.keys(ALL).sort()).toEqual([...LIVE_LOCALES].sort());
});

function leaves(obj: Messages, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "string"
      ? [[`${prefix}${k}`, v] as [string, string]]
      : leaves(v, `${prefix}${k}.`),
  );
}

describe("formatMessage: the ICU subset the page uses", () => {
  // The page formats in the browser without next-intl; it must say exactly what next-intl says
  it.each(Object.keys(ALL) as (keyof typeof ALL)[])(
    "matches next-intl for every customer message in %s",
    (locale) => {
      const messages = {
        ...ALL[locale].customer,
        web: ALL[locale].customerWeb,
      } as unknown as Messages;
      const reference = createTranslator({
        locale,
        messages: { customer: messages } as never,
        namespace: "customer" as never,
      });
      for (const [key, template] of leaves(messages)) {
        for (const count of [0, 1, 2, 3, 5, 11, 12, 21, 22, 25, 101]) {
          const values = { count, number: "034", time: "14:05", example: "A034", name: "Kepykla" };
          expect(formatMessage(locale, template, values), `${locale} ${key} ${count}`).toBe(
            reference(key as never, values as never),
          );
        }
      }
    },
  );

  it("keeps a doubled apostrophe as one, and leaves unknown values visible", () => {
    expect(formatMessage("en", "It''s {x}", {})).toBe("It's {x}");
  });

  it("refuses ICU it does not support, rather than guessing", () => {
    expect(() => formatMessage("en", "{x, select, a {A} other {B}}", { x: "a" })).toThrow();
  });
});

describe("helpers", () => {
  it("escapes HTML", () => {
    expect(escapeHtml(`<b a="1">'&'</b>`)).toBe(
      "&lt;b a=&quot;1&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;",
    );
  });

  it.each([
    ["https://cdn.example/logo.png", "https://cdn.example/logo.png"],
    ["http://localhost:4000/l.png", "http://localhost:4000/l.png"],
    ["http://evil.example/l.png", null],
    ["javascript:alert(1)", null],
    ["not a url", null],
    [null, null],
  ])("logo %j → %j", (url, expected) => {
    expect(safeImageUrl(url)).toBe(expected);
  });

  it.each([
    [{ kind: "range", min: 1, max: 999 }, "034"],
    [{ kind: "range", min: 1, max: 20 }, "20"],
    [{ kind: "range", min: 100, max: 999 }, "100"],
    [{ kind: "prefix", prefix: "A", digits: 3 }, "A034"],
    [{ kind: "prefix", prefix: "B", digits: 1 }, "B4"],
  ] as const)("example number for %j is %s", (format, expected) => {
    expect(exampleNumber(format)).toBe(expected);
  });
});

// ---------------------------------------------------------------- screens

const scene = sceneOf({ foodKind: "kebab", dish: null, tint: null }, "Kepykla");
const branch: BranchInfo = {
  shop: scene.shop,
  code: "demqr234",
  name: "Kepykla",
  logoUrl: null,
  pickupText: "Collect it at the counter",
  numberFormat: { kind: "range", min: 1, max: 999 },
};
const t = createTranslate("en", { ...en.customer, web: en.customerWeb } as unknown as Messages);
const LINKS = {
  review: "https://g.page/r/CU1abc/review",
  instagram: "https://instagram.com/kepykla",
  facebook: "https://facebook.com/kepykla",
  tiktok: "https://www.tiktok.com/@kepykla",
  website: "https://kepykla.lt/",
};
const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  t,
  branch,
  languages: [
    { locale: "lt", name: "Lietuvių", current: false },
    { locale: "en", name: "English", current: true },
  ],
  muted: false,
  reconnectingSince: null,
  ...over,
});
const order = (over: Partial<OrderView> = {}): OrderView => ({
  number: "034",
  status: "WAITING",
  acknowledged: false,
  recalled: false,
  queuePosition: 2,
  cancelReason: null,
  ...over,
});
const of = (o: OrderView): Screen => ({
  kind: "order",
  order: o,
  comingError: false,
  sending: false,
});

function mount(html: string) {
  document.body.innerHTML = `<main id="app">${html}</main>`;
  return document.body;
}

const OTHERS: OtherOrder[] = [
  { number: "035", status: "READY", acknowledged: false },
  { number: "036", status: "WAITING", acknowledged: false },
  { number: "112", status: "CANCELLED", acknowledged: false },
];

const STATES: [string, Screen, Partial<RenderContext>?][] = [
  ["connect", { kind: "connect", number: "", error: null, sending: false }],
  ["connect with an error", { kind: "connect", number: "1250", error: "format", sending: false }],
  ["loading", { kind: "loading" }],
  ["preparing", of(order())],
  ["preparing, reconnecting", of(order()), { reconnectingSince: "14:05" }],
  ["preparing, sound asleep after a lock", of(order()), { soundAsleep: true }],
  ["recalled", of(order({ recalled: true, queuePosition: null }))],
  [
    "ready, sound asleep after a lock",
    of(order({ status: "READY", queuePosition: null })),
    { soundAsleep: true },
  ],
  ["ready", of(order({ status: "READY", queuePosition: null }))],
  ["on the way", of(order({ status: "READY", acknowledged: true, queuePosition: null }))],
  ["collected", of(order({ status: "COLLECTED", queuePosition: null }))],
  [
    "collected, with review and social links",
    of(order({ status: "COLLECTED", queuePosition: null })),
    { branch: { ...branch, links: LINKS } },
  ],
  [
    "collected, rated",
    of(order({ status: "COLLECTED", queuePosition: null, rating: 4 })),
    { rating: "saved" },
  ],
  [
    "collected, rating not sent",
    of(order({ status: "COLLECTED", queuePosition: null })),
    { rating: "error", branch: { ...branch, links: { instagram: LINKS.instagram } } },
  ],
  [
    "cancelled",
    of(order({ status: "CANCELLED", queuePosition: null, cancelReason: "out_of_stock" })),
  ],
  ["expired", of(order({ status: "EXPIRED", queuePosition: null }))],
  ["preparing, with others", of(order()), { others: OTHERS }],
  ["collected, with others", of(order({ status: "COLLECTED" })), { others: OTHERS }],
  ["several orders", { kind: "orders" }, { others: OTHERS }],
  ["after", { kind: "after" }, { branch: { ...branch, links: LINKS } }],
  ["asked before a new order", { kind: "again", from: "after" }],
  ["after, with others", { kind: "after" }, { others: OTHERS }],
];

describe("every state", () => {
  it.each(STATES)("%s has no axe violations", async (_name, screen, over) => {
    const container = mount(renderScreen(screen, ctx(over)));
    expect((await axe(container)).violations).toEqual([]);
  });

  it.each(STATES)(
    "%s has exactly one heading, focusable for screen changes",
    (_n, screen, over) => {
      const container = mount(renderScreen(screen, ctx(over)));
      const headings = container.querySelectorAll("h1");
      expect(headings).toHaveLength(1);
      expect(headings[0]?.getAttribute("tabindex")).toBe("-1");
    },
  );

  it("not found and unavailable pages have no axe violations", async () => {
    expect((await axe(mount(renderNotFound(t)))).violations).toEqual([]);
    expect((await axe(mount(renderNotFound(t, "unavailable")))).violations).toEqual([]);
  });
});

describe("what each screen says", () => {
  it("connect: the field, a placeholder in the branch's own format, and the error tied to it", () => {
    const container = mount(
      renderScreen({ kind: "connect", number: "1250", error: "format", sending: false }, ctx()),
    );
    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.placeholder).toBe("e.g. 034");
    expect(input.value).toBe("1250");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const error = container.querySelector(`#${input.getAttribute("aria-describedby")}`);
    expect(error?.textContent).toContain("isn't one of this restaurant's order numbers");
    // Coral text always comes with an icon and words
    expect(error?.querySelector("svg")).not.toBeNull();
  });

  it("connect: the language links name each language in its own words", () => {
    const container = mount(renderScreen(STATES[0]?.[1] as Screen, ctx()));
    const links = [...container.querySelectorAll("details.langs a")] as HTMLAnchorElement[];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["?lang=lt", "?lang=en"]);
    expect(links[0]?.textContent).toBe("Lietuvių");
    // WCAG 2.5.3: the button's name holds the code it shows
    expect(container.querySelector(".langs summary")?.getAttribute("aria-label")).toContain("EN");
    expect(links[1]?.getAttribute("aria-current")).toBe("true");
  });

  it.each([
    [3, "3 orders before yours"],
    [2, "2 orders before yours"],
    [1, "You're next"],
    [0, ""],
    [null, ""],
  ])("preparing: %j ahead reads %j (real data only)", (ahead, text) => {
    expect(queueText(t, order({ queuePosition: ahead }))).toBe(text);
  });

  it("recalled: says sorry, and no queue position (one message per screen)", () => {
    const container = mount(renderScreen(of(order({ recalled: true, queuePosition: 4 })), ctx()));
    expect(container.textContent).toContain(
      "Sorry, it isn't ready yetYour order needs a little more time. We'll alert you again when it's ready.",
    );
    expect(container.textContent).not.toContain("before yours");
    expect(container.querySelector('[data-action="change"]')).toBeNull();
  });

  it("ready: lime screen, the number, the pickup text and the I'm coming button", () => {
    const container = mount(renderScreen(of(order({ status: "READY" })), ctx()));
    expect(container.querySelector(".screen.ready")).not.toBeNull();
    expect(container.querySelector(".ready-number")?.textContent).toBe("Your order 034");
    // A tick and no other picture: the number is what counts
    expect(container.querySelectorAll(".body .check-circle .check")).toHaveLength(1);
    expect(container.querySelector(".dish, .shop")).toBeNull();
    expect(container.textContent).toContain("Collect it at the counter");
    expect(container.querySelector('[data-action="coming"]')?.textContent).toBe("I'm coming");
  });

  it("a number longer than most (B1234) is set smaller, so it stays on one line", () => {
    const long = (number: string) =>
      /class="ready-number long"/.test(renderScreen(of(order({ status: "READY", number })), ctx()));
    expect(long("B1234")).toBe(true);
    expect(long("A034")).toBe(false);
  });

  it("on the way: the button has become the confirmation card", () => {
    const container = mount(
      renderScreen(of(order({ status: "READY", acknowledged: true })), ctx()),
    );
    expect(container.querySelector('[data-action="coming"]')).toBeNull();
    expect(container.textContent).toContain("You're on your way!");
  });

  it.each([
    ["out_of_stock", "Something is out of stock"],
    ["kitchen_closed", "The kitchen has closed"],
    ["order_problem", "There's a problem with the order"],
  ])("cancelled: the %s reason is translated", (reason, text) => {
    const container = mount(
      renderScreen(of(order({ status: "CANCELLED", cancelReason: reason })), ctx()),
    );
    expect(container.querySelector(".reason")?.textContent).toContain(text);
  });

  it.each(["other", null, "made_up"])("cancelled: %j shows no reason box at all", (reason) => {
    const container = mount(
      renderScreen(of(order({ status: "CANCELLED", cancelReason: reason })), ctx()),
    );
    expect(container.querySelector(".reason")).toBeNull();
  });

  it("only the READY moment, I'm coming and the logo dot use lime", () => {
    for (const [name, screen, over] of STATES) {
      const html = renderScreen(screen, ctx(over));
      const lime = /class="[^"]*\b(?:ready|coming)\b/.test(html);
      const key = screenKey(screen);
      if (!["ready", "onTheWay"].includes(key)) {
        expect(/class="screen ready"/.test(html), name).toBe(false);
      } else {
        expect(lime, name).toBe(true);
      }
    }
  });

  it("mute button from Preparing on, labelled by what it does", () => {
    expect(
      mount(renderScreen(of(order()), ctx()))
        .querySelector('[data-action="mute"]')
        ?.getAttribute("aria-label"),
    ).toBe("Sound on. Mute");
    expect(
      mount(renderScreen(of(order()), ctx({ muted: true })))
        .querySelector('[data-action="mute"]')
        ?.getAttribute("aria-label"),
    ).toBe("Sound off. Unmute");
    expect(
      mount(renderScreen(STATES[0]?.[1] as Screen, ctx())).querySelector('[data-action="mute"]'),
    ).toBeNull();
    expect(
      mount(renderScreen(of(order({ status: "EXPIRED" })), ctx())).querySelector(
        '[data-action="mute"]',
      ),
    ).toBeNull();
  });

  it("escapes everything the restaurant typed", () => {
    const hostile = `<img src=x onerror="alert(1)">`;
    const html = renderScreen(
      of(order({ status: "READY", number: hostile })),
      ctx({
        branch: { ...branch, name: hostile, pickupText: hostile, logoUrl: `https://x/"><script>` },
      }),
    );
    const container = mount(html);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect(container.textContent).toContain(hostile);
  });

  it("never emits a style attribute (the page's CSP allows none)", () => {
    for (const [, screen, over] of STATES) {
      expect(renderScreen(screen, ctx(over))).not.toMatch(/\sstyle=/);
    }
  });
});

describe("Task 16: the alert card, one option by what the phone can do", () => {
  const preparing = of(order());
  const card = (alerts: NonNullable<RenderContext["alerts"]>) =>
    mount(renderScreen(preparing, ctx({ alerts })));

  it.each([
    ["offerPush", "Go sit down", "Turn on alerts", "alerts"],
    ["offerPager", "Keep this page open", "Keep my phone as pager", "pager"],
  ] as const)("%s: the card and its one primary button", (alerts, title, button, action) => {
    const container = card(alerts);
    expect(container.querySelector(".card.alert b")?.textContent).toBe(title);
    const primary = container.querySelector(".foot .primary");
    expect(primary?.textContent).toBe(button);
    expect(primary?.getAttribute("data-action")).toBe(action);
  });

  it.each([
    ["offerPush", "alerts"],
    ["offerPager", "pager"],
  ] as const)("%s, nobody touched it yet: one button asks for the tap", async (alerts, action) => {
    const container = mount(renderScreen(preparing, ctx({ alerts, untouched: true })));
    const ring = container.querySelector(".foot .ring");
    expect(ring?.querySelector("b")?.textContent).toBe("Tap so your phone rings");
    expect(ring?.getAttribute("data-action")).toBe(action);
    expect(container.querySelector(".card.alert")).toBeNull();
    expect(container.querySelectorAll(".primary")).toHaveLength(1);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("alertsOn: says so, with no button (nothing left to do)", () => {
    const container = card("alertsOn");
    expect(container.querySelector(".card.alert b")?.textContent).toBe("Alerts are on");
    expect(container.textContent).toContain("even with your phone locked");
    expect(container.querySelector(".foot .primary")).toBeNull();
  });

  it("pagerOn: says so, with a quiet Turn off link instead of a button", () => {
    const container = card("pagerOn");
    expect(container.querySelector(".card.alert b")?.textContent).toBe("Pager mode is on");
    expect(container.textContent).toContain("Leave this page open. It will ring.");
    expect(container.querySelector(".foot .primary")).toBeNull();
    const off = container.querySelector('[data-action="pager-off"]');
    expect(off?.textContent).toBe("Turn off pager mode");
    expect(off?.tagName).toBe("BUTTON");
  });

  it("no card before the page knows what the phone can do, and none when recalled", () => {
    expect(card("none").querySelector(".card.alert")).toBeNull();
    const recalled = mount(
      renderScreen(of(order({ recalled: true })), ctx({ alerts: "offerPager" })),
    );
    expect(recalled.querySelector(".card.alert")).toBeNull();
  });

  it.each(["offerPush", "offerPager", "alertsOn", "pagerOn"] as const)(
    "%s has no axe violations",
    async (alerts) => {
      expect((await axe(card(alerts))).violations).toEqual([]);
    },
  );

  it("under the card only the second buttons, short to read and whole to hear", () => {
    const links = [...card("alertsOn").querySelectorAll(".foot button")];
    expect(links.map((b) => [b.textContent, b.getAttribute("aria-label")])).toEqual([
      ["Add another", "Add another order"],
      ["Change number", null],
    ]);
  });

  it("sharing with a friend is a real button with a picture while the order is prepared", () => {
    const c = mount(renderScreen(of(order()), ctx({ branch: { ...branch, scan: true } })));
    const share = c.querySelector('.foot .second[data-action="share"]');
    expect(share?.textContent).toBe("Share");
    expect(share?.getAttribute("aria-label")).toBe("Share with a friend");
    expect(share?.querySelector("svg")).not.toBeNull();
  });

  it.each(["CANCELLED", "EXPIRED"] as const)("%s has a way to order again", (status) => {
    const c = mount(renderScreen(of(order({ status })), ctx()));
    expect(c.querySelector('[data-action="add"]')?.textContent).toBe("Order again");
  });
});

describe("the reserved slot for a future 'I'm bored' feature", () => {
  it("is on Preparing, empty and hidden: no empty gap shows", () => {
    const slot = mount(renderScreen(of(order()), ctx())).querySelector(
      '[data-slot="waiting-extras"]',
    ) as HTMLElement | null;
    expect(slot).not.toBeNull();
    expect(slot?.hidden).toBe(true);
    expect(slot?.innerHTML).toBe("");
  });

  it.each([
    ["READY", order({ status: "READY" })],
    ["On the way", order({ status: "READY", acknowledged: true })],
    ["Collected", order({ status: "COLLECTED" })],
  ])("never on %s: nothing may compete with READY", (_name, o) => {
    expect(
      mount(renderScreen(of(o), ctx())).querySelector('[data-slot="waiting-extras"]'),
    ).toBeNull();
  });
});

describe("their own shop (docs/design/customer-shop.html)", () => {
  it.each(STATES.filter(([, screen]) => !["ready", "onTheWay"].includes(screenKey(screen))))(
    "%s: the shop with its name, hidden from screen readers, and the name in words",
    (_name, screen, over) => {
      const c = mount(renderScreen(screen, ctx(over)));
      expect(c.querySelectorAll(".shop")).toHaveLength(1);
      expect(c.querySelector(".art")?.getAttribute("aria-hidden")).toBe("true");
      expect(c.querySelector(".shop text")?.textContent).toBe("Kepykla");
      expect(c.querySelector(".rest b")?.textContent).toBe("Kepykla");
    },
  );

  it("the dish in the window moves only while the order is being prepared or awaited", () => {
    const moving = STATES.filter(([, screen, over]) =>
      mount(renderScreen(screen, ctx(over))).querySelector(".going .dish-moving"),
    ).map(([, screen]) => screenKey(screen));
    expect([...new Set(moving)].sort()).toEqual(["preparing", "recalled"]);
  });

  it("every kind of movement in the drawings has its loop, and none jumps on a new drawing", () => {
    const kinds = new Set(
      FOODS.flatMap((f) => [...f.art.matchAll(/dish-([a-z]{2,})/g)].map((m) => m[1] as string)),
    );
    expect([...kinds].sort()).toEqual(Object.keys(dishLoopsMs).sort());
    for (const ms of Object.values(dishLoopsMs)) expect(WAIT_CYCLE_MS % ms).toBe(0);
    for (const kind of kinds) expect(CUSTOMER_CSS).toContain(`animation-name:dish-${kind}`);
  });

  it("nothing an owner typed gets out of the sign", () => {
    const hostile = `</text><script>alert(1)</script>`;
    const drawn = sceneOf({ foodKind: "other", dish: hostile, tint: "sushi" }, hostile);
    expect(drawn.shop).not.toContain("<script");
    expect(drawn.shop).toContain("&lt;/text&gt;");
    expect(drawn.css).toMatch(/^:root\{--shop-card:#\w{6}\}$/);
  });

  it("a restaurant that has not said what it cooks still has a shop", () => {
    expect(sceneOf(null, "Kepykla").shop).toContain("Kepykla");
    expect(sceneOf(undefined, "Kepykla").card).toMatch(/^#/);
  });

  it("an uploaded logo stands beside the shop", () => {
    const withLogo = { ...branch, logoUrl: "https://cdn.example/l.png" };
    expect(
      mount(renderScreen(of(order()), ctx({ branch: withLogo }))).querySelector(".stage img.logo"),
    ).not.toBeNull();
  });
});

describe("several orders at once", () => {
  it("the ready ones come first, big; each opens by its number", () => {
    const c = mount(renderScreen({ kind: "orders" }, ctx({ others: OTHERS })));
    expect([...c.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
      "Ready 1",
      "Being prepared 2",
    ]);
    expect(c.querySelector(".ready-tile")?.getAttribute("data-number")).toBe("035");
    expect(c.querySelector('.line[data-number="112"]')?.textContent).toContain("Cancelled");
    expect(c.querySelector('[data-action="add"]')?.textContent).toBe("Add another order");
  });

  it("one order alone shows no way back to others, and offers to add one", () => {
    const c = mount(renderScreen(of(order()), ctx()));
    expect(c.querySelector('[data-action="home"]')).toBeNull();
    expect(c.querySelector('[data-action="add"]')).not.toBeNull();
  });

  it("the end of one order leads to the others, ready in lime", () => {
    const c = mount(renderScreen(of(order({ status: "COLLECTED" })), ctx({ others: OTHERS })));
    expect(c.querySelector(".others")?.textContent).toContain("Your other orders");
    expect(c.querySelector(".others .on")?.textContent).toBe("035");
  });
});

describe("collected: stars for everyone, then the restaurant's pages", () => {
  const collected = of(order({ status: "COLLECTED", queuePosition: null }));
  const linked = { branch: { ...branch, links: LINKS } };

  it("five stars with names, the scale, and a way past them", () => {
    for (const over of [{}, linked]) {
      const c = mount(renderScreen(collected, ctx(over)));
      const stars = [...c.querySelectorAll<HTMLInputElement>('input[name="rating"]')];
      expect(stars.map((s) => s.value)).toEqual(["1", "2", "3", "4", "5"]);
      expect(c.querySelector("legend")?.textContent).toBe("How was your experience?");
      expect(stars[0]?.labels?.[0]?.textContent).toBe("1 star out of 5");
      expect(stars[4]?.labels?.[0]?.textContent).toBe("5 stars out of 5");
      expect(c.querySelector(".scale")?.textContent).toBe("BadGreat");
      // A refresh stays here (decision 95), so the way to a next order is a button
      expect([...c.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
        "Not now",
        "Order again",
      ]);
      // One question at a time: Google comes after it
      expect(c.querySelector("a.primary")).toBeNull();
    }
  });

  it("their pages, with the stars and after them; each link opens apart and says nothing", () => {
    for (const screen of [collected, { kind: "after" } as Screen]) {
      const c = mount(renderScreen(screen, ctx({ ...linked, rating: "saved" })));
      expect([...c.querySelectorAll(".tile")].map((a) => a.textContent?.split(" (")[0])).toEqual([
        "Instagram",
        "Facebook",
        "TikTok",
        "Website",
      ]);
      for (const a of c.querySelectorAll("a[target]")) {
        expect(a.getAttribute("target")).toBe("_blank");
        expect(a.getAttribute("rel")).toBe("noopener noreferrer");
        expect(a.getAttribute("referrerpolicy")).toBe("no-referrer");
      }
      expect(mount(renderScreen(screen, ctx())).querySelector(".social")).toBeNull();
    }
  });

  it("the Google button is for everyone who gave stars, few or many: never only the happy ones", () => {
    const after = (rating: RatingState, over = linked as Partial<RenderContext>) =>
      mount(renderScreen({ kind: "after" }, ctx({ ...over, rating })));
    // The screen is not even told how many stars it was
    const review = after("saved").querySelector<HTMLAnchorElement>("a.primary");
    expect(review?.href).toBe(LINKS.review);
    expect(review?.textContent).toContain("Review on Google Maps");
    expect(review?.textContent).toContain("(opens in a new tab)");
    expect(document.body.textContent).toContain("Kepykla will see your rating.");
    expect(after("idle").querySelector("a.primary")).toBeNull();
    expect(after("saved", {}).querySelector("a.primary")).toBeNull();
  });

  it("never lime: nothing on the invitation uses the READY colour", () => {
    const html = renderScreen(collected, ctx(linked));
    const block = html.slice(html.indexOf('<section class="thanks"'), html.indexOf("</section>"));
    expect(block).not.toMatch(/lime|ready/i);
  });

  it("a given rating fills the stars up to it and thanks the customer", () => {
    const c = mount(
      renderScreen(
        of(order({ status: "COLLECTED", queuePosition: null, rating: 3 })),
        ctx({ rating: "saved" }),
      ),
    );
    expect(c.querySelectorAll(".stars label.on")).toHaveLength(3);
    expect(c.querySelector<HTMLInputElement>('input[value="3"]')?.checked).toBe(true);
    expect(c.querySelector(".saved")?.textContent).toBe("Thank you! Kepykla will see your rating.");
  });

  it("a rating that could not be sent says so", () => {
    const c = mount(renderScreen(collected, ctx({ rating: "error" })));
    expect(c.querySelector('[role="alert"]')?.textContent).toContain("could not be sent");
  });

  it("only https links are ever shown; a bad one is left out", () => {
    const c = mount(
      renderScreen(
        { kind: "after" },
        ctx({
          rating: "saved",
          branch: {
            ...branch,
            links: { review: "javascript:alert(1)", instagram: "http://instagram.com/x" },
          },
        }),
      ),
    );
    expect(c.querySelector("a.primary")).toBeNull();
    expect(c.querySelector(".tile")).toBeNull();
    expect(safeLinkUrl("https://kepykla.lt")).toBe("https://kepykla.lt/");
    expect(safeLinkUrl("not a url")).toBeNull();
    expect(safeLinkUrl(null)).toBeNull();
  });

  it("lithuanian star names follow the plural rules", () => {
    const tl = createTranslate("lt", lt.customer as unknown as Messages);
    expect(tl("thanks.star", { count: 1 })).toBe("1 žvaigždutė iš 5");
    expect(tl("thanks.star", { count: 3 })).toBe("3 žvaigždutės iš 5");
  });
});

describe("many languages", () => {
  it("are a menu that opens without a script, each in its own name", async () => {
    const names = { lt: "Lietuvių", fr: "Français", en: "English", pl: "Polski", ar: "العربية" };
    const languages = Object.entries(names).map(([locale, name]) => ({
      locale,
      name,
      current: locale === "en",
    }));
    const connect: Screen = { kind: "connect", number: "", error: null, sending: false };
    const page = mount(renderScreen(connect, ctx({ languages: languages as never })));
    expect(page.querySelector("details.langs summary")?.textContent).toBe("EN");
    const links = [...page.querySelectorAll("details.langs a")];
    expect(links.map((a) => a.textContent)).toEqual(Object.values(names));
    expect(links[4]?.getAttribute("href")).toBe("?lang=ar");
    expect((await axe(page)).violations).toEqual([]);
  });
});
