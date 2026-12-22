// The public website, one address per language: /lt, /fr/support. src/proxy.ts sends
// addresses without a language here, and tells the page which language its address names.
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { enabledLocales } from "@/i18n/locales";

export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!(enabledLocales() as string[]).includes(locale)) notFound();
  return children;
}
