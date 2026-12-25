"use client";

// My team (docs/design/counter-and-team.html, decision 64). The system makes each PIN and shows
// it once, before Save. Removing has no dialog but an Undo. Owners and managers are listed too:
// they sign in with their email, so they have no PIN here.
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { foodOf } from "@ordorago/shared/foods";
import { paletteStyle } from "@/owner/look";
import { GoButton } from "@/owner/ShopPage";
import { newPin } from "./pin";

interface Person {
  id: string;
  displayName: string;
}
interface Team {
  people: { id: string; name: string | null; role: "owner" | "manager" }[];
  staff: Person[];
  lastCancelled: { name: string; number: string; at: string } | null;
}
/** Adding someone, or a new PIN for someone already here. */
type Form = { pin: string; person: Person | null };
type Problem = "nameRequired" | "taken" | "limit" | "failed";

/** Never red: that means cancelled or an error (decision 64). */
const COLOURS = ["cafe", "sushi", "burger", "noodles", "donut", "tacos", "other", "ice"] as const;

const problemOf = (e: unknown): Problem =>
  e instanceof ApiError && e.code === "pin_taken"
    ? "taken"
    : e instanceof ApiError && e.status === 429
      ? "limit"
      : "failed";

export function StaffPins({ branchId, timeZone }: { branchId: string; timeZone: string }) {
  const t = useTranslations("staff.pins");
  const format = useFormatter();
  const [team, setTeam] = useState<Team | null>(null);
  const [allowed, setAllowed] = useState(true);
  /** The live server from before this page: PINs only, no new PIN and no undo. */
  const [basic, setBasic] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const [gone, setGone] = useState<Person[]>([]);
  const [status, setStatus] = useState("");
  /** A list action that failed, in words. */
  const [listError, setListError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLFormElement>(null);
  const colourOf = useRef(new Map<string, (typeof COLOURS)[number]>());
  const ids = { error: useId() };

  const load = useCallback(
    () =>
      api<Team>(`/v1/branches/${branchId}/team`)
        .catch(async (e: unknown) => {
          if (!(e instanceof ApiError) || e.status !== 404) throw e;
          const staff = await api<Person[]>(`/v1/branches/${branchId}/staff-pins`);
          setBasic(true);
          return { people: [], staff, lastCancelled: null };
        })
        .then(setTeam, (e: unknown) => {
          if (e instanceof ApiError && e.status === 403) setAllowed(false);
          else setProblem("failed");
        }),
    [branchId],
  );
  useEffect(() => {
    void load();
    // On a computer the form stands beside the list, as drawn
    if (window.matchMedia?.("(min-width: 760px)").matches) setForm({ pin: newPin(), person: null });
  }, [load]);

  /** Everyone keeps their colour while the page is open, whoever comes or goes. */
  const colour = (id: string) => {
    const known = colourOf.current;
    if (!known.has(id)) known.set(id, COLOURS[known.size % COLOURS.length] ?? "cafe");
    return paletteStyle(foodOf(known.get(id) ?? "cafe"));
  };

  function open(person: Person | null) {
    setForm({ pin: newPin(), person });
    setName(person?.displayName ?? "");
    setProblem(null);
    setStatus("");
    // After the form is drawn
    setTimeout(() => {
      if (person) saveRef.current?.querySelector("button")?.focus();
      else nameRef.current?.focus();
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!form || pending) return;
    const { pin, person } = form;
    if (!person && !name.trim()) {
      setProblem("nameRequired");
      nameRef.current?.focus();
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      const saved = person
        ? await api<Person>(`/v1/staff-pins/${person.id}/pin`, { method: "POST", body: { pin } })
        : await api<Person>(`/v1/branches/${branchId}/staff-pins`, {
            method: "POST",
            body: { displayName: name.trim(), pin },
          });
      setTeam(
        (now) =>
          now && {
            ...now,
            staff: person
              ? now.staff.map((p) => (p.id === person.id ? saved : p))
              : [...now.staff, saved],
          },
      );
      // A new PIN is a new entry for the same person: same colour
      const same = person && colourOf.current.get(person.id);
      if (same) colourOf.current.set(saved.id, same);
      setStatus(t("saved", { name: saved.displayName }));
      setForm(null);
      setName("");
      heading.current?.focus();
    } catch (e) {
      const what = problemOf(e);
      setProblem(what);
      if (what === "taken") setForm({ pin: newPin(), person });
    } finally {
      setPending(false);
    }
  }

  async function remove(person: Person) {
    setListError("");
    try {
      await api(`/v1/staff-pins/${person.id}/remove`, { method: "POST" });
      setTeam((now) => now && { ...now, staff: now.staff.filter((p) => p.id !== person.id) });
      if (!basic) setGone((list) => [...list, person]);
      if (form?.person?.id === person.id) setForm(null);
      setStatus(t("removed", { name: person.displayName }));
      // The row is gone: keep focus on the page instead of losing it
      heading.current?.focus();
    } catch {
      setListError(t("failed"));
    }
  }

  const last = gone.at(-1);
  async function undo(person: Person) {
    setListError("");
    try {
      await api(`/v1/staff-pins/${person.id}/restore`, { method: "POST" });
      setGone((list) => list.filter((p) => p.id !== person.id));
      setStatus(t("restored", { name: person.displayName }));
      heading.current?.focus();
      await load();
    } catch (e) {
      const lost = e instanceof ApiError && (e.status === 409 || e.status === 404);
      if (lost) setGone((list) => list.filter((p) => p.id !== person.id));
      setListError(lost ? t("undoTaken", { name: person.displayName }) : t("failed"));
    }
  }

  const row = (id: string, who: string, role: "owner" | "manager" | "staff", person?: Person) => (
    <li key={id} className="team-person" style={colour(id)}>
      <span className="team-letter" aria-hidden="true">
        {([...who][0] ?? "?").toLocaleUpperCase()}
      </span>
      <span className="min-w-0">
        <b data-long={[...who].length > 16 || undefined}>{who}</b>
        <small>{t(role)}</small>
      </span>
      {person ? (
        <span className="team-acts">
          {basic ? null : (
            <button
              type="button"
              aria-label={t("newPinLabel", { name: who })}
              onClick={() => open(person)}
            >
              {t("newPin")}
            </button>
          )}
          <button
            type="button"
            className="team-remove"
            aria-label={t("removeLabel", { name: who })}
            onClick={() => void remove(person)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6 6 18"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </span>
      ) : null}
    </li>
  );

  return (
    <div className="shop-page team-page">
      <main id="main" className="team">
        <h1 ref={heading} tabIndex={-1}>
          {t("title")}
        </h1>
        <p className="team-lede">{t("lede")}</p>
        <p role="status" className="sr-only">
          {status}
        </p>
        {!allowed ? (
          <ErrorText alert>{t("notAllowed")}</ErrorText>
        ) : !team ? (
          problem ? (
            <ErrorText alert>{t("failed")}</ErrorText>
          ) : null
        ) : (
          <div className="team-two">
            <ul className="team-people">
              {team.people.map((p) => row(p.id, p.name ?? t(p.role), p.role))}
              {team.staff.map((p) => row(p.id, p.displayName, "staff", p))}
            </ul>
            <div className="team-side">
              {form ? (
                <form
                  ref={saveRef}
                  method="post"
                  noValidate
                  className="team-form"
                  onSubmit={onSubmit}
                >
                  <label>
                    {t("name")}
                    <input
                      ref={nameRef}
                      value={name}
                      readOnly={form.person !== null}
                      maxLength={40}
                      autoComplete="off"
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={problem === "nameRequired" || undefined}
                      aria-describedby={problem === "nameRequired" ? ids.error : undefined}
                    />
                  </label>
                  {problem === "nameRequired" ? (
                    <ErrorText id={ids.error}>{t("nameRequired")}</ErrorText>
                  ) : null}
                  <span className="sr-only">{t("pin", { digits: [...form.pin].join(" ") })}</span>
                  <div className="team-pin" dir="ltr" aria-hidden="true">
                    {[...form.pin].map((d, i) => (
                      <b key={i}>{d}</b>
                    ))}
                  </div>
                  {problem && problem !== "nameRequired" ? (
                    <ErrorText alert>{t(problem)}</ErrorText>
                  ) : null}
                  <p>{t("once")}</p>
                  <GoButton type="submit" disabled={pending}>
                    {t("submit")}
                  </GoButton>
                </form>
              ) : (
                <GoButton type="button" onClick={() => open(null)}>
                  {t("add")}
                </GoButton>
              )}
              {listError ? <ErrorText alert>{listError}</ErrorText> : null}
              {last ? (
                <button type="button" className="team-undo" onClick={() => void undo(last)}>
                  {t("undo", { name: last.displayName })}
                </button>
              ) : null}
              {team.lastCancelled ? (
                <p className="team-log">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  <span>
                    {t("cancelled", {
                      name: team.lastCancelled.name,
                      number: team.lastCancelled.number,
                    })}
                    {" · "}
                    {format.dateTime(new Date(team.lastCancelled.at), {
                      hourCycle: "h23",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone,
                    })}
                  </span>
                </p>
              ) : null}
            </div>
          </div>
        )}
        <div className="quiet-links">
          <a href="/owner" className="quiet-link">
            {t("back")}
          </a>
        </div>
      </main>
    </div>
  );
}
