/** Just enough HTML reading for Job discovery: no DOM, regular expressions over the page source. */

/** Latin-1's named characters, from U+00A0 (`nbsp`, read as a plain space) to U+00FF, in their order. */
const LATIN_1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot " +
  "cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml " +
  "Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute " +
  "ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";

/** HTML5's typographic named characters (dashes, quotes, spaces, signs) and the few letters outside Latin-1 French writes. */
const TYPOGRAPHIC: Record<string, number> = {
  OElig: 0x152, oelig: 0x153, Scaron: 0x160, scaron: 0x161, Yuml: 0x178, fnof: 0x192, circ: 0x2c6, tilde: 0x2dc,
  ensp: 0x2002, emsp: 0x2003, thinsp: 0x2009, zwnj: 0x200c, zwj: 0x200d, lrm: 0x200e, rlm: 0x200f, hyphen: 0x2010, dash: 0x2010,
  ndash: 0x2013, mdash: 0x2014, lsquo: 0x2018, rsquo: 0x2019, sbquo: 0x201a, ldquo: 0x201c, rdquo: 0x201d, bdquo: 0x201e,
  dagger: 0x2020, Dagger: 0x2021, bull: 0x2022, hellip: 0x2026, permil: 0x2030, prime: 0x2032, Prime: 0x2033, lsaquo: 0x2039,
  rsaquo: 0x203a, oline: 0x203e, frasl: 0x2044, euro: 0x20ac, trade: 0x2122, larr: 0x2190, uarr: 0x2191, rarr: 0x2192,
  darr: 0x2193, harr: 0x2194, minus: 0x2212, infin: 0x221e, asymp: 0x2248, ne: 0x2260, le: 0x2264, ge: 0x2265, check: 0x2713,
};

/** The characters HTML spells out to keep them from being read as markup: they are found whatever their case (`&AMP;`). */
const SYNTAX: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Every named character this reading knows, by its exact (case-sensitive) name. */
const NAMED: Record<string, string> = {
  ...Object.fromEntries(LATIN_1.split(" ").map((name, index) => [name, index === 0 ? " " : String.fromCodePoint(0xa0 + index)])),
  ...Object.fromEntries(Object.entries(TYPOGRAPHIC).map(([name, code]) => [name, String.fromCodePoint(code)])),
  ...SYNTAX,
};

/** What a character reference (`&eacute;`, `&#233;`, `&#xE9;`) stands for, undefined when it is not one this reading knows. */
function character(entity: string): string | undefined {
  if (entity[0] === "#") {
    const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
  }
  return NAMED[entity] ?? SYNTAX[entity.toLowerCase()] ?? (entity.toLowerCase() === "nbsp" ? " " : undefined);
}

const REFERENCE = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi;

export function decodeEntities(text: string): string {
  return text.replace(REFERENCE, (match, entity: string) => character(entity) ?? match);
}

/**
 * The text with its character references decoded, but for those that spell out `<`, `>` and `&`: what it gives can
 * never be read as a tag, nor as another reference to decode.
 */
function decodeCharacters(text: string): string {
  return text.replace(REFERENCE, (match, entity: string) => {
    const decoded = character(entity);
    return decoded === undefined || decoded === "<" || decoded === ">" || decoded === "&" ? match : decoded;
  });
}

/** What starts each list item's line: a bullet the Job Offer page's layout reads as a list (`contentBlocks`). */
export const LIST_BULLET = "• ";

/**
 * A block's tag, read like any other tag (`TAG`): up to the next `>` with no `<` in between. A tag never closed by `>`
 * (`<li<li<li…`) then fails at the next `<`, not at the end of the page: each `<` is scanned once, never quadratic.
 * Known limit: a tag whose attribute holds « < » (`<p title="a<b">`) is then no tag, and stays in the text as written.
 * Well-formed HTML spells it `&lt;`; telling them apart would take reading quoted attributes, for a case no posting has
 * been seen to write.
 */
const BLOCK = /<\/?(p|div|section|article|header|footer|ul|ol|li|h[1-6]|table|tr|blockquote|pre)\b[^<>]*>/gi;

/**
 * A tag: `<` then an element's name (or `/`, `!`, `?` and a name; `o:p` as Outlook writes it) ended by a space, `/` or
 * `>`, up to the next `>` with no `<` in between. A `<` followed by a space, a digit or `=` (« salaire < 50 k€ », « <3 »,
 * « x <= y ») is text, never a tag; so is a link or an address between angle brackets (`<https://…>`, `<rh@exemple.example>`),
 * as Email intake writes an anchor's link, which the extra pass of an escaped page would otherwise remove.
 * A text that looks like a tag without being one is still read as a tag: « si a<b et c>d » loses « <b et c> ». Telling
 * them apart would take more than this rule, for a case no posting has been seen to write.
 */
