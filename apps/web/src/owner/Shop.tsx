// The owner's own shop, drawn (docs/design/restaurant-area.html); the drawing is shop-art.ts.
import type { Drawn } from "./look";
import { shopArt, streetArt } from "./shop-art";

/** A dish, still unless it is the one that moves now. */
export function Dish({ art, moving }: { art: string; moving?: boolean }) {
  return (
    <svg
      className={`dish ${moving ? "dish-moving" : ""}`}
      viewBox="0 0 190 170"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: art }}
    />
  );
}

export function Shop({
  look,
  name,
  openWord,
}: {
  look: Drawn;
  /** On the sign; the sign is a picture, so pages also say the name in words. */
  name: string;
  /** On the door: as drawn while setting up, then only while it is open for orders. */
  openWord?: string;
}) {
  return (
    <>
      <svg
        className="shop-street"
        viewBox="0 0 600 480"
        preserveAspectRatio="xMidYMax slice"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: streetArt(look) }}
      />
      <svg
        className="shop"
        viewBox="0 0 400 300"
        aria-hidden="true"
        // Names and dishes an owner typed are escaped there
        dangerouslySetInnerHTML={{ __html: shopArt(look, name, openWord) }}
      />
    </>
  );
}
