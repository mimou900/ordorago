"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { GoButton } from "@/owner/ShopPage";

export function WelcomeBack({ orgId }: { orgId: string }) {
  const t = useTranslations("welcome");
  const tp = useTranslations("plans");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function start(as: "free" | "new-owner") {
    setBusy(true);
    setFailed(false);
    try {
      await api(`/v1/organizations/${orgId}/start`, { method: "POST", body: { as } });
    } catch (error) {
      // Decided already, on another tab: the home knows where to go
      if (!(error instanceof ApiError && error.status === 409)) {
        setFailed(true);
        setBusy(false);
        return;
      }
    }
    router.push("/owner");
  }

  // The old account has another email address: we never say which one
  async function openOld() {
    setBusy(true);
    await api("/v1/auth/sign-out", { method: "POST", body: {} }).catch(() => null);
    router.replace("/sign-in");
  }

  return (
    <>
      <div>
        <h1>{t("title")}</h1>
        <p className="mt-2.5 mb-0 text-[17px] text-text-secondary">{t("lede")}</p>
      </div>
      <div className="shop-end">
        <GoButton type="button" disabled={busy} onClick={openOld}>
          {t("old")}
        </GoButton>
        <button
          type="button"
          className="shop-second"
          disabled={busy}
          onClick={() => void start("free")}
        >
          {t("free")}
        </button>
        <a href="/owner/plans" className="quiet-link justify-self-center">
          {tp("see")}
        </a>
        <button
          type="button"
          className="quiet-link justify-self-center"
          disabled={busy}
          onClick={() => void start("new-owner")}
        >
          {t("newOwner")}
        </button>
        {failed ? <ErrorText>{t("failed")}</ErrorText> : null}
      </div>
    </>
  );
}
