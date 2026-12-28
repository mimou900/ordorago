import { siteMetadata } from "@/site/metadata";
import { PlacesPage } from "@/site/PlacePages";

export const generateMetadata = () => siteMetadata("restaurants");

export default function Places() {
  return <PlacesPage />;
}
