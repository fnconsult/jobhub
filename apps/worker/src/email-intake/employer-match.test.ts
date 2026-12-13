import type { JobOfferDetails } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { searchLocation } from "../job-discovery/fantastic-jobs/location";
import { hasMatchablePlace, matchEmployerPosting, sameJobTitle, searchedPlace, type FoundPosting } from "./employer-match";

/** Société Exemple Industrie's careers site, invented: each posting at its own address. */
const posting = (slug: string, details: Partial<JobOfferDetails> & { title: string }): FoundPosting => ({
  url: `https://carrieres.exemple-industrie.test/offres/${slug}`,
  details: { content: `${details.title}. Rejoignez Société Exemple Industrie.`, ...details },
});

const receivedAt = new Date("2026-11-20T08:00:00Z");
const now = new Date("2026-11-20T09:00:00Z");
const when = { receivedAt, now };

describe("matchEmployerPosting: an alert's offer found among its employer's postings, by rules only (ADR-0136)", () => {
  describe("the same title once both are normalised", () => {
    it("ignores case, accents, punctuation, « H/F » and gender marks, and the words that tell no jobs apart", () => {
      expect(sameJobTitle("Contrôleur de gestion industriel H/F", "controleur gestion industriel")).toBe(true);
      expect(sameJobTitle("Contrôleur de Gestion Industriel (F/H)", "Contrôleur de gestion - industriel")).toBe(true);
      expect(sameJobTitle("Responsable comptable (H/F/X)", "RESPONSABLE COMPTABLE")).toBe(true);
      expect(sameJobTitle("Comptable F/H - CDI", "Comptable")).toBe(true);
      expect(sameJobTitle("Ingénieur(e) méthodes", "Ingénieur méthodes")).toBe(true);
      expect(sameJobTitle("Technicien·ne de maintenance", "Technicien de maintenance")).toBe(true);
    });

    it("tells different jobs apart", () => {
      expect(sameJobTitle("Contrôleur de gestion industriel", "Contrôleur de gestion")).toBe(false);
      expect(sameJobTitle("Responsable comptable", "Comptable")).toBe(false);
      expect(sameJobTitle("Chef de projet", "Chef de produit")).toBe(false);
    });

    it("finds the one posting whose title is the email's", () => {
      const wanted = posting("1", { title: "Contrôleur de gestion industriel F/H", location: "Lyon" });
      const postings = [posting("2", { title: "Comptable fournisseurs", location: "Lyon" }), wanted, posting("3", { title: "Contrôleur de gestion", location: "Lyon" })];

      expect(matchEmployerPosting({ title: "Contrôleur de gestion industriel H/F", location: "Lyon" }, postings, when)).toEqual({ found: wanted });
      expect(matchEmployerPosting({ title: "Directeur financier", location: "Lyon" }, postings, when)).toEqual({ notFound: "no_posting" });
    });
  });

  describe("the same place", () => {
    const at = (location: string | undefined, extra: Partial<JobOfferDetails> = {}) => [posting("1", { title: "Comptable", ...(location ? { location } : {}), ...extra })];

    it("the same commune, however written (postcode, département, arrondissement, country)", () => {
      for (const location of ["Lyon", "69003 Lyon", "Lyon (69007)", "Lyon (69)", "Lyon 3e", "Lyon, Auvergne-Rhône-Alpes, France"]) {
        expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, at(location), when)).toMatchObject({ found: expect.anything() });
      }
      expect(matchEmployerPosting({ title: "Comptable", location: "Saint-Priest (69)" }, at("St Priest"), when)).toMatchObject({ found: expect.anything() });
    });

    it("another commune, even in the same département, is not the offer", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, at("Villeurbanne"), when)).toEqual({ notFound: "no_posting" });
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, at("Paris"), when)).toEqual({ notFound: "no_posting" });
    });

    it("the same département when the email names only a département or a région", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Rhône (69)" }, at("69130 Écully"), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Rhône" }, at("Villeurbanne"), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Auvergne-Rhône-Alpes" }, at("Grenoble"), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Rhône" }, at("Marseille"), when)).toEqual({ notFound: "no_posting" });
      expect(matchEmployerPosting({ title: "Comptable", location: "Île-de-France" }, at("Lyon"), when)).toEqual({ notFound: "no_posting" });
      // A posting whose commune tells no département cannot be placed in one.
      expect(matchEmployerPosting({ title: "Comptable", location: "Rhône" }, at("Écully"), when)).toEqual({ notFound: "no_posting" });
    });

    it("no place on either side is no evidence: not the offer", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, at(undefined), when)).toEqual({ notFound: "no_posting" });
      expect(matchEmployerPosting({ title: "Comptable" }, at("Lyon"), when)).toEqual({ notFound: "no_posting" });
    });
  });

  describe("télétravail", () => {
    it("a fully remote posting matches an email saying télétravail, and only one", () => {
      const remote = [posting("1", { title: "Comptable", remoteWork: "full_remote", location: "France" })];
      expect(matchEmployerPosting({ title: "Comptable", location: "Télétravail" }, remote, when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "France", excerpt: "Poste en full remote" }, remote, when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, remote, when)).toEqual({ notFound: "no_posting" });
      const onSite = [posting("2", { title: "Comptable", remoteWork: "on_site", location: "Lyon" })];
      expect(matchEmployerPosting({ title: "Comptable", location: "Télétravail" }, onSite, when)).toEqual({ notFound: "no_posting" });
    });
  });

  describe("the date", () => {
    const dated = (postedAt: Date | undefined) => [posting("1", { title: "Comptable", location: "Lyon", ...(postedAt ? { postedAt } : {}) })];

    it("published within 30 days, even after the email was received (#1360)", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, dated(new Date("2026-11-18T00:00:00Z")), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, dated(undefined), when)).toMatchObject({ found: expect.anything() });
      // Dated after the email (#1360, which changes this expectation): a site redating its postings every day, the same posting.
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, dated(new Date("2026-11-20T08:30:00Z")), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, dated(new Date("2026-11-21T06:00:00Z")), { now: new Date("2026-11-21T07:00:00Z") })).toMatchObject({ found: expect.anything() });
      // More than 30 days ago: too old, as any offer.
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, dated(new Date("2026-10-10T00:00:00Z")), when)).toEqual({ notFound: "no_posting" });
    });
  });

  describe("a posting at several places (#1360)", () => {
    const atSites = (locations: string[]) => [{ ...posting("1", { title: "Comptable", location: locations[0]! }), locations }];

    it("is matched when any of its places is the email's, not only its first", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Grenoble (38)" }, atSites(["Lyon (69)", "Grenoble (38)"]), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Isère" }, atSites(["Lyon (69)", "Grenoble (38)"]), when)).toMatchObject({ found: expect.anything() });
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, atSites(["Lyon (69)", "Grenoble (38)"]), when)).toMatchObject({ found: expect.anything() });
    });

    it("none of its places the email's: not the offer", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Nantes" }, atSites(["Lyon (69)", "Grenoble (38)"]), when)).toEqual({ notFound: "no_posting" });
    });
  });

  describe("one posting or none", () => {
    it("several matching postings (reposts, the same job twice) give none", () => {
      const postings = [posting("1", { title: "Comptable H/F", location: "Lyon" }), posting("2", { title: "Comptable", location: "Lyon 7e" })];

      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, postings, when)).toEqual({ notFound: "several_postings" });
    });

    it("the same posting listed twice is one", () => {
      const once = posting("1", { title: "Comptable", location: "Lyon" });

      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, [once, { ...once }], when)).toEqual({ found: once });
    });

    it("the same job in several cities: only the email's city matches", () => {
      const lyon = posting("1", { title: "Comptable", location: "Lyon" });
      const postings = [lyon, posting("2", { title: "Comptable", location: "Paris" }), posting("3", { title: "Comptable", location: "Nantes" })];

      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, postings, when)).toEqual({ found: lyon });
      expect(matchEmployerPosting({ title: "Comptable", location: "France" }, postings, when)).toEqual({ notFound: "no_posting" });
    });

    it("no posting at all", () => {
      expect(matchEmployerPosting({ title: "Comptable", location: "Lyon" }, [], when)).toEqual({ notFound: "no_posting" });
    });
  });
});

