import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fontFloorOf, renderedTexts } from "./support/accessibility";
import { serveFixtureLogos } from "./support/entity-logos";

// Issue #462 (ADR-0053): the Design System's components, every one on the components' test page, checked by axe in
// both Densities, with their overlays open, and driven from the keyboard in a real browser.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const g = fr.designSystem.gallery;
const PAGE = "/design-system/composants";
const DENSITIES = ["confort", "compact"] as const;

async function expectNoAxeViolations(page: Page, selector = "body") {
  // An overlay fading in is measured once it has: a busy Button's spinner turns for ever, so it is not waited for.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

async function openTestPage(page: Page, density: (typeof DENSITIES)[number]) {
  await page.goto(density === "compact" ? `${PAGE}?densite=compact` : PAGE);
  await expect(page.getByRole("heading", { level: 1, name: g.title })).toBeVisible();
  await expect(page.getByRole("main")).toHaveAttribute("data-density", density);
}

test.describe("Design System components (#462)", () => {
  for (const density of DENSITIES) {
    test(`axe passes on every component in ${density}, the Drawer, the Dialog and the Toast open too`, async ({ page }) => {
      await openTestPage(page, density);
      // With DESIGN_SYSTEM_SCREENSHOTS_DIR set, the page is also captured in each Density.
      const screenshots = process.env.DESIGN_SYSTEM_SCREENSHOTS_DIR;
      if (screenshots) await page.screenshot({ path: `${screenshots}/components-${density}.png`, fullPage: true });
      await expectNoAxeViolations(page);
      for (const t of await renderedTexts(page)) {
        expect.soft(t.fontSizePx, `font size of "${t.text}"`).toBeGreaterThanOrEqual(fontFloorOf(t));
        expect.soft(t.contrast, `contrast of "${t.text}" (${t.color} on ${t.background})`).toBeGreaterThanOrEqual(4.5);
      }

      await page.getByRole("button", { name: g.openDrawer }).click();
      await expect(page.getByRole("dialog", { name: g.drawerTitle })).toBeVisible();
      await expectNoAxeViolations(page, "[role=dialog]");
      if (screenshots) await page.screenshot({ path: `${screenshots}/drawer-${density}.png` });
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: g.openDialog }).click();
      await expect(page.getByRole("alertdialog", { name: g.dialogTitle })).toBeVisible();
      await expectNoAxeViolations(page, "[role=alertdialog]");
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: g.showToast }).click();
      await expect(page.getByRole("link", { name: g.toastLink })).toBeVisible();
      await expectNoAxeViolations(page, ".ds-toast-region");
    });
  }

  test("EntityLogo shows a fixture's logo at its five sizes, each beside its name, and its Monogram when none is stored (ADR-0126)", async ({ page }) => {
    await serveFixtureLogos(page);
    await openTestPage(page, "confort");
    const section = page.getByRole("region", { name: g.entityLogos });
    const sizes = { xs: 16, sm: 20, md: 24, lg: 32, xl: 40 };
    for (const [size, px] of Object.entries(sizes)) {
      const row = section.getByRole("group", { name: g.entityLogoSize.replace("{{size}}", size) });
      await row.scrollIntoViewIfNeeded();
      const image = row.locator("img.ds-entity-logo__image");
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
      for (const tile of await row.locator(".ds-entity-logo").all()) {
        const box = (await tile.boundingBox())!;
        expect([Math.round(box.width), Math.round(box.height)], `the ${size} tile`).toEqual([px, px]);
      }
      // On its fixed light tile, the same in both themes.
      expect(await image.evaluate((img) => getComputedStyle(img.parentElement!).backgroundColor)).toBe("rgb(255, 255, 255)");
      await expect(row.locator(".ds-entity-logo[data-monogram]")).toHaveText(["GS", "F"]);
    }

    // No logo stored for the domain: Jobbbox answers 404, and the tile shows the Monogram.
    await page.unrouteAll();
    await page.route(/\/logos\/d\//, (route) => route.fulfill({ status: 404 }));
    await openTestPage(page, "confort");
    await section.scrollIntoViewIfNeeded();
    await expect(section.locator("img")).toHaveCount(0);
    await expect(section.locator(".ds-entity-logo[data-monogram]").first()).toHaveText("AE");
    await expect(section.locator(".ds-entity-logo[data-monogram]")).toHaveCount(15);
  });

  test("Tabs and the segmented control move with the arrow keys", async ({ page }) => {
    await openTestPage(page, "confort");
    await page.getByRole("tab", { name: g.webSearch }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: g.ai })).toBeFocused();
    await expect(page.getByRole("tabpanel")).toHaveText(g.aiPanel);
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: g.email })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: g.webSearch })).toBeFocused();

    const period = page.getByRole("radiogroup", { name: g.period });
    await period.getByRole("radio", { name: g.week }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(period.getByRole("radio", { name: g.month })).toBeFocused();
    await expect(period.getByRole("radio", { name: g.month })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(period.getByRole("radio", { name: g.year })).toHaveAttribute("aria-checked", "true");
    // One Tab stop: Tab leaves the group.
    await page.keyboard.press("Tab");
    await expect(period.locator(":focus")).toHaveCount(0);
  });

  test("the Drawer and the Dialog close on Escape, the focus back on what opened them; a clickable row opens with Enter", async ({ page }) => {
    await openTestPage(page, "compact");
    const openDrawer = page.getByRole("button", { name: g.openDrawer });
    await openDrawer.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: g.drawerTitle });
    await expect(drawer).toBeVisible();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(openDrawer).toBeFocused();

    const openDialog = page.getByRole("button", { name: g.openDialog });
    await openDialog.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: fr.designSystem.cancel })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(openDialog).toBeFocused();

    const row = page.getByRole("row").filter({ hasText: "Tavily" });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(g.openedRow.replace("{{name}}", "Tavily"))).toBeVisible();
  });
});
