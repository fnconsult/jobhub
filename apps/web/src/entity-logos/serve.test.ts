import { describe, expect, it } from "vitest";
import type { EntityLogos, LogoSize } from "./index";
import { serveLogo } from "./serve";

const PNG_64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 64]);
const PNG_128 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 128]);

/** The store as the route sees it, with only acme.fr's logo, counting what it was asked to queue or record. */
function store() {
  const asked: string[] = [];
  const logos: EntityLogos = {
    async logo(domain: string, size: LogoSize) {
      asked.push(`${domain} ${size}`);
      if (domain !== "acme.fr") return null;
      return size === 64 ? { png: PNG_64, etag: '"e64"' } : { png: PNG_128, etag: '"e128"' };
    },
    async enqueue(domain) {
      asked.push(`enqueue ${domain}`);
      return "queued";
    },
    async stored(domains) {
      asked.push(`stored ${domains.join(" ")}`);
      return new Set(domains.filter((domain) => domain === "acme.fr"));
    },
    async record(domain) {
      asked.push(`record ${domain}`);
    },
  };
  return { logos, asked };
}

const request = (path: string, headers: Record<string, string> = {}) => new Request(`https://jobbbox.test${path}`, { headers });
const segment = (path: string) => decodeURIComponent(new URL(path, "https://x").pathname.split("/").at(-1)!);
const get = (logos: EntityLogos, path: string, headers?: Record<string, string>) => serveLogo(logos, segment(path), request(path, headers));

describe("GET /logos/d/<domain>.png (ADR-0126)", () => {
  it("answers the stored logo at the size asked, as a PNG cached 7 days with its ETag", async () => {
    const { logos } = store();
    for (const [size, png, etag] of [["64", PNG_64, '"e64"'], ["128", PNG_128, '"e128"']] as const) {
      const response = await get(logos, `/logos/d/acme.fr.png?s=${size}`);
      expect(response.status).toBe(200);
      expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("cache-control")).toBe("public, max-age=604800");
      expect(response.headers.get("etag")).toBe(etag);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("answers 64 px when no size is asked", async () => {
    const response = await get(store().logos, "/logos/d/acme.fr.png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG_64);
  });

  it("answers 304 to a request that already has it", async () => {
    const response = await get(store().logos, "/logos/d/acme.fr.png?s=64", { "if-none-match": '"e64"' });
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe('"e64"');
    expect(await response.text()).toBe("");
  });

  it("answers 404 for a domain with no logo stored, and neither queues nor records anything", async () => {
    const { logos, asked } = store();
    const response = await get(logos, "/logos/d/unknown.fr.png?s=64");
    expect(response.status).toBe(404);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).not.toBe("image/png");
    expect(asked).toEqual(["unknown.fr 64"]);
  });

  it("answers 404 without reading the store for an address that names no domain a logo is kept for, or no size it is kept at", async () => {
    const { logos, asked } = store();
    for (const path of [
      "/logos/d/acme.fr",
      "/logos/d/acme.fr.svg",
      "/logos/d/ACME.fr.png",
      "/logos/d/www.acme.fr.png",
      "/logos/d/localhost.png",
      "/logos/d/10.0.0.1.png",
      "/logos/d/..%2F..%2Fetc%2Fpasswd.png",
      `/logos/d/${"a".repeat(260)}.fr.png`,
      "/logos/d/app.jobbbox.fr.png",
      "/logos/d/acme.fr.png?s=32",
      "/logos/d/acme.fr.png?s=64&s=128",
    ]) {
      const response = await get(logos, path);
      expect(response.status, path).toBe(404);
    }
    expect(asked).toEqual([]);
  });
});
