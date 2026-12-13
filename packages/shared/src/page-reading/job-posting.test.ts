import { describe, expect, it } from "vitest";
import { countJobPostings, jobPostingLocations, jobPostingValidThrough, listedPostingUrls, readJobPosting, repairedJsonLd, statedJobTitle } from "./job-posting";
import { isWithinPlace } from "../french-places";

const page = (posting: Record<string, unknown>) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "http://schema.org",
    "@type": "JobPosting",
    title: "Chef de Projet Corporate H/F",
    description: "<p>La Direction ISR recrute un chef de projet.</p>",
    ...posting,
  })}</script></head><body></body></html>`;

describe("reading a JobPosting's Posting date", () => {
  it("reads a French day/month/year datePosted, as groupecreditagricole.jobs states it", () => {
    expect(readJobPosting(page({ datePosted: "19/10/2026" }))?.postedAt).toEqual(new Date("2026-10-19T00:00:00Z"));
  });

  it("reads a datePosted written with a space before its time (#1358), as it reads one written with a T", () => {
    const withT = readJobPosting(page({ datePosted: "2026-12-01T09:30:00" }))?.postedAt;
    expect(withT).toBeDefined();
    expect(readJobPosting(page({ datePosted: "2026-12-01 09:30:00" }))?.postedAt).toEqual(withT);
    expect(readJobPosting(page({ datePosted: "2026-12-01 09:30:00+01:00" }))?.postedAt).toEqual(new Date("2026-12-01T08:30:00Z"));
  });
});

describe("reading a JobPosting's description", () => {
  const html =
    "<p>Exemple Industrie recrute un contrôleur de gestion.</p><br /><p><b>Finalité du poste : </b></p>" +
    "<ul><li>Piloter le budget</li><li>Animer les clôtures</li></ul>";
  const paragraphs = "Exemple Industrie recrute un contrôleur de gestion.\n\nFinalité du poste :\n\n• Piloter le budget\n• Animer les clôtures";

  it("gives the paragraphs of a description written in HTML", () => {
    expect(readJobPosting(page({ description: html }))?.content).toBe(paragraphs);
  });

  it("gives the same paragraphs, with no tag at all, when the description's HTML is escaped (#1353)", () => {
    const escaped = html.replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const content = readJobPosting(page({ description: escaped }))?.content;

    expect(content).toBe(paragraphs);
    expect(content).not.toMatch(/[<>]/);
  });

  it("keeps a description that speaks of « < » as it is", () => {
    expect(readJobPosting(page({ description: "Salaire < 50 k€ ; C++ apprécié" }))?.content).toBe("Salaire < 50 k€ ; C++ apprécié");
  });

  it("decodes named entities, even escaped once more, in the title and the description", () => {
    const posting = readJobPosting(page({ title: "Ing&eacute;nieur m&eacute;thodes", description: "<p>Ing&amp;eacute;nieur, 5 ans d&amp;rsquo;expérience.</p>" }));

    expect(posting?.title).toBe("Ingénieur méthodes");
    expect(posting?.content).toBe("Ingénieur, 5 ans d’expérience.");
  });
});

describe("reading a JobPosting's skills", () => {
  it("splits a plain list on commas and semicolons", () => {
    expect(readJobPosting(page({ skills: "SQL, Python; Power BI" }))?.skills).toEqual(["SQL", "Python", "Power BI"]);
  });

  it("reads skills written as an HTML list one per item, leaving out the prose around it", () => {
    // As groupecreditagricole.jobs states them: a list, then paragraphs on remote work and disability.
    const skills =
      "<ul><li>Leadership naturel et capacité à fédérer ;</li><li>Sens du résultat et de l'engagement ;</li>" +
      "<li>Adaptabilité et réactivité dans des environnements exigeants.</li></ul><p> </p>" +
      "<p>La majorité des postes est éligible au télétravail dans les conditions prévues par notre accord reposant sur le double volontariat " +
      "(collaborateur &amp; manager) et après une période d’intégration réussie, selon les modalités définies avec votre manager et votre équipe.</p>";

    expect(readJobPosting(page({ skills }))?.skills).toEqual([
      "Leadership naturel et capacité à fédérer",
      "Sens du résultat et de l'engagement",
      "Adaptabilité et réactivité dans des environnements exigeants",
    ]);
  });

  it("gives one skill per line of a string written on several lines, without its bullets", () => {
    expect(readJobPosting(page({ skills: "SQL\nPython, Power BI\n- Anglais courant\n• Excel avancé" }))?.skills).toEqual([
      "SQL",
      "Python",
      "Power BI",
      "Anglais courant",
      "Excel avancé",
    ]);
  });

  it("reads skills written as escaped HTML one per item, with no tag left", () => {
    const skills = "&lt;ul&gt;&lt;li&gt;Excel avanc&amp;eacute;&lt;/li&gt;&lt;li&gt;Anglais courant&lt;/li&gt;&lt;/ul&gt;";

    expect(readJobPosting(page({ skills }))?.skills).toEqual(["Excel avancé", "Anglais courant"]);
  });

  it("states no skills when none is short enough to be one", () => {
    expect(readJobPosting(page({ skills: `<p>${"Une longue phrase de présentation. ".repeat(10)}</p>` }))?.skills).toBeUndefined();
  });
});

describe("reading a JobPosting's salary (#1358)", () => {
  const salaryOf = (posting: Record<string, unknown>) => readJobPosting(page(posting))?.salary;
  const yearly = (value: Record<string, unknown>, currency = "EUR") => ({
    baseSalary: { "@type": "MonetaryAmount", currency, value: { "@type": "QuantitativeValue", unitText: "YEAR", ...value } },
  });

  it.each(["45.000", "45,000", "45 000", "45 000"])("reads « %s » as 45 000 € a year: the thousands separator is not a decimal point", (written) => {
    expect(salaryOf(yearly({ minValue: written, maxValue: "55000" }))).toEqual({ min: 45_000, max: 55_000 });
  });

  it("still reads a decimal comma as one", () => {
    expect(salaryOf(yearly({ value: "45,5" }))).toEqual({ min: 45_500, max: 45_500 });
  });

  it("reads a yearly amount under 1 000 as thousands of euros", () => {
    expect(salaryOf(yearly({ minValue: 45, maxValue: 55 }))).toEqual({ min: 45_000, max: 55_000 });
  });

  it("refuses a yearly amount that is no salary even in thousands of euros", () => {
    expect(salaryOf(yearly({ value: 3 }))).toBeUndefined();
  });

  it("reads « ANNUAL » as a year", () => {
    expect(salaryOf({ baseSalary: { currency: "EUR", value: { unitText: "ANNUAL", minValue: 40000, maxValue: 50000 } } })).toEqual({ min: 40_000, max: 50_000 });
  });

  it("reads « € » as the currency euro", () => {
    expect(salaryOf(yearly({ minValue: 40000, maxValue: 50000 }, "€"))).toEqual({ min: 40_000, max: 50_000 });
  });

  it("refuses a salary in another currency", () => {
    expect(salaryOf(yearly({ minValue: 40000, maxValue: 50000 }, "USD"))).toBeUndefined();
  });

  it("reads a baseSalary given as a list, its first salary in euros", () => {
    const baseSalary = [
      { currency: "USD", value: { unitText: "YEAR", value: 70000 } },
      { currency: "EUR", value: { unitText: "YEAR", minValue: 50000, maxValue: 60000 } },
    ];
    expect(salaryOf({ baseSalary })).toEqual({ min: 50_000, max: 60_000 });
  });

  it("reads a baseSalary given as a number, in the posting's salaryCurrency", () => {
    expect(salaryOf({ baseSalary: 48000, salaryCurrency: "EUR" })).toEqual({ min: 48_000, max: 48_000 });
    expect(salaryOf({ baseSalary: 48000, salaryCurrency: "GBP" })).toBeUndefined();
  });

  it("reads the estimatedSalary when the posting states no baseSalary", () => {
    const estimatedSalary = { "@type": "MonetaryAmountDistribution", currency: "EUR", duration: "P1Y", unitText: "YEAR", minValue: 42000, maxValue: 52000 };
    expect(salaryOf({ estimatedSalary })).toEqual({ min: 42_000, max: 52_000 });
    expect(salaryOf({ estimatedSalary: [{ currency: "EUR", value: { unitText: "YEAR", value: 47000 } }] })).toEqual({ min: 47_000, max: 47_000 });
  });

  it("prefers the baseSalary to the estimatedSalary", () => {
    expect(salaryOf({ ...yearly({ value: 50000 }), estimatedSalary: { currency: "EUR", value: { unitText: "YEAR", value: 30000 } } })).toEqual({ min: 50_000, max: 50_000 });
  });

  it("reads « 45000€ » and « 55 k€ »", () => {
    expect(salaryOf(yearly({ minValue: "45000€", maxValue: "55 k€" }))).toEqual({ min: 45_000, max: 55_000 });
    expect(salaryOf(yearly({ value: "52K €" }))).toEqual({ min: 52_000, max: 52_000 });
  });

  it("still reads a monthly salary as twelve months", () => {
    expect(salaryOf({ baseSalary: { currency: "EUR", value: { unitText: "MONTH", value: "3 500" } } })).toEqual({ min: 42_000, max: 42_000 });
  });

  it.each(["HOUR", "DAY", "WEEK"])("leaves out a salary per %s: a Job Offer's salary is a yearly one, and this is not it", (unitText) => {
    expect(salaryOf({ baseSalary: { currency: "EUR", value: { unitText, value: 450 } } })).toBeUndefined();
  });

  it("puts the lower end first when the posting gives them the wrong way round", () => {
    expect(salaryOf(yearly({ minValue: 60000, maxValue: 45000 }))).toEqual({ min: 45_000, max: 60_000 });
  });
});

describe("reading a JobPosting's contract type (#1358)", () => {
  const contractOf = (employmentType: unknown) => readJobPosting(page({ employmentType }))?.contractType;

  it("reads « Contrat à durée indéterminée » as a CDI", () => {
    expect(contractOf("Contrat à durée indéterminée")).toBe("cdi");
    expect(contractOf("CONTRAT A DUREE INDETERMINEE")).toBe("cdi");
  });

  it("reads « Contrat à durée déterminée » and TEMPORARY as a CDD", () => {
    expect(contractOf("Contrat à durée déterminée")).toBe("cdd");
    expect(contractOf("TEMPORARY")).toBe("cdd");
  });

  it.each(["INTERN", "Stage", "Alternance", "Contrat d'apprentissage"])("states no contract type for « %s »: none of the Candidate's contract types is one", (employmentType) => {
    expect(contractOf(employmentType)).toBeUndefined();
    // Not even when the posting also calls it temporary.
    expect(contractOf([employmentType, "TEMPORARY"])).toBeUndefined();
  });

  it("reads an employmentType given as a list", () => {
    expect(contractOf(["FULL_TIME", "Contrat à durée indéterminée"])).toBe("cdi");
    expect(contractOf(["FULL_TIME", "TEMPORARY"])).toBe("cdd");
  });

  it("still reads the contract types it read before", () => {
    expect(contractOf("CDI")).toBe("cdi");
    expect(contractOf("PERMANENT")).toBe("cdi");
    expect(contractOf("CDD")).toBe("cdd");
    expect(contractOf("CONTRACTOR")).toBe("freelance");
    expect(contractOf("Intérim")).toBe("interim");
    expect(contractOf("FULL_TIME")).toBeUndefined();
  });
});

describe("reading a JobPosting's years of experience (#1358)", () => {
  const yearsOf = (experienceRequirements: unknown) => readJobPosting(page({ experienceRequirements }))?.requiredExperienceYears;

  it("reads its monthsOfExperience in whole years", () => {
    expect(yearsOf({ "@type": "OccupationalExperienceRequirements", monthsOfExperience: 60 })).toBe(5);
  });

  it("asks 1 year, not 2, for 18 months: never more than the posting asks of the Candidate", () => {
    expect(yearsOf({ "@type": "OccupationalExperienceRequirements", monthsOfExperience: 18 })).toBe(1);
  });

  it("reads an experienceRequirements written as text", () => {
    expect(yearsOf("Expérience de 5 ans minimum en gestion de paie")).toBe(5);
    expect(yearsOf("<p>3+ years of experience in payroll.</p>")).toBe(3);
    expect(yearsOf({ "@type": "OccupationalExperienceRequirements", description: "4 années d'expérience" })).toBe(4);
  });

  it("states no years when its text names none", () => {
    expect(yearsOf("Première expérience appréciée")).toBeUndefined();
  });
});

describe("reading a JobPosting's validThrough (#1358)", () => {
  const validThrough = (value: string) => jobPostingValidThrough(page({ validThrough: value }));

  it("reads a date and time without a time zone in Paris, not at the server's time", () => {
    expect(validThrough("2026-12-31T18:00:00")).toEqual(new Date("2026-12-31T17:00:00Z"));
    expect(validThrough("2026-07-15T18:00")).toEqual(new Date("2026-07-15T16:00:00Z"));
    expect(validThrough("2026-12-31 18:00:00")).toEqual(new Date("2026-12-31T17:00:00Z"));
  });

  it("reads a date alone as the end of that day in Paris", () => {
    expect(validThrough("2026-12-31")).toEqual(new Date("2026-12-31T22:59:59Z"));
    expect(validThrough("2026-07-15")).toEqual(new Date("2026-07-15T21:59:59Z"));
  });

  it("reads a date and time with its time zone as stated", () => {
    expect(validThrough("2026-12-31T18:00:00Z")).toEqual(new Date("2026-12-31T18:00:00Z"));
    expect(validThrough("2026-12-31T18:00:00-05:00")).toEqual(new Date("2026-12-31T23:00:00Z"));
  });

  it("states none it cannot read", () => {
    expect(validThrough("bientôt")).toBeNull();
  });
});

describe("reading a JobPosting's location (#1354)", () => {
  const at = (addressLocality: string, postalCode?: string) =>
    readJobPosting(page({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality, postalCode, addressCountry: "FR" } } }))?.location;

  it("writes the commune with its département, from its postcode or its INSEE code", () => {
    expect(at("Antony", "92160")).toBe("Antony (92)");
    // Some sites state the commune's INSEE code as its postcode.
    expect(at("Antony", "92002")).toBe("Antony (92)");
    expect(at("Écully", "69130")).toBe("Écully (69)");
  });

  it("tells Corse-du-Sud from Haute-Corse", () => {
    expect(at("Ajaccio", "20000")).toBe("Ajaccio (2A)");
    expect(at("Bastia", "20200")).toBe("Bastia (2B)");
    expect(at("Ajaccio", "2A004")).toBe("Ajaccio (2A)");
    expect(at("Bastia", "2B033")).toBe("Bastia (2B)");
  });

  it("writes an overseas département's three digits", () => {
    expect(at("Saint-Denis", "97400")).toBe("Saint-Denis (974)");
    expect(at("Pointe-à-Pitre", "97110")).toBe("Pointe-à-Pitre (971)");
    expect(at("Cayenne", "97300")).toBe("Cayenne (973)");
  });

  it("keeps the commune alone when its code names no French département, or without one (#1365)", () => {
    expect(at("Genève", "1204")).toBe("Genève");
    expect(at("Monaco", "98000")).toBe("Monaco");
    expect(at("Antony")).toBe("Antony");
  });

  it("drops a CEDEX after the postcode", () => {
    expect(at("Antony", "92160 CEDEX")).toBe("Antony (92)");
    expect(at("Lyon", "69421 Cedex 03")).toBe("Lyon (69)");
  });

  const abroad = (addressLocality: string, postalCode: string, addressCountry: unknown) =>
    readJobPosting(page({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality, postalCode, addressCountry } } }))?.location;

  it("reads the postcode as French when the country is France, a French overseas département, or not stated", () => {
    expect(abroad("Antony", "92160", "France")).toBe("Antony (92)");
    expect(abroad("Antony", "92160", "FRA")).toBe("Antony (92)");
    expect(abroad("Antony", "92160", { "@type": "Country", name: "FR" })).toBe("Antony (92)");
    expect(abroad("Pointe-à-Pitre", "97110", "GP")).toBe("Pointe-à-Pitre (971)");
    expect(readJobPosting(page({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Lyon", postalCode: "69002" } } }))?.location).toBe("Lyon (69)");
  });

  it("never reads a foreign postcode as a French département: a foreign place is written with its country, not its code", () => {
    expect(abroad("Berlin", "10115", "DE")).toBe("Berlin, DE");
    expect(abroad("Madrid", "28001", "ES")).toBe("Madrid, ES");
    expect(abroad("Austin", "73301", { "@type": "Country", name: "US" })).toBe("Austin, US");
    expect(abroad("Milano", "20121", "Italy")).toBe("Milano, Italy");
  });

  it("reads no département from a postcode without a country unless it is French in form and the city is not a large foreign one (#1365)", () => {
    const placed = (addressLocality: string, postalCode: string) =>
      readJobPosting(page({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality, postalCode } } }))?.location;
    expect(placed("Berlin", "10115")).toBe("Berlin");
    expect(placed("Milano", "20121")).toBe("Milano");
    expect(placed("London", "SW1A 1AA")).toBe("London");
    expect(placed("Wien", "1010")).toBe("Wien");
    expect(placed("Antony", "92160")).toBe("Antony (92)");
    expect(placed("Ajaccio", "20000")).toBe("Ajaccio (2A)");
    expect(isWithinPlace(placed("Berlin", "10115")!, "Aube")).toBe(false);
  });

  const written = (address: string) => readJobPosting(page({ jobLocation: { "@type": "Place", address } }))?.location;

  it("reads the commune and its département from an address written as text, its street left out", () => {
    expect(written("12 rue Exemple, 69100 Villeurbanne, France")).toBe("Villeurbanne (69)");
    expect(written("3 avenue Imaginaire, 92160 Antony")).toBe("Antony (92)");
    expect(written("Zone Fictive, 69421 Lyon Cedex 03, France")).toBe("Lyon (69)");
    expect(isWithinPlace(written("12 rue Exemple, 69100 Villeurbanne, France")!, "Rhône")).toBe(true);
  });

  it("writes a foreign address given as text with its country, and keeps an address without a postcode as it is", () => {
    expect(written("Calle Inventada 5, 28001 Madrid, España")).toBe("Madrid, España");
    expect(written("Lyon, France")).toBe("Lyon, France");
    expect(written("Musterstraße 1, 10115 Berlin")).toBe("Berlin");
  });

  it("leaves a foreign place out of every French area, so the Match Score compares it as text", () => {
    for (const [where, wanted] of [
      [abroad("Berlin", "10115", "DE"), "Grand Est"],
      [abroad("Berlin", "10115", "DE"), "France"],
      [abroad("Madrid", "28001", "ES"), "Eure-et-Loir"],
      [abroad("Madrid", "28001", "ES"), "Centre-Val de Loire"],
      [abroad("Austin", "73301", "US"), "Savoie"],
      [abroad("Milano", "20121", "IT"), "Corse"],
    ]) expect(isWithinPlace(where!, wanted!), `${where} in ${wanted}`).toBe(false);
  });
});

describe("reading a monthly salary written in thousands (#1359)", () => {
  const monthly = (value: unknown) => readJobPosting(page({ baseSalary: { currency: "EUR", value: { unitText: "MONTH", value } } }))?.salary;

  it("reads « 3,5 » a month as 3 500 € a month, never 42 € a year", () => {
    expect(monthly("3,5")).toEqual({ min: 42_000, max: 42_000 });
    expect(monthly(3.5)).toEqual({ min: 42_000, max: 42_000 });
  });

  it("refuses a monthly amount that is no salary even in thousands of euros", () => {
    expect(monthly("0,5")).toBeUndefined();
  });

  it("refuses a monthly amount from 20 to 999: neither euros nor thousands of euros", () => {
    expect(monthly("60")).toBeUndefined();
    expect(monthly(20)).toBeUndefined();
    expect(monthly(999)).toBeUndefined();
    expect(monthly(19)).toEqual({ min: 228_000, max: 228_000 });
    expect(monthly(1000)).toEqual({ min: 12_000, max: 12_000 });
  });
});

describe("a JobPosting whatever the structure of its JSON-LD (#1359)", () => {
  const POSTING = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Responsable logistique",
    description: "<p>Exemple Logistique recrute un responsable d'entrepôt.</p>",
    url: "https://www.exemple-logistique.test/offres/42-responsable-logistique",
  };
  const tag = (json: string) => `<script type="application/ld+json">${json}</script>`;
  const html = (...blocks: string[]) => `<html><head>${blocks.join("")}</head><body><h1>Responsable logistique</h1></body></html>`;

  it("reads a JobPosting stated twice, in two identical tags", () => {
    const twice = html(tag(JSON.stringify(POSTING)), tag(JSON.stringify(POSTING)));

    expect(readJobPosting(twice)?.title).toBe("Responsable logistique");
    expect(countJobPostings(twice)).toBe(1);
    expect(listedPostingUrls(twice)).toEqual([]);
  });

  it("tells the same posting stated twice by its @id, else by its title and description", () => {
    const withoutUrl: Record<string, unknown> = { ...POSTING };
    delete withoutUrl.url;
    const byId = { ...withoutUrl, "@id": "#offre" };
    expect(countJobPostings(html(tag(JSON.stringify(byId)), tag(JSON.stringify({ "@graph": [byId] }))))).toBe(1);
    expect(countJobPostings(html(tag(JSON.stringify(withoutUrl)), tag(JSON.stringify(withoutUrl))))).toBe(1);
    // Two postings are still two.
    expect(countJobPostings(html(tag(JSON.stringify([withoutUrl, { ...withoutUrl, title: "Cariste" }]))))).toBe(2);
  });

  it.each([
    ["wrapped in CDATA behind comments", `//<![CDATA[\n${JSON.stringify(POSTING)}\n//]]>`],
    ["wrapped in CDATA as the issue writes it", `//<[CDATA[\n${JSON.stringify(POSTING)}\n//]]>`],
    ["with an HTML comment in the block", `<!-- données structurées -->\n${JSON.stringify(POSTING)}`],
    ["wrapped in an HTML comment", `<!--\n${JSON.stringify(POSTING)}\n-->`],
    ["with a line break typed raw in a string", JSON.stringify(POSTING).replace("<p>Exemple Logistique", "<p>Exemple\nLogistique")],
    ["with trailing commas", JSON.stringify(POSTING).replace(/}$/, ",}").replace('"title"', '"skills": ["WMS", "SAP",], "title"')],
  ])("reads a JSON-LD a little invalid: %s", (_case, block) => {
    const posting = readJobPosting(html(tag(block)));

    expect(posting?.title).toBe("Responsable logistique");
    expect(posting?.content).toMatch(/^Exemple\s+Logistique recrute/);
  });

  it("still leaves out a JSON-LD broken beyond a minimal repair", () => {
    expect(readJobPosting(html(tag(`{"@type": "JobPosting", "title": "Responsable logistique"`)))).toBeNull();
    expect(repairedJsonLd(`{"a": "x\ny", "b": [1, 2,],}`)).toBe(`{"a": "x\\ny", "b": [1, 2]}`);
  });

  it.each([
    ["a WebPage's mainEntity", { "@context": "https://schema.org", "@type": "WebPage", name: "Offre", mainEntity: POSTING }],
    ["an ItemList's element", { "@context": "https://schema.org", "@type": "ItemList", itemListElement: [{ "@type": "ListItem", position: 1, item: POSTING }] }],
    ["a node of the @graph", { "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", name: "Exemple" }, { "@type": "WebPage", mainEntity: { ...POSTING } }] }],
  ])("reads a JobPosting nested in %s", (_case, data) => {
    expect(readJobPosting(html(tag(JSON.stringify(data))))?.title).toBe("Responsable logistique");
  });

  it("reads the same posting once, in the @graph and again as the page's mainEntity", () => {
    const data = { "@context": "https://schema.org", "@graph": [POSTING, { "@type": "WebPage", mainEntity: POSTING }] };
    expect(readJobPosting(html(tag(JSON.stringify(data))))?.title).toBe("Responsable logistique");
  });

  it("reads the page's own posting, not the similar offers its ItemList holds as JobPostings", () => {
    const similar = ["Cariste", "Préparateur de commandes", "Chef d'équipe"].map((title, n) => ({ ...POSTING, title, url: `https://www.exemple-logistique.test/offres/${n}` }));
    const list = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: similar.map((item, n) => ({ "@type": "ListItem", position: n + 1, item })) };
    const twoBlocks = html(tag(JSON.stringify(POSTING)), tag(JSON.stringify(list)));

    expect(readJobPosting(twoBlocks)?.title).toBe("Responsable logistique");
    expect(countJobPostings(twoBlocks)).toBe(1);
    const related = { "@context": "https://schema.org", "@type": "WebPage", mainEntity: POSTING, hasPart: similar };
    expect(readJobPosting(html(tag(JSON.stringify(related)))))?.toMatchObject({ title: "Responsable logistique" });
    // Without a posting of its own, the page lists those of its ItemList.
    expect(countJobPostings(html(tag(JSON.stringify(list))))).toBe(3);
  });

  it("still counts several postings that all state the page's own url, or a template's @id", () => {
    const listing = (shared: Record<string, unknown>) =>
      html(tag(JSON.stringify(["Cariste", "Comptable", "Vendeur"].map((title) => ({ ...POSTING, ...shared, title, description: `<p>Poste de ${title}.</p>` })))));

    expect(countJobPostings(listing({ url: "https://www.exemple-logistique.test/carrieres" }))).toBe(3);
    expect(countJobPostings(listing({ "@id": "https://www.exemple-logistique.test/carrieres#job" }))).toBe(3);
  });

  it("looks for a nested JobPosting at a bounded depth", () => {
    let deep: Record<string, unknown> = POSTING;
    for (let level = 0; level < 12; level++) deep = { "@type": "WebPage", mainEntity: deep };
    expect(readJobPosting(html(tag(JSON.stringify(deep))))).toBeNull();
  });

  describe("its hiringOrganization", () => {
    const employerOf = (data: unknown) => readJobPosting(html(tag(JSON.stringify(data))))?.employer;

    it("reads the first organization with a name in a list", () => {
      expect(employerOf({ ...POSTING, hiringOrganization: [{ "@type": "Organization" }, { "@type": "Organization", name: "Exemple Logistique" }] })).toBe("Exemple Logistique");
    });

    it("reads the named organization, not a reference stating its @type beside its @id", () => {
      const data = {
        "@context": "https://schema.org",
        "@graph": [
          { ...POSTING, hiringOrganization: { "@type": "Organization", "@id": "#org" } },
          { "@type": "Organization", "@id": "#org", name: "Exemple Logistique" },
        ],
      };
      expect(employerOf(data)).toBe("Exemple Logistique");
    });

    it("reads an organization referred to by its @id in the @graph", () => {
      const data = {
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "Organization", "@id": "#org", name: "Exemple Logistique" },
          { ...POSTING, hiringOrganization: { "@id": "#org" } },
        ],
      };
      expect(employerOf(data)).toBe("Exemple Logistique");
    });
  });

  describe("its other fields", () => {
    const read = (fields: Record<string, unknown>) => readJobPosting(html(tag(JSON.stringify({ ...POSTING, ...fields }))));

    it("reads a description given as a TextObject", () => {
      expect(read({ description: { "@type": "TextObject", text: "<p>Un poste en entrepôt.</p>" } })?.content).toBe("Un poste en entrepôt.");
    });

    it("reads a place listing several addresses, its first", () => {
      const address = [
        { "@type": "PostalAddress", addressLocality: "Lyon", postalCode: "69007", addressCountry: "FR" },
        { "@type": "PostalAddress", addressLocality: "Grenoble", postalCode: "38000", addressCountry: "FR" },
      ];
      expect(read({ jobLocation: { "@type": "Place", address } })?.location).toBe("Lyon (69)");
    });

    it("reads an address stating its country only as that country", () => {
      expect(read({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "FR" } } })?.location).toBe("France");
      expect(read({ jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: { "@type": "Country", name: "Belgique" } } } })?.location).toBe("Belgique");
    });

    it("leaves out the HTML of a title", () => {
      expect(read({ title: "<strong>Responsable</strong> logistique" })?.title).toBe("Responsable logistique");
      expect(read({ title: "Responsable &lt;b&gt;logistique&lt;/b&gt;" })?.title).toBe("Responsable logistique");
      expect(statedJobTitle(html(tag(JSON.stringify({ ...POSTING, title: "<em>Responsable logistique</em>" }))))).toEqual({ title: "Responsable logistique", from: "job_posting" });
    });
  });
});

