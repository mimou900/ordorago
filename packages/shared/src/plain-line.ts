import { z } from "zod";

/** One line of text typed by an owner: no line breaks or control characters (decision 49). */
export const plainLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u);
