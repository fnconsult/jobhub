import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { fromNewAddress, requestSignInLink, signInWithMagicLink } from "./support/candidate";
import { codeIn, emailsTo } from "./support/mailbox";
import { forgetTwoStepVerification } from "./support/two-step";
import { startOwnServer, type OwnServer } from "./support/own-server";

// Issue #1262 (ADR-0126): the Entity Logos, as seen from the public entry points. `GET /logos/d/<domain>.png?s=64|128`
// answers from the logo store only; `npm run logos:fetch -- <domain>` is the Beta's way to fetch one; the Back Office's
// Outils lists the Tool « Logos des sites ». The worker's fetch itself (icon order, re-encoding, refusals) is covered
// at its own entry point by apps/worker/src/entity-logo-fetch/*.test.ts: the suite's machines have no outbound network,
// and the fetcher refuses private addresses, so a fake site on localhost cannot be read by design.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const tools = fr.admin.tools;
const origin = process.env.E2E_WEB_ORIGIN!;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const SUPER_ADMIN = "entity-logos-office@e2e.jobbbox.test";
const SIGN_IN_SUBJECT = "Votre lien de connexion à Jobbbox";
const PORT_OFFSET = 1262;
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});

const png = (side: number, red: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: red, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();

/** A logo kept for `domain`, as the worker's fetch leaves it. */
async function keepLogo(domain: string, red = 200) {
  const [png64, png128] = await Promise.all([png(64, red), png(128, red)]);
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128`,
    [domain, png64, png128, `https://${domain}/apple-touch-icon.png`],
  );
  return { png64, png128 };
}

const logoRows = async (domain: string) => (await database.query("SELECT * FROM entity_logo WHERE domain = $1", [domain])).rows;
// Other specs keep and queue logos in parallel, so a count of the whole table races them: a test compares only the
// domains it asked for, and a row new since its snapshot for any other domain is another test's.
const keptDomains = async () => new Set<string>((await database.query("SELECT domain FROM entity_logo")).rows.map((row) => row.domain));
const newAmong = (before: Set<string>, after: Set<string>, asked: string[]) =>
  [...after].filter((domain) => !before.has(domain) && asked.some((name) => name.toLowerCase() === domain.toLowerCase()));
/** Fetch jobs queued for the worker (pg-boss), none when its tables do not exist yet. */
async function queuedFetches(domain: string): Promise<number> {
  const exists = await database.query("SELECT to_regclass('pgboss.job') AS t");
  if (!exists.rows[0].t) return 0;
  const { rows } = await database.query("SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'entity-logo-fetch' AND data->>'domain' = $1", [domain]);
  return rows[0].n;
}

function fetchLogo(domain: string, databaseUrl = process.env.E2E_DATABASE_URL!) {
  return spawnSync("npm", ["run", "--silent", "logos:fetch", "--", domain], { env: { ...process.env, DATABASE_URL: databaseUrl, NODE_OPTIONS: "" }, encoding: "utf8", timeout: 120_000 });
}

