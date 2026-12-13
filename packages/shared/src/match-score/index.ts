/**
 * Match Score: how well a CV (Master or Tailored) fits a Job Offer, 0–100,
 * with an explained breakdown. Pure and synchronous, so the web app and the
 * extension's Guest flow compute it the same way, without an account.
 */
import type { ContractType, CvContent, JobOfferDetails, SalaryRange, SearchCriteria } from "../domain";
import { isWithinPlace } from "../french-places";
import { normalise } from "../text";


export type CriterionStatus = "match" | "partial" | "mismatch" | "unknown";

export interface SkillsBreakdown {
  status: CriterionStatus;
  /** The Job Offer's skills the CV shows, as the Job Offer writes them. */
  covered: string[];
  /** The Job Offer's skills the CV does not show. */
  missing: string[];
  /**
   * The skills the Job Offer calls a plus (« un plus », « un atout », « nice to have ») that the CV does not show: said,
   * but never counted against it (#1210). One the CV shows is in `covered`. Unset when there is none.
   */
  optional?: string[];
}

export interface SeniorityBreakdown {
  status: CriterionStatus;
  /** Years from the CV's earliest dated job to its latest (today for a current job). */
  cvYears?: number;
  /** Years of experience the Job Offer asks for. */
  requiredYears?: number;
}

/**
 * One criterion compared with the Search Criteria: what the Job Offer says, and
 * what is wanted, any one of which is enough (ADR-0025). Left out when nothing is
 * wanted. A Match Score kept from before ADR-0025 holds a single wanted value:
 * read it with `wantedValues`.
 */
export interface CriterionBreakdown<T> {
  status: CriterionStatus;
  offer?: T;
  wanted?: T[] | T;
}

/** What a criterion wants, as a list, whether the Match Score is new or kept from before ADR-0025. */
export function wantedValues<T>(criterion: CriterionBreakdown<T>): T[] {
  const { wanted } = criterion;
  if (wanted === undefined) return [];
  return Array.isArray(wanted) ? wanted : [wanted];
}

/** The Job Offer's salary range against the Search Criteria's minimum salary. */
export interface SalaryBreakdown {
  status: CriterionStatus;
  offer?: SalaryRange;
  wanted?: number;
}

export interface MatchScore {
  /** 0–100 over the known criteria; 0 when none is known (see `matchScoreReliability`: then it is not computable). */
  score: number;
  breakdown: {
    skills: SkillsBreakdown;
    seniority: SeniorityBreakdown;
    location: CriterionBreakdown<string>;
    salary: SalaryBreakdown;
    contractType: CriterionBreakdown<ContractType>;
  };
  /**
   * Set when the Job Offer's text was to be read for the details its structured data lacks (the
   * second phase of a Match Score) and could not be: the score uses only what the Job Offer states.
   */
  offerTextUnread?: true;
}

/**
 * How far a Match Score can be trusted, from the weight of its known criteria:
 *  - "not_computable": no criterion is known, so there is no score to show (never 0 / 100);
 *  - "partial": the known criteria weigh less than `RELIABLE_KNOWN_WEIGHT`, so it is shown as partial;
 *  - "reliable": otherwise.
 */
export type MatchScoreReliability = "reliable" | "partial" | "not_computable";

export interface MatchInput {
  cv: CvContent;
  jobOffer: JobOfferDetails;
  /** The Profile's Search Criteria; for a Guest without them, the CV's own location is used. */
  searchCriteria?: SearchCriteria;
  /** For a current job ("2015 – aujourd'hui"). Defaults to now. */
  today?: Date;
}

/**
 * Skills that mean the same thing: common French/English equivalents and abbreviations.
 * Each line is one skill; any of its wordings on the CV covers any other in the Job Offer.
 * Wordings are compared in skill form (see `words`), so accents, case, plurals and
 * small words ("de la", "d'", "of the") do not need listing. A wording written in
 * capitals is an abbreviation, and only stands for its skill where the text writes it
 * in capitals too: "IA" is artificial intelligence, the "ai" of "j'ai" is not.
 */
