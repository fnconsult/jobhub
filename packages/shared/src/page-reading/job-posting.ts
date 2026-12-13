/**
 * Reading schema.org `JobPosting` structured data (JSON-LD) into Job Offer details.
 * https://schema.org/JobPosting — fields are loosely typed in the wild, so every
 * read is defensive: a field we cannot make sense of is left out.
 */
import type { ContractType, JobOfferDetails, RemoteWork, SalaryRange } from "../domain";
import { zonedClock } from "../coaching-time";
import { departementOfCode, isForeignCity } from "../french-places";
import { requiredYearsIn } from "../experience";
import { parseStatedDate } from "../posting-date";
import { normalise } from "../text";
import { decodeEntities, holdsMarkup, htmlToText, jsonLdBlocks, mainHeading } from "./html";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

function text(value: unknown): string | undefined {
  if (typeof value === "string") return decodeEntities(value).replace(/\s+/g, " ").trim() || undefined;
  if (typeof value === "number") return String(value);
  if (isObject(value)) return text(value.name);
  return undefined;
}

function hasType(node: Json, type: string): boolean {
  return asArray(node["@type"]).some((t) => typeof t === "string" && t.replace(/^.*[/:]/, "").toLowerCase() === type.toLowerCase());
}

/** How deep in a JSON-LD document a node is looked for (`@graph`, `WebPage.mainEntity`, `ItemList.itemListElement`…). */
const MAX_DEPTH = 8;

/**
 * A JSON-LD block as a site may write it, a little invalid (#1359), made JSON: wrapped in CDATA (`//<![CDATA[ … //]]>`)
 * or in an HTML comment, a line break typed raw in a string, a trailing comma. A minimal repair, never a lenient parser:
 * what it does not make valid stays broken.
 */
export function repairedJsonLd(block: string): string {
  const unwrapped = block
    .trim()
    .replace(/^(?:\/\/|\/\*)?\s*<!?\[CDATA\[\s*(?:\*\/)?/, "")
    .replace(/(?:\/\/|\/\*)?\s*\]\]>\s*(?:\*\/)?$/, "")
    // A comment saying something else than the data, then the comment marks around the data.
    .replace(/<!--(?:(?!-->)[^{[])*-->/g, "")
    .replace(/<!--|-->/g, "");
  let json = "";
  let inString = false;
  for (let at = 0; at < unwrapped.length; at++) {
    const char = unwrapped[at]!;
    if (inString) {
      if (char === "\\") {
        json += char + (unwrapped[at + 1] ?? "");
        at++;
      } else if (char === "\n") json += "\\n";
      else if (char === "\r") json += "\\r";
      else if (char === "\t") json += "\\t";
      else if (char < " ") json += " ";
      else json += char;
      if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    // A comma before a closing brace or bracket is left out.
    if (char === "," && /^\s*[}\]]/.test(unwrapped.slice(at + 1))) continue;
    json += char;
  }
  return json;
}

/** One JSON-LD block, parsed as it is, else once repaired (repairedJsonLd); undefined when broken all the same. */
function parsedJsonLd(block: string): unknown {
  for (const json of [block.trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""), repairedJsonLd(block)]) {
    try {
      return JSON.parse(json);
    } catch {
      // Tried repaired next; broken all the same, the LLM fallback can still read the page.
    }
  }
  return undefined;
}

/** The page's structured data: every node of a type, and the nodes `{"@id": …}` refers to. */
interface StructuredData {
  /**
   * Every node of this type, wherever it is (nested at most MAX_DEPTH deep), not inside another node of this type; `main`
   * when the page states it as its own: at the top of a document, in its `@graph` or as a `mainEntity`, not inside an
   * `ItemList` or another node's other field (a posting page's « offres similaires »).
   */
  nodes: (type: string) => { node: Json; main: boolean }[];
  /** The node a reference `{"@id": "#org"}` names: one stating more than its `@id` and `@type`, a named one first. */
  byId: (id: string) => Json | undefined;
}

/** The fields through which a page states its own node, not one it merely mentions. */
const MAIN_FIELDS = new Set(["@graph", "mainEntity"]);

/** A node stating more than its `@id` and `@type`: not a mere reference to another. */
const statesMore = (node: Json) => Object.keys(node).some((key) => key !== "@id" && key !== "@type");