const TAG = /<[/!?]?[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?(?=[\s/>])[^<>]*>/gi;

/**
 * Whether a text holds HTML in clear: a closing tag (`</p>`, `</b>`) or a line break (`<br>`, `<br />`). A text that only
 * speaks of angle brackets (« salaire < 50 k€ », « C++ », « si a<b et c>d ») holds none.
 */
export function holdsMarkup(text: string): boolean {
  return /<\/[a-z][a-z0-9]*\s*>|<br\s*\/?>/i.test(text);
}

/**
 * The first closing tag of an element, by name (`</script>`, `</H1 >`), at or after a position of the page, as a
 * function whose positions only move forward, name by name. The page's closing tags are listed once, by name, at the
 * first call; each name then keeps its place in its list and only moves on. Many elements never closed, of one name
 * (`<script<script…`) or of as many names (`<a role=banner><b role=banner>…`), then cost one scan of the page.
 */
function closingTags(html: string): (name: string, from: number) => { start: number; end: number } | undefined {
  let byName: Map<string, { start: number; end: number }[]> | undefined;
  const next = new Map<string, number>();
  return (name, from) => {
    if (!byName) {
      byName = new Map();
      for (const match of html.matchAll(/<\/([a-z][a-z0-9]*)\s*>/gi)) {
        const key = match[1]!.toLowerCase();
        const tags = byName.get(key) ?? [];
        tags.push({ start: match.index, end: match.index + match[0].length });
        byName.set(key, tags);
      }
    }
    const key = name.toLowerCase();
    const tags = byName.get(key) ?? [];
    let at = next.get(key) ?? 0;
    while (at < tags.length && tags[at]!.start < from) at++;
    next.set(key, at);
    return tags[at];
  };
}

/** An element of the page: from its opening tag's `<` to the end of its closing tag, its content in between. */
interface Element {
  start: number;
  contentStart: number;
  contentEnd: number;
  end: number;
}

/**
 * Each element `open` starts (a global pattern whose first group is the element's name), that `opens` keeps, up to the
 * first closing tag of its name after it, as `<(script)\b[\s\S]*?<\/\1\s*>` would read it, but in linear time
 * (`closingTags`). An element never closed is none; the next one is looked for after its opening tag.
 */
function* elements(html: string, open: RegExp, opens: (match: RegExpExecArray) => boolean = () => true): Generator<Element> {
  const pattern = new RegExp(open.source, open.flags);
  const closingTag = closingTags(html);
  for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
    const contentStart = match.index + match[0].length;
    const closing = opens(match) ? closingTag(match[1]!, contentStart) : undefined;
    if (!closing) continue;
    yield { start: match.index, contentStart, contentEnd: closing.start, end: closing.end };
    pattern.lastIndex = closing.end;
  }
}

/** The page, each element `open` starts (and `opens` keeps) replaced by a space (`elements`). */
function withoutElements(html: string, open: RegExp, opens?: (match: RegExpExecArray) => boolean): string {
  let text = "";
  let at = 0;
  for (const element of elements(html, open, opens)) {
    text += `${html.slice(at, element.start)} `;
    at = element.end;
  }
  return text + html.slice(at);
}

/** The page, each comment replaced by a space; past a comment never closed, there is no other closing to look for. */
function withoutComments(html: string): string {
  let text = "";
  let at = 0;
  for (let start = html.indexOf("<!--"); start >= 0; start = html.indexOf("<!--", at)) {
    const end = html.indexOf("-->", start + 4);
    if (end < 0) break;
    text += `${html.slice(at, start)} `;
    at = end + 3;
  }
  return text + html.slice(at);
}

/** What a reader never sees: scripts, styles, templates, drawings and comments, each replaced by a space. */
function withoutHiddenParts(html: string): string {
  return withoutComments(withoutElements(html, /<(script|style|noscript|template|svg)\b/gi));
}

/**
 * A tag with its element's name (letters only, as `<div`, never `<h1`) and its attributes, up to the next `>` with no `<`
 * in between (`BLOCK`).
 */
const NAMED_TAG = /<([a-z]+)\b([^<>]*)>/gi;

/** Whether a tag's attributes give it a role (`role="main"`, `role=banner`). */
function hasRole(role: string): (tag: RegExpExecArray) => boolean {
  const attribute = new RegExp(`\\brole\\s*=\\s*["']?${role}\\b`, "i");
  return (tag) => attribute.test(tag[2]!);
}

/*
 * The list patterns run on page sources Job discovery does not control: none may cost more than linear time. None starts
 * with white space (a run of it would be scanned again from each of its characters) and none ends on a lookahead after a
 * repetition (a run of closing tags would be scanned again from each of its tags). A tag's attributes stop at the next
 * `<` (`[^<>]*`), never at the next `>` alone: a run of tags never closed by `>` would be scanned again to the end of the
 * page from each of its tags.
 */

