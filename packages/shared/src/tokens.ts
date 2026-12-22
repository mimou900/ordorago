// Design tokens from docs/design.md and docs/ux.md §8. The web app turns them into CSS
// custom properties (toCssVariables) for Tailwind's theme; nothing else hard-codes colours.

export const colors = {
  // Brand
  ink: "#14161F",
  pearl: "#F6F4EE",
  /** READY only: the READY screen, "I'm coming", counter-screen numbers, the logo's last O. */
  signalLime: "#C8F031",
  /** Preparing */
  amber: "#F2B64D",
  /** Errors, always with an icon or text: never colour alone */
  coral: "#FF5A4E",
  // Surfaces and text on Ink, from the design frames
  surface: "#1E2130",
  border: "#3A3E50",
  /** Edges of inputs, selects and outline buttons: at least 3:1 (WCAG 1.4.11). */
  controlBorder: "#737889",
  mutedLine: "#4A4E60",
  divider: "#2A2D3A",
  textSecondary: "#A3A6B4",
  textTertiary: "#8C90A0",
  textOnInkCard: "#C9CBD4",
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Light and dark mode (docs/design/light-mode.html). Every screen follows the device's own
 * setting. The light theme swaps Ink and Pearl, so a primary button turns from Pearl on Ink to
 * Ink on Pearl by itself. The names below are what a colour is for, where one brand colour
 * can't do the job in both modes.
 */
export const darkTheme = {
  ...colors,
  /** Keypad keys, icon circles, hover */
  raised: "#2B2F40",
  /** The card or choice being acted on */
  selected: "#262A3B",
  /** A card's edge: on Ink the surface colour is enough */
  cardEdge: colors.surface,
  amberText: colors.amber,
  coralText: colors.coral,
  /** Ink in both modes: on lime, amber and coral, and on printed paper */
  inkFixed: colors.ink,
} as const;

export type ThemeToken = keyof typeof darkTheme;

export const lightTheme: Record<ThemeToken, string> = {
  ...darkTheme,
  ink: colors.pearl,
  pearl: colors.ink,
  surface: "#FFFFFF",
  border: "#D3CFC3",
  controlBorder: "#8A8679",
  mutedLine: "#C9C5BA",
  divider: "#DDD9CF",
  textSecondary: "#5A5D6B",
  textTertiary: "#6B6E7B",
  raised: "#E6E2D8",
  selected: "#F0EDE4",
  cardEdge: "#DDD9CF",
  // Amber and Coral are 1.7:1 and 2.8:1 on Pearl: too faint for words
  amberText: "#8A5A00",
  coralText: "#B3261E",
};

export const fonts = {
  /** Headings and order numbers. Latin only: other scripts fall back below. */
  display: ["Outfit", "Inter", "system-ui", "sans-serif"],
  ui: ["Inter", "system-ui", "sans-serif"],
  arabic: ["Noto Sans Arabic", "system-ui", "sans-serif"],
  chinese: ["Noto Sans SC", "system-ui", "sans-serif"],
} as const;

/** docs/ux.md §8: the only five motions in the product, plus the waiting scenes below. */
export const motion = {
  micro: { durationMs: 150, easing: "ease-out" },
  move: { durationMs: 250, easing: "ease-in-out" },
  reveal: { durationMs: 450, easing: "ease-out" },
  /** Light overshoot, used only for the order number at READY. */
  bounce: { durationMs: 350, easing: "cubic-bezier(0.34, 1.4, 0.64, 1)" },
  /** The loading dot on iOS. */
  breathe: { durationMs: 3000, easing: "ease-in-out" },
} as const;

/**
 * The waiting scenes on Preparing, the one loop in the product (docs/design/waiting-animation.html):
 * one loop length per scene, in ms. Each loop ends where it began, so nothing reads as progress.
 */
export const waitingLoopsMs = { pan: 2600, bounce: 1600, pot: 2400 } as const;

export const radii = {
  input: "18px",
  card: "22px",
  pill: "999px",
} as const;

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const fontStack = (stack: readonly string[]) =>
  stack.map((f) => (f.includes(" ") ? `"${f}"` : f)).join(", ");

/** CSS custom properties for every token, e.g. `--color-signal-lime: #C8F031;`. */
export function toCssVariables(): string {
  const lines = [
    ...Object.entries(colors).map(([k, v]) => `--color-${kebab(k)}: ${v};`),
    ...Object.entries(fonts).map(([k, v]) => `--font-${k}: ${fontStack(v)};`),
    ...Object.entries(motion).flatMap(([k, v]) => [
      `--motion-${k}-duration: ${v.durationMs}ms;`,
      `--motion-${k}-easing: ${v.easing};`,
    ]),
    ...Object.entries(radii).map(([k, v]) => `--radius-${k}: ${v};`),
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------- contrast (WCAG 2.2)

function luminance(hex: string) {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two "#RRGGBB" colours, from 1 to 21. */
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
