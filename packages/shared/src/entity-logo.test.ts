import { describe, expect, it } from "vitest";
import { entityInitials, entityLogoPath, MONOGRAM_COLOURS, monogramOf } from "./entity-logo";

describe("an Entity Logo's monogram initials (ADR-0126)", () => {
  it("are the first letter of a one-word name", () => {
    expect(entityInitials("Sorelis")).toBe("S");
    expect(entityInitials("sorelis")).toBe("S");
  });

  it("are the first letters of the first two words of a longer name", () => {
    expect(entityInitials("Groupe Sorelis")).toBe("GS");
    expect(entityInitials("Banque Populaire Rives de Paris")).toBe("BP");
    expect(entityInitials("  Groupe   Sorelis  ")).toBe("GS");
  });

  it("keep their accents, typed composed or not", () => {
    expect(entityInitials("école Normale")).toBe("ÉN");
    expect(entityInitials("Énergies Locales")).toBe("ÉL");
    expect(entityInitials("Œuvre Ölund")).toBe("ŒÖ");
  });

  it("skip what is not a letter or a figure, and keep a figure", () => {
    expect(entityInitials("« Acme » Conseil")).toBe("AC");
    expect(entityInitials("3M France")).toBe("3F");
    expect(entityInitials("Dupont & Fils")).toBe("DF");
  });

  it("are empty for an empty name", () => {
    expect(entityInitials("")).toBe("");
    expect(entityInitials("   ")).toBe("");
    expect(entityInitials("— & —")).toBe("");
  });
});

describe("an Entity Logo's monogram colour (ADR-0126)", () => {
  it("is one of the eight monogram tokens", () => {
    expect(MONOGRAM_COLOURS).toEqual(["monogram1", "monogram2", "monogram3", "monogram4", "monogram5", "monogram6", "monogram7", "monogram8"]);
    for (const name of ["Sorelis", "Acme", "Banque Populaire", "", "Mistral AI"]) expect(MONOGRAM_COLOURS).toContain(monogramOf(name).colour);
  });

  it("stays the same for the same name, whatever its case or spaces", () => {
    expect(monogramOf("Groupe Sorelis").colour).toBe(monogramOf("Groupe Sorelis").colour);
    expect(monogramOf("  groupe   SORELIS ").colour).toBe(monogramOf("Groupe Sorelis").colour);
  });

  it("is drawn from the domain when there is one, so a company keeps its colour under two spellings of its name", () => {
    expect(monogramOf("Sorelis", "sorelis.fr").colour).toBe(monogramOf("Groupe Sorelis SA", "sorelis.fr").colour);
    expect(monogramOf("Sorelis", "SORELIS.fr").colour).toBe(monogramOf("Sorelis", "sorelis.fr").colour);
  });

  it("spreads names over the set rather than giving them all one colour", () => {
    const names = ["Acme", "Sorelis", "Mistral AI", "Brevo", "Stripe", "France Travail", "Indeed", "Welcome to the Jungle", "Qonto", "Doctolib", "Alan", "Back Market"];
    expect(new Set(names.map((name) => monogramOf(name).colour)).size).toBeGreaterThanOrEqual(5);
  });

  it("gives the initials of the name, never of the domain", () => {
    expect(monogramOf("Groupe Sorelis", "sorelis.fr").initials).toBe("GS");
  });
});

describe("an Entity Logo's address (ADR-0126 point 2)", () => {
  it("is on Jobbbox's own origin, by domain and size", () => {
    expect(entityLogoPath("sorelis.fr", 64)).toBe("/logos/d/sorelis.fr.png?s=64");
    expect(entityLogoPath("SORELIS.fr", 128)).toBe("/logos/d/sorelis.fr.png?s=128");
  });

  it("escapes what a domain should not hold", () => {
    expect(entityLogoPath("a/b?c", 64)).toBe("/logos/d/a%2Fb%3Fc.png?s=64");
  });
});
