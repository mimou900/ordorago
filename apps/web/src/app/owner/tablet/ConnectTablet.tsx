"use client";

// The owner's side: a QR code to scan with the tablet and 6 digits to type on it. A code works
// once, for 10 minutes; a new one comes by itself while the page is on screen.
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { qrSvg } from "@/lib/qr";
import type { Drawn } from "@/owner/look";
import { GoButton, SETUP_STEPS, ShopPage, Steps } from "@/owner/ShopPage";

const LOOK_EVERY_MS = 3_000;

type Problem = "notYet" | "failed";

export function ConnectTablet({
  branchId,
  settingUp,
  look,
  name,
  address,
}: {
  branchId: string;
  settingUp: boolean;
  look: Drawn;
  name: string;
  /** What the tablet opens, e.g. https://ordorago.com/tablet */
  address: string;
}) {
  const t = useTranslations("tablet");
  const ts = useTranslations("shop");
  const [code, setCode] = useState<{ code: string; secret: string; expiresAt: string } | null>(
    null,
  );
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The live server from before the codes: the tablet signs in with the owner's email. */
  const [byEmail, setByEmail] = useState(false);
  /** The screens there were when this page opened: any other one is the new tablet. */
  const before = useRef<Set<string> | null>(null);

  const newCode = useCallback(async () => {
    try {
      setCode(
        await api(`/v1/branches/${branchId}/tablet-codes`, {
          method: "POST",
          body: { name: t("deviceName"), mode: "queue" },
        }),
      );
      setProblem(null);
    } catch (e) {
      setCode(null);
      if (e instanceof ApiError && e.status === 404) setByEmail(true);
      else setProblem("failed");
    }
  }, [branchId, t]);

  const lookForNew = useCallback(async () => {
    const now = await api<{ id: string }[]>(`/v1/branches/${branchId}/devices`);
    before.current ??= new Set(now.map((d) => d.id));
    const known = before.current;
    const found = now.some((d) => !known.has(d.id));
    if (found) {
      setConnected(true);
      setProblem(null);
    }
    return found;
  }, [branchId]);

  useEffect(() => {
    // The list first, so a tablet that connects at once still counts as new
    void lookForNew()
      .catch(() => false)
      .then(newCode);
  }, [lookForNew, newCode]);

  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void lookForNew().catch(() => false);
    }, LOOK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [connected, lookForNew]);

  useEffect(() => {
    if (!code || connected) return;
    const renew = () => {
      if (document.visibilityState === "visible" && Date.now() >= Date.parse(code.expiresAt)) {
        void newCode();
      }
    };
    const timer = window.setTimeout(renew, Math.max(0, Date.parse(code.expiresAt) - Date.now()));
    document.addEventListener("visibilitychange", renew);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [code, connected, newCode]);

  async function done() {
    if (connected || (await lookForNew().catch(() => false))) window.location.assign("/owner");
    else setProblem("notYet");
  }

  const shown = code ? `${code.code.slice(0, 3)} ${code.code.slice(3)}` : "";
  const qr = code && !connected ? qrSvg(`${address}#${code.code}.${code.secret}`) : null;

  return (
    <ShopPage
      look={look}
      name={name}
      stage={
        settingUp ? (
          <Steps now={5} total={SETUP_STEPS} label={ts("step", { now: 5, total: SETUP_STEPS })} />
        ) : undefined
      }
      scene={
        <svg className="shop" viewBox="0 0 400 300" aria-hidden="true">
          <path d="M160 262h80l16 38H144z" fill="#0B0C12" />
          <rect x="44" y="52" width="312" height="216" rx="24" fill="#0B0C12" />
          <rect x="54" y="62" width="292" height="196" rx="16" fill="#F6F4EE" />
          {qr ? (
            <image
              href={`data:image/svg+xml,${encodeURIComponent(qr)}`}
              x="105"
              y="65"
              width="190"
              height="190"
            />
          ) : null}
          {byEmail && !connected ? (
            <g fill="none" stroke="#14161F" strokeWidth="11" strokeLinejoin="round">
              <rect x="130" y="112" width="140" height="98" rx="16" />
              <path d="M136 122l64 50 64-50" strokeLinecap="round" />
            </g>
          ) : null}
          {connected ? (
            <path
              d="M160 162l28 28 54-60"
              fill="none"
              stroke="#14161F"
              strokeWidth="16"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
        </svg>
      }
    >
      <h1>{t("connect")}</h1>
      <p className="m-0 text-text-secondary">
        {t.rich(byEmail ? "howEmail" : "how", {
          address: (byEmail ? `${new URL(address).origin}/staff/setup` : address).replace(
            /^https?:\/\//,
            "",
          ),
          b: (chunks) => (
            <b dir="ltr" className="text-pearl">
              {chunks}
            </b>
          ),
        })}
      </p>
      {byEmail ? null : (
        <p
          className="shop-code"
          role="img"
          aria-label={code ? [...code.code].join(" ") : t("wait")}
        >
          <bdi dir="ltr" aria-hidden="true">
            {shown}
          </bdi>
        </p>
      )}
      <p role="status" className="sr-only">
        {connected ? t("connected") : ""}
      </p>
      {problem ? (
        <ErrorText alert>{t(byEmail && problem === "notYet" ? "notYetEmail" : problem)}</ErrorText>
      ) : null}
      <div className="shop-end">
        {problem === "failed" ? (
          <GoButton type="button" onClick={() => void newCode()}>
            {t("again")}
          </GoButton>
        ) : (
          <GoButton type="button" onClick={() => void done()}>
            {t("connected")}
          </GoButton>
        )}
        <div className="quiet-links pt-2">
          <a href="/staff/setup?stay" className="quiet-link">
            {t("thisDevice")}
          </a>
          <a href="/owner" className="quiet-link">
            {t("back")}
          </a>
        </div>
      </div>
    </ShopPage>
  );
}
