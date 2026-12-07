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
  // A posting open in a modal over a list (a talent space's recommendations, #1303) is named by the modal's heading.
  const dialog = postingDialog(document);
  const heading = dialog ? dialogHeading(dialog) : h1Heading(document);
  return heading?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

/** The first `<h1>` of `<main>` or `<article>` (in a job board's posting pane, if any), else the first one outside the site's banner. */
function h1Heading(document: Document): Element | undefined {
  const pane = document.querySelector(POSTING_PANE);
  const headings = [...(pane ?? document).querySelectorAll("h1")].filter((heading) => (heading.textContent ?? "").trim() !== "" && !inBanner(heading));
  return headings.find((candidate) => candidate.closest(MAIN)) ?? headings[0];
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
  const view = document.defaultView;
  const shown = view ? pageShown(view) : true;
  const linkedIn = linkedInPosting(document);
  // The copy of a LinkedIn posting, or of a block without what surrounds it, is not laid out: read as such.
  const posting = linkedIn ? { block: linkedIn, copy: true } : postingBlock(document, shown);
  const snapshot: PageSnapshot = {
    url: document.location.href,
    title: document.title,
    heading: postingHeading(document),
    siteName: document.querySelector<HTMLMetaElement>("meta[property='og:site_name']")?.content ?? "",
    structuredData: [...document.querySelectorAll("script[type='application/ld+json']")].map((script) => script.textContent ?? ""),
    text: posting ? pageText(posting.block, posting.copy ? false : shown) : "",
  };
  if (!posting) snapshot.listingPage = true;
  return snapshot;
}

/**
 * The site's own furniture, never a posting's: its menus, banner and footer, cookie and consent banners, and what is
 * not read (scripts, hidden elements). A `<header>` counts only outside the posting's own block (see `isFurniture`).
 */
const FURNITURE = [
  "nav, [role='navigation'], [role='banner'], footer, [role='contentinfo'], [role='search']",
  "script, style, noscript, template, [hidden], [aria-hidden='true']",
  "[id*='cookie' i], [class*='cookie' i], [id*='consent' i], [class*='consent' i], [aria-label*='cookie' i], [id*='didomi' i], [id*='onetrust' i]",
].join(", ");
/** Where a posting sits on its own: a `<header>` inside one heads the posting, not the site. */
const POSTING_CONTAINER = "main, [role='main'], article, dialog, [role='dialog']";
/** Beside the posting, a side column is the site's (its menu, its own links), never the posting's. */
const SIDE_COLUMN = "aside, [role='complementary']";

function isFurniture(element: Element): boolean {
  if (element.matches(FURNITURE)) return true;
  return element.tagName === "HEADER" && element.parentElement?.closest(POSTING_CONTAINER) == null;
}

/** Below this much text, a block cut out of a page listing postings is not a posting: a feed's own heading, say. */
const MIN_POSTING_CHARS = 200;

/**
 * Query parameters and path segments that name one posting: a link with one, to another address than the page's, is
 * a link to another posting (a card in a list of results or recommendations, a similar offer).
 */
