/**
 * Logo.dev, the fallback of the `entity-logo-fetch` job (ADR-0126 point 3, Q2, #1277): asked only when a domain's own
 * site gave no usable icon, and only while its Tool is on (`LOGO_DEV_ENABLED`, off by default) with its Provider Secret
 * `LOGO_DEV_SECRET_KEY` (or the variable of the same name).
 *
 *   const logoDev = createLogoDev({ env: () => secretsWithSettings(...).current().env, externalApis });
 *   await logoDev.image("acme.fr"); // { ok: true, bytes, sourceUrl } | { ok: false, reason: "off" | "not_found" | "failed" }
 *
 * Server-side, by domain only, never by name (ADR-0126 point 4): its API's logo lookup, with the secret key and
 * `fallback=404` so that it never answers with its own monogram, then the file at the download link it gives, which is
 * sealed and short-lived, so it is never stored. Storing a logo on our own servers goes through this API and the secret
 * key, never through its CDN (`img.logo.dev?token=`), which is for browsers. Each request is recorded under the Tool
 * `logo-dev`, by the domain asked only: never the key, never the download link.
 */
import { recordingFetch, type ExternalApiLog } from "@jobhub/shared";

type Env = Record<string, string | undefined>;

/** Logo.dev's logo lookup by domain (`GET /v2/brands/logo?domain=`), asked with the secret key. */
export const LOGO_DEV_LOGO_URL = "https://api.logo.dev/v2/brands/logo";
/** The largest file read: the same limit as an icon read on a site. */
export const MAX_BYTES = 512 * 1024;
/** How long one request may take. */
export const TIMEOUT_MS = 8_000;

/**
 * What Logo.dev gave for a domain: its logo's file and where it was asked (the lookup, without the key); or `off` (its
 * Tool is off or has no key: nothing was asked), `not_found` (it has none), `failed` (a refusal, an error, an answer it
 * could not read).
 */
export type LogoDevAnswer = { ok: true; bytes: Uint8Array; sourceUrl: string } | { ok: false; reason: "off" | "not_found" | "failed" };

export interface LogoDev {
  image(domain: string): Promise<LogoDevAnswer>;
}

export interface LogoDevOptions {
  /** The Provider Secrets over the Platform Settings, as they stand: read on each call, so Paramètres applies without a restart. */
  env: () => Env;
  /** Default: the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Where each request is recorded. Default: nowhere. */
  externalApis?: ExternalApiLog;
}

/** Whether `url` is a file of Logo.dev's own: its download link is never followed anywhere else. */
function isLogoDevFile(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "logo.dev" || parsed.hostname.endsWith(".logo.dev"));
  } catch {
    return false;
  }
}

/** `response`'s body, or null past MAX_BYTES. */
async function boundedBytes(response: Response): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/** Whether Logo.dev's Tool is on and has its key: what decides whether it is asked at all. */
export function logoDevKey(env: Env): string | null {
  const key = env.LOGO_DEV_SECRET_KEY?.trim();
  return env.LOGO_DEV_ENABLED?.trim().toLowerCase() === "true" && key ? key : null;
}

export function createLogoDev(options: LogoDevOptions): LogoDev {
  return {
    async image(domain) {
      const key = logoDevKey(options.env());
      if (!key) return { ok: false, reason: "off" };
      // Recorded by the domain asked only, for the lookup and for the download alike.
      const fetch = recordingFetch(options.fetch ?? globalThis.fetch, options.externalApis ?? { record: () => {} }, {
        provider: "logo_dev",
        operation: (method) => `${method} ${domain}`,
        costEur: () => 0,
      });
      const lookup = `${LOGO_DEV_LOGO_URL}?${new URLSearchParams({ domain, fallback: "404" })}`;
      try {
        const answer = await fetch(lookup, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        // 202: a brand it has not indexed yet. Tried again with the site, 30 days later.
        if (answer.status === 404 || answer.status === 202) return { ok: false, reason: "not_found" };
        if (!answer.ok) return { ok: false, reason: "failed" };
        const body = (await answer.json()) as { data?: { status?: unknown; url?: unknown }; status?: unknown; url?: unknown } | null;
        const data = body?.data ?? body;
        if (!data || data.status === "not_found" || data.url === undefined || data.url === null) return { ok: false, reason: "not_found" };
        if (!isLogoDevFile(data.url)) return { ok: false, reason: "failed" };

        const file = await fetch(data.url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (file.status === 404) return { ok: false, reason: "not_found" };
        if (!file.ok) return { ok: false, reason: "failed" };
        const bytes = await boundedBytes(file);
        if (!bytes) return { ok: false, reason: "failed" };
        return { ok: true, bytes, sourceUrl: `${LOGO_DEV_LOGO_URL}?${new URLSearchParams({ domain })}` };
      } catch {
        // A timeout, a network error, an answer that is not JSON.
        return { ok: false, reason: "failed" };
      }
    },
  };
}
