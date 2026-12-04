import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "./support/axe";
import { signInWithMagicLink } from "./support/candidate";
import { conversationOf, toConversation } from "./support/conversation";
import { newAddress } from "./support/mailbox";

// Issue #933: the conversation's message box starts on one line and grows with the text, up to about 8 lines, then
// scrolls inside; sent, it is one line again. The « Coach IA » badge and « Envoyer au coach » stand on its row, at its
// right. On a wide column they are in words while the box is empty and shrink to « IA » and the Enter key once the
// Candidate writes; on a narrow one (under 32rem: a phone, a tablet, a narrow window) they are those icons always, and
// never take a line under the text (#1249). The keyboard's focus, or the pointer resting 2 seconds on one, shows its
// words, floating over the text. Enter sends, Shift+Enter starts a line, as before.
// The AI Coach is faked by e2e/support/fake-mistral.mjs.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const COMPUTER = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 700, height: 900 };
/** The least a Candidate's target measures (WCAG 2.5.5, ADR-0009). */
const TARGET = 44;

const boxOf = (page: Page) => conversationOf(page).getByRole("textbox", { name: fr.coachPanel.messageLabel });
const sendOf = (page: Page) => conversationOf(page).getByRole("button", { name: fr.coachPanel.send });
const badgeOf = (page: Page) => conversationOf(page).getByRole("button", { name: fr.conversationFirst.welcomeOpen });
const heightOf = async (locator: Locator) => Math.round((await locator.boundingBox())!.height);
const lineHeightOf = (box: Locator) => box.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));

/** Writes `lines` lines in the box, Shift+Enter between them. */
async function writeLines(page: Page, lines: number) {
  await boxOf(page).click();
  for (let line = 1; line <= lines; line++) {
    await page.keyboard.type(`Ligne ${line}`);
    if (line < lines) await page.keyboard.press("Shift+Enter");
  }
}

async function openConversation(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await signInWithMagicLink(page, newAddress("message-box"));
  await toConversation(page);
  await expect(boxOf(page)).toBeVisible();
}

/**
 * The message box's corners (#1258), measured around its text `box`: their radius, the box's padding and border, and
 * whether every corner of the text's content box lies inside the box's rounded inner edge (no line of text under a
 * corner). `focusRing` is the box's outline while it holds the focus.
 */
async function cornersOf(box: Locator) {
  return box.evaluate((textarea) => {
    const composer = textarea.closest(".coach-panel-composer")!;
    const style = getComputedStyle(composer);
    const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(parseFloat);
    const border = parseFloat(style.borderTopWidth);
    const outer = composer.getBoundingClientRect();
    // The rounded inner edge: the border box less the border, its radius less the border too.
    const inner = { left: outer.left + border, top: outer.top + border, right: outer.right - border, bottom: outer.bottom - border };
    const radius = radii[0]! - border;
    const isInside = (x: number, y: number) => {
      if (x < inner.left || x > inner.right || y < inner.top || y > inner.bottom) return false;
      const centreX = Math.min(Math.max(x, inner.left + radius), inner.right - radius);
      const centreY = Math.min(Math.max(y, inner.top + radius), inner.bottom - radius);
      return Math.hypot(x - centreX, y - centreY) <= radius + 0.5;
    };
    const text = getComputedStyle(textarea);
    const rect = textarea.getBoundingClientRect();
    const content = {
      left: rect.left + parseFloat(text.borderLeftWidth) + parseFloat(text.paddingLeft),
      top: rect.top + parseFloat(text.borderTopWidth) + parseFloat(text.paddingTop),
      right: rect.right - parseFloat(text.borderRightWidth) - parseFloat(text.paddingRight),
      bottom: rect.bottom - parseFloat(text.borderBottomWidth) - parseFloat(text.paddingBottom),
    };
    return {
      radii,
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat),
      border,
      height: outer.height,
      textInside: [
        [content.left, content.top],
        [content.right, content.top],
        [content.right, content.bottom],
        [content.left, content.bottom],
      ].every(([x, y]) => isInside(x!, y!)),
      focused: composer.matches(":focus-within"),
      focusRing: { style: style.outlineStyle, offset: style.outlineOffset },
    };
  });
}

/**
 * The message box is rounded as its buttons (#1258): its four corners share one radius, half its icons' `target` plus
 * its padding, concentric with « IA » and ↵. On one line it is a pill; grown to eight lines it keeps that radius, never an
 * oval, and its text stays clear of the corners. Its focus ring is its outline, which follows the same corners.
 */
