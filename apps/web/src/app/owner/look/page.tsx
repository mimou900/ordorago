import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { serverGet, type Organization } from "@/lib/server-api";
import { ChangeLook } from "./ChangeLook";

export async function generateMetadata() {
  return { title: (await getTranslations("shop"))("cook") };
}

// What the restaurant cooks, changed later. Owners only, as in the API.
export default async function LookPage() {
  const orgs = (await serverGet<Organization[]>("/v1/organizations")) ?? [];
  const org = orgs.find((o) => o.role === "owner");
  if (!org) redirect("/owner");
  return <ChangeLook org={{ id: org.id, name: org.name, look: org.look ?? null }} />;
}