function structuredData(html: string): StructuredData {
  const documents = jsonLdBlocks(html).map(parsedJsonLd);
  const ids = new Map<string, Json>();
  type Found = { type: string; into: { node: Json; main: boolean }[] };
  const walk = (node: unknown, depth: number, main: boolean, found?: Found) => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1, main, found);
      return;
    }
    if (!isObject(node)) return;
    if (found && hasType(node, found.type)) {
      found.into.push({ node, main });
      return;
    }
    const id = node["@id"];
    if (!found && typeof id === "string" && statesMore(node) && (!ids.has(id) || (text(ids.get(id)!.name) === undefined && text(node.name) !== undefined))) ids.set(id, node);
    for (const [key, value] of Object.entries(node)) if (key !== "@context") walk(value, depth + 1, main && MAIN_FIELDS.has(key), found);
  };
  for (const document of documents) walk(document, 0, true);
  return {
    nodes: (type) => {
      const into: Found["into"] = [];
      for (const document of documents) walk(document, 0, true, { type, into });
      return into;
    },
    byId: (id) => ids.get(id),
  };
}

const sameStated = (a: unknown, b: unknown) => a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether two JobPosting nodes state the same posting (#1359): the same title at no different `url`, and the same `url`,
 * `@id` or description. Two identical ld+json tags, a node in `@graph` and again as the page's `mainEntity`
 * are one posting; a listing whose postings all state the page's own `url` (or a template's `@id`) is still several.
 */
function samePosting(a: Json, b: Json): boolean {
  if (!sameStated(a.title ?? a.name, b.title ?? b.name)) return false;
  if (typeof a.url === "string" && typeof b.url === "string" && a.url !== b.url) return false;
  return sameStated(a.url, b.url) || sameStated(a["@id"], b["@id"]) || sameStated(a.description, b.description);
}

/**
 * Every JobPosting node the page states, each posting once (#1359): those it states as its own (`main`), else, when it
 * states none so, those nested elsewhere (an ItemList's).
 */
function jobPostingNodes(html: string, data = structuredData(html)): Json[] {
  const found = data.nodes("JobPosting");
  const own = found.filter(({ main }) => main);
  const kept: Json[] = [];
  for (const { node } of own.length ? own : found) if (!kept.some((other) => samePosting(other, node))) kept.push(node);
  return kept;
}

/** France and its overseas départements, as an `addressCountry` names them (ISO 3166 codes or names). */
const FRENCH_COUNTRIES = new Set(["fr", "fra", "france", "gp", "glp", "mq", "mtq", "gf", "guf", "re", "reu", "yt", "myt"]);
const isFrench = (country: string) => FRENCH_COUNTRIES.has(country.trim().toLowerCase());

/**
 * A commune with the département its code tells (« Antony (92) »): only for a code French in form, its postcode or its
 * INSEE code, and a commune that is not a large foreign city; else the commune alone (« Berlin », not « Berlin (10) »,
 * a commune of the Aube, #1365).
 */
function withDepartementOfCode(locality: string, code: string): string {
  const departement = departementOfCode(code.replace(/\s+cedex\b.*$/i, ""));
  return departement && !isForeignCity(locality) ? `${locality} (${departement})` : locality;
}

/** « 12 rue Exemple, 69100 Villeurbanne, France » → « Villeurbanne (69) »: the street left out (#1354). */
function writtenAddress(address: string): string | undefined {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  const at = parts.findIndex((part) => /^\d{5}\s+\S/.test(part));
  const read = at < 0 ? null : /^(\d{5})\s+(.+?)(?:\s+cedex\b.*)?$/i.exec(parts[at]!);
  if (!read) return text(address);
  const [, postalCode = "", locality = ""] = read;
  const country = parts.length > at + 1 ? parts[parts.length - 1] : undefined;
  if (country && !isFrench(country)) return `${locality}, ${country}`;
  return withDepartementOfCode(locality, postalCode);
}

function location(posting: Json): string | undefined {
  for (const place of asArray(posting.jobLocation)) {
    if (!isObject(place)) continue;
    const address = place.address;
    if (typeof address === "string") return writtenAddress(address);
    if (!isObject(address)) {
      const name = text(place.name);
      if (name) return name;
      continue;
    }
    const locality = text(address.addressLocality);
    const postalCode = text(address.postalCode);
    const region = text(address.addressRegion);
    const country = text(address.addressCountry);
    // Abroad, the postcode is left out: « Berlin (10115) » would read as a commune of the Aube (#1354).
    if (locality && country && !isFrench(country)) return `${locality}, ${country}`;
    // « Antony (92) »: the département, not the code, which may be the commune's INSEE code (#1354).
    if (locality) return postalCode ? withDepartementOfCode(locality, postalCode) : locality;
    if (region) return region;
  }
  return undefined;
}

