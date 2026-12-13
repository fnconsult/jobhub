/**
 * Listing pages: a page listing several postings (a job board's search results,
 * a careers site's openings) rather than describing one. Job discovery follows
 * a few of its links to the individual postings on the same site; each followed
 * link is then read like any result page (ADR-0002).
 */
import { decodeEntities, listedPostingUrls, metaRobots, readJobPosting } from "@jobhub/shared/page-reading";

/** How many postings of one listing page are followed. */
export const MAX_FOLLOWED_LINKS = 5;

/** A link to postings in general (a path segment such as "/offres-emploi/" or "/jobs/"). */
const JOB_SEGMENT =
  /^(offres?|offres?-(d-)?emplois?|emplois?|jobs?|job-offers?|postes?|annonces?|vacanc(y|ies)|careers?|carrieres?|positions?|openings?|recrutements?|detail-offre)$/i;

/** Fewer links to postings than this is a page mentioning offers (an article), not a listing page. */
const MIN_LISTED = 3;

/** A page of results, not a posting ("/page-2", "/p2"). */
const PAGINATION = /^(page|p)[-_]?\d+$/i;

/** The page's links (resolved, without fragment), in document order, leaving out those marked nofollow. */
function followableLinks(page: { url: string; html: string }): URL[] {
  const links: URL[] = [];
  for (const match of page.html.matchAll(/<a\b([^>]*)>/gi)) {
    const attributes = match[1]!;
    const rel = /\brel\s*=\s*["']([^"']*)["']/i.exec(attributes)?.[1] ?? "";
    if (/\b(nofollow|sponsored|ugc)\b/i.test(rel)) continue;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
    const value = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!value) continue;
    const url = resolve(decodeEntities(value), new URL(page.url));
    if (url) links.push(url);
  }
  return links;
}

/** The absolute address of a link, without its fragment; null when it is not a web address. */
function resolve(address: string, base: URL): URL | null {
  try {
    const url = new URL(address.trim(), base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

const site = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");

/** Whether the URL points at one posting: a slug or reference under a job segment ("/offres-emploi/5481237-daf-h-f"). */
function isPostingUrl(url: URL): boolean {
  const segments = url.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.replace(/\.(html?|php|aspx?)$/i, ""));
  const last = segments.at(-1);
  if (!last || JOB_SEGMENT.test(last) || PAGINATION.test(last)) return false;
  if (!segments.slice(0, -1).some((segment) => JOB_SEGMENT.test(segment))) return false;
  return /\d/.test(last) || /[-_]/.test(last);
}

/** What the page's links to each address say: their texts (tags left out, spaces collapsed), each once, in the page's order. */
function linkTexts(page: { url: string; html: string }): Map<string, string> {
  const texts = new Map<string, string[]>();
  for (const match of page.html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1]!);
    const value = href?.[1] ?? href?.[2] ?? href?.[3];
    const url = value ? resolve(decodeEntities(value), new URL(page.url)) : null;
    const text = decodeEntities(match[2]!.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
    if (!url || !text) continue;
    const said = texts.get(String(url)) ?? [];
    if (!said.includes(text)) texts.set(String(url), [...said, text]);
  }
  return new Map([...texts].map(([url, said]) => [url, said.join(" ")]));
}

/**
 * Every individual posting this page lists, when it is a listing page; none otherwise. Only postings on the page's
 * own site, each once, in the page's order, each with what its links say (`text`, empty when no link names it):
 * a Target Company's careers page is followed by the text of its links (#1366).
 */
export function listingPagePostings(page: { url: string; html: string }): { url: string; text: string }[] {
  if (metaRobots(page.html).some((value) => /\b(nofollow|none)\b/.test(value))) return [];
  const from = new URL(page.url);
  // A posting's own page often links to similar offers: it is still one posting, by its address or its JobPosting (#1359).
  if (isPostingUrl(from) || readJobPosting(page.html)) return [];
  const sameSite = (links: URL[]) => [...new Set(links.filter((link) => site(link) === site(from)).map(String))];
  const withTexts = (urls: string[]) => {
    const texts = linkTexts(page);
    return urls.map((url) => ({ url, text: texts.get(url) ?? "" }));
  };

  // Structured data saying the page lists postings is trusted over the look of its links.
  // Counted once each (#1359): the same posting stated twice is not a list.
  const listed = [...new Set(listedPostingUrls(page.html).flatMap((address) => resolve(address, from) ?? []).map(String))];
  if (listed.length > 1) return withTexts(sameSite(listed.map((url) => new URL(url))));

  const linked = sameSite(followableLinks(page).filter(isPostingUrl));
  return linked.length < MIN_LISTED ? [] : withTexts(linked);
}

/**
 * The links to individual postings to follow from this page, at most
 * MAX_FOLLOWED_LINKS, when it is a listing page; none otherwise. Only links on
 * the page's own site, each once, in the page's order.
 */
export function listingPageLinks(page: { url: string; html: string }): string[] {
  return listingPagePostings(page)
    .slice(0, MAX_FOLLOWED_LINKS)
    .map(({ url }) => url);
}
