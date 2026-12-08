import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page, type Request } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { signInWithMagicLink } from "./support/candidate";

// Issue #1277 (ADR-0126 points 3 and 4): Logo.dev, the fallback of the worker's logo fetch, through the entry points a
// person or the Beta uses: `npm run logos:fetch -- <domain>` (the worker's own fetch, in a process of its own),
// `GET /logos/d/<domain>.png` (what Jobbbox serves), and the Back Office (Outils, the company's sheet). The sites and
// Logo.dev's API are faked inside the CLI's process by e2e/support/fake-logo-dev.mjs (no outbound network in the suite,
// and the fetcher refuses private addresses); the key is a dummy. The fetcher's own rules (icon order, refusals, the
// answers of Logo.dev's API) are covered by apps/worker/src/entity-logo-fetch/*.test.ts.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const tools = fr.admin.tools;
const companies = fr.admin.companies;
// Its own permanent super-admin (playwright.config.ts): two sign-ins of one address at once can pick up each other's link.
const SUPER_ADMIN = "logo-dev-office@e2e.jobbbox.test";
const KEY = "sk_e2e_dummy_not_a_real_key";
const PNG_SIGNATURE = "89504e470d0a1a0a";
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const domainOf = (label: string) => `${label}-${tag}.test`;

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});
test.describe.configure({ mode: "serial", timeout: 180_000 });

type Plan = Record<string, { site: "icon" | "none" | "down"; logoDev?: "found" | "not_found" | "error" }>;
type Logged = { url: string; authorization: string | null };
const logDir = mkdtempSync(path.join(os.tmpdir(), "logo-dev-e2e-"));
let runs = 0;

/**
 * `npm run logos:fetch -- <input>` with the sites and Logo.dev faked as `plan` says. `env` sets the Tool: its Platform
 * Setting and its key. Returns what the CLI printed and every request it made to Logo.dev.
 */
function fetchLogo(input: string, plan: Plan, env: Record<string, string> = { LOGO_DEV_ENABLED: "true", LOGO_DEV_SECRET_KEY: KEY }) {
  const log = path.join(logDir, `requests-${(runs += 1)}.jsonl`);
  const run = spawnSync("npm", ["run", "--silent", "logos:fetch", "--", input], {
    env: {
      ...process.env,
      LOGO_DEV_ENABLED: "",
      LOGO_DEV_SECRET_KEY: "",
      ...env,
      DATABASE_URL: process.env.E2E_DATABASE_URL!,
      FAKE_LOGO_DEV_PLAN: JSON.stringify(plan),
      FAKE_LOGO_DEV_LOG: log,
      NODE_OPTIONS: `--import=${path.resolve("e2e/support/fake-logo-dev.mjs")}`,
    },
    encoding: "utf8",
    timeout: 120_000,
  });
  const requests: Logged[] = existsSync(log)
    ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Logged)
    : [];
  return { status: run.status, output: `${run.stdout}${run.stderr}`, stdout: run.stdout, requests };
}

const logoRow = async (domain: string) => (await database.query("SELECT status, source, source_url, png_64, png_128 FROM entity_logo WHERE domain = $1", [domain])).rows[0];
const usage = async (domain: string) => (await database.query("SELECT provider, operation, ok, http_status FROM external_api_usage WHERE provider = 'logo_dev' AND operation LIKE $1 ORDER BY id", [`%${domain}%`])).rows;
const lookups = (requests: Logged[]) => requests.filter((request) => new URL(request.url).hostname === "api.logo.dev");