/** An internship or a work-study contract: none of the Candidate's contract types (CONTRACT_TYPES) is one. */
const NO_CONTRACT_TYPE = /\bintern(?:ship)?\b|\bstage\b|alternance|apprenti(?:ssage)?|apprentice|work[-_ ]?study/;

/**
 * The contract type the posting's `employmentType` (one, or a list) names: schema.org's values (TEMPORARY is a CDD) or
 * the posting's own words (« Contrat à durée indéterminée »). None for an internship or a work-study contract, even when
 * it is also called TEMPORARY: the domain has no such contract type.
 */
function contractType(posting: Json): ContractType | undefined {
  const types = asArray(posting.employmentType).map((value) => (typeof value === "string" ? normalise(value) : ""));
  if (types.some((type) => NO_CONTRACT_TYPE.test(type))) return undefined;
  for (const type of types) {
    if (/\bcdi\b|permanent|duree indeterminee/.test(type)) return "cdi";
    if (/\bcdd\b|fixed term|temporary|duree determinee/.test(type)) return "cdd";
    if (/freelance|contractor|independant/.test(type)) return "freelance";
    if (/interim/.test(type)) return "interim";
  }
  return undefined;
}

function remoteWork(posting: Json): RemoteWork | undefined {
  return asArray(posting.jobLocationType).some((t) => typeof t === "string" && /telecommute/i.test(t)) ? "full_remote" : undefined;
}

/**
 * How many times a year a salary per this unit is paid. A Job Offer's salary is a yearly one (SalaryRange): a salary per
 * HOUR, DAY or WEEK says nothing of a year's (how many hours, days or weeks?), so it is left out on purpose, never read
 * as a yearly one.
 */
const PER_YEAR: Record<string, number> = { YEAR: 1, ANNUAL: 1, YEARLY: 1, MONTH: 12, MONTHLY: 12 };

/** A yearly salary stated under 1 000 is in thousands of euros (« 45 »: 45 000 €); under this, it is no salary at all (a monthly one in thousands either). */
const LEAST_YEARLY_SALARY = 10_000;

/**
 * A monthly amount stated under 20 is in thousands of euros (« 3,5 »: 3 500 € a month, never 3,50 €), at most 20 k€ a
 * month; from 20 to 999, it is no monthly salary at all, read neither as euros nor as thousands (#1359).
 */
const MOST_MONTHLY_THOUSANDS = 20;

const isEuro = (currency: string) => /^(?:eur|euros?|€)$/i.test(currency.trim());

/**
 * An amount as postings write it: a number, or « 45000 », « 45 000 », « 45.000 », « 45,000 » (a thousands separator,
 * not a decimal point), « 45,5 » (a decimal comma), « 45000€ », « 55 k€ ». Undefined when it is not a positive amount.
 */
function amount(value: unknown): number | undefined {
  let number: number | undefined;
  if (typeof value === "number") number = value;
  else if (typeof value === "string") {
    const written = value.replace(/[\s\u00a0\u202f]/g, "").replace(/€|eur(?:os?)?/gi, "");
    const thousands = /k$/i.test(written);
    const figures = written.replace(/k$/i, "");
    const grouped = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(figures);
    number = Number(grouped ? figures.replace(/[.,]/g, "") : figures.replace(",", ".")) * (thousands ? 1000 : 1);
  }
  return number !== undefined && Number.isFinite(number) && number > 0 ? number : undefined;
}

/**
 * The gross annual salary in euros one stated amount gives (a `MonetaryAmount`, a `MonetaryAmountDistribution` or a
 * bare number in the posting's `salaryCurrency`), when it is in euros and per year or per month.
 */
