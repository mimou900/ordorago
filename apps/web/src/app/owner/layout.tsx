import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { serverGet } from "@/lib/server-api";
import "./owner.css";

// Every owner page needs a session; the API decides, using the visitor's own cookie
export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const session = await serverGet<{ user: { id: string } }>("/v1/auth/get-session");
  if (!session) redirect("/sign-in");
  return children;
}
