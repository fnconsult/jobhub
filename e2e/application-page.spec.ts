import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fontFloorOf, renderedTexts } from "./support/accessibility";
import { signInWithMagicLink } from "./support/candidate";
import { ficheOf, openPanelView, workPaneOf } from "./support/conversation";
import { newAddress } from "./support/mailbox";
import { exitHref } from "./support/exit-page";

// Issue #136: the Application page is redesigned as in the approved prototype
// (#132), inside the sidebar layout (#134): a document with its title, the Job
// Offer at a glance and its properties edited in place, the Tailored Documents
// in tabs, the Match Score's breakdown verdict first, then the Interviews; all
// on the ADR-0009 floor. Since ADR-0024 each part is a Section at its own address.
// The AI Coach is Mistral, faked by e2e/support/fake-mistral.mjs.
const fr = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));
const td = fr.tailoredDocuments;
const origin = process.env.E2E_WEB_ORIGIN!;

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TITLE = "Directeur administratif et financier (H/F)";

const masterCv = {
  fullName: "Catherine Morel",
  headline: "Directrice administrative et financière",
  email: "catherine.morel@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [{ title: "Directrice financière", employer: "Groupe Sorelis", location: "Lyon", period: "2000 – 2026", description: "Consolidation IFRS." }],
  education: [],
  skills: ["IFRS", "Consolidation", "Trésorerie"],
  languages: [],
};

