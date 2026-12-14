import { HomePage } from "@/site/HomePage";
import { siteMetadata } from "@/site/metadata";

export const generateMetadata = () => siteMetadata("home");

export default function Home() {
  return <HomePage />;
}
