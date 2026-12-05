/**
 * An Entity Logo (ADR-0126): the logo of an external entity (a company, a job board or source site, a Tool's provider),
 * always beside its name. Jobbbox serves it from its own origin, by the entity's Official domain; with no domain, or
 * no logo stored, the entity shows its Monogram: one or two initials of its name on one of eight Design System colours,
 * picked by a hash of its domain, else of its name. The web's `EntityLogo` and the app's twin both read this.
 *
 *   entityLogoPath("sorelis.fr", 64)       "/logos/d/sorelis.fr.png?s=64"
 *   monogramOf("Groupe Sorelis")           { initials: "GS", colour: "monogram3" }
 */
import { MONOGRAM_COLOURS } from "./design/tokens";

export { MONOGRAM_COLOURS };
export type MonogramColour = (typeof MONOGRAM_COLOURS)[number];

/** The two sizes a logo is stored in, in px (ADR-0126 point 3). */
export type EntityLogoPx = 64 | 128;

/** A word's first letter or figure, punctuation and symbols skipped. */
const FIRST_LETTER = /[\p{L}\p{N}]/u;

/**
 * The Monogram's initials: the first letter of the name's first two words that hold one, upper case, accents kept
 * (« Groupe Sorelis » → « GS », « école » → « É »); empty for a name with none.
 */
export function entityInitials(name: string): string {
  return name
    .normalize("NFC")
    .split(/\s+/)
    .map((word) => FIRST_LETTER.exec(word)?.[0])
    .filter((letter): letter is string => Boolean(letter))
    .slice(0, 2)
    .map((letter) => letter.toLocaleUpperCase("fr"))
    .join("");
}

/** The key a colour is drawn from: lower case, single-spaced, composed. */
const keyOf = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** FNV-1a, 32 bits: the same key gives the same number everywhere (web, app, server). */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (const char of text) {
    value ^= char.codePointAt(0)!;
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** An entity's Monogram: its name's initials, and its colour, drawn from its domain when it has one, else its name. */
export function monogramOf(name: string, domain?: string | null): { initials: string; colour: MonogramColour } {
  const key = keyOf(domain?.trim() ? domain : name);
  return { initials: entityInitials(name), colour: MONOGRAM_COLOURS[hash(key) % MONOGRAM_COLOURS.length]! };
}

/** Where Jobbbox serves an entity's logo, on its own origin: the address the web builds from the Official domain. */
export function entityLogoPath(domain: string, px: EntityLogoPx): string {
  return `/logos/d/${encodeURIComponent(domain.trim().toLowerCase())}.png?s=${px}`;
}

// --- The domain a logo is kept under -------------------------------------------------------------------------------

/**
 * The domain an Entity Logo is kept under (ADR-0126, #1262): a public DNS name, in lower case, without its `www.`. The
 * web, the app and the worker read it alike (#1267: a site's logo in the app).
 *
 *   logoDomain("https://www.Acme.fr/carrieres")  // "acme.fr"
 *   logoDomain("em12.sendgrid.net")              // null: a shared sending platform
 *   servedLogoDomain("acme.fr")                  // "acme.fr": what /logos/d/<domain>.png accepts, as kept
 *
 * None for an IP address, an internal name, a shared sending platform (its logo would stand for every sender on it)
 * or one of Jobbbox's own domains.
 */

/** The longest DNS name (RFC 1035): 253 characters written without the root's dot. */
const MAX_LENGTH = 253;

/** One label: letters, digits and hyphens, 1 to 63 characters, neither starting nor ending with a hyphen. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A top-level domain: letters, or an internationalised one (`xn--…`). Never all digits, which an IPv4 address is. */
const TOP_LEVEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** Shared sending platforms: a sender's domain there is the platform's, not the entity's. */
const SENDING_PLATFORMS = ["jobs2web.com", "mjt.lu", "sendgrid.net"];

/** Jobbbox's own domains. */
const JOBBBOX_DOMAINS = ["jobbbox.fr", "jobbbox.ai", "jobbbox.app", "jobbbox.test"];

const isOn = (domain: string, site: string) => domain === site || domain.endsWith(`.${site}`);

/** Whether `name` is a public DNS name of at least two labels. */
function isDnsName(name: string): boolean {
  if (name.length === 0 || name.length > MAX_LENGTH) return false;
  const labels = name.split(".");
  return labels.length >= 2 && labels.every((label) => LABEL.test(label)) && TOP_LEVEL.test(labels.at(-1)!);
}

/** Whether a logo may be kept for `domain`, already in its kept form. */
function mayHaveLogo(domain: string): boolean {
  return isDnsName(domain) && ![...SENDING_PLATFORMS, ...JOBBBOX_DOMAINS].some((site) => isOn(domain, site));
}

/** The domain a logo of `hostOrUrl` (a host, or an http(s) address) is kept under; none when it cannot have one. */
export function logoDomain(hostOrUrl: string): string | null {
  let host = hostOrUrl.trim();
  if (/^https?:\/\//i.test(host)) {
    // Not URL.canParse, which the app's URL (React Native's) may lack.
    try {
      host = new URL(host).hostname;
    } catch {
      return null;
    }
  }
  const domain = host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return mayHaveLogo(domain) ? domain : null;
}

/** The domain named by a logo's address, when it is one a logo may be kept under, in its kept form; none otherwise. */
export function servedLogoDomain(segment: string): string | null {
  return logoDomain(segment) === segment ? segment : null;
}