/** Signs a new Candidate in, saves an Application on a detailed Job Offer and opens it. */
async function openApplication(page: Page, label: string): Promise<{ id: string; sourceUrl: string }> {
  await signInWithMagicLink(page, newAddress(label));
  const profile = await page.request.post("/api/profiles", {
    data: { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"], minSalary: 85_000, contractTypes: ["cdi"] } },
    headers: { origin },
  });
  expect(profile.status(), await profile.text()).toBe(201);
  // A Job Offer of its own (one per content), so what one test does to it (its summary written) is not another's.
  const ref = unique();
  const sourceUrl = `https://www.apec.fr/offres/daf-${ref}`;
  const captured = await page.request.post("/api/job-offers", {
    data: {
      source: { url: sourceUrl },
      title: TITLE,
      content: `Groupe Ferlac recrute son DAF (réf. ${ref}). Vous pilotez la consolidation IFRS et la trésorerie du groupe.`,
      employer: "Groupe Ferlac",
      location: "Villeurbanne (69)",
      contractType: "cdi",
      salary: { min: 95_000, max: 110_000 },
      skills: ["IFRS", "Consolidation", "SAP S/4HANA"],
      requiredExperienceYears: 15,
    },
    headers: { origin },
  });
  expect(captured.status(), await captured.text()).toBe(200);
  const saved = await page.request.post("/api/applications", {
    data: { jobOfferId: (await captured.json()).id, profileId: (await profile.json()).id },
    headers: { origin },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const id = (await saved.json()).id as string;
  await page.goto(`/candidatures/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(TITLE);
  return { id, sourceUrl };
}

/** The link to one of the Application's Sections (ADR-0024), in its Fiche (#603): the Section opens in the Work Pane. */
const sectionLink = (page: Page, name: string) => ficheOf(page).getByRole("link", { name, exact: true });
/**
 * The Application's Section « L'offre » in the Work Pane, which the side panel's « L'offre » view links to since #980: opened
 * at its address, so the panel is back on the Fiche, as the page loads.
 */
async function openOfferSection(page: Page) {
  const offer = await openPanelView(page, fr.fiche.views.offer);
  const link = offer.getByRole("link", { name: fr.fiche.openOffer, exact: true });
  await expect(link).toHaveAttribute("href", /\/candidatures\/[0-9a-f-]+\/offre$/);
  await page.goto((await link.getAttribute("href"))!);
}
/** The Job Offer's Section, in the Work Pane: its facts and its Job Offer Summary first, then its full text (#603). */
const offerSection = (page: Page) => workPaneOf(page, fr.application.sections.offre);
const documents = (page: Page) => page.getByRole("region", { name: fr.application.documentsTitle });
const tab = (page: Page, name: string) => documents(page).getByRole("tab", { name, exact: true });
const panel = (page: Page, name: string) => documents(page).getByRole("tabpanel", { name, exact: true });

/** Every visible text at the ADR-0009 floor: 16px at least, 4.5:1 contrast at least. */
async function expectAccessibilityFloor(page: Page) {
  for (const t of await renderedTexts(page)) {
    expect.soft(t.fontSizePx, `font size of "${t.text}"`).toBeGreaterThanOrEqual(fontFloorOf(t));
    expect.soft(t.contrast, `contrast of "${t.text}"`).toBeGreaterThanOrEqual(4.5);
  }
}

test.describe("the Application page", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // Since #603 (ADR-0070) the page is the Application's conversation: its properties are its Fiche's card, beside it, and
  // the Job Offer at a glance its Section « L'offre », in the Work Pane.
  test("reads as a document: the title, the Job Offer at a glance and the Application's properties", async ({ page }) => {
    const { id, sourceUrl } = await openApplication(page, "application-page-head");
    const card = ficheOf(page).locator(".application-card");

    // The Job Offer Summary, written by the AI once its Section is shown (faked from the offer's title), labelled so, above the facts.
    await openOfferSection(page);
    await expect(page).toHaveURL(new RegExp(`/candidatures/${id}/offre$`));
    const summary = offerSection(page).locator(`dl[aria-label="${fr.jobOffer.summaryLabel}"]`);
    await expect(summary.locator("dt")).toHaveText(fr.jobOffer.summaryLabel);
    await expect(summary.locator("dd")).toHaveText(`Résumé du poste : ${TITLE}.`);
    await expect(offerSection(page).getByText(fr.jobOffer.summaryPending)).toHaveCount(0);
    // Stored: shown straight away when the page is shown again.
    await page.reload();
    await expect(summary.locator("dd")).toHaveText(`Résumé du poste : ${TITLE}.`);
    // The Job Offer's facts, one framed tile each, the salary first (ADR-0024).
    const facts = offerSection(page).locator(`dl[aria-label="${fr.jobOffer.details}"]`);
    // The facts the offer states, in this order; the AI's reading of its text may add more after them.
    await expect(facts.locator("dt")).toContainText([fr.jobOffer.salary, fr.jobOffer.employer, fr.jobOffer.location, fr.jobOffer.contractType]);
    await expect(facts.locator("dd")).toContainText(["De 95 000 à 110 000 € brut par an", "Groupe Ferlac", "Villeurbanne (69)", "CDI"]);
    await offerSection(page).getByRole("button", { name: fr.conversationFirst.close, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/candidatures/${id}$`));

    // The employer's Monogram heads the card, beside the job's title (ADR-0126): no domain yet, so no logo.
    const mark = card.locator(".fiche-object-head .ds-entity-logo");
    await expect(mark).toHaveText("GF");
    await expect(mark).toHaveAttribute("aria-hidden", "true");
    await expect(mark).toHaveAttribute("data-monogram", /^monogram[1-8]$/);
    await expect(mark.locator("img")).toHaveCount(0);

    // Properties, on the Fiche's card: a label beside each value.
    const propList = card.locator("dl.props");
    const props = propList.getByRole("definition");
    await expect(propList.getByRole("term")).toHaveText([
      fr.application.statusLabel,
      fr.application.savedOnLabel,
      fr.application.matchLabel,
      fr.application.profileLabel,
      fr.application.offerLabel,
    ]);
    await expect(props.nth(0).getByRole("combobox", { name: fr.application.statusLabel })).toHaveValue("to_apply");
    await expect(props.nth(1)).toHaveText(new Intl.DateTimeFormat("fr", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date()));
    await expect(props.nth(2).getByText(/^\d{1,3} \/ 100$/)).toBeVisible();
    await expect(props.nth(3).getByRole("combobox", { name: fr.application.profileLabel })).toHaveAccessibleDescription(fr.application.profileHint);
    await expect(props.nth(4).getByRole("link", { name: "Voir l'offre sur apec.fr" })).toHaveAttribute("href", exitHref(sourceUrl));

    // The status is changed in place, and kept.
    await props.nth(0).getByRole("combobox").selectOption({ label: fr.applicationStatuses.applied });
    await expect(props.nth(0).getByRole("status")).toHaveText(fr.application.statusSaved);
    await page.reload();
    await expect(ficheOf(page).getByLabel(fr.application.statusLabel)).toHaveValue("applied");

    // "Voir le détail" leads to the Match Score's breakdown, in the Work Pane, which its title names.
    await card.getByRole("link", { name: fr.application.matchDetail }).click();
    await expect(page).toHaveURL(new RegExp(`/candidatures/${id}/correspondance$`));
    await expect(page.getByRole("region", { name: fr.matchScore.title })).toBeInViewport();
    await expect(workPaneOf(page, fr.application.sections.correspondance).getByRole("heading", { level: 2, name: fr.application.sections.correspondance })).toBeFocused();

    await expectAccessibilityFloor(page);
  });

  // The Job Offer Summary's "in progress" line is said politely, without being a second status on the
  // page: the page's own status message (here, the Application Status saved) stays the one status.
  test("while the Job Offer Summary is being written, the status saved is the page's one status", async ({ page }) => {
    // The summary is held back until the status is changed.
    let releaseSummary = () => {};
    const summaryHeld = new Promise<void>((resolve) => (releaseSummary = resolve));
    await page.route("**/api/applications/*/job-offer-summary", async (route) => {
      await summaryHeld;
      await route.continue();
    });
    // Wide enough for the Fiche beside the Section, in the Work Pane (Fiche.tsx).
    await page.setViewportSize({ width: 1600, height: 1000 });
    const { id } = await openApplication(page, "application-page-summary-pending");
    await page.goto(`/candidatures/${id}/offre`);
    await expect(offerSection(page).getByText(fr.jobOffer.summaryPending)).toBeVisible();

    await ficheOf(page).getByLabel(fr.application.statusLabel).selectOption({ label: fr.applicationStatuses.applied });
    // The one status that says something: the conversation's live region beside it is empty until a reply comes.
    await expect(page.getByRole("status").filter({ hasText: /\S/ })).toHaveText(fr.application.statusSaved);
    await expect(offerSection(page).getByText(fr.jobOffer.summaryPending)).toBeVisible();

    releaseSummary();
    await expect(offerSection(page).locator(`dl[aria-label="${fr.jobOffer.summaryLabel}"]`).locator("dd")).toHaveText(`Résumé du poste : ${TITLE}.`);
    await expect(offerSection(page).getByText(fr.jobOffer.summaryPending)).toHaveCount(0);
  });

  test("the Match Score's breakdown gives each criterion's verdict in words first", async ({ page }) => {
    await openApplication(page, "application-page-score");
    // A Section of its own (ADR-0024), listed beside the one shown.
    await sectionLink(page, fr.application.sections.correspondance).click();
    await expect(page).toHaveURL(/\/correspondance$/);
    const score = page.getByRole("region", { name: fr.matchScore.title });
    // Its own heading still names it; the Work Pane's title says it on screen (#603).
    await expect(score).toBeVisible();
    await expect(workPaneOf(page, fr.application.sections.correspondance).getByRole("heading", { level: 2, name: fr.application.sections.correspondance })).toBeFocused();
    await expect(score.getByText(/^\d{1,3} \/ 100$/)).toBeVisible();

    const criteria = score.getByRole("listitem").filter({ has: page.locator(".breakdown-criterion") });
    await expect(criteria.locator(".breakdown-criterion")).toHaveText(Object.values(fr.matchScore.criteria) as string[]);
    const verdicts = Object.values(fr.matchScore.statuses) as string[];
    for (const verdict of await criteria.locator(".verdict").allTextContents()) expect(verdicts).toContain(verdict);
    // Skills: IFRS and Consolidation covered, SAP S/4HANA missing. The salary and the contract type match.
    await expect(criteria.filter({ hasText: fr.matchScore.criteria.skills }).locator(".verdict")).toHaveText(fr.matchScore.statuses.partial);
    await expect(criteria.filter({ hasText: fr.matchScore.criteria.skills }).getByText("SAP S/4HANA")).toBeVisible();
    await expect(criteria.filter({ hasText: fr.matchScore.criteria.contractType }).locator(".verdict")).toHaveText(fr.matchScore.statuses.match);
  });

  test("the Tailored Documents are tabs, worked with the keyboard, and keep unsaved edits from one tab to another", async ({ page }) => {
    const { id } = await openApplication(page, "application-page-tabs");
    await page.goto(`/candidatures/${id}/documents`);
    // In the Work Pane, which its title names (#603).
    await expect(documents(page)).toBeVisible();
    await expect(workPaneOf(page, fr.application.sections.documents).getByRole("heading", { level: 2, name: fr.application.sections.documents })).toBeVisible();
    await expect(documents(page).getByRole("tab")).toHaveText([fr.tailoredCv.tailored, td.coverLetter.title, td.outreachMessage.title]);
    await expect(tab(page, fr.tailoredCv.tailored)).toHaveAttribute("aria-selected", "true");
    await expect(panel(page, fr.tailoredCv.tailored).getByRole("button", { name: fr.tailoredCv.propose })).toBeVisible();
    await expect(panel(page, td.coverLetter.title)).toBeHidden();

    // One Document Language, above the tabs, for all three.
    await expect(documents(page).getByLabel(td.languageLabel)).toHaveCount(1);
    await expect(documents(page).getByLabel(td.languageLabel)).toHaveValue("fr");

    // Arrow keys move between the tabs.
    await tab(page, fr.tailoredCv.tailored).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, td.coverLetter.title)).toBeFocused();
    await expect(tab(page, td.coverLetter.title)).toHaveAttribute("aria-selected", "true");
    const letter = panel(page, td.coverLetter.title);
    await expect(letter.getByText(td.draftsOnly)).toBeVisible();
    await expect(panel(page, fr.tailoredCv.tailored)).toBeHidden();

    await letter.getByRole("button", { name: td.coverLetter.draft }).click();
    await expect(letter.getByRole("status")).toHaveText(td.drafted);
    await letter.getByLabel(td.coverLetter.textLabel).fill("Madame, Monsieur,\n\nMa lettre, pas encore enregistrée.");

    await tab(page, td.outreachMessage.title).click();
    await expect(panel(page, td.outreachMessage.title).getByRole("button", { name: td.outreachMessage.draft })).toBeVisible();
    await tab(page, td.coverLetter.title).click();
    await expect(letter.getByLabel(td.coverLetter.textLabel)).toHaveValue("Madame, Monsieur,\n\nMa lettre, pas encore enregistrée.");

    await expectAccessibilityFloor(page);
  });

  test("works at phone width: properties stacked, nothing off the side, every text on the ADR-0009 floor", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openApplication(page, "application-page-phone");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await expectAccessibilityFloor(page);
    // « Fiche » opens it over the conversation, full screen (#608): each label sits above its value.
    await page.getByRole("banner").getByRole("button", { name: fr.fiche.label, exact: true }).click();
    const card = ficheOf(page).locator(".application-card");
    const label = (await card.getByRole("term").first().boundingBox())!;
    const value = (await card.getByRole("definition").first().boundingBox())!;
    expect(value.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await expectAccessibilityFloor(page);
  });

  test("names every button and link in words, never an icon alone", async ({ page }) => {
    await openApplication(page, "application-page-labels");
    const unlabelled = await page
      .getByRole("main")
      .evaluate((main) =>
        Array.from(main.querySelectorAll("button, a[href]"))
          // Shown: not inside a closed <details>, whose content keeps an offsetParent but renders no text.
          .filter((el) => (el as HTMLElement).checkVisibility() && !(el as HTMLElement).innerText.trim())
          .map((el) => el.outerHTML),
      );
    expect(unlabelled).toEqual([]);
  });
});

test("screenshots of the Application page at 3 widths", async ({ page }, testInfo) => {
  await openApplication(page, "application-page-screens");
  const dir = process.env.APPLICATION_SCREENSHOTS_DIR;
  if (dir) mkdirSync(dir, { recursive: true });
  for (const [width, height] of [
    [375, 812],
    [900, 1000],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const path = dir ? `${dir}/${width}-application.png` : testInfo.outputPath(`${width}-application.png`);
    await page.screenshot({ path, fullPage: true });
    await testInfo.attach(`${width}px Application`, { path, contentType: "image/png" });
  }
});
