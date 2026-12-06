import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// ADR-0126: a logo's fetch is queued when an entity gets a domain, never when a page is viewed, so that no Candidate's
// view makes Jobbbox call a site. No page or layout queues one, nor does the route serving the logos.
const app = fileURLToPath(new URL("../app/", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
}

describe("the fetch of an Entity Logo is never queued on view (ADR-0126)", () => {
  it("is queued by no page, no layout, and not by the logos' route", () => {
    const viewed = files(app).filter((file) => /(^|\/)(page|layout|template)\.tsx$/.test(file) || file.includes(join("logos", "d")));
    expect(viewed.length).toBeGreaterThan(40);
    const queuing = viewed.filter((file) => /queueEntityLogo|ENTITY_LOGO_FETCH_QUEUE|\.enqueue\(|logoQueue/.test(readFileSync(file, "utf8")));
    expect(queuing.map((file) => relative(app, file))).toEqual([]);
  });
});