function statedSalary(stated: unknown, postingCurrency: string | undefined): SalaryRange | undefined {
  const money: Json = isObject(stated) ? stated : { value: stated };
  if (!isEuro(text(money.currency) ?? postingCurrency ?? "EUR")) return undefined;
  // The amounts are in its `value` (a QuantitativeValue), or on the amount itself (minValue, maxValue, a distribution's median).
  const quantity: Json = isObject(money.value) ? money.value : money;
  const factor = PER_YEAR[(text(quantity.unitText) ?? text(money.unitText) ?? "YEAR").toUpperCase()];
  if (!factor) return undefined;
  const annual = (stated: number | undefined) => {
    if (stated === undefined) return undefined;
    if (stated >= 1000) return Math.round(stated * factor);
    if (factor !== 1 && stated >= MOST_MONTHLY_THOUSANDS) return undefined;
    // In thousands of euros (« 45 » a year, « 3,5 » a month: 3 500 €, #1359), else no salary at all.
    const inThousands = Math.round(stated * 1000 * factor);
    return inThousands >= LEAST_YEARLY_SALARY ? inThousands : undefined;
  };
  const one = amount(quantity.value) ?? amount(quantity.median);
  const low = annual(amount(quantity.minValue) ?? one);
  const high = annual(amount(quantity.maxValue) ?? one);
  if (low === undefined && high === undefined) return undefined;
  // Some postings give the ends the wrong way round.
  const [min, max] = low !== undefined && high !== undefined && low > high ? [high, low] : [low, high];
  const range: SalaryRange = {};
  if (min !== undefined) range.min = min;
  if (max !== undefined) range.max = max;
  return range;
}

/**
 * The gross annual salary in euros the posting states: its first `baseSalary` we can read (it may list several), else its
 * `estimatedSalary`.
 */
function salary(posting: Json): SalaryRange | undefined {
  const currency = text(posting.salaryCurrency);
  for (const stated of [...asArray(posting.baseSalary), ...asArray(posting.estimatedSalary)]) {
    const range = statedSalary(stated, currency);
    if (range) return range;
  }
  return undefined;
}

/** Longer than this, it is a sentence about the job, not a skill. */
const MAX_SKILL_CHARS = 120;

/** A bullet at the start of a line: the one `htmlToText` writes before a list item, or one a site typed. */
const BULLET = /^[-•*–·▪◦]\s+/;

/** Whether a skills string is HTML, in clear or escaped once more (`&lt;li&gt;`): one skill per item, prose around them. */
const writtenAsHtml = (skill: string) => /<[a-z][^>]*>/i.test(skill) || holdsMarkup(decodeEntities(skill));

function skills(posting: Json): string[] | undefined {
  const items = asArray(posting.skills).flatMap((skill) => {
    if (typeof skill !== "string") return text(skill) ?? [];
    const lines = htmlToText(skill)
      .split("\n")
      .map((line) => line.replace(BULLET, ""));
    // A plain string, unless one of a list, often lists skills separated by commas, or one per line.
    return writtenAsHtml(skill) || Array.isArray(posting.skills) ? lines : lines.flatMap((line) => line.split(/\s*[,;]\s*/));
  });
  const kept = items.map((item) => item.replace(/[\s.,;:]+$/, "").trim()).filter((item) => item && item.length <= MAX_SKILL_CHARS);
  return kept.length ? kept : undefined;
}

/**
 * The years of experience the posting's `experienceRequirements` asks for: its `monthsOfExperience`, or its text (a
 * string, or the requirement's description) read as a posting's text is (requiredYearsIn).
 *
 * Months are rounded down to whole years (18 months: 1 year, not 2): a Candidate meets the requirement with at least as
 * many years as asked, so rounding up would ask more than the posting does and count a Candidate with 18 months short.
 * Rounding down never asks more of the Candidate than the posting states.
 */
function experienceYears(posting: Json): number | undefined {
  for (const requirement of asArray(posting.experienceRequirements)) {
    const months = isObject(requirement) ? amount(requirement.monthsOfExperience) : undefined;
    if (months !== undefined) return Math.floor(months / 12);
    const said = isObject(requirement) ? (requirement.description ?? requirement.name) : requirement;
    const written = typeof said === "string" && /<[a-z][^>]*>/i.test(said) ? htmlToText(said) : text(said);
    const years = written === undefined ? undefined : requiredYearsIn(written);
    if (years !== undefined) return years;
  }
  return undefined;
}

/** The job title a posting states (its `title`, else its `name`), without the HTML some sites write in it (#1359). */
function postingTitle(posting: Json): string | undefined {
  const title = text(posting.title) ?? text(posting.name);
  return title && /<\/?[a-z][^>]*>/i.test(title) ? htmlToText(title).replace(/\s+/g, " ").trim() || undefined : title;
}

/** A posting's description: written in HTML or as text, or a TextObject's `text` (#1359). */
function description(posting: Json): string | undefined {
  const stated = isObject(posting.description) ? (posting.description.text ?? posting.description.description) : posting.description;
  return typeof stated === "string" ? htmlToText(stated) || undefined : undefined;
}

/**
 * The employer the posting names: its `hiringOrganization`, or the first of a list that has a name; a reference
 * (`{"@id": "#org"}`) read in the node of the page it names (#1359).
 */
