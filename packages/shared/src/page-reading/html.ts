/** Just enough HTML reading for Job discovery: no DOM, regular expressions over the page source. */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

const BLOCK = /<\/?(p|div|section|article|header|footer|ul|ol|li|h[1-6]|table|tr|blockquote|pre)\b[^>]*>/gi;

/**
 * A tag: `<` then a letter (or `/`, `!`, `?` and a letter), up to the next `>` with no `<` in between. A `<` followed by
 * a space, a digit or `=` (« salaire < 50 k€ », « <3 », « x <= y ») is text, never a tag.
 */
const TAG = /<[/!?]?[a-z][^<>]*>/gi;

/**
 * Whether a text holds HTML in clear: a closing tag (`</p>`, `</b>`) or a line break (`<br>`, `<br />`). A text that only
 * speaks of angle brackets (« salaire < 50 k€ », « C++ », « si a<b et c>d ») holds none.
 */
export function holdsMarkup(text: string): boolean {
  return /<\/[a-z][a-z0-9]*\s*>|<br\s*\/?>/i.test(text);
}

/** The text of an HTML fragment, its tags turned into line breaks or spaces and its entities decoded, not yet tidied. */
function markupToText(html: string): string {
  const text = html
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n\n")
    .replace(BLOCK, "\n\n")
    .replace(TAG, " ");
  return decodeEntities(text);
}

/**
 * The readable text of an HTML fragment: paragraphs separated by a blank line, lines trimmed. HTML escaped once more
 * (`&lt;p&gt;…&lt;/p&gt;`, as some sites' JSON-LD gives a JobPosting's `description`, #1353) holds markup once its
 * entities are decoded: it is read once more, giving the same paragraphs as the HTML itself. Once only, never in a loop.
 */
export function htmlToText(html: string): string {
  const once = markupToText(html);
  const text = holdsMarkup(once) ? markupToText(once) : once;
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The posting's own heading: the first `<h1>` of the page's `<main>` or `<article>`, else the first one outside the
 * site's banner (`<header>`, `<nav>`, `role="banner"`). A brand's slogan in the header (« Doing what matters starts
 * here ») is never it. Undefined when the page has no such heading.
 */
export function mainHeading(html: string): string | undefined {
  const source = html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const firstHeading = (part: string) => {
    for (const match of part.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)) {
      const heading = decodeEntities(match[1]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (heading) return heading;
    }
    return undefined;
  };
  const main = /<(main|article)\b[^>]*>|<[a-z]+\b[^>]*\brole\s*=\s*["']?main\b[^>]*>/i.exec(source);
  const inMain = main ? firstHeading(source.slice(main.index)) : undefined;
  if (inMain) return inMain;
  const outsideBanner = source
    .replace(/<(header|nav)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<([a-z]+)\b[^>]*\brole\s*=\s*["']?banner\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  return firstHeading(outsideBanner);
}

/** The text of every `<script type="application/ld+json">` block. */
export function jsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    blocks.push(match[1]!);
  }
  return blocks;
}

/** The content of `<meta name="robots">` (and any crawler-specific variant), lower-cased. */
export function metaRobots(html: string): string[] {
  const values: string[] = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\bname\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (content !== undefined && (name === "robots" || name === "jobbboxbot")) values.push(content.toLowerCase());
  }
  return values;
}
