import { describe, expect, it } from "vitest";
import { holdsMarkup, htmlToText } from "./html";

/** An invented posting, as a site writes it in HTML. */
const POSTING =
  "<p>Rejoindre l'équipe Finance d'Exemple Industrie.</p><br /><p><b>Finalité du poste : </b></p>" +
  "<p>Vous tenez la comptabilité &amp; le reporting.</p><ul><li>Clôtures mensuelles</li><li>Budget &lt; 2 M€</li></ul>";

/** The same posting with its HTML escaped once more, as some sites' JSON-LD gives `description` (#1353). */
const escape = (html: string) => html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const EXPECTED =
  "Rejoindre l'équipe Finance d'Exemple Industrie.\n\nFinalité du poste :\n\nVous tenez la comptabilité & le reporting.\n\n" +
  "Clôtures mensuelles\n\nBudget < 2 M€";

describe("htmlToText", () => {
  it("reads HTML into paragraphs, as before #1353", () => {
    expect(htmlToText(POSTING)).toBe(EXPECTED);
  });

  it("reads HTML escaped once more into the same paragraphs, with no tag left (#1353)", () => {
    const text = htmlToText(escape(POSTING));

    expect(text).toBe(EXPECTED);
    expect(text).not.toMatch(/<\/?[a-z][^>]*>/i);
  });

  it("reads HTML whose tags are escaped inside a real element the same way", () => {
    expect(htmlToText(`<div>${escape(POSTING)}</div>`)).toBe(EXPECTED);
  });

  it("converts escaped HTML one more time only, never in a loop: HTML escaped twice reads as it did before", () => {
    expect(htmlToText("&amp;lt;p&amp;gt;Exemple&amp;lt;/p&amp;gt;")).toBe("&lt;p&gt;Exemple&lt;/p&gt;");
  });

  it("leaves a text that only speaks of angle brackets intact", () => {
    for (const text of ["Salaire < 50 k€, prime > 3 k€", "C++ et C# exigés", "x <= y >= z", "Note : 4/5 <3"]) expect(htmlToText(text)).toBe(text);
  });

  it("leaves an escaped text that only speaks of angle brackets intact", () => {
    for (const text of ["Salaire < 50 k€, prime > 3 k€", "C++ et C# exigés", "Si a<b et c>d, alors x <= y", "Note : 4/5 <3"]) {
      expect(htmlToText(escape(text))).toBe(text);
      expect(htmlToText(`<p>${escape(text)}</p>`)).toBe(text);
    }
  });

  it("keeps a literal « < » inside a paragraph of real HTML", () => {
    expect(htmlToText("<p><b>Salaire < 50 k€</b> brut annuel</p>")).toBe("Salaire < 50 k€ brut annuel");
  });
});

describe("holdsMarkup", () => {
  it("is true of a text holding HTML tags in clear", () => {
    expect(holdsMarkup("<p>Rejoindre l'équipe.</p><br /><p><b>Finalité du poste : </b></p>")).toBe(true);
    expect(holdsMarkup("Première ligne<br>Seconde ligne")).toBe(true);
  });

  it("is false of a text that only speaks of angle brackets", () => {
    for (const text of ["Salaire < 50 k€", "C++", "Si a<b et c>d", "<3", "x <= y >= z"]) expect(holdsMarkup(text)).toBe(false);
  });
});
