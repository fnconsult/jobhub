// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77"}
import { describe, expect, it } from "vitest";
import { choosePage, listingPageOnly } from "./frame-choice";
import { readJobPage } from "./job-page";
import { snapshotPage } from "./page-snapshot";
import { FEED_ONLY, MODAL_OVER_FEED, PANE_BESIDE_FEED, POSTING, POSTING_WITH_SIMILAR_OFFERS, SURROUNDINGS, TALENT_SPACE_URL } from "./talent-space.fixtures";

// jsdom lays nothing out, so it has no innerText: the text as it stands is enough here.
if (!("innerText" in HTMLElement.prototype)) Object.defineProperty(HTMLElement.prototype, "innerText", { get(this: HTMLElement) { return this.textContent; } });

const open = (html: string) => {
  document.documentElement.innerHTML = html;
  return document;
};

const expectThePostingAlone = (content: string) => {
  for (const kept of Object.values(POSTING)) expect(content).toContain(kept);
  for (const left of SURROUNDINGS) expect(content).not.toContain(left);
};

describe("a Capture keeps the posting's block, never the whole page (#1303)", () => {
  it("in a talent space, takes the posting open in a modal over the feed of recommendations", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(MODAL_OVER_FEED)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expect(jobOffer?.source.url).toBe(TALENT_SPACE_URL);
    expectThePostingAlone(jobOffer?.content ?? "");
  });

  it("takes the posting open in a pane beside the feed, both in <main>", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(PANE_BESIDE_FEED)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expectThePostingAlone(jobOffer?.content ?? "");
  });

  it("leaves out the similar offers below a posting, the cookie banner, the menu and the footer", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(POSTING_WITH_SIMILAR_OFFERS)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expectThePostingAlone(jobOffer?.content ?? "");
    expect(jobOffer?.content).not.toContain("Offres similaires");
    expect(jobOffer?.content).not.toContain("Poste similaire fictif");
  });

  it("captures nothing from a feed with no posting open, and says it is a Listing page", () => {
    const snapshot = snapshotPage(open(FEED_ONLY));
    expect(snapshot.listingPage).toBe(true);
    const read = readJobPage(snapshot);
    expect(read.jobOffer).toBeNull();
    expect(read.listingPage).toBe(true);
    // The Side Panel then says no posting could be told apart, rather than « cette page ne peut pas être capturée ».
    const frames = [{ frameId: 0, page: read }];
    expect(choosePage(frames)).toBeNull();
    expect(listingPageOnly(frames)).toBe(true);
  });
});
