import { describe, expect, it } from "vitest";
import { searchLocation } from "./location";

describe("searchLocation: a Search Criteria location as Fantastic.jobs' location filter names it (#1305)", () => {
  it("is France for no location, or for France however written", () => {
    expect(searchLocation(undefined)).toBe("France");
    expect(searchLocation("   ")).toBe("France");
    expect(searchLocation("FRANCE")).toBe("France");
  });

  it("names a région with its country, without case, accents or hyphens, by its usual short names too", () => {
    expect(searchLocation("Île-de-France")).toBe("Île-de-France, France");
    expect(searchLocation("ile de france")).toBe("Île-de-France, France");
    expect(searchLocation("IDF")).toBe("Île-de-France, France");
    expect(searchLocation("paca")).toBe("Provence-Alpes-Côte d'Azur, France");
    expect(searchLocation("Auvergne-Rhone-Alpes")).toBe("Auvergne-Rhône-Alpes, France");
  });

  it("names a région by its English name where it has one", () => {
    expect(searchLocation("Bretagne")).toBe("Brittany, France");
    expect(searchLocation("Normandie")).toBe("Normandy, France");
    expect(searchLocation("Corse")).toBe("Corsica, France");
    expect(searchLocation("Occitanie")).toBe("Occitania, France");
    expect(searchLocation("Guyane")).toBe("French Guiana, France");
    expect(searchLocation("Brittany")).toBe("Brittany, France");
  });

  it("names a département with its région and its country", () => {
    expect(searchLocation("Rhône")).toBe("Rhône, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("hauts de seine")).toBe("Hauts-de-Seine, Île-de-France, France");
    expect(searchLocation("Côte-d'Or")).toBe("Côte-d'Or, Bourgogne-Franche-Comté, France");
    expect(searchLocation("Finistère")).toBe("Finistère, Brittany, France");
    expect(searchLocation("La Défense")).toBe("Hauts-de-Seine, Île-de-France, France");
  });

  it("names a large city with its région and its country, as it is spelt", () => {
    expect(searchLocation("Lyon")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Paris")).toBe("Paris, Île-de-France, France");
    expect(searchLocation("saint etienne")).toBe("Saint-Étienne, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Nantes")).toBe("Nantes, Pays de la Loire, France");
  });

  it("names a commune given with its département, as place suggestions give it, or its postcode", () => {
    expect(searchLocation("Lyon (69)")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Écully (69)")).toBe("Écully, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("69130 Écully")).toBe("Écully, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Ajaccio (2A)")).toBe("Ajaccio, Corsica, France");
    expect(searchLocation("Saint-Denis (974)")).toBe("Saint-Denis, Réunion, France");
    expect(searchLocation("75008 Paris")).toBe("Paris, Île-de-France, France");
  });

  it("reads a place already followed by its région or its country", () => {
    expect(searchLocation("Lyon, France")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Lyon, Auvergne-Rhône-Alpes, France")).toBe("Lyon, Auvergne-Rhône-Alpes, France");
    expect(searchLocation("Écully, Rhône")).toBe("Écully, Auvergne-Rhône-Alpes, France");
  });

  it("leaves a place it does not know as it is written", () => {
    expect(searchLocation(" Genève ")).toBe("Genève");
    expect(searchLocation("Bruxelles, Belgique")).toBe("Bruxelles, Belgique");
    expect(searchLocation("Colombes")).toBe("Colombes");
  });
});
