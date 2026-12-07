import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// ADR-0126 point 2 and 3 (#1277): Logo.dev is asked by the worker alone, server-side, never by a browser, the app or the
// extension, so that no Candidate's address ever reaches it. Its hosts are named in one source file: the worker's client.
const ROOT = new URL("../../../../", import.meta.url).pathname;
const ONLY = "apps/worker/src/entity-logo-fetch/logo-dev.ts";

/** A request to Logo.dev: its API, its CDN, or any address on it. Its Official domain alone (`"logo.dev"`) is not one. */
const LOGO_DEV_ADDRESS = /\b(?:[a-z0-9-]+\.)*logo\.dev\/|\b(?:api|img|cdn)\.logo\.dev\b/i;

/** Every source file of the apps and packages (the extension's and the app's included), tests left out. */
function sources(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name === "node_modules" || entry.name.startsWith(".") || entry.name === "dist" || entry.name === "build") return [];
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return /\.(tsx?|jsx?|mjs|html|json)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  return ["apps", "packages"].flatMap((top) => readdirSync(join(ROOT, top)).flatMap((workspace) => walk(join(ROOT, top, workspace))));
}

describe("Logo.dev is asked by the worker only (ADR-0126, #1277)", () => {
  it("is named by no source file but the worker's client: no page, no app screen, no extension script, no CSP", () => {
    const files = sources();
    expect(files.some((file) => file.includes(join("apps", "extension")))).toBe(true);
    expect(files.some((file) => file.includes(join("apps", "mobile")))).toBe(true);
    const naming = files.filter((file) => LOGO_DEV_ADDRESS.test(readFileSync(file, "utf8"))).map((file) => relative(ROOT, file));
    expect(naming).toEqual([ONLY]);
  });

  it("tells an address on Logo.dev from its Official domain", () => {
    expect(LOGO_DEV_ADDRESS.test("https://img.logo.dev/acme.fr?token=pk_x")).toBe(true);
    expect(LOGO_DEV_ADDRESS.test("https://api.logo.dev/v2/brands/logo?domain=acme.fr")).toBe(true);
    expect(LOGO_DEV_ADDRESS.test('<a href="https://logo.dev/">')).toBe(true);
    expect(LOGO_DEV_ADDRESS.test('officialDomain: "logo.dev",')).toBe(false);
    expect(LOGO_DEV_ADDRESS.test("/logos/d/logo.dev.png?s=64")).toBe(false);
  });
});