function hiringOrganization(posting: Json, data: StructuredData): string | undefined {
  for (const organization of asArray(posting.hiringOrganization)) {
    const reference = isObject(organization) && typeof organization["@id"] === "string" && organization.name === undefined;
    const name = text(reference ? (data.byId(organization["@id"] as string) ?? organization) : organization);
    if (name) return name;
  }
  return undefined;
}

/** The posting's places, one per address: a place listing several addresses gives as many places (#1359). */
function places(posting: Json): unknown[] {
  return asArray(posting.jobLocation).flatMap((place) =>
    isObject(place) && Array.isArray(place.address) ? place.address.map((address: unknown) => ({ ...place, address })) : [place],
  );
}

/** The country of an address stating nothing else (#1359): « France » for France, else the country as stated. */
function countryOnly(posting: Json): string | undefined {
  for (const place of places(posting)) {
    const country = isObject(place) && isObject(place.address) ? text(place.address.addressCountry) : undefined;
    if (country) return isFrench(country) ? "France" : country;
  }
  return undefined;
}

/**
 * The Job Offer details stated by the page's single `JobPosting`, or null when
 * the page has none (or several: a list of postings is not one Job Offer).
 * `postedAt` is its `datePosted` as stated, believable or not: the caller judges it.
 */
export function readJobPosting(html: string): JobOfferDetails | null {
  const data = structuredData(html);
  const nodes = jobPostingNodes(html, data);
  if (nodes.length !== 1) return null;
  const posting = nodes[0]!;
  const title = postingTitle(posting);
  const content = description(posting);
  if (!title || !content) return null;

  const details: JobOfferDetails = { title, content };
  const employer = hiringOrganization(posting, data);
  if (employer) details.employer = employer;
  const where = location({ ...posting, jobLocation: places(posting) }) ?? countryOnly(posting);
  if (where) details.location = where;
  const contract = contractType(posting);
  if (contract) details.contractType = contract;
  const remote = remoteWork(posting);
  if (remote) details.remoteWork = remote;
  const pay = salary(posting);
  if (pay) details.salary = pay;
  const asked = skills(posting);
  if (asked) details.skills = asked;
  const years = experienceYears(posting);
  if (years !== undefined) details.requiredExperienceYears = years;
  const posted = parseStatedDate(text(posting.datePosted));
  if (posted) details.postedAt = posted;
  return details;
}

/**
 * Every place the page's single `JobPosting` states (#1360), each written as `readJobPosting` writes its one place: a
 * posting at several sites (`jobLocation` a list, or one place with several addresses) is at each of them. Empty when
 * the page states no posting, several, or no place. For the Employer lookup's matching only: a Job Offer keeps one place.
 */
export function jobPostingLocations(html: string): string[] {
  const nodes = jobPostingNodes(html);
  if (nodes.length !== 1) return [];
  const posting = nodes[0]!;
  const written = places(posting).map((place) => location({ ...posting, jobLocation: [place] }));
  return [...new Set(written.filter((place): place is string => place !== undefined))];
}

/**
 * The job title the page states (#1128): its single `JobPosting`'s `title` (or `name`), even when that node lacks the
 * description `readJobPosting` needs, else its posting's heading (`mainHeading`), never a heading of the site's banner.
 * What the AI reading of the page is told to take as the title, and what replaces a title it read otherwise.
 */
export function statedJobTitle(html: string): { title: string; from: "job_posting" | "heading" } | undefined {
  const nodes = jobPostingNodes(html);
  const posted = nodes.length === 1 ? postingTitle(nodes[0]!) : undefined;
  if (posted) return { title: posted, from: "job_posting" };
  const heading = headingTitle(mainHeading(html), siteName(html));
  return heading ? { title: heading, from: "heading" } : undefined;
}

