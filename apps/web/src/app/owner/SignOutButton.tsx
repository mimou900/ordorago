"use client";

import { useRouter } from "next/navigation";
import { SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";

export function SignOutButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <SecondaryButton
      type="button"
      onClick={async () => {
        await api("/v1/auth/sign-out", { method: "POST", body: {} }).catch(() => null);
        router.replace("/sign-in");
      }}
    >
      {label}
    </SecondaryButton>
  );
}
