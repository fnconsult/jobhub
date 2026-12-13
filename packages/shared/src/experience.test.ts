import { describe, expect, it } from "vitest";
import { requiredYearsIn } from "./experience";

describe("the years of experience a posting's text asks of the Candidate", () => {
  it("reads the years asked of the Candidate", () => {
    expect(requiredYearsIn("Vous justifiez de 5 années d'expérience en logistique.")).toBe(5);
    expect(requiredYearsIn("Expérience de 3 ans minimum sur un poste similaire.")).toBe(3);
  });

  describe("never reads years that are not the Candidate's (#1359)", () => {
    it("the employer's own experience", () => {
      expect(requiredYearsIn("Notre expérience reconnue depuis 15 ans fait notre force.")).toBeUndefined();
      expect(requiredYearsIn("Forte de notre expérience de 15 ans, Exemple Conseil recrute.")).toBeUndefined();
      expect(requiredYearsIn("With our 20 years of expertise, we are hiring.")).toBeUndefined();
      expect(requiredYearsIn("Nous existons depuis 12 ans et notre expérience est reconnue.")).toBeUndefined();
    });

    it("a contract's length", () => {
      expect(requiredYearsIn("CDD de 2 ans, expérience en entrepôt appréciée.")).toBeUndefined();
      expect(requiredYearsIn("Contrat d'une durée de 2 ans, expérience souhaitée.")).toBeUndefined();
    });

    it("yet reads the Candidate's years said after such words", () => {
      expect(requiredYearsIn("CDD de 2 ans, 3 ans d'expérience exigés.")).toBe(3);
      expect(requiredYearsIn("CDI, 4 ans d'expérience en logistique.")).toBe(4);
      expect(requiredYearsIn("Notre équipe recherche 5 ans d'expérience en entrepôt.")).toBe(5);
    });

    it.each([
      ["Pour renforcer notre expertise, vous avez 5 ans d'expérience en paie.", 5],
      ["To strengthen our expertise, you bring 5 years of experience in SQL.", 5],
      ["Vous rejoignez notre pôle expertise comptable avec 3 ans d'expérience.", 3],
      ["Vous justifiez d'une expérience sur une période de 3 ans minimum.", 3],
      ["Expérience (stage ou CDI) de 2 ans minimum.", 2],
      ["Vous avez une expérience significative depuis au moins 3 ans.", 3],
    ])("reads the Candidate's years in « %s »", (content, years) => {
      expect(requiredYearsIn(content)).toBe(years);
    });
  });
});