const SYNONYMS: readonly (readonly string[])[] = [
  ["gestion de projet", "conduite de projet", "pilotage de projet", "management de projet", "project management"],
  ["gestion de la chaîne d'approvisionnement", "chaîne d'approvisionnement", "chaîne logistique", "supply chain", "supply chain management", "SCM"],
  ["P&L", "compte de résultat", "profit and loss", "profit & loss"],
  ["conduite du changement", "gestion du changement", "accompagnement du changement", "change management"],
  ["contrôle de gestion", "management control", "controlling"],
  ["comptabilité", "accounting"],
  ["trésorerie", "treasury", "cash management"],
  ["achats", "procurement", "purchasing"],
  ["logistique", "logistics"],
  ["entrepôt", "warehouse", "warehousing"],
  ["prévisions", "prévision des ventes", "forecasting", "demand planning"],
  ["S&OP", "PIC", "plan industriel et commercial", "sales and operations planning"],
  ["ressources humaines", "RH", "human resources", "HR"],
  ["paie", "payroll"],
  ["recrutement", "recruitment", "recruiting", "talent acquisition"],
  ["gestion des talents", "talent management"],
  ["management d'équipe", "encadrement d'équipe", "team management", "people management"],
  // What a skill does with its object (#1210): « Gestion des budgets » is shown by « pilotage du budget », « Coordination de
  // prestataires » by « gestion des fournisseurs ». The object is still needed in the same field of the CV.
  ["gestion", "gérer", "management", "manage", "managing", "pilotage", "piloter", "coordination", "coordonner", "coordinate", "coordinating",
    "conduite", "conduire", "encadrement", "encadrer", "animation", "animer", "supervision", "superviser", "oversight", "oversee", "orchestration",
    "orchestrer", "suivi", "responsable", "responsabilité", "responsible", "responsibility", "ownership", "handling"],
  ["budget", "budgétaire", "budgeting"],
  ["fusions acquisitions", "fusions et acquisitions", "M&A", "mergers and acquisitions"],
  ["fiscalité", "tax", "taxation"],
  ["risque", "risk"],
  ["gouvernance", "governance"],
  ["audit interne", "internal audit"],
  ["indicateurs de performance", "indicateurs clés de performance", "KPI", "key performance indicators"],
  ["business intelligence", "BI", "informatique décisionnelle"],
  ["gestion de la relation client", "CRM", "customer relationship management"],
  ["service client", "customer service"],
  ["développement commercial", "business development"],
  ["négociation", "negotiation"],
  ["ventes", "sales"],
  ["marketing digital", "marketing numérique", "digital marketing"],
  ["transformation digitale", "transformation numérique", "digital transformation", "digitalisation", "digitalization"],
  ["intelligence artificielle", "IA", "artificial intelligence", "AI"],
  ["amélioration continue", "continuous improvement"],
  ["RSE", "responsabilité sociétale des entreprises", "responsabilité sociale des entreprises", "CSR", "corporate social responsibility"],
  ["recherche et développement", "R&D", "research and development"],
  ["e-commerce", "ecommerce", "commerce en ligne"],
  ["anglais", "english"],
  ["français", "french"],
  // The words of a skill an AI reads in an English Job Offer, kept in its language (#1133), and of a French CV (#1188).
  ["équipe", "team"],
  ["croissance", "growth", "growing", "scale-up"],
  ["processus", "process", "processes"],
  ["outil", "tool", "tooling"],
  ["donnée", "data"],
  ["client", "customer", "clientèle"],
  ["réussite client", "succès client", "customer success"],
  ["automatisation", "automation", "automatiser", "automate"],
  ["tableau de bord", "tableaux de bord", "dashboard"],
  ["partie prenante", "stakeholder", "comité de pilotage", "COPIL", "steering committee", "steerco"],
  ["prestataire", "fournisseur", "intégrateur", "sous-traitant", "partenaire", "supplier", "vendor", "integrator", "subcontractor", "contractor", "partner"],
  ["vision stratégique", "stratégie", "stratégique", "strategy", "strategic", "strategic vision"],
  ["opérations", "operations", "ops"],
  ["industrialisation", "industrialiser", "scaling", "industrialization"],
  ["direction", "diriger", "leading", "leadership"],
  ["transverse", "transversal", "cross-functional", "cross functional"],
  ["interne", "internal"],
  ["flux de travail", "workflow"],
  ["capacité", "capacity"],
  ["comité de direction", "comex", "codir", "direction générale", "C-level", "executive", "dirigeant"],
  ["services professionnels", "professional services"],
  ["conseil", "consulting"],
  ["livraison", "delivery"],
  ["avant-vente", "presales", "pre-sales"],
  ["système", "system"],
  ["initiative", "chantier"],
];

