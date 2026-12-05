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
