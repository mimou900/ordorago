"use client";

// The two things on our admin page that can't be undone (decision 82): giving money back, and
// deleting a restaurant. Each asks once, inside the page, and says what will happen.
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { ApiError, api } from "@/lib/api";
import type { Payment, Restaurant } from "./types";

type Org = Pick<Restaurant, "id" | "name">;
const plain = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export function Payments({
  org,
  paying,
  onRefunded,
}: {
  org: Org;
  /** They have a paid plan now, so it can be stopped too. */
  paying: boolean;
  onRefunded: () => void;
}) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"load" | "refund" | null>(null);
  const url = `/v1/admin/organizations/${org.id}`;
  const load = useCallback(
    () =>
      api<{ payments?: Payment[] } | null>(`${url}/payments`).then(
        (answer) => setPayments(answer?.payments ?? []),
        // Without Stripe there is nothing to show, which is not the same as "no payments"
        () => setProblem("load"),
      ),
    [url],
  );
  useEffect(() => void load(), [load]);
  const money = (cents: number, currency: string) =>
    format.number(cents / 100, { style: "currency", currency: currency.toUpperCase() });

  async function refund(payment: Payment, stop: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`${url}/refund`, {
        method: "POST",
        body: { payment: payment.id, cents: payment.cents - payment.refundedCents, stop },
      });
      setAsked(null);
      onRefunded();
    } catch {
      setProblem("refund");
    }
    // Also after an error: some of it may have gone through
    await load();
    setBusy(false);
  }

  return (
    <section className="admin-money">
      <h2>{t("payments.title")}</h2>
      {problem === "load" ? (
        <p role="alert">{t("payments.unknown")}</p>
      ) : payments?.length === 0 ? (
        <p>{t("payments.none")}</p>
      ) : null}
      <ul>
        {payments?.map((p) => {
          const left = p.cents - p.refundedCents;
          return (
            <li key={p.id}>
              <span>
                <b>{money(p.cents, p.currency)}</b>
                <small>
                  {format.dateTime(new Date(p.paidAt), { dateStyle: "long" })}
                  {p.refundedCents ? (
                    <span className="admin-back">
                      {t("payments.back", { price: money(p.refundedCents, p.currency) })}
                    </span>
                  ) : null}
                </small>
              </span>
              {left > 0 && asked !== p.id ? (
                <button
                  type="button"
                  className="admin-small"
                  disabled={busy}
                  onClick={() => {
                    setAsked(p.id);
                    setProblem(null);
                  }}
                >
                  {t("payments.refund")}
                </button>
              ) : null}
              {left === 0 && paying ? (
                // The money went back but the plan goes on: by choice, or because Stripe stopped
                // answering in between. Asking again never gives money back twice
                <button
                  type="button"
                  className="admin-small"
                  disabled={busy}
                  onClick={() => void refund(p, true)}
                >
                  {t("payments.end")}
                </button>
              ) : null}
              {left > 0 && asked === p.id ? (
                <div className="admin-sure" role="group" aria-labelledby={`refund-${p.id}`}>
                  <b id={`refund-${p.id}`}>
                    {t("payments.sure", { price: money(left, p.currency), name: org.name })}
                  </b>
                  <p>{t("payments.note")}</p>
                  {paying ? (
                    <button
                      type="button"
                      className="admin-go"
                      disabled={busy}
                      onClick={() => void refund(p, true)}
                    >
                      {t("payments.stop")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={paying ? "admin-second" : "admin-go"}
                    disabled={busy}
                    onClick={() => void refund(p, false)}
                  >
                    {t(paying ? "payments.only" : "payments.yes")}
                  </button>
                  <button
                    type="button"
                    className="admin-small"
                    disabled={busy}
                    onClick={() => setAsked(null)}
                  >
                    {t("back")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {problem === "refund" ? <p role="alert">{t("payments.failed")}</p> : null}
    </section>
  );
}

export function DeleteRestaurant({ org, onDeleted }: { org: Org; onDeleted: () => void }) {
  const t = useTranslations("admin.delete");
  const ta = useTranslations("admin");
  const [asked, setAsked] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"failed" | "openOrders" | null>(null);
  const title = useId();

  if (!asked) {
    return (
      <button type="button" className="admin-stop" onClick={() => setAsked(true)}>
        {t("open")}
      </button>
    );
  }
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (plain(typed) !== plain(org.name)) return;
    setBusy(true);
    setProblem(null);
    try {
      await api(`/v1/admin/organizations/${org.id}/delete`, {
        method: "POST",
        body: { name: typed },
      });
      onDeleted();
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === "open_orders" ? "openOrders" : "failed",
      );
      setBusy(false);
    }
  }
  return (
    <form className="admin-sure" aria-labelledby={title} onSubmit={remove}>
      <b id={title}>{t("sure", { name: org.name })}</b>
      <p>{t("note")}</p>
      <label>
        <span>{t("type")}</span>
        <input
          className="admin-search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <button
        type="submit"
        className="admin-delete"
        disabled={busy || plain(typed) !== plain(org.name)}
      >
        {t("yes")}
      </button>
      <button type="button" className="admin-small" disabled={busy} onClick={() => setAsked(false)}>
        {ta("back")}
      </button>
      {problem ? <p role="alert">{t(problem)}</p> : null}
    </form>
  );
}
