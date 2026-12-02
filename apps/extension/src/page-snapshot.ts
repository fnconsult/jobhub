import type { PageSnapshot } from "./job-page";

/** The site's banner and menus: a heading there (a brand's slogan, « Doing what matters starts here ») is never the posting's. */
const BANNER = "nav, [role='banner'], [role='navigation']";
const MAIN = "main, [role='main'], article";
/**
 * A job board's pane holding the posting open beside its list of results: LinkedIn's search view. The posting's
 * heading and text are read there, not among the results'.
 */
const POSTING_PANE = ".jobs-search__job-details, .scaffold-layout__detail";
/** The posting's title in LinkedIn's top card, in the detail pane of its search view or on a posting's own page. */
const TOP_CARD_TITLE = ".job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title";

/** LinkedIn, where a posting is read without what the site shows around it (#1210). */
const LINKEDIN = /(^|\.)linkedin\.com$/;
/** A LinkedIn posting's description: what the employer wrote. */
const LINKEDIN_DESCRIPTION = "#job-details, .jobs-description__content, .jobs-description-content__text";
/**
 * Who LinkedIn names beside a posting: its hiring team, a person's profile link. Never read with a posting (#1210):
 * a Job Offer is shared, and its text goes to an AI.
 */
const LINKEDIN_PEOPLE = "[class*='people-who-can-help'], [class*='hirer-card'], .jobs-poster, a[href*='/in/'], .visually-hidden";
/** More postings than this linked in a block, and it is the list of results, not the posting. */
const POSTINGS_IN_ONE = 2;

/**
 * A LinkedIn posting as the extension reads it (#1210): its top card (title, employer, place, contract, workplace) and
 * its description, never what LinkedIn shows below them (insights « Généré par Bing », « À propos de l'entreprise »,
 * its employees' posts, other postings) nor who it names. A copy, not laid out: null off LinkedIn, or when the page has
 * no description.
 */
export function linkedInPosting(document: Document): HTMLElement | null {
  if (!LINKEDIN.test(document.location.hostname)) return null;
  const description = document.querySelector<HTMLElement>(LINKEDIN_DESCRIPTION);
  if (!description) return null;
  // The posting's block: its pane, else the widest block around the description that is not the list of results.
  let block: HTMLElement = description.closest<HTMLElement>(POSTING_PANE) ?? description;
  if (block === description) {
    for (let parent = block.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (parent.querySelectorAll("a[href*='/jobs/view/']").length > POSTINGS_IN_ONE) break;
      block = parent;
    }
  }
  // The description's place in the block, followed in a copy, which keeps nothing after it.
  const path: number[] = [];
  for (let node: Element = description; node !== block; node = node.parentElement!) path.unshift([...node.parentElement!.children].indexOf(node));
  const copy = block.cloneNode(true) as HTMLElement;
  let kept: Element = copy;
  for (const index of path) kept = kept.children[index]!;
  for (let node: Element = kept; node !== copy; node = node.parentElement!) while (node.nextSibling) node.nextSibling.remove();
  copy.querySelectorAll(LINKEDIN_PEOPLE).forEach((node) => node.remove());
  return copy;
}

/** A `<header>` of the page itself (not one inside `<main>` or `<article>`, which heads the posting) is the site's banner. */
function inBanner(element: Element): boolean {
  if (element.closest(BANNER)) return true;
  const header = element.closest("header");
  return header !== null && header.parentElement?.closest(MAIN) == null;
}

/**
 * The posting's heading: the first `<h1>` of `<main>` or `<article>`, else the first one outside the site's banner.
 * Empty when the only headings are the banner's: the job page's title is then read instead (#1128).
 */
export function postingHeading(document: Document): string {
  // LinkedIn's top card names the posting even where its title is not an <h1> (#1188).
  const topCard = document.querySelector(TOP_CARD_TITLE)?.textContent?.replace(/\s+/g, " ").trim();
  if (topCard) return topCard;
  const pane = document.querySelector(POSTING_PANE);
  const headings = [...(pane ?? document).querySelectorAll("h1")].filter((heading) => (heading.textContent ?? "").trim() !== "" && !inBanner(heading));
  const heading = headings.find((candidate) => candidate.closest(MAIN)) ?? headings[0];
  return heading?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

/** Whether a page is laid out: a frame in display: none (a hidden captcha's, say) has no size. */
export function pageShown(view: Pick<Window, "innerWidth" | "innerHeight">): boolean {
  return view.innerWidth > 0 && view.innerHeight > 0;
}

/**
 * An element's text as the person reads it. A page that is not laid out gives, as its innerText, all of its text,
 * that of its scripts and styles included: it is then read without them.
 */
export function pageText(element: HTMLElement, shown: boolean): string {
  if (shown) return element.innerText ?? "";
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("script, style, noscript, template").forEach((node) => node.remove());
  copy.querySelectorAll("br, p, div, li, h1, h2, h3, h4, h5, h6, tr, section").forEach((node) => node.after("\n"));
  return (copy.textContent ?? "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}

/** What `readJobPage` needs from the page the person is viewing, read in their own browser (ADR-0002). */
export function snapshotPage(document: Document): PageSnapshot {
  const posting = linkedInPosting(document);
  const main = posting ?? document.querySelector<HTMLElement>(POSTING_PANE) ?? document.querySelector<HTMLElement>(MAIN) ?? document.body;
  const view = document.defaultView;
  return {
    url: document.location.href,
    title: document.title,
    heading: postingHeading(document),
    siteName: document.querySelector<HTMLMetaElement>("meta[property='og:site_name']")?.content ?? "",
    structuredData: [...document.querySelectorAll("script[type='application/ld+json']")].map((script) => script.textContent ?? ""),
    // The copy of a LinkedIn posting is not laid out: read as such.
    text: main ? pageText(main, posting ? false : view ? pageShown(view) : true) : "",
  };
}
