// Crawling is allowed everywhere: pages that must stay out of search say so themselves
// (noindex, root layout), and a blocked page could not say it. That goes for the crawlers of AI
// assistants too: we want them to read the website and name us (decision 89).
import type { MetadataRoute } from "next";
import { originsFrom } from "@/lib/origins";
import { siteOrigin } from "@/site/metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(originsFrom(process.env) ? { sitemap: `${siteOrigin()}/sitemap.xml` } : {}),
  };
}