async function expectRoundedAsItsButtons(box: Locator, target: number) {
  const oneLine = await cornersOf(box);
  const radius = oneLine.radii[0]!;
  for (const corner of oneLine.radii) expect(corner, "one radius for the four corners").toBe(radius);
  for (const side of oneLine.padding) expect(side, "one padding round the box").toBe(oneLine.padding[0]);
  expect(radius, "half the icons' target plus the box's padding").toBeCloseTo(target / 2 + oneLine.padding[0]!, 1);
  expect(oneLine.height - 2 * radius, "a pill on one line").toBeLessThanOrEqual(2 * oneLine.border + 1);
  expect(oneLine.textInside, "the text clear of the corners on one line").toBe(true);

  await box.fill(Array.from({ length: 12 }, (_, index) => `Ligne ${index + 1} : une ligne de texte assez longue pour la boîte`).join("\n"));
  await expect.poll(() => box.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const eightLines = await cornersOf(box);
  expect(eightLines.radii, "the same radius at eight lines").toEqual(oneLine.radii);
  expect(eightLines.height, "never an oval").toBeGreaterThan(4 * radius);
  expect(eightLines.textInside, "the text clear of the corners at eight lines").toBe(true);

  // The focus ring: the box's own outline, which follows its border-radius, flush with its border.
  expect(eightLines.focused).toBe(true);
  expect(eightLines.focusRing).toEqual({ style: "solid", offset: "0px" });
  await box.fill("");
  expect((await cornersOf(box)).radii).toEqual(oneLine.radii);
}

for (const [name, size] of [
  ["computer", COMPUTER],
  ["phone", PHONE],
] as const) {
  test.describe(`the message box on a ${name} (#933)`, () => {
    test("starts on one line, grows with the text up to 8 lines, then scrolls; sent, it is one line again", async ({ page }) => {
      await openConversation(page, size);
      const box = boxOf(page);
      const line = await lineHeightOf(box);
      const oneLine = await heightOf(box);
      // One line: as tall as « Envoyer au coach », never two lines.
      expect(oneLine).toBe(await heightOf(sendOf(page)));
      expect(oneLine).toBeLessThan(2 * line);

      await writeLines(page, 3);
      await expect.poll(() => heightOf(box)).toBe(Math.round(oneLine + 2 * line));
      expect(await box.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);

      await page.keyboard.press("Shift+Enter");
      await writeLines(page, 12);
      await expect.poll(() => heightOf(box)).toBe(Math.round(oneLine + 7 * line));
      expect(await box.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

      // Enter sends; the box is one line again, and keeps the focus.
      await page.keyboard.press("Enter");
      await expect(box).toHaveValue("");
      await expect.poll(() => heightOf(box)).toBe(oneLine);
      await expect(box).toBeFocused();

      const axe = await new AxeBuilder({ page }).include(".page-conversation-foot").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map(({ id }) => id)).toEqual([]);
    });
  });
}

for (const [name, size] of [
  ["computer", COMPUTER],
  ["phone", PHONE],
] as const) {
  test(`on a ${name} the message box's corners are rounded as its buttons, concentric with « IA » and ↵ (#1258)`, async ({ page }) => {
    await openConversation(page, size);
    // « Envoyer au coach » is as tall as its icon, in words or not: the icons' target.
    await expectRoundedAsItsButtons(boxOf(page), (await sendOf(page).boundingBox())!.height);
  });
}

test("on a computer the badge and Send stand on the box's row in words; writing, they shrink to their icons, the text wrapping beside them (#933)", async ({ page }) => {
  await openConversation(page, COMPUTER);
  const empty = (await boxOf(page).boundingBox())!;
  const sendEmpty = (await sendOf(page).boundingBox())!;
  const badgeEmpty = (await badgeOf(page).boundingBox())!;
  // In words, at the box's right, on its row.
  await expect(sendOf(page)).toHaveText(fr.coachPanel.send);
  expect(badgeEmpty.x).toBeGreaterThan(empty.x + empty.width - 1);
  expect(sendEmpty.x).toBeGreaterThan(badgeEmpty.x);
  expect(Math.round(sendEmpty.y)).toBe(Math.round(empty.y));

  await boxOf(page).click();
  await page.keyboard.type("Je prépare un entretien pour un poste de Head of Business Unit Professional Services chez Canal+ la semaine prochaine.");
  // Icons: as tall as wide, the box wider for the text, which wraps beside them.
  const control = Math.round(sendEmpty.height);
  await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBe(control);
  expect(Math.round((await badgeOf(page).boundingBox())!.width)).toBe(control);
  // The badge says « IA », in words: the AI disclosure stays (AI Act art. 50(1)).
  await expect(badgeOf(page).locator(".composer-short")).toBeVisible();
  await expect(badgeOf(page).locator(".composer-short")).toHaveText(fr.coachPanel.badgeShort);
  await expect(sendOf(page).locator(".composer-label")).not.toBeInViewport();
  const writing = (await boxOf(page).boundingBox())!;
  expect(writing.width).toBeGreaterThan(empty.width + 100);
  expect(writing.height).toBeGreaterThan(empty.height);
  const send = (await sendOf(page).boundingBox())!;
  expect(send.x).toBeGreaterThan(writing.x + writing.width - 1);
  expect(Math.round(send.y + send.height)).toBe(Math.round(writing.y + writing.height));

  // The pointer resting on Send for 2 seconds: its words, floating over the text, the text unmoved.
  await page.mouse.move(send.x + send.width / 2, send.y + send.height / 2);
  await page.waitForTimeout(1000);
  expect(Math.round((await sendOf(page).boundingBox())!.width)).toBe(control);
  await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width), { timeout: 3000 }).toBeGreaterThan(control * 2);
  await expect(sendOf(page).locator(".composer-label")).toBeVisible();
  const revealed = (await sendOf(page).boundingBox())!;
  expect(revealed.x).toBeLessThan(writing.x + writing.width);
  expect(await boxOf(page).boundingBox()).toEqual(writing);
  // The pointer leaves: the icon again.
  await page.mouse.move(writing.x + 20, writing.y + 10);
  await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBe(control);

  // Escape dismisses it while the pointer is still there (WCAG 1.4.13).
  const badge = (await badgeOf(page).boundingBox())!;
  await page.mouse.move(badge.x + badge.width / 2, badge.y + badge.height / 2);
  await expect.poll(async () => Math.round((await badgeOf(page).boundingBox())!.width), { timeout: 3000 }).toBeGreaterThan(control);
  await page.keyboard.press("Escape");
  await expect.poll(async () => Math.round((await badgeOf(page).boundingBox())!.width)).toBe(control);
  await page.mouse.move(writing.x + 20, writing.y + 10);

  // The keyboard's focus shows the words at once.
  await boxOf(page).focus();
  await page.keyboard.press("Tab");
  await expect(badgeOf(page)).toBeFocused();
  await expect.poll(async () => Math.round((await badgeOf(page).boundingBox())!.width)).toBeGreaterThan(control);

  await page.keyboard.press("Escape");
  await expect(badgeOf(page)).toBeFocused();
  await expect.poll(async () => Math.round((await badgeOf(page).boundingBox())!.width)).toBe(control);

  const axe = await new AxeBuilder({ page }).include(".page-conversation-foot").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map(({ id }) => id)).toEqual([]);

  // Sent, in words again.
  await boxOf(page).focus();
  await page.keyboard.press("Enter");
  await expect(boxOf(page)).toHaveValue("");
  await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBe(Math.round(sendEmpty.width));
});

