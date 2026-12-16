import { describe, expect, it } from "vitest";
import type { CvContent, JobOfferDetails, SearchCriteria } from "../domain";
import { htmlToText } from "../page-reading/html";
import { comparedCriteria, comparedWhenIncomplete, compareMatchScores, criterionPoints, matchScoreReliability, scoreMatch, shownScore, wantedValues, type MatchScore } from "./index";
import {
  HEAD_OF_BU_CV,
  LINKEDIN_SURROUNDINGS,
  PROGRAMME_DIRECTOR,
  PROGRAMME_DIRECTOR_AS_CAPTURED,
  PROGRAMME_DIRECTOR_DESCRIPTION,
  PROGRAMME_DIRECTOR_SEARCH,
} from "./programme-director.fixtures";

const cv: CvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "Pilotage financier et contrôle de gestion dans l'industrie.",
  experience: [
    { title: "Directrice financière", employer: "Groupe Exemple Maison", location: "Lyon", period: "2010 – 2024", description: "Consolidation des comptes, reporting IFRS." },
  ],
  education: [],
  skills: ["IFRS", "SAP", "Trésorerie"],
  languages: [],
};

const offer: JobOfferDetails = {
  title: "Directeur administratif et financier",
  content: "Nous recherchons un DAF.",
  skills: ["IFRS", "SAP", "Consolidation", "Power BI"],
};

