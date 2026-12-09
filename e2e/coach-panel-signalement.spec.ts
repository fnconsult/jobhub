import { readFileSync } from "node:fs";
import AxeBuilder from "./support/axe";
import { expect, test, type Page } from "@playwright/test";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { toConversation } from "./support/conversation";

// Issue #345 (ADR-0035): Signalement from the Coach Panel. A Question to the team is offered only after help that did
// not satisfy the Candidate: « Non » under an AI Coach reply, the AI Coach unavailable, or a reply it marked as one it
// could not answer. A Help Article's « Non » leads to the coach first. The panel's foot has « Signaler un problème » and
// « Proposer une idée »; the Top Bar has no Signalement button. Driven in the browser; the AI Coach is faked inside the
// server (fake-mistral.mjs): "E2E_AI_DOWN" in a message makes it unavailable, "E2E_COACH_CANNOT_ANSWER" has it mark its
// reply as one it could not answer. « Mes signalements » (#377) and the Back Office's list (#376) read the Candidate's
// Signalements as the Data export does: checked there.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const s = fr.signalement;
const help = fr.coachPanel.help;
const team = fr.coachPanel.team;
const article = (id: string) => readFileSync(`packages/help/articles/fr/${id}.md`, "utf8");
const QUOTA_FAQ = /^title: (.+)$/m.exec(article("faq-quota-renewal"))![1]!;

const panelOf = (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label });
const boxOf = (page: Page) => panelOf(page).getByLabel(fr.coachPanel.messageLabel);
const messagesOf = (page: Page) => panelOf(page).getByRole("list", { name: fr.coachPanel.messagesLabel }).locator("> li");
const askTeamOf = (page: Page) => panelOf(page).getByRole("button", { name: team.ask, exact: true });
/** A Signalement's form, in the Work Pane beside the conversation (#602, #608), named by its title. */
const questionDialogOf = (page: Page) => page.getByRole("complementary", { name: s.question.title });
const dialogOf = (page: Page) => page.getByRole("complementary", { name: s.title });
const exportedSignalements = async (page: Page) => (await (await page.request.get("/api/account/export")).json()).signalements as Record<string, unknown>[];

/** The page's conversation (#608: the Coach Panel left the Candidate's pages), the focus in its box. */
async function openPanel(page: Page) {
  await toConversation(page);
  await boxOf(page).focus();
}

async function ask(page: Page, question: string) {
  await boxOf(page).fill(question);
  await panelOf(page).getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
}

async function expectNoAxeViolations(page: Page, selector: string) {
  const results = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target.join(" ")) }))).toEqual([]);
}