test.describe("GET /logos/d/<domain>.png", () => {
  test("answers from the logo store: the PNG at 64 (default) and 128 px with its type, cache, ETag and nosniff headers, and a 304 for the same ETag", async ({ request }) => {
    const domain = `acme-${unique()}.fr`;
    const kept = await keepLogo(domain);

    const small = await request.get(`/logos/d/${domain}.png`);
    expect(small.status()).toBe(200);
    expect(small.headers()["content-type"]).toBe("image/png");
    expect(small.headers()["cache-control"]).toMatch(/public, max-age=\d+/);
    expect(small.headers()["x-content-type-options"]).toBe("nosniff");
    const etag = small.headers()["etag"]!;
    expect(etag).toMatch(/^"[^"]+"$/);
    const body = await small.body();
    expect(body.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
    expect(body.equals(kept.png64)).toBe(true);
    expect(await sharp(body).metadata()).toMatchObject({ width: 64, height: 64 });

    const explicit = await request.get(`/logos/d/${domain}.png?s=64`);
    expect((await explicit.body()).equals(kept.png64)).toBe(true);
    const large = await request.get(`/logos/d/${domain}.png?s=128`);
    expect(large.status()).toBe(200);
    expect(large.headers()["etag"]).not.toBe(etag);
    expect(await sharp(await large.body()).metadata()).toMatchObject({ width: 128, height: 128 });

    const again = await request.get(`/logos/d/${domain}.png`, { headers: { "If-None-Match": etag } });
    expect(again.status()).toBe(304);
    expect(again.headers()["etag"]).toBe(etag);
    expect((await again.body()).length).toBe(0);
  });

  test("answers 404 for a logo not kept, a size not kept or a domain that is not served, and writes and queues nothing", async ({ request }) => {
    const domain = `unknown-${unique()}.fr`;
    const kept = `kept-${unique()}.fr`;
    await keepLogo(kept);
    const jobsBefore = await queuedFetches(domain);
    const rowsBefore = await keptDomains();

    for (const path of [
      `/logos/d/${domain}.png`,
      `/logos/d/${domain}.png?s=128`,
      `/logos/d/${kept}.png?s=256`,
      `/logos/d/${kept}.png?s=64&s=128`,
      `/logos/d/${kept}`,
      `/logos/d/${kept}.jpg`,
      `/logos/d/${kept.toUpperCase()}.png`,
      "/logos/d/localhost.png",
      "/logos/d/127.0.0.1.png",
      "/logos/d/jobs2web.com.png",
      "/logos/d/mjt.lu.png",
      "/logos/d/sendgrid.net.png",
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      expect(response.headers()["x-content-type-options"], path).toBe("nosniff");
      expect(response.headers()["content-type"], path).not.toContain("image/");
    }
    expect(await logoRows(domain)).toEqual([]);
    expect(await queuedFetches(domain)).toBe(jobsBefore);
    expect(newAmong(rowsBefore, await keptDomains(), [domain, kept])).toEqual([]);
  });

  test("a domain whose fetch found no icon is a 404 too, and a request never queues its fetch again", async ({ request }) => {
    const domain = `none-${unique()}.fr`;
    await database.query("INSERT INTO entity_logo (domain, status, failed_at) VALUES ($1, 'none', now())", [domain]);
    expect((await request.get(`/logos/d/${domain}.png?s=64`)).status()).toBe(404);
    expect((await logoRows(domain))[0]).toMatchObject({ status: "none", png_64: null, png_128: null });
    expect(await queuedFetches(domain)).toBe(0);
  });

  test("is never what queues a fetch: viewing the public pages and a missing logo leaves the store and the queue as they were", async ({ page }) => {
    const domain = `viewed-${unique()}.fr`;
    const before = await keptDomains();
    const shown = new Set<string>([domain]);
    page.on("request", (request) => {
      const match = /^\/logos\/d\/([^/]+)\.png$/.exec(new URL(request.url()).pathname);
      if (match) shown.add(decodeURIComponent(match[1]));
    });
    await page.goto("/");
    await page.goto("/connexion");
    expect((await page.goto(`/logos/d/${domain}.png`))?.status()).toBe(404);
    expect(await logoRows(domain)).toEqual([]);
    for (const name of shown) expect(await queuedFetches(name), name).toBe(0);
    expect(newAmong(before, await keptDomains(), [...shown])).toEqual([]);
  });

  test("holds no Candidate's data: the table has no column of one, and a logo is the same for everyone, signed in or not", async ({ request, browser }) => {
    const columns = (await database.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'entity_logo' ORDER BY column_name")).rows.map((row) => row.column_name);
    expect(columns).toEqual(expect.arrayContaining(["domain", "status", "png_64", "png_128", "source_url", "fetched_at", "failed_at"]));
    expect(columns.filter((name) => /account|candidate|user|profile|email/.test(name))).toEqual([]);

    const domain = `same-${unique()}.fr`;
    await keepLogo(domain);
    const anonymous = await (await request.get(`/logos/d/${domain}.png`)).body();
    const context = await browser.newContext({ baseURL: origin });
    const page = await context.newPage();
    await signInWithMagicLink(page, SUPER_ADMIN);
    const signedIn = await page.request.get(`/logos/d/${domain}.png`);
    expect(signedIn.status()).toBe(200);
    expect((await signedIn.body()).equals(anonymous)).toBe(true);
    await context.close();
  });

  test("stays open during the second sign-in step, with no session cookie needed", async ({ page }) => {
    await forgetTwoStepVerification(process.env.E2E_DATABASE_URL, SUPER_ADMIN);
    const domain = `second-${unique()}.fr`;
    await keepLogo(domain);
    const links = () => emailsTo(SUPER_ADMIN).filter((message) => message.subject === SIGN_IN_SUBJECT);
    const already = links().length;
    await fromNewAddress(page);
    await page.goto("/connexion");
    await requestSignInLink(page, SUPER_ADMIN);
    await expect.poll(() => links().length).toBeGreaterThan(already);
    await page.getByLabel(fr.signIn.codeLabel).fill(codeIn(links()[already]!));
    await page.getByRole("button", { name: fr.signIn.codeSubmit }).click();
    await expect(page).toHaveURL(/\/connexion\/deuxieme-etape/);
    // The session is pending: an API of the app is refused, a logo is served.
    expect((await page.request.get("/api/profiles")).status()).toBe(401);
    const response = await page.request.get(`/logos/d/${domain}.png?s=128`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
  });
});

test.describe("during maintenance", () => {
  let server: OwnServer;
  test.afterAll(async () => {
    await server?.stop();
  });

  test("the logos stay served like /brand, while the app answers 503", async ({ request }) => {
    server = await startOwnServer(PORT_OFFSET, "entity_logos_maintenance", { MAINTENANCE_MODE: "true" });
    const own = new pg.Pool({ connectionString: server.databaseUrl, max: 1 });
    try {
      const domain = `maint-${unique()}.fr`;
      await own.query("INSERT INTO entity_logo (domain, status, png_64, png_128, fetched_at) VALUES ($1, 'ok', $2, $2, now())", [domain, await png(64, 90)]);
      expect((await request.get(`${server.origin}/compte`)).status()).toBe(503);
      expect((await request.get(`${server.origin}/brand/icon-192.png`)).status()).toBe(200);
      const logo = await request.get(`${server.origin}/logos/d/${domain}.png`);
      expect(logo.status()).toBe(200);
      expect(logo.headers()["content-type"]).toBe("image/png");
      expect((await request.get(`${server.origin}/logos/d/missing-${unique()}.fr.png`)).status()).toBe(404);
    } finally {
      await own.end();
    }
  });
});

test.describe("npm run logos:fetch -- <domain>", () => {
  test("refuses what no logo is kept for (a private name or address, a shared sending platform, Jobbbox's own), exits 2 and writes nothing", async () => {
    const refused = ["localhost", "127.0.0.1", "192.168.1.10", "jobs2web.com", "mjt.lu", "sendgrid.net"];
    const before = await keptDomains();
    for (const input of refused) {
      const run = fetchLogo(input);
      expect(run.status, `${input}: ${run.stdout}${run.stderr}`).toBe(2);
      expect(run.stderr).toContain("no logo is kept for it");
    }
    expect(fetchLogo("").status).toBe(2);
    expect(newAmong(before, await keptDomains(), refused)).toEqual([]);
  });

  test("a domain whose site cannot be read keeps no logo (status none, exit 1), serves a 404, and records its request under the domain alone", async ({ request }) => {
    const domain = `acme-${unique()}.fr`;
    const run = fetchLogo(`https://www.${domain.toUpperCase()}/carrieres?token=secret`);
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(1);
    expect(run.stdout).toContain(`${domain}: no logo`);
    expect((await database.query("SELECT status, png_64, png_128 FROM entity_logo WHERE domain = $1", [domain])).rows[0]).toMatchObject({ status: "none", png_64: null, png_128: null });
    expect((await request.get(`/logos/d/${domain}.png`)).status()).toBe(404);

    const calls = (await database.query("SELECT operation, ok FROM external_api_usage WHERE provider = 'entity-logos' AND operation LIKE $1", [`%${domain}%`])).rows;
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.operation).toBe(`GET ${domain}`);
      expect(call.operation).not.toMatch(/https?:|\/|token|secret/);
    }
  });
});

test.describe("Outils", () => {
  test("lists « Logos des sites » under Référentiels, no key needed and EU; its page lists its requests by domain only", async ({ page }) => {
    const domain = `acme-${unique()}.fr`;
    expect(fetchLogo(domain).status).toBe(1);
    await signInWithMagicLink(page, SUPER_ADMIN);
    await page.goto("/admin/outils");
    const row = page.getByRole("table", { name: tools.categories.reference_data }).getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^Logos des sites/ }) });
    await expect(row).toBeVisible();
    await expect(row).toContainText(tools.statuses.no_key_needed);

    await row.getByRole("link", { name: "Logos des sites" }).click();
    await expect(page).toHaveURL(/\/admin\/outils\/entity-logos$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Logos des sites");
    await expect(page.getByRole("definition").filter({ hasText: tools.residencies.eu })).toBeVisible();
    const calls = page.getByRole("table", { name: tools.callsCaption.replace("{{name}}", "Logos des sites") });
    await expect(calls.getByRole("row").filter({ hasText: `GET ${domain}` }).first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/https?:\/\/[^\s]*(robots|favicon|apple-touch)/);
  });
});
