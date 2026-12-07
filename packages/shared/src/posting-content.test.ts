import { describe, expect, it } from "vitest";
import { POSTING_CONTENT_MAX_CHARS, postingContentProblem } from "./posting-content";

/** An invented posting's text (#1303), as a Capture of its block alone reads. */
const POSTING = [
  "Chargée de mission transition énergétique (F/H)",
  "Société Imaginaire des Énergies",
  "Nantes (44) · CDI · Hybride",
  "Description du poste",
  "Vous coordonnez le plan de sobriété énergétique des sites de la Société Imaginaire et suivez ses indicateurs.",
  "Profil recherché",
  "Diplômé d'un master en énergie, vous avez trois ans d'expérience en conduite de projets de transition.",
  "Avantages",
  "Douze jours de RTT, mutuelle prise en charge à 80 %, forfait mobilités durables.",
  "Postuler",
].join("\n");

/** The same posting as a whole page of a talent space reads: its menu, its feed of recommended postings, its footer. */
const WHOLE_PAGE = [
  "Talents Fictifs utilise des cookies pour mesurer l'audience de l'espace talent.",
  "Tout accepter",
  "Recommandations",
  "Mes candidatures",
  "Recommandé pour vous",
  ...Array.from({ length: 6 }, (_, i) => [`Poste recommandé fictif n°${i + 1}`, `Entreprise inventée ${i + 1} · Ville fictive ${i + 1}`, "Voir l'offre"]).flat(),
  POSTING,
  "Mentions légales",
].join("\n");

describe("a captured text that is not one posting's is refused (#1303)", () => {
  it("lets one posting's text through, its apply button too", () => {
    expect(postingContentProblem(POSTING)).toBeNull();
  });

  it("refuses the text of a whole page that lists other postings", () => {
    expect(postingContentProblem(WHOLE_PAGE)).toBe("several_postings");
  });

  it("refuses a text with a block of other postings: similar, recommended, suggested", () => {
    for (const heading of ["Offres similaires", "Offres d'emploi similaires", "Recommandé pour vous", "Ces offres pourraient vous intéresser", "Similar jobs", "Recommended jobs for you", "Jobs you may be interested in"]) {
      expect(postingContentProblem(`${POSTING}\n${heading}\nPoste similaire fictif\nEntreprise inventée`), heading).toBe("several_postings");
    }
  });

  it("refuses a text with several postings' buttons: « Voir l'offre » twice, or « Postuler » four times", () => {
    expect(postingContentProblem(`${POSTING}\nPoste A\nVoir l'offre\nPoste B\nVoir l’offre`)).toBe("several_postings");
    expect(postingContentProblem(`${POSTING}\nPoste A\nPostuler\nPoste B\nPostuler\nPoste C\nApply now`)).toBe("several_postings");
    expect(postingContentProblem(`Postuler\n${POSTING}`)).toBeNull();
  });

  it("never takes a sentence of the posting for a heading of other postings", () => {
    expect(postingContentProblem(`${POSTING}\nVous travaillerez sur des offres similaires à celles de nos clients industriels, en lien avec l'équipe commerciale.`)).toBeNull();
  });

  it("refuses an abnormally long text: more than an AI reads of a page", () => {
    expect(POSTING_CONTENT_MAX_CHARS).toBe(30_000);
    const long = `${POSTING}\n${"Une ligne de plus dans une page qui n'en finit pas. ".repeat(600)}`;
    expect(long.length).toBeGreaterThan(POSTING_CONTENT_MAX_CHARS);
    expect(postingContentProblem(long)).toBe("too_long");
    expect(postingContentProblem("x".repeat(POSTING_CONTENT_MAX_CHARS))).toBeNull();
  });
});
