import { describe, expect, it } from "vitest";
import { MatchPattern } from "wxt/utils/match-patterns";
import { isKnownPostingPage, JOB_SITES, pageTitleJobTitle, readJobPage, type PageSnapshot } from "./job-page";

/** A page as the content script sees it. */
function page(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: "https://careers.example-industrie.fr/postes/daf",
    title: "Nos offres – Example Industrie",
    heading: "Directeur administratif et financier H/F",
    structuredData: [],
    text: "Directeur administratif et financier H/F\nRattaché au DG, vous pilotez la finance.",
    ...overrides,
  };
}

const jobPosting = {
  "@context": "https://schema.org/",
  "@type": "JobPosting",
  title: "Directeur administratif et financier H/F",
  description: "<p>Rattaché au <b>Directeur général</b>, vous pilotez la finance du groupe.</p><ul><li>IFRS</li><li>Consolidation</li></ul><p>15 ans d&#39;expérience &amp; plus.</p>",
  datePosted: "2026-09-30",
  hiringOrganization: { "@type": "Organization", name: "Groupe Seb" },
  jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Écully", postalCode: "69130", addressCountry: "FR" } },
  employmentType: "FULL_TIME",
  baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 110000, maxValue: "130000", unitText: "YEAR" } },
  skills: "IFRS, Consolidation",
  experienceRequirements: { "@type": "OccupationalExperienceRequirements", monthsOfExperience: 180 },
};

