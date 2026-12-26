"use client";

// Our own admin (decision 65, docs/design/admin.html): restaurants to check, all of them, and
// whether everything runs. Nothing leaves before the undo time is over.
import { FIX_FIELDS, type FixField } from "@ordorago/shared/schemas";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { API_URL } from "@/lib/api";
import { draw } from "@/owner/look";
import { Dish } from "@/owner/Shop";
import { checksOf, type Check } from "./checks";
import { DeleteRestaurant, Payments } from "./Money";
import type { Health, Restaurant, ToCheck } from "./types";

const UNDO_MS = 8000;
const FILTERS = ["all", "trial", "paying", "free", "paused"] as const;
type Filter = (typeof FILTERS)[number];
type Tab = "check" | "all" | "health";
type View = { tab: Tab; id: string | null };

/** The page is in the address, so the phone's back button works: #all, #all/<id>. */
function readView(): View {
  const [tab, id] = location.hash.slice(1).split("/");
  return { tab: tab === "all" || tab === "health" ? tab : "check", id: id || null };
}

interface Pending {
  orgId: string;
  text: string;
  path: string;
  body: object;
}

export function Admin(props: {
  toCheck: ToCheck[];
  restaurants: Restaurant[];
  health: Health;
  now: number;
}) {
  const t = useTranslations("admin");
  const router = useRouter();
  const [view, setView] = useState<View>({ tab: "check", id: null });
  const [pending, setPending] = useState<Pending | null>(null);
  /** On its way: it can't be undone any more. */
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<"failed" | "noEmail" | "notSettled" | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const waiting = useRef<Pending | null>(null);

  useEffect(() => {
    const read = () => {
      setView(readView());
      window.scrollTo(0, 0);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  /** Sends what waited for its undo time. "keepalive": also when the page is being closed. */
  const send = useCallback(async () => {
    const now = waiting.current;
    if (!now) return;
    waiting.current = null;
    setSending(true);
    const outcome = await fetch(`${API_URL}/v1/admin/organizations/${now.orgId}/${now.path}`, {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(now.body),
    }).then(
      async (r) => {
        if (!r.ok) return "failed";
        const answer = (await r.json().catch(() => null)) as {
          emailed?: boolean;
          settled?: boolean;
        } | null;
        if (answer?.settled === false) return "notSettled";
        return answer?.emailed === false ? "noEmail" : null;
      },
      () => "failed" as const,
    );
    setProblem(outcome);
    // The next one may be waiting already
    if (!waiting.current) setSending(false);
    // Together with the fresh list, so a decided restaurant never flashes back
    startTransition(() => {
      router.refresh();
      setPending((p) => (p === now ? null : p));
    });
  }, [router]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => void send(), UNDO_MS);
    const leave = () => void send();
    window.addEventListener("pagehide", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
    };
  }, [pending, send]);

  const act = (next: Pending, back: string) => {
    // One waits at a time: the earlier one can't be undone any more
    void send();
    waiting.current = next;
    setSending(false);
    setProblem(null);
    setSaid(null);
    setPending(next);
    location.hash = back;
  };
  const undo = () => {
    waiting.current = null;
    setPending(null);
  };

  // Shown as it will be, until it is undone
  const decided = pending && pending.path !== "pause" ? pending.orgId : null;
  const toCheck = props.toCheck.filter((o) => o.id !== decided && o.fix.length === 0);
  const asked = props.toCheck.filter((o) => o.id !== decided && o.fix.length > 0);
  const restaurants = props.restaurants.map((r) =>
    pending?.path === "pause" && pending.orgId === r.id ? { ...r, paused: !r.paused } : r,
  );
  const checking =
    view.tab === "check"
      ? props.toCheck.find((o) => o.id === view.id && o.id !== decided)
      : undefined;
  const one = view.tab === "all" ? restaurants.find((r) => r.id === view.id) : undefined;

  return (
    <div className="admin">
      <nav aria-label={t("nav")}>
        {(["check", "all", "health"] as const).map((tab) => (
          <a key={tab} href={`#${tab}`} aria-current={view.tab === tab ? "page" : undefined}>
            {t(`tabs.${tab}`)}
            {tab === "check" && toCheck.length ? <i>{toCheck.length}</i> : null}
          </a>
        ))}
      </nav>
      <main id="main">
        {checking ? (
          <CheckOne key={checking.id} org={checking} now={props.now} act={act} />
        ) : one ? (
          <RestaurantOne
            key={one.id}
            org={one}
            act={act}
            done={(text, back) => {
              setProblem(null);
              setSaid(text);
              if (back) location.hash = back;
              router.refresh();
            }}
          />
        ) : view.tab === "all" ? (
          <All restaurants={restaurants} />
        ) : view.tab === "health" ? (
          <HealthList health={props.health} now={props.now} />
        ) : (
          <Home toCheck={toCheck} asked={asked} restaurants={restaurants} health={props.health} />
        )}
      </main>
      <div className="admin-undo" role="status">
        {pending ? (
          <p>
            <span>{pending.text}</span>
            {sending ? null : (
              <button type="button" onClick={undo}>
                {t("undo")}
              </button>
            )}
          </p>
        ) : problem || said ? (
          <p>{problem ? t(problem) : said}</p>
        ) : null}
      </div>
    </div>
  );
}

type Act = (next: Pending, back: string) => void;

const Plate = ({ look }: { look: ToCheck["look"] }) => {
  const d = draw(look);
  return (
    <span className="admin-plate" style={{ background: d.plate }}>
      <Dish art={d.art} />
    </span>
  );
};
const colours = (look: ToCheck["look"]) => {
  const d = draw(look);
  return { background: d.card, color: d.ink } as CSSProperties;
};

function Card({
  org,
  lines,
  heading,
}: {
  org: Pick<ToCheck, "name" | "look">;
  lines: ReactNode[];
  heading?: boolean;
}) {
  return (
    <>
      <span className="admin-words">
        {heading ? <h1>{org.name}</h1> : <b>{org.name}</b>}
        {lines.map((line, i) => (
          <span key={i}>{line}</span>
        ))}
      </span>
      <Plate look={org.look} />
    </>
  );
}

function Home({
  toCheck,
  asked,
  restaurants,
  health,
}: {
  toCheck: ToCheck[];
  asked: ToCheck[];
  restaurants: Restaurant[];
  health: Health;
}) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const country = useCountry();
  const paying = restaurants.filter((r) => isPaying(r)).length;
  const orders = restaurants.reduce((n, r) => n + r.orders, 0);
  return (
    <>
      <h1>{toCheck.length ? t("toCheck", { count: toCheck.length }) : t("allChecked")}</h1>
      <div className="admin-grid">
        {toCheck.length ? (
          <ul className="admin-new">
            {toCheck.map((o) => {
              const bad = checksOf(o).filter((c) => !c.good).length;
              return (
                <li key={o.id}>
                  <a href={`#check/${o.id}`} className="admin-card" style={colours(o.look)}>
                    <Card
                      org={o}
                      lines={[
                        country(o.country),
                        bad ? t("toLookAt", { count: bad }) : t("nothingOdd"),
                      ]}
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="admin-empty">
            <h2>{t("noneWaiting")}</h2>
            <p>{t("weEmail")}</p>
          </div>
        )}
        <div className="admin-side">
          <a href="#health" className="admin-line">
            <i data-state={health.alertsOnTime ? "ok" : "bad"} />
            {t(health.alertsOnTime ? "works" : "late")}
          </a>
          <Numbers
            items={[
              [restaurants.length, t("restaurants", { count: restaurants.length })],
              [paying, t("paying")],
              [format.number(orders), t("ordersToday", { count: orders })],
            ]}
          />
          {asked.map((o) => (
            <a key={o.id} href={`#check/${o.id}`} className="admin-line">
              <i data-state="warn" />
              {t("waitingOwner", { name: o.name })}
            </a>
          ))}
          {restaurants
            .filter((r) => r.fewScans && !r.paused)
            .map((r) => (
              <a key={r.id} href={`#all/${r.id}`} className="admin-line">
                <i data-state="warn" />
                {t("fewScans", { name: r.name })}
              </a>
            ))}
        </div>
      </div>
    </>
  );
}

const Numbers = ({ items }: { items: [ReactNode, string][] }) => (
  <ul className="admin-numbers">
    {items.map(([n, label]) => (
      <li key={label}>
        <b>{n}</b>
        <span>{label}</span>
      </li>
    ))}
  </ul>
);

function CheckOne({ org, now, act }: { org: ToCheck; now: number; act: Act }) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const country = useCountry();
  const checks = checksOf(org);
  const [fix, setFix] = useState<ReadonlySet<FixField> | null>(null);
  const decide = (decision: "approved" | "rejected", newOwner = false) =>
    act(
      {
        orgId: org.id,
        text: t(decision, { name: org.name }),
        path: "decide",
        body: { decision, newOwner, submittedAt: org.submittedAt },
      },
      "check",
    );
  const suspect = (): FixField[] =>
    checks.flatMap((c): FixField[] =>
      c.good
        ? []
        : c.id === "company"
          ? ["companyNumber"]
          : c.id === "website"
            ? ["websiteUrl"]
            : c.id === "phone"
              ? ["phone"]
              : [],
    );
  return (
    <div className="admin-grid">
      <div className="admin-side">
        <div className="admin-card" style={colours(org.look)}>
          <Card
            org={org}
            heading
            lines={[
              country(org.country),
              org.submittedAt
                ? t("sent", { ago: format.relativeTime(new Date(org.submittedAt), now) })
                : null,
            ]}
          />
        </div>
        {fix ? null : (
          <div className="admin-acts">
            <button type="button" className="admin-go" onClick={() => decide("approved")}>
              {t(org.earlier ? "approveFree" : "approve")}
            </button>
            {org.earlier && org.newOwner ? (
              <button
                type="button"
                className="admin-second"
                onClick={() => decide("approved", true)}
              >
                {t("approveNewOwner")}
              </button>
            ) : null}
            <button
              type="button"
              className="admin-second"
              onClick={() => setFix(new Set(suspect()))}
            >
              {t("askFix")}
            </button>
            <button type="button" className="admin-stop" onClick={() => decide("rejected")}>
              {t("refuse")}
            </button>
          </div>
        )}
      </div>
      {fix ? (
        <div className="admin-side">
          <h2>{t("whatFix")}</h2>
          {FIX_FIELDS.map((field) => (
            <button
              key={field}
              type="button"
              className="admin-pick"
              aria-pressed={fix.has(field)}
              onClick={() => {
                const next = new Set(fix);
                if (!next.delete(field)) next.add(field);
                setFix(next);
              }}
            >
              {t(`fields.${field}`)}
              {fix.has(field) ? <Tick /> : null}
            </button>
          ))}
          <button
            type="button"
            className="admin-go"
            disabled={fix.size === 0}
            onClick={() =>
              act(
                {
                  orgId: org.id,
                  text: t("fixSent", { name: org.name }),
                  path: "ask-fix",
                  body: { fields: [...fix] },
                },
                "check",
              )
            }
          >
            {t("sendFix")}
          </button>
          <button type="button" className="admin-small" onClick={() => setFix(null)}>
            {t("back")}
          </button>
        </div>
      ) : (
        <ul className="admin-checks">
          {checks.map((c) => (
            <CheckRow key={c.id} check={c} />
          ))}
          <li>
            <span aria-hidden="true" />
            <span>
              <b>{t("owner")}</b>
              <small>{org.owners.join(", ")}</small>
            </span>
          </li>
        </ul>
      )}
    </div>
  );
}

function CheckRow({ check: c }: { check: Check }) {
  const t = useTranslations("admin");
  const title =
    c.id === "trial" ? t(`checks.trial.${c.note}Title`) : (c.value ?? t(`checks.${c.id}.missing`));
  return (
    <li>
      <span className="admin-mark" data-good={c.good || undefined}>
        {c.good ? <Tick /> : <Bang />}
        <span className="sr-only">{t(c.good ? "looksRight" : "lookAtIt")}</span>
      </span>
      <span>
        <b>{title}</b>
        <small>
          {c.id === "trial" && c.value
            ? t(`checks.trial.${c.note}`, { name: c.value })
            : t(`checks.${c.id}.${c.note}`)}
        </small>
      </span>
      {c.href ? (
        <a
          href={c.href}
          className="admin-small"
          aria-label={t("openCheck", { what: t(`checks.${c.id}.name`) })}
          {...(c.href.startsWith("tel:") ? {} : { target: "_blank", rel: "noreferrer noopener" })}
        >
          {t(`checks.${c.id}.go`)}
        </a>
      ) : null}
    </li>
  );
}

const isPaying = (r: Restaurant) => r.plan === "pro" || r.plan === "own";
const FITS: Record<Filter, (r: Restaurant) => boolean> = {
  all: () => true,
  trial: (r) => r.plan === "trial" && !r.paused,
  paying: (r) => isPaying(r) && !r.paused,
  free: (r) => (r.plan === "free" || r.plan === "pilot") && !r.paused,
  paused: (r) => r.paused,
};

function usePlanLine() {
  const t = useTranslations("admin");
  const ts = useTranslations("shop");
  return (r: Restaurant) =>
    r.paused
      ? t("paused")
      : r.plan === "pilot"
        ? t("pilot")
        : r.daysLeft !== null
          ? ts("freeDays", { count: r.daysLeft })
          : ts(`plans.${r.plan}`);
}

function All({ restaurants }: { restaurants: Restaurant[] }) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const planLine = usePlanLine();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const found = restaurants.filter((r) => FITS[filter](r) && plain(r.name).includes(plain(query)));
  return (
    <>
      <h1>{t("tabs.all")}</h1>
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        className="admin-search"
        aria-label={t("find")}
        placeholder={t("find")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="admin-filters" role="group" aria-label={t("filter")}>
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`filters.${f}`)}
          </button>
        ))}
      </div>
      {found.length ? (
        <ul className="admin-list">
          {found.map((r) => (
            <li key={r.id}>
              <a href={`#all/${r.id}`}>
                <Plate look={r.look} />
                <span>
                  <b>{r.name}</b>
                  <small data-state={r.paused ? "bad" : r.fewScans ? "warn" : undefined}>
                    {r.fewScans && !r.paused
                      ? t("scanned", { orders: r.orders, scanned: r.scanned })
                      : planLine(r)}
                  </small>
                </span>
                <span className="admin-count">
                  <b>{format.number(r.orders)}</b>
                  <small>{t("today")}</small>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <div className="admin-empty">
          <h2>{t("nothing")}</h2>
        </div>
      )}
    </>
  );
}

function RestaurantOne({
  org,
  act,
  done,
}: {
  org: Restaurant;
  act: Act;
  /** Something that can't be undone is done: say so, and leave the page if it is gone. */
  done: (text: string, back?: string) => void;
}) {
  const t = useTranslations("admin");
  const country = useCountry();
  const planLine = usePlanLine();
  const pause = () =>
    act(
      {
        orgId: org.id,
        text: t(org.paused ? "started" : "isPaused", { name: org.name }),
        path: "pause",
        body: { paused: !org.paused },
      },
      `all/${org.id}`,
    );
  return (
    <div className="admin-grid">
      <div className="admin-side">
        <div className="admin-card" style={colours(org.look)}>
          <Card org={org} heading lines={[country(org.country), planLine(org)]} />
        </div>
        <Numbers
          items={[
            [org.orders, t("ordersToday", { count: org.orders })],
            [org.scanned, t("scannedToday")],
            [org.tablets, t("tablets", { count: org.tablets })],
          ]}
        />
      </div>
      <div className="admin-acts">
        {org.phone ? (
          <a href={`tel:${org.phone.replace(/[^\d+]/g, "")}`} className="admin-go">
            {t("callOwner")}
          </a>
        ) : null}
        {org.owners[0] ? (
          <a href={`mailto:${org.owners.join(",")}`} className="admin-second">
            {t("writeOwner")}
          </a>
        ) : null}
        <button
          type="button"
          className={org.paused ? "admin-second" : "admin-stop"}
          onClick={pause}
        >
          {t(org.paused ? "start" : "pause")}
        </button>
        <p className="admin-note">{t(org.paused ? "pausedNote" : "pauseNote")}</p>
        <Payments
          org={org}
          paying={isPaying(org)}
          onRefunded={() => done(t("refunded", { name: org.name }))}
        />
        <DeleteRestaurant
          org={org}
          onDeleted={() => done(t("deleted", { name: org.name }), "all")}
        />
      </div>
    </div>
  );
}

function HealthList({ health, now }: { health: Health; now: number }) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const ago = (at: string | null) => (at ? format.relativeTime(new Date(at), now) : null);
  const order = ago(health.lastOrderAt);
  const alert = ago(health.lastAlertAt);
  const rows = [
    {
      id: "orders",
      good: true,
      note: order ? t("health.lastOrder", { ago: order }) : t("health.none"),
    },
    {
      id: "alerts",
      good: health.alertsOnTime,
      note: health.alertsOnTime
        ? alert
          ? t("health.lastAlert", { ago: alert })
          : t("health.none")
        : t("health.late"),
    },
    { id: "database", good: true, note: t("health.ms", { ms: health.databaseMs }) },
  ];
  return (
    <>
      <h1>{t(health.alertsOnTime ? "works" : "late")}</h1>
      <ul className="admin-checks">
        {rows.map((row) => (
          <li key={row.id}>
            <span className="admin-mark" data-good={row.good || undefined}>
              {row.good ? <Tick /> : <Bang />}
            </span>
            <span>
              <b>{t(`health.${row.id}`)}</b>
              <small>{row.note}</small>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function useCountry() {
  const format = useFormatter();
  return (code: string) => format.displayName(code, { type: "region" }) ?? code;
}

const Tick = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 13 4.5 4.5L19 7" />
  </svg>
);
const Bang = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.6"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M12 5v8M12 18.5v.1" />
  </svg>
);
