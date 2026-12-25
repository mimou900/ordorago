"use client";

// Accept an invitation to manage a location. Only a session for the invited
// address can accept (the API checks it too). Not signed in: a sign-in code goes to that
// address only, and is entered right here. Signed in as someone else: the page says so
// and offers to sign out. An unusable link gets one message for every reason.
import type { Locale } from "@ordorago/shared/locales";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CodeForm, sendSignInCode } from "@/components/SignInCode";
import { LanguagePicker } from "@/components/LanguagePicker";
import { NightButton, NightPage } from "@/components/Night";
import { ErrorText } from "@/components/ui";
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
  locales = [],
}: {
  token: string;
  invitation: InvitationView | null;
  signedInAs: string | null;
  locales?: readonly Locale[];
}) {
  const t = useTranslations("invite");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const top = (
    <>
      <Wordmark label={tc("logo")} />
      {locales.length > 1 ? <LanguagePicker locales={locales} solid /> : null}
    </>
  );

  if (!invitation) {
    return (
      <NightPage top={top}>
        <h1>{t("unusableTitle")}</h1>
        <p className="night-text">{t("unusableLede")}</p>
        <a href="/sign-in" className="night-go">
          {t("goSignIn")}
        </a>
      </NightPage>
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

  async function sendCode() {
    if (!invitation) return;
    setPending(true);
    setFailed(false);
    const problem = await sendSignInCode(invitation.email, locale);
    setPending(false);
    if (problem) setFailed(true);
    else setCodeSent(true);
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
      <NightPage top={top}>
        <h1>{t("title", { branch: invitation.branchName })}</h1>
        <p className="night-text">
          {t("lede", {
            inviter: invitation.inviterName,
            email: invitation.email,
            org: invitation.orgName,
          })}
        </p>
        {error}
        <NightButton type="button" disabled={pending} onClick={() => void accept()}>
          {t("accept")}
        </NightButton>
        <p className="m-0 text-[15px] text-text-secondary [overflow-wrap:anywhere]">
          {t("signedInAs", { email: signedInAs })}
        </p>
      </NightPage>
    );
  }

  return (
    <NightPage top={top}>
      <h1>{t("signInTitle")}</h1>
      {codeSent ? null : (
        <p className="night-text">{t("signInLede", { email: invitation.email })}</p>
      )}
      {error}
      {codeSent ? (
        <>
          <p role="status" className="night-text">
            {t("codeSent", { email: invitation.email })}
          </p>
          {/* Signed in: the page reloads and offers "Accept" */}
          <CodeForm email={invitation.email} onSignedIn={() => window.location.reload()} />
        </>
      ) : (
        <NightButton type="button" disabled={pending} onClick={() => void sendCode()}>
          {t("sendCode")}
        </NightButton>
      )}
      {signedInAs ? (
        <div className="flex flex-col items-start">
          <p className="m-0 text-[15px] text-text-secondary [overflow-wrap:anywhere]">
            {t("otherAccount", { email: signedInAs })} {t("otherAccountAfter")}
          </p>
          <button type="button" className="quiet-link px-0" onClick={() => void signOut()}>
            {t("signOut")}
          </button>
        </div>
      ) : null}
    </NightPage>
  );
}
