import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readMotionScripts } from "./motion-scripts-content";
import { articles, HELP_SETTINGS_STATES } from "./index";
import { HELP_LOCALES, type HelpLocale } from "./types";

/**
 * #1234 (ADR-0124): « Reçues par email » is gone; the offers received by email are Boîte de réception entries, under
 * the « Email » chip. No Help Article, Motion Script or Release Note fragment a Candidate reads names it any more.
 */
const RETIRED: Record<HelpLocale, RegExp> = { fr: /reçues par e-?mail »|« reçues par e-?mail/i, en: /received by email »|« received by email/i };
const root = path.resolve(import.meta.dirname, "..");

describe("« Reçues par email », retired (#1234)", () => {
  it.each(HELP_LOCALES)("in %s, no Help Article quotes it", (locale: HelpLocale) => {
    for (const settings of HELP_SETTINGS_STATES) {
      for (const { id, title, body } of articles(locale, settings)) expect(`${title}\n${body}`, `${id} ${JSON.stringify(settings)}`).not.toMatch(RETIRED[locale]);
    }
  });

  it.each(HELP_LOCALES)("in %s, no Motion Script films or names it", (locale: HelpLocale) => {
    for (const script of readMotionScripts(path.join(root, "motions"))[locale]) expect(JSON.stringify(script.steps), script.id).not.toMatch(RETIRED[locale]);
  });

  it("no Release Note fragment of the next Version names it", () => {
    const dir = path.join(root, "releases", "unreleased");
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".md"))) {
      const text = readFileSync(path.join(dir, file), "utf8");
      expect(text, file).not.toMatch(RETIRED.fr);
      expect(text, file).not.toMatch(RETIRED.en);
    }
  });
});
