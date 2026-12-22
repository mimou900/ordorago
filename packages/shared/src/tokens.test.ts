import { describe, expect, it } from "vitest";
import {
  colors,
  contrastRatio,
  darkTheme,
  lightTheme,
  motion,
  toCssVariables,
  waitingLoopsMs,
} from "./tokens.ts";

describe("brand colours", () => {
  it("match CLAUDE.md rule 8 exactly", () => {
    expect(colors).toMatchObject({
      ink: "#14161F",
      pearl: "#F6F4EE",
      signalLime: "#C8F031",
      amber: "#F2B64D",
      coral: "#FF5A4E",
    });
  });
});

describe("contrast (WCAG 2.2 AA: 4.5 for text)", () => {
  it("computes known ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBe(1);
  });

  // Every text/background pair used in docs/design.md
  it.each([
    ["Pearl text on Ink", colors.pearl, colors.ink],
    ["Ink text on the lime READY screen", colors.ink, colors.signalLime],
    ["Ink text on a Pearl button", colors.ink, colors.pearl],
    ["Amber 'Being prepared' on Ink", colors.amber, colors.ink],
    ["Coral error text on Ink", colors.coral, colors.ink],
    ["Secondary text on Ink", colors.textSecondary, colors.ink],
    ["Tertiary text on Ink", colors.textTertiary, colors.ink],
    ["Secondary text on a surface card", colors.textSecondary, colors.surface],
    ["Card text inside the READY screen's Ink card", colors.textOnInkCard, colors.ink],
    ["Lime text on the Ink 'I'm coming' button", colors.signalLime, colors.ink],
  ])("%s passes AA", (_pair, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each([
  ["dark", darkTheme],
  ["light", lightTheme],
])("%s mode", (_mode, c) => {
  it.each([
    ["text on the page", c.pearl, c.ink],
    ["text on a card", c.pearl, c.surface],
    ["text on a key", c.pearl, c.raised],
    ["text on the chosen card", c.pearl, c.selected],
    ["secondary text on the page", c.textSecondary, c.ink],
    ["secondary text on a card", c.textSecondary, c.surface],
    ["secondary text on a key", c.textSecondary, c.raised],
    ["tertiary text on the page", c.textTertiary, c.ink],
    ["tertiary text on a card", c.textTertiary, c.surface],
    ["amber text on the page", c.amberText, c.ink],
    ["amber text on a card", c.amberText, c.surface],
    ["error text on the page", c.coralText, c.ink],
    ["error text on a card", c.coralText, c.surface],
    ["Ink on lime", c.inkFixed, c.signalLime],
    ["Ink on the amber banner", c.inkFixed, c.amber],
    ["Ink on the coral button", c.inkFixed, c.coral],
  ])("%s passes AA (4.5:1)", (_pair, foreground, background) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["the page", c.ink],
    ["a card", c.surface],
  ])("control edges on %s pass 3:1", (_where, background) => {
    expect(contrastRatio(c.controlBorder, background)).toBeGreaterThanOrEqual(3);
  });

  it("keeps lime the same: READY looks alike in both modes", () => {
    expect(c.signalLime).toBe(colors.signalLime);
  });
});

describe("non-text contrast (WCAG 1.4.11: 3:1 for control edges)", () => {
  it.each([
    ["control border on Ink", colors.controlBorder, colors.ink],
    ["control border on a surface", colors.controlBorder, colors.surface],
  ])("%s passes", (_pair, edge, background) => {
    expect(contrastRatio(edge, background)).toBeGreaterThanOrEqual(3);
  });
});

describe("motion", () => {
  it("has exactly the five motions from docs/ux.md §8", () => {
    expect(Object.keys(motion)).toEqual(["micro", "move", "reveal", "bounce", "breathe"]);
    expect(motion.reveal.durationMs).toBe(450);
    expect(motion.breathe.durationMs).toBe(3000);
  });

  it("has one loop per waiting scene", () => {
    expect(waitingLoopsMs).toEqual({ pan: 2600, bounce: 1600, pot: 2400 });
  });
});

describe("toCssVariables", () => {
  const css = toCssVariables();

  it("exposes colours, fonts, motion and radii as custom properties", () => {
    expect(css).toContain("--color-signal-lime: #C8F031;");
    expect(css).toContain("--color-text-secondary: #A3A6B4;");
    expect(css).toContain("--font-display: Outfit, Inter, system-ui, sans-serif;");
    expect(css).toContain('--font-arabic: "Noto Sans Arabic", system-ui, sans-serif;');
    expect(css).toContain("--motion-reveal-duration: 450ms;");
    expect(css).toContain("--radius-pill: 999px;");
  });

  it("produces one declaration per line", () => {
    for (const line of css.split("\n")) expect(line).toMatch(/^--[a-z-]+: .+;$/);
  });
});
