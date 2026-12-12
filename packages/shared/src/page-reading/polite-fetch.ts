/**
 * Fetching a page the way ADR-0002 allows: robots.txt first, as ourselves,
 * and giving up (never working around it) at the first sign of bot protection.
 */
import { recordingFetch, type ExternalApiLog } from "../external-api-usage";
import type { ExternalApiProvider } from "../tools";
import { htmlToText } from "./html";
import { countJobPostings } from "./job-posting";
import { robotsAllow, robotsCrawlDelay } from "./robots";

/** What a JSON API URL answered: its parsed JSON, or why it could not be read. */
export type JsonResult = { ok: true; data: unknown } | { ok: false; reason: RefusalReason };

/** What a feed URL (RSS) answered: its XML as it came, or why it could not be read. */
export type FeedResult = { ok: true; xml: string } | { ok: false; reason: RefusalReason };

/** Why a page was not read. */
export type RefusalReason =
  /** robots.txt (or the page's own robots meta tag) asks crawlers to stay out, or to wait longer than we can between requests. */
  | "robots"
  /** The site's terms of use forbid crawling it; only the browser extension covers it. */
  | "site_terms"
  /** A CAPTCHA, Cloudflare challenge or similar anti-bot check. */
  | "bot_protection"
  /** The page needs the visitor to sign in. */
  | "login_wall"
  /** Not a public web page (private network address, unusual scheme). */
  | "not_public"
  /** The page no longer exists: the site answers 404 Not Found or 410 Gone. */
  | "gone"
  /** Down, too slow, too large or not HTML. */
  | "unreachable";

/** A file read as it came (an image): its final address, its declared content type and its bytes; or why it was not read. */
export type FileResult = { ok: true; url: string; contentType: string; bytes: Uint8Array } | { ok: false; reason: RefusalReason };

export type PageResult<Known = never> =
  | { ok: true; url: string; html: string }
  | { ok: false; reason: RefusalReason }
  /** A redirect led to a page the caller already has (see `known`); it was not requested. */
  | { ok: "known"; url: string; known: Known };

export interface PoliteFetchOptions {
  fetch: typeof globalThis.fetch;
  userAgent: string;
  /** Hosts (and their subdomains) whose terms of use forbid crawling. */
  forbiddenSites: readonly string[];
  timeoutMs: number;
  maxBytes: number;
  /** Default: real time. Tests pass a fake one. */
  clock?: Clock;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** A site asking for more than this between two requests is skipped rather than waited for. */
const MAX_CRAWL_DELAY_MS = 10_000;

const MAX_REDIRECTS = 5;

/** Only a challenge interstitial carries these: the page *is* the challenge. */
const INTERSTITIAL_MARKERS = [
  /_cf_chl_opt/i,
  /<title>\s*(just a moment|attention required|un instant)/i,
  /<title>[^<]*captcha/i,
];

/**
 * Anti-bot widgets and scripts. Real pages carry them too (e.g. every Lever job
 * page styles an hCaptcha for its apply form), so they mean a challenge only
 * when they stand in for the content (see looksLikeChallenge).
 */
const WIDGET_MARKERS = [
  /challenges\.cloudflare\.com/i,
  /cf-turnstile/i,
  /g-recaptcha|recaptcha\/api\.js/i,
  /h-captcha|hcaptcha\.com/i,
  /captcha-delivery\.com|datadome/i,
  /px-captcha|perimeterx/i,
];

/** Below this much readable text, a page showing an anti-bot widget is the widget. */
const CHALLENGE_MAX_TEXT = 300;

const LOGIN_PATH = /\/(login|log-in|signin|sign-in|connexion|se-connecter|auth|authentification|sso)(\/|$|\?|\.)/i;

/** Hosts we must never reach from the server: loopback, private and link-local networks, internal names. */
function isPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (!host.includes(".") && !host.includes(":")) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  if (host.includes(":")) {
    return !(host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("::ffff:"));
  }
  return true;
}

function isForbidden(hostname: string, forbiddenSites: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return forbiddenSites.some((site) => host === site || host.endsWith(`.${site}`));
}

function looksLikeChallenge(response: Response, body: string): boolean {
  if ((response.headers.get("cf-mitigated") ?? "").toLowerCase() === "challenge") return true;
  if (INTERSTITIAL_MARKERS.some((marker) => marker.test(body))) return true;
  // Stylesheets name widget classes without showing a widget.
  const markup = body.replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ");
  if (!WIDGET_MARKERS.some((marker) => marker.test(markup))) return false;
  // A widget on a page with the posting's data or real content is a form on that page, not a challenge.
  if (countJobPostings(body) > 0) return false;
  return [403, 429, 503].includes(response.status) || htmlToText(body).length < CHALLENGE_MAX_TEXT;
}

