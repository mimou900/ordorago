"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import type { OwnLogo } from "@/lib/server-api";
import type { Drawn } from "@/owner/look";
import { BackButton } from "@/owner/BackButton";
import { GoButton, ShopPage } from "@/owner/ShopPage";
import { CustomerPhone } from "./CustomerPhone";
import { ACCEPTS, open as openPicture, type Picked } from "./picture";

/** The restaurant's own logo, seen where customers will see it before it is saved. */
export function LogoEditor({
  orgId,
  name,
  look,
  url,
  open = openPicture,
}: {
  orgId: string;
  name: string;
  look: Drawn;
  /** The logo they have now. */
  url: string | null;
  open?: (file: File) => Promise<Picked>;
}) {
  const t = useTranslations("logo");
  const ts = useTranslations("shop");
  const [now, setNow] = useState(url);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [zoom, setZoom] = useState(1);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<"cant" | "failed" | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    setError(null);
    setSaved(false);
    try {
      const picture = await open(chosen);
      setDrawn(picture.draw(1));
      setPicked(picture);
      setZoom(1);
    } catch {
      setError("cant");
    }
  }

  async function send(png: string | null) {
    setBusy(true);
    setError(null);
    try {
      const answer = await api<OwnLogo>(`/v1/organizations/${orgId}/logo`, {
        method: "POST",
        body: { png },
      });
      setNow(answer.url);
      setPicked(null);
      setSaved(png !== null);
      if (!png) setDrawn(null);
    } catch {
      setError("failed");
    }
    setBusy(false);
  }

  const chooseFile = () => file.current?.click();
  return (
    <ShopPage
      look={look}
      name={name}
      back={<BackButton href="/owner" label={ts("back")} />}
      scene={<CustomerPhone name={name} logo={drawn ?? now} look={look} />}
    >
      <div role="status" className="flex flex-col gap-2">
        <h1>{t(saved ? "saved" : "title")}</h1>
        {saved ? null : <p className="m-0 text-[17px]">{t("lede")}</p>}
      </div>
      <input
        ref={file}
        type="file"
        accept={ACCEPTS}
        aria-label={t("pick")}
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          // The same file can be picked again
          e.target.value = "";
        }}
      />
      {picked ? (
        <label className="logo-size">
          <span>{t("size")}</span>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={zoom}
            aria-valuetext={`${Math.round(zoom * 100)} %`}
            onChange={(e) => {
              const next = Number(e.target.value);
              setZoom(next);
              setDrawn(picked.draw(next));
            }}
          />
        </label>
      ) : null}
      {error ? <ErrorText alert>{t(error)}</ErrorText> : null}
      <div className="shop-end">
        {picked && drawn ? (
          <GoButton
            type="button"
            disabled={busy}
            onClick={() => send(drawn.slice(drawn.indexOf(",") + 1))}
          >
            {t("save")}
          </GoButton>
        ) : saved ? (
          <a href="/owner" className="shop-go">
            {t("next")}
          </a>
        ) : null}
        <button
          type="button"
          className={picked || saved ? "shop-second" : "shop-go"}
          disabled={busy}
          onClick={chooseFile}
        >
          {t(picked || now ? "other" : "pick")}
        </button>
        {now && !picked ? (
          <button
            type="button"
            className="quiet-link justify-self-center"
            disabled={busy}
            onClick={() => send(null)}
          >
            {t("remove")}
          </button>
        ) : null}
      </div>
    </ShopPage>
  );
}
