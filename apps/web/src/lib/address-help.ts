import { headers } from "next/headers";
import { COUNTRY_HEADER } from "@/i18n/locales";
import type { AddressSearch } from "@/owner/AddressField";

/** Where the connection comes from, as Vercel tells it. Only read, never stored. */
export const connectionCountry = async () => (await headers()).get(COUNTRY_HEADER);

/** The address service, when it is switched on (ADDRESS_SEARCH_URL), and the visitor's area. */
export async function addressHelp(): Promise<AddressSearch | null> {
  const url = process.env.ADDRESS_SEARCH_URL;
  if (!url) return null;
  const sent = await headers();
  const tenth = (name: string) => {
    const value = sent.get(name);
    // One decimal is about 10 km: enough to put their town first, too rough to find anyone
    return value === null || value === "" ? NaN : Math.round(Number(value) * 10) / 10;
  };
  const lat = tenth("x-vercel-ip-latitude");
  const lon = tenth("x-vercel-ip-longitude");
  const country = sent.get(COUNTRY_HEADER);
  return {
    url,
    near: country && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, country } : null,
  };
}
