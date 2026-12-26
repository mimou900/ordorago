import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { serverGet } from "@/lib/server-api";
import "./admin.css";

export const metadata = { robots: { index: false, follow: false } };

// The API decides who may see it (decision 65); this only asks people to sign in first
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await serverGet<{ user: { id: string } }>("/v1/auth/get-session");
  if (!session) redirect("/sign-in");
  return children;
}
