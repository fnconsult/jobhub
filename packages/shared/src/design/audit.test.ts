import { describe, expect, it } from "vitest";
import { auditDesignTokens, CHART_SERIES, contrastRatio, designTokens, MONOGRAM_COLOURS, type DesignTokens } from "./index";

describe("contrastRatio", () => {
  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // #767676 on white is the well-known lightest AA-passing grey (4.54:1).
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });
});

/** The shipped tokens with one colour's value replaced in one theme. */
function withColor(token: keyof DesignTokens["color"], theme: "light" | "dark", value: string): DesignTokens {
  return { ...designTokens, color: { ...designTokens.color, [token]: { ...designTokens.color[token], [theme]: value } } };
}

/** The shipped tokens with one Density's values changed. */
function withDensity(density: "confort" | "compact", change: Partial<DesignTokens["density"]["confort"]>): DesignTokens {
  return { ...designTokens, density: { ...designTokens.density, [density]: { ...designTokens.density[density], ...change } } };
}

describe("auditDesignTokens (ADR-0009 accessibility floor, ADR-0053)", () => {
  it("finds no violation in the shipped design tokens, in both themes and both Densities", () => {
    expect(auditDesignTokens(designTokens)).toEqual([]);
  });

  it("holds every text token to 4.5:1 on every surface in the light theme", () => {
    expect(auditDesignTokens(withColor("text", "light", "#b0b0b0"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "text", theme: "light" }),
    );
  });

  it("holds every text token to 4.5:1 on every surface in the dark theme too", () => {
    // #575866 is the light theme's secondary text: on the dark surfaces it is far under AA.
    expect(auditDesignTokens(withColor("secondary", "dark", "#575866"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "secondary", theme: "dark" }),
    );
    expect(auditDesignTokens(withColor("meta", "dark", "#5a5b6a"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "meta", theme: "dark" }),
    );
  });

  it("holds a status colour to 4.5:1 on its own soft surface", () => {
    expect(auditDesignTokens(withColor("warnSoft", "dark", "#8a6a20"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "warn", theme: "dark" }),
    );
  });

  it("holds the text on the accent to 4.5:1, at rest and on hover", () => {
    expect(auditDesignTokens(withColor("accentHover", "light", "#9aa5f0"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onAccent", theme: "light" }),
    );
  });

  it("holds the text on a solid danger button to 4.5:1 (#462)", () => {
    expect(auditDesignTokens(withColor("danger", "light", "#f08080"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onAccent", detail: expect.stringContaining("onAccent on danger") }),
    );
  });

  it("holds the text of a Toast, on the inverse surface, to 4.5:1 in both themes (#462)", () => {
    expect(auditDesignTokens(withColor("inverse", "light", "#9a9aa6"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onInverse", theme: "light" }),
    );
    expect(auditDesignTokens(withColor("onInverse", "dark", "#a0a0aa"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onInverse", theme: "dark" }),
    );
  });

  it("holds the initials of a monogram to 4.5:1 on each of its eight colours, in both themes (ADR-0126)", () => {
    expect(auditDesignTokens(withColor("monogram5", "light", "#f08080"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onMonogram", theme: "light", detail: expect.stringContaining("onMonogram on monogram5") }),
    );
    expect(auditDesignTokens(withColor("monogram8", "dark", "#2f3a55"))).toContainEqual(
      expect.objectContaining({ rule: "contrast", token: "onMonogram", theme: "dark", detail: expect.stringContaining("onMonogram on monogram8") }),
    );
  });

  it("flags Confort body text below 16px", () => {
    const shrunk = withDensity("confort", { fontSize: { ...designTokens.density.confort.fontSize, body: 14 } });
    expect(auditDesignTokens(shrunk)).toContainEqual(expect.objectContaining({ rule: "min-body-size", token: "body", density: "confort" }));
  });

  it("lets Compact body text go to 14px, never below (ADR-0009 Compact amendment)", () => {
    expect(designTokens.density.compact.fontSize.body).toBe(14);
    const shrunk = withDensity("compact", { fontSize: { ...designTokens.density.compact.fontSize, body: 13 } });
    expect(auditDesignTokens(shrunk)).toContainEqual(expect.objectContaining({ rule: "min-body-size", token: "body", density: "compact" }));
  });

  it("holds metadata to 13px in Confort and 12.5px in Compact (ADR-0009 amendments, #317)", () => {
    expect(designTokens.density.confort.metaFontSize).toBe(13);
    expect(designTokens.density.compact.metaFontSize).toBe(12.5);
    expect(auditDesignTokens(withDensity("confort", { metaFontSize: 12.5 }))).toContainEqual(
      expect.objectContaining({ rule: "min-body-size", token: "metaFontSize", density: "confort" }),
    );
    expect(auditDesignTokens(withDensity("compact", { metaFontSize: 12 }))).toContainEqual(
      expect.objectContaining({ rule: "min-body-size", token: "metaFontSize", density: "compact" }),
    );
  });

  it("flags a text-size setting other than « small » that would shrink Confort body text below 16px", () => {
    const shrunk = { ...designTokens, textSize: { ...designTokens.textSize, standard: 0.9375 } };
    expect(auditDesignTokens(shrunk)).toContainEqual(expect.objectContaining({ rule: "min-body-size", token: "textSize.standard" }));
  });

  it("keeps every Compact text at 12px at least at the smallest Text Size, through its floor in px", () => {
    expect(auditDesignTokens(designTokens).filter((v) => v.density === "compact")).toEqual([]);
    const unfloored = Object.fromEntries(Object.entries(designTokens.density.compact).filter(([key]) => key !== "minFontSize"));
    const without = { ...designTokens, density: { ...designTokens.density, compact: unfloored } };
    expect(auditDesignTokens(without as typeof designTokens)).toContainEqual(expect.objectContaining({ token: "body", density: "compact" }));
    expect(auditDesignTokens(without as typeof designTokens)).toContainEqual(expect.objectContaining({ token: "metaFontSize", density: "compact" }));
  });

  it("lets « small », the Candidate's own choice, go down to 12px and no further", () => {
    expect(auditDesignTokens(designTokens).filter((v) => v.token.startsWith("textSize."))).toEqual([]);
    const shrunk = { ...designTokens, textSize: { ...designTokens.textSize, small: 0.7 } };
    expect(auditDesignTokens(shrunk)).toContainEqual(expect.objectContaining({ rule: "min-body-size", token: "textSize.small" }));
  });
});

describe("the six chart series (#801, ADR-0091): one categorical palette, validated for colour-vision deficiency", () => {
  it("are chart1 to chart6 in that order, with the prototype's validated values in each theme (CVD ΔE ≥ 8.4 between neighbours)", () => {
    expect(CHART_SERIES).toEqual(["chart1", "chart2", "chart3", "chart4", "chart5", "chart6"]);
    expect(CHART_SERIES.map((token) => designTokens.color[token].light)).toEqual(["#6a78ee", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300"]);
    expect(CHART_SERIES.map((token) => designTokens.color[token].dark)).toEqual(["#6a78ee", "#d95926", "#199e70", "#c98500", "#d55181", "#008300"]);
  });

  it("keep 3:1 against the background in the dark theme; in the light one, at least the indigo, the orange and the green", () => {
    for (const token of CHART_SERIES) expect(contrastRatio(designTokens.color[token].dark, designTokens.color.background.dark)).toBeGreaterThanOrEqual(3);
    for (const token of ["chart1", "chart2", "chart6"] as const) expect(contrastRatio(designTokens.color[token].light, designTokens.color.background.light)).toBeGreaterThanOrEqual(3);
  });

  it("holds chart2 to 3:1, now the orange: the pink is chart5's, two pinks in one palette would not be told apart", () => {
    expect(auditDesignTokens(withColor("chart2", "light", "#f4b9a4"))).toContainEqual(expect.objectContaining({ rule: "contrast", token: "chart2", theme: "light" }));
  });
});

describe("the monogram colours (ADR-0126): eight, under initials that read at AA in both themes", () => {
  it("are monogram1 to monogram8, each with its light and dark value, and the logo's tile is white in both themes", () => {
    expect(MONOGRAM_COLOURS).toHaveLength(8);
    for (const token of MONOGRAM_COLOURS) {
      for (const theme of ["light", "dark"] as const) expect(contrastRatio(designTokens.color.onMonogram[theme], designTokens.color[token][theme])).toBeGreaterThanOrEqual(4.5);
    }
    expect(new Set(MONOGRAM_COLOURS.map((token) => designTokens.color[token].light)).size).toBe(8);
    expect(new Set(MONOGRAM_COLOURS.map((token) => designTokens.color[token].dark)).size).toBe(8);
    expect(designTokens.color.logoTile).toEqual({ light: "#ffffff", dark: "#ffffff" });
  });
});
