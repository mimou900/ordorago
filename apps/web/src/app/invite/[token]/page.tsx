import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { serverGet } from "@/lib/server-api";
import { InviteFlow, type InvitationView } from "./InviteFlow";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("invite") };
}

// Someone opens their invitation link. The API
// says whether it can still be used and for which address; the session says who is here.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const invitation = valid
    ? await serverGet<InvitationView>(`/v1/public/invitations/${token}`)
    : null;
  const session = invitation
    ? await serverGet<{ user: { email: string } }>("/v1/auth/get-session")
    : null;
  return (
    <InviteFlow
      token={token}
      invitation={invitation}
      signedInAs={session?.user.email.toLowerCase() ?? null}
      locales={enabledLocales()}
    />
  );
}