describe("hasMatchablePlace: whether any posting could be placed as the email's offer (#1318: Fantastic.jobs is asked only then)", () => {
  it("a commune, a département or a région: yes", () => {
    expect(hasMatchablePlace({ title: "Comptable", location: "Lyon" })).toBe(true);
    expect(hasMatchablePlace({ title: "Comptable", location: "Rhône (69)" })).toBe(true);
    expect(hasMatchablePlace({ title: "Comptable", location: "Île-de-France" })).toBe(true);
  });

  it("télétravail said anywhere in the email: yes, a fully remote posting can match", () => {
    expect(hasMatchablePlace({ title: "Comptable", location: "Télétravail" })).toBe(true);
    expect(hasMatchablePlace({ title: "Comptable", excerpt: "Poste en full remote" })).toBe(true);
  });

  it("the place beside télétravail or « hybride » words is the place: never those words", () => {
    expect(hasMatchablePlace({ title: "Comptable", location: "Hybride" })).toBe(false);
    const lyon = [posting("1", { title: "Comptable", location: "Lyon, Auvergne-Rhône-Alpes, France", remoteWork: "hybrid" })];
    for (const location of ["Lyon (69) - Hybride", "Lyon - télétravail partiel", "Lyon (Hybrid)"]) {
      expect(matchEmployerPosting({ title: "Comptable", location }, lyon, when)).toMatchObject({ found: expect.anything() });
    }
  });

  it("no place, or only France, and no télétravail: no posting could ever match", () => {
    expect(hasMatchablePlace({ title: "Comptable" })).toBe(false);
    expect(hasMatchablePlace({ title: "Comptable", location: "France" })).toBe(false);
    // Each agrees with matchEmployerPosting: nothing found among postings everywhere.
    const everywhere = [posting("1", { title: "Comptable", location: "Lyon" }), posting("2", { title: "Comptable", location: "France", remoteWork: "hybrid" })];
    expect(matchEmployerPosting({ title: "Comptable", location: "France" }, everywhere, when)).toEqual({ notFound: "no_posting" });
  });
});