test.describe("Signalement from a conversation (#345, #608)", () => {
  test("« Non » under a coach reply offers « Poser la question à l'équipe »; sent, it is a Question with the question and the coach reply", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("coach-signalement-question"));
    await openPanel(page);
    const question = "Comment changer l'adresse e-mail de mon compte ?";
    await ask(page, question);

    // The disclosure, the question and the reply, with « Cela répond à votre question ? Oui / Non » under it.
    await expect(messagesOf(page)).toHaveCount(3);
    const reply = messagesOf(page).nth(2);
    const coachReply = (await reply.locator("p").first().textContent())!.trim();
    const feedback = reply.getByRole("group", { name: team.answered });
    await expect(feedback).toBeVisible();
    await expect(askTeamOf(page)).toHaveCount(0);
    await feedback.getByRole("button", { name: team.no, exact: true }).click();
    await expect(askTeamOf(page)).toBeVisible();
    await expect(askTeamOf(page)).toBeFocused();
    await expectNoAxeViolations(page, ".page-conversation");

    await askTeamOf(page).click();
    const dialog = questionDialogOf(page);
    await expect(dialog).toBeVisible();
    // No type to choose, the question prefilled and editable.
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    const message = dialog.getByRole("textbox", { name: s.question.label });
    await expect(message).toHaveValue(question);
    // The Work Pane takes the focus on its title as it opens (#602, #608).
    await expect(dialog.getByRole("heading", { level: 2, name: s.question.title })).toBeFocused();
    // Joint automatiquement: the exchange first, then the usual context, then nothing else of the conversation.
    const attached = dialog.locator(".signalement-context");
    await expect(attached).toContainText(s.question.exchange);
    await expect(attached).toContainText(s.question.nothingElse);
    const text = (await attached.textContent())!;
    expect(text.indexOf(s.question.exchange)).toBeLessThan(text.indexOf(s.question.context));
    expect(text.indexOf(s.question.context)).toBeLessThan(text.indexOf(s.question.nothingElse));
    await expectNoAxeViolations(page, ".work-pane");

    await message.fill(`${question} Le coach ne connaît pas mon cas.`);
    await dialog.getByRole("button", { name: s.send, exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText(s.thanks);
    await dialog.getByRole("button", { name: s.close, exact: true }).last().click();
    await expect(askTeamOf(page)).toBeFocused();

    // Kept as a Question, with a copy of the question and the coach's reply: what « Mes signalements » and the Back Office list.
    expect(await exportedSignalements(page)).toEqual([
      expect.objectContaining({
        type: "question",
        message: `${question} Le coach ne connaît pas mon cas.`,
        attachedQuestion: question,
        attachedCoachReply: coachReply,
        status: "nouveau",
      }),
    ]);

    // « Oui » thanks, and offers no one.
    await ask(page, "Et pour mon numéro de téléphone ?");
    await expect(messagesOf(page)).toHaveCount(5);
    const second = messagesOf(page).nth(4);
    await second.getByRole("button", { name: team.yes, exact: true }).click();
    await expect(second).toContainText(team.thanks);
    await expect(second.getByRole("button", { name: team.ask })).toHaveCount(0);
  });

  test("with the AI Coach unavailable the message offers the team directly; a reply it could not answer offers it without « Non »", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("coach-signalement-unavailable"));
    await openPanel(page);
    const down = "Comment négocier mon salaire ? E2E_AI_DOWN";
    await ask(page, down);
    await expect(panelOf(page).getByRole("alert")).toBeVisible({ timeout: 30_000 });
    // The unavailable message stands for the coach's reply.
    const unavailable = (await panelOf(page).getByRole("alert").textContent())!.trim();
    // No more link to the article on making a Signalement: the team is offered here.
    await expect(panelOf(page).getByRole("button", { name: "Faire un signalement" })).toHaveCount(0);
    await askTeamOf(page).click();
    await expect(questionDialogOf(page).getByRole("textbox", { name: s.question.label })).toHaveValue(down);
    await questionDialogOf(page).getByRole("button", { name: s.send, exact: true }).click();
    await expect(questionDialogOf(page).getByRole("status")).toContainText(s.thanks);
    await page.keyboard.press("Escape");
    expect(await exportedSignalements(page)).toEqual([
      expect.objectContaining({ type: "question", attachedQuestion: down, attachedCoachReply: unavailable }),
    ]);

    // A reply the AI Coach marked as one it could not answer: the team at once, no « Oui / Non ».
    await boxOf(page).fill("J'ai été prélevé deux fois ce mois-ci. E2E_COACH_CANNOT_ANSWER");
    await panelOf(page).getByRole("button", { name: fr.coachPanel.send, exact: true }).click();
    const reply = messagesOf(page).last();
    await expect(reply.getByRole("button", { name: team.ask, exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(reply.getByRole("group", { name: team.answered })).toHaveCount(0);
    await expect(reply).not.toContainText("[sans-reponse]");
    await expect(reply).toContainText(team.couldNotAnswer);
  });

  test("a Help Article's « Demander au coach » offers the coach, not the team", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("coach-signalement-article"));
    await openPanel(page);
    await boxOf(page).fill("quota");
    await panelOf(page).getByRole("list", { name: help.suggestions }).getByRole("button", { name: QUOTA_FAQ }).click();
    const card = page.getByRole("complementary", { name: QUOTA_FAQ });
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: fr.conversationFirst.askCoach })).toBeVisible();
    await expect(askTeamOf(page)).toHaveCount(0);

    await card.getByRole("button", { name: fr.conversationFirst.askCoach }).click();
    await expect(boxOf(page)).toBeFocused();
    await expect(boxOf(page)).toHaveValue(`À propos de « ${QUOTA_FAQ} » : `);
    await expect(askTeamOf(page)).toHaveCount(0);
  });

  test("the Signalement icon opens the form in the Work Pane, Bug or Idée chosen in it; at phone width it takes the whole screen", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("coach-signalement-foot"));
    await page.goto("/candidatures");
    await openPanel(page);

    // No links under the box: the way in is the icon beside « Mon compte ».
    await expect(panelOf(page).getByRole("button", { name: team.reportProblem, exact: true })).toHaveCount(0);
    const icon = page.locator(".sidebar-docked").getByRole("button", { name: s.open, exact: true });
    await icon.click();
    await expect(dialogOf(page)).toBeVisible();
    await expect(dialogOf(page).getByRole("radio", { name: s.types.bug })).toBeChecked();
    await expect(dialogOf(page).getByRole("heading", { level: 2, name: s.title })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(icon).toBeFocused();

    await icon.click();
    await dialogOf(page).getByRole("radio", { name: s.types.idee }).check();
    await dialogOf(page).getByLabel(s.label.idee).fill("Pouvoir exporter mes conversations avec le coach.");
    await dialogOf(page).getByRole("button", { name: s.send, exact: true }).click();
    await expect(dialogOf(page).getByRole("status")).toContainText(s.thanks);
    await page.keyboard.press("Escape");
    expect(await exportedSignalements(page)).toEqual([expect.objectContaining({ type: "idee", message: "Pouvoir exporter mes conversations avec le coach.", attachedQuestion: null })]);

    // On a phone: the Top Bar holds Menu, the title, Mes candidatures' filter icon (« Filtrer les candidatures », #1314, in
    // the place « Activité » has on a page without a filter, #809) and « … », which has « Activité » and « Effacer la
    // conversation » (#897); the icon in the drawer is the way in, and the form opens over the conversation, full screen (#608).
    await page.setViewportSize({ width: 375, height: 812 });
    const topbar = page.locator(".topbar");
    // Polled: the compact Top Bar is drawn once the page hears its new width (matchMedia's `change`, at the browser's next
    // rendering step, then React's render), after setViewportSize returns; until then app.css already hides the wide
    // bar's buttons, and a single read finds none (#1029).
    const names = () => topbar.locator("button:visible, a:visible").evaluateAll((elements) => elements.map((element) => element.getAttribute("title") ?? (element as HTMLElement).innerText.trim()));
    await expect.poll(names).toEqual([fr.sidebar.menu, fr.applicationsFilter.filter, fr.sidebar.moreActions]);
    await expect(topbar.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(topbar.getByRole("button", { name: s.open })).toHaveCount(0);
    await page.getByRole("button", { name: fr.sidebar.menu, exact: true }).click();
    await page.getByRole("dialog", { name: fr.sidebar.menu }).getByRole("button", { name: s.open, exact: true }).click();
    await expect(dialogOf(page).getByRole("radio", { name: s.types.bug })).toBeChecked();
    const pane = (await dialogOf(page).boundingBox())!;
    expect([pane.x, pane.y, pane.width, pane.height]).toEqual([0, 0, 375, 812]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});
