// Server side: the restaurant's own shop for the customer page (docs/design/customer-shop.html,
// decision 92). The phone gets the finished drawing of this one restaurant, never all of them.
import { lookSchema } from "@ordorago/shared/looks";
import { draw } from "@/owner/look";
import { shopArt, streetArt } from "@/owner/shop-art";

export interface Scene {
  /** The street and the shop, its sign with the restaurant's name. */
  shop: string;
  /** What they cook, for the plate on READY. */
  dish: string;
  /** Behind the shop, and around the browser's own bars. */
  card: string;
  /** The page's CSP allows no style attributes: these go in its one style sheet. */
  css: string;
}

/** `look`: as the API sent it. One this build doesn't know yet must not cost anyone the page. */
export function sceneOf(look: unknown, name: string): Scene {
  const known = lookSchema.safeParse(look);
  const drawn = draw(known.success ? known.data : null);
  return {
    shop: `<svg class="street" viewBox="0 0 600 480" preserveAspectRatio="xMidYMax slice" focusable="false">${streetArt(drawn)}</svg><svg class="shop" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax meet" focusable="false">${shopArt(drawn, name)}</svg>`,
    dish: `<svg class="dish" viewBox="0 0 190 170" focusable="false">${drawn.art}</svg>`,
    card: drawn.card,
    css: `:root{--shop-card:${drawn.card};--shop-plate:${drawn.plate}}`,
  };
}