describe("reading every place of a JobPosting (#1360)", () => {
  const at = (addressLocality: string, postalCode: string) => ({ "@type": "Place", address: { "@type": "PostalAddress", addressLocality, postalCode, addressCountry: "FR" } });

  it("each place of a jobLocation list, written as readJobPosting writes its one place, which stays the first", () => {
    const html = page({ jobLocation: [at("Lyon", "69003"), at("Grenoble", "38000"), at("Lyon", "69007")] });
    expect(jobPostingLocations(html)).toEqual(["Lyon (69)", "Grenoble (38)"]);
    expect(readJobPosting(html)?.location).toBe("Lyon (69)");
  });

  it("each address of one place stating several", () => {
    const html = page({ jobLocation: { "@type": "Place", address: [at("Nantes", "44000").address, at("Rennes", "35000").address] } });
    expect(jobPostingLocations(html)).toEqual(["Nantes (44)", "Rennes (35)"]);
  });

  it("one place, or none: the one, or nothing; several postings on the page: nothing", () => {
    expect(jobPostingLocations(page({ jobLocation: at("Lille", "59000") }))).toEqual(["Lille (59)"]);
    expect(jobPostingLocations(page({}))).toEqual([]);
    const two = `<script type="application/ld+json">${JSON.stringify([
      { "@type": "JobPosting", title: "Comptable", url: "https://exemple.test/1", jobLocation: at("Lyon", "69003") },
      { "@type": "JobPosting", title: "Acheteur", url: "https://exemple.test/2", jobLocation: at("Lille", "59000") },
    ])}</script>`;
    expect(jobPostingLocations(two)).toEqual([]);
  });
});
