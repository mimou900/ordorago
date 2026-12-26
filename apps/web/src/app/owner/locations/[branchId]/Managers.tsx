"use client";

// A card of the settings: the location's managers and invitations still
// waiting. Owners invite by email, cancel and remove; managers only see the list. No dialogs:
// each change is said in words, and the person can be invited again.
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useState, type FormEvent } from "react";
import { ErrorText, Hint } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { GoButton } from "@/owner/ShopPage";
import { Fold } from "./Fold";

interface Manager {
  userId: string;
  name: string;
  email: string;
}
interface Invitation {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}
interface Team {
  canInvite: boolean;
  managers: Manager[];
  invitations: Invitation[];
}

type Problem = "email" | "alreadyMember" | "alreadyInvited" | "limit" | "email_failed" | "failed";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function Managers({ branchId }: { branchId: string }) {
  const t = useTranslations("settings.team");
  const locale = useLocale();
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [gone, setGone] = useState<Record<string, string>>({});
  const ids = { email: useId(), hint: useId(), error: useId() };

  useEffect(() => {
    api<Team>(`/v1/branches/${branchId}/managers`).then(setTeam, () => setProblem("failed"));
  }, [branchId]);

  const ago = (iso: string) => {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (minutes < 60) return rtf.format(-Math.max(0, minutes), "minute");
    if (minutes < 48 * 60) return rtf.format(-Math.round(minutes / 60), "hour");
    return rtf.format(-Math.round(minutes / 1440), "day");
  };
  const daysLeft = (iso: string) =>
    Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / (24 * 60 * 60_000)));

  async function onInvite(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!EMAIL.test(address)) {
      setProblem("email");
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      const invitation = await api<Invitation>(`/v1/branches/${branchId}/invitations`, {
        method: "POST",
        body: { email: address },
      });
      setTeam((current) =>
        current
          ? {
              ...current,
              invitations: [
                ...current.invitations.filter((i) => i.email !== invitation.email),
                invitation,
              ],
            }
          : current,
      );
      setEmail("");
      setStatus(t("sent", { email: invitation.email }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setProblem(
        code === "already_member"
          ? "alreadyMember"
          : code === "already_invited"
            ? "alreadyInvited"
            : code === "invitations_limit"
              ? "limit"
              : code === "email_failed"
                ? "email_failed"
                : code === "invalid_request"
                  ? "email"
                  : "failed",
      );
    } finally {
      setPending(false);
    }
  }

  async function remove(manager: Manager) {
    try {
      await api(`/v1/branches/${branchId}/managers/${encodeURIComponent(manager.userId)}/remove`, {
        method: "POST",
      });
      const name = manager.name || manager.email;
      setGone((g) => ({ ...g, [manager.userId]: t("removed", { name }) }));
      setStatus(t("removed", { name }));
    } catch {
      setProblem("failed");
    }
  }

  async function cancel(invitation: Invitation) {
    try {
      await api(`/v1/invitations/${invitation.id}/cancel`, { method: "POST" });
      setGone((g) => ({ ...g, [invitation.id]: t("cancelled", { email: invitation.email }) }));
      setStatus(t("cancelled", { email: invitation.email }));
    } catch {
      setProblem("failed");
    }
  }

  const emailProblem =
    problem && problem !== "failed" && problem !== "email_failed" ? problem : null;

  return (
    <Fold
      icon="key"
      colours="pizza"
      title={t("title")}
      now={team?.managers.length ? String(team.managers.length) : null}
      lede={t("lede")}
    >
      <p role="status" className="sr-only">
        {status}
      </p>
      {team && team.managers.length === 0 && team.invitations.length === 0 ? (
        <Hint>{t("none")}</Hint>
      ) : null}
      {team ? (
        <ul className="set-list">
          {team.managers.map((m) => (
            <li key={m.userId} data-gone={gone[m.userId] ? true : undefined}>
              <div className="min-w-0">
                <p className="font-semibold">{m.name || m.email}</p>
                <p>{gone[m.userId] ?? m.email}</p>
              </div>
              {team.canInvite && !gone[m.userId] ? (
                <button
                  type="button"
                  className="set-act"
                  aria-label={t("removeLabel", { name: m.name || m.email })}
                  onClick={() => void remove(m)}
                >
                  {t("remove")}
                </button>
              ) : null}
            </li>
          ))}
          {team.invitations.map((i) => (
            <li key={i.id} data-gone>
              <div className="min-w-0">
                <p className="font-semibold">{i.email}</p>
                <p>
                  {gone[i.id] ??
                    t("invited", { when: ago(i.createdAt), days: daysLeft(i.expiresAt) })}
                </p>
              </div>
              {team.canInvite && !gone[i.id] ? (
                <button
                  type="button"
                  className="set-act"
                  aria-label={t("cancelLabel", { email: i.email })}
                  onClick={() => void cancel(i)}
                >
                  {t("cancel")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {problem === "failed" || problem === "email_failed" ? (
        <ErrorText alert>{t(`errors.${problem}`)}</ErrorText>
      ) : null}
      {team?.canInvite ? (
        <form noValidate onSubmit={onInvite} className="grid gap-3">
          <div className="grid gap-2">
            <label className="shop-field">
              <span>{t("invite")}</span>
              <input
                id={ids.email}
                type="email"
                autoComplete="off"
                inputMode="email"
                placeholder="name@restaurant.com"
                value={email}
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={emailProblem !== null || undefined}
                aria-describedby={emailProblem ? `${ids.error} ${ids.hint}` : ids.hint}
              />
            </label>
            {emailProblem ? (
              <ErrorText id={ids.error}>{t(`errors.${emailProblem}`)}</ErrorText>
            ) : null}
            <Hint id={ids.hint}>{t("inviteHint")}</Hint>
          </div>
          <GoButton type="submit" disabled={pending}>
            {t("send")}
          </GoButton>
        </form>
      ) : null}
    </Fold>
  );
}
