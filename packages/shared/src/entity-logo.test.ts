import { describe, expect, it } from "vitest";
import { entityInitials, entityLogoPath, logoDomain, MONOGRAM_COLOURS, monogramOf, servedLogoDomain } from "./entity-logo";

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

describe("the domain a logo is kept under (ADR-0126)", () => {
  it("is the host in lower case, without its www.", () => {
    expect(logoDomain("Acme.FR")).toBe("acme.fr");
    expect(logoDomain("www.acme.fr")).toBe("acme.fr");
    expect(logoDomain("WWW.Acme.co.uk")).toBe("acme.co.uk");
    expect(logoDomain(" careers.acme.fr. ")).toBe("careers.acme.fr");
  });

  it("is read from an address too: its host only", () => {
    expect(logoDomain("https://www.acme.fr/carrieres?x=1")).toBe("acme.fr");
    expect(logoDomain("http://jobs.acme.fr:8080/")).toBe("jobs.acme.fr");
  });

  it("is none for what is not a public DNS name: an IP address, a single label, a bad label, too long", () => {
    for (const input of ["", "localhost", "192.168.1.10", "10.0.0.1", "[::1]", "acme", "acme..fr", "-acme.fr", "acme-.fr", "ac_me.fr", "acme.fr/x y", "acme.123", `${"a".repeat(64)}.fr`, `${"abcdefghi.".repeat(26)}fr`])
      expect(logoDomain(input), input).toBeNull();
  });

  it("is none for a shared sending platform: its logo would stand for every sender on it", () => {
    for (const input of ["jobs2web.com", "career5.jobs2web.com", "mjt.lu", "x.mjt.lu", "sendgrid.net", "em123.sendgrid.net"]) expect(logoDomain(input), input).toBeNull();
  });

  it("is none for Jobbbox's own domains", () => {
    for (const input of ["jobbbox.fr", "app.jobbbox.fr", "jobbbox.ai", "staging.jobbbox.ai", "ai.jobbbox.app", "jobbbox.test"]) expect(logoDomain(input), input).toBeNull();
  });
});

describe("the domain a logo's address names (/logos/d/<domain>.png)", () => {
  it("is a public DNS name already in its kept form, nothing else", () => {
    expect(servedLogoDomain("acme.fr")).toBe("acme.fr");
    expect(servedLogoDomain("careers.acme.co.uk")).toBe("careers.acme.co.uk");
    for (const input of ["Acme.fr", "www.acme.fr", "acme", "..", "../etc/passwd", "acme.fr%00", "127.0.0.1", "x".repeat(300), "jobbbox.fr", "mjt.lu"])
      expect(servedLogoDomain(input), input).toBeNull();
  });
});
