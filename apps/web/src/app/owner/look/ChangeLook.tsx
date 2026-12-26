"use client";

import type { Look } from "@ordorago/shared/looks";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { CookPicker } from "@/owner/CookPicker";
import { rememberLook } from "@/owner/look-cookie";

export function ChangeLook({ org }: { org: { id: string; name: string; look: Look | null } }) {
  const t = useTranslations("shop");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(look: Look) {
    setBusy(true);
    setFailed(false);
    try {
      await api(`/v1/organizations/${org.id}`, { method: "PATCH", body: { look } }).catch(
        (e: unknown) => {
          // The live server can't keep it yet
          if (!(e instanceof ApiError) || e.status !== 404) throw e;
          rememberLook(org.id, look);
        },
      );
      router.push("/owner");
      router.refresh();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <CookPicker
      chosen={org.look}
      name={org.name}
      busy={busy}
      onChoose={save}
      back={
        <a
          href="/owner"
          className="inline-flex min-h-11 items-center self-start font-semibold text-pearl underline underline-offset-4"
        >
          {t("back")}
        </a>
      }
      error={failed ? <ErrorText alert>{t("failed")}</ErrorText> : null}
    />
  );
}
