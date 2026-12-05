import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { entityLogosSettled, FIXTURE_LOGOS } from "./support/entity-logos";
import { newAddress } from "./support/mailbox";

// Issue #1269 (ADR-0126 points 4 and 6): the logo of a site (a job board, a source site, an email sender) beside its
// name, served by Jobbbox from its logo store. The Exit Page shows it when one is kept and nothing otherwise; « Voir
// l'offre sur <site> » and the « À capturer » line show it, or a Monogram. No page asks a site outside Jobbbox for
// anything, the Exit Page before its click included. Sites are fictional, on the reserved `.test` domain (RFC 2606),
// and their logo is the tests' own fixture (e2e/public/logos/d/), kept in the suite's logo store as the worker would.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const origin = process.env.E2E_WEB_ORIGIN!;
const FIXTURE_PNG = readFileSync(`${FIXTURE_LOGOS}/atelier-exemple.test.png`);
const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test.use({ baseURL: origin });

const database = new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
test.afterAll(async () => {
  await database.end();
});

/** The fixture logo, kept for `domain` as the worker's fetch leaves it. */
async function keepLogo(domain: string) {
  await database.query(
    `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $2, $3, now())
     ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, fetched_at = now()`,
    [domain, FIXTURE_PNG, `https://${domain}/apple-touch-icon.png`],
  );
}

const logoRow = async (domain: string) => (await database.query("SELECT status FROM entity_logo WHERE domain = $1", [domain])).rows[0] as { status: string } | undefined;

/** Every request the page makes, by its URL: what must stay on Jobbbox's own origin. */
function requestsOf(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  return urls;
}

const offOrigin = (urls: string[]) => urls.filter((url) => /^https?:/.test(url) && new URL(url).origin !== origin);

/** Whether the image loaded (a logo kept and served), not its Monogram's fallback. */
const loaded = (page: Page, selector: string) => page.locator(selector).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

test.describe("the Exit Page shows the site's logo only when Jobbbox keeps one", () => {
  test("a fixture domain with a logo: the logo beside the site's name; another without: none, not even a Monogram; no request leaves Jobbbox before the click", async ({ page }) => {
    const withLogo = `atelier-${tag()}.test`;
    const withoutLogo = `sans-logo-${tag()}.test`;
    await keepLogo(withLogo);
    const requests = requestsOf(page);

    // Reached from outside Jobbbox (no referrer), the Exit Page waits for a click: nothing goes to the site meanwhile.
    await page.goto(`/sortie?url=${encodeURIComponent(`https://www.${withLogo}/offres/1`)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr.errorPage.exit.title);
    const site = page.locator(".ds-error__site");
    await expect(site).toHaveText(withLogo);
    const logo = site.locator("img.ds-entity-logo__image");
    await expect(logo).toHaveAttribute("src", `/logos/d/${withLogo}.png?s=64`);
    await expect(logo).toHaveAttribute("alt", "");
    await expect(site.locator(".ds-entity-logo")).toHaveAttribute("data-size", "lg");
    await entityLogosSettled(page);
    expect(await loaded(page, ".ds-error__site img")).toBe(true);
    await expect(page.getByRole("link", { name: fr.errorPage.exit.continue.replace("{{site}}", withLogo) })).toBeVisible();

    await page.goto(`/sortie?url=${encodeURIComponent(`https://${withoutLogo}/carrieres`)}`);
    await expect(page.locator(".ds-error__site")).toHaveText(withoutLogo);
    await expect(page.locator(".ds-error__site .ds-entity-logo")).toHaveCount(0);

    expect(offOrigin(requests)).toEqual([]);
    expect(requests.filter((url) => url.includes(`/logos/d/${withoutLogo}`))).toEqual([]);
    // Opening an Exit Page never queues a logo's fetch (ADR-0126).
    expect(await logoRow(withoutLogo)).toBeUndefined();
  });
});

test.describe("a site's logo beside its name on the Candidate's pages", () => {
  test("« Voir l'offre sur <site> »: the logo of the Job Offer's site, whose fetch its saving queued; no request leaves Jobbbox", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("site-logos-source"));
    const withLogo = `emplois-${tag()}.test`;
    const withoutLogo = `annonces-${tag()}.test`;
    await keepLogo(withLogo);

    const capture = async (domain: string) => {
      const response = await page.request.post("/api/job-offers", {
        data: { source: { url: `https://www.${domain}/offres/${tag()}` }, title: `Responsable paie ${tag()}`, content: `Une offre publiée sur ${domain} (${tag()}).` },
        headers: { origin },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).id as string;
    };
    const shown = await capture(withLogo);
    const unknown = await capture(withoutLogo);
    // Saving the Job Offer queued the fetch of its site's logo, under its domain without www.
    expect(await logoRow(withoutLogo)).toEqual({ status: "pending" });
    expect(await logoRow(withLogo)).toEqual({ status: "ok" });

    const requests = requestsOf(page);
    await page.goto(`/offres/${shown}`);
    const source = page.locator(".site-name", { has: page.getByRole("link", { name: new RegExp(withLogo.replace(/\./g, "\\.")) }) });
    await expect(source.locator("img")).toHaveAttribute("src", `/logos/d/${withLogo}.png?s=64`);
    await expect(source.locator(".ds-entity-logo")).toHaveAttribute("data-size", "sm");
    await entityLogosSettled(page);
    expect(await loaded(page, ".site-name img")).toBe(true);

    // A site whose logo is not kept yet: its Monogram, after the 404 of its address on Jobbbox.
    await page.goto(`/offres/${unknown}`);
    const monogram = page.locator(".site-name", { has: page.getByRole("link", { name: new RegExp(withoutLogo.replace(/\./g, "\\.")) }) }).locator("[data-monogram]");
    await expect(monogram).toBeVisible();
    expect(offOrigin(requests)).toEqual([]);
  });

  test("an « À capturer » line: the sender's logo beside « reçue de <domain> »; no request leaves Jobbbox", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("site-logos-to-capture"));
    const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
    const sender = `alertes-${tag()}.test`;
    await keepLogo(sender);
    const title = `Gestionnaire de paie ${tag()}`;
    await database.query(
      `INSERT INTO offer_box_entry (candidate_id, first_arrival_at, arrival_sources, capture_key, capture_link, capture_title, capture_sender_domain)
       VALUES ($1, now(), jsonb_build_object('email', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), $2, $3, $4, $5)`,
      [candidateId, `site-logo-${title}`, `https://www.${sender}/offres/1`, title, sender],
    );

    const requests = requestsOf(page);
    await page.goto("/recherches");
    const line = page.getByRole("listitem", { name: title });
    const from = line.locator(".offer-box-facts .site-name");
    await expect(from).toContainText(`reçue de ${sender}`);
    await expect(from.locator("img")).toHaveAttribute("src", `/logos/d/${sender}.png?s=64`);
    await entityLogosSettled(page);
    expect(await from.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth > 0)).toBe(true);
    expect(offOrigin(requests)).toEqual([]);
  });
});
