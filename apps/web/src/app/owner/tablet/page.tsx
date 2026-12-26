import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { linkOrigin, originsFrom } from "@/lib/origins";
import { draw } from "@/owner/look";
import { getOrganizations, serverGet, type Branch } from "@/lib/server-api";
import { headers } from "next/headers";
import "../owner.css";
import type { SetupState } from "../SetupGuide";
import { ConnectTablet } from "./ConnectTablet";
import { laterIn } from "../put-off";

export async function generateMetadata() {
  return { title: (await getTranslations("titles"))("staffSetup") };
}

// "Connect the tablet" in docs/design/restaurant-area.html, for one location. Owners and its
// manager, once ORDORAGO has approved the restaurant (decision 49); /owner says why if not.
export default async function ConnectTabletPage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string }>;
}) {
  const { location } = await searchParams;
  const branch = ((await serverGet<Branch[]>("/v1/branches")) ?? []).find((b) => b.id === location);
  const org = (await getOrganizations()).find((o) => o.id === branch?.orgId);
  if (!branch || !org || org.role === "staff" || org.reviewStatus !== "approved") {
    redirect("/owner");
  }
  const settingUp = branch.liveAt === null;
  const setup = settingUp
    ? await serverGet<SetupState>(`/v1/branches/${branch.id}/setup`).catch(() => null)
    : null;
  const sent = await headers();
  const host = sent.get("host") ?? "ordorago.com";
  const here = `${host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https"}://${host}`;
  // The website's address is short to type; it moves the tablet to the app's own
  const origin = originsFrom(process.env) ? linkOrigin(here) : here;
  return (
    <ConnectTablet
      branchId={branch.id}
      settingUp={settingUp}
      afterLater={
        setup?.testOrderReady
          ? `/owner?${laterIn(["tablet"])}`
          : `/owner/test?location=${branch.id}&${laterIn(["tablet"])}`
      }
      look={draw(org.look)}
      name={org.name}
      address={`${origin}/tablet`}
    />
  );
}