/** The white space before a list's tag (`<li>`, `</li>`, `<ul>`, `</ol>`): only a run's first character starts a match. */
const SPACE_BEFORE_LIST_TAG = /(?<!\s)\s+(?=<\/?(?:li|ul|ol)\b)/gi;

/** A run of closing list tags (`</li>`, and those of a list inside an item), white space before them already removed. */
const CLOSING_LIST_TAGS = /(?:<\/(?:li|ul|ol)\s*>)+/gi;

/** The closing tags between two list items are removed, for the items to stay together; others stay. */
function joinItems(closings: string, at: number, source: string): string {
  return /^<li\b/i.test(source.slice(at + closings.length, at + closings.length + 4)) ? "" : closings;
}

/**
 * A list item, up to its closing tag, the next item (of its list or of a list inside it) or the end of its list. Its tag
 * ends at the next `>` with no `<` in between, as a block's does (`BLOCK`).
 */
const LIST_ITEM = /<li\b[^<>]*>([\s\S]*?)(?:<\/li\s*>|(?=<li\b|<\/(?:ul|ol)\s*>|$))/gi;

/**
 * The text of an HTML fragment, its tags turned into line breaks or spaces and its entities decoded, not yet tidied.
 * Each list item is one line after a bullet, the items of a list on consecutive lines, a list inside an item flattened.
 */
function markupToText(html: string): string {
  const text = withoutHiddenParts(html)
    .replace(SPACE_BEFORE_LIST_TAG, "")
    .replace(CLOSING_LIST_TAGS, joinItems)
    .replace(LIST_ITEM, (_, item: string) => `\n${LIST_BULLET}${item.replace(/<br\s*\/?>|\n/gi, " ").replace(BLOCK, " ")}`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(BLOCK, "\n\n")
    .replace(TAG, " ");
  return decodeEntities(text);
}

/**
 * The readable text of an HTML fragment: paragraphs separated by a blank line, list items after a bullet, lines trimmed.
 * Some sites escape their HTML once more (`&lt;p&gt;…&lt;/p&gt;`, `Ing&amp;eacute;nieur`, as some JSON-LD gives a
 * JobPosting's `description`, #1353): once its entities are decoded, it goes one extra pass, never in a loop:
 *  - when it still holds markup, it is read once more, giving the same paragraphs as the HTML itself;
 *  - else the character references it still holds (`&eacute;`, `&rsquo;`) are decoded, but for `&lt;`, `&gt;` and `&amp;`,
 *    which would turn text into markup or into references to decode again.
 */
export function htmlToText(html: string): string {
  const once = markupToText(html);
  const text = holdsMarkup(once) ? markupToText(once) : decodeCharacters(once);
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
 * here ») is never it. Undefined when the page has no such heading. A « < » written bare in the heading's text
 * (`<h1>Salaire < 40 k€</h1>`) stays in it, as a browser shows it: only what reads as a tag is removed.
 */
export function mainHeading(html: string): string | undefined {
  const source = withoutHiddenParts(html);
  const firstHeading = (part: string) => {
    for (const { contentStart, contentEnd } of elements(part, /<(h1)\b[^<>]*>/gi)) {
      const heading = decodeEntities(part.slice(contentStart, contentEnd).replace(/<[^<>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (heading) return heading;
    }
    return undefined;
  };
  const isMain = hasRole("main");
  let inMain: string | undefined;
  for (const tag of source.matchAll(NAMED_TAG)) {
    if (/^(main|article)$/i.test(tag[1]!) || isMain(tag)) {
      inMain = firstHeading(source.slice(tag.index));
      break;
    }
  }
  if (inMain) return inMain;
  const outsideBanner = withoutElements(withoutElements(source, /<(header|nav)\b/gi), NAMED_TAG, hasRole("banner"));
  return firstHeading(outsideBanner);
}

/** The text of every `<script type="application/ld+json">` block. */
export function jsonLdBlocks(html: string): string[] {
  const isJsonLd = (tag: RegExpExecArray) => /type\s*=\s*["']?application\/ld\+json/i.test(tag[2]!);
  return [...elements(html, /<(script)\b([^<>]*)>/gi, isJsonLd)].map(({ contentStart, contentEnd }) => html.slice(contentStart, contentEnd));
}

/** The content of `<meta name="robots">` (and any crawler-specific variant), lower-cased. */
export function metaRobots(html: string): string[] {
  const values: string[] = [];
  for (const tag of html.match(/<meta\b[^<>]*>/gi) ?? []) {
    const name = /\bname\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (content !== undefined && (name === "robots" || name === "jobbboxbot")) values.push(content.toLowerCase());
  }
  return values;
}
