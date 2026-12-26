import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { serverGet } from "@/lib/server-api";
import { Admin } from "./Admin";
import type { Health, Restaurant, ToCheck } from "./types";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("admin") };
}

export default async function AdminPage() {
  const [toCheck, restaurants, health] = await Promise.all([
    serverGet<ToCheck[]>("/v1/admin/to-check"),
    serverGet<Restaurant[]>("/v1/admin/restaurants"),
    serverGet<Health>("/v1/admin/health"),
  ]);
  if (!toCheck || !restaurants || !health) notFound();
  return <Admin toCheck={toCheck} restaurants={restaurants} health={health} now={Date.now()} />;
}
