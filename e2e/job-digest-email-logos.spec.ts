import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Issue #1276: employers' logos in the Job Digest email, as a mail client shows it. Rendered through the email's public entry
// point (jobDigestEmail, e2e/support/job-digest-email-scenarios.ts), then laid out in a browser: the logo sits left of each
// offer's title on a white tile, at an address that is the same for every recipient; an offer with no domain, or whose
// domain has no stored logo, has an inline Monogram and no <img>; the text part does not change.
// The email names no job board for an offer, so the « via <source> » rule has nothing to apply to here.
// Needs no web app: E2E_NO_WEB_SERVER=1 npx playwright test --project=emails.
type Rendered = { html: string; text: string };

function scenarios(): Record<string, Rendered> {
  const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["e2e/support/job-digest-email-scenarios.ts"], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout) as Record<string, Rendered>;
}

const emails = scenarios();

/** The rows (one per offer) of the email's list of cards, by their title's text. */
const rowOf = (page: Page, title: string) => page.locator("table.jb-list tr", { has: page.getByRole("link", { name: title, exact: true }) }).last();

async function open(page: Page, html: string) {
  await page.route("**/brand/email-logo@2x.png", (route) => route.fulfill({ path: "apps/web/public/brand/email-logo@2x.png", contentType: "image/png" }));
  await page.route("**/logos/d/*.png?s=64", (route) => route.fulfill({ path: "e2e/public/logos/d/atelier-exemple.test.png", contentType: "image/png" }));
  await page.setContent(html);
}

test.describe("the Job Digest email's employer logos (#1276)", () => {
  test("a stored logo is drawn left of the offer's title, on a white table tile, 24 px", async ({ page }) => {
    await open(page, emails.storedOnly!.html);
    await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    const row = rowOf(page, "Offre avec logo");
    const image = row.locator("img");
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute("src", "https://jobbbox.ai/logos/d/acme.example.png?s=64");
    await expect(image).toHaveAttribute("width", "24");
    await expect(image).toHaveAttribute("alt", "");
    const box = (await image.boundingBox())!;
    const title = (await row.getByRole("link", { name: "Offre avec logo" }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(title.x);
    expect(box.y).toBeLessThanOrEqual(title.y + title.height);
    // The tile: a table cell, white.
    const tile = row.locator("td:has(> img)");
    expect(await tile.evaluate((cell) => cell.tagName)).toBe("TD");
    expect(await tile.evaluate((cell) => getComputedStyle(cell).backgroundColor)).toBe("rgb(255, 255, 255)");
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test("the logo's address is the same for every recipient and carries nothing but its size", () => {
    const addresses = (html: string) => [...html.matchAll(/<img\b[^>]*\bsrc="([^"]*\/logos\/[^"]*)"/g)].map(([, src]) => src!);
    const alice = addresses(emails.mixedAlice!.html);
    const bob = addresses(emails.mixedBob!.html);
    expect(alice).toEqual(["https://jobbbox.ai/logos/d/acme.example.png?s=64"]);
    expect(bob).toEqual(alice);
    for (const src of alice) {
      const url = new URL(src);
      expect([...url.searchParams.keys()]).toEqual(["s"]);
      expect(src).not.toMatch(/alice|bob|token|@|profil|digest/i);
    }
    // The recipients' own links are what differs between the two emails.
    expect(emails.mixedAlice!.html).not.toBe(emails.mixedBob!.html);
  });

  test("an offer with no domain gets an inline Monogram, no image", async ({ page }) => {
    await open(page, emails.noDomainOnly!.html);
    const row = rowOf(page, "Offre sans domaine");
    await expect(row.locator("img")).toHaveCount(0);
    await expect(page.locator("img[src*='/logos/']")).toHaveCount(0);
    const monogram = row.locator("td[class^='jb-monogram'], td[class*=' jb-monogram']").or(row.locator("td[aria-hidden='true']").filter({ hasText: /^SS$/ }));
    await expect(monogram.first()).toHaveText("SS");
    expect(await monogram.first().evaluate((cell) => getComputedStyle(cell).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("a domain with no stored logo gets a Monogram and no <img> at all, however the flag is set elsewhere", async ({ page }) => {
    await open(page, emails.noLogoOnly!.html);
    const row = rowOf(page, "Offre sans logo stocké");
    await expect(row.locator("img")).toHaveCount(0);
    await expect(page.locator("img[src*='/logos/']")).toHaveCount(0);
    await expect(row.locator("td[aria-hidden='true']").filter({ hasText: /^CL$/ })).toHaveCount(1);
    expect(emails.noLogoOnly!.html).not.toContain("cabinet-lumiere.example.png");
  });

  test("a mixed Job Digest shows one logo and two Monograms, none broken", async ({ page }) => {
    await open(page, emails.mixedAlice!.html);
    await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    expect(await page.evaluate(() => [...document.images].filter((image) => image.naturalWidth === 0).map((image) => image.src))).toEqual([]);
    await expect(page.locator("img[src*='/logos/d/']")).toHaveCount(1);
    await expect(page.locator("table.jb-list td[aria-hidden='true']")).toHaveCount(3);
  });

  test("the text part is the same with or without logos", () => {
    expect(emails.mixedAlice!.text).toBe(emails.noneStored!.text);
    expect(emails.mixedAlice!.text).not.toMatch(/logos\/d|<img|<td/);
  });
});
