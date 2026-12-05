/**
 * The emails' one layout, in the Design System (ADR-0053, Confort Density): what an email says (`Email`) becomes
 * its two parts, the plain text and the HTML, so the two never tell different things.
 *
 * The HTML is what mail clients read: table-based, every style inline (Gmail drops a `<style>` in the body, Outlook
 * ignores most CSS), its colours and sizes taken from the tokens, never copied by hand. A `<style>` in the head only
 * adds the dark theme's token values for clients that follow `prefers-color-scheme`; the light palette stays legible
 * when a client inverts it. No external stylesheet, no web font. One image, the logo's symbol (#988, ADR-0105): a PNG
 * at twice its size, hosted on Jobbbox's own site with no tracking (EMAIL_LOGO), its colours the brand's, which read on
 * the light and on the dark background; `alt="Jobbbox"`, and the name beside it in bold text, hidden from screen readers
 * so it is read once, stays when a client blocks images.
 *
 * A card may carry an Entity Logo left of its title (ADR-0126, #1276): the logo Jobbbox serves for the entity's Official
 * domain (`/logos/d/<domain>.png?s=64`, 24 px on a white tile, decorative: the title names it), only when the caller says
 * one is stored when the email is rendered, so no image is ever broken; else its Monogram, in HTML: its initials on its
 * colour, no image. The address is the same for every recipient: the layout builds it from the domain alone, so nothing
 * in it can name a Candidate, an email or a sending (no open tracking).
 *
 * Every email: a header (the logo: its symbol, then the name « Jobbbox »), a body (its title, greeting, text, cards and at most one
 * primary button, then the signature; the greeting names the Candidate by their Preferred Name when the email gives it,
 * « Bonjour Mimi, », else « Bonjour, », #921), a footer (why the email came, its unsubscribe or settings link, and the
 * sender's address, which the mailer writes in with `withSenderAddress`).
 */
import { entityLogoPath, monogramOf, MONOGRAM_COLOURS } from "@jobhub/shared";
import { designTokens } from "@jobhub/shared/design";
import { createI18n, type Locale } from "@jobhub/shared/i18n";
import { EMAIL_LOGO, EMAIL_LOGO_SIZE } from "../brand/files";

export { EMAIL_LOGO_SIZE };

/** Where the emails' logo is served, on the site. */
export const EMAIL_LOGO_PATH = EMAIL_LOGO.path;

/** Production's site: the logo's home when APP_URL is not set. */
const PRODUCTION_ORIGIN = "https://jobbbox.ai";

/** The emails' logo, on the site that sends them (APP_URL), else on Production's. */
export function emailLogoUrl(env: Record<string, string | undefined> = process.env): string {
  return new URL(EMAIL_LOGO_PATH, env.APP_URL?.trim() || PRODUCTION_ORIGIN).href;
}

/**
 * An Entity Logo's address in an email (ADR-0126, #1276): on the site that sends it (APP_URL), else on Production's, at
 * 64 px. Built from the domain alone: the same for every recipient.
 */
export function emailEntityLogoUrl(domain: string, env: Record<string, string | undefined> = process.env): string {
  return new URL(entityLogoPath(domain, 64), env.APP_URL?.trim() || PRODUCTION_ORIGIN).href;
}

/** The external entity a card names (ADR-0126): its Entity Logo is drawn left of the card's title. */
export interface EmailEntity {
  /** Its name, which the card says: the Monogram's initials. */
  name: string;
  /** Its Official domain, in its kept form: its logo's address, and its Monogram's colour. */
  domain?: string | null;
  /** Whether a logo is stored for `domain` when the email is rendered: only then is it drawn, else the Monogram. */
  stored?: boolean;
}

/** A link: its words and an http(s) URL. */
export interface EmailLink {
  label: string;
  url: string;
}

/** A card in the body: an offer, an appointment, a failure. */
export interface EmailCard {
  title: string;
  /** Beside the title in the text part, first on its line of metadata in the HTML: an employer and place. */
  subtitle?: string;
  /** Metadata: one line each in the text part, joined by « · » in the HTML. */
  details?: string[];
  /** Where the title leads. */
  url?: string;
  /** The entity it names (an employer, a source site): its Entity Logo left of the title, in the HTML only. */
  logo?: EmailEntity;
}

/**
 * A paragraph, a card (consecutive cards make one list), the email's one primary button, or a link: a paragraph whose
 * words lead to a page, quieter than the button (the Job Digest's « Il vous reste N offres à traiter », #818).
 */
export type EmailBlock = string | { card: EmailCard } | { action: EmailLink } | { link: EmailLink };

