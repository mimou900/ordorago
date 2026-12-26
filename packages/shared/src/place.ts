// "Only inside my restaurant" (decision 72). Pure: is this phone at the counter? The answer is
// a yes or a no; where the phone is, is never kept or logged.
import { z } from "zod";

/** Where the restaurant is. Five decimals are about a metre. */
export const placeSchema = z.strictObject({
  lat: z.number().min(-90).max(90).transform(round),
  lng: z.number().min(-180).max(180).transform(round),
});
export type Place = z.infer<typeof placeSchema>;

/** Where a phone says it is, and how sure it is, in metres. */
export const hereSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0),
});
export type Here = z.infer<typeof hereSchema>;

/** A food court or a terrace still counts as inside. */
export const INSIDE_M = 150;
/** Phones indoors are often this unsure. Less sure than that proves nothing more. */
export const UNSURE_MAX_M = 150;

function round(n: number) {
  return Math.round(n * 1e5) / 1e5;
}

export function metresBetween(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const isInside = (place: Place, here: Here) =>
  metresBetween(place, here) <= INSIDE_M + Math.min(here.accuracy, UNSURE_MAX_M);
