// Preloaded into the worker (NODE_OPTIONS=--import) by e2e/target-company-search.spec.ts (#1214), AFTER
// e2e/support/fake-reference-data.mjs (the ROME open data: the jobs of each Domain), whose fetch it wraps. It stands in
// for what the Candidate's « Rechercher des entreprises » reaches, nothing else:
//  - France Travail's token endpoint, granting La Bonne Boite;
//  - La Bonne Boite's /recherche: LBB_COUNT companies for E2E_TCS_TAG, « LBB <n> <tag> », SIREN E2E_TCS_SIREN_BASE + n,
//    best hiring potential first; the first one is also in the register (« both »);
//  - the company register (recherche-entreprises.api.gouv.fr): asked by activity and place, REGISTER_COUNT active
//    companies of 10 employees or more, « REG <n> <tag> », SIREN E2E_TCS_SIREN_BASE + 100 + n, the largest first, and
//    the first La Bonne Boite one again; asked by SIREN, each of them and each of La Bonne Boite's a company;
//  - geo.api.gouv.fr's communes: Lyon is 69123, in the Rhône (69).
// Every request is appended to E2E_TCS_LOG as one JSON line { url, method, body }.
import { appendFileSync } from "node:fs";

const next = globalThis.fetch;
const tag = process.env.E2E_TCS_TAG ?? "local";
const logFile = process.env.E2E_TCS_LOG;
const base = Number(process.env.E2E_TCS_SIREN_BASE ?? 400_000_000);
export const LBB_COUNT = 15;
export const REGISTER_COUNT = 15;

const json = (data, status = 200) => Response.json(data, { status });
const sirenOf = (n) => String(base + n);
const lbb = Array.from({ length: LBB_COUNT }, (_, index) => ({
  siret: `${sirenOf(index + 1)}00011`,
  company_name: `LBB ${index + 1} ${tag}`,
  naf_label: "Conseil pour les affaires",
  city: "Lyon",
  hiring_potential: 99 - index,
  headcount_min: 20,
  headcount_max: 49,
}));
const registerRecord = (siren, name, tranche) => ({
  siren,
  nom_complet: name,
  nom_raison_sociale: name,
  nature_juridique: "5710",
  etat_administratif: "A",
  activite_principale: "29.10Z",
  tranche_effectif_salarie: tranche,
  siege: { adresse: "1 RUE DE LYON 69001 LYON", libelle_commune: "LYON" },
  dirigeants: [{ nom: "PERSONNE", prenoms: "PRIVEE", qualite: "Président de SAS", type_dirigeant: "personne physique" }],
  finances: null,
  complements: { est_entrepreneur_individuel: false },
});
const registered = [
  registerRecord(sirenOf(1), `LBB 1 ${tag}`, "53"),
  ...Array.from({ length: REGISTER_COUNT }, (_, index) => registerRecord(sirenOf(101 + index), `REG ${index + 1} ${tag}`, index < 5 ? "42" : "21")),
];

function serve(url, body) {
  if (url.hostname === "entreprise.francetravail.fr") {
    const scope = new URLSearchParams(body).get("scope") ?? "";
    return json({ access_token: `tcs-token-${tag}`, token_type: "Bearer", expires_in: 1499, scope });
  }
  if (url.hostname === "api.francetravail.io" && url.pathname === "/partenaire/labonneboite/v2/recherche") return json({ hits: lbb.length, items: lbb });
  if (url.origin === "https://recherche-entreprises.api.gouv.fr" && url.pathname === "/search") {
    const q = url.searchParams.get("q");
    if (q !== null) {
      const siren = q.replace(/\s/g, "");
      const named = [...registered, ...lbb.map((company) => registerRecord(company.siret.slice(0, 9), company.company_name, "12"))].find((company) => company.siren === siren);
      return json({ results: named ? [named] : [], page: 1, per_page: 10, total_pages: 1 });
    }
    return json({ results: url.searchParams.get("departement") === "69" ? registered : [], page: 1, per_page: 25, total_pages: 1 });
  }
  if (url.hostname === "geo.api.gouv.fr" && url.pathname === "/communes") {
    return json(url.searchParams.get("nom")?.toLowerCase() === "lyon" ? [{ code: "69123", nom: "Lyon", codeDepartement: "69" }] : []);
  }
  return null;
}

globalThis.fetch = async (input, init = {}) => {
  const request = input instanceof Request ? input : new Request(String(input), init);
  const url = new URL(request.url);
  const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.clone().text();
  if (logFile) appendFileSync(logFile, JSON.stringify({ url: url.toString(), method: request.method, body }) + "\n");
  return serve(url, body) ?? next(input, init);
};