/** The site's own name, as its `og:site_name` gives it. */
function siteName(html: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/\bproperty\s*=\s*["']?og:site_name\b/i.test(tag)) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const name = content ? decodeEntities(content[1] ?? content[2] ?? "").replace(/\s+/g, " ").trim() : "";
    if (name) return name;
  }
  return undefined;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A careers page's own heading, never one posting's (« Open Roles », « Nous rejoindre »): it states no job title (#1154).
 */
const CAREERS_HEADING =
  /^(?:open (?:roles|positions)|current (?:openings|opportunities|vacancies)|job (?:openings|opportunities)|(?:all |our )?(?:jobs|careers?|vacancies|openings)|join (?:us|our team|the team)|we'?re hiring|work with us|(?:nos )?offres(?: d'emploi)?|offres? d'emploi|carri[eè]res?|nous rejoindre|rejoignez[- ]nous|recrutement|nous recrutons|on recrute|postuler|candidature spontan[ée]e)$/i;

/** The gender marker French and German postings put after the job title: « H/F », « F/H/X », « (M/F/D) », « m/w/d ». */
const GENDER_MARKER = /\(?\s*\b[HFMW]\s*\/\s*[HFMW](?:\s*\/\s*[XDN])?\b\s*\)?/i;

/**
 * What a posting's heading gives as its job title (#1154). A job board's `<h1>` often goes on past the title:
 *  - after the gender marker, the employer or the recruiting firm (« Head Of Legal H/F Team.is », « … H/F - Ikigaï »):
 *    the title ends with the marker;
 *  - the site's own name at its end (`site`, its `og:site_name`), with no marker before it: it is left out;
 *  - a parenthesis the page cut off (« … PME industrielles (m »): it is left out;
 *  - a careers page's own heading (« Open Roles »): no title at all.
 */
export function headingTitle(heading: string | undefined, site?: string): string | undefined {
  if (!heading) return undefined;
  let title = heading.replace(/\s+/g, " ").trim();
  const marker = GENDER_MARKER.exec(title);
  if (marker && marker.index > 0) title = title.slice(0, marker.index + marker[0].length).trim();
  else if (site) title = title.replace(new RegExp(`(?:\\s+[-–—|:,·@]|\\s+(?:chez|at))?\\s+${escapeRegExp(site)}$`, "i"), "").trim() || title;
  title = title.replace(/\s*\([^()]*$/, "").replace(/[\s\-–—|:,·]+$/, "").trim();
  if (!title || CAREERS_HEADING.test(title)) return undefined;
  return title;
}

/** How many JobPosting nodes the page carries (more than one means a list of postings). */
export function countJobPostings(html: string): number {
  return jobPostingNodes(html).length;
}

/** The time zone of a posting's date and time stated without one: Jobbbox reads French postings. */
const POSTING_TIME_ZONE = "Europe/Paris";

/** The instant a wall clock in POSTING_TIME_ZONE names (« 2026-12-31T18:00:00 »), DST included; NaN when it is none. */
function postingZoneInstant(wallClock: string): number {
  const asUtc = Date.parse(`${wallClock}Z`);
  if (Number.isNaN(asUtc)) return NaN;
  const offset = (instant: number) => Date.parse(`${zonedClock(new Date(instant), POSTING_TIME_ZONE)}Z`) - instant;
  // Twice: the offset at the first guess may not be the one at the instant, around a change of time.
  return asUtc - offset(asUtc - offset(asUtc));
}

/**
 * When the page's single `JobPosting` stops being valid (its `validThrough`),
 * or null when it states none we can read. Without a time zone, it is Paris
 * time, never the server's (#1358); a date without a time means the end of
 * that day.
 */
export function jobPostingValidThrough(html: string): Date | null {
  const nodes = jobPostingNodes(html);
  if (nodes.length !== 1) return null;
  const value = text(nodes[0]!.validThrough)?.replace(/^(\d{4}-\d{2}-\d{2})[ T](?=\d{2}:\d{2})/, "$1T");
  if (!value) return null;
  const local = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59` : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value) ? value : undefined;
  const instant = local ? postingZoneInstant(local) : Date.parse(value);
  return Number.isNaN(instant) ? null : new Date(instant);
}

/**
 * The addresses of the postings the page's structured data lists, as stated
 * (possibly relative): the `url` of each of several JobPostings, and each
 * posting of an ItemList. None when the page describes a single posting.
 */
export function listedPostingUrls(html: string): string[] {
  const urls: string[] = [];
  const data = structuredData(html);
  const postings = jobPostingNodes(html, data);
  if (postings.length > 1) for (const posting of postings) if (typeof posting.url === "string") urls.push(posting.url);
  for (const { node: list } of data.nodes("ItemList")) {
    for (const element of asArray(list.itemListElement)) {
      if (typeof element === "string") urls.push(element);
      if (!isObject(element)) continue;
      const item = element.item;
      // A listed item that is something else than a posting (an article, a product) is not followed.
      if (isObject(item) && !hasType(item, "JobPosting")) continue;
      const url = isObject(item) ? (item.url ?? item["@id"]) : (element.url ?? item);
      if (typeof url === "string") urls.push(url);
    }
  }
  return [...new Set(urls)];
}
