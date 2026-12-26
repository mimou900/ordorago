// "I'll do this later" while setting up (decision 78): this device remembers which steps of a
// location were put off, so the setup guide goes on to the next one instead of asking again.
// Only what the guide offers next depends on it: a step is done from real data alone.

/** The steps that can wait. */
const CAN_WAIT = ["stand", "tablet", "test"] as const;
export type PutOff = (typeof CAN_WAIT)[number];

/**
 * The way on carries the steps in its address too (?later=tablet.test): on a slow phone it can be
 * tapped before the page has woken up to write the cookie.
 */
export const laterIn = (steps: readonly PutOff[]) => `later=${steps.join(".")}`;
export const laterFrom = (value: string | string[] | undefined): PutOff[] => {
  const steps = typeof value === "string" ? value.split(".") : [];
  return CAN_WAIT.filter((step) => steps.includes(step));
};

const nameOf = (branchId: string) => `later-${branchId}`;
const DAYS_180 = 180 * 24 * 60 * 60;

/** `read` gives a cookie's value: from the request on the server, from the page in a browser. */
export function putOffFrom(branchId: string, read: (name: string) => string | undefined): PutOff[] {
  return laterFrom(read(nameOf(branchId)));
}

export function putOff(branchId: string, step: PutOff) {
  const known = putOffFrom(branchId, (name) =>
    document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${name}=`))
      ?.slice(name.length + 1),
  );
  const value = [...new Set([...known, step])].join(".");
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${nameOf(branchId)}=${value}; Path=/; Max-Age=${DAYS_180}; SameSite=Lax${secure}`;
}