test.describe("npm run logos:fetch: Logo.dev is asked after the site's own failure (#1277)", () => {
  test("a site with no icon, the Tool on and its key set: Logo.dev is asked by the domain, its logo is kept as source logo_dev and served as a PNG, and the calls are recorded", async ({ request }) => {
    const domain = domainOf("found");
    const run = fetchLogo(domain, { [domain]: { site: "none", logoDev: "found" } });
    expect(run.status, run.output).toBe(0);
    expect(run.stdout).toContain(`${domain}: logo kept, from Logo.dev`);

    // The request: Logo.dev's API, with the secret key, the domain and fallback=404, nothing else (never a name).
    const [lookup] = lookups(run.requests);
    expect(lookups(run.requests)).toHaveLength(1);
    const asked = new URL(lookup!.url);
    expect(asked.pathname).toBe("/v2/brands/logo");
    expect([...asked.searchParams.keys()].sort()).toEqual(["domain", "fallback"]);
    expect(asked.searchParams.get("domain")).toBe(domain);
    expect(asked.searchParams.get("fallback")).toBe("404");
    expect(lookup!.authorization).toBe(`Bearer ${KEY}`);
    // Never the CDN a browser uses, nor a public token.
    expect(run.requests.some((each) => new URL(each.url).hostname === "img.logo.dev" || new URL(each.url).searchParams.has("token"))).toBe(false);

    // What is kept: re-encoded as PNG 64 and 128, from Logo.dev.
    const row = await logoRow(domain);
    expect(row).toMatchObject({ status: "ok", source: "logo_dev" });
    expect(await sharp(row.png_64).metadata()).toMatchObject({ format: "png", width: 64, height: 64 });
    expect(await sharp(row.png_128).metadata()).toMatchObject({ format: "png", width: 128, height: 128 });
    const served = await request.get(`/logos/d/${domain}.png?s=128`);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toBe("image/png");
    expect((await served.body()).subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);

    // Each call recorded, by the domain alone: never the key, never a link.
    const calls = await usage(domain);
    expect(calls.length).toBeGreaterThanOrEqual(1);
    for (const call of calls) {
      expect(call).toMatchObject({ provider: "logo_dev", operation: `GET ${domain}`, ok: true });
      expect(call.operation).not.toMatch(/https?:|\/|sk_|token|\?/);
    }
  });

  test("a site that cannot be reached at all (a failure, not only no icon) falls back the same way", async () => {
    const domain = domainOf("down");
    const run = fetchLogo(domain, { [domain]: { site: "down", logoDev: "found" } });
    expect(run.status, run.output).toBe(0);
    expect(run.stdout).toContain("from Logo.dev");
    expect(lookups(run.requests)).toHaveLength(1);
    expect(await logoRow(domain)).toMatchObject({ status: "ok", source: "logo_dev" });
  });

  test("a site that gives its icon is never followed by a call to Logo.dev: the logo is the site's, nothing is recorded under logo_dev", async () => {
    const domain = domainOf("site");
    const run = fetchLogo(domain, { [domain]: { site: "icon", logoDev: "found" } });
    expect(run.status, run.output).toBe(0);
    expect(run.stdout).toContain(`https://${domain}/apple.png`);
    expect(run.requests).toEqual([]);
    expect(await logoRow(domain)).toMatchObject({ status: "ok", source: "site" });
    expect(await usage(domain)).toEqual([]);
  });

  test("Logo.dev answering 404 keeps no logo: status none, exit 1, a 404 served, and the call recorded as a failure under the domain", async ({ request }) => {
    const domain = domainOf("missing");
    const run = fetchLogo(domain, { [domain]: { site: "none", logoDev: "not_found" } });
    expect(run.status, run.output).toBe(1);
    expect(run.stdout).toContain(`${domain}: no logo`);
    expect(run.stdout).toContain("logo_dev_not_found");
    expect(lookups(run.requests)).toHaveLength(1);
    expect(await logoRow(domain)).toMatchObject({ status: "none", source: null, png_64: null, png_128: null });
    expect((await request.get(`/logos/d/${domain}.png`)).status()).toBe(404);
    const calls = await usage(domain);
    expect(calls).toEqual([{ provider: "logo_dev", operation: `GET ${domain}`, ok: false, http_status: 404 }]);
  });

  test("Logo.dev failing (500) keeps no logo either, and says it failed rather than that it has none", async () => {
    const domain = domainOf("broken");
    const run = fetchLogo(domain, { [domain]: { site: "none", logoDev: "error" } });
    expect(run.status, run.output).toBe(1);
    expect(run.stdout).toContain("logo_dev_failed");
    expect(await logoRow(domain)).toMatchObject({ status: "none", png_64: null });
    expect(await usage(domain)).toEqual([{ provider: "logo_dev", operation: `GET ${domain}`, ok: false, http_status: 500 }]);
  });

  test("the Tool off (LOGO_DEV_ENABLED false or unset) or with no key: Logo.dev is never asked, whatever the site gave", async () => {
    const plan = (domain: string): Plan => ({ [domain]: { site: "none", logoDev: "found" } });
    const cases: [string, Record<string, string>][] = [
      ["off", { LOGO_DEV_ENABLED: "false", LOGO_DEV_SECRET_KEY: KEY }],
      ["unset", { LOGO_DEV_SECRET_KEY: KEY }],
      ["nokey", { LOGO_DEV_ENABLED: "true" }],
      ["blankkey", { LOGO_DEV_ENABLED: "true", LOGO_DEV_SECRET_KEY: "   " }],
    ];
    for (const [label, env] of cases) {
      const domain = domainOf(`tool-${label}`);
      const run = fetchLogo(domain, plan(domain), env);
      expect(run.status, `${label}: ${run.output}`).toBe(1);
      expect(run.requests, label).toEqual([]);
      expect(run.stdout, label).not.toContain("logo_dev");
      expect(await logoRow(domain), label).toMatchObject({ status: "none", png_64: null });
      expect(await usage(domain), label).toEqual([]);
    }
  });

  test("never by name: a company's name is refused by the CLI, and no request to Logo.dev ever carries anything but the domain", async () => {
    const before = (await database.query("SELECT count(*)::int AS n FROM entity_logo")).rows[0].n;
    const run = fetchLogo("Atelier Dupont & Fils", { "atelier.test": { site: "none", logoDev: "found" } });
    expect(run.status, run.output).toBe(2);
    expect(run.requests).toEqual([]);
    expect((await database.query("SELECT count(*)::int AS n FROM entity_logo")).rows[0].n).toBe(before);

    // A full address is reduced to its domain: no path, query, token or www reaches Logo.dev.
    const domain = domainOf("reduced");
    const reduced = fetchLogo(`https://www.${domain.toUpperCase()}/carrieres?token=secret#x`, { [domain]: { site: "none", logoDev: "found" } });
    expect(reduced.status, reduced.output).toBe(0);
    const [lookup] = lookups(reduced.requests);
    expect(new URL(lookup!.url).searchParams.get("domain")).toBe(domain);
    expect(lookup!.url).not.toMatch(/token|secret|www\.|carrieres|name=/i);
    for (const call of await usage(domain)) expect(call.operation).toBe(`GET ${domain}`);
  });
});

