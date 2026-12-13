/**
 * The Employer lookup's matching (ADR-0136): which of the postings read at the company an alert names is that alert's
 * offer, by rules only, never by an AI. A posting is the offer when all of these hold:
 *  - its title is the email's once both are normalised (case, accents, punctuation, « H/F » and gender marks, the words
 *    that tell no jobs apart);
 *  - one of its places (a posting at several sites is at each, #1360) is the email's commune, or in the email's
 *    département (or région) when the email names only that; a fully remote posting matches an email saying télétravail;
 *  - it is no older than the posting age rule (30 days). A posting dated after the email was received is still the
 *    offer (#1360): a site that redates its postings every day states a later `datePosted` for the same posting.
 * Only one posting may match: several (the same job reposted, or listed twice under two addresses) give none.
 *
 *   matchEmployerPosting({ title, location, excerpt }, postings, { now }); // { found } | { notFound: "no_posting" | "several_postings" }
 */
import { isPostingTooOld, type JobOfferDetails } from "@jobhub/shared";
import { citiesByKey, DEPARTEMENTS, departementOfPlace, FRANCE, frenchPlaceOf, REGIONS, regionOf, regionOfPlace, withDepartement, type FrenchPlace } from "@jobhub/shared/french-places";

/** A posting read at an employer: its own address, and what it states. */
export interface FoundPosting {
  url: string;
  details: JobOfferDetails;
  /** Its organisation's URL, when a job feed states one (Fantastic.jobs' `organization_url`, #1318): its Official domain `feed`. */
  employerUrl?: string;
  /** Every place it states, when more than one (#1360): `details.location` keeps the first, the matching reads each. */
  locations?: string[];
}

/** What the email says of the offer: its words, as the AI read them. */
export interface AlertOffer {
  title: string;
  location?: string;
  contract?: string;
  excerpt?: string;
}

export type EmployerMatch = { found: FoundPosting } | { notFound: "no_posting" | "several_postings" };

/** A gender mark: « H/F », « (F/H/X) », « M/W/D », « Homme/Femme ». */
const GENDER_MARKS = /\(?\b(?:[hfmw]\s*\/\s*[hfmw](?:\s*\/\s*[xdn])?|homme\s*\/\s*femme|femme\s*\/\s*homme)\b\)?/gi;
/** A feminine ending written beside the masculine: « Ingénieur(e) », « Technicien·ne », « Directeur.rice ». */
const FEMININE_ENDINGS = /(?:\((?:e|ne|se|euse|rice|trice|ère|ere)\)|[·.](?:e|ne|se|euse|rice|trice|ère|ere)\b)/gi;
/** Words that tell no jobs apart: articles, prepositions, the contract or the gender. */
const FILLER_WORDS = new Set(["de", "du", "des", "d", "la", "le", "les", "l", "un", "une", "et", "en", "a", "au", "aux", "pour", "sur", "par", "avec", "h", "f", "x", "cdi", "cdd", "poste", "offre", "emploi", "job"]);

/** A job title as titles are compared: its telling words, lower case, without accents, in order. */
export function normalisedJobTitle(title: string): string {
  return title
    .replace(GENDER_MARKS, " ")
    .replace(FEMININE_ENDINGS, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !FILLER_WORDS.has(word))
    .join(" ");
}

/** Whether two job titles are the same once normalised. */
export function sameJobTitle(a: string, b: string): boolean {
  const left = normalisedJobTitle(a);
  return left !== "" && left === normalisedJobTitle(b);
}

/** Words saying the job is done remotely. */
const REMOTE = /t[ée]l[ée][- ]?travail|full[- ]?remote|\bremote\b|100\s*%\s*(?:[àa] distance|remote)|[àa] distance/i;

/** Whether the email says the offer is in télétravail. */
const saysRemote = (offer: AlertOffer) => [offer.location, offer.contract, offer.excerpt].some((words) => words !== undefined && REMOTE.test(words));

