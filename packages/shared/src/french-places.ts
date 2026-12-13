/**
 * France's places as written in a location (« Lyon (69) », « 69003 Lyon », « Rhône », « IDF »): its régions,
 * départements and large cities, compared without case, accents or punctuation. Read by the worker's Fantastic.jobs
 * location filter (job-discovery/fantastic-jobs/location.ts), by the Employer lookup's matching of places (ADR-0136)
 * and by the Match Score's location criterion (#1354).
 *
 *   frenchPlaceOf("69003 Lyon")   // { kind: "commune", commune: "lyon", departement: "69" }
 *   frenchPlaceOf("Rhône (69)")   // { kind: "departement", departement: "69" }
 *   frenchPlaceOf("IDF")          // { kind: "region", region: "11" }
 *   departementOfPlace(place)     // the département a place is in, when it tells it
 */

/** A text as places are compared: lower case, no accents, words split on anything else ("Côte-d'Or" is "cote d or"). */
export const keyOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join(" ");

export const FRANCE = "France";

/** France's régions by INSEE code: the name the filter knows them by, and the other names a Candidate may give. */
export const REGIONS: Record<string, { name: string; aliases: string[] }> = {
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
export const DEPARTEMENTS: Record<string, [name: string, region: string]> = {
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
export const DEPARTEMENT_ALIASES: Record<string, string> = { "la defense": "92", belfort: "90" };

/** Large cities, as spelt, and their département: a Candidate names them alone (« Lyon »). */
export const CITIES: Record<string, string> = {
  Paris: "75", Nanterre: "92", "Boulogne-Billancourt": "92", Versailles: "78", Lyon: "69", Villeurbanne: "69",
  Marseille: "13", "Aix-en-Provence": "13", Toulouse: "31", Nice: "06", Nantes: "44", Montpellier: "34",
  Strasbourg: "67", Bordeaux: "33", Lille: "59", Rennes: "35", Reims: "51", Toulon: "83", Grenoble: "38",
  Dijon: "21", Angers: "49", "Clermont-Ferrand": "63", "Saint-Étienne": "42", "Le Mans": "72", "Le Havre": "76",
  Rouen: "76", Brest: "29", Tours: "37", Amiens: "80", Limoges: "87", Annecy: "74", Metz: "57", Nancy: "54",
  Mulhouse: "68", Besançon: "25", Perpignan: "66", Orléans: "45", Caen: "14", Nîmes: "30", Avignon: "84",
  Poitiers: "86", Pau: "64", "La Rochelle": "17",
};

/**
 * Foreign countries and US states, as a location may name them after a city (« Paris, US », « Paris, Texas »): their
 * names in French and English and their usual codes. A location naming one is abroad, whatever city it names (#1365).
 * Not every country: those Jobbbox's postings name. Never a French name (Vienne, Maine…).
 */
const FOREIGN_COUNTRIES = [
  "us", "usa", "united states", "united states of america", "etats unis", "uk", "gb", "united kingdom", "royaume uni",
  "england", "angleterre", "scotland", "ecosse", "ireland", "irlande", "de", "deu", "germany", "allemagne",
  "deutschland", "es", "esp", "spain", "espagne", "espana", "it", "ita", "italy", "italie", "italia", "be", "bel",
  "belgium", "belgique", "ch", "che", "switzerland", "suisse", "schweiz", "lu", "lux", "luxembourg", "nl", "nld",
  "netherlands", "pays bas", "nederland", "pt", "prt", "portugal", "at", "austria", "autriche", "pl", "poland",
  "pologne", "se", "sweden", "suede", "dk", "denmark", "danemark", "norway", "norvege", "finland", "finlande", "greece",
  "grece", "ca", "can", "canada", "quebec", "ma", "mar", "morocco", "maroc", "tn", "tunisia", "tunisie", "dz",
  "algeria", "algerie", "sn", "senegal", "ci", "cote d ivoire", "ivory coast", "mc", "monaco", "ae", "uae",
  "united arab emirates", "emirats arabes unis", "sg", "singapore", "singapour", "jp", "japan", "japon", "cn", "china",
  "chine", "india", "inde", "brazil", "bresil", "mexico", "mexique", "australia", "australie", "israel", "turkey",
  "turquie",
  // US states named after a city, and the codes Jobbbox's postings write.
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma",
  "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont",
  "virginia", "washington", "west virginia", "wisconsin", "wyoming", "tx", "ny", "nj", "fl", "il", "wa", "az", "nc",
  "pa", "oh", "mi", "mn", "ga", "va",
];

/**
 * Large foreign cities a posting names without its country, written with a code that looks like a French postcode
 * (« Berlin 10115 », « Milano 20121 »): never a French commune of that département (#1365). None is a French large
 * city's homonym (Valence, Vienne are left out).
 */
const FOREIGN_CITIES = [
  "berlin", "munich", "munchen", "hamburg", "hambourg", "frankfurt", "francfort", "koln", "cologne", "stuttgart",
  "dusseldorf", "madrid", "barcelona", "barcelone", "sevilla", "seville", "bilbao", "milano", "milan", "roma", "rome",
  "torino", "turin", "napoli", "naples", "london", "londres", "manchester", "edinburgh", "dublin", "bruxelles",
  "brussels", "antwerpen", "anvers", "geneve", "geneva", "zurich", "lausanne", "basel", "bale", "amsterdam",
  "rotterdam", "lisboa", "lisbonne", "wien", "vienna", "warszawa", "varsovie", "praha", "prague", "budapest",
  "stockholm", "copenhagen", "copenhague", "oslo", "helsinki", "athens", "athenes", "istanbul", "new york",
  "san francisco", "los angeles", "chicago", "boston", "austin", "seattle", "montreal", "toronto", "casablanca",
  "tunis", "alger", "dakar", "abidjan", "dubai", "singapore", "singapour", "tokyo",
];

const foreignCountryKeys = new Set(FOREIGN_COUNTRIES);
const foreignCityKeys = new Set(FOREIGN_CITIES);

/** Whether `part` of a location names a foreign country or a US state, its postcode left out (« TX 75460 »). */
export const namesForeignCountry = (part: string) => foreignCountryKeys.has(keyOf(part).replace(/(?: [a-z]?\d[a-z0-9]*)+$/, ""));

/** Whether `name` is a large foreign city, written in its language, in French or in English (« Milano », « Milan »). */
export const isForeignCity = (name: string) => foreignCityKeys.has(keyOf(name));

export const regionsByKey = new Map<string, string>();
for (const [code, { name, aliases }] of Object.entries(REGIONS)) for (const alias of [name, ...aliases]) regionsByKey.set(keyOf(alias), code);
export const departementsByKey = new Map<string, string>(Object.entries(DEPARTEMENT_ALIASES));
for (const [code, [name]] of Object.entries(DEPARTEMENTS)) departementsByKey.set(keyOf(name), code);
export const citiesByKey = new Map(Object.entries(CITIES).map(([name, departement]) => [keyOf(name), { name, departement }]));

/** The région of a département or of a région named alone. */
export function regionOf(text: string): string | undefined {
  const key = keyOf(text);
  const departement = departementsByKey.get(key);
  return regionsByKey.get(key) ?? (departement ? DEPARTEMENTS[departement]![1] : undefined);
}

/** The département of a commune written with it: « Écully (69) », « Ajaccio (2A) », « 69130 Écully »; its name without it. */
export function withDepartement(text: string): { name: string; departement: string } | undefined {
  const bracketed = /\(\s*(\d{2}|2[ab]|97\d)\s*\)/i.exec(text);
  const postcode = /\b(?:(97\d)\d{2}|(\d{2})\d{3})\b/.exec(text);
  // Corsica's postcodes (20xxx) do not tell 2A from 2B.
  const code = bracketed?.[1]?.toUpperCase() ?? (postcode?.[2] === "20" ? undefined : (postcode?.[1] ?? postcode?.[2]));
  if (!code || !DEPARTEMENTS[code]) return undefined;
  const name = text.replace(bracketed?.[0] ?? postcode?.[0] ?? "", " ").replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, "");
  return name ? { name, departement: code } : undefined;
}

/**
 * The département of a commune's five-character code, its postcode or its INSEE code (some sites state the one for
 * the other): its first two digits, three overseas (97x), and for Corsica 2A or 2B (INSEE codes say it; postcodes
 * 200xx–201xx are Corse-du-Sud, the others Haute-Corse). Undefined for a code that names no département.
 *
 *   departementOfCode("92002") // "92"
 *   departementOfCode("20200") // "2B"
 *   departementOfCode("97400") // "974"
 */
export function departementOfCode(code: string): string | undefined {
  const written = code.trim().toUpperCase();
  const corsican = /^(2[AB])\d{3}$/.exec(written)?.[1];
  if (corsican) return corsican;
  if (!/^\d{5}$/.test(written)) return undefined;
  const departement = written.startsWith("97") ? written.slice(0, 3) : written.startsWith("20") ? (written < "20200" ? "2A" : "2B") : written.slice(0, 2);
  return DEPARTEMENTS[departement] ? departement : undefined;
}

/** What a location names: a commune (its key, and its département when the location or the city tells it), a département, a région, or France. */
export type FrenchPlace =
  | { kind: "commune"; commune: string; departement: string | null }
  | { kind: "departement"; departement: string }
  | { kind: "region"; region: string }
  | { kind: "france" };

/** A commune's key: its words without an arrondissement (« Lyon 3e », « Paris 8e arrondissement »), « cedex » or « St » for « Saint ». */
function communeKey(name: string): string {
  return keyOf(name)
    .replace(/\bcedex( \d+)?\b/g, "")
    .replace(/ \d{1,2}(?: ?(?:er|e|eme|ieme))?(?: arrondissement)?$/, "")
    .replace(/\bste\b/g, "sainte")
    .replace(/\bst\b/g, "saint")
    .replace(/\s+/g, " ")
    .trim();
}

/** A département named alone: its name, its code (« 69 », « (69) »). */
function departementAlone(text: string): string | undefined {
  const key = keyOf(text);
  const code = /^\(?\s*(\d{2}|2[ab]|97\d)\s*\)?$/i.exec(text.trim())?.[1]?.toUpperCase();
  if (code && DEPARTEMENTS[code]) return code;
  return departementsByKey.get(key);
}

/** A commune named `name`, its département from what follows it, else from its city's. */
function commune(name: string, departement: string | null): FrenchPlace | null {
  const key = communeKey(name);
  if (!key) return departement ? { kind: "departement", departement } : null;
  return { kind: "commune", commune: key, departement: departement ?? citiesByKey.get(key)?.departement ?? null };
}

/**
 * What the location `text` names, as places are compared (an email's and a posting's): France, a région or a
 * département named alone (Paris is its commune), else a commune, with its département when its postcode, its bracket,
 * what follows it (« Écully, Rhône ») or the city tells it; a large foreign city without the département its code looks
 * like. Null for an empty location, or one that names a foreign country or a US state (« Paris, Texas »).
 */
export function frenchPlaceOf(text: string | undefined): FrenchPlace | null {
  const parts = (text ?? "").split(/[,·|]/).map((part) => part.trim()).filter(Boolean);
  while (parts.length > 1 && keyOf(parts.at(-1)!) === keyOf(FRANCE)) parts.pop();
  if (parts.length === 0) return null;
  // « Paris, US », « Paris, Texas »: abroad, a French city's homonym (#1365).
  if (parts.slice(1).some(namesForeignCountry)) return null;
  const whole = parts.join(", ");
  if (keyOf(whole) === keyOf(FRANCE)) return { kind: "france" };
  if (!citiesByKey.has(keyOf(whole))) {
    const region = regionsByKey.get(keyOf(whole));
    if (region) return { kind: "region", region };
    const departement = departementAlone(whole);
    if (departement) return { kind: "departement", departement };
  }
  const written = withDepartement(parts[0]!);
  if (written) {
    // « Berlin (10) », « 10115 Berlin »: a foreign postcode, not the Aube (#1365).
    if (isForeignCity(written.name)) return commune(written.name, null);
    const named = departementAlone(written.name) === written.departement || regionsByKey.has(keyOf(written.name));
    return named ? { kind: "departement", departement: written.departement } : commune(written.name, written.departement);
  }
  const [first, ...rest] = parts;
  const following = rest.map((part) => departementAlone(part)).find((code) => code !== undefined) ?? null;
  return commune(first!, following);
}

/** The département a place is in, when it tells it. */
export function departementOfPlace(place: FrenchPlace): string | null {
  return place.kind === "commune" || place.kind === "departement" ? place.departement : null;
}

/** The région a place is in, when it tells it. */
export function regionOfPlace(place: FrenchPlace): string | null {
  if (place.kind === "region") return place.region;
  const departement = departementOfPlace(place);
  return departement ? (DEPARTEMENTS[departement]?.[1] ?? null) : null;
}

/** A place's département or région is known, or it is France: it is in France, as far as places can tell. */
const knownInFrance = (place: FrenchPlace) => place.kind === "france" || regionOfPlace(place) !== null;

/**
 * Whether the location `offer` lies within the location `wanted` by France's geography: the same commune, or in the
 * département, the région or France `wanted` names. False when either is not read as a French place whose
 * département or région is known (a foreign city, a commune named alone that is not a large city): compare those
 * another way. Pure, no request.
 *
 *   isWithinPlace("Antony (92002)", "Île-de-France") // true
 *   isWithinPlace("Lyon 3e", "Rhône")                // true
 *   isWithinPlace("Antony (92)", "Paris (75)")       // false
 */
export function isWithinPlace(offer: string, wanted: string): boolean {
  const [where, area] = [frenchPlaceOf(offer), frenchPlaceOf(wanted)];
  if (!where || !area || !knownInFrance(where)) return false;
  switch (area.kind) {
    case "france":
      return true;
    case "region":
      return regionOfPlace(where) === area.region;
    case "departement":
      return departementOfPlace(where) === area.departement;
    case "commune":
      return where.kind === "commune" && where.commune === area.commune && (area.departement === null || where.departement === area.departement);
  }
}
