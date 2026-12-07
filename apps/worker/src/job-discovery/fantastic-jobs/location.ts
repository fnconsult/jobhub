/**
 * A Search Criteria location as Fantastic.jobs' `location` filter names places (#1305): since its move to
 * `locations_normalized`, the filter looks places up by their geocode.earth names, which name a place in full,
 * in English where it has an English name, with its country: « Lyon, Auvergne-Rhône-Alpes, France ».
 * A Candidate's location is French, often short (« Lyon », « Lyon (69) », « Rhône », « IDF »): it is named here
 * with its région and France, compared without case, accents or punctuation.
 *
 *   searchLocation("Lyon (69)")  // "Lyon, Auvergne-Rhône-Alpes, France"
 *   searchLocation("Rhône")      // "Rhône, Auvergne-Rhône-Alpes, France"
 *   searchLocation("IDF")        // "Île-de-France, France"
 *   searchLocation("")           // "France"
 *   searchLocation("Genève")     // "Genève": a place it does not know is left as written
 *
 * The régions' English names (Brittany, Normandy, Corsica, Occitania, French Guiana, Réunion) are the ones
 * geocode.earth's Who's On First gives; a city keeps its French name and its accents. See docs/research/issue-1305.md.
 */

/** A text as places are compared: lower case, no accents, words split on anything else ("Côte-d'Or" is "cote d or"). */
const keyOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(" ");

const FRANCE = "France";

/** France's régions by INSEE code: the name the filter knows them by, and the other names a Candidate may give. */
const REGIONS: Record<string, { name: string; aliases: string[] }> = {
  "11": { name: "Île-de-France", aliases: ["idf", "region parisienne"] },
  "24": { name: "Centre-Val de Loire", aliases: ["centre"] },
  "27": { name: "Bourgogne-Franche-Comté", aliases: ["burgundy franche comte"] },
  "28": { name: "Normandy", aliases: ["normandie"] },
  "32": { name: "Hauts-de-France", aliases: [] },
  "44": { name: "Grand Est", aliases: [] },
  "52": { name: "Pays de la Loire", aliases: [] },
  "53": { name: "Brittany", aliases: ["bretagne"] },
  "75": { name: "Nouvelle-Aquitaine", aliases: [] },
  "76": { name: "Occitania", aliases: ["occitanie"] },
  "84": { name: "Auvergne-Rhône-Alpes", aliases: ["aura"] },
  "93": { name: "Provence-Alpes-Côte d'Azur", aliases: ["paca", "sud"] },
  "94": { name: "Corsica", aliases: ["corse"] },
  "01": { name: "Guadeloupe", aliases: [] },
  "02": { name: "Martinique", aliases: [] },
  "03": { name: "French Guiana", aliases: ["guyane", "guyane francaise"] },
  "04": { name: "Réunion", aliases: ["la reunion"] },
  "06": { name: "Mayotte", aliases: [] },
};

