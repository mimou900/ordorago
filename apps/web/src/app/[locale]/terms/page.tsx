import { LegalPage } from "@/site/LegalPage";
import { siteMetadata } from "@/site/metadata";

export const generateMetadata = () => siteMetadata("terms");

export default function Terms() {
  return <LegalPage page="terms" />;
}
