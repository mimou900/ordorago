import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { serverGet } from "@/lib/server-api";
import { Admin } from "./Admin";
import { checkId } from "./check-link";
import type { Health, Restaurant, ToCheck } from "./types";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("admin") };
}

// The API decides who may see it (decision 65); this only asks people to sign in first.
// ?check=<restaurant> is the "View" button of our email: it opens that one to approve or refuse
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const id = checkId((await searchParams).check);
  const session = await serverGet<{ user: { id: string } }>("/v1/auth/get-session");
  if (!session) redirect(`/sign-in?admin${id ? `=${id}` : ""}`);
  if (id) redirect(`/admin#check/${id}`);
  const [toCheck, restaurants, health] = await Promise.all([
    serverGet<ToCheck[]>("/v1/admin/to-check"),
    serverGet<Restaurant[]>("/v1/admin/restaurants"),
    serverGet<Health>("/v1/admin/health"),
  ]);
  if (!toCheck || !restaurants || !health) notFound();
  return <Admin toCheck={toCheck} restaurants={restaurants} health={health} now={Date.now()} />;
}