/** France's départements by code: their name and their région's code. */
const DEPARTEMENTS: Record<string, [name: string, region: string]> = {
  "01": ["Ain", "84"], "02": ["Aisne", "32"], "03": ["Allier", "84"], "04": ["Alpes-de-Haute-Provence", "93"],
  "05": ["Hautes-Alpes", "93"], "06": ["Alpes-Maritimes", "93"], "07": ["Ardèche", "84"], "08": ["Ardennes", "44"],
  "09": ["Ariège", "76"], "10": ["Aube", "44"], "11": ["Aude", "76"], "12": ["Aveyron", "76"],
  "13": ["Bouches-du-Rhône", "93"], "14": ["Calvados", "28"], "15": ["Cantal", "84"], "16": ["Charente", "75"],
  "17": ["Charente-Maritime", "75"], "18": ["Cher", "24"], "19": ["Corrèze", "75"], "2A": ["Corse-du-Sud", "94"],
  "2B": ["Haute-Corse", "94"], "21": ["Côte-d'Or", "27"], "22": ["Côtes-d'Armor", "53"], "23": ["Creuse", "75"],
  "24": ["Dordogne", "75"], "25": ["Doubs", "27"], "26": ["Drôme", "84"], "27": ["Eure", "28"],
  "28": ["Eure-et-Loir", "24"], "29": ["Finistère", "53"], "30": ["Gard", "76"], "31": ["Haute-Garonne", "76"],
  "32": ["Gers", "76"], "33": ["Gironde", "75"], "34": ["Hérault", "76"], "35": ["Ille-et-Vilaine", "53"],
  "36": ["Indre", "24"], "37": ["Indre-et-Loire", "24"], "38": ["Isère", "84"], "39": ["Jura", "27"],
  "40": ["Landes", "75"], "41": ["Loir-et-Cher", "24"], "42": ["Loire", "84"], "43": ["Haute-Loire", "84"],
  "44": ["Loire-Atlantique", "52"], "45": ["Loiret", "24"], "46": ["Lot", "76"], "47": ["Lot-et-Garonne", "75"],
  "48": ["Lozère", "76"], "49": ["Maine-et-Loire", "52"], "50": ["Manche", "28"], "51": ["Marne", "44"],
  "52": ["Haute-Marne", "44"], "53": ["Mayenne", "52"], "54": ["Meurthe-et-Moselle", "44"], "55": ["Meuse", "44"],
  "56": ["Morbihan", "53"], "57": ["Moselle", "44"], "58": ["Nièvre", "27"], "59": ["Nord", "32"],
  "60": ["Oise", "32"], "61": ["Orne", "28"], "62": ["Pas-de-Calais", "32"], "63": ["Puy-de-Dôme", "84"],
  "64": ["Pyrénées-Atlantiques", "75"], "65": ["Hautes-Pyrénées", "76"], "66": ["Pyrénées-Orientales", "76"], "67": ["Bas-Rhin", "44"],
  "68": ["Haut-Rhin", "44"], "69": ["Rhône", "84"], "70": ["Haute-Saône", "27"], "71": ["Saône-et-Loire", "27"],
  "72": ["Sarthe", "52"], "73": ["Savoie", "84"], "74": ["Haute-Savoie", "84"], "75": ["Paris", "11"],
  "76": ["Seine-Maritime", "28"], "77": ["Seine-et-Marne", "11"], "78": ["Yvelines", "11"], "79": ["Deux-Sèvres", "75"],
  "80": ["Somme", "32"], "81": ["Tarn", "76"], "82": ["Tarn-et-Garonne", "76"], "83": ["Var", "93"],
  "84": ["Vaucluse", "93"], "85": ["Vendée", "52"], "86": ["Vienne", "75"], "87": ["Haute-Vienne", "75"],
  "88": ["Vosges", "44"], "89": ["Yonne", "27"], "90": ["Territoire de Belfort", "27"], "91": ["Essonne", "11"],
  "92": ["Hauts-de-Seine", "11"], "93": ["Seine-Saint-Denis", "11"], "94": ["Val-de-Marne", "11"], "95": ["Val-d'Oise", "11"],
  "971": ["Guadeloupe", "01"], "972": ["Martinique", "02"], "973": ["Guyane", "03"], "974": ["La Réunion", "04"], "976": ["Mayotte", "06"],
};

/** Places known by another name than a département's: La Défense, a business district, is in the Hauts-de-Seine. */
const DEPARTEMENT_ALIASES: Record<string, string> = { "la defense": "92", belfort: "90" };

/** Large cities, as spelt, and their département: a Candidate names them alone (« Lyon »). */
const CITIES: Record<string, string> = {
  Paris: "75", Nanterre: "92", "Boulogne-Billancourt": "92", Versailles: "78", Lyon: "69", Villeurbanne: "69",
  Marseille: "13", "Aix-en-Provence": "13", Toulouse: "31", Nice: "06", Nantes: "44", Montpellier: "34",
  Strasbourg: "67", Bordeaux: "33", Lille: "59", Rennes: "35", Reims: "51", Toulon: "83", Grenoble: "38",
  Dijon: "21", Angers: "49", "Clermont-Ferrand": "63", "Saint-Étienne": "42", "Le Mans": "72", "Le Havre": "76",
  Rouen: "76", Brest: "29", Tours: "37", Amiens: "80", Limoges: "87", Annecy: "74", Metz: "57", Nancy: "54",
  Mulhouse: "68", Besançon: "25", Perpignan: "66", Orléans: "45", Caen: "14", Nîmes: "30", Avignon: "84",
  Poitiers: "86", Pau: "64", "La Rochelle": "17",
};