/** Words saying how the job is done, which name no place: télétravail, or « hybride ». */
const WORK_MODE = new RegExp(`[\\s(–-]*(?:${REMOTE.source}|\\bhybri(?:de|d)\\b)[^,)]*\\)?`, "gi");

/** The email's place as written, its work mode words left out (« Lyon - télétravail partiel », « Lyon (69) - Hybride » are Lyon). */
const placeWritten = (offer: AlertOffer): string | undefined => offer.location?.replace(WORK_MODE, " ").replace(/\s+/g, " ").trim();

/** The email's place, as places are compared. */
const emailPlace = (offer: AlertOffer): FrenchPlace | null => frenchPlaceOf(placeWritten(offer));

/**
 * The place a search for the email's offer is made at (Fantastic.jobs', #1318): the one matchEmployerPosting reads,
 * named so that `searchLocation` writes it in full (« Lyon (69) », « Rhône », « Île-de-France »), France when the email
 * names none (its offer in télétravail). Never the email's other words, which no place filter knows.
 */
export function searchedPlace(offer: AlertOffer): string {
  const place = emailPlace(offer);
  switch (place?.kind) {
    case undefined:
    case "france":
      return FRANCE;
    case "region":
      return REGIONS[place.region]!.name;
    case "departement":
      return DEPARTEMENTS[place.departement]![0];
    case "commune": {
      // Its name as the email spells it (a large city's as Jobbbox spells it: « Lyon 3e » is Lyon), with its département,
      // else with the région written after it (LinkedIn's « Courbevoie, Île-de-France, France »): a bare commune
      // Jobbbox does not know is not a name the filter knows.
      const [first = "", ...rest] = (placeWritten(offer) ?? "").split(/[,·|]/);
      const name = citiesByKey.get(place.commune)?.name ?? withDepartement(first)?.name ?? first.trim();
      if (place.departement) return `${name} (${place.departement})`;
      const region = rest.map(regionOf).find((code) => code !== undefined);
      return region ? `${name}, ${REGIONS[region]!.name}` : name;
    }
  }
}

/** Whether a posting's place is the email's: its commune, or within the département or région the email names alone. */
function samePlace(email: FrenchPlace | null, posting: FrenchPlace | null): boolean {
  if (!email || !posting) return false;
  switch (email.kind) {
    case "commune":
      return posting.kind === "commune" && posting.commune === email.commune && (email.departement === null || posting.departement === null || posting.departement === email.departement);
    case "departement":
      return departementOfPlace(posting) === email.departement;
    case "region":
      return regionOfPlace(posting) === email.region;
    case "france":
      return false;
  }
}

/**
 * Whether a posting could ever be placed as the email's offer by matchEmployerPosting: the email names a commune, a
 * département or a région, or says télétravail. Without either (no place, or only France), none can.
 */
export function hasMatchablePlace(offer: AlertOffer): boolean {
  const place = emailPlace(offer);
  return (place !== null && place.kind !== "france") || saysRemote(offer);
}

/** The one posting that is the alert's offer, or why none is (see above). */
export function matchEmployerPosting(offer: AlertOffer, postings: readonly FoundPosting[], when: { now: Date }): EmployerMatch {
  const place = emailPlace(offer);
  const remote = saysRemote(offer);
  const matching = new Map<string, FoundPosting>();
  for (const posting of postings) {
    const { details } = posting;
    if (!sameJobTitle(offer.title, details.title)) continue;
    const placed = (remote && details.remoteWork === "full_remote") || [details.location, ...(posting.locations ?? [])].some((where) => samePlace(place, frenchPlaceOf(where)));
    if (!placed) continue;
    if (isPostingTooOld(details.postedAt, when.now)) continue;
    matching.set(posting.url, posting);
  }
  if (matching.size === 0) return { notFound: "no_posting" };
  if (matching.size > 1) return { notFound: "several_postings" };
  return { found: [...matching.values()][0]! };
}