test.describe("Back Office and the browser (#1277)", () => {
  const FOUND = domainOf("office");
  const NAME = `Atelier Logo Dev ${tag}`;
  const KEY_OF_COMPANY = `name:atelier logo dev ${tag}`;

  test.beforeAll(async () => {
    const run = fetchLogo(FOUND, { [FOUND]: { site: "none", logoDev: "found" } });
    expect(run.status, run.output).toBe(0);
    await database.query(
      `INSERT INTO company (company_key, name, domain, domain_source, updated_at) VALUES ($1, $2, $3, 'feed', now())
       ON CONFLICT (company_key) DO UPDATE SET domain = EXCLUDED.domain`,
      [KEY_OF_COMPANY, NAME, FOUND],
    );
  });

  /** Every request a page makes, to know none goes to Logo.dev. */
  function watch(page: Page) {
    const requests: string[] = [];
    page.on("request", (request: Request) => void requests.push(request.url()));
    return { toLogoDev: () => requests.filter((url) => /(^|\.)logo\.dev$/i.test(new URL(url).hostname)) };
  }

  test("Outils lists Logo.dev under Référentiels, off or key missing, recipient outside the EU, with its calls by domain only; the browser never asks logo.dev", async ({ page }) => {
    const seen = watch(page);
    await signInWithMagicLink(page, SUPER_ADMIN);
    const response = await page.goto("/admin/outils");
    expect(response?.headers()["content-security-policy"] ?? "").not.toMatch(/logo\.dev/);
    const row = page.getByRole("table", { name: tools.categories.reference_data }).getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^Logo\.dev/ }) });
    await expect(row).toBeVisible();
    // Not on in the suite's server (LOGO_DEV_ENABLED false by default, no key): never « Configuré ».
    await expect(row).toContainText(new RegExp(`${tools.statuses.disabled}|${tools.statuses.key_missing}`));
    await expect(row).not.toContainText(tools.statuses.configured);

    await row.getByRole("link", { name: "Logo.dev" }).click();
    await expect(page).toHaveURL(/\/admin\/outils\/logo-dev$/);
    // The Tool page's title holds its EntityLogo (#1268): its Monogram's initials are text, so read the accessible name.
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Logo.dev");
    await expect(page.getByRole("definition").filter({ hasText: tools.residencies.outside_eu })).toBeVisible();
    const calls = page.getByRole("table", { name: tools.callsCaption.replace("{{name}}", "Logo.dev") });
    await expect(calls.getByRole("row").filter({ hasText: `GET ${FOUND}` }).first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/https?:\/\/|sk_|token/i);
    expect(seen.toLogoDev()).toEqual([]);
  });

  test("the company's sheet says its logo comes from Logo.dev, shows it from Jobbbox's own address, and the browser never asks logo.dev", async ({ page }) => {
    const seen = watch(page);
    await signInWithMagicLink(page, SUPER_ADMIN);
    await page.goto(`/admin/activite/entreprises/${encodeURIComponent(KEY_OF_COMPANY)}`);
    await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
    await expect(page.getByTestId("company-domain")).toHaveText(FOUND);
    await expect(page.getByTestId("company-logo-source")).toHaveText(companies.logoFromLogoDev);
    const img = page.getByTestId("company-logo").locator("img");
    await expect(img).toHaveAttribute("src", `/logos/d/${FOUND}.png?s=64`);
    await expect.poll(() => img.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0))).toBeGreaterThan(0);
    expect(seen.toLogoDev()).toEqual([]);
  });

  test("Paramètres offers the Platform Setting LOGO_DEV_ENABLED, off by default, and Logo.dev's key among the Provider Secrets", async ({ page }) => {
    const seen = watch(page);
    await signInWithMagicLink(page, SUPER_ADMIN);
    await page.goto("/admin/parametres?tab=environnement&fournisseur=logo-dev");
    await expect(page.getByText(/LOGO_DEV_ENABLED|Secours Logo\.dev/).first()).toBeVisible();
    await expect(page.getByText("LOGO_DEV_SECRET_KEY").first()).toBeVisible();
    expect(seen.toLogoDev()).toEqual([]);
    const body = await page.getByRole("main").innerText();
    expect(body).not.toContain(KEY);
  });
});
