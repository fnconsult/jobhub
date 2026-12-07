import type { ExternalApiCall } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { createLogoDev, LOGO_DEV_LOGO_URL } from "./logo-dev";

const KEY = "sk_test_not_a_real_key_0000";
const ON = { LOGO_DEV_ENABLED: "true", LOGO_DEV_SECRET_KEY: KEY };
const DOWNLOAD = "https://img.logo.dev/assets/SEALED_TOKEN";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

type Answer = { status: number; body?: ConstructorParameters<typeof Response>[0]; type?: string };

/** Logo.dev as the worker sees it: fixed answers, every request kept with its Authorization header. Unknown URLs are 404. */
function logoDev(answers: Record<string, Answer>) {
  const asked: { url: string; authorization: string | null }[] = [];
  const fetch = (async (input: string, init?: RequestInit) => {
    asked.push({ url: input, authorization: new Headers(init?.headers).get("authorization") });
    const answer = answers[input];
    if (!answer) return new Response("", { status: 404 });
    return new Response(answer.body ?? "", { status: answer.status, headers: answer.type ? { "content-type": answer.type } : {} });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const lookup = (domain: string) => `${LOGO_DEV_LOGO_URL}?domain=${domain}&fallback=404`;
const found = (domain: string): Answer => ({ status: 200, type: "application/json", body: JSON.stringify({ data: { brand_id: domain, status: "ok", url: DOWNLOAD, etag: "9f2c" } }) });

function client(env: Record<string, string | undefined>, fetch: typeof globalThis.fetch, calls: ExternalApiCall[] = []) {
  return createLogoDev({ env: () => env, fetch, externalApis: { record: (call) => void calls.push(call) } });
}

describe("Logo.dev, the fallback of a domain's logo (ADR-0126 point 3, #1277)", () => {
  it("asks nothing while its Tool is off (LOGO_DEV_ENABLED, off by default), even with its key", async () => {
    const { fetch, asked } = logoDev({});
    for (const env of [{ LOGO_DEV_SECRET_KEY: KEY }, { ...ON, LOGO_DEV_ENABLED: "false" }]) expect(await client(env, fetch).image("acme.fr")).toEqual({ ok: false, reason: "off" });
    expect(asked).toEqual([]);
  });

  it("asks nothing without its secret key: the Tool is « clé manquante »", async () => {
    const { fetch, asked } = logoDev({});
    for (const env of [{ LOGO_DEV_ENABLED: "true" }, { LOGO_DEV_ENABLED: "true", LOGO_DEV_SECRET_KEY: "  " }]) expect(await client(env, fetch).image("acme.fr")).toEqual({ ok: false, reason: "off" });
    expect(asked).toEqual([]);
  });

  it("asks its API by domain only, with its secret key and fallback=404, then downloads the file it names", async () => {
    const { fetch, asked } = logoDev({ [lookup("acme.fr")]: found("acme.fr"), [DOWNLOAD]: { status: 200, body: PNG, type: "image/png" } });
    const answer = await client(ON, fetch).image("acme.fr");
    expect(answer).toEqual({ ok: true, bytes: PNG, sourceUrl: "https://api.logo.dev/v2/brands/logo?domain=acme.fr" });
    expect(asked).toEqual([
      { url: lookup("acme.fr"), authorization: `Bearer ${KEY}` },
      // The download link is sealed: the key is never sent with it.
      { url: DOWNLOAD, authorization: null },
    ]);
  });

  it("never asks by name, ticker or search: only the domain's lookup", async () => {
    const { fetch, asked } = logoDev({});
    await client(ON, fetch).image("acme.fr");
    expect(asked.map(({ url }) => new URL(url))).toEqual([new URL(lookup("acme.fr"))]);
    expect(asked.some(({ url }) => /\/name\/|\/ticker\/|[?&]q=|search/.test(url))).toBe(false);
  });

  it("says not_found on a 404, on a brand not indexed yet (202), or on an answer that names no file", async () => {
    for (const answer of [
      { status: 404 },
      { status: 202, type: "application/json", body: "{}" },
      { status: 200, type: "application/json", body: JSON.stringify({ data: { status: "not_found" } }) },
      { status: 200, type: "application/json", body: JSON.stringify({ data: { status: "ok" } }) },
    ] as Answer[]) {
      const { fetch } = logoDev({ [lookup("acme.fr")]: answer });
      expect(await client(ON, fetch).image("acme.fr")).toEqual({ ok: false, reason: "not_found" });
    }
  });

  it("says failed when its API refuses the key or errs, or its download does, and never follows a link off Logo.dev", async () => {
    for (const answers of [
      { [lookup("acme.fr")]: { status: 401 } },
      { [lookup("acme.fr")]: { status: 500 } },
      { [lookup("acme.fr")]: { status: 200, type: "application/json", body: "not json" } },
      { [lookup("acme.fr")]: found("acme.fr"), [DOWNLOAD]: { status: 500 } },
    ] as Record<string, Answer>[]) {
      const { fetch } = logoDev(answers);
      expect(await client(ON, fetch).image("acme.fr")).toEqual({ ok: false, reason: "failed" });
    }
    const elsewhere = { status: 200, type: "application/json", body: JSON.stringify({ data: { url: "https://tracker.example/logo.png" } }) };
    const { fetch, asked } = logoDev({ [lookup("acme.fr")]: elsewhere });
    expect(await client(ON, fetch).image("acme.fr")).toEqual({ ok: false, reason: "failed" });
    expect(asked.map(({ url }) => url)).toEqual([lookup("acme.fr")]);
  });

  it("says failed for a file over its size limit", async () => {
    const { fetch } = logoDev({ [lookup("acme.fr")]: found("acme.fr"), [DOWNLOAD]: { status: 200, body: new Uint8Array(600 * 1024), type: "image/png" } });
    expect(await client(ON, fetch).image("acme.fr")).toEqual({ ok: false, reason: "failed" });
  });

  it("records each call under the Tool Logo.dev (logo_dev), by the domain asked only, never the key nor the download link", async () => {
    const { fetch } = logoDev({ [lookup("acme.fr")]: found("acme.fr"), [DOWNLOAD]: { status: 200, body: PNG, type: "image/png" } });
    const calls: ExternalApiCall[] = [];
    await client(ON, fetch, calls).image("acme.fr");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.map(({ provider, operation, httpStatus, costEur }) => ({ provider, operation, httpStatus, costEur }))).toEqual([
      { provider: "logo_dev", operation: "GET acme.fr", httpStatus: 200, costEur: 0 },
      { provider: "logo_dev", operation: "GET acme.fr", httpStatus: 200, costEur: 0 },
    ]);
    expect(JSON.stringify(calls)).not.toContain(KEY);
    expect(JSON.stringify(calls)).not.toContain("SEALED_TOKEN");
  });
});