/**
 * Words that say how well, or how long, a skill is held, not which skill: « Fluent English » is English,
 * « Solide expérience du pilotage » is pilotage. Left out of a Job Offer's skill before it is looked for (#1188).
 */
const QUALIFIERS = new Set(
  [
    "fluent", "fluency", "courant", "native", "bilingual", "bilingue", "excellent", "excellente", "strong", "solid", "solide", "proven", "good",
    "great", "bon", "bonne", "deep", "fort", "forte", "fast", "rapid", "rapide", "demonstrated", "confirmed", "confirme", "confirmee", "avere",
    "averee", "reconnu", "reconnue", "experience", "experienced", "experimente", "expertise", "expert", "knowledge", "connaissance", "maitrise",
    "mastery", "understanding", "familiarity", "ability", "aptitude", "skill", "competence", "background", "track", "record", "exposure",
    "exposition", "with", "avec", "to", "on", "sur", "for", "pour", "dans", "within", "un", "une", "an", "our", "your", "nos", "vos", "votre",
    "very", "highly", "tres", "high", "level", "niveau", "minimum", "year", "annee", "least", "at",
  ].map((word) => singular(word)),
);

/** Small words that do not change what a skill means: "gestion de la chaîne" is "gestion chaîne". */
const SMALL_WORDS = new Set(["a", "au", "aux", "d", "de", "des", "du", "en", "et", "l", "la", "le", "les", "and", "for", "in", "of", "the"]);

