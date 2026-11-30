"use client";

// Frame O6: accept an invitation to manage a location. Only a session for the invited
// address can accept (the API checks it too). Not signed in: a sign-in link goes to that
// address only, and brings the person back here. Signed in as someone else: the page says so
// and offers to sign out. An unusable link gets one message for every reason.
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ErrorText, Heading, PrimaryButton, Screen, SecondaryButton } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { api } from "@/lib/api";

export interface InvitationView {
  email: string;
  branchName: string;
  orgName: string;
  inviterName: string;
}

export function InviteFlow({
  token,
  invitation,
  signedInAs,
}: {
  token: string;
  invitation: InvitationView | null;
  signedInAs: string | null;
}) {
  const t = useTranslations("invite");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const top = <Wordmark label={tc("logo")} />;

  if (!invitation) {
    return (
      <Screen top={top}>
        <Heading title={t("unusableTitle")} lede={t("unusableLede")} />
        <a
          href="/sign-in"
          className="grid min-h-[52px] place-items-center rounded-pill border-[1.5px] border-solid border-control-border text-base font-semibold text-pearl no-underline"
        >
          {t("goSignIn")}
        </a>
      </Screen>
    );
  }

  async function accept() {
    setPending(true);
    setFailed(false);
    try {
      await api(`/v1/invitations/${token}/accept`, { method: "POST" });
      window.location.assign("/owner");
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  async function sendLink() {
    if (!invitation) return;
    setPending(true);
    setFailed(false);
    try {
      await api("/v1/auth/sign-in/magic-link", {
        method: "POST",
        locale,
        body: {
          email: invitation.email,
          callbackURL: `${window.location.origin}/invite/${token}`,
        },
      });
      setLinkSent(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    try {
      await api("/v1/auth/sign-out", { method: "POST", body: {} });
    } finally {
      window.location.reload();
    }
  }

  const error = failed ? <ErrorText alert>{t("failed")}</ErrorText> : null;

  if (signedInAs === invitation.email) {
    return (
      <Screen top={top}>
        <Heading
          title={t("title", { branch: invitation.branchName })}
          lede={t("lede", {
            inviter: invitation.inviterName,
            email: invitation.email,
            org: invitation.orgName,
          })}
        />
        {error}
        <PrimaryButton type="button" disabled={pending} onClick={() => void accept()}>
          {t("accept")}
        </PrimaryButton>
        <p className="m-0 text-[13.5px] text-text-tertiary">
          {t("signedInAs", { email: signedInAs })}
        </p>
      </Screen>
    );
  }

  return (
    <Screen top={top}>
      <Heading title={t("signInTitle")} lede={t("signInLede", { email: invitation.email })} />
      {error}
      {linkSent ? (
        <p role="status" className="m-0 text-[17px]">
          {t("linkSent", { email: invitation.email })}
        </p>
      ) : (
        <PrimaryButton type="button" disabled={pending} onClick={() => void sendLink()}>
          {t("sendLink")}
        </PrimaryButton>
      )}
      {signedInAs ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13.5px] text-text-tertiary">
            {t("otherAccount", { email: signedInAs })} {t("otherAccountAfter")}
          </p>
          <SecondaryButton type="button" onClick={() => void signOut()}>
            {t("signOut")}
          </SecondaryButton>
        </div>
      ) : null}
    </Screen>
  );
}