describe("reading a job page", () => {
  it("detects a page that publishes a schema.org JobPosting and captures the posting it describes", () => {
    const read = readJobPage(page({ structuredData: [JSON.stringify(jobPosting)], siteName: "Example Industrie" }));

    expect(read.detected).toBe(true);
    expect(read.jobOffer).toEqual({
      source: { url: "https://careers.example-industrie.fr/postes/daf", name: "Example Industrie" },
      title: "Directeur administratif et financier H/F",
      content: "Rattaché au Directeur général, vous pilotez la finance du groupe.\n- IFRS\n- Consolidation\n15 ans d'expérience & plus.",
      employer: "Groupe Seb",
      location: "Écully",
      salary: { min: 110000, max: 130000 },
      skills: ["IFRS", "Consolidation"],
      requiredExperienceYears: 15,
    });
  });

  it("reads a description whose HTML is escaped, alone or inside a real element, into the same lines, with no tag (#1353)", () => {
    const html = "<p>Exemple Industrie recrute.</p><br /><p><b>Finalité du poste : </b></p><ul><li>IFRS</li><li>Budget &lt; 2 M€</li></ul>";
    const escaped = html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const content = (description: string) => readJobPage(page({ structuredData: [JSON.stringify({ ...jobPosting, description })] })).jobOffer?.content;
    const lines = "Exemple Industrie recrute.\nFinalité du poste :\n- IFRS\n- Budget < 2 M€";

    expect(content(html)).toBe(lines);
    expect(content(escaped)).toBe(lines);
    expect(content(`<div>${escaped}</div>`)).toBe(lines);
  });

  it("keeps a description that only speaks of angle brackets as it is", () => {
    for (const text of ["Salaire < 50 k€, C++ apprécié", "Si a&lt;b et c&gt;d, x <= y"]) {
      expect(readJobPage(page({ structuredData: [JSON.stringify({ ...jobPosting, description: `<p>${text}</p>` })] })).jobOffer?.content).toBe(
        text.replace("&lt;", "<").replace("&gt;", ">"),
      );
    }
  });

  it("keeps a link or an address between angle brackets in a description that also holds escaped HTML", () => {
    const description =
      "<p>Candidature : Service RH &lt;rh@exemple.example&gt; ou &lt;https://carrieres.exemple.example/offres/42&gt;</p>" +
      "<p>Extrait : &lt;b&gt;Vous pilotez le budget.&lt;/b&gt;</p>";
    const content = readJobPage(page({ structuredData: [JSON.stringify({ ...jobPosting, description })] })).jobOffer?.content;

    expect(content).toBe("Candidature : Service RH <rh@exemple.example> ou <https://carrieres.exemple.example/offres/42>\nExtrait : Vous pilotez le budget.");
  });

  it("finds the JobPosting inside a list or an @graph, and reads remote work, a monthly salary and the contract type", () => {
    const posting = {
      ...jobPosting,
      "@type": ["JobPosting"],
      jobLocation: undefined,
      jobLocationType: "TELECOMMUTE",
      employmentType: ["CONTRACTOR"],
      hiringOrganization: "Groupe Seb",
      baseSalary: { currency: "EUR", value: { value: 5000, unitText: "MONTH" } },
      skills: [{ "@type": "DefinedTerm", name: "SAP" }, "IFRS"],
    };
    const read = readJobPage(page({ structuredData: [JSON.stringify([{ "@type": "Organization", name: "Seb" }, { "@graph": [posting] }])] }));

    expect(read.detected).toBe(true);
    expect(read.jobOffer).toMatchObject({
      employer: "Groupe Seb",
      remoteWork: "full_remote",
      contractType: "freelance",
      salary: { min: 60000, max: 60000 },
      skills: ["SAP", "IFRS"],
    });
    expect(read.jobOffer).not.toHaveProperty("location");
  });

  it("does not take a list of postings for one Job Offer, nor trip over broken structured data", () => {
    const read = readJobPage(
      page({
        structuredData: ["{ not json", JSON.stringify([jobPosting, { ...jobPosting, title: "Contrôleur de gestion" }])],
      }),
    );

    expect(read.detected).toBe(false);
    // Captured by hand, the page is taken as it reads.
    expect(read.jobOffer).toEqual({
      source: { url: "https://careers.example-industrie.fr/postes/daf" },
      title: "Directeur administratif et financier H/F",
      content: "Directeur administratif et financier H/F\nRattaché au DG, vous pilotez la finance.",
    });
  });

  it.each([
    "https://www.linkedin.com/jobs/view/4012345678/",
    // LinkedIn's search view and its collections, with the posting open in the detail pane.
    "https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=operations&geoId=105015875",
    "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678",
    // Its search view's address since 2026 (#1210).
    "https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678&keywords=directeur%20programme",
    "https://fr.indeed.com/viewjob?jk=0123abcd",
    "https://uk.indeed.com/viewjob?jk=0123abcd",
    "https://www.indeed.co.uk/viewjob?jk=0123abcd",
    "https://de.indeed.com/viewjob?jk=0123abcd",
    "https://www.glassdoor.fr/job-listing/daf-groupe-seb-JV_IC2908_KO0,3_KE4,14.htm?jl=1009876543",
    "https://www.glassdoor.co.uk/job-listing/finance-director-acme-JV_IC2671300_KO0,16_KE17,21.htm?jl=1009876543",
    "https://www.glassdoor.de/job-listing/cfo-acme-JV_IC4990924_KO0,3_KE4,8.htm?jl=1009876543",
    "https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-h-f_ecully",
    "https://www.apec.fr/candidat/recherche-emploi.html/emploi/detail-offre/176543210W",
    "https://candidat.francetravail.fr/offres/recherche/detail/123ABCD",
    "https://www.hellowork.com/fr-fr/emplois/45678901.html",
    "https://www.cadremploi.fr/emploi/detail_offre?offreId=123456",
    "https://jobs.lever.co/example/0f4e5c9a-1b2c-4d3e-8f9a-0b1c2d3e4f5a",
    "https://job-boards.greenhouse.io/example/jobs/4567890",
    "https://example.teamtailor.com/jobs/1234567-directeur-financier",
    "https://jobs.smartrecruiters.com/Example/743999912345678-daf",
    "https://example.wd3.myworkdayjobs.com/fr-FR/careers/job/Lyon/DAF_R-01234",
    "https://apply.workable.com/example/j/1A2B3C4D5E/",
    "https://iledefrance.gestmax.fr/16624/1/un-chef-ou-une-cheffe-de-produit-data-et-pilotage?backlink=search",
  ])("detects a job posting on a major job board or career site without structured data: %s", (url) => {
    expect(readJobPage(page({ url })).detected).toBe(true);
    // ...where the extension watches for postings, to show the badge.
    expect(JOB_SITES.some((pattern) => new MatchPattern(pattern).includes(url))).toBe(true);
  });

  it("reads a gestmax.fr posting, in its iframe on the employer's site, from its heading and text (#187)", () => {
    const url = "https://iledefrance.gestmax.fr/16624/1/un-chef-ou-une-cheffe-de-produit-data-et-pilotage?backlink=search";
    const read = readJobPage(
      page({
        url,
        title: "Région Île-de-France - Offres d'emploi",
        heading: "Un Chef ou une Cheffe de produit Data et Pilotage",
        text: "Un Chef ou une Cheffe de produit Data et Pilotage\nAu sein du pôle Données, vous pilotez les produits data de la Région.",
      }),
    );

    expect(isKnownPostingPage(url)).toBe(true);
    expect(read.detected).toBe(true);
    expect(read.jobOffer).toMatchObject({ source: { url }, title: "Un Chef ou une Cheffe de produit Data et Pilotage" });
    // gestmax.fr's search and home pages are not postings.
    for (const other of ["https://iledefrance.gestmax.fr/search", "https://iledefrance.gestmax.fr/"]) {
      expect(isKnownPostingPage(other), other).toBe(false);
    }
  });

  it("recognises a posting by its address only where the extension watches for postings", () => {
    // Indeed's and Glassdoor's address patterns, on a domain outside JOB_SITES: the badge could never show there.
    for (const url of ["https://www.indeed.example/viewjob?jk=0123abcd", "https://www.glassdoor.example/job-listing/daf-JV_KO0,3.htm"]) {
      expect(JOB_SITES.some((pattern) => new MatchPattern(pattern).includes(url))).toBe(false);
      expect(readJobPage(page({ url })).detected, url).toBe(false);
    }
  });

  it.each(["https://www.linkedin.com/feed/", "https://www.linkedin.com/jobs/search/?keywords=operations", "https://fr.indeed.com/jobs?q=daf&l=Lyon", "https://www.lemonde.fr/economie/"])(
    "does not detect a job posting on a page that is not one: %s",
    (url) => {
      expect(readJobPage(page({ url })).detected).toBe(false);
    },
  );

  it("captures a page by hand from its title when it has no heading, and sends no abnormally long text (#1303)", () => {
    const read = readJobPage(page({ heading: "", title: "  DAF – Lyon  ", text: "x".repeat(30_000) }));
    expect(read.jobOffer?.title).toBe("DAF – Lyon");
    expect(read.jobOffer?.content).toHaveLength(30_000);

    // More than one posting's text: nothing is sent, and the person is told no posting was told apart.
    const long = readJobPage(page({ heading: "", title: "DAF – Lyon", text: "x".repeat(150_000) }));
    expect(long.jobOffer).toBeNull();
    expect(long.noPostingIsolated).toBe(true);
  });

  it("takes from a page's title the job title alone: not LinkedIn's employer and name, nor a count of notifications (#1188)", () => {
    const linkedIn = page({ url: "https://www.linkedin.com/jobs/search/?currentJobId=4012345678", heading: "", title: "(3) Responsable des opérations solutions | Société Fictive | LinkedIn" });
    expect(readJobPage(linkedIn).jobOffer?.title).toBe("Responsable des opérations solutions");
    expect(pageTitleJobTitle("Head of Solution Operations | Fictional AI | LinkedIn")).toBe("Head of Solution Operations");
    // A site's own name, as its og:site_name gives it, or a job board's, ends the title; nothing else is cut.
    expect(pageTitleJobTitle("Chef de projet | Indeed.com")).toBe("Chef de projet");
    expect(pageTitleJobTitle("Contrôleur de gestion | Example Industrie", "Example Industrie")).toBe("Contrôleur de gestion");
    expect(pageTitleJobTitle("Senior Program Director – Delivery Management | Avanade Careers")).toBe("Senior Program Director – Delivery Management | Avanade Careers");
    expect(pageTitleJobTitle("DAF – Lyon")).toBe("DAF – Lyon");
  });

  it("has nothing to capture on an empty page", () => {
    expect(readJobPage(page({ heading: "", title: "", text: "  " })).jobOffer).toBeNull();
  });

  it.each(["reCAPTCHA", "recaptcha", "hCaptcha", "Just a moment...", "Un instant…", "Attention Required! | Cloudflare", "Security check", "Vérification de sécurité"])(
    "never takes a captcha's or a bot check's title for a posting's: %s",
    (title) => {
      // Neither as the heading nor as the page's title: a page that has only that has nothing to capture.
      expect(readJobPage(page({ heading: title, title: "Directeur administratif et financier H/F" })).jobOffer?.title).toBe("Directeur administratif et financier H/F");
      expect(readJobPage(page({ heading: "", title })).jobOffer).toBeNull();
      expect(readJobPage(page({ heading: title, title })).jobOffer).toBeNull();
    },
  );

  it("keeps a posting whose title merely mentions a check (« Responsable sécurité, vérification de conformité »)", () => {
    const title = "Responsable sécurité – vérification de conformité H/F";
    expect(readJobPage(page({ heading: title })).jobOffer?.title).toBe(title);
  });

  it("gives a posting opened in LinkedIn's search view the posting's own address", () => {
    const url = "https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=operations";
    expect(readJobPage(page({ url })).jobOffer?.source.url).toBe("https://www.linkedin.com/jobs/view/4012345678/");
    expect(readJobPage(page({ url: "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678" })).jobOffer?.source.url).toBe(
      "https://www.linkedin.com/jobs/view/4012345678/",
    );
    expect(readJobPage(page({ url: "https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678&keywords=programme" })).jobOffer?.source.url).toBe(
      "https://www.linkedin.com/jobs/view/4012345678/",
    );
    // Its own page keeps its address.
    expect(readJobPage(page({ url: "https://www.linkedin.com/jobs/view/4012345678/?refId=abc" })).jobOffer?.source.url).toBe(
      "https://www.linkedin.com/jobs/view/4012345678/?refId=abc",
    );
  });
});