describe("searchedPlace: the place Fantastic.jobs is asked for, the one the matching reads, written in full (#1318)", () => {
  const searched = (location: string | undefined, excerpt?: string) =>
    searchLocation(searchedPlace({ title: "Comptable", ...(location !== undefined ? { location } : {}), ...(excerpt ? { excerpt } : {}) }));

  it("télétravail words are never sent: the place beside them, else France", () => {
    expect(searched("Télétravail")).toBe("France");
    expect(searched("100 % à distance")).toBe("France");
    expect(searched(undefined, "Poste en full remote")).toBe("France");
    expect(searched("Paris (Télétravail)")).toBe("Paris, Île-de-France, France");
    expect(searched("Lyon - télétravail partiel")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searched("Lyon (69) - Hybride")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
  });

  it("a commune, a département or a région however the email writes it, with its région and France", () => {
    expect(searched("Lyon 3e")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searched("69003 Lyon")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searched("Écully (69)")).toBe("Écully, Auvergne-Rhône-Alpes, France");
    expect(searched("Écully, Rhône")).toBe("Écully, Auvergne-Rhône-Alpes, France");
    expect(searched("Rhône (69)")).toBe("Rhône, Auvergne-Rhône-Alpes, France");
    expect(searched("IDF")).toBe("Île-de-France, France");
    expect(searched("Lyon, France")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
  });

  it("LinkedIn's « Commune, Région, France »: the commune keeps its région, never sent bare", () => {
    expect(searchedPlace({ title: "Comptable", location: "Courbevoie, Île-de-France, France" })).toBe("Courbevoie, Île-de-France");
    expect(searched("Courbevoie, Île-de-France, France")).toBe("Courbevoie, Île-de-France, France");
    expect(searched("Écully, Auvergne-Rhône-Alpes, France")).toBe("Écully, Auvergne-Rhône-Alpes, France");
    expect(searched("Saint-Priest, Auvergne-Rhône-Alpes, France")).toBe("Saint-Priest, Auvergne-Rhône-Alpes, France");
    expect(searched("Courbevoie, Île-de-France, France (Hybride)")).toBe("Courbevoie, Île-de-France, France");
    expect(searched("Courbevoie, IDF")).toBe("Courbevoie, Île-de-France, France");
  });
});
