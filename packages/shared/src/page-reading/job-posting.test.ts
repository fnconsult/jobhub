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