/**
 * The box's actions stand on its row, at its right, inside the box: none on a line under the text, none past the box's
 * edge or the page's (#1249). Returns their boxes.
 */
async function expectActionsOnTheRow(page: Page, box: Locator, actions: Locator[]) {
  const text = (await box.boundingBox())!;
  const composer = (await box.locator("xpath=..").boundingBox())!;
  const boxes = [];
  for (const action of actions) {
    const at = (await action.boundingBox())!;
    expect(at.x, "right of the text").toBeGreaterThanOrEqual(text.x + text.width - 1);
    expect(at.y, "not under the text").toBeLessThan(text.y + text.height);
    expect(Math.round(at.y + at.height), "on the text's row").toBeLessThanOrEqual(Math.round(text.y + text.height));
    expect(at.x + at.width, "inside the box").toBeLessThanOrEqual(composer.x + composer.width + 1);
    boxes.push(at);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no sideways scroll").toBe(true);
  return boxes;
}

/** Whether the conversation's column is narrow (under 32rem), where the badge and Send are their icons even empty. */
const isNarrow = (page: Page) =>
  conversationOf(page).locator("form.coach-panel-form-inline").evaluate((form) => form.clientWidth < 32 * parseFloat(getComputedStyle(document.documentElement).fontSize));

for (const [name, size] of [
  ["phone", PHONE],
  ["tablet", TABLET],
] as const) {
  test(`on a ${name} the empty box is one line, the badge and Send on its row, never a line under the text (#1249)`, async ({ page }) => {
    await openConversation(page, size);
    const box = boxOf(page);
    const line = await lineHeightOf(box);
    expect(await heightOf(box)).toBeLessThan(2 * line);
    const narrow = await isNarrow(page);
    if (size === PHONE) expect(narrow, "a phone's column is narrow").toBe(true);

    const [badge, send] = await expectActionsOnTheRow(page, box, [badgeOf(page), sendOf(page)]);
    for (const target of [badge!, send!]) {
      expect(Math.round(target.width)).toBeGreaterThanOrEqual(TARGET);
      expect(Math.round(target.height)).toBeGreaterThanOrEqual(TARGET);
    }
    if (narrow) {
      // Their icons, empty or not: « IA », still in words (AI Act art. 50(1)), and the Enter key; their words in their names.
      expect(Math.round(send!.width)).toBe(Math.round(send!.height));
      expect(Math.round(badge!.width)).toBe(Math.round(badge!.height));
      await expect(badgeOf(page).locator(".composer-short")).toBeVisible();
      await expect(badgeOf(page).locator(".composer-short")).toHaveText(fr.coachPanel.badgeShort);
      await expect(sendOf(page).locator(".composer-label")).not.toBeInViewport();
      // The keyboard's focus shows Send's words at once, floating over the text, the box unmoved.
      const empty = (await box.boundingBox())!;
      await box.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(sendOf(page)).toBeFocused();
      await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBeGreaterThan(2 * TARGET);
      await expect(sendOf(page).locator(".composer-label")).toBeVisible();
      expect(await box.boundingBox()).toEqual(empty);
      await page.keyboard.press("Escape");
      await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBe(Math.round(send!.width));
    } else {
      await expect(sendOf(page)).toHaveText(fr.coachPanel.send);
    }

    // The badge still opens what says the coach is an AI (AI Act art. 50(1)).
    await badgeOf(page).click();
    await expect(page.getByRole("dialog")).toContainText(fr.coachPanel.aiDisclosure);
    await page.keyboard.press("Escape");

    // Writing, still on the row, the text wrapping beside them.
    await box.click();
    await page.keyboard.type("Je prépare un entretien pour un poste de Head of Business Unit Professional Services chez Canal+.");
    await expect.poll(async () => Math.round((await sendOf(page).boundingBox())!.width)).toBe(Math.round(send!.height));
    await expectActionsOnTheRow(page, box, [badgeOf(page), sendOf(page)]);

    const axe = await new AxeBuilder({ page }).include(".page-conversation-foot").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);
  });
}

