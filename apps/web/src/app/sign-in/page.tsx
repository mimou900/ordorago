import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { SignInFlow } from "./SignInFlow";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("signIn") };
}

// "/sign-in?start" is where the website's "Start free" buttons lead: a new restaurant's account
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const start = "start" in (await searchParams);
  return <SignInFlow locales={enabledLocales()} start={start} />;
}