const POSTING_QUERY = /^(job_?id|current_?job_?id|offer_?id|offre_?id|posting_?id|vacancy_?id|requisition_?id|vjk|jk|gh_jid|recommendation_?id)$/i;
const POSTING_PATH = /\/(jobs?|job-?offers?|offres?|offres-d-emploi|emplois?|postes?|annonces?|careers?|carrieres?|vacanc(y|ies)|positions?|opportunit(y|ies)|stellen(angebote)?)\/[^/?#]+/i;

/** The address of another posting a link leads to, or null when it leads elsewhere (or to the page itself). */
function linkedPosting(link: Element, document: Document): string | null {
  let url: URL;
  try {
    url = new URL(link.getAttribute("href") ?? "", document.baseURI);
  } catch {
    return null;
  }
  url.hash = "";
  if (!/^https?:$/.test(url.protocol) || url.href === document.location.href.split("#")[0]) return null;
  return POSTING_PATH.test(url.pathname) || [...url.searchParams.keys()].some((key) => POSTING_QUERY.test(key)) ? url.href : null;
}

/** The links to other postings in the page, each with the posting's address. */
function postingLinks(document: Document): Map<Element, string> {
  const links = new Map<Element, string>();
  for (const link of document.querySelectorAll("a[href]")) {
    const posting = linkedPosting(link, document);
    if (posting) links.set(link, posting);
  }
  return links;
}

/** How many other postings an element links to. */
function postingsIn(element: Element, links: Map<Element, string>): number {
  const found = new Set<string>();
  for (const [link, url] of links) if (element.contains(link)) found.add(url);
  return found.size;
}

const textLength = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim().length;

/** Whether the person sees an element: an element in display: none, or in a closed panel, is not read. */
const notSeen = (element: Element, shown: boolean) => shown && typeof element.checkVisibility === "function" && !element.checkVisibility();

/**
 * A posting open in a modal (a dialog) over the page: a talent space's posting over its feed (#1303). A cookie or
 * consent dialog, a hidden one, or one without a heading and a posting's worth of text is not one; the last one wins.
 */
function postingDialog(document: Document): HTMLElement | null {
  const dialogs = [...document.querySelectorAll<HTMLElement>("dialog[open], [role='dialog'], [aria-modal='true']")].filter(
    (dialog) =>
      !dialog.matches(FURNITURE) &&
      !dialog.closest("[hidden], [aria-hidden='true']") &&
      !notSeen(dialog, true) &&
      dialogHeading(dialog) !== null &&
      textLength(dialog) >= MIN_POSTING_CHARS,
  );
  return dialogs.at(-1) ?? null;
}

/** A dialog's heading: the one it is labelled by, else its first. */
function dialogHeading(dialog: HTMLElement): Element | null {
  const labelledBy = dialog.getAttribute("aria-labelledby");
  const label = labelledBy ? dialog.ownerDocument.getElementById(labelledBy) : null;
  return (label && dialog.contains(label) ? label : null) ?? dialog.querySelector("h1, h2, h3");
}

/**
 * A copy of `block` without the site's furniture, what is not seen, and what `drop` names, read in the page itself
 * (the copy is not laid out).
 */
function copyWithout(block: HTMLElement, shown: boolean, drop: (element: Element) => boolean = () => false): HTMLElement {
  const copy = block.cloneNode(true) as HTMLElement;
  const copied = [...copy.querySelectorAll("*")];
  [...block.querySelectorAll("*")].forEach((element, index) => {
    if (isFurniture(element) || notSeen(element, shown) || drop(element)) copied[index]!.remove();
  });
  return copy;
}

/**
 * The block of the page that holds the posting, the part a Capture reads (#1303): never the site's menus, banner,
 * footer or cookie banner, nor other postings (a list of results or recommendations, similar offers). `copy` when it
 * is a copy cut out of the page. Null when the page lists several postings and none can be told apart from them
 * with confidence: a Listing page, of which nothing is captured.
 *  - A posting open in a modal over the page: the modal.
 *  - A job board's posting pane (LinkedIn's search view): the pane.
 *  - A page that links to more than two other postings: the widest block around the posting's heading that links to
 *    none of them, or, when that is just the heading, its parent without the blocks that link to other postings.
 *  - Any other page: its `<main>` (or `<article>`), else its body.
 */
function postingBlock(document: Document, shown: boolean): { block: HTMLElement; copy: boolean } | null {
  const dialog = postingDialog(document);
  if (dialog) return { block: copyWithout(dialog, shown), copy: true };
  const pane = document.querySelector<HTMLElement>(POSTING_PANE);
  if (pane) return { block: pane, copy: false };

  const links = postingLinks(document);
  const page = document.body ?? document.documentElement;
  if (postingsIn(page, links) <= POSTINGS_IN_ONE) {
    const main = document.querySelector<HTMLElement>(MAIN) ?? page;
    const hasFurniture = [...main.querySelectorAll("*")].some((element) => isFurniture(element) || notSeen(element, shown));
    return hasFurniture ? { block: copyWithout(main, shown), copy: true } : { block: main, copy: false };
  }

  // A page listing other postings: the posting is around its heading, and nothing linking to another posting is.
  const heading = h1Heading(document);
  if (!heading) return null;
  let block = heading as HTMLElement;
  while (block.parentElement && block.parentElement !== page && postingsIn(block.parentElement, links) <= POSTINGS_IN_ONE) block = block.parentElement;
  let isolated = copyWithout(block, shown);
  const parent = block.parentElement;
  if (textLength(isolated) < MIN_POSTING_CHARS && parent) {
    // The posting's lines are the heading's siblings: its parent, without its other children that link to postings.
    const others = [...parent.children].filter((child) => child !== block && (postingsIn(child, links) > 0 || child.matches(SIDE_COLUMN)));
    isolated = copyWithout(parent, shown, (element) => others.includes(element));
  }
  // Not told apart with confidence: too little text left, or still more than one posting.
  if (textLength(isolated) < MIN_POSTING_CHARS || postingsInCopy(isolated, document) > POSTINGS_IN_ONE) return null;
  return { block: isolated, copy: true };
}

/** How many other postings a copy still links to. */
function postingsInCopy(copy: HTMLElement, document: Document): number {
  return new Set([...copy.querySelectorAll("a[href]")].map((link) => linkedPosting(link, document)).filter((url) => url !== null)).size;
}
