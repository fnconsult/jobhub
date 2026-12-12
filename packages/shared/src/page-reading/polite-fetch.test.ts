import { describe, expect, it } from "vitest";
import { createPoliteFetcher } from "./polite-fetch";

type Answer = { status?: number; body?: BodyInit; headers?: Record<string, string> };

/** A web of fixed answers, recording each URL asked and the headers it was asked with. */
function web(answers: Record<string, Answer>) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetch = (async (input: string, init?: RequestInit) => {
    asked.push({ url: input, headers: init?.headers as Record<string, string> });
    const answer = answers[input];
    if (!answer) return new Response("", { status: 404 });
    return new Response(answer.body ?? "", { status: answer.status ?? 200, headers: answer.headers });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0xff, 0xfe]);
const fetcherOf = (fetch: typeof globalThis.fetch, maxBytes = 1024) => createPoliteFetcher({ fetch, userAgent: "JobbboxBot/1.0", forbiddenSites: ["linkedin.com"], timeoutMs: 1000, maxBytes });

describe("the polite fetcher's read of a file (ADR-0002)", () => {
  it("gives its bytes as they came and its content type, after robots.txt, as ourselves", async () => {
    const { fetch, asked } = web({
      "https://acme.fr/robots.txt": { body: "User-agent: *\nAllow: /\n" },
      "https://acme.fr/icon.png": { body: PNG, headers: { "content-type": "image/png" } },
    });
    const file = await fetcherOf(fetch).file("https://acme.fr/icon.png", "image/*");
    expect(file).toEqual({ ok: true, url: "https://acme.fr/icon.png", contentType: "image/png", bytes: PNG });
    expect(asked.map(({ url }) => url)).toEqual(["https://acme.fr/robots.txt", "https://acme.fr/icon.png"]);
    expect(asked[1]!.headers).toMatchObject({ "user-agent": "JobbboxBot/1.0", accept: "image/*" });
  });

  it("follows a redirect, checking robots.txt of the site it leads to", async () => {
    const { fetch } = web({
      "https://acme.fr/robots.txt": { body: "" },
      "https://acme.fr/icon.png": { status: 301, headers: { location: "https://cdn.acme.fr/i.png" } },
      "https://cdn.acme.fr/robots.txt": { body: "User-agent: *\nDisallow: /\n" },
    });
    expect(await fetcherOf(fetch).file("https://acme.fr/icon.png", "image/*")).toEqual({ ok: false, reason: "robots" });
  });

  it("refuses a private address, a file robots.txt disallows or one too large, without requesting it", async () => {
    const { fetch, asked } = web({
      "https://acme.fr/robots.txt": { body: "User-agent: *\nDisallow: /private/\n" },
      "https://acme.fr/big.png": { body: new Uint8Array(2048), headers: { "content-type": "image/png", "content-length": "2048" } },
    });
    const fetcher = fetcherOf(fetch);
    expect(await fetcher.file("https://10.0.0.1/icon.png", "image/*")).toEqual({ ok: false, reason: "not_public" });
    expect(await fetcher.file("https://acme.fr/private/icon.png", "image/*")).toEqual({ ok: false, reason: "robots" });
    expect(await fetcher.file("https://acme.fr/big.png", "image/*")).toEqual({ ok: false, reason: "unreachable" });
    expect(asked.map(({ url }) => url)).toEqual(["https://acme.fr/robots.txt", "https://acme.fr/big.png"]);
  });

  it("says a missing file is gone", async () => {
    const { fetch } = web({ "https://acme.fr/robots.txt": { body: "" } });
    expect(await fetcherOf(fetch).file("https://acme.fr/favicon.ico", "image/*")).toEqual({ ok: false, reason: "gone" });
  });
});

describe("the polite fetcher's read of an RSS feed (ADR-0002)", () => {
  const RSS = '<?xml version="1.0"?><rss version="2.0"><channel><title>Offres</title></channel></rss>';

  it("gives the feed's XML, after robots.txt, as ourselves, asking for a feed", async () => {
    const { fetch, asked } = web({
      "https://exemple-industrie.teamtailor.com/robots.txt": { body: "User-agent: *\nAllow: /\n" },
      "https://exemple-industrie.teamtailor.com/jobs.rss": { body: RSS, headers: { "content-type": "application/rss+xml; charset=utf-8" } },
    });
    expect(await fetcherOf(fetch).feed("https://exemple-industrie.teamtailor.com/jobs.rss")).toEqual({ ok: true, xml: RSS });
    expect(asked[1]!.headers).toMatchObject({ "user-agent": "JobbboxBot/1.0", accept: expect.stringContaining("application/rss+xml") });
  });

  it("refuses an answer that is no feed, one robots.txt disallows, a missing one, or an anti-bot check", async () => {
    const { fetch } = web({
      "https://exemple.test/robots.txt": { body: "User-agent: *\nDisallow: /private/\n" },
      "https://exemple.test/page.rss": { body: "<html><body>Bonjour</body></html>", headers: { "content-type": "text/html" } },
      "https://exemple.test/check.rss": { status: 403, body: "<html><title>Just a moment...</title>cf-chl</html>", headers: { "content-type": "text/html", "cf-mitigated": "challenge" } },
    });
    const fetcher = fetcherOf(fetch);
    expect(await fetcher.feed("https://exemple.test/page.rss")).toEqual({ ok: false, reason: "unreachable" });
    expect(await fetcher.feed("https://exemple.test/private/jobs.rss")).toEqual({ ok: false, reason: "robots" });
    expect(await fetcher.feed("https://exemple.test/jobs.rss")).toEqual({ ok: false, reason: "gone" });
    expect(await fetcher.feed("https://exemple.test/check.rss")).toEqual({ ok: false, reason: "bot_protection" });
  });
});
