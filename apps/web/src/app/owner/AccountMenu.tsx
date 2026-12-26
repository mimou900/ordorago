"use client";

// The owner's account, in the top corner where people look for it: their plan and the way out.
// Escape or a tap outside closes it.
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";

export function AccountMenu({ name, planHref }: { name: string; planHref?: string | null }) {
  const t = useTranslations("owner");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  async function signOut() {
    await api("/v1/auth/sign-out", { method: "POST", body: {} }).catch(() => null);
    router.replace("/sign-in");
  }

  return (
    <div className="shop-corner" ref={root}>
      <button
        ref={button}
        type="button"
        className="shop-account"
        aria-label={t("account")}
        title={t("account")}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
        </svg>
      </button>
      <div id={menuId} className="shop-menu" hidden={!open}>
        <p>{name}</p>
        {planHref ? <a href={planHref}>{t("plan")}</a> : null}
        <button type="button" onClick={() => void signOut()}>
          {t("signOut")}
        </button>
      </div>
    </div>
  );
}
