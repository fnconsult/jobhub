import path from "node:path";
import { readFileSync } from "node:fs";
import AxeBuilder from "./support/axe";
import { expect, test, type Page } from "@playwright/test";
import { renderedTexts } from "./support/accessibility";
import { newAddress } from "./support/mailbox";
import {
  signInByEmail,
  startOwnServer,
  type OwnServer,
} from "./support/own-server";

// Issue #608 (ADR-0070): on a phone the conversation takes the whole screen, the Fiche and the Work Pane open full screen
// over it and close with ✕, the Sidebar stays a drawer; each column is a named region, focus enters the Work Pane when it
// opens and returns to its opener when it closes, the replies are announced as before, and the Tab order runs from the
// conversation to the columns. Runs on a server of its own; the AI Coach is faked inside it (fake-mistral.mjs).
// Issue #1330 (ADR-0138): there, a column whose closing shows the conversation says so, « Vers le coach », and the
// conversation rises over it as it closes, falls away as the Fiche opens again; a fade alone under reduced motion.
// Issue #1331 (ADR-0138): the object's coach box stays at the Fiche's foot, the same box; sending from it (a suggestion
// too) closes the Fiche, the conversation rising with the message in it; its grab handle, swiped up, does so unsent.
const fr = JSON.parse(
  readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"),
);
const texts = fr.conversationFirst;
const fiche = fr.fiche;
const PORT_OFFSET = 608;
const masterCv = {
  fullName: "Marie Dupont",
  headline: "Responsable logistique",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [
    {
      title: "Responsable logistique",
      employer: "Carrefour Supply",
      location: "Lyon",
      period: "2010 – 2024",
      description: "Pilotage des entrepôts.",
    },
  ],
  education: [],
  skills: ["Supply chain", "WMS"],
  languages: [],
};

let server: OwnServer;

async function withProfile(
  page: Page,
  size: { width: number; height: number },
): Promise<string> {
  await page.setViewportSize(size);
  await signInByEmail(page, server, newAddress("conversation-phone"));
  const created = await page.request.post("/api/profiles", {
    data: {
      masterCv,
      searchCriteria: { targetRole: "Logistique", locations: ["Lyon"] },
    },
    headers: { origin: server.origin },
  });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id as string;
}

const conversation = (page: Page) =>
  page.getByRole("region", { name: texts.label });
const ficheOf = (page: Page) =>
  page.getByRole("complementary", { name: fiche.label });
const topBar = (page: Page) => page.getByRole("banner");
const ficheButton = (page: Page) =>
  topBar(page).getByRole("button", { name: fiche.label, exact: true });
const toCoachOf = (page: Page) =>
  ficheOf(page).getByRole("button", { name: texts.toCoach, exact: true });
const messageBoxOf = (region: ReturnType<Page["locator"]>) =>
  region.getByRole("textbox", { name: fr.coachPanel.messageLabel, exact: true });
const sendOf = (region: ReturnType<Page["locator"]>) =>
  region.getByRole("button", { name: fr.coachPanel.send, exact: true });
const profileSuggestion = fr.profilePage.conversation.suggestions.improveCv;
/** Every coach box drawn, wherever it is, inert or not: there is only ever one. */
const coachBoxes = (page: Page) => page.locator(`textarea[placeholder="${fr.coachPanel.messageLabel}"]`);

/** The Fiche opened from the Top Bar on a phone, once the conversation has fallen away from over it. */
async function openFicheOver(page: Page) {
  await ficheButton(page).click();
  await expect(ficheOf(page)).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
}

