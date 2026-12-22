// Crawling is allowed everywhere: pages that must stay out of search say so themselves
// (noindex, root layout), and a blocked page could not say it.
import type { MetadataRoute } from "next";
import { siteOrigin } from "@/site/metadata";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${siteOrigin()}/sitemap.xml` };
}
