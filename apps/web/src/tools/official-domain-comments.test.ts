import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The Tools' catalogue, as written: a comment is not in the module the tests import. */
const CATALOGUE = new URL("../../../../packages/shared/src/tools.ts", import.meta.url);

describe("a Tool with no Official domain (ADR-0126 point 4, #1271)", () => {
  it("says why in a comment beside its `officialDomain: null`: the State's, Jobbbox's own, or many sites", () => {
    const lines = readFileSync(CATALOGUE, "utf8").split("\n");
    const nulls = lines.flatMap((line, at) => (/\bofficialDomain: null\b/.test(line) ? [at] : []));
    expect(nulls.length).toBeGreaterThan(0);
    for (const at of nulls) expect(`${lines[at - 1]}\n${lines[at]}`, `tools.ts:${at + 1}`).toMatch(/\/\/ \S|\/\*\*? \S/);
  });
});
