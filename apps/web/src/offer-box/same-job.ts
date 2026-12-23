/**
 * « Même poste » (#1385): two Job Offers that are one job published on two sites, which a Candidate's Offer box shows
 * as one card. A Provenance rule, no AI: the two agree on
 *  - their employer, read without case, accents, punctuation or legal form (« SA », « SAS », « Group »…), or their
 *    `employerDomain` when both give one;
 *  - their title, read without case, accents, punctuation or gender suffix (« H/F », « F/H », « (H/F) », « M/F », « H/F/X »);
 *  - their place, read without case, accents, punctuation or department (« Paris (75) », « Paris 75 », « Paris »);
 *  - their contract type, or one of them gives none.
 * Without an employer or a title, nothing is the same job. Never applied to the shared Job Offers themselves (ADR-0013):
 * only to the cards of one Candidate's Offer box.
 *
 *   sameJob({ title: "Acheteur H/F", employer: "Ferlac SA", location: "Paris (75)" }, { title: "Acheteur (F/H)", employer: "FERLAC", location: "Paris" }); // true
 */

/** What « même poste » reads of a Job Offer. */
export interface SameJobFacts {
  title: string;
  employer?: string | null;
  employerDomain?: string | null;
  location?: string | null;
  contractType?: string | null;
}

/** Lower case, no accents, `.` dropped (« S.A.S. » is « sas »), any other punctuation a space, spaces collapsed. */
function plain(text: string | null | undefined, before: (lowered: string) => string = (lowered) => lowered): string {
  const lowered = (text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return before(lowered)
    .replace(/\./g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Legal forms and group words an employer's name is read without. */
const LEGAL_FORMS = new Set(["sa", "sas", "sasu", "sarl", "eurl", "snc", "sca", "sci", "se", "group", "groupe", "gmbh", "ag", "ltd", "limited", "inc", "llc", "plc", "bv", "nv", "spa", "co"]);

const employerOf = (employer: string | null | undefined) =>
  plain(employer)
    .split(" ")
    .filter((word) => word && !LEGAL_FORMS.has(word))
    .join(" ");

/** « H/F », « F/H », « (H/F) », « M/F », « H/F/X »… */
const GENDER_SUFFIX = /\(?\b[hfm]\s*\/\s*[hfm](?:\s*\/\s*(?:x|d|nb))?\b\)?/g;

const titleOf = (title: string) => plain(title, (lowered) => lowered.replace(GENDER_SUFFIX, " "));

/** A department or postal code: « (75) », « 75 », « 75008 ». */
const DEPARTMENT = /\b(?:\d{2,3}|\d{5})\b/g;

const placeOf = (location: string | null | undefined) => plain(location, (lowered) => lowered.replace(DEPARTMENT, " "));

const domainOf = (domain: string | null | undefined) => (domain ?? "").trim().toLowerCase().replace(/^www\./, "");

function sameEmployer(a: SameJobFacts, b: SameJobFacts): boolean {
  const [one, other] = [employerOf(a.employer), employerOf(b.employer)];
  if (!one || !other) return false;
  if (one === other) return true;
  const [oneDomain, otherDomain] = [domainOf(a.employerDomain), domainOf(b.employerDomain)];
  return oneDomain !== "" && oneDomain === otherDomain;
}

/** Whether `a` and `b` are « même poste ». */
export function sameJob(a: SameJobFacts, b: SameJobFacts): boolean {
  const title = titleOf(a.title);
  if (!title || title !== titleOf(b.title)) return false;
  if (!sameEmployer(a, b)) return false;
  if (placeOf(a.location) !== placeOf(b.location)) return false;
  return !a.contractType || !b.contractType || a.contractType === b.contractType;
}

/** `items` with only the first of each job (« même poste »): what a list shows once, however many sites publish it. */
export function oneOfEachJob<T>(items: readonly T[], factsOf: (item: T) => SameJobFacts): T[] {
  const kept: T[] = [];
  for (const item of items) if (!kept.some((first) => sameJob(factsOf(first), factsOf(item)))) kept.push(item);
  return kept;
}
