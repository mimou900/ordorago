import { getTranslations } from "next-intl/server";
import { enabledLocales } from "@/i18n/locales";
import { SignInFlow } from "./SignInFlow";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("signIn") };
}

export default function SignInPage() {
  return <SignInFlow locales={enabledLocales()} />;
}
