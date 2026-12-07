/**
 * The guard on a captured posting's text (#1303): whatever path captured it (the extension, a Job Offer link, Job
 * discovery, a Share capture), a Job Offer holds one posting's text, never a whole page's. `postingContentProblem` is
 * the whole interface; the extension checks before it sends, and the Job Offers API refuses what it names.
 *
 * The rule: a text is refused, never cut, when it is
 *  - `too_long`: more than POSTING_CONTENT_MAX_CHARS characters, more than any posting and more than an AI reads of a
 *    page (a cut text would still hold what surrounded the posting, and lose its end);
 *  - `several_postings`: it holds a block of other postings (« Offres similaires », « Recommandé pour vous »), or the
 *    buttons of several (« Voir l'offre » twice, « Postuler » four times), each on a line of its own.
 */

/** Over this, a captured text is not one posting's: as much as the AI reads of a page (`MAX_PAGE_CHARS`). */
export const POSTING_CONTENT_MAX_CHARS = 30_000;

export type PostingContentProblem = "too_long" | "several_postings";

/** A heading over other postings: a line of its own, short, never a sentence of the posting. */
const OTHER_POSTINGS_HEADING = new RegExp(
  [
    "^((d'|d’)?autres |nos |plus d['’])?(offres|emplois|postes|annonces|missions)( d['’]emploi)? (similaires|recommandée?s|suggérée?s|pour vous|qui (pourraient|peuvent) vous intéresser)",
    "^(ces|d'autres|d’autres) (offres|emplois|postes|annonces) (pourraient|peuvent|devraient) vous intéresser",
    "^recommandée?s? pour vous",
    "^vous (pourriez|pouvez) (aussi|également) (aimer|être intéressée?)",
    "^(similar|recommended|suggested|related|more|other) (jobs|positions|offers|roles|openings)\\b",
    "^jobs you (may|might) (be interested in|like)",
    "^people also (viewed|applied)",
  ].join("|"),
  "i",
);
const HEADING_MAX_CHARS = 60;

/** A card's button: one per posting listed, never on a posting's own page. */
const CARD_ACTION = /^(voir l['’](offre|annonce|emploi)|voir le poste|voir plus d['’]infos|view (the )?job|see (the )?job|view offer)$/i;
/** An apply button: a posting's page has one or two (top and bottom), a list of postings one per card. */
const APPLY = /^(postuler|postuler maintenant|je postule|candidater|candidature simplifiée|apply|apply now|easy apply)$/i;

const CARD_ACTIONS_IN_SEVERAL = 2;
const APPLIES_IN_SEVERAL = 4;

/** Why a captured text is not one posting's, or null when it is. */
export function postingContentProblem(content: string): PostingContentProblem | null {
  if (content.length > POSTING_CONTENT_MAX_CHARS) return "too_long";
  const lines = content.split("\n").map((line) => line.replace(/[\s\u00a0]+/g, " ").trim());
  if (lines.some((line) => line.length <= HEADING_MAX_CHARS && OTHER_POSTINGS_HEADING.test(line))) return "several_postings";
  if (lines.filter((line) => CARD_ACTION.test(line)).length >= CARD_ACTIONS_IN_SEVERAL) return "several_postings";
  if (lines.filter((line) => APPLY.test(line)).length >= APPLIES_IN_SEVERAL) return "several_postings";
  return null;
}