/** The Fiche closed by what was sent from its foot: the conversation risen, the message in it, the focus in its box. */
async function sentToTheCoach(page: Page, message: string, width: number) {
  await expect(ficheOf(page)).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
  await expect(conversation(page)).toBeInViewport();
  await expect(conversation(page).locator(".chat-candidate").filter({ hasText: message })).toBeVisible();
  await expect(messageBoxOf(conversation(page))).toBeFocused();
  await expect(messageBoxOf(conversation(page))).toHaveValue("");
  await expect(coachBoxes(page)).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/** The conversation's motions on <html> (#1330), from now on: each keyframes' name, and whether one of them moves it. */
async function recordMotions(page: Page) {
  await page.evaluate(() => {
    const seen: { name: string; moves: boolean; fades: boolean }[] = [];
    (window as unknown as { coachMotions: typeof seen }).coachMotions = seen;
    document.documentElement.addEventListener("animationstart", (event) => {
      if (!event.animationName.startsWith("coach-")) return;
      const keyframes = (event.target as Element)
        .getAnimations()
        .filter((animation) => (animation as CSSAnimation).animationName === event.animationName)
        .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes());
      // A machine under load can let the animation end before this runs: then read the keyframes' own rule (app.css).
      const rule = keyframes.length > 0 ? null : [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .find((candidate): candidate is CSSKeyframesRule => candidate instanceof CSSKeyframesRule && candidate.name === event.animationName);
      const declared = rule ? [...rule.cssRules].map((frame) => (frame as CSSKeyframeRule).style) : [];
      seen.push({
        name: event.animationName,
        moves: keyframes.some((frame) => frame.transform !== undefined && frame.transform !== "none") || declared.some((style) => style.transform !== ""),
        fades: keyframes.some((frame) => frame.opacity !== undefined) || declared.some((style) => style.opacity !== ""),
      });
    });
  });
}
const motionsOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { coachMotions: { name: string; moves: boolean; fades: boolean }[] }).coachMotions);

