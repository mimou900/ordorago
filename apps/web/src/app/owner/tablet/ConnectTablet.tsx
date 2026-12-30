"use client";

// The owner's side: a QR code to scan with the tablet and 6 digits to type on it. A code works
// once, for 10 minutes; a new one comes by itself while the page is on screen. The page sees the
// tablet arrive by itself; until then nothing has to be pressed.
import { useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { qrSvg } from "@/lib/qr";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import { ReceiptQuestion, type ReceiptAnswer } from "@/owner/ReceiptQuestion";

const LOOK_EVERY_MS = 3_000;

/**
 * Their first screen, where the counter types the numbers: how they look comes first. Where
 * customers scan first, ORDORAGO gives the numbers and nothing is asked (decision 93).
 */
export function FirstTablet({
  scansFirst,
  ...props
}: Omit<Parameters<typeof ConnectTablet>[0], "settingUp"> & { scansFirst: boolean }) {
  const { branchId, name, look } = props;
  const [asked, setAsked] = useState(scansFirst);
  if (asked) return <ConnectTablet {...props} settingUp />;
  const keep = async (settings: ReceiptAnswer) => {
    await api(`/v1/branches/${branchId}`, { method: "PATCH", body: { settings } });
    setAsked(true);
  };
  return <ReceiptQuestion name={name} look={look} onAnswer={keep} />;
}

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
  const [code, setCode] = useState<{ code: string; secret: string; expiresAt: string } | null>(
    null,
  );
  const [connected, setConnected] = useState(false);
  const [failed, setFailed] = useState(false);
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
      setFailed(false);
    } catch (e) {
      setCode(null);
      if (e instanceof ApiError && e.status === 404) setByEmail(true);
      else setFailed(true);
    }
  }, [branchId, t]);

  const lookForNew = useCallback(async () => {
    const now = await api<{ id: string }[]>(`/v1/branches/${branchId}/devices`);
    before.current ??= new Set(now.map((d) => d.id));
    const known = before.current;
    const found = now.some((d) => !known.has(d.id));
    if (found) {
      setConnected(true);
      setFailed(false);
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
    const look = () => {
      if (document.visibilityState === "visible") void lookForNew().catch(() => false);
    };
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    // Back from the tablet's own page: look at once
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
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

  const place = (byEmail ? `${new URL(address).origin}/staff/setup` : address).replace(
    /^https?:\/\//,
    "",
  );
  const shown = code ? `${code.code.slice(0, 3)} ${code.code.slice(3)}` : "";
  const qr = code && !connected ? qrSvg(`${address}#${code.code}.${code.secret}`) : null;

  return (
    <ShopPage
      look={look}
      name={name}
      back={<BackButton href="/owner" label={t("back")} />}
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
      <h1>{t(connected ? "connected" : "connect")}</h1>
      <p role="status" className="sr-only">
        {connected ? t("connected") : ""}
      </p>
      {connected ? (
        <p className="m-0 text-[17px] text-text-secondary">{t("connectedNext")}</p>
      ) : (
        <>
          <p className="m-0 text-[17px] text-text-secondary">{t("what")}</p>
          <ol className="tab-steps">
            <li>
              <span>
                {t.rich(byEmail ? "openEmail" : "open", {
                  address: () => (
                    <bdi dir="ltr" className="tab-address">
                      {place.split("/").map((part, i) => (
                        <Fragment key={part}>
                          {i > 0 ? (
                            <>
                              /<wbr />
                            </>
                          ) : null}
                          {part}
                        </Fragment>
                      ))}
                    </bdi>
                  ),
                })}
              </span>
            </li>
            <li>
              {byEmail ? (
                <span>{t("byEmail")}</span>
              ) : (
                <span>
                  {t("typeCode")}
                  <span
                    className="shop-code block"
                    role="img"
                    aria-label={code ? [...code.code].join(" ") : t("wait")}
                  >
                    <bdi dir="ltr" aria-hidden="true">
                      {shown}
                    </bdi>
                  </span>
                </span>
              )}
            </li>
          </ol>
        </>
      )}
      {failed ? <ErrorText alert>{t("failed")}</ErrorText> : null}
      <div className="shop-end">
        {connected ? (
          <a href="/owner" className="shop-go">
            {t("next")}
          </a>
        ) : (
          <>
            {failed ? (
              <GoButton type="button" onClick={() => void newCode()}>
                {t("again")}
              </GoButton>
            ) : (
              <p className="tab-wait">
                <i aria-hidden="true" />
                {t("waiting")}
              </p>
            )}
            <a
              href={`/staff/setup?mine&location=${branchId}${settingUp ? "&then=owner" : ""}`}
              className="shop-second"
            >
              {t("thisDevice")}
            </a>
          </>
        )}
      </div>
    </ShopPage>
  );
}
