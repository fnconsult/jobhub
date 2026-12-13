import { describe, expect, it } from "vitest";
// Public entry point of the page-reading package (what the apps import), not html.ts directly.
import { htmlToText } from "./index";

describe("page reading entry point: unclosed list item tags (#1368)", () => {
  it("reads 20 000 unclosed <li tags in under a second", () => {
    const start = performance.now();
    htmlToText("<li".repeat(20_000));
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("still reads a normal list as bullets", () => {
    expect(htmlToText("<ul><li>a</li><li>b</li></ul>")).toBe("• a\n• b");
  });
});