test("on a phone, while a reply is on its way, the badge stays « IA » and « Arrêter » keeps its words, on the text's row (#1249)", async ({ page }) => {
  await openConversation(page, PHONE);
  expect(await isNarrow(page), "a phone's column is narrow").toBe(true);
  const box = boxOf(page);
  const line = await lineHeightOf(box);
  await box.click();
  await page.keyboard.type("Comment préparer mon entretien ? E2E_COACH_SLOW=8000");
  await page.keyboard.press("Enter");
  const stop = conversationOf(page).getByRole("button", { name: fr.coachPanel.stop, exact: true });
  await expect(stop).toBeVisible();

  // One line, never a line under the text: the badge as « IA », « Arrêter » in words beside it, nothing overflowing.
  expect(await heightOf(box)).toBeLessThan(2 * line);
  const [badge, stopAt] = await expectActionsOnTheRow(page, box, [badgeOf(page), stop]);
  for (const target of [badge!, stopAt!]) {
    expect(Math.round(target.width)).toBeGreaterThanOrEqual(TARGET);
    expect(Math.round(target.height)).toBeGreaterThanOrEqual(TARGET);
  }
  expect(Math.round(badge!.width)).toBe(Math.round(badge!.height));
  expect(badge!.x + badge!.width, "the badge beside « Arrêter », not over it").toBeLessThanOrEqual(stopAt!.x + 1);
  await expect(badgeOf(page).locator(".composer-short")).toBeVisible();
  await expect(badgeOf(page).locator(".composer-short")).toHaveText(fr.coachPanel.badgeShort);
  await expect(stop).toHaveText(fr.coachPanel.stop);

  // Stopped, Send is back, its icon on the row.
  await stop.click();
  await expect(sendOf(page)).toBeVisible();
  await expectActionsOnTheRow(page, box, [badgeOf(page), sendOf(page)]);
});

