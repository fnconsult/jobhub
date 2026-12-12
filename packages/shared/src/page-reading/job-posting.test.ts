import { describe, expect, it } from "vitest";
import { readJobPosting } from "./job-posting";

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
});
