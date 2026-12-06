import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { serveFixtureLogos } from "./support/entity-logos";

// Issue #1268 (ADR-0126 points 4, 5 and 9.5): the vendors' logos in the Back Office, every Tool's. Outils names each Tool
// after its Entity Logo, and a Tool's page in its title; Consommation IA names each AI provider and each external API the
// same way. A Tool with an Official domain shows the logo Jobbbox serves for it; one without (Jobbbox's own worker, the
// State's register) its Monogram; Jobbbox's own Coach Actions (Routes locales) no logo. The logo store never holds a real
// brand's logo in the tests, so a fixture's file stands in for the vendors' domains (serveFixtureLogos), and the browser
// asks no third party (ADR-0126 point 2).
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const admin = fr.admin;
const origin = process.env.E2E_WEB_ORIGIN!;
// Its own permanent super-admin (playwright.config.ts): two sign-ins of one address at once can pick up each other's link.
const SUPER_ADMIN = "logos-back-office@e2e.jobbbox.test";
/** The tests' own logo, lent to the vendors these pages name. */
const FIXTURE = "atelier-exemple.test.png";
const STAND = { "mistral.ai": FIXTURE, "lusha.com": FIXTURE };

/** Every request the page makes to a host other than Jobbbox's own: none is allowed (ADR-0126 point 2). */
function thirdPartyRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    if (url.origin !== origin) seen.push(request.url());
  });
  return seen;
}

/** The Entity Logo inside `scope`: the image Jobbbox serves for `domain`, loaded (the fixture's, not a Monogram), at `size`. */
async function expectLogoOf(scope: Locator, domain: string, size: "xs" | "md") {
  const image = scope.locator(`img.ds-entity-logo__image[src^="/logos/d/${domain}.png"]`).first();
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Decorative: its name beside it says what it is.
  await expect(image).toHaveAttribute("alt", "");
  await expect(scope.locator(".ds-entity-logo").first()).toHaveAttribute("data-size", size);
}

/** The Monogram inside `scope`, in place of a logo: its Tool has no Official domain. */
async function expectMonogram(scope: Locator, size: "xs" | "md") {
  const monogram = scope.locator(".ds-entity-logo[data-monogram]");
  await expect(monogram).toBeVisible();
  await expect(monogram).toHaveAttribute("data-size", size);
  await expect(scope.locator("img.ds-entity-logo__image")).toHaveCount(0);
}

/**
 * Every Entity Logo's image on the page asked for and loaded or failed: a long Back Office page keeps most of its lazy
 * images out of view, so each is made eager first. Then no logo request is left that could reach a third party.
 */
async function everyLogoSettled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>("img.ds-entity-logo__image")).map((img) => {
        if (img.complete) return null;
        const done = new Promise((settled) => {
          img.addEventListener("load", settled, { once: true });
          img.addEventListener("error", settled, { once: true });
        });
        img.loading = "eager";
        return done;
      }),
    ),
  );
}

async function query(sql: string, values: unknown[] = []) {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(sql, values);
  } finally {
    await db.end();
  }
}

const toolsTable = (page: Page, category: string) => page.getByRole("table", { name: admin.tools.categories[category] });
const rowHeader = (table: Locator, name: string) => table.getByRole("rowheader", { name: new RegExp(`^${name.replace(/[.()]/g, "\\$&")}`) });

test.describe("the vendors' logos in the Back Office (#1268)", () => {
  test("Outils: each Tool after its logo, or its Monogram with no Official domain, its page titled the same; from Jobbbox alone", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    await signInWithMagicLink(page, SUPER_ADMIN);

    await page.goto("/admin/outils");
    await expectLogoOf(rowHeader(toolsTable(page, "ai_model"), "Mistral AI"), "mistral.ai", "xs");
    // Jobbbox's own worker fetches the logos: no vendor, its Monogram.
    await expectMonogram(rowHeader(toolsTable(page, "reference_data"), "Logos des sites"), "xs");
    // The State's register: never the Marianne (#318 §7), its Monogram.
    await expectMonogram(rowHeader(toolsTable(page, "company_data"), "recherche-entreprises.api.gouv.fr"), "xs");
    // Jobbbox's own Coach Actions keep their words, with no logo.
    await expect(toolsTable(page, "local_routes").locator(".ds-entity-logo")).toHaveCount(0);
    await everyLogoSettled(page);

    await page.goto("/admin/outils/mistral");
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText("Mistral AI");
    await expectLogoOf(title, "mistral.ai", "md");

    await page.goto("/admin/outils/entity-logos");
    await expectMonogram(page.getByRole("heading", { level: 1 }), "md");
    await everyLogoSettled(page);
    expect(others).toEqual([]);
  });

  test("Consommation IA: each AI provider and each external API after its logo, or its Monogram with no Official domain; from Jobbbox alone", async ({ page }) => {
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const model = `e2e-logos-${tag}`;
    const operation = `GET /logos-back-office/${tag}`;
    await query(
      `INSERT INTO ai_usage (at, task, provider, endpoint, model, input_tokens, output_tokens, cost_eur, ok, duration_ms, outcome)
       VALUES (now(), 'scoring', 'mistral', 'e2e', $1, 120, 40, 0, true, 800, 'ok')`,
      [model],
    );
    for (const provider of ["lusha", "recherche_entreprises"]) {
      await query(`INSERT INTO external_api_usage (at, provider, operation, ok, http_status, duration_ms, cost_eur) VALUES (now(), $1, $2, true, 200, 10, 0)`, [provider, operation]);
    }

    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    await signInWithMagicLink(page, SUPER_ADMIN);
    await page.goto("/admin/consommation-ia");

    const byModel = page.getByRole("table", { name: admin.aiUsage.byModelCaption }).getByRole("row").filter({ hasText: model });
    await expect(byModel.getByRole("rowheader")).toHaveText("mistral");
    await expectLogoOf(byModel.getByRole("rowheader"), "mistral.ai", "xs");

    const external = page.getByRole("table", { name: admin.aiUsage.externalCaption }).getByRole("row").filter({ hasText: operation });
    const lusha = external.filter({ has: page.getByRole("rowheader", { name: "lusha", exact: true }) }).getByRole("rowheader");
    await expectLogoOf(lusha, "lusha.com", "xs");
    const register = external.filter({ has: page.getByRole("rowheader", { name: "recherche_entreprises", exact: true }) }).getByRole("rowheader");
    await expectMonogram(register, "xs");

    await everyLogoSettled(page);
    expect(others).toEqual([]);
  });

  test("Paramètres: a task's « Fournisseur · modèle » after its provider's logo, the provider's sheet titled with it", async ({ page }) => {
    const others = thirdPartyRequests(page);
    await serveFixtureLogos(page, STAND);
    await signInWithMagicLink(page, SUPER_ADMIN);

    await page.goto("/admin/parametres?tab=ia");
    const runsOn = page.locator("tr[data-ai-task]").first().getByRole("cell").first();
    await expect(runsOn).toContainText("Mistral AI");
    await expectLogoOf(runsOn, "mistral.ai", "xs");
    // A native <select> keeps its words alone.
    await expect(page.locator("select .ds-entity-logo, datalist .ds-entity-logo")).toHaveCount(0);

    await page.goto("/admin/parametres?tab=ia&fournisseur=mistral");
    const sheet = page.getByRole("dialog", { name: "Mistral AI" });
    await expectLogoOf(sheet.getByRole("heading", { name: "Mistral AI" }), "mistral.ai", "md");
    await everyLogoSettled(page);
    expect(others).toEqual([]);
  });
});
