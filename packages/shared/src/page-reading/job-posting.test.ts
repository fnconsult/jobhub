import { describe, expect, it } from "vitest";
import { isWithinPlace } from "../french-places";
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
