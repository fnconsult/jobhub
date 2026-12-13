import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";
import { toConversation } from "./support/conversation";

// Issue #1358: the Job Offer a Candidate pastes a link to is read as its posting states it, in the wordings postings use
// (invented data, served by e2e/support/fake-coach-link-sites.mjs): its salary (« ANNUAL », figures with spaces), its
// contract type in French words, its years of experience in its text, and its date with a space before the time, shown
// as « Date de publication » in the Job Offer's view in the web app.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const SITE = "https://carrieres.coach-links.e2e-jobbbox.fr";
const coachPanel = (page: Page) => page.getByRole("region", { name: fr.conversationFirst.label });

test.describe("a Job Offer link read as the posting states it (#1358)", () => {
  test("its salary, contract type, experience and Posting date are shown in the Job Offer's view", async ({ page }) => {
    await signInWithMagicLink(page, newAddress("posting-reading"));
    await toConversation(page);
    await coachPanel(page).getByLabel(fr.coachPanel.messageLabel).fill(`Que pensez-vous de cette offre ? ${SITE}/offres/paie-lyon`);
    await coachPanel(page).getByRole("button", { name: fr.coachPanel.send }).click();
    const card = coachPanel(page).getByRole("article", { name: fr.coachPanel.jobOfferLink.card });
    await expect(card).toContainText("Responsable paie H/F");
    await coachPanel(page).getByRole("link", { name: fr.coachPanel.jobOfferLink.open }).click();
    await expect(page).toHaveURL(/\/offres\/[0-9a-f-]{36}$/);

    const facts = page.getByRole("main").locator("dl").filter({ has: page.locator("dt", { hasText: fr.jobOffer.postedAt }) });
    const value = (term: string) => facts.locator("dt", { hasText: new RegExp(`^${term}$`) }).locator("xpath=following-sibling::dd[1]");
    await expect(value(fr.jobOffer.salary)).toHaveText(/De 55\s000 à 65\s000 € brut par an/);
    await expect(value(fr.jobOffer.contractType)).toHaveText("CDD");
    await expect(value(fr.jobOffer.experience)).toHaveText("5 ans");
    // Stated three days ago at noon, « 2026-12-09 12:00:00 »: its day in Paris, long.
    const threeDaysAgo = new Intl.DateTimeFormat("fr", { dateStyle: "long", timeZone: "Europe/Paris" }).format(Date.now() - 3 * 86_400_000);
    await expect(value(fr.jobOffer.postedAt)).toHaveText(threeDaysAgo);
  });
});
