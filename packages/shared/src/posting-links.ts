/**
 * Telling a posting's address from another page's (#1303), the same way in the extension (a Capture reads the posting's
 * block, not the links to other postings around it) and on the server (a link the Candidate pastes): a path segment
 * that names postings followed by one (`/jobs/<id>`, `/offres/<slug>`), or a query parameter that names one
 * (`?jobId=…`, `?currentJobId=…`, `?vjk=…`).
 */

/** Query parameters that name one posting: in a talent space's feed, a job board's results, an ATS's embed. */
const POSTING_QUERY = /^(job_?id|current_?job_?id|offer_?id|offre_?id|posting_?id|vacancy_?id|requisition_?id|vjk|jk|gh_jid|recommendation_?id)$/i;

/** A path segment that names postings, followed by one. */
const POSTING_PATH = /\/(jobs?|job-?offers?|offres?|offres-d-emploi|emplois?|postes?|annonces?|careers?|carrieres?|vacanc(y|ies)|positions?|opportunit(y|ies)|stellen(angebote)?)\/[^/?#]+/i;

const namedByQuery = (url: URL) => [...url.searchParams.keys()].some((key) => POSTING_QUERY.test(key));

/** Whether an address is a posting's: by its path, or by a query parameter naming one. */
export function isPostingAddress(url: URL): boolean {
  return POSTING_PATH.test(url.pathname) || namedByQuery(url);
}

/**
 * Whether the posting at an address is named by its query alone (`/talent/recommandations?jobId=…`), its path being
 * a list's or an app's: the page served there is the same for every posting, which the browser then opens over it.
 */
export function postingNamedByQuery(address: string): boolean {
  try {
    const url = new URL(address);
    return namedByQuery(url) && !POSTING_PATH.test(url.pathname);
  } catch {
    return false;
  }
}