function looksLikeLoginWall(url: URL, body: string): boolean {
  if (LOGIN_PATH.test(url.pathname)) return true;
  return /<input\b[^>]*type\s*=\s*["']?password/i.test(body);
}

async function readText(response: Response, maxBytes: number): Promise<string | null> {
  const bytes = await readBytes(response, maxBytes);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

/** The response's body, as it came; null when it is larger than `maxBytes`. */
async function readBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** A fetcher for one discovery run: robots.txt is read once per site. */
export function createPoliteFetcher(options: PoliteFetchOptions) {
  const robotsBySite = new Map<string, Promise<string | null>>();
  const clock = options.clock ?? realClock;
  const lastRequestAt = new Map<string, number>();

  const request = (url: URL | string, redirect: "follow" | "manual", accept = "text/html,application/xhtml+xml") => {
    lastRequestAt.set(new URL(url).origin, clock.now());
    return options.fetch(String(url), {
      redirect,
      headers: { "user-agent": options.userAgent, accept },
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  };

  /** Waits out the site's Crawl-delay since our last request to it. */
  const waitTurn = async (origin: string, delayMs: number) => {
    const last = lastRequestAt.get(origin);
    const wait = last === undefined ? 0 : last + delayMs - clock.now();
    if (wait > 0) await clock.sleep(wait);
  };

  /** robots.txt for the site, "" when it has none, or null when it cannot be read (then nothing is allowed). */
  const robotsFor = (origin: string): Promise<string | null> => {
    let robots = robotsBySite.get(origin);
    if (!robots) {
      robots = (async () => {
        try {
          const response = await request(`${origin}/robots.txt`, "follow");
          if (response.ok) return (await readText(response, 512 * 1024)) ?? null;
          // RFC 9309: a missing robots.txt (4xx) allows everything; a server error means "stay out" for now.
          if (response.status >= 400 && response.status < 500 && response.status !== 429) return "";
          return null;
        } catch {
          return null;
        }
      })();
      robotsBySite.set(origin, robots);
    }
    return robots;
  };

  /** Whether we may request this URL at all, before sending anything to its site. */
  const mayRequest = async (url: URL): Promise<RefusalReason | null> => {
    if (url.protocol !== "https:" && url.protocol !== "http:") return "not_public";
    if (url.username || url.password || !isPublicHost(url.hostname)) return "not_public";
    if (isForbidden(url.hostname, options.forbiddenSites)) return "site_terms";
    const robots = await robotsFor(url.origin);
    if (robots === null || !robotsAllow(robots, options.userAgent, `${url.pathname}${url.search}`)) return "robots";
    const delayMs = robotsCrawlDelay(robots, options.userAgent) * 1000;
    if (delayMs > MAX_CRAWL_DELAY_MS) return "robots";
    await waitTurn(url.origin, delayMs);
    return null;
  };

  type Fetched<Known> =
    | { ok: true; url: URL; response: Response; body: string; bytes: Uint8Array }
    | { ok: false; reason: RefusalReason }
    | { ok: "known"; url: string; known: Known };

  /** Requests `address` asking for `accept`, following redirects, each hop checked by mayRequest. */
  const get = async <Known>(address: string, accept: string, known?: (url: string) => Promise<Known | null>): Promise<Fetched<Known>> => {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return { ok: false, reason: "not_public" };
    }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const refusal = await mayRequest(url);
      if (refusal) return { ok: false, reason: refusal };

      let response: Response;
      try {
        response = await request(url, "manual", accept);
      } catch {
        return { ok: false, reason: "unreachable" };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) return { ok: false, reason: "unreachable" };
        url = new URL(location, url);
        if (LOGIN_PATH.test(url.pathname)) return { ok: false, reason: "login_wall" };
        const already = known ? await known(url.toString()) : null;
        if (already !== null) return { ok: "known", url: url.toString(), known: already };
        continue;
      }

      const bytes = await readBytes(response, options.maxBytes).catch(() => null);
      if (bytes === null) return { ok: false, reason: "unreachable" };
      const body = new TextDecoder().decode(bytes);
      if (looksLikeChallenge(response, body)) return { ok: false, reason: "bot_protection" };
      if (response.status === 401 || (response.status === 403 && looksLikeLoginWall(url, body))) return { ok: false, reason: "login_wall" };
      if (response.status === 404 || response.status === 410) return { ok: false, reason: "gone" };
      if (!response.ok) return { ok: false, reason: "unreachable" };
      return { ok: true, url, response, body, bytes };
    }
    return { ok: false, reason: "unreachable" };
  };

  return {
    /**
     * Reads a page, following redirects. `known` is asked about each redirect target
     * before it is requested: a non-null answer stops there, so a page already handled is not read twice.
     */
    async page<Known = never>(
      address: string,
      known?: (url: string) => Promise<Known | null>,
    ): Promise<PageResult<Known>> {
      const fetched = await get(address, "text/html,application/xhtml+xml", known);
      if (fetched.ok !== true) return fetched;
      const { url, response, body } = fetched;
      if (!/html/i.test(response.headers.get("content-type") ?? "")) return { ok: false, reason: "unreachable" };
      if (looksLikeLoginWall(url, body)) return { ok: false, reason: "login_wall" };
      return { ok: true, url: url.toString(), html: body };
    },

    /**
     * Reads a file, such as an image, the same polite way as a page, asking for `accept`: its bytes as they came,
     * at most `maxBytes`, and the content type its site declares, which the caller does not trust.
     */
    async file(address: string, accept: string): Promise<FileResult> {
      const fetched = await get(address, accept);
      if (fetched.ok !== true) return fetched.ok === false ? fetched : { ok: false, reason: "unreachable" };
      return { ok: true, url: fetched.url.toString(), contentType: fetched.response.headers.get("content-type") ?? "", bytes: fetched.bytes };
    },

    /** Reads a public JSON API URL the same polite way as a page (robots.txt, site terms, no bot-protection workaround). */
    async json(address: string): Promise<JsonResult> {
      const fetched = await get(address, "application/json");
      if (fetched.ok !== true) return fetched.ok === false ? fetched : { ok: false, reason: "unreachable" };
      if (!/json/i.test(fetched.response.headers.get("content-type") ?? "")) return { ok: false, reason: "unreachable" };
      try {
        return { ok: true, data: JSON.parse(fetched.body) };
      } catch {
        return { ok: false, reason: "unreachable" };
      }
    },

    /** Reads a public RSS feed the same polite way as a page: its XML, not parsed; anything but XML is unreachable. */
    async feed(address: string): Promise<FeedResult> {
      const fetched = await get(address, "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8");
      if (fetched.ok !== true) return fetched.ok === false ? fetched : { ok: false, reason: "unreachable" };
      if (!/xml|rss/i.test(fetched.response.headers.get("content-type") ?? "")) return { ok: false, reason: "unreachable" };
      return { ok: true, xml: fetched.body };
    },
  };
}

/** The job boards whose calls are recorded as external APIs (#218), by host. Their pages and APIs are free. */
const JOB_BOARDS: [host: RegExp, provider: ExternalApiProvider][] = [
  [/(^|\.)greenhouse\.io$/, "greenhouse"],
  [/(^|\.)lever\.co$/, "lever"],
  [/(^|\.)ashbyhq\.com$/, "ashby"],
  [/(^|\.)teamtailor\.com$/, "teamtailor"],
  [/(^|\.)apec\.fr$/, "apec"],
];

/** The Tool reading the page at `url`, as a Job Offer's Provenance names it: APEC for its offer pages, else the job sites'. */
export function pageReadTool(url: string): "apec" | "job-site" {
  if (!URL.canParse(url)) return "job-site";
  return /(^|\.)apec\.fr$/i.test(new URL(url).hostname) ? "apec" : "job-site";
}

/** Second-level labels under a country code that are a public suffix themselves (co.uk, com.au, gouv.fr...). */
const SECOND_LEVEL_SUFFIXES = new Set(["co", "com", "org", "net", "gov", "gouv", "ac", "edu", "asso", "or", "ne", "go"]);

/**
 * The domain a site's host is registered under ("careers.acme.fr" → "acme.fr", "jobs.bbc.co.uk" →
 * "bbc.co.uk"): the label before its public suffix, which is its last label, or its last two when the
 * second last is a usual second-level suffix of a country code. An IP address or a single label as is.
 */
export function registrableDomain(host: string): string {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(name) || name.includes(":")) return name;
  const labels = name.split(".");
  if (labels.length <= 2) return name;
  const [secondLast, last] = labels.slice(-2) as [string, string];
  const suffixLabels = last.length === 2 && SECOND_LEVEL_SUFFIXES.has(secondLast) ? 2 : 1;
  return labels.slice(-(suffixLabels + 1)).join(".");
}

/** A page read on a site that is not a job board, as recorded: its site's registrable domain alone, never its URL. */
const pageRead = (_method: string, url: URL) => `page_read ${registrableDomain(url.hostname)}`;

/**
 * `fetch`, with each call recorded in `log` as a free external API call: to a job board (JOB_BOARDS)
 * under that board, by method and path (#218); to any other site under `job_site`, as a `page_read`
 * of its registrable domain, never the page's URL (#234).
 */
export function recordingSiteFetch(fetch: typeof globalThis.fetch, log: ExternalApiLog): typeof globalThis.fetch {
  const recording = new Map(JOB_BOARDS.map(([, provider]) => [provider, recordingFetch(fetch, log, { provider, costEur: () => 0 })]));
  const otherSite = recordingFetch(fetch, log, { provider: "job_site", operation: pageRead, costEur: () => 0 });
  return (input, init) => {
    let host = "";
    try {
      host = new URL(input instanceof Request ? input.url : String(input)).hostname;
    } catch {
      // Not a URL: fetch says so.
      return fetch(input, init);
    }
    const board = JOB_BOARDS.find(([pattern]) => pattern.test(host))?.[1];
    return (board ? recording.get(board)! : otherSite)(input, init);
  };
}
