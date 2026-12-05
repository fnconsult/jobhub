import { existsSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";

/** The tests' own logos, at the path Jobbbox serves them from: fictional entities on reserved domains (RFC 2606). */
export const FIXTURE_LOGOS = "e2e/public/logos/d";

/** `/logos/d/<domain>.png`, at either size (ADR-0126 point 2). */
const LOGO_ADDRESS = /\/logos\/d\/([^/?#]+\.png)(?:\?[^#]*)?$/;

/**
 * The fixture file a logo's address names, if the tests have one: a plain file name only, never a path. `stand` gives a
 * real domain a fixture's file to answer with (a vendor's, `{ "mistral.ai": "atelier-exemple.test.png" }`): the logo
 * store never holds a real brand's logo in the tests, and the repository commits none (ADR-0126 point 7).
 */
export function fixtureLogoFile(url: string, directory = FIXTURE_LOGOS, stand: Readonly<Record<string, string>> = {}): string | null {
  const { pathname, search } = new URL(url);
  const name = LOGO_ADDRESS.exec(pathname + search)?.[1];
  if (!name) return null;
  const asked = decodeURIComponent(name);
  const file = Object.hasOwn(stand, asked.replace(/\.png$/, "")) ? stand[asked.replace(/\.png$/, "")]! : asked;
  if (!/^[a-z0-9.-]+\.png$/.test(file)) return null;
  const found = path.join(directory, file);
  return existsSync(found) ? found : null;
}

/**
 * Serves the fixture logos (`e2e/public/logos/d/`) in place of Jobbbox's logo store, which never holds a fictional
 * entity's: the Design System page shows EntityLogo with a logo without a real brand; `stand` lends a fixture's file to a
 * real domain (a vendor's, #1271). Any other logo goes to the app.
 */
export async function serveFixtureLogos(target: Page | BrowserContext, stand: Readonly<Record<string, string>> = {}) {
  await target.route(LOGO_ADDRESS, async (route) => {
    const file = fixtureLogoFile(route.request().url(), FIXTURE_LOGOS, stand);
    if (file) await route.fulfill({ path: file, contentType: "image/png", headers: { "cache-control": "no-store" } });
    else await route.fallback();
  });
}

/** Every Entity Logo's image on the page loaded or failed (a failed one is then its Monogram): call it once all are in view. */
export async function entityLogosSettled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>("img.ds-entity-logo__image")).map((img) =>
        img.complete
          ? null
          : new Promise((done) => {
              img.addEventListener("load", done, { once: true });
              img.addEventListener("error", done, { once: true });
            }),
      ),
    ),
  );
}
