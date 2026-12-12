import { describe, expect, it } from "vitest";
import { jobPostingValidThrough, readJobPosting } from "./job-posting";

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
