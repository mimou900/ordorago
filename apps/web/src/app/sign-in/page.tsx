import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { checkId } from "../admin/check-link";
import { SignInFlow } from "./SignInFlow";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("signIn") };
}

// "/sign-in?start" is where the website's "Start free" buttons lead: a new restaurant's account;
// "/sign-in?tablet" goes on to the tablet's setup, and "/sign-in?admin=<id>" to our own page, at the
// restaurant to check
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  return (
    <SignInFlow
      locales={enabledLocales()}
      start={"start" in query}
      next={
        "tablet" in query
          ? "/staff/setup"
          : "admin" in query
            ? checkId(query.admin)
              ? `/admin#check/${checkId(query.admin)}`
              : "/admin"
            : "/owner"
      }
    />
  );
}