/** The same real keyboard and overflow contract for the other two web composers. */
async function checkOtherComposerGrowth(box: Locator, oneLine: number) {
  const line = await lineHeightOf(box);
  await box.fill("Première ligne");
  await box.press("Shift+Enter");
  await box.press("a");
  await expect(box).toHaveValue("Première ligne\na");
  await expect.poll(() => heightOf(box)).toBe(Math.round(oneLine + line));
  await box.fill(Array.from({ length: 12 }, (_, index) => `Ligne ${index}`).join("\n"));
  await expect.poll(() => heightOf(box)).toBe(Math.round(oneLine + 7 * line));
  expect(await box.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
}

for (const [name, size] of [["computer", COMPUTER], ["phone", PHONE]] as const) {
  test(`the Profile questionnaire starts on one line, grows and resets on ${name} (#933)`, async ({ page }) => {
    await page.setViewportSize(size);
    await signInWithMagicLink(page, newAddress("questionnaire-box"));
    await page.goto("/profils/nouveau");
    await page.getByRole("button", { name: "Répondre aux questions de mon coach" }).click();
    const box = page.getByRole("textbox", { name: fr.questionnaire.answerLabel });
    const oneLine = await heightOf(box);
    const send = page.getByRole("button", { name: fr.coachPanel.send, exact: true });
    expect(oneLine).toBe(await heightOf(send));
    // Never a line under the text, empty or not (#1249); the targets at least 44px.
    const actions = await expectActionsOnTheRow(page, box, [box.locator("xpath=..").getByRole("button", { name: fr.conversationFirst.welcomeOpen }), send]);
    for (const target of actions) expect(Math.round(Math.min(target.width, target.height))).toBeGreaterThanOrEqual(TARGET);
    await expectRoundedAsItsButtons(box, actions[1]!.height);
    await checkOtherComposerGrowth(box, oneLine);
    await box.fill("Marie Dupont");
    await box.press("Enter");
    await expect(box).toHaveValue("");
    await expect.poll(() => heightOf(box)).toBe(oneLine);
    await expect(box).toBeFocused();
    const axe = await new AxeBuilder({ page }).include(".coach-panel-composer-inline").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);
  });

  test(`the Back Office assistant starts on one line, grows and resets on ${name} (#933)`, async ({ page }) => {
    await page.setViewportSize(size);
    await signInWithMagicLink(page, name === "computer" ? "assistant-office@e2e.jobbbox.test" : "coach-office@e2e.jobbbox.test");
    await page.goto("/admin");
    await page.getByRole("button", { name: fr.backOfficeAssistant.open, exact: true }).click();
    const assistant = page.getByRole("complementary", { name: fr.backOfficeAssistant.title });
    const box = assistant.getByRole("textbox", { name: fr.coachPanel.messageLabel });
    const oneLine = await heightOf(box);
    const send = assistant.getByRole("button", { name: fr.backOfficeAssistant.send, exact: true });
    expect(oneLine).toBe(await heightOf(send));
    // Never a line under the text, empty or not (#1249). On a phone the panel's column is narrow: « IA » and the Enter
    // key, as tall as the Back Office's controls.
    const [badge, sent] = await expectActionsOnTheRow(page, box, [assistant.locator(".coach-panel-badge"), send]);
    if (name === "phone") {
      expect(Math.round(sent!.width)).toBe(oneLine);
      expect(Math.round(badge!.width)).toBe(oneLine);
      await expect(assistant.locator(".coach-panel-badge .composer-short")).toHaveText(fr.coachPanel.badgeShort);
    }
    // Its corners too, round its Compact Density's smaller icons (#1258).
    await expectRoundedAsItsButtons(box, sent!.height);
    await checkOtherComposerGrowth(box, oneLine);
    await box.fill("Comment fonctionne Jobbbox ?");
    await box.press("Enter");
    await expect(box).toHaveValue("");
    await expect.poll(() => heightOf(box)).toBe(oneLine);
    const axe = await new AxeBuilder({ page }).include(".coach-panel-composer-inline").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(axe.violations.map(({ id }) => id)).toEqual([]);
  });
}
