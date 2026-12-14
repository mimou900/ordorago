import { LegalPage } from "@/site/LegalPage";
import { siteMetadata } from "@/site/metadata";

export const generateMetadata = () => siteMetadata("legal");

export default function Legal() {
  return <LegalPage page="legal" />;
}
