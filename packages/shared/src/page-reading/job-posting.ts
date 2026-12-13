/**
 * Reading schema.org `JobPosting` structured data (JSON-LD) into Job Offer details.
 * https://schema.org/JobPosting — fields are loosely typed in the wild, so every
 * read is defensive: a field we cannot make sense of is left out.
 */
import type { ContractType, JobOfferDetails, RemoteWork, SalaryRange } from "../domain";
import { requiredYearsIn } from "../match-score";
import { zonedClock } from "../coaching-time";
import { departementOfCode, isForeignCity } from "../french-places";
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

/** Every node of this type in the page's JSON-LD, including inside `@graph` and arrays (not inside another node). */
function structuredNodes(html: string, type: string): Json[] {
  const found: Json[] = [];
  const visit = (node: unknown, depth: number) => {
    if (depth > 6) return;
    for (const item of asArray(node)) {
      if (!isObject(item)) continue;
      if (hasType(item, type)) found.push(item);
      else if (item["@graph"]) visit(item["@graph"], depth + 1);
    }
  };
  for (const block of jsonLdBlocks(html)) {
    try {
      visit(JSON.parse(block.trim().replace(/^<!\[CDATA\[|\]\]>$/g, "")), 0);
    } catch {
      // Broken JSON-LD: ignore this block, the LLM fallback can still read the page.
    }
  }
  return found;
}

/** Every JobPosting node in the page's JSON-LD. */
const jobPostingNodes = (html: string) => structuredNodes(html, "JobPosting");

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

/** A yearly salary stated under 1 000 is in thousands of euros (« 45 »: 45 000 €); under this, it is no salary at all. */
const LEAST_YEARLY_SALARY = 10_000;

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
    if (factor !== 1 || stated >= 1000) return Math.round(stated * factor);
    return stated * 1000 >= LEAST_YEARLY_SALARY ? Math.round(stated * 1000) : undefined;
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

/**
 * The Job Offer details stated by the page's single `JobPosting`, or null when
 * the page has none (or several: a list of postings is not one Job Offer).
 * `postedAt` is its `datePosted` as stated, believable or not: the caller judges it.
 */
export function readJobPosting(html: string): JobOfferDetails | null {
  const nodes = jobPostingNodes(html);
  if (nodes.length !== 1) return null;
  const posting = nodes[0]!;
  const title = text(posting.title) ?? text(posting.name);
  const description = typeof posting.description === "string" ? htmlToText(posting.description) : undefined;
  if (!title || !description) return null;

  const details: JobOfferDetails = { title, content: description };
  const employer = text(posting.hiringOrganization);
  if (employer) details.employer = employer;
  const where = location(posting);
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
 * The job title the page states (#1128): its single `JobPosting`'s `title` (or `name`), even when that node lacks the
 * description `readJobPosting` needs, else its posting's heading (`mainHeading`), never a heading of the site's banner.
 * What the AI reading of the page is told to take as the title, and what replaces a title it read otherwise.
 */
export function statedJobTitle(html: string): { title: string; from: "job_posting" | "heading" } | undefined {
  const nodes = jobPostingNodes(html);
  const posted = nodes.length === 1 ? (text(nodes[0]!.title) ?? text(nodes[0]!.name)) : undefined;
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
  const postings = jobPostingNodes(html);
  if (postings.length > 1) for (const posting of postings) if (typeof posting.url === "string") urls.push(posting.url);
  for (const list of structuredNodes(html, "ItemList")) {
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
  return urls;
}
