// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.linkedin.com/jobs/search-results/?currentJobId=4100000077&keywords=directeur%20programme"}
import { describe, expect, it } from "vitest";
import { readJobPage } from "./job-page";
import { JOB_PAGE_HTML, SEARCH_VIEW_POSTING_HTML } from "./linkedin-page.fixtures";
import { linkedInPosting, snapshotPage } from "./page-snapshot";

// jsdom lays nothing out, so it has no innerText: the text as it stands is enough here.
if (!("innerText" in HTMLElement.prototype)) Object.defineProperty(HTMLElement.prototype, "innerText", { get(this: HTMLElement) { return this.textContent; } });

const open = (html: string) => {
  document.documentElement.innerHTML = html.replace(/^<!doctype html><html[^>]*>/, "").replace(/<\/html>$/, "");
  return document;
};

describe("a LinkedIn posting is read without what LinkedIn shows around it (#1210)", () => {
  it("captures its top card and description, not the insights, the company, its employees' posts or other postings", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(SEARCH_VIEW_POSTING_HTML)));
    const content = jobOffer?.content ?? "";
    expect(jobOffer?.title).toBe("Directeurs de Programme IT (H/F)");
    expect(jobOffer?.source.url).toBe("https://www.linkedin.com/jobs/view/4100000077/");
    // The posting: its employer, place, contract and workplace, then every requirement.
    for (const kept of ["ESN Fictive", "Île-de-France", "Temps plein", "Sur site", "Maîtrise de la gouvernance, des budgets, des risques et du pilotage des équipes.", "est un plus, mais pas indispensable."]) {
      expect(content).toContain(kept);
    }
    // Never what LinkedIn shows below it, least of all the employer's 30 years or the list of results.
    for (const left of ["30 years", "Généré par Bing", "Infos exclusives", "À propos de l'entreprise", "Contenu populaire des employés", "séminaire", "Chef de projet fictif"]) {
      expect(content).not.toContain(left);
    }
  });

  it("sends no one LinkedIn names: neither its hiring team nor its employees", () => {
    const content = readJobPage(snapshotPage(open(SEARCH_VIEW_POSTING_HTML))).jobOffer?.content ?? "";
    for (const name of ["Morgan Fictif", "Dominique Inventé", "Sacha Fictif", "Talent Acquisition", "/in/"]) expect(content).not.toContain(name);
  });

  it("reads a posting's own page the same way: its hiring team left out", () => {
    const content = readJobPage(snapshotPage(open(JOB_PAGE_HTML))).jobOffer?.content ?? "";
    expect(content).toContain("Vous négociez avec nos fournisseurs de pièces usinées.");
    expect(content).toContain("Exemple Industrie Fictive");
    expect(content).not.toContain("Dominique Fictif");
    expect(content).not.toContain("Rencontrez l'équipe de recrutement");
  });

  it("finds the posting's block around its description where LinkedIn's pane has none of the classes the extension knows", () => {
    open(SEARCH_VIEW_POSTING_HTML);
    const pane = document.querySelector(".scaffold-layout__detail")!;
    pane.className = "x7f3a";
    pane.firstElementChild!.className = "b2c9d";
    const text = linkedInPosting(document)?.textContent ?? "";
    expect(text).toContain("Directeurs de Programme IT (H/F)");
    expect(text).toContain("Leadership, vision stratégique");
    expect(text).not.toContain("30 years");
    expect(text).not.toContain("Chef de projet fictif");
  });

  it("leaves the page untouched", () => {
    open(SEARCH_VIEW_POSTING_HTML);
    const before = document.body.innerHTML;
    snapshotPage(document);
    expect(document.body.innerHTML).toBe(before);
  });
});
