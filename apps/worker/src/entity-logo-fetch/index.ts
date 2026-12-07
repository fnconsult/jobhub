/**
 * The worker's `entity-logo-fetch` job (ADR-0126, #1262): a domain's logo, read from its own site and kept in the logo
 * store (apps/web/src/entity-logos), which `/logos/d/<domain>.png` serves.
 *
 *   const logos = createEntityLogoFetch({ store, externalApis });
 *   await logos.run("acme.fr"); // { outcome: "ok", sourceUrl } | { outcome: "none", reasons }
 *
 * Through the polite fetcher (ADR-0002: robots.txt, our own User-Agent, private addresses refused, at most 512 KB and
 * 8 s a request), it reads the home page, then tries in order its `apple-touch-icon`s, its web manifest's icons, its
 * `<link rel="icon">`s and `/favicon.ico`, each list largest first, and keeps the first one it can re-encode. A site
 * that keeps us out (robots.txt, a private address, a Forbidden site, bot protection) is asked nothing more. Each
 * request is recorded under the Tool `entity-logos`, by its site's domain only, never its address; nothing of a
 * Candidate is ever sent.
 *
 * When the site gives nothing usable, Logo.dev is asked (`fallback`, #1277, ADR-0126 point 3): by domain only, while its
 * Tool is on and has its key, never for a private address. Its logo is re-encoded the same way, kept with `source =
 * 'logo_dev'`, and served by Jobbbox like any other.
 */
import { FORBIDDEN_SITES, recordingFetch, type ExternalApiLog } from "@jobhub/shared";
import { createPoliteFetcher, DEFAULT_USER_AGENT, type Clock, type RefusalReason } from "@jobhub/shared/page-reading";
import type { EntityLogos, LogoSource } from "@jobhub/web/entity-logos";
import { homePageIcons, manifestIcons } from "./icons";
import type { LogoDev } from "./logo-dev";
import { reencodeLogo, type ReencodeRefusal } from "./reencode";

export { createLogoDev, type LogoDev } from "./logo-dev";

/** Where a fetch's outcome goes. Satisfied by the web app's logo store. */
export type LogoStore = Pick<EntityLogos, "record">;

/** The largest file read: an icon, the home page or its manifest. */
export const MAX_BYTES = 512 * 1024;
/** How long one request may take. */
export const TIMEOUT_MS = 8_000;
/** The most icons tried for one domain. */
const MAX_ICONS = 8;

/** Refusals after which the site is asked nothing more: it keeps us out, or is not a public site. */
const STOPS: readonly RefusalReason[] = ["robots", "not_public", "site_terms", "bot_protection"];

/** Why Logo.dev, asked, gave no logo. */
export type LogoDevRefusal = "logo_dev_not_found" | "logo_dev_failed";

export type LogoFetchReport =
  | { outcome: "ok"; source: LogoSource; sourceUrl: string }
  | { outcome: "none"; reasons: (RefusalReason | ReencodeRefusal | LogoDevRefusal)[] };

export interface EntityLogoFetchOptions {
  store: LogoStore;
  /** Default: the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Where each request is recorded. Default: nowhere. */
  externalApis?: ExternalApiLog;
  userAgent?: string;
  /** Default: FORBIDDEN_SITES. */
  forbiddenSites?: readonly string[];
  clock?: Clock;
  /** Asked when the site gives nothing usable (Logo.dev, #1277). Default: none. */
  fallback?: LogoDev;
}

export interface EntityLogoFetch {
  /** Fetches `domain`'s logo and records the outcome in the store. */
  run(domain: string): Promise<LogoFetchReport>;
}

export function createEntityLogoFetch(options: EntityLogoFetchOptions): EntityLogoFetch {
  const externalApis = options.externalApis ?? { record: () => {} };
  return {
    async run(domain) {
      const fetcher = createPoliteFetcher({
        fetch: recordingFetch(options.fetch ?? globalThis.fetch, externalApis, { provider: "entity-logos", operation: (method, url) => `${method} ${url.hostname}`, costEur: () => 0 }),
        userAgent: options.userAgent ?? DEFAULT_USER_AGENT,
        forbiddenSites: options.forbiddenSites ?? FORBIDDEN_SITES,
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        clock: options.clock,
      });
      const reasons: (RefusalReason | ReencodeRefusal | LogoDevRefusal)[] = [];
      const none = async (): Promise<LogoFetchReport> => {
        // Logo.dev is not the site: asked whatever kept the site's icon from us, but never about a private address.
        if (options.fallback && !reasons.includes("not_public")) {
          const answer = await options.fallback.image(domain);
          if (answer.ok) {
            const logo = await reencodeLogo(answer.bytes);
            if (logo.ok) {
              await options.store.record(domain, { ok: true, png64: logo.png64, png128: logo.png128, source: "logo_dev", sourceUrl: answer.sourceUrl });
              return { outcome: "ok", source: "logo_dev", sourceUrl: answer.sourceUrl };
            }
            reasons.push(logo.reason);
          } else if (answer.reason !== "off") reasons.push(`logo_dev_${answer.reason}`);
        }
        await options.store.record(domain, { ok: false });
        return { outcome: "none", reasons };
      };

      const home = `https://${domain}/`;
      const page = await fetcher.page(home);
      if (page.ok === false) {
        reasons.push(page.reason);
        if (STOPS.includes(page.reason)) return none();
      }
      const pageUrl = page.ok === true ? page.url : home;
      const named = page.ok === true ? homePageIcons(page.html, page.url) : { appleTouchIcons: [], manifest: null, icons: [] };

      /** The icons to try, in order; the manifest is read only once the apple-touch-icons are tried. */
      async function* candidates(): AsyncGenerator<string> {
        yield* named.appleTouchIcons;
        if (named.manifest) {
          const manifest = await fetcher.json(named.manifest);
          if (manifest.ok) yield* manifestIcons(manifest.data, named.manifest);
          else reasons.push(manifest.reason);
        }
        yield* named.icons;
        yield new URL("/favicon.ico", pageUrl).toString();
      }

      const tried = new Set<string>();
      for await (const url of candidates()) {
        if (tried.has(url)) continue;
        if (tried.size >= MAX_ICONS) break;
        tried.add(url);
        const file = await fetcher.file(url, "image/*");
        if (!file.ok) {
          reasons.push(file.reason);
          // At the first sign of bot protection, we give up (ADR-0002); a path robots.txt keeps us out of is just skipped.
          if (file.reason === "bot_protection") return none();
          continue;
        }
        const logo = await reencodeLogo(file.bytes);
        if (!logo.ok) {
          reasons.push(logo.reason);
          continue;
        }
        await options.store.record(domain, { ok: true, png64: logo.png64, png128: logo.png128, source: "site", sourceUrl: file.url });
        return { outcome: "ok", source: "site", sourceUrl: file.url };
      }
      return none();
    },
  };
}
