import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { auditStylesheet } from "@jobhub/shared/design";

// The web app's one stylesheet (ADR-0018), held to the ADR-0009 floor like the prototype it follows (#132).
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

/** The selectors of the innermost rule blocks that set `font-size: var(--font-size-meta)`. */
function metadataSizeSelectors(source: string): string[] {
  const found: string[] = [];
  for (const block of source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/font-size\s*:\s*var\(--font-size-meta\)/i.test(block[2]!)) found.push(block[1]!.trim().replace(/\s+/g, " "));
  }
  return found;
}

/**
 * Where the page stylesheet sets the metadata size. ADR-0057: pills, small buttons, segmented options and field
 * errors stay at body size; only metadata lines and hints are small. The stylesheet audit reads no `var()` size,
 * so this list is the check: a new entry is a decision against ADR-0057, not a free style choice.
 */
const METADATA_SIZE_SELECTORS = [
  ".live-action-spent, .chat-stopped-spent", // the spend line under a finished action
  ".provenance-line", // where a value came from
  ".coach-report-author", // who wrote a session report in the thread, a Human Coach (#867)
  ".fiche-link-detail", // where a Result stands, under its name in the Fiche (#603)
  ".context-bar-figures", // the Context bar's messages and jetons, under its bar (#607)
  ".job-offer-found-at", // where an Employer lookup found the Job Offer, under its source (ADR-0136, #1316)
  ".sidebar-count", // a count beside a sidebar link
  ".release-line", // « Version de Jobbbox » (#559)
  ".usage-meter-renews", // when the usage meter renews
  ".usage-meter-detail",
  ".account-plan, .account-email", // the Plan under the Candidate's name, the email under « Prénom Nom » (#923)
  ".account-initials", // the Candidate's initials, hidden from screen readers: a mark, not text (#923)
  ".signalement-tip", // a hint
  ".signalement-meta",
  ".cv-card-meta", // a Master CV card's version line and the full editor's hint (#468)
  ".ai-activity-summary",
  ".ai-activity-meta",
  ".activity-entry-sub, .activity-entry-time", // an Activité entry's result, cost and time, under its title (#808)
  ".chart-axis span", // chart axis labels
  ".chart-x",
  ".chart-threshold-label",
];

describe("the web app's stylesheet", () => {
  it("stays on the ADR-0009 floor: no type below 16px, text only in audited text colours, colours only as tokens", () => {
    expect(auditStylesheet(css)).toEqual([]);
  });

  it("sets the metadata size only on metadata lines, never on a pill or a label (ADR-0057)", () => {
    expect(metadataSizeSelectors(css)).toEqual(METADATA_SIZE_SELECTORS);
  });
});
