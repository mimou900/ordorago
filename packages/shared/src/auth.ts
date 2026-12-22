// Sign-in by a 6-digit code sent by email. The API enforces these; the web app and the
// emails state them.

/** Digits in a sign-in code. */
export const SIGN_IN_CODE_LENGTH = 6;

/** How long a sign-in code stays valid. */
export const SIGN_IN_CODE_TTL_MINUTES = 10;

/** Wrong tries one code allows before it stops working and a new one is needed. */
export const SIGN_IN_CODE_ATTEMPTS = 5;

/** How long the web app waits before it offers to send another code. */
export const SIGN_IN_CODE_RESEND_SECONDS = 30;

/** The window of the per-address limit on sending codes, in minutes. */
export const SIGN_IN_LIMIT_WINDOW_MINUTES = 15;

/** Sign-in codes one email address may receive per SIGN_IN_LIMIT_WINDOW_MINUTES. */
export const SIGN_IN_CODES_PER_WINDOW = 3;
