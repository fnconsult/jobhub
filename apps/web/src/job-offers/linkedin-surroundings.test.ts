import { describe, expect, it } from "vitest";
import { DESCRIPTION, EMPLOYER_HEADING_TEXT, JOB_VIEW_TEXT, NO_DESCRIPTION_TEXT, SEARCH_VIEW_TEXT, TOP_CARD } from "./linkedin-surroundings.fixtures";
import { holdsLinkedInSurroundings, withoutLinkedInSurroundings } from "./linkedin-surroundings";

const NAMES = ["Morgan Fictif", "Dominique Inventé"];

describe("LinkedIn's surroundings in a stored Job Offer text (#1224)", () => {
  it("are found in a text the extension read with them, never in a posting's own sentences", () => {
    expect(holdsLinkedInSurroundings(SEARCH_VIEW_TEXT)).toBe(true);
    expect(holdsLinkedInSurroundings(JOB_VIEW_TEXT)).toBe(true);
    expect(holdsLinkedInSurroundings([...TOP_CARD, ...DESCRIPTION].join("\n"))).toBe(false);
    // An employer's own « À propos de l'entreprise » is not LinkedIn's box, which counts its followers.
    expect(holdsLinkedInSurroundings(EMPLOYER_HEADING_TEXT)).toBe(false);
    expect(holdsLinkedInSurroundings("Vous rencontrez l'équipe de recrutement en deux entretiens.")).toBe(false);
  });

  it.each([
    ["the search view", SEARCH_VIEW_TEXT],
    ["a posting's own page, its hiring team before the description", JOB_VIEW_TEXT],
  ])("leave out of %s every block and name, keeping its top card and description", (_, text) => {
    const purged = withoutLinkedInSurroundings(text);
    expect(purged).toEqual({ content: [...TOP_CARD, ...DESCRIPTION].join("\n") });
    const content = "content" in purged ? purged.content : "";
    for (const left of [...NAMES, "30 years", "Infos exclusives", "Rencontrez", "Contenu populaire", "abonnés"]) expect(content).not.toContain(left);
    expect(holdsLinkedInSurroundings(content)).toBe(false);
  });

  it("leave a text with no description worth reading to recapture", () => {
    expect(withoutLinkedInSurroundings(NO_DESCRIPTION_TEXT)).toEqual({ recapture: true });
    const tooShort = [...TOP_CARD, "À propos de l'offre d'emploi", "Poste à pourvoir.", "Contenu populaire des employés", "Dominique Inventé"].join("\n");
    expect(withoutLinkedInSurroundings(tooShort)).toEqual({ recapture: true });
  });
});
