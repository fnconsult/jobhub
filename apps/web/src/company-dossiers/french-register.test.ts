import type { ExternalApiCall } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { CompanyRegisterUnavailable, createFrenchRegister } from "./french-register";

/** Shaped like a recherche-entreprises.api.gouv.fr search result; the company and people are made up. */
const acme = {
  siren: "552100554",
  nom_complet: "ACME INDUSTRIE (ACME)",
  nom_raison_sociale: "ACME INDUSTRIE",
  sigle: "ACME",
  siege: {
    adresse: "12 RUE DE LA REPUBLIQUE 69002 LYON",
    activite_principale: "28.29B",
    etat_administratif: "A",
    liste_enseignes: ["ACME LYON"],
    tranche_effectif_salarie: "22",
  },
  activite_principale: "28.29B",
  categorie_entreprise: "ETI",
  dirigeants: [
    { nom: "MARTIN", prenoms: "PAULINE ANNE", annee_de_naissance: "1968", date_de_naissance: "1968-04", qualite: "Président de SAS", type_dirigeant: "personne physique" },
    { nom: "DURAND", prenoms: "LUC", annee_de_naissance: "1970", date_de_naissance: "1970-01", qualite: "Directeur Général", type_dirigeant: "personne physique" },
    { siren: "572028041", denomination: "AUDIT & ASSOCIES", qualite: "Commissaire aux comptes titulaire", type_dirigeant: "personne morale" },
  ],
  etat_administratif: "A",
  nature_juridique: "5710",
  tranche_effectif_salarie: "32",
  finances: { "2023": { ca: 41_000_000, resultat_net: 1_200_000 }, "2024": { ca: 45_500_000, resultat_net: -300_000 } },
  complements: { est_entrepreneur_individuel: false },
};

const soleTrader = {
  ...acme,
  siren: "812345678",
  nom_complet: "PAULINE MARTIN",
  nom_raison_sociale: null,
  sigle: null,
  nature_juridique: "1000",
  dirigeants: [],
  finances: null,
  complements: { est_entrepreneur_individuel: true },
};

function fakeFetch(respond: (url: URL) => Response) {
  const urls: URL[] = [];
  const fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    return respond(url);
  }) as typeof globalThis.fetch;
  return { fetch, urls };
}

describe("French company register (API Recherche d'Entreprises)", () => {
  it("records each call as a free external API call, never the company searched (#218)", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [acme], total_results: 1 }));
    const calls: ExternalApiCall[] = [];

    await createFrenchRegister({ fetch, externalApis: { record: (call) => void calls.push(call) } }).search("Acme Industrie");

    expect(calls).toEqual([expect.objectContaining({ provider: "recherche_entreprises", operation: "GET /search", ok: true, httpStatus: 200, costEur: 0 })]);
    expect(JSON.stringify(calls)).not.toMatch(/Acme/i);
  });

  it("finds companies by name with their SIREN, identity, address, headcount and financials, newest year first", async () => {
    const { fetch, urls } = fakeFetch(() => Response.json({ results: [acme], total_results: 1 }));
    const register = createFrenchRegister({ fetch });

    const { companies } = await register.search("Acme Industrie");

    expect(urls[0]!.origin).toBe("https://recherche-entreprises.api.gouv.fr");
    expect(urls[0]!.searchParams.get("q")).toBe("Acme Industrie");
    expect(companies).toEqual([
      {
        siren: "552100554",
        name: "ACME INDUSTRIE",
        acronym: "ACME",
        active: true,
        legalForm: "SAS",
        activity: "28.29B",
        address: "12 RUE DE LA REPUBLIQUE 69002 LYON",
        headcount: { min: 250, max: 499 },
        category: "ETI",
        financials: [
          { year: 2024, revenue: 45_500_000, netIncome: -300_000 },
          { year: 2023, revenue: 41_000_000, netIncome: 1_200_000 },
        ],
        executiveRoles: ["Président de SAS", "Directeur Général"],
        shopSigns: ["ACME LYON"],
      },
    ]);
  });

  it("never lets a private person's name or birth date out: executives come back as roles only", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [acme] }));

    const { companies } = await createFrenchRegister({ fetch }).search("Acme");

    const text = JSON.stringify(companies);
    expect(text).not.toMatch(/MARTIN|PAULINE|DURAND|LUC\b|1968|1970/);
  });

  it("leaves sole traders out, since their name is a private person's", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [soleTrader, acme] }));

    const { companies } = await createFrenchRegister({ fetch }).search("Martin");

    expect(companies.map((company) => company.siren)).toEqual(["552100554"]);
  });

  it("says when a sole trader is registered under exactly the name or SIREN asked for, without naming them", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [soleTrader, acme] }));
    const register = createFrenchRegister({ fetch });

    const byName = await register.search("Pauline Martin");
    const bySiren = await register.search("812 345 678");
    const otherName = await register.search("Martin");

    expect(byName.soleTraderNamed).toBe(true);
    expect(bySiren.soleTraderNamed).toBe(true);
    expect(otherName.soleTraderNamed).toBe(false);
    expect(JSON.stringify(byName)).not.toMatch(/PAULINE|MARTIN|812345678/);
  });

  it("leaves out a SIREN the register holds no company under: an empty record, with no name", async () => {
    // As the live register answers q=123456789: one result, every field null.
    const stub = { siren: "123456789", nom_complet: null, nom_raison_sociale: null, sigle: null, siege: {}, etat_administratif: null, nature_juridique: null, finances: null };
    const { fetch } = fakeFetch(() => Response.json({ results: [stub] }));

    expect(await createFrenchRegister({ fetch }).search("123456789")).toEqual({ companies: [], soleTraderNamed: false });
  });

  it("gives no financials when the register has none", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [{ ...acme, finances: null }] }));

    const [company] = (await createFrenchRegister({ fetch }).search("Acme")).companies;

    expect(company!.financials).toEqual([]);
  });

  it("does not call the register for a name shorter than it accepts", async () => {
    const { fetch, urls } = fakeFetch(() => Response.json({ results: [] }));

    expect(await createFrenchRegister({ fetch }).search(" AB ")).toEqual({ companies: [], soleTraderNamed: false });
    expect(urls).toHaveLength(0);
  });

  it.each([429, 500, 503])("reports the register unavailable when it answers %i", async (status) => {
    const { fetch } = fakeFetch(() => new Response("busy", { status }));

    await expect(createFrenchRegister({ fetch }).search("Acme")).rejects.toBeInstanceOf(CompanyRegisterUnavailable);
  });

  it("reports the register unavailable when it cannot be reached", async () => {
    const fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof globalThis.fetch;

    await expect(createFrenchRegister({ fetch }).search("Acme")).rejects.toBeInstanceOf(CompanyRegisterUnavailable);
  });
});

