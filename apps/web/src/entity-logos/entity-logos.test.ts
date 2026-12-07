import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { createEntityLogos, ENTITY_LOGO_FETCH_QUEUE, migrateEntityLogos, PENDING_TIMEOUT_MS, REFETCH_AFTER_MS, RETRY_AFTER_MS } from "./index";

const connectionString = process.env.DATABASE_URL;

const DAY = 24 * 60 * 60 * 1000;
const PNG_64 = Buffer.from("png-64");
const PNG_128 = Buffer.from("png-128");

describe.skipIf(!connectionString)("the logo store (needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let database: Pool;
  let sent: { name: string; data: object }[];
  let now: Date;

  const logos = () => createEntityLogos(database, { queue: { send: async (name, data) => void sent.push({ name, data }) }, now: () => now });
  const later = (ms: number) => (now = new Date(now.getTime() + ms));
  const row = async (domain: string) => (await database.query("SELECT * FROM entity_logo WHERE domain = $1", [domain])).rows[0];

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_entity_logos");
    database = throwaway.pool;
    await migrateEntityLogos(database);
    await migrateEntityLogos(database);
    sent = [];
    now = new Date("2026-12-04T10:00:00Z");
  }, 60_000);
  afterEach(async () => {
    await throwaway.drop();
  }, 60_000);

  it("queues a domain's fetch once, under its kept form, and marks it pending", async () => {
    expect(await logos().enqueue("https://www.Acme.fr/carrieres")).toBe("queued");
    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    expect(sent).toEqual([{ name: ENTITY_LOGO_FETCH_QUEUE, data: { domain: "acme.fr" } }]);
    expect(await row("acme.fr")).toMatchObject({ status: "pending", png_64: null, png_128: null });
  });

  it("ignores a domain no logo is kept for: a sending platform, Jobbbox's own, an IP address", async () => {
    for (const domain of ["em1.sendgrid.net", "app.jobbbox.fr", "10.0.0.1", "intranet"]) expect(await logos().enqueue(domain)).toBe("ignored");
    expect(sent).toEqual([]);
    expect((await database.query("SELECT count(*)::int AS n FROM entity_logo")).rows[0].n).toBe(0);
  });

  it("queues again a fetch whose worker never answered, after PENDING_TIMEOUT_MS", async () => {
    await logos().enqueue("acme.fr");
    later(PENDING_TIMEOUT_MS - 1000);
    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    later(1000);
    expect(await logos().enqueue("acme.fr")).toBe("queued");
    expect(sent).toHaveLength(2);
  });

  it("keeps a fetched logo, serves it at both sizes with an ETag, and fetches it again after 90 days", async () => {
    await logos().enqueue("acme.fr");
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/apple-touch-icon.png" });
    expect(await row("acme.fr")).toMatchObject({ status: "ok", source: "site", source_url: "https://acme.fr/apple-touch-icon.png", fetched_at: now, failed_at: null });

    const small = await logos().logo("acme.fr", 64);
    const large = await logos().logo("acme.fr", 128);
    expect(small?.png).toEqual(PNG_64);
    expect(large?.png).toEqual(PNG_128);
    expect(small?.etag).toMatch(/^"[\w-]+"$/);
    expect(small?.etag).not.toBe(large?.etag);

    later(REFETCH_AFTER_MS - DAY);
    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    later(DAY);
    expect(await logos().enqueue("acme.fr")).toBe("queued");
    // While it is fetched again, the logo kept is still served.
    expect((await logos().logo("acme.fr", 64))?.png).toEqual(PNG_64);
  });

  it("records a site with no usable icon as none, served as nothing, and tries again after 30 days", async () => {
    await logos().enqueue("acme.fr");
    await logos().record("acme.fr", { ok: false });
    expect(await row("acme.fr")).toMatchObject({ status: "none", png_64: null, failed_at: now });
    expect(await logos().logo("acme.fr", 64)).toBeNull();

    later(RETRY_AFTER_MS - DAY);
    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    later(DAY);
    expect(await logos().enqueue("acme.fr")).toBe("queued");
  });

  it("keeps the logo it had when fetching it again fails, and tries again 30 days later", async () => {
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/favicon.ico" });
    later(REFETCH_AFTER_MS);
    expect(await logos().enqueue("acme.fr")).toBe("queued");
    await logos().record("acme.fr", { ok: false });
    expect(await row("acme.fr")).toMatchObject({ status: "ok", failed_at: now });
    expect((await logos().logo("acme.fr", 128))?.png).toEqual(PNG_128);

    later(RETRY_AFTER_MS - DAY);
    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    later(DAY);
    expect(await logos().enqueue("acme.fr")).toBe("queued");
  });

  it("queues again at once when asked to (an Administrator's « Récupérer à nouveau », #1264), never twice at a time", async () => {
    await logos().enqueue("acme.fr");
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/apple-touch-icon.png" });
    await logos().enqueue("none.example");
    await logos().record("none.example", { ok: false });
    later(DAY);

    expect(await logos().enqueue("acme.fr")).toBe("not_due");
    expect(await logos().enqueue("acme.fr", { again: true })).toBe("queued");
    expect(await logos().enqueue("none.example", { again: true })).toBe("queued");
    expect(await logos().enqueue("new.example", { again: true })).toBe("queued");
    // One fetch at a time: a second ask while the worker has not answered adds none.
    expect(await logos().enqueue("acme.fr", { again: true })).toBe("not_due");
    expect(sent.map((each) => each.data)).toEqual([{ domain: "acme.fr" }, { domain: "none.example" }, { domain: "acme.fr" }, { domain: "none.example" }, { domain: "new.example" }]);
    // The logo kept is still served while it is fetched again.
    expect((await logos().logo("acme.fr", 64))?.png).toEqual(PNG_64);
    expect(await logos().enqueue("sendgrid.net", { again: true })).toBe("ignored");
  });

  it("keeps where a logo came from: its site, or Logo.dev, whose logo a failed refetch keeps too (#1277)", async () => {
    const LOGO_DEV = "https://api.logo.dev/v2/brands/logo?domain=acme.fr";
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "logo_dev", sourceUrl: LOGO_DEV });
    expect(await row("acme.fr")).toMatchObject({ status: "ok", source: "logo_dev", source_url: LOGO_DEV });
    later(REFETCH_AFTER_MS);
    await logos().record("acme.fr", { ok: false });
    expect(await row("acme.fr")).toMatchObject({ status: "ok", source: "logo_dev", failed_at: now });
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/favicon.ico" });
    expect(await row("acme.fr")).toMatchObject({ status: "ok", source: "site", source_url: "https://acme.fr/favicon.ico" });
  });

  it("marks the logos kept before their source was (#1277) as their site's", async () => {
    await database.query("ALTER TABLE entity_logo DROP COLUMN source");
    await database.query("INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ('old.fr', 'ok', $1, $2, 'https://old.fr/favicon.ico', now()), ('none.fr', 'none', NULL, NULL, NULL, NULL)", [PNG_64, PNG_128]);
    await migrateEntityLogos(database);
    expect(await row("old.fr")).toMatchObject({ source: "site" });
    expect(await row("none.fr")).toMatchObject({ source: null });
  });

  it("records a fetch run without a claim (the Beta's command)", async () => {
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/favicon.ico" });
    expect((await logos().logo("acme.fr", 64))?.png).toEqual(PNG_64);
  });

  it("serves nothing for a domain never fetched, or still pending its first fetch, and queues nothing", async () => {
    expect(await logos().logo("unknown.fr", 64)).toBeNull();
    await logos().enqueue("acme.fr");
    sent = [];
    expect(await logos().logo("acme.fr", 64)).toBeNull();
    expect(sent).toEqual([]);
  });

  it("forgets the claim when the queue cannot take the fetch: the next enqueue tries again", async () => {
    const failing = createEntityLogos(database, { queue: { send: async () => Promise.reject(new Error("down")) }, now: () => now });
    await expect(failing.enqueue("acme.fr")).rejects.toThrow("down");
    expect(await logos().enqueue("acme.fr")).toBe("queued");
  });

  it("says which domains have a logo stored, the one a fetch under way keeps included, and queues nothing (#1276)", async () => {
    await logos().record("acme.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://acme.fr/favicon.ico" });
    await logos().record("refetched.fr", { ok: true, png64: PNG_64, png128: PNG_128, source: "site", sourceUrl: "https://refetched.fr/favicon.ico" });
    later(REFETCH_AFTER_MS);
    await logos().enqueue("refetched.fr");
    await logos().record("nothing.fr", { ok: false });
    await logos().enqueue("pending.fr");
    sent = [];

    expect(await logos().stored(["acme.fr", "refetched.fr", "nothing.fr", "pending.fr", "unknown.fr", "acme.fr"])).toEqual(new Set(["acme.fr", "refetched.fr"]));
    expect(await logos().stored([])).toEqual(new Set());
    expect(sent).toEqual([]);
  });
});