/** "Comptes" → "compte", "canaux" → "canal": the singular of a plural word of four letters or more. */
function singular(word: string): string {
  if (word.length < 4) return word;
  if (word.endsWith("aux")) return `${word.slice(0, -3)}al`;
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** A word in skill form, and whether the text wrote it in capitals, as an abbreviation is written ("IA", "S&OP"). */
interface Word {
  text: string;
  capitals: boolean;
}

/**
 * A text in skill form: normalised words, singular, without small words, with an
 * abbreviation joined by "&" kept as one word ("P&L" → "pl", "S&OP" → "sop").
 * Each word keeps whether it was written in capitals, which `normalise` alone would lose.
 */
function words(text: string): Word[] {
  const joined = text.replace(/(?<!\p{L})(\p{L}{1,2}) ?& ?(\p{L}{1,3})(?!\p{L})/gu, "$1$2");
  return joined
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .split(/[^\p{L}\p{N}+#]+/u)
    .map((raw) => ({ text: normalise(raw).trim(), capitals: /^\p{Lu}{2,}$/u.test(raw) }))
    .filter((word) => word.text && !SMALL_WORDS.has(word.text))
    .map((word) => ({ ...word, text: singular(word.text) }));
}

/** Every wording of every synonym, longest first, with the line it belongs to and whether it is an abbreviation. */
const WORDINGS = SYNONYMS.flatMap((line, index) =>
  line.map((wording) => {
    const list = words(wording);
    return { words: list.map((word) => word.text), abbreviation: list.every((word) => word.capitals), id: `~${index}` };
  }),
).sort((a, b) => b.words.length - a.words.length);

const startsWith = (list: string[], at: number, prefix: string[]) => prefix.every((word, offset) => list[at + offset] === word);

/**
 * The same words with each synonym replaced by its line, so "project management" and "gestion de projets"
 * read alike. An abbreviation only counts where it is written in capitals: "AI", not the "ai" of "j'ai".
 */
function canonical(list: Word[]): string[] {
  const texts = list.map((word) => word.text);
  const result: string[] = [];
  for (let at = 0; at < list.length; ) {
    const wording = WORDINGS.find(
      (candidate) =>
        startsWith(texts, at, candidate.words) &&
        (!candidate.abbreviation || list.slice(at, at + candidate.words.length).every((word) => word.capitals)),
    );
    result.push(wording ? wording.id : texts[at]!);
    at += wording ? wording.words.length : 1;
  }
  return result;
}

const contains = (list: string[], phrase: string[]) =>
  phrase.length > 0 && list.some((_, at) => at + phrase.length <= list.length && startsWith(list, at, phrase));

/** A CV field (or a Job Offer skill) in both forms: its own words, and its words with synonyms resolved. */
interface SkillText {
  plain: string[];
  canonical: string[];
}

function skillText(text: string): SkillText {
  const list = words(text);
  return { plain: list.map((word) => word.text), canonical: canonical(list) };
}

/** Each field of the CV that can show a skill, so a skill is never read across two fields. */
function cvFields(cv: CvContent): SkillText[] {
  return [
    cv.headline,
    cv.summary,
    ...cv.skills,
    ...cv.experience.flatMap((job) => [job.title, job.description]),
    ...cv.education.map((item) => item.degree),
    // « Anglais courant »: a language the CV lists is a skill it shows (#1188).
    ...cv.languages.map((language) => `${language.name} ${language.level}`),
  ].map(skillText);
}

/** A skill of this many words or more, once its qualifiers are left out, is a description rather than a name (#1188). */
const DESCRIBED_SKILL_WORDS = 3;

/** The share of a described skill's words one field of the CV must hold for the skill to be shown. */
const DESCRIBED_SKILL_SHARE = 2 / 3;

/**
 * The CV shows a skill when one of its fields holds the skill's words, as written or through a synonym, its
 * qualifiers left out (« Fluent English » is shown by « Anglais courant »), and in any order (« Internal tools » by
 * « outils internes »). A skill an AI read as a description (« Leading fast-growing teams », three words or more)
 * is shown by a field holding two thirds of its words: no CV writes it word for word, least of all in another
 * language (#1188).
 */
function shows(fields: SkillText[], skill: string): boolean {
  const wanted = skillText(skill);
  const named = wanted.canonical.filter((word) => !QUALIFIERS.has(word));
  const words = named.length > 0 ? named : wanted.canonical;
  if (fields.some((field) => contains(field.plain, wanted.plain) || contains(field.canonical, wanted.canonical) || contains(field.canonical, words))) {
    return true;
  }
  const distinct = [...new Set(words)];
  if (distinct.length < 2) return false;
  const needed = distinct.length < DESCRIBED_SKILL_WORDS ? distinct.length : Math.ceil(distinct.length * DESCRIBED_SKILL_SHARE);
  return fields.some((field) => distinct.filter((word) => field.canonical.includes(word)).length >= needed);
}

/**
 * How a Job Offer says a skill is a plus, not a requirement (#1210): « Secteur pharmaceutique (un plus) », « Anglais
 * apprécié », « SAP is a plus », « Nice to have: Python ». Read on the skill in normalised form.
 */
const PLUS =
  /\b(?:(?:est |serait |is |would be )?(?:un|a) (?:plus|atout|bonus)|an? asset|atout|apprecie(?:e|s|es)?|souhaite(?:e|s|es)?|souhaitable|bienvenue?|nice to have|bonus|optionnel(?:le)?|optional|idealement|ideally|(?:pas|non|not) (?:indispensable|obligatoire|required|essential|mandatory)|preferred|preferably|de preference)\b/;

/** Whether the Job Offer calls this skill a plus. */
function isPlusSkill(skill: string): boolean {
  return PLUS.test(normalise(skill));
}

/** A plus's skill without the words that call it one: « Secteur pharmaceutique (un plus) » is « Secteur pharmaceutique ». */
function withoutPlus(skill: string): string {
  return normalise(skill)
    .replace(new RegExp(PLUS.source, "g"), " ")
    .replace(/\b(mais|but)\b/g, " ");
}

function scoreSkills(cv: CvContent, jobOffer: JobOfferDetails): SkillsBreakdown {
  const fields = cvFields(cv);
  const wanted = jobOffer.skills ?? [];
  const covered = wanted.filter((skill) => shows(fields, isPlusSkill(skill) ? withoutPlus(skill) : skill));
  // A plus the CV does not show is said, never counted against it (#1210).
  const optional = wanted.filter((skill) => !covered.includes(skill) && isPlusSkill(skill));
  const missing = wanted.filter((skill) => !covered.includes(skill) && !optional.includes(skill));
  const status: CriterionStatus =
    covered.length + missing.length === 0 ? "unknown" : missing.length === 0 ? "match" : covered.length === 0 ? "mismatch" : "partial";
  return { status, covered, missing, ...(optional.length ? { optional } : {}) };
}

/** A period that runs to today: "2015 – présent", or one that only says when it began ("Depuis 2015", "Since 2015"). */
const ONGOING = /aujourd|present|actuel|en cours|ce jour|now|current|today|depuis|since/;

/**
 * The Candidate's seniority as the Match Score reads it: the span, in years, of
 * the dated jobs on the CV (an ongoing one runs to `today`); undefined when no
 * job is dated.
 */
export function yearsOfExperience(cv: Pick<CvContent, "experience">, today: Date = new Date()): number | undefined {
  const years = cv.experience.flatMap(({ period }) => periodYears(period, today));
  return years.length === 0 ? undefined : Math.max(...years) - Math.min(...years);
}

/** The years a job's period names ("2015 – 2024": 2015 and 2024), this year for an ongoing one; none when it is not dated. */
export function periodYears(period: string, today: Date = new Date()): number[] {
  const text = normalise(period);
  const years = [...text.matchAll(/\b(19|20)\d{2}\b/g)].map((match) => Number(match[0]));
  if (ONGOING.test(text)) years.push(today.getFullYear());
  return years;
}

/**
 * A number of years as postings ask for them, in normalised form: « 5 ans », « 5 années », « 5+ years », and a range
 * (« 5 à 8 ans », « 5-8 years », « entre 5 et 8 ans ») as its lower end, the least asked of the Candidate.
 */
const YEARS = String.raw`(?<![\d+])(\d{1,2})(?: (?:a|to|et) \d{1,2})? ?\+? ?(?:ans?|annees?|years?)\b`;

/** « 5-8 ans », « 5 – 8 years »: a range, written in words before the hyphen is lost (« Bac+5, 3 ans » is none). */
const HYPHENATED_RANGE = /(?<!\d)(\d{1,2}) ?[-‐–—] ?(\d{1,2})(?!\d)/g;

/** Up to that many words, the fewest first. */
const WORDS = (most: number) => String.raw`(?:\p{L}+ ){0,${most}}?`;

/**
 * Where a posting's sentence asks for years of experience: the years, then the experience (« 5 ans minimum
 * d'expérience », « 5 années d'expérience », « 5+ years of hands-on experience »), or the experience, then the years
 * (« Expérience de 5 ans minimum », « expérience significative (5 ans) »), the plural as well (« 3 ans d'expériences »).
 */
const REQUIRED_YEARS = [new RegExp(`${YEARS} ${WORDS(3)}exp(?:eriences?|ertises?)?\\b`, "gu"), new RegExp(`\\bexperiences? ${WORDS(4)}${YEARS}`, "gu")];

/** Where one sentence ends: the years and the experience it asks for are said in the same one. */
const SENTENCE_END = /[.!?;\n•]+/;

/**
 * Read from a posting's text, more years than this are not asked of a Candidate: « une société forte de plus de 30 ans
 * d'expérience », « with more than 30 years of experience » say how old the employer is (#1210).
 */
const MAX_YEARS_FROM_TEXT = 25;

/**
 * The years of experience a posting's text asks of the Candidate (#1358): the first its sentences ask for, the lower end
 * of a range; undefined when it asks for none.
 */
export function requiredYearsIn(text: string): number | undefined {
  for (const sentence of text.split(SENTENCE_END)) {
    const words = normalise(sentence.replace(HYPHENATED_RANGE, "$1 a $2"));
    for (const pattern of REQUIRED_YEARS) {
      for (const match of words.matchAll(pattern)) {
        const years = Number(match[1]);
        if (years <= MAX_YEARS_FROM_TEXT) return years;
      }
    }
  }
  return undefined;
}

function requiredYears(jobOffer: JobOfferDetails): number | undefined {
  return jobOffer.requiredExperienceYears ?? requiredYearsIn(jobOffer.content);
}

function scoreSeniority(cv: CvContent, jobOffer: JobOfferDetails, today: Date): SeniorityBreakdown {
  const breakdown: SeniorityBreakdown = { status: "unknown" };
  const has = yearsOfExperience(cv, today);
  const wanted = requiredYears(jobOffer);
  if (has !== undefined) breakdown.cvYears = has;
  if (wanted !== undefined) breakdown.requiredYears = wanted;
  if (has !== undefined && wanted !== undefined) {
    breakdown.status = has >= wanted ? "match" : has >= wanted * 0.75 ? "partial" : "mismatch";
  }
  return breakdown;
}

const RANK: Record<CriterionStatus, number> = { match: 3, partial: 2, mismatch: 1, unknown: 0 };

/**
 * Compares what the Job Offer says with each value wanted and keeps the best
 * outcome: meeting one value is enough (ADR-0025). Unknown when the Job Offer
 * says nothing or nothing is wanted.
 */
function compare<T>(offer: T | undefined, wanted: readonly T[], status: (offer: T, wanted: T) => CriterionStatus): CriterionBreakdown<T> {
  const breakdown: CriterionBreakdown<T> = { status: "unknown" };
  if (offer !== undefined) breakdown.offer = offer;
  if (wanted.length > 0) breakdown.wanted = [...wanted];
  if (offer !== undefined && wanted.length > 0) {
    breakdown.status = wanted.map((value) => status(offer, value)).reduce((best, next) => (RANK[next] > RANK[best] ? next : best));
  }
  return breakdown;
}

const blankToUndefined = (text: string | undefined) => (text?.trim() ? text.trim() : undefined);

/** The places wanted: the Search Criteria's locations, or for a Guest without them, the CV's own location. */
function wantedLocations(cv: CvContent, searchCriteria: SearchCriteria | undefined): string[] {
  const places = searchCriteria ? searchCriteria.locations : [cv.location];
  return places.map(blankToUndefined).filter((place): place is string => place !== undefined);
}

function scoreLocation(cv: CvContent, jobOffer: JobOfferDetails, searchCriteria: SearchCriteria | undefined) {
  const wanted = wantedLocations(cv, searchCriteria);
  // Fully remote, the Job Offer suits every place wanted, even when it states no location of its own (#1354).
  if (jobOffer.remoteWork === "full_remote" && !blankToUndefined(jobOffer.location) && wanted.length > 0) return { status: "match" as const, wanted };
  return compare(blankToUndefined(jobOffer.location), wantedLocations(cv, searchCriteria), (offer, wanted) => {
    if (jobOffer.remoteWork === "full_remote") return "match";
    // A French commune is in its département and its région (#1354); other places, or a commune whose département is
    // unknown, are compared as text.
    if (isWithinPlace(offer, wanted)) return "match";
    const [a, b] = [normalise(offer), normalise(wanted)];
    return a.includes(b) || b.includes(a) ? "match" : "mismatch";
  });
}

function scoreSalary(jobOffer: JobOfferDetails, searchCriteria: SearchCriteria | undefined): SalaryBreakdown {
  const range = jobOffer.salary?.min !== undefined || jobOffer.salary?.max !== undefined ? jobOffer.salary : undefined;
  const breakdown: SalaryBreakdown = { status: "unknown" };
  if (range) breakdown.offer = range;
  const wanted = searchCriteria?.minSalary;
  if (wanted !== undefined) breakdown.wanted = wanted;
  if (range && wanted !== undefined) {
    const top = Math.max(range.min ?? 0, range.max ?? 0);
    breakdown.status = top >= wanted ? "match" : top >= wanted * 0.9 ? "partial" : "mismatch";
  }
  return breakdown;
}

/** How much each criterion weighs in the score, out of 100 when all are known. */
const WEIGHTS = { skills: 40, seniority: 20, location: 15, contractType: 15, salary: 10 } as const;

function fulfilment(criterion: { status: CriterionStatus }): number {
  if ("covered" in criterion && criterion.status === "partial") {
    const { covered, missing } = criterion as SkillsBreakdown;
    return covered.length / (covered.length + missing.length);
  }
  return { match: 1, partial: 0.5, mismatch: 0, unknown: 0 }[criterion.status];
}

/** Out of 100: the known criteria of a reliable Match Score weigh at least this much (e.g. skills and seniority). */
export const RELIABLE_KNOWN_WEIGHT = 50;

/** A criterion of the Match Score. */
export type MatchCriterion = keyof MatchScore["breakdown"];

/**
 * A criterion's points: what the CV earns, out of what the criterion weighs (whole points), as the
 * Match Score's detail draws it in a bar. None when the criterion could not be compared.
 */
export function criterionPoints(breakdown: MatchScore["breakdown"], name: MatchCriterion): { earned: number; possible: number } | undefined {
  const criterion = breakdown[name];
  if (criterion.status === "unknown") return undefined;
  return { earned: Math.round(WEIGHTS[name] * fulfilment(criterion)), possible: WEIGHTS[name] };
}

/** The weight, out of 100, of the criteria the breakdown knows. */
export function knownWeight(breakdown: MatchScore["breakdown"]): number {
  return (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce((sum, name) => sum + (breakdown[name].status === "unknown" ? 0 : WEIGHTS[name]), 0);
}

/** Read from the breakdown, so a Match Score kept from before still says how far it can be trusted. */
export function matchScoreReliability({ breakdown }: Pick<MatchScore, "breakdown">): MatchScoreReliability {
  const known = knownWeight(breakdown);
  return known === 0 ? "not_computable" : known < RELIABLE_KNOWN_WEIGHT ? "partial" : "reliable";
}

/** The weighted share of the known criteria that the CV fulfils, 0–100; 0 when nothing is known. */
function overall(breakdown: MatchScore["breakdown"]): number {
  let earned = 0;
  let possible = 0;
  for (const name of Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]) {
    if (breakdown[name].status === "unknown") continue;
    earned += WEIGHTS[name] * fulfilment(breakdown[name]);
    possible += WEIGHTS[name];
  }
  return possible === 0 ? 0 : Math.round((earned / possible) * 100);
}

export function scoreMatch({ cv, jobOffer, searchCriteria, today = new Date() }: MatchInput): MatchScore {
  const skills = scoreSkills(cv, jobOffer);
  const seniority = scoreSeniority(cv, jobOffer, today);
  const location = scoreLocation(cv, jobOffer, searchCriteria);
  const salary = scoreSalary(jobOffer, searchCriteria);
  const contractType = compare(jobOffer.contractType, searchCriteria?.contractTypes ?? [], (offer, wanted) => (offer === wanted ? "match" : "mismatch"));
  const breakdown = { skills, seniority, location, salary, contractType };
  return { score: overall(breakdown), breakdown };
}
