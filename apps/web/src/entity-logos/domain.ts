/**
 * The domain an Entity Logo is kept under (ADR-0126, #1262): a public DNS name, in lower case, without its `www.`.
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
    if (!URL.canParse(host)) return null;
    host = new URL(host).hostname;
  }
  const domain = host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return mayHaveLogo(domain) ? domain : null;
}

/** The domain named by a logo's address, when it is one a logo may be kept under, in its kept form; none otherwise. */
export function servedLogoDomain(segment: string): string | null {
  return logoDomain(segment) === segment ? segment : null;
}
