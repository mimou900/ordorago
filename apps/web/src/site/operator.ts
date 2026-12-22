// Who runs ORDORAGO, in one place: the legal notice, privacy policy, terms and support page
// all read it, and it must match the trader details in App Store Connect (EU Digital
// Services Act). Data, not UI text, so it is never translated.
//
// The legal texts that use it are drafts: the founder reviews them now, a lawyer before
// the paid launch.

export const OPERATOR = {
  name: "Mohamed Elyes Ababsa",
  /** Postal address for the legal notice. null until the founder gives one (business
   * address or P.O. box, the same as in App Store Connect). */
  address: null as string | null,
  email: "support@ordorago.com",
} as const;

/** The host of this website, as the legal notice must name it. */
export const HOST = "Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, United States";

/** Shown on every legal page; change it whenever one of them changes. */
export const LEGAL_UPDATED = "2026-12-22";
