/**
 * Whether the server can tell one posting apart on a page it read (#1303), before any AI reads it: a signed-in talent
 * space shows the posting in the browser, over its feed, and serves the server an app's empty shell or the feed alone.
 * `noIsolablePosting` is the whole interface; the page then gives no Job Offer, and the Candidate is told none could be
 * told apart (never the whole page's text kept).
 */
import { isPostingAddress, postingNamedByQuery } from "../posting-links";
import { decodeEntities, htmlToText } from "./html";
import { countJobPostings } from "./job-posting";

export type NoIsolablePosting = "app_shell" | "listing";

/** Below this much readable text, a page whose content a script mounts is the app's shell, not a posting. */
const APP_SHELL_MAX_TEXT = 200;
/** An app's mount point left empty, or a note asking for JavaScript: the content comes from a script. */
const APP_MOUNT = [
  /<div\b[^>]*\bid\s*=\s*["']?(root|app|__next|__nuxt|q-app|svelte|main-app|application)\b["']?[^>]*>\s*<\/div>/i,
  /<noscript\b[^>]*>[\s\S]*?javascript[\s\S]*?<\/noscript>/i,
  /<(app-root|my-app)\b[^>]*>\s*<\/\1>/i,
];
/** More postings than this linked from the page, and it lists postings. */
const POSTINGS_IN_ONE = 2;

/** How many other postings a page links to, its links read against its address. */
function linkedPostings(html: string, address: string): number {
  const own = address.split("#")[0];
  const found = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    try {
      const url = new URL(decodeEntities(match[1] ?? match[2] ?? match[3] ?? ""), address);
      url.hash = "";
      if (/^https?:$/.test(url.protocol) && url.href !== own && isPostingAddress(url)) found.add(url.href);
    } catch {
      // Not an address: not a posting.
    }
  }
  return found.size;
}

/**
 * Why no single posting can be told apart on the page read at `address`, or null when one may be:
 *  - `app_shell`: the page is an app's shell (an empty mount point, a note asking for JavaScript) with next to no text;
 *  - `listing`: the posting is named by the address's query alone (`?jobId=…`) and the page links to several postings:
 *    the list it is opened over in a browser, the same for every posting.
 * A page that states one JobPosting can always be read.
 */
export function noIsolablePosting(html: string, address: string): NoIsolablePosting | null {
  if (countJobPostings(html) === 1) return null;
  if (htmlToText(html).length < APP_SHELL_MAX_TEXT && APP_MOUNT.some((mount) => mount.test(html))) return "app_shell";
  if (postingNamedByQuery(address) && (countJobPostings(html) > 1 || linkedPostings(html, address) > POSTINGS_IN_ONE)) return "listing";
  return null;
}
