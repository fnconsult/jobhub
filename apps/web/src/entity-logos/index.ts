/**
 * The logo store (ADR-0126, #1262): each external entity's logo, kept by its domain, never by a Candidate. The worker's
 * `entity-logo-fetch` job fetches it from the entity's own site (apps/worker/src/entity-logo-fetch); `/logos/d/<domain>.png`
 * serves it from here, and only from here.
 *
 *   const logos = createEntityLogos(database, { queue });
 *   await logos.enqueue("https://www.acme.fr/carrieres"); // "queued" | "not_due" | "ignored"
 *   await logos.enqueue("acme.fr", { again: true });      // queued however recent the last fetch (#1264)
 *   await logos.logo("acme.fr", 64);                      // { png, etag } | null
 *   await logos.stored(["acme.fr", "inconnu.fr"]);         // Set { "acme.fr" }: what an email may draw (#1276)
 *   await logos.record("acme.fr", { ok: true, png64, png128, source: "site", sourceUrl }); // the worker's word, or { ok: false }
 *
 * `enqueue` is called when an entity gets a domain, never when a page is viewed. It claims the domain first (`pending`),
 * so a domain is fetched once at a time; a fetch is due again 90 days after it succeeded and 30 days after it failed.
 * A site that stops giving its icon keeps the one it gave. Not personal data: in no Data export, kept on any deletion.
 */
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { JobQueue } from "../job-queue/server";
import { logoDomain } from "./domain";

export { logoDomain, servedLogoDomain } from "./domain";
export { enqueueToolLogos, type ToolLogosOutcome } from "./tool-logos";

/** The worker's queue. Data: { domain }, in its kept form (`logoDomain`). */
export const ENTITY_LOGO_FETCH_QUEUE = "entity-logo-fetch";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A logo is fetched again this long after it was fetched. */
export const REFETCH_AFTER_MS = 90 * DAY_MS;
/** A fetch that failed is tried again this long after. */
export const RETRY_AFTER_MS = 30 * DAY_MS;
/** A fetch the worker has not answered within this long may be queued again. */
export const PENDING_TIMEOUT_MS = 60 * 60 * 1000;

/** The sizes a logo is kept at, in pixels: square PNGs. */
export const LOGO_SIZES = [64, 128] as const;
export type LogoSize = (typeof LOGO_SIZES)[number];

/** A logo as served: its PNG and the ETag naming that content. */
export interface StoredLogo {
  png: Buffer;
  etag: string;
}

/** Where a logo kept came from: the entity's own site, or Logo.dev, its fallback (#1277). */
export const LOGO_SOURCES = ["site", "logo_dev"] as const;
export type LogoSource = (typeof LOGO_SOURCES)[number];

/** What the worker's fetch of a domain gave: the logo at both sizes, where it came from and the address it was read from, or nothing usable. */
export type LogoFetchOutcome = { ok: true; png64: Uint8Array; png128: Uint8Array; source: LogoSource; sourceUrl: string } | { ok: false };

/** `queued`: the fetch is queued; `not_due`: one is queued, or the last one is recent; `ignored`: no logo is kept for it. */
export type EnqueueOutcome = "queued" | "not_due" | "ignored";

export interface EntityLogos {
  /**
   * Queues the fetch of the logo of `hostOrUrl`'s domain, when one is due; `again`: however recent the last fetch (an
   * Administrator's correction or « Récupérer à nouveau », #1264), never while one is queued. Throws when the queue
   * cannot take it.
   */
  enqueue(hostOrUrl: string, options?: { again?: boolean }): Promise<EnqueueOutcome>;
  /** The logo kept for `domain` (in its kept form) at `size`; none when none is kept. Never queues anything. */
  logo(domain: string, size: LogoSize): Promise<StoredLogo | null>;
  /**
   * Of `domains` (in their kept form), those with a logo stored now: what `logo` serves, so an email draws an image only
   * for them and none is ever broken (#1276). A logo kept while it is fetched again counts. Never queues anything.
   */
  stored(domains: readonly string[]): Promise<Set<string>>;
  /** Records what the worker's fetch of `domain` gave. */
  record(domain: string, outcome: LogoFetchOutcome): Promise<void>;
}

/**
 * What a module that gives an entity its domain is handed (a Job Offer saved, a site added in Paramètres, #1269): it
 * queues the fetch of the logo of the site named, when one is due. It never throws (a failure is logged), so saving
 * the entity never fails for its logo.
 */
export type LogoQueue = (hostOrUrl: string) => Promise<void>;

/** The LogoQueue of `logos`, its failures given to `log`. */
export function logoQueue(logos: Pick<EntityLogos, "enqueue">, log: (message: string, error: unknown) => void = console.warn): LogoQueue {
  return async (hostOrUrl) => {
    try {
      await logos.enqueue(hostOrUrl);
    } catch (error) {
      log(`[entity-logos] the fetch of ${hostOrUrl}'s logo could not be queued`, error);
    }
  };
}