/** « Vers le coach » or Escape closes the Fiche: the conversation shown again, the focus on « Fiche », nothing sideways. */
async function backToTheCoach(page: Page, width: number, how: "button" | "escape") {
  if (how === "button") await toCoachOf(page).click();
  else await page.keyboard.press("Escape");
  await expect(ficheOf(page)).toHaveCount(0);
  await expect(conversation(page)).toBeInViewport();
  await expect(page.locator("main")).not.toHaveAttribute("inert", "");
  await expect(ficheButton(page)).toBeFocused();
  await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

test.describe("« Conversation au centre »: the phone and the accessibility of the columns (#608)", () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    server = await startOwnServer(PORT_OFFSET, "conversation_phone", {
      JOBHUB_TARGET: "e2e",
      JOBHUB_IGNORE_ROOT_ENV: "1",
      AUTH_SECRET: "e2e-conversation-phone-e2e-conversation-phone",
      MAIL_TRANSPORT: "console",
      AI_SCORING_PROVIDER: "mistral",
      AI_WRITING_PROVIDER: "mistral",
      AI_COACHING_PROVIDER: "mistral",
      AI_CV_PARSING_PROVIDER: "mistral",
      AI_OFFER_ANALYSIS_PROVIDER: "mistral",
      AI_OFFER_EMAIL_READING_PROVIDER: "mistral",
      MISTRAL_API_KEY: "e2e-mistral-key",
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_WEBHOOK_SECRET: "whsec_test_fake",
      STRIPE_PRICE_STANDARD: "price_standard_monthly",
      STRIPE_PRICE_PREMIUM: "price_premium_monthly",
      STRIPE_PRICE_COACHING_SESSION: "price_coaching_session",
      STRIPE_PRICE_COACHING_SESSION_PREMIUM: "price_coaching_session_premium",
      STRIPE_API_URL: process.env.E2E_STRIPE_URL,
      NODE_OPTIONS: [
        "fake-google.mjs",
        "fake-mistral.mjs",
        "fake-reference-data.mjs",
      ]
        .map((fake) => `--import=${path.resolve("e2e/support", fake)}`)
        .join(" "),
    });
  });

  test.afterAll(async () => {
    await server?.stop();
  });

  test("phone: the conversation fills the screen; the Fiche and a Section open full screen over it and close with ✕", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: server.origin,
      locale: "en-US",
    });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 375, height: 812 });
    await page.goto(`/profils/${profileId}`);

    const box = (await conversation(page).boundingBox())!;
    expect(box.width).toBeGreaterThan(375 - 2 * 24);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    // The Fiche is closed on a phone: it is not beside the conversation.
    await expect(ficheOf(page)).toHaveCount(0);

    // The Fiche opens over the conversation, full screen, the page behind out of reach; ✕ closes it.
    await ficheButton(page).click();
    await expect(ficheOf(page)).toBeVisible();
    const sheet = (await ficheOf(page).boundingBox())!;
    expect([sheet.x, sheet.y, sheet.width, sheet.height]).toEqual([
      0, 0, 375, 812,
    ]);
    await expect(page.locator("main")).toHaveAttribute("inert", "");
    // Its ✕ says where it leads: « Vers le coach » (#1330).
    await ficheOf(page).getByRole("button", { name: texts.toCoach, exact: true }).click();
    await expect(ficheOf(page)).toHaveCount(0);
    await expect(page.locator("main")).not.toHaveAttribute("inert", "");

    // A Section opens in the Work Pane, full screen too; ✕ returns to the Profile.
    await ficheButton(page).click();
    await ficheOf(page)
      .getByRole("link", { name: fr.profilePage.sections.gerer, exact: true })
      .click();
    await expect(page).toHaveURL(`${server.origin}/profils/${profileId}/gerer`);
    const pane = page.getByRole("complementary", {
      name: fr.profilePage.sections.gerer,
    });
    const paneBox = (await pane.boundingBox())!;
    expect([paneBox.x, paneBox.y, paneBox.width, paneBox.height]).toEqual([
      0, 0, 375, 812,
    ]);
    // Closing it shows the Fiche again, not the coach: ✕ « Fermer ».
    await expect(pane.getByRole("button", { name: texts.toCoach })).toHaveCount(0);
    await pane.getByRole("button", { name: texts.close }).click();
    await expect(page).toHaveURL(`${server.origin}/profils/${profileId}`);
    await expect(pane).toHaveCount(0);
    // The Fiche it was opened from is under it, still open: « Vers le coach » closes it too.
    await ficheOf(page).getByRole("button", { name: texts.toCoach, exact: true }).click();
    await expect(ficheOf(page)).toHaveCount(0);

    // The Sidebar stays a drawer: a dialog opened from the Menu button, not a column.
    await page
      .getByRole("button", { name: fr.sidebar.menu, exact: true })
      .click();
    const drawer = page.getByRole("dialog");
    await expect(
      drawer.getByRole("navigation", { name: fr.sidebar.label }),
    ).toBeVisible();
    const drawerBox = (await drawer.boundingBox())!;
    expect(drawerBox.width).toBeLessThan(375);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await context.close();
  });

  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
  ])
    test(`${size.width}×${size.height}: « Vers le coach » closes the Fiche, the conversation rising over it; Escape too (#1330)`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ baseURL: server.origin, locale: "en-US" });
      const page = await context.newPage();
      const profileId = await withProfile(page, size);
      await page.goto(`/profils/${profileId}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      await recordMotions(page);

      // Opened from the Top Bar, the conversation falls away from over the Fiche; its ✕ says where it leads.
      await ficheButton(page).click();
      await expect(ficheOf(page)).toBeVisible();
      await expect(toCoachOf(page)).toBeVisible();
      await expect(toCoachOf(page)).toHaveText(texts.toCoach);
      await expect(ficheOf(page).getByRole("button", { name: fiche.close })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      await backToTheCoach(page, size.width, "button");

      await ficheButton(page).click();
      await expect(toCoachOf(page)).toBeVisible();
      await backToTheCoach(page, size.width, "escape");

      // It fell twice and rose twice, sliding: 240 ms up, 200 ms down (app.css).
      const motions = await motionsOf(page);
      expect(motions.map(({ name }) => name).filter((name, at, all) => all.indexOf(name) === at).sort()).toEqual(["coach-fall", "coach-rise"]);
      expect(motions.every(({ moves }) => moves)).toBe(true);
      await context.close();
    });

  test("reduced motion: the conversation fades in and out over the Fiche, nothing slides (#1330)", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: server.origin, locale: "en-US", reducedMotion: "reduce" });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 390, height: 844 });
    await page.goto(`/profils/${profileId}`);
    await recordMotions(page);

    await ficheButton(page).click();
    await expect(toCoachOf(page)).toBeVisible();
    await backToTheCoach(page, 390, "button");
    await ficheButton(page).click();
    await expect(toCoachOf(page)).toBeVisible();
    await backToTheCoach(page, 390, "escape");

    const motions = await motionsOf(page);
    expect(motions.length).toBeGreaterThan(0);
    expect(new Set(motions.map(({ name }) => name))).toEqual(new Set(["coach-fade-in", "coach-fade-out"]));
    expect(motions.some(({ moves }) => moves)).toBe(false);
    expect(motions.every(({ fades }) => fades)).toBe(true);
    await context.close();
  });

  test("« Vers le coach » at the « Grand » text size, 375px wide: a 44px target, whole, readable in light and dark (#1330, ADR-0009)", async ({
    browser,
  }) => {
    const context = await browser.newContext({ baseURL: server.origin, locale: "en-US" });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 375, height: 667 });
    await page.evaluate(() => localStorage.setItem("jobbbox.textSize", "xlarge"));
    await page.goto(`/profils/${profileId}`);

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await ficheButton(page).click();
      const button = toCoachOf(page);
      await expect(button).toBeVisible();
      await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      // Its words on one line, the head no wider than the screen.
      const lines = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        const line = parseFloat(style.lineHeight) || 1.5 * parseFloat(style.fontSize);
        const range = document.createRange();
        range.selectNodeContents(element);
        return Math.round(range.getBoundingClientRect().height / line);
      });
      expect(lines).toBe(1);
      expect(await ficheOf(page).locator(".column-head").evaluate((head) => head.scrollWidth <= head.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      const words = (await renderedTexts(page)).filter(({ text }) => text === texts.toCoach);
      expect(words, `« ${texts.toCoach} » in ${colorScheme}`).toHaveLength(1);
      expect(words[0]!.contrast, `« ${texts.toCoach} » in ${colorScheme}: ${words[0]!.color} on ${words[0]!.background}`).toBeGreaterThanOrEqual(4.5);
      await backToTheCoach(page, 375, "button");
    }
    await context.close();
  });

  test("390×844: the coach box at the Fiche's foot, written in and sent: the conversation rises with the message (#1331)", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: server.origin, locale: "en-US" });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 390, height: 844 });
    await page.goto(`/profils/${profileId}`);
    await openFicheOver(page);

    // The conversation's own box, drawn once, at the Fiche's foot, on the screen.
    const box = messageBoxOf(ficheOf(page));
    await expect(box).toBeInViewport({ ratio: 1 });
    await expect(coachBoxes(page)).toHaveCount(1);
    await expect(ficheOf(page).getByRole("button", { name: profileSuggestion.label, exact: true })).toBeVisible();

    // Writing there does not leave the Fiche.
    await box.fill("Quels postes viser à Lyon ?");
    await expect(ficheOf(page)).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");

    await sendOf(ficheOf(page)).click();
    await sentToTheCoach(page, "Quels postes viser à Lyon ?", 390);
    await context.close();
  });

  test("390×844: a suggestion at the Fiche's foot is sent the same way, the conversation rising with it (#1331)", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: server.origin, locale: "en-US" });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 390, height: 844 });
    await page.goto(`/profils/${profileId}`);
    await openFicheOver(page);

    await ficheOf(page).getByRole("button", { name: profileSuggestion.label, exact: true }).click();

    await sentToTheCoach(page, profileSuggestion.message, 390);
    await context.close();
  });

  test("390×844: the box keeps its label and 44px targets; its grab handle, hidden from assistive technologies, swiped up shows the conversation unsent (#1331, ADR-0009)", async ({
    browser,
  }) => {
    const context = await browser.newContext({ baseURL: server.origin, locale: "en-US" });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 390, height: 844 });
    await page.goto(`/profils/${profileId}`);

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await openFicheOver(page);
      const fiche = ficheOf(page);
      await messageBoxOf(fiche).fill(`Un brouillon ${colorScheme}`);

      const handle = fiche.locator(".coach-box-handle");
      await expect(handle).toHaveAttribute("aria-hidden", "true");
      for (const target of [handle, sendOf(fiche), fiche.getByRole("button", { name: texts.welcomeOpen, exact: true })]) {
        const { width, height } = (await target.boundingBox())!;
        expect(height).toBeGreaterThanOrEqual(44);
        expect(width).toBeGreaterThanOrEqual(44);
      }
      const results = await new AxeBuilder({ page }).include(".fiche").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(results.violations, colorScheme).toEqual([]);

      // Swiped up, the handle does what « Vers le coach » does: nothing sent, the draft in the conversation's box.
      const at = (await handle.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width / 2, at.y - 120, { steps: 6 });
      await page.mouse.up();
      await expect(ficheOf(page)).toHaveCount(0);
      await expect(page.locator("html")).not.toHaveAttribute("data-coach-motion");
      await expect(messageBoxOf(conversation(page))).toHaveValue(`Un brouillon ${colorScheme}`);
      await expect(conversation(page).locator(".chat-candidate")).toHaveCount(0);
      await expect(ficheButton(page)).toBeFocused();
    }
    await context.close();
  });

  test("wide screen: each column is a named region, the Tab order runs from the conversation to the Fiche, replies are announced", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: server.origin,
      locale: "en-US",
    });
    const page = await context.newPage();
    const profileId = await withProfile(page, { width: 1600, height: 1000 });
    await page.goto(`/profils/${profileId}`);

    await expect(conversation(page)).toBeVisible();
    await expect(ficheOf(page)).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: fr.sidebar.label }).first(),
    ).toBeVisible();
    // Beside the conversation nothing changes (#1331): the box stays in the conversation, the Fiche holds none.
    await expect(messageBoxOf(conversation(page))).toBeVisible();
    await expect(ficheOf(page).locator("textarea, .coach-box-handle")).toHaveCount(0);

    // Replies are announced as they were: the message list is a polite live region.
    await expect(
      conversation(page).getByRole("list", {
        name: fr.coachPanel.messagesLabel,
      }),
    ).toHaveAttribute("aria-live", "polite");

    // Tab order: from the box in the conversation, the next focusable thing past it is in the Fiche, never before it.
    const order = await page.evaluate(() => {
      const conv = document.querySelector(".page-conversation")!;
      const fiche = document.querySelector(".fiche")!;
      return Boolean(
        conv.compareDocumentPosition(fiche) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    expect(order).toBe(true);
    await conversation(page)
      .getByRole("textbox", { name: fr.coachPanel.messageLabel })
      .focus();
    let reached = false;
    for (let i = 0; i < 15 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(() =>
        Boolean(document.activeElement?.closest(".fiche")),
      );
    }
    expect(reached).toBe(true);

    // Focus enters the Work Pane when a Section opens, and returns to its opener when it closes.
    const section = ficheOf(page).getByRole("link", {
      name: fr.profilePage.sections.gerer,
      exact: true,
    });
    await section.click();
    const pane = page.getByRole("complementary", {
      name: fr.profilePage.sections.gerer,
    });
    await expect(
      pane.getByRole("heading", {
        level: 2,
        name: fr.profilePage.sections.gerer,
      }),
    ).toBeFocused();
    await expect(pane.getByRole("button", { name: texts.close })).toBeVisible();
    const axe = await new AxeBuilder({ page })
      .include(".page-conversation")
      .include(".fiche")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);
    await pane.getByRole("button", { name: texts.close }).click();
    await expect(pane).toHaveCount(0);
    await expect(section).toBeFocused();
    await context.close();
  });
});
