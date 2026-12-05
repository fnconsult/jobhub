import { readFileSync } from "node:fs";
import { toolLogoDomains } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import type { EnqueueOutcome } from "./index";
import { enqueueToolLogos } from "./tool-logos";

describe("the Tools' logos (ADR-0126 point 3: « a Tool in the catalogue », #1271)", () => {
  it("are queued for each Official domain of the catalogue, each once, and counted by outcome", async () => {
    const asked: string[] = [];
    const outcomes = await enqueueToolLogos({
      enqueue: async (domain): Promise<EnqueueOutcome> => {
        asked.push(domain);
        return domain === "anthropic.com" ? "not_due" : "queued";
      },
    });
    expect(asked).toEqual(toolLogoDomains());
    expect(asked).toContain("francetravail.fr");
    expect(outcomes).toEqual({ queued: asked.length - 1, not_due: 1, ignored: 0, failed: 0 });
  });

  it("go on past a domain the queue could not take, counted as failed: the next start queues it again", async () => {
    const outcomes = await enqueueToolLogos({
      enqueue: async (domain) => {
        if (domain === "stripe.com") throw new Error("queue down");
        return "queued";
      },
    });
    expect(outcomes.failed).toBe(1);
    expect(outcomes.queued).toBe(toolLogoDomains().length - 1);
  });
});

describe("where the Tools' logos are queued (#1271)", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("is the worker's start, and `npm run logos:fetch -- --tools` fetches them now", () => {
    expect(read("../../../worker/src/main.ts")).toMatch(/enqueueToolLogos\(createEntityLogos\(database, \{ queue: workerQueue \}\)\)/);
    const script = read("../../../worker/scripts/fetch-logo.ts");
    expect(script).toContain('args.includes("--tools")');
    expect(script).toContain("toolLogoDomains()");
  });
});