describe("French company register, searched by activity and place (#1214)", () => {
  const small = { ...acme, siren: "412345678", nom_raison_sociale: "BETA CONSEIL", nom_complet: "BETA CONSEIL", tranche_effectif_salarie: "11", activite_principale: "29.10Z", siege: { libelle_commune: "LYON", adresse: "1 RUE X 69001 LYON" } };
  const closed = { ...acme, siren: "498765432", nom_raison_sociale: "GAMMA", etat_administratif: "C", activite_principale: "29.20Z" };
  const tiny = { ...acme, siren: "323456789", nom_raison_sociale: "DELTA", tranche_effectif_salarie: "03", activite_principale: "29.31Z" };
  const elsewhere = { ...acme, siren: "334567890", nom_raison_sociale: "EPSILON", activite_principale: "62.01Z" };

  it("asks for the active companies of 10 employees or more of the Sectors in a département, sending no name", async () => {
    const { fetch, urls } = fakeFetch(() => Response.json({ results: [acme] }));

    await createFrenchRegister({ fetch }).find({ sections: ["C", "K"], departement: "69" });

    expect(urls).toHaveLength(1);
    expect(urls[0]!.pathname).toBe("/search");
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({
      section_activite_principale: "C,K",
      departement: "69",
      etat_administratif: "A",
      tranche_effectif_salarie: "11,12,21,22,31,32,41,42,51,52,53",
      per_page: "25",
    });
  });

  it("asks by Subsector on the main activity, and keeps only the companies of those Subsectors", async () => {
    const { fetch, urls } = fakeFetch(() => Response.json({ results: [small, elsewhere] }));

    const companies = await createFrenchRegister({ fetch }).find({ divisions: ["29"], departement: "69" });

    expect(urls[0]!.searchParams.get("activite_principale")).toBe("29");
    expect(urls[0]!.searchParams.has("section_activite_principale")).toBe(false);
    expect(companies.map((company) => company.name)).toEqual(["BETA CONSEIL"]);
    expect(companies[0]).toMatchObject({ siren: "412345678", city: "LYON", activity: "29.10Z", headcount: { min: 10, max: 19 } });
  });

  it("asks by the Subsectors' Sectors when the register refuses them on the main activity, keeping the Subsectors' companies", async () => {
    const { fetch, urls } = fakeFetch((url) => (url.searchParams.has("activite_principale") ? Response.json({ erreur: "invalid" }, { status: 400 }) : Response.json({ results: [small, elsewhere] })));

    const companies = await createFrenchRegister({ fetch }).find({ divisions: ["29", "64"], departement: "69" });

    expect(urls.map((url) => url.searchParams.get("section_activite_principale"))).toEqual([null, "C,K"]);
    expect(companies.map((company) => company.name)).toEqual(["BETA CONSEIL"]);
  });

  it("leaves out sole traders, closed companies, those under 10 employees and those of other Sectors, the largest first", async () => {
    const { fetch } = fakeFetch(() => Response.json({ results: [small, soleTrader, closed, tiny, elsewhere, acme] }));

    const companies = await createFrenchRegister({ fetch }).find({ sections: ["C"], departement: "69" });

    expect(companies.map((company) => company.siren)).toEqual(["552100554", "412345678"]);
    expect(JSON.stringify(companies)).not.toMatch(/PAULINE|MARTIN|DURAND/);
  });

  it("asks nothing without a Sector or a Subsector, and is unavailable when the register is", async () => {
    const { fetch, urls } = fakeFetch(() => new Response("busy", { status: 503 }));
    const register = createFrenchRegister({ fetch });

    expect(await register.find({ departement: "69" })).toEqual([]);
    expect(urls).toHaveLength(0);
    await expect(register.find({ sections: ["C"], departement: "69" })).rejects.toBeInstanceOf(CompanyRegisterUnavailable);
  });
});
