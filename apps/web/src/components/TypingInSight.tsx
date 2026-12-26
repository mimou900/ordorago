"use client";

import { useEffect } from "react";
import { keepTypingInSight } from "@/customer/keyboard";

/** On every page: the box someone types in stays above the phone's keyboard. */
export function TypingInSight() {
  useEffect(() => keepTypingInSight(window), []);
  return null;
}
