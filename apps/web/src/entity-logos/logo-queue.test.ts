import { describe, expect, it, vi } from "vitest";
import { logoQueue } from "./index";

describe("logoQueue: the fetch of a site's logo queued by whatever gives an entity its domain (#1269)", () => {
  it("queues the logo of the site named, through the store's enqueue", async () => {
    const enqueue = vi.fn(async () => "queued" as const);
    await logoQueue({ enqueue })("https://www.indeed.fr/viewjob?jk=1");
    expect(enqueue).toHaveBeenCalledWith("https://www.indeed.fr/viewjob?jk=1");
  });

  it("never throws: a queue that is down is logged, and what gave the domain is saved all the same", async () => {
    const log = vi.fn();
    await expect(logoQueue({ enqueue: async () => Promise.reject(new Error("queue down")) }, log)("apec.fr")).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("apec.fr"), expect.any(Error));
  });
});