const regionsByKey = new Map<string, string>();
for (const [code, { name, aliases }] of Object.entries(REGIONS)) for (const alias of [name, ...aliases]) regionsByKey.set(keyOf(alias), code);
const departementsByKey = new Map<string, string>(Object.entries(DEPARTEMENT_ALIASES));
for (const [code, [name]] of Object.entries(DEPARTEMENTS)) departementsByKey.set(keyOf(name), code);
const citiesByKey = new Map(Object.entries(CITIES).map(([name, departement]) => [keyOf(name), { name, departement }]));

/** A place named in full: itself, its région when it has one, and France. */
const inFull = (place: string | undefined, region: string) => [place, REGIONS[region]?.name, FRANCE].filter(Boolean).join(", ");

/** A city, a département or a région, alone, in full; undefined for any other place. */
function known(text: string): string | undefined {
  const key = keyOf(text);
  if (!key) return undefined;
  if (key === keyOf(FRANCE)) return FRANCE;
  const region = regionsByKey.get(key);
  if (region) return inFull(undefined, region);
  const city = citiesByKey.get(key);
  if (city) return inFull(city.name, DEPARTEMENTS[city.departement]![1]);
  const departement = departementsByKey.get(key);
  return departement ? inFull(DEPARTEMENTS[departement]![0], DEPARTEMENTS[departement]![1]) : undefined;
}

/** The région of a département or of a région named alone. */
function regionOf(text: string): string | undefined {
  const key = keyOf(text);
  const departement = departementsByKey.get(key);
  return regionsByKey.get(key) ?? (departement ? DEPARTEMENTS[departement]![1] : undefined);
}

/** The département of a commune written with it: « Écully (69) », « Ajaccio (2A) », « 69130 Écully »; its name without it. */
function withDepartement(text: string): { name: string; departement: string } | undefined {
  const bracketed = /\(\s*(\d{2}|2[ab]|97\d)\s*\)/i.exec(text);
  const postcode = /\b(?:(97\d)\d{2}|(\d{2})\d{3})\b/.exec(text);
  // Corsica's postcodes (20xxx) do not tell 2A from 2B.
  const code = bracketed?.[1]?.toUpperCase() ?? (postcode?.[2] === "20" ? undefined : (postcode?.[1] ?? postcode?.[2]));
  if (!code || !DEPARTEMENTS[code]) return undefined;
  const name = text.replace(bracketed?.[0] ?? postcode?.[0] ?? "", " ").replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, "");
  return name ? { name, departement: code } : undefined;
}

/** The `location` searched for a Search Criteria location: in full, with its région and France; France for none. */
export function searchLocation(place: string | undefined): string {
  const written = place?.trim() ?? "";
  // « Lyon, France », « Lyon, Auvergne-Rhône-Alpes, France »: France is the country searched anyway.
  const parts = written.split(",").map((part) => part.trim()).filter(Boolean);
  while (parts.length > 1 && keyOf(parts.at(-1)!) === keyOf(FRANCE)) parts.pop();
  const text = parts.join(", ");
  if (!text) return FRANCE;

  const alone = known(text);
  if (alone) return alone;

  const commune = withDepartement(text);
  if (commune) return inFull(citiesByKey.get(keyOf(commune.name))?.name ?? commune.name, DEPARTEMENTS[commune.departement]![1]);

  // « Écully, Rhône », « Lyon, Auvergne-Rhône-Alpes »: a place followed by its département or its région.
  const [first, ...rest] = parts;
  const regions = rest.map(regionOf);
  const region = regions[0];
  if (first && region && regions.every((each) => each === region)) {
    const city = citiesByKey.get(keyOf(first));
    return inFull(city?.name ?? first, region);
  }
  return written;
}
