import { describe, expect, it } from "vitest";
import { jobPostingValidThrough, readJobPosting } from "./job-posting";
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

  it("keeps a code that names no French département as it is, and the commune alone without one", () => {
    expect(at("Genève", "1204")).toBe("Genève (1204)");
    expect(at("Monaco", "98000")).toBe("Monaco (98000)");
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
