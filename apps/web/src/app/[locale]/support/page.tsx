import { siteMetadata } from "@/site/metadata";
import { SupportPage } from "@/site/SupportPage";

export const generateMetadata = () => siteMetadata("support");

export default function Support() {
  return <SupportPage />;
}
