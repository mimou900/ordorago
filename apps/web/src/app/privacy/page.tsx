import { LegalPage } from "@/site/LegalPage";
import { siteMetadata } from "@/site/metadata";

export const generateMetadata = () => siteMetadata("privacy");

export default function Privacy() {
  return <LegalPage page="privacy" />;
}
