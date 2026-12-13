/**
 * The years of experience a posting's text asks of the Candidate: what the Match Score compares with the CV's, and what
 * a JobPosting's `experienceRequirements` gives when written as text (page-reading/job-posting.ts).
 */
import { normalise } from "./text";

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
 * Words just before the years (normalised) saying they are not the Candidate's experience (#1359):
 *  - a contract's length: « CDD de 2 ans, expérience… », « contrat d'une durée de 2 ans »;
 *  - the employer's age: « notre expérience reconnue depuis 15 ans », « nous existons depuis 15 ans »;
 *  - the employer's own experience: « notre expérience de 15 ans », « our 20 years of expertise ».
 * Each said right before the years: « Pour renforcer notre expertise, vous avez 5 ans d'expérience » asks for 5.
 */
const NOT_THE_CANDIDATES = [
  /\b(?:cdd|contrat|contract|mission|interim)(?: d une (?:duree|periode)(?: \p{L}+)?)? (?:de|d|of|for|sur) $/u,
  /\b(?:notre|nos|leur|leurs|our|their|existe|existons|fondee|creee|accompagne|accompagnons)(?: \p{L}+){0,4} (?:depuis|since)(?: \p{L}+){0,2} $/u,
  /\b(?:notre|nos|leur|leurs|our|their) $/u,
  /\b(?:notre|nos|leur|leurs|our|their) (?:\p{L}+ )?(?:experiences?|expertises?) (?:de |d |of )?(?:plus de |more than |over )?$/u,
];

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
        const before = words.slice(0, match.index + match[0].search(/\d/));
        if (years <= MAX_YEARS_FROM_TEXT && !NOT_THE_CANDIDATES.some((said) => said.test(before))) return years;
      }
    }
  }
  return undefined;
}
