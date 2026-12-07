import type { ExternalApiCall } from "@jobhub/shared";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createEntityLogoFetch, type LogoStore } from "./index";
import type { LogoDev, LogoDevAnswer } from "./logo-dev";

type Answer = { status?: number; body?: ConstructorParameters<typeof Response>[0]; type?: string };

/** The sites as the worker sees them: fixed answers, every URL asked recorded. Unknown URLs are 404. */
function web(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const fetch = (async (input: string) => {
    asked.push(input);
    const answer = answers[input];
    if (!answer) return new Response("", { status: 404 });
    return new Response(answer.body ?? "", { status: answer.status ?? 200, headers: answer.type ? { "content-type": answer.type } : {} });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

/** The logo store, keeping what the worker records. */
function store() {
  const recorded: { domain: string; outcome: Parameters<LogoStore["record"]>[1] }[] = [];
  return { recorded, store: { record: async (domain, outcome) => void recorded.push({ domain, outcome }) } satisfies LogoStore };
}

const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();
const ROBOTS_OK = { body: "User-agent: *\nAllow: /\n", type: "text/plain" };
const html = (head: string): Answer => ({ body: `<!doctype html><html><head>${head}</head><body>Acme</body></html>`, type: "text/html; charset=utf-8" });

function fetcherFor(fetch: typeof globalThis.fetch, logos: LogoStore, calls: ExternalApiCall[] = [], fallback?: LogoDev) {
  return createEntityLogoFetch({ store: logos, fetch, externalApis: { record: (call) => void calls.push(call) }, userAgent: "JobbboxBot/1.0", ...(fallback && { fallback }) });
}

/** Logo.dev, faked: its answer for every domain, each domain asked kept. */
function logoDev(answer: LogoDevAnswer) {
  const asked: string[] = [];
  return { asked, fallback: { image: async (domain: string) => (asked.push(domain), answer) } satisfies LogoDev };
}

describe("the worker's fetch of a domain's logo (ADR-0126)", () => {
  it("takes the home page's apple-touch-icon first, and keeps it re-encoded with the address it came from", async () => {
    const { fetch, asked } = web({
      "https://acme.fr/robots.txt": ROBOTS_OK,
      "https://acme.fr/": html('<link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple.png"><link rel="manifest" href="/m.json">'),
      "https://acme.fr/apple.png": { body: await png(180), type: "image/png" },
    });
    const { store: logos, recorded } = store();
    expect(await fetcherFor(fetch, logos).run("acme.fr")).toEqual({ outcome: "ok", source: "site", sourceUrl: "https://acme.fr/apple.png" });
    expect(asked).toEqual(["https://acme.fr/robots.txt", "https://acme.fr/", "https://acme.fr/apple.png"]);
    expect(recorded).toHaveLength(1);
    const [{ domain, outcome }] = recorded as [(typeof recorded)[number]];
    expect(domain).toBe("acme.fr");
    expect(outcome.ok && outcome.source).toBe("site");
    expect(outcome.ok && { source: outcome.sourceUrl, small: (await sharp(outcome.png64).metadata()).width, large: (await sharp(outcome.png128).metadata()).width }).toEqual({
      source: "https://acme.fr/apple.png",
      small: 64,
      large: 128,
    });
  });

  it("goes on to the web manifest's largest icon, then the <link rel=icon>, then /favicon.ico, past an icon it cannot use", async () => {
    const { fetch, asked } = web({
      "https://acme.fr/robots.txt": ROBOTS_OK,
      "https://acme.fr/": html('<link rel="icon" href="/icon-48.png" sizes="48x48"><link rel="apple-touch-icon" href="/gone.png"><link rel="manifest" href="/site.webmanifest">'),
      "https://acme.fr/site.webmanifest": { body: JSON.stringify({ icons: [{ src: "/tiny.png", sizes: "16x16" }, { src: "/small.png", sizes: "24x24" }] }), type: "application/manifest+json" },
      "https://acme.fr/tiny.png": { body: await png(16), type: "image/png" },
      "https://acme.fr/small.png": { body: await png(24), type: "image/png" },
      "https://acme.fr/icon-48.png": { body: await png(48), type: "image/png" },
    });
    const { store: logos } = store();
    expect(await fetcherFor(fetch, logos).run("acme.fr")).toEqual({ outcome: "ok", source: "site", sourceUrl: "https://acme.fr/icon-48.png" });
    expect(asked).toEqual([
      "https://acme.fr/robots.txt",
      "https://acme.fr/",
      "https://acme.fr/gone.png",
      "https://acme.fr/site.webmanifest",
      "https://acme.fr/small.png",
      "https://acme.fr/tiny.png",
      "https://acme.fr/icon-48.png",
    ]);
  });

  it("falls back to /favicon.ico when the home page names no icon, or cannot be read", async () => {
    const ico = await png(64);
    const { fetch, asked } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": { status: 500 }, "https://acme.fr/favicon.ico": { body: ico, type: "image/x-icon" } });
    const { store: logos } = store();
    expect(await fetcherFor(fetch, logos).run("acme.fr")).toEqual({ outcome: "ok", source: "site", sourceUrl: "https://acme.fr/favicon.ico" });
    expect(asked).toEqual(["https://acme.fr/robots.txt", "https://acme.fr/", "https://acme.fr/favicon.ico"]);
  });

  it("follows the home page's redirect to its www. site, and reads the icons there", async () => {
    const { fetch } = web({
      "https://acme.fr/robots.txt": ROBOTS_OK,
      "https://acme.fr/": { status: 301, body: "", type: "text/html" },
      "https://www.acme.fr/robots.txt": ROBOTS_OK,
      "https://www.acme.fr/": html('<link rel="apple-touch-icon" href="touch.png">'),
      "https://www.acme.fr/touch.png": { body: await png(120), type: "image/png" },
    });
    const redirecting = (async (input: string, init?: RequestInit) =>
      input === "https://acme.fr/" ? new Response("", { status: 301, headers: { location: "https://www.acme.fr/" } }) : fetch(input, init)) as typeof globalThis.fetch;
    const { store: logos } = store();
    expect(await fetcherFor(redirecting, logos).run("acme.fr")).toEqual({ outcome: "ok", source: "site", sourceUrl: "https://www.acme.fr/touch.png" });
  });

  it("records none when no icon is usable: an animated one, one too small, none at all", async () => {
    const frame = (r: number) => sharp({ create: { width: 64, height: 64, channels: 4, background: { r, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    const gif = await sharp([await frame(255), await frame(0)], { join: { animated: true } }).gif().toBuffer();
    const { fetch } = web({
      "https://acme.fr/robots.txt": ROBOTS_OK,
      "https://acme.fr/": html('<link rel="apple-touch-icon" href="/anim.gif"><link rel="icon" href="/tiny.png">'),
      "https://acme.fr/anim.gif": { body: gif, type: "image/gif" },
      "https://acme.fr/tiny.png": { body: await png(16), type: "image/png" },
    });
    const { store: logos, recorded } = store();
    expect(await fetcherFor(fetch, logos).run("acme.fr")).toEqual({
      outcome: "none",
      reasons: ["animated", "too_small", "gone"],
    });
    expect(recorded).toEqual([{ domain: "acme.fr", outcome: { ok: false } }]);
  });

  it("records none for a private address, sending no request at all", async () => {
    const { fetch, asked } = web({});
    for (const domain of ["10.0.0.1", "192.168.1.1", "intranet.local", "localhost"]) {
      const { store: logos, recorded } = store();
      expect(await fetcherFor(fetch, logos).run(domain)).toEqual({ outcome: "none", reasons: ["not_public"] });
      expect(recorded).toEqual([{ domain, outcome: { ok: false } }]);
    }
    expect(asked).toEqual([]);
  });

  it("records none for a site whose robots.txt keeps us out, requesting nothing but its robots.txt", async () => {
    const { fetch, asked } = web({ "https://acme.fr/robots.txt": { body: "User-agent: JobbboxBot\nDisallow: /\n", type: "text/plain" } });
    const { store: logos, recorded } = store();
    expect(await fetcherFor(fetch, logos).run("acme.fr")).toEqual({ outcome: "none", reasons: ["robots"] });
    expect(recorded).toEqual([{ domain: "acme.fr", outcome: { ok: false } }]);
    expect(asked).toEqual(["https://acme.fr/robots.txt"]);
  });

  it("records each request under the Tool « Logos des sites », by its site's domain only, never its address", async () => {
    const { fetch } = web({
      "https://acme.fr/robots.txt": ROBOTS_OK,
      "https://acme.fr/": html('<link rel="apple-touch-icon" href="/secret/path/apple.png?token=abc">'),
      "https://acme.fr/secret/path/apple.png?token=abc": { body: await png(64), type: "image/png" },
    });
    const calls: ExternalApiCall[] = [];
    await fetcherFor(fetch, store().store, calls).run("acme.fr");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.map(({ provider, operation, costEur }) => ({ provider, operation, costEur }))).toEqual([
      { provider: "entity-logos", operation: "GET acme.fr", costEur: 0 },
      { provider: "entity-logos", operation: "GET acme.fr", costEur: 0 },
      { provider: "entity-logos", operation: "GET acme.fr", costEur: 0 },
    ]);
  });

  describe("Logo.dev, its fallback (#1277)", () => {
    const LOGO_DEV_URL = "https://api.logo.dev/v2/brands/logo?domain=acme.fr";

    it("is asked only once the official site gave nothing, by domain, and its logo is kept re-encoded, source logo_dev", async () => {
      const { fetch, asked } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": html("") });
      const logoDevFake = logoDev({ ok: true, bytes: await png(256), sourceUrl: LOGO_DEV_URL });
      const { store: logos, recorded } = store();
      expect(await fetcherFor(fetch, logos, [], logoDevFake.fallback).run("acme.fr")).toEqual({ outcome: "ok", source: "logo_dev", sourceUrl: LOGO_DEV_URL });
      // The site first, to its /favicon.ico; Logo.dev only then.
      expect(asked).toEqual(["https://acme.fr/robots.txt", "https://acme.fr/", "https://acme.fr/favicon.ico"]);
      expect(logoDevFake.asked).toEqual(["acme.fr"]);
      expect(recorded).toHaveLength(1);
      const [{ outcome }] = recorded as [(typeof recorded)[number]];
      expect(outcome.ok && { source: outcome.source, url: outcome.sourceUrl, small: (await sharp(outcome.png64).metadata()).width, large: (await sharp(outcome.png128).metadata()).width }).toEqual({
        source: "logo_dev",
        url: LOGO_DEV_URL,
        small: 64,
        large: 128,
      });
    });

    it("is not asked when the official site gave a logo", async () => {
      const { fetch } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": html('<link rel="apple-touch-icon" href="/apple.png">'), "https://acme.fr/apple.png": { body: await png(180), type: "image/png" } });
      const logoDevFake = logoDev({ ok: true, bytes: await png(256), sourceUrl: LOGO_DEV_URL });
      expect(await fetcherFor(fetch, store().store, [], logoDevFake.fallback).run("acme.fr")).toMatchObject({ outcome: "ok", source: "site" });
      expect(logoDevFake.asked).toEqual([]);
    });

    it("is asked when the site keeps us out (robots.txt) or protects itself: Logo.dev is not the site", async () => {
      const { fetch } = web({ "https://acme.fr/robots.txt": { body: "User-agent: *\nDisallow: /\n", type: "text/plain" } });
      const logoDevFake = logoDev({ ok: true, bytes: await png(128), sourceUrl: LOGO_DEV_URL });
      expect(await fetcherFor(fetch, store().store, [], logoDevFake.fallback).run("acme.fr")).toMatchObject({ outcome: "ok", source: "logo_dev" });
      expect(logoDevFake.asked).toEqual(["acme.fr"]);
    });

    it("is never asked for a private address", async () => {
      const logoDevFake = logoDev({ ok: true, bytes: await png(128), sourceUrl: LOGO_DEV_URL });
      for (const domain of ["10.0.0.1", "intranet.local", "localhost"]) {
        const { store: logos, recorded } = store();
        expect(await fetcherFor(web({}).fetch, logos, [], logoDevFake.fallback).run(domain)).toEqual({ outcome: "none", reasons: ["not_public"] });
        expect(recorded).toEqual([{ domain, outcome: { ok: false } }]);
      }
      expect(logoDevFake.asked).toEqual([]);
    });

    it("records none when Logo.dev has no logo either (its 404), saying so", async () => {
      const { fetch } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": html("") });
      const { store: logos, recorded } = store();
      expect(await fetcherFor(fetch, logos, [], logoDev({ ok: false, reason: "not_found" }).fallback).run("acme.fr")).toEqual({ outcome: "none", reasons: ["gone", "logo_dev_not_found"] });
      expect(recorded).toEqual([{ domain: "acme.fr", outcome: { ok: false } }]);
    });

    it("records none, as without it, while its Tool is off or has no key", async () => {
      const { fetch } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": html("") });
      const { store: logos, recorded } = store();
      expect(await fetcherFor(fetch, logos, [], logoDev({ ok: false, reason: "off" }).fallback).run("acme.fr")).toEqual({ outcome: "none", reasons: ["gone"] });
      expect(recorded).toEqual([{ domain: "acme.fr", outcome: { ok: false } }]);
    });

    it("records none when Logo.dev's file cannot be re-encoded", async () => {
      const { fetch } = web({ "https://acme.fr/robots.txt": ROBOTS_OK, "https://acme.fr/": html("") });
      const { store: logos, recorded } = store();
      expect(await fetcherFor(fetch, logos, [], logoDev({ ok: true, bytes: await png(16), sourceUrl: LOGO_DEV_URL }).fallback).run("acme.fr")).toEqual({ outcome: "none", reasons: ["gone", "too_small"] });
      expect(recorded).toEqual([{ domain: "acme.fr", outcome: { ok: false } }]);
    });
  });
});