export interface EntityLogosOptions {
  queue: JobQueue;
  now?: () => Date;
}

const etagOf = (png: Buffer) => `"${createHash("sha256").update(png).digest("base64url").slice(0, 22)}"`;

export function createEntityLogos(database: Pick<Pool, "query">, options: EntityLogosOptions): EntityLogos {
  const now = options.now ?? (() => new Date());
  const before = (at: Date, ms: number) => new Date(at.getTime() - ms);

  return {
    async enqueue(hostOrUrl, { again = false } = {}) {
      const domain = logoDomain(hostOrUrl);
      if (!domain) return "ignored";
      const at = now();
      // Claimed at once: a fetch queued meanwhile, or a recent one (unless asked `again`), leaves nothing to claim.
      const { rowCount } = await database.query(
        `INSERT INTO entity_logo (domain, status, requested_at) VALUES ($1, 'pending', $2)
         ON CONFLICT (domain) DO UPDATE SET status = 'pending', requested_at = EXCLUDED.requested_at
           WHERE ($6 AND entity_logo.status <> 'pending')
              OR (entity_logo.status = 'ok' AND entity_logo.fetched_at <= $3 AND (entity_logo.failed_at IS NULL OR entity_logo.failed_at <= $4))
              OR (entity_logo.status = 'none' AND entity_logo.failed_at <= $4)
              OR (entity_logo.status = 'pending' AND entity_logo.requested_at <= $5)`,
        [domain, at, before(at, REFETCH_AFTER_MS), before(at, RETRY_AFTER_MS), before(at, PENDING_TIMEOUT_MS), again],
      );
      if (!rowCount) return "not_due";
      try {
        await options.queue.send(ENTITY_LOGO_FETCH_QUEUE, { domain });
      } catch (error) {
        // As it was (never fetched: no row), so the next enqueue claims it again.
        await database.query("DELETE FROM entity_logo WHERE domain = $1 AND png_64 IS NULL AND failed_at IS NULL", [domain]);
        await database.query("UPDATE entity_logo SET status = CASE WHEN png_64 IS NULL THEN 'none' ELSE 'ok' END, requested_at = NULL WHERE domain = $1", [domain]);
        throw error;
      }
      return "queued";
    },

    async logo(domain, size) {
      const column = size === 64 ? "png_64" : "png_128";
      const { rows } = await database.query<{ png: Buffer }>(`SELECT ${column} AS png FROM entity_logo WHERE domain = $1 AND ${column} IS NOT NULL`, [domain]);
      const png = rows[0]?.png;
      return png ? { png, etag: etagOf(png) } : null;
    },

    async stored(domains) {
      if (domains.length === 0) return new Set();
      const { rows } = await database.query<{ domain: string }>("SELECT domain FROM entity_logo WHERE domain = ANY($1::text[]) AND png_64 IS NOT NULL", [[...new Set(domains)]]);
      return new Set(rows.map((row) => row.domain));
    },

    async record(domain, outcome) {
      const at = now();
      if (outcome.ok) {
        await database.query(
          `INSERT INTO entity_logo (domain, status, png_64, png_128, source, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, $5, $6)
           ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128, source = EXCLUDED.source, source_url = EXCLUDED.source_url,
             fetched_at = EXCLUDED.fetched_at, failed_at = NULL, requested_at = NULL`,
          [domain, Buffer.from(outcome.png64), Buffer.from(outcome.png128), outcome.source, outcome.sourceUrl, at],
        );
        return;
      }
      // A logo kept before stays: a site down for a day does not lose its logo for a month.
      await database.query(
        `INSERT INTO entity_logo (domain, status, failed_at) VALUES ($1, 'none', $2)
         ON CONFLICT (domain) DO UPDATE SET status = CASE WHEN entity_logo.png_64 IS NULL THEN 'none' ELSE 'ok' END, failed_at = EXCLUDED.failed_at, requested_at = NULL`,
        [domain, at],
      );
    },
  };
}

/**
 * The logo store's table. `requested_at` is when a fetch was claimed (`pending`), so a fetch the worker never answered
 * can be queued again. `source` is where the logo kept came from (#1277): `site`, or `logo_dev`; the logos kept before
 * it existed were all read on their site.
 */
export async function migrateEntityLogos(database: Pick<Pool, "query">): Promise<void> {
  await database.query(`
    CREATE TABLE IF NOT EXISTS entity_logo (
      domain text PRIMARY KEY,
      status text NOT NULL CHECK (status IN ('ok', 'none', 'pending')),
      png_64 bytea,
      png_128 bytea,
      source_url text,
      fetched_at timestamptz,
      failed_at timestamptz,
      requested_at timestamptz
    );
    ALTER TABLE entity_logo ADD COLUMN IF NOT EXISTS source text CHECK (source IN ('site', 'logo_dev'));
    UPDATE entity_logo SET source = 'site' WHERE source IS NULL AND png_64 IS NOT NULL;
  `);
}