/** What an email says, before its layout. The greeting and the signature come with the layout, in `language`. */
export interface Email {
  language: Locale;
  /** The Preferred Name of the Candidate it is for (#921): « Bonjour Mimi, ». None, or empty: « Bonjour, ». */
  greetingName?: string | null;
  subject: string;
  /** The heading atop the HTML body; the subject says it in the text part. */
  title: string;
  body: EmailBlock[];
  footer: {
    /** Why the person gets this email. */
    reason: string;
    /** The unsubscribe link, or the settings that switch the email off. */
    link?: EmailLink;
  };
}

/** An email ready for a mailer: its subject and both parts. */
export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/** Both parts of `email`. Throws on a second primary button or a link that is not http(s). */
export function renderEmail(email: Email): RenderedEmail {
  const links = [
    ...email.body.flatMap((block) => (typeof block === "string" ? [] : "card" in block ? (block.card.url ? [block.card.url] : []) : "link" in block ? [block.link.url] : [block.action.url])),
    ...(email.footer.link ? [email.footer.link.url] : []),
  ];
  for (const url of links) if (!/^https?:\/\//i.test(url)) throw new Error(`An email's links must be http(s): ${url}`);
  if (email.body.filter((block) => typeof block !== "string" && "action" in block).length > 1) throw new Error("An email has at most one primary button");
  const { t } = createI18n(email.language);
  const name = email.greetingName?.replace(/\s+/g, " ").trim();
  const words = { greeting: name ? t("emails.greetingNamed", { name }) : t("emails.greeting"), signature: t("emails.signature"), lead: (label: string) => t("emails.linkLead", { label }) };
  return { subject: email.subject, text: textPart(email, words), html: htmlPart(email, words) };
}

type Words = { greeting: string; signature: string; lead: (label: string) => string };

function textPart(email: Email, words: Words): string {
  const body = email.body.map((block) => {
    if (typeof block === "string") return block;
    if ("action" in block) return `${words.lead(block.action.label)}\n${block.action.url}`;
    if ("link" in block) return `${words.lead(block.link.label)}\n${block.link.url}`;
    const { title, subtitle, details = [], url } = block.card;
    return [`- ${title}${subtitle ? ` (${subtitle})` : ""}`, ...[...details, ...(url ? [url] : [])].map((line) => `  ${line}`)].join("\n");
  });
  const { reason, link } = email.footer;
  return [words.greeting, ...body, words.signature, `--\n${reason}`, ...(link ? [`${words.lead(link.label)}\n${link.url}`] : [])].join("\n\n");
}

const { color, density, radius, fontFamily, lineHeight } = designTokens;
const confort = density.confort;
const light = (token: keyof typeof color) => color[token].light;

/** The marker the sender's address replaces (`withSenderAddress`): a comment, so an email sent without it shows nothing. */
const SENDER_MARKER = "<!--jobbbox:sender-->";

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Inline style from property → value pairs. */
const css = (style: Record<string, string | number | undefined>) =>
  Object.entries(style)
    .filter(([, value]) => value !== undefined)
    .map(([property, value]) => `${property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${typeof value === "number" ? `${value}px` : value}`)
    .join(";");

const font = { fontFamily: fontFamily.sans.replace(/"/g, "'") };
const paragraph = css({ margin: "0 0 16px", ...font, fontSize: confort.fontSize.body, lineHeight: String(confort.lineHeight), color: light("text") });
const metaText = { ...font, fontSize: confort.metaFontSize, lineHeight: "1.5", color: light("meta") };
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** The dark theme's token values, for clients that follow `prefers-color-scheme` (and Outlook.com's `data-ogsc`). */
function darkStyle(): string {
  const dark = (token: keyof typeof color) => color[token].dark;
  const rules = [
    [".jb-page", `background-color:${dark("surface")} !important`],
    [".jb-card", `background-color:${dark("background")} !important;border-color:${dark("border")} !important`],
    [".jb-line", `border-color:${dark("border")} !important`],
    [".jb-list", `background-color:${dark("surface")} !important;border-color:${dark("border")} !important`],
    [".jb-text", `color:${dark("text")} !important`],
    [".jb-secondary", `color:${dark("secondary")} !important`],
    [".jb-meta", `color:${dark("meta")} !important`],
    [".jb-footer", `background-color:${dark("surface")} !important;border-color:${dark("border")} !important`],
    [".jb-accent", `background-color:${dark("accent")} !important;color:${dark("onAccent")} !important`],
    ...MONOGRAM_COLOURS.map((colour) => [`.jb-${colour}`, `background-color:${dark(colour)} !important;color:${dark("onMonogram")} !important;border-color:${dark("border")} !important`]),
  ];
  const block = (prefix: string) => rules.map(([selector, declarations]) => `${prefix}${selector}{${declarations}}`).join("\n");
  return `:root{color-scheme:light dark;supported-color-schemes:light dark}\n@media (prefers-color-scheme: dark){\n${block("")}\n}\n${block("[data-ogsc] ")}`;
}

/** An Entity Logo's side, in px, as the web's `md` EntityLogo: the logo's size in the email. */
const ENTITY_LOGO_SIZE = 24;

/**
 * An entity's tile (ADR-0126): its logo on a white tile when one is stored for its domain, else its Monogram, its
 * initials on its colour. One cell, bordered like the web's EntityLogo, hidden from screen readers: the title names it.
 */
function entityTile({ name, domain, stored }: EmailEntity): string {
  const tile = { width: ENTITY_LOGO_SIZE, height: ENTITY_LOGO_SIZE, border: `1px solid ${light("border")}`, borderRadius: ENTITY_LOGO_SIZE / 4 };
  if (domain && stored) {
    const image = `<img src="${escape(emailEntityLogoUrl(domain))}" width="${ENTITY_LOGO_SIZE}" height="${ENTITY_LOGO_SIZE}" alt="" role="presentation" style="${css({ display: "block", width: ENTITY_LOGO_SIZE, height: ENTITY_LOGO_SIZE, border: "0", outline: "none" })}">`;
    return `<td aria-hidden="true" width="${ENTITY_LOGO_SIZE}" height="${ENTITY_LOGO_SIZE}" class="jb-line" bgcolor="${light("logoTile")}" style="${css({ ...tile, backgroundColor: light("logoTile"), lineHeight: "0" })}">${image}</td>`;
  }
  const { initials, colour } = monogramOf(name, domain);
  const monogram = { ...tile, backgroundColor: light(colour), color: light("onMonogram"), ...font, fontSize: initials.length > 1 ? 10 : 12, fontWeight: "600", lineHeight: `${ENTITY_LOGO_SIZE}px`, textAlign: "center" };
  return `<td aria-hidden="true" width="${ENTITY_LOGO_SIZE}" height="${ENTITY_LOGO_SIZE}" align="center" valign="middle" class="jb-${colour}" bgcolor="${light(colour)}" style="${css(monogram)}">${escape(initials)}</td>`;
}

/** `content` with the entity's tile on its left, top-aligned with the title: a table, as mail clients lay out. */
function besideEntity(entity: EmailEntity, content: string): string {
  return `<table ${TABLE} width="100%"><tr><td width="${ENTITY_LOGO_SIZE + 2}" valign="top" style="${css({ width: ENTITY_LOGO_SIZE + 2, paddingRight: 12, paddingTop: 1 })}"><table ${TABLE}><tr>${entityTile(entity)}</tr></table></td><td valign="top">${content}</td></tr></table>`;
}

function cards(list: EmailCard[]): string {
  const rows = list.map(({ title, subtitle, details = [], url, logo }, index) => {
    const name = url
      ? `<a href="${escape(url)}" class="jb-text" style="${css({ color: light("text"), fontWeight: "600", textDecoration: "none" })}">${escape(title)}</a>`
      : `<strong class="jb-text" style="${css({ color: light("text"), fontWeight: "600" })}">${escape(title)}</strong>`;
    const meta = [subtitle, ...details].filter((line): line is string => Boolean(line));
    const metaLine = meta.length ? `<span class="jb-meta" style="${css({ display: "block", marginTop: 2, ...metaText })}">${escape(meta.join(" · "))}</span>` : "";
    const border = index > 0 ? { borderTop: `1px solid ${light("border")}` } : {};
    const content = logo ? besideEntity(logo, `${name}${metaLine}`) : `${name}${metaLine}`;
    return `<tr><td class="jb-line" style="${css({ padding: `${confort.rowPadding}px 16px`, ...border, ...font, fontSize: confort.fontSize.body, lineHeight: String(confort.lineHeight), color: light("text") })}">${content}</td></tr>`;
  });
  return `<table ${TABLE} width="100%" class="jb-list" style="${css({ margin: "0 0 16px", borderCollapse: "separate", backgroundColor: light("surface"), border: `1px solid ${light("border")}`, borderRadius: radius.card })}">${rows.join("")}</table>`;
}

/** A link in the text, underlined in the text's colour: its words are what it leads to. */
function textLink({ label, url }: EmailLink): string {
  return `<a href="${escape(url)}" class="jb-text" style="${css({ color: light("text"), textDecoration: "underline" })}">${escape(label)}</a>`;
}

function button({ label, url }: EmailLink): string {
  const height = confort.controlHeight;
  return (
    `<table ${TABLE} style="margin:8px 0 24px"><tr>` +
    `<td class="jb-accent" style="${css({ backgroundColor: light("accent"), borderRadius: radius.control })}">` +
    `<a href="${escape(url)}" data-button="primary" class="jb-accent" style="${css({ display: "inline-block", padding: "0 20px", ...font, fontSize: confort.fontSize.body, fontWeight: "600", lineHeight: `${height}px`, color: light("onAccent"), backgroundColor: light("accent"), textDecoration: "none", borderRadius: radius.control })}">${escape(label)}</a>` +
    `</td></tr></table>`
  );
}

function htmlBody(email: Email, words: Words): string {
  const parts: string[] = [
    `<h1 class="jb-text" style="${css({ margin: "0 0 16px", ...font, fontSize: confort.fontSize.h2, lineHeight: String(lineHeight.heading), fontWeight: "600", color: light("text") })}">${escape(email.title)}</h1>`,
    `<p class="jb-text" style="${paragraph}">${escape(words.greeting)}</p>`,
  ];
  let run: EmailCard[] = [];
  const flush = () => {
    if (run.length) parts.push(cards(run));
    run = [];
  };
  for (const block of email.body) {
    if (typeof block !== "string" && "card" in block) {
      run.push(block.card);
      continue;
    }
    flush();
    if (typeof block === "string") parts.push(`<p class="jb-text" style="${paragraph}">${escape(block).replace(/\n/g, "<br>")}</p>`);
    else if ("link" in block) parts.push(`<p class="jb-text" style="${paragraph}">${textLink(block.link)}</p>`);
    else parts.push(button(block.action));
  }
  flush();
  parts.push(`<p class="jb-secondary" style="${css({ margin: 0, ...font, fontSize: confort.fontSize.body, lineHeight: String(confort.lineHeight), color: light("secondary") })}">${escape(words.signature)}</p>`);
  return parts.join("\n");
}

function htmlPart(email: Email, words: Words): string {
  const { reason, link } = email.footer;
  const footerLink = link ? `<br><a href="${escape(link.url)}" class="jb-meta" style="${css({ ...metaText, textDecoration: "underline" })}">${escape(link.label)}</a>` : "";
  return `<!doctype html>
<html lang="${email.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escape(email.subject)}</title>
<style>
${darkStyle()}
</style>
</head>
<body class="jb-page" style="${css({ margin: 0, padding: 0, backgroundColor: light("surface") })}">
<table ${TABLE} width="100%" class="jb-page" style="${css({ backgroundColor: light("surface") })}"><tr><td align="center" style="padding:24px 16px">
<table ${TABLE} width="600" class="jb-card" style="${css({ width: "100%", maxWidth: 600, borderCollapse: "separate", backgroundColor: light("background"), border: `1px solid ${light("border")}`, borderRadius: radius.card })}">
<tr><td class="jb-line" style="${css({ padding: "20px 24px", borderBottom: `1px solid ${light("border")}` })}">
<table ${TABLE}><tr>
<td style="${css({ paddingRight: 8, lineHeight: "0" })}"><img src="${escape(emailLogoUrl())}" width="${EMAIL_LOGO_SIZE}" height="${EMAIL_LOGO_SIZE}" alt="Jobbbox" style="${css({ display: "block", width: EMAIL_LOGO_SIZE, height: EMAIL_LOGO_SIZE, border: 0, outline: "none" })}"></td>
<td aria-hidden="true" class="jb-text" style="${css({ ...font, fontSize: 18, fontWeight: "700", letterSpacing: "-0.02em", color: light("text") })}">Jobbbox</td>
</tr></table>
</td></tr>
<tr><td style="padding:24px">
${htmlBody(email, words)}
</td></tr>
<tr><td class="jb-footer jb-meta" style="${css({ padding: "16px 24px", backgroundColor: light("surface"), borderTop: `1px solid ${light("border")}`, borderRadius: `0 0 ${radius.card}px ${radius.card}px`, ...metaText })}">${escape(reason)}${footerLink}${SENDER_MARKER}</td></tr>
</table>
</td></tr></table>
</body>
</html>
`;
}

/** `html` with the sender's address (MAIL_FROM: "Jobbbox <hello@jobbbox.ai>" or a bare address) at the foot of its footer. */
export function withSenderAddress(html: string, from: string): string {
  const address = /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from.trim();
  return html.replace(SENDER_MARKER, `<br><span class="jb-meta" style="${css(metaText)}">${escape(address)}</span>`);
}