describe("Match Score", () => {
  it("lists the Job Offer's skills the CV covers and those it misses, ignoring case and accents", () => {
    const { breakdown } = scoreMatch({ cv, jobOffer: { ...offer, skills: ["ifrs", "Sap", "consolidation", "Power BI", "tresorerie"] } });

    expect(breakdown.skills).toEqual({ status: "partial", covered: ["ifrs", "Sap", "consolidation", "tresorerie"], missing: ["Power BI"] });
  });

  describe("skills by normalised form and synonyms", () => {
    const coverage = (offerSkill: string, cvSkill: string) =>
      scoreMatch({ cv: { ...cv, headline: "", summary: "", experience: [], skills: [cvSkill] }, jobOffer: { ...offer, skills: [offerSkill] } }).breakdown.skills
        .status;

    it.each([
      // Normalised form: accents, case, plurals, small words.
      ["Trésorerie", "TRESORERIE"],
      ["Gestion des projets", "gestion de projet"],
      ["Comptes consolidés", "compte consolidé"],
      ["Canaux de distribution", "canal de distribution"],
      ["Négociations", "négociation"],
      // Common French/English equivalents.
      ["Gestion de projet", "Project management"],
      ["Project management", "Pilotage de projets"],
      ["Gestion de la chaîne d'approvisionnement", "Supply chain"],
      ["Conduite du changement", "Change management"],
      ["Contrôle de gestion", "Controlling"],
      ["Achats", "Procurement"],
      ["Anglais", "English"],
      // Abbreviations.
      ["P&L", "Compte de résultat"],
      ["Comptes de résultats", "P & L"],
      ["Profit and loss", "P&L"],
      ["S&OP", "Plan industriel et commercial"],
      ["Ressources humaines", "RH"],
      ["KPI", "Indicateurs clés de performance"],
      ["M&A", "Fusions et acquisitions"],
    ])("covers %s with a CV that says %s", (offerSkill, cvSkill) => {
      expect(coverage(offerSkill, cvSkill)).toBe("match");
    });

    it.each([
      ["Power BI", "Business intelligence"],
      ["Gestion de projet agile", "Project management"],
      ["Comptabilité", "Compte de résultat"],
      ["SAP", "Sapin"],
      ["Java", "JavaScript"],
      ["Supply chain", "Chaîne"],
    ])("does not cover %s with a CV that only says %s", (offerSkill, cvSkill) => {
      expect(coverage(offerSkill, cvSkill)).toBe("mismatch");
    });

    describe("abbreviations only in capitals", () => {
      const fromSummary = (offerSkill: string, summary: string) =>
        scoreMatch({ cv: { ...cv, headline: "", summary, experience: [], skills: [] }, jobOffer: { ...offer, skills: [offerSkill] } }).breakdown.skills
          .status;

      it.each([
        ["Intelligence artificielle", "J'ai dirigé une équipe de 40 personnes."],
        ["IA", "Ce que j'ai appris en dix ans de direction."],
        ["S&OP", "Gestion du pic d'activité de Noël."],
        ["Business intelligence", "Reporting bi-mensuel au comité de direction."],
        ["Ressources humaines", "Suivi des Rh positifs en laboratoire."],
      ])("does not cover %s with a CV whose ordinary words only spell an abbreviation: %s", (offerSkill, summary) => {
        expect(fromSummary(offerSkill, summary)).toBe("mismatch");
      });

      it.each([
        ["Intelligence artificielle", "Projets d'IA générative pour la supply chain."],
        ["IA", "Déploiement de l'AI dans les achats."],
        ["S&OP", "Animation du PIC mensuel."],
        ["Business intelligence", "Tableaux de bord BI."],
      ])("covers %s with a CV that writes the abbreviation in capitals: %s", (offerSkill, summary) => {
        expect(fromSummary(offerSkill, summary)).toBe("match");
      });
    });

    it("still covers a skill written inside a longer wording on the CV", () => {
      expect(coverage("Management", "Project management")).toBe("match");
      expect(coverage("Consolidation", "Consolidation des comptes IFRS")).toBe("match");
    });

    it("does not read a skill across two fields of the CV", () => {
      const twoSkills = { ...cv, headline: "", summary: "", experience: [], skills: ["Supply", "Chain"] };
      expect(scoreMatch({ cv: twoSkills, jobOffer: { ...offer, skills: ["Supply chain"] } }).breakdown.skills.status).toBe("mismatch");
    });

    it("covers the baseline Job Offer that scored 55 because its skill was not literally on the CV (#97)", () => {
      // c08 of the Job Search baseline: a relevant Directeur Supply Chain offer in Lille.
      const supplyChainCv: CvContent = {
        ...cv,
        headline: "Directeur Supply Chain – Retail et e-commerce",
        location: "Lille",
        summary: "Directeur supply chain, 23 ans en logistique, S&OP, achats et transport dans le retail et l'e-commerce.",
        experience: [
          { title: "Directeur supply chain", employer: "RetailNord", location: "Lille", period: "2014 – aujourd'hui", description: "Entrepôts, transport, S&OP, prévisions, WMS." },
          { title: "Ingénieur logistique", employer: "Distrib", location: "Lille", period: "2001 – 2005", description: "Flux, approvisionnement." },
        ],
        skills: ["Supply chain", "Logistique", "S&OP", "Transport", "Achats", "Approvisionnement", "WMS", "SAP", "Lean"],
      };
      const jobOffer: JobOfferDetails = {
        title: "Directeur Supply Chain H/F",
        content: "Exp. 15 ans min.",
        location: "Lille - 59",
        contractType: "cdi",
        remoteWork: "on_site",
        salary: { min: 70_000, max: 90_000 },
        skills: ["Gestion de la chaîne d'approvisionnement"],
        requiredExperienceYears: 15,
      };
      const searchCriteria: SearchCriteria = { targetRole: "Directeur supply chain", locations: ["Lille"], contractTypes: ["cdi"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [], minSalary: 95_000 };

      const result = scoreMatch({ cv: supplyChainCv, jobOffer, searchCriteria, today: new Date("2026-10-12") });

      expect(result.breakdown.skills).toEqual({ status: "match", covered: ["Gestion de la chaîne d'approvisionnement"], missing: [] });
      // Skills 40 + seniority 20 + location 15 + salary partial 5 + contract type 15 (was 55 with skills a mismatch).
      expect(result.score).toBe(95);
    });

    it("leaves out a skill's qualifiers and reads its words in any order: « Fluent English », « Internal tools »", () => {
      expect(coverage("Fluent English", "Anglais")).toBe("match");
      expect(coverage("Solide expérience du contrôle de gestion", "Contrôle de gestion")).toBe("match");
      expect(coverage("Internal tools", "Outils internes")).toBe("match");
      expect(coverage("Dashboards and data", "Tableaux de bord et données")).toBe("match");
    });

    it("reads a language the CV lists as a skill it shows (#1188)", () => {
      const withEnglish: CvContent = { ...cv, headline: "", summary: "", experience: [], skills: [], languages: [{ name: "Anglais", level: "courant" }] };
      expect(scoreMatch({ cv: withEnglish, jobOffer: { ...offer, skills: ["Fluent English"] } }).breakdown.skills.status).toBe("match");
    });

    it("covers a skill an AI read as a description when one field of the CV holds two thirds of its words (#1188)", () => {
      expect(coverage("Leading fast-growing teams", "Direction d'une équipe en forte croissance")).toBe("match");
      expect(coverage("Scaling processes and systems", "Industrialisation des processus")).toBe("match");
      // One word in three is not enough, nor are words spread over two fields.
      expect(coverage("Scaling processes and systems", "Processus qualité")).toBe("mismatch");
      const spread = { ...cv, headline: "", summary: "", experience: [], skills: ["Industrialisation", "Processus"] };
      expect(scoreMatch({ cv: spread, jobOffer: { ...offer, skills: ["Scaling processes and systems"] } }).breakdown.skills.status).toBe("mismatch");
    });

    describe("an English Job Offer whose skills an AI read in its language, against a French CV that fits it (#1188)", () => {
      // Invented: a Head of BU / Professional Services, and a Head of Solution Operations posting, both fictional.
      const headOfBu: CvContent = {
        fullName: "Camille Exemple",
        headline: "Head of BU / Professional Services",
        email: "camille@example.org",
        phone: "",
        location: "Paris",
        summary: "Direction d'une business unit de services professionnels en forte croissance : delivery, staffing, industrialisation des processus et des outils internes.",
        experience: [
          {
            title: "Head of BU Professional Services",
            employer: "Conseil Fictif",
            location: "Paris",
            period: "2018 – aujourd'hui",
            description:
              "Direction de 120 consultants, pilotage de la capacité et du staffing, tableaux de bord et données de pilotage, automatisation des workflows avec des agents IA et des LLM, relation avec les comités de direction (C-level).",
          },
          {
            title: "Directeur des opérations",
            employer: "Services Fictifs",
            location: "Paris",
            period: "2010 – 2018",
            description: "Industrialisation des processus et des systèmes, RevOps, réussite client, initiatives transverses avec les parties prenantes.",
          },
        ],
        education: [],
        skills: ["Management d'équipe", "Opérations", "Delivery", "IA générative"],
        languages: [{ name: "Anglais", level: "courant" }],
      };
      // As the AI reads them (#1133): in the offer's language, a few words each. Neither years, nor salary, nor a
      // criterion the Search Criteria name: the skills are all the Match Score compares, as on the Beta (2026-11-27).
      const solutionOperations: JobOfferDetails = {
        title: "Head of Solution Operations",
        content: "Fictional AI company. You will build and scale the operations of our solutions team.",
        location: "Paris (Hybrid)",
        skills: [
          "Leading fast-growing teams",
          "Scaling processes and systems",
          "Capacity planning and staffing",
          "Cross-functional initiatives",
          "Stakeholder management",
          "Operations / RevOps",
          "Internal tools",
          "AI automations and workflows",
          "Agents and LLMs",
          "Dashboards and data",
          "Customer success",
          "C-level exposure",
          "Fluent English",
        ],
      };
      const noPreference: SearchCriteria = { targetRole: "Head of Operations", locations: [], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

      it("scores it as a fit, where every skill was missing and the score 0 / 100", () => {
        const { score, breakdown } = scoreMatch({ cv: headOfBu, jobOffer: solutionOperations, searchCriteria: noPreference, today: new Date("2026-11-27") });
        expect(breakdown.skills.covered).toEqual(expect.arrayContaining(["Leading fast-growing teams", "Internal tools", "Customer success", "C-level exposure", "Fluent English"]));
        expect(breakdown.skills.missing.length).toBeLessThanOrEqual(3);
        expect(score).toBeGreaterThanOrEqual(75);
      });

      it("still scores a CV that does not fit it low", () => {
        // The Directrice financière's CV: none of these skills.
        const { score } = scoreMatch({ cv, jobOffer: solutionOperations, searchCriteria: noPreference, today: new Date("2026-11-27") });
        expect(score).toBeLessThanOrEqual(15);
      });
    });
    describe("a Directeur de Programme IT posting whose requirements a Head of BU's CV meets in other words (#1210)", () => {
      const today = new Date("2026-12-02");
      const scored = (jobOffer: JobOfferDetails, against: CvContent = HEAD_OF_BU_CV) =>
        scoreMatch({ cv: against, jobOffer, searchCriteria: PROGRAMME_DIRECTOR_SEARCH, today });

      it("keeps the years an AI read from a capture of the whole pane: such a Job Offer is read again once captured anew", () => {
        // Captured before #1210, the Beta scored it 39: 4 skills in 11, and 0 / 20 for the employer's 30 years.
        const { breakdown } = scored(PROGRAMME_DIRECTOR_AS_CAPTURED);
        expect(breakdown.seniority).toEqual({ status: "mismatch", cvYears: 19, requiredYears: 30 });
      });

      it("covers each requirement the CV meets in its own words: budget, risks, stakeholders, suppliers, strategy, digital", () => {
        const { score, breakdown } = scored(PROGRAMME_DIRECTOR);
        expect(breakdown.skills.missing).toEqual([]);
        expect(breakdown.skills.covered).toEqual(
          expect.arrayContaining([
            "Gestion des budgets",
            "Gestion des risques",
            "Coordination de parties prenantes",
            "Coordination de prestataires / intégrateurs",
            "Vision stratégique",
            "Transformation numérique",
          ]),
        );
        // Skills 40 / 40 and location 15 / 15; the experience is not specified, so it does not count.
        expect(breakdown.seniority).toEqual({ status: "unknown", cvYears: 19 });
        expect(score).toBe(100);
      });

      it("says a plus the CV does not show without counting it against it", () => {
        const { breakdown } = scored(PROGRAMME_DIRECTOR);
        expect(breakdown.skills.optional).toEqual(["Secteur pharmaceutique (un plus)"]);
        expect(breakdown.skills.missing).not.toContain("Secteur pharmaceutique (un plus)");
        expect(criterionPoints(breakdown, "skills")).toEqual({ earned: 40, possible: 40 });
      });

      it("counts a plus the CV shows among the skills it covers", () => {
        const pharma = { ...HEAD_OF_BU_CV, skills: [...HEAD_OF_BU_CV.skills, "Secteur pharmaceutique"] };
        const { breakdown } = scored(PROGRAMME_DIRECTOR, pharma);
        expect(breakdown.skills.covered).toContain("Secteur pharmaceutique (un plus)");
        expect(breakdown.skills.optional).toBeUndefined();
      });

      it.each([
        ["SAP (un plus)"],
        ["Allemand apprécié"],
        ["Une connaissance de Python serait un atout"],
        ["Nice to have: Kubernetes"],
        ["Terraform is a plus"],
        ["Expérience dans la pharma, pas indispensable"],
      ])("reads %s as a plus", (skill) => {
        const { breakdown } = scored({ ...PROGRAMME_DIRECTOR, skills: ["Gouvernance", skill] });
        expect(breakdown.skills).toMatchObject({ status: "match", covered: ["Gouvernance"], missing: [], optional: [skill] });
      });

      it("never reads the employer's own years, in its text, as the years asked of the Candidate", () => {
        const withoutYears = { ...PROGRAMME_DIRECTOR_AS_CAPTURED, requiredExperienceYears: undefined };
        expect(scored(withoutYears).breakdown.seniority).toEqual({ status: "unknown", cvYears: 19 });
        // Years a posting asks for are still read from its text.
        const asked = { ...PROGRAMME_DIRECTOR, content: `${PROGRAMME_DIRECTOR_DESCRIPTION}\n15 ans d'expérience minimum.\n${LINKEDIN_SURROUNDINGS}` };
        expect(scored(asked).breakdown.seniority).toEqual({ status: "match", cvYears: 19, requiredYears: 15 });
      });

      it("still scores a CV that does not fit it low: a finance director's, a chef's", () => {
        expect(scored(PROGRAMME_DIRECTOR, cv).breakdown.skills.covered.length).toBeLessThanOrEqual(1);
        const chef: CvContent = {
          ...cv,
          headline: "Chef de cuisine",
          summary: "Cuisine gastronomique et gestion des stocks.",
          experience: [{ title: "Chef de cuisine", employer: "Restaurant Fictif", location: "Lyon", period: "2010 – 2024", description: "Gestion d'une brigade de 12 cuisiniers, achats auprès des producteurs locaux, menus de saison." }],
          skills: ["Cuisine", "HACCP"],
        };
        const { score, breakdown } = scoreMatch({ cv: chef, jobOffer: PROGRAMME_DIRECTOR, today });
        expect(breakdown.skills.covered).toEqual([]);
        expect(score).toBe(0);
      });

      it("does not cover an action alone, nor an object only another field names", () => {
        expect(coverage("Gestion des budgets", "Gestion des stocks")).toBe("mismatch");
        expect(coverage("Coordination de prestataires", "Coordination des équipes")).toBe("mismatch");
        const spread = { ...cv, headline: "", summary: "", experience: [], skills: ["Pilotage", "Budget"] };
        expect(scoreMatch({ cv: spread, jobOffer: { ...offer, skills: ["Gestion des budgets"] } }).breakdown.skills.status).toBe("mismatch");
      });

      it.each([
        ["Gestion des budgets", "Pilotage budgétaire"],
        ["Budget management", "Suivi du budget"],
        ["Gestion des risques", "Risk management"],
        ["Risk management", "Pilotage des risques"],
        ["Coordination de prestataires / intégrateurs", "Gestion des fournisseurs et partenaires"],
        ["Stakeholder management", "Animation des COPIL"],
        ["Vision stratégique", "Définition de la stratégie"],
        ["Transformation numérique", "Digitalisation des processus"],
      ])("covers %s with a CV that says %s", (offerSkill, cvSkill) => {
        expect(coverage(offerSkill, cvSkill)).toBe("match");
      });
    });
  });

  describe("seniority", () => {
    const today = new Date("2026-10-06");
    const career: CvContent = {
      ...cv,
      experience: [
        { title: "Directrice financière", employer: "Groupe Exemple Maison", location: "Lyon", period: "2015 – aujourd'hui", description: "" },
        { title: "Contrôleuse de gestion", employer: "Exemple Automobile", location: "Paris", period: "sept. 1998 - 2015", description: "" },
      ],
    };

    it("compares the years of experience on the CV with those the Job Offer asks for", () => {
      expect(scoreMatch({ cv: career, jobOffer: { ...offer, requiredExperienceYears: 15 }, today }).breakdown.seniority).toEqual({
        status: "match",
        cvYears: 28,
        requiredYears: 15,
      });
      expect(scoreMatch({ cv: career, jobOffer: { ...offer, requiredExperienceYears: 32 }, today }).breakdown.seniority.status).toBe("partial");
      expect(scoreMatch({ cv: career, jobOffer: { ...offer, requiredExperienceYears: 40 }, today }).breakdown.seniority.status).toBe("mismatch");
    });

    it("reads the years asked for from the posting's text when they are not given", () => {
      const jobOffer = { ...offer, content: "Profil : 10 ans d'expérience minimum en direction financière." };
      expect(scoreMatch({ cv: career, jobOffer, today }).breakdown.seniority).toEqual({ status: "match", cvYears: 28, requiredYears: 10 });
      const english = { ...offer, content: "You have 12+ years of experience in finance." };
      expect(scoreMatch({ cv: career, jobOffer: english, today }).breakdown.seniority.requiredYears).toBe(12);
    });

    it("reads the years asked for from a posting whose apostrophe came as an entity escaped once more", () => {
      const jobOffer = { ...offer, content: htmlToText("<p>Profil : 5 ans d&amp;rsquo;expérience minimum.</p>") };
      expect(scoreMatch({ cv: career, jobOffer, today }).breakdown.seniority.requiredYears).toBe(5);
    });

    it("counts a current job written 'Depuis 2015' or 'Since 2015' up to today", () => {
      for (const period of ["Depuis 2015", "depuis sept. 2015", "Since 2015"]) {
        const current = { ...cv, experience: [{ ...career.experience[0]!, period }] };
        expect(scoreMatch({ cv: current, jobOffer: { ...offer, requiredExperienceYears: 5 }, today }).breakdown.seniority).toEqual({
          status: "match",
          cvYears: 11,
          requiredYears: 5,
        });
      }
    });

    it("is unknown when the Job Offer does not say, or the CV has no dated experience", () => {
      expect(scoreMatch({ cv: career, jobOffer: offer, today }).breakdown.seniority).toEqual({ status: "unknown", cvYears: 28 });
      const undated = { ...career, experience: [{ ...career.experience[0]!, period: "" }] };
      expect(scoreMatch({ cv: undated, jobOffer: { ...offer, requiredExperienceYears: 10 }, today }).breakdown.seniority).toEqual({
        status: "unknown",
        requiredYears: 10,
      });
    });
  });

  describe("location", () => {
    const criteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

    it("matches when the Job Offer is where the Search Criteria want to work", () => {
      expect(scoreMatch({ cv, searchCriteria: criteria, jobOffer: { ...offer, location: "Lyon 3e (69)" } }).breakdown.location).toEqual({
        status: "match",
        offer: "Lyon 3e (69)",
        wanted: ["Lyon"],
      });
      expect(scoreMatch({ cv, searchCriteria: criteria, jobOffer: { ...offer, location: "Paris" } }).breakdown.location.status).toBe("mismatch");
    });

    it("matches a Job Offer near any one of several locations (ADR-0025)", () => {
      const twoRegions: SearchCriteria = { ...criteria, locations: ["Lyon", "Bordeaux"] };
      expect(scoreMatch({ cv, searchCriteria: twoRegions, jobOffer: { ...offer, location: "Bordeaux (33)" } }).breakdown.location).toEqual({
        status: "match",
        offer: "Bordeaux (33)",
        wanted: ["Lyon", "Bordeaux"],
      });
      expect(scoreMatch({ cv, searchCriteria: twoRegions, jobOffer: { ...offer, location: "Lille" } }).breakdown.location.status).toBe("mismatch");
    });

    it("matches a fully remote Job Offer wherever it is based", () => {
      const jobOffer = { ...offer, location: "Paris", remoteWork: "full_remote" as const };
      expect(scoreMatch({ cv, searchCriteria: criteria, jobOffer }).breakdown.location.status).toBe("match");
    });

    it("matches a fully remote Job Offer that states no location (#1354)", () => {
      const jobOffer = { ...offer, location: undefined, remoteWork: "full_remote" as const };
      expect(scoreMatch({ cv, searchCriteria: criteria, jobOffer }).breakdown.location).toEqual({ status: "match", wanted: ["Lyon"] });
    });

    it("uses the CV's location for a Guest without Search Criteria, and is unknown when the Job Offer gives none", () => {
      expect(scoreMatch({ cv, jobOffer: { ...offer, location: "Villeurbanne, Lyon" } }).breakdown.location).toEqual({
        status: "match",
        offer: "Villeurbanne, Lyon",
        wanted: ["Lyon"],
      });
      expect(scoreMatch({ cv, searchCriteria: criteria, jobOffer: offer }).breakdown.location).toEqual({ status: "unknown", wanted: ["Lyon"] });
    });

    describe("by geography, when both are French places (#1354)", () => {
      const wanting = (...locations: string[]): SearchCriteria => ({ ...criteria, locations });
      const statusOf = (location: string, searchCriteria: SearchCriteria) => scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, location } }).breakdown.location.status;

      it("matches a commune in the région wanted", () => {
        expect(statusOf("Antony (92)", wanting("Île-de-France"))).toBe("match");
        // A commune's INSEE code written as its postcode, as some sites state it.
        expect(statusOf("Antony (92002)", wanting("Île-de-France", "Paris (75)", "Lille (59)"))).toBe("match");
      });

      it("does not match a commune outside the only département wanted", () => {
        expect(statusOf("Antony (92)", wanting("Paris (75)"))).toBe("mismatch");
      });

      it("matches a commune in the département wanted, its arrondissement left out", () => {
        expect(statusOf("Lyon 3e", wanting("Rhône"))).toBe("match");
        expect(statusOf("Nanterre", wanting("Hauts-de-Seine"))).toBe("match");
      });

      it("matches the same commune, whatever its département is written as", () => {
        expect(statusOf("Écully (69130)", wanting("Écully (69)"))).toBe("match");
      });

      it("matches any French place when France is wanted, never a foreign one", () => {
        expect(statusOf("Brest (29)", wanting("France"))).toBe("match");
        expect(statusOf("Hauts-de-France", wanting("France"))).toBe("match");
        expect(statusOf("Genève", wanting("France"))).toBe("mismatch");
      });

      it("does not match a foreign place with a French région", () => {
        expect(statusOf("Genève", wanting("Île-de-France"))).toBe("mismatch");
        // A French city's homonym abroad (#1365).
        expect(statusOf("Paris, US", wanting("Île-de-France"))).toBe("mismatch");
        expect(statusOf("Paris, Texas", wanting("Île-de-France"))).toBe("mismatch");
      });

      it("compares a commune without a known département as text", () => {
        expect(statusOf("Antony", wanting("Île-de-France"))).toBe("mismatch");
        expect(statusOf("Antony", wanting("Antony (92)"))).toBe("match");
      });

      it("matches a fully remote Job Offer based elsewhere", () => {
        expect(scoreMatch({ cv, searchCriteria: wanting("Rhône"), jobOffer: { ...offer, location: "Genève", remoteWork: "full_remote" } }).breakdown.location.status).toBe("match");
      });
    });
  });

  describe("salary", () => {
    const criteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], minSalary: 100_000, contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    const salaryOf = (salary: JobOfferDetails["salary"], searchCriteria: SearchCriteria = criteria) =>
      scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, salary } }).breakdown.salary;

    it("matches when the Job Offer can pay the minimum salary of the Search Criteria", () => {
      expect(salaryOf({ min: 90_000, max: 110_000 })).toEqual({ status: "match", offer: { min: 90_000, max: 110_000 }, wanted: 100_000 });
      expect(salaryOf({ min: 120_000 }).status).toBe("match");
    });

    it("is partial when the Job Offer pays up to 10% less, and a mismatch below", () => {
      expect(salaryOf({ max: 92_000 }).status).toBe("partial");
      expect(salaryOf({ min: 70_000, max: 85_000 }).status).toBe("mismatch");
    });

    it("is unknown when the Job Offer gives no salary or the Search Criteria no minimum", () => {
      expect(salaryOf(undefined)).toEqual({ status: "unknown", wanted: 100_000 });
      expect(salaryOf({ max: 90_000 }, { ...criteria, minSalary: undefined })).toEqual({ status: "unknown", offer: { max: 90_000 } });
    });
  });

  it("compares the Job Offer's contract type with the one the Search Criteria want", () => {
    const searchCriteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    expect(scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, contractType: "cdi" } }).breakdown.contractType).toEqual({
      status: "match",
      offer: "cdi",
      wanted: ["cdi"],
    });
    expect(scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, contractType: "cdd" } }).breakdown.contractType.status).toBe("mismatch");
    expect(scoreMatch({ cv, jobOffer: { ...offer, contractType: "cdd" } }).breakdown.contractType).toEqual({ status: "unknown", offer: "cdd" });
  });

  it("matches a contract type when the Job Offer's is any one of those wanted, and has no preference when none is (ADR-0025)", () => {
    const searchCriteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi", "freelance"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    expect(scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, contractType: "freelance" } }).breakdown.contractType).toEqual({
      status: "match",
      offer: "freelance",
      wanted: ["cdi", "freelance"],
    });
    expect(scoreMatch({ cv, searchCriteria, jobOffer: { ...offer, contractType: "cdd" } }).breakdown.contractType.status).toBe("mismatch");
    const noPreference = { ...searchCriteria, contractTypes: [] };
    expect(scoreMatch({ cv, searchCriteria: noPreference, jobOffer: { ...offer, contractType: "cdd" } }).breakdown.contractType).toEqual({
      status: "unknown",
      offer: "cdd",
    });
  });

  it("reads a wanted value kept from before ADR-0025 as a list of one", () => {
    expect(wantedValues({ status: "match", offer: "Lyon", wanted: "Lyon" })).toEqual(["Lyon"]);
    expect(wantedValues({ status: "match", offer: "cdi", wanted: ["cdi", "freelance"] })).toEqual(["cdi", "freelance"]);
    expect(wantedValues({ status: "unknown" })).toEqual([]);
  });

  describe("score", () => {
    const today = new Date("2026-10-06");
    const searchCriteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], minSalary: 100_000, contractTypes: ["cdi"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    const fullMatch: JobOfferDetails = {
      ...offer,
      skills: ["IFRS", "SAP"],
      requiredExperienceYears: 10,
      location: "Lyon",
      salary: { max: 120_000 },
      contractType: "cdi",
    };

    it("is 100 when every criterion matches", () => {
      expect(scoreMatch({ cv, searchCriteria, jobOffer: fullMatch, today }).score).toBe(100);
    });

    it("weighs skills 40, seniority 20, location 15, contract type 15 and salary 10, leaving out what is unknown", () => {
      // Skills 3 of 4 (30/40), seniority match (20/20), location mismatch (0/15),
      // salary unknown (left out), contract type match (15/15): 65 / 90 = 72.
      const jobOffer: JobOfferDetails = { ...fullMatch, skills: ["IFRS", "SAP", "Consolidation", "Power BI"], location: "Paris", salary: undefined };
      expect(scoreMatch({ cv, searchCriteria, jobOffer, today }).score).toBe(72);
      // Partial seniority and salary count for half: skills 40 + seniority 10 + location 15 + salary 5 + contract 0 = 70.
      const partial: JobOfferDetails = { ...fullMatch, requiredExperienceYears: 18, salary: { max: 95_000 }, contractType: "cdd" };
      expect(scoreMatch({ cv, searchCriteria, jobOffer: partial, today }).score).toBe(70);
    });

    it("is 0 when nothing can be compared", () => {
      const bare = { ...cv, location: "", experience: [] };
      expect(scoreMatch({ cv: bare, jobOffer: { title: "DAF", content: "" }, today }).score).toBe(0);
    });
  });

  describe("reliability (#94)", () => {
    const today = new Date("2026-10-06");
    const searchCriteria: SearchCriteria = { targetRole: "DAF", locations: ["Lyon"], minSalary: 100_000, contractTypes: ["cdi"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

    it("is not computable when no criterion is known, rather than a score of 0", () => {
      const matchScore = scoreMatch({ cv: { ...cv, location: "", experience: [] }, jobOffer: { title: "DAF", content: "" }, today });
      expect(matchScoreReliability(matchScore)).toBe("not_computable");
    });

    it("is partial when only seniority is known, so its 100 is not a confident one", () => {
      const matchScore = scoreMatch({ cv, searchCriteria, jobOffer: { title: "DAF", content: "10 ans d'expérience minimum." }, today });
      expect(matchScore.score).toBe(100);
      expect(matchScoreReliability(matchScore)).toBe("partial");
    });

    it("is reliable once the known criteria weigh half the score or more (skills and seniority)", () => {
      const jobOffer: JobOfferDetails = { ...offer, skills: ["IFRS"], requiredExperienceYears: 10 };
      expect(matchScoreReliability(scoreMatch({ cv, searchCriteria, jobOffer, today }))).toBe("reliable");
      const located: JobOfferDetails = { title: "DAF", content: "", location: "Lyon", contractType: "cdi", salary: { max: 120_000 } };
      expect(matchScoreReliability(scoreMatch({ cv, searchCriteria, jobOffer: located, today }))).toBe("partial");
    });
  });

  describe("the figure shown, and the order, of an incomplete score (#1376)", () => {
    const today = new Date("2026-10-06");
    const parisOnly: SearchCriteria = { targetRole: "DAF", locations: ["Île-de-France"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    // Only its place is comparable: no skills, no years, no contract, no salary, as on the Beta.
    const locatedOnly: JobOfferDetails = { title: "Responsable comptable", content: "Poste basé à Paris.", location: "Paris" };
    const undatedCv: CvContent = { ...cv, experience: [{ ...cv.experience[0]!, period: "" }] };

    it("shows no figure for a single known criterion that matches: its 100 is kept, never shown", () => {
      const matchScore = scoreMatch({ cv: undatedCv, searchCriteria: parisOnly, jobOffer: locatedOnly, today });
      expect(matchScore.breakdown.location.status).toBe("match");
      expect(matchScore.score).toBe(100);
      expect(matchScoreReliability(matchScore)).toBe("partial");
      expect(shownScore(matchScore)).toBeNull();
      expect(comparedCriteria(matchScore)).toBe(1);
      expect(comparedWhenIncomplete(matchScore)).toBe(1);
    });

    it("shows the figure of a reliable score, and of none that is not computable", () => {
      const reliable = scoreMatch({ cv, jobOffer: { ...offer, requiredExperienceYears: 10 }, today });
      expect(shownScore(reliable)).toBe(reliable.score);
      expect(comparedWhenIncomplete(reliable)).toBeNull();
      expect(shownScore(scoreMatch({ cv: { ...cv, location: "", experience: [] }, jobOffer: { title: "DAF", content: "" }, today }))).toBeNull();
    });

    it("sorts an incomplete score after every reliable one, whatever its figure, and before one not computable", () => {
      const incomplete = scoreMatch({ cv: undatedCv, searchCriteria: parisOnly, jobOffer: locatedOnly, today });
      const low = scoreMatch({ cv, jobOffer: { ...offer, skills: ["Power BI"], requiredExperienceYears: 30 }, today });
      const high = scoreMatch({ cv, jobOffer: { ...offer, skills: ["IFRS"], requiredExperienceYears: 10 }, today });
      const none = scoreMatch({ cv: { ...cv, location: "", experience: [] }, jobOffer: { title: "DAF", content: "" }, today });
      expect([low.score, high.score]).toEqual([0, 100]);
      expect([none, incomplete, low, high].sort(compareMatchScores)).toEqual([high, low, incomplete, none]);
    });
  });

  it("scores a Tailored CV like its Master CV, so a skill the Candidate confirmed for this Job Offer raises the score", () => {
    const jobOffer = { ...offer, skills: ["IFRS", "Power BI"] };
    const tailoredCv: CvContent = { ...cv, skills: [...cv.skills, "Power BI"] };

    const master = scoreMatch({ cv, jobOffer });
    const tailored = scoreMatch({ cv: tailoredCv, jobOffer });

    expect(master).toMatchObject({ score: 50, breakdown: { skills: { covered: ["IFRS"], missing: ["Power BI"] } } });
    expect(tailored).toMatchObject({ score: 100, breakdown: { skills: { status: "match", covered: ["IFRS", "Power BI"], missing: [] } } });
  });
});

describe("each criterion's points, as the Match Score's detail draws them in bars", () => {
  const breakdown: MatchScore["breakdown"] = {
    skills: { status: "partial", covered: ["IFRS", "SAP"], missing: ["Power BI"] },
    seniority: { status: "match", cvYears: 25, requiredYears: 15 },
    location: { status: "partial", offer: "Lyon" },
    salary: { status: "unknown" },
    contractType: { status: "mismatch", offer: "freelance", wanted: ["cdi"] },
  };

  it("are what the CV earns out of what the criterion weighs, rounded to whole points", () => {
    expect(criterionPoints(breakdown, "skills")).toEqual({ earned: 27, possible: 40 });
    expect(criterionPoints(breakdown, "seniority")).toEqual({ earned: 20, possible: 20 });
    expect(criterionPoints(breakdown, "location")).toEqual({ earned: 8, possible: 15 });
    expect(criterionPoints(breakdown, "contractType")).toEqual({ earned: 0, possible: 15 });
  });

  it("are none for a criterion that could not be compared", () => {
    expect(criterionPoints(breakdown, "salary")).toBeUndefined();
  });
});

describe("reading the years of experience a posting's text asks for (#1358)", () => {
  const today = new Date("2026-10-06");
  const asked = (content: string) => scoreMatch({ cv, jobOffer: { ...offer, content }, today }).breakdown.seniority.requiredYears;

  it.each([
    ["Vous justifiez de 5 années d'expérience en contrôle de gestion.", 5],
    ["Expérience de 5 ans minimum sur un poste similaire.", 5],
    ["Vous avez une expérience significative (5 ans) en audit.", 5],
    ["You bring 5+ years of hands-on experience with treasury.", 5],
    ["3 ans d'expériences minimum en contrôle de gestion.", 3],
    ["5 years of experiences in treasury.", 5],
    ["Expériences de 4 ans minimum en audit.", 4],
  ])("reads « %s » as %i years", (content, years) => {
    expect(asked(content)).toBe(years);
  });

  it.each(["Vous avez de 5 à 8 ans d'expérience en finance.", "Expérience de 5 à 8 ans en trésorerie.", "5-8 years of experience in finance.", "Entre 5 et 8 ans d'expérience."])(
    "reads a range « %s » as its lower end",
    (content) => {
      expect(asked(content)).toBe(5);
    },
  );

  it("reads the years after a diploma, not the diploma's own number", () => {
    expect(asked("Bac+5, 3 ans d'expérience en contrôle de gestion.")).toBe(3);
  });

  it("reads no years from a number in another sentence than the experience", () => {
    expect(asked("Une expérience en audit est appréciée. Mission de 2 ans renouvelable.")).toBeUndefined();
  });

  it("still reads no years from an employer's own age", () => {
    expect(asked("Une société forte de plus de 30 ans d'expérience recrute.")).toBeUndefined();
  });
});
