import { describe, expect, it } from "vitest";
import { queueSettingsSiteLogos } from "./settings-sites";

describe("the logos of the sites Paramètres lists, queued when the worker starts (#1269)", () => {
  const lists = {
    jobSites: async () => [{ pattern: "https://*.linkedin.com/*" }, { pattern: "https://www.apec.fr/*" }, { pattern: "https://*.taleez.fr/*" }],
    jobDiscoverySites: async () => [{ domain: "jobsdesante.fr" }],
    recognisedSenders: async () => [{ value: "cadremploi.fr" }, { value: "offres@noreply2.jobs2web.com" }, { value: "linkedin.com" }],
  };

  it("queues each site once: the forbidden sites, the Job Sites by their pattern's domain, the Job discovery sites and the Recognised senders", async () => {
    const queued: string[] = [];
    await queueSettingsSiteLogos(lists, async (site) => void queued.push(site));
    expect(queued).toEqual(["linkedin.com", "indeed.com", "indeed.fr", "glassdoor.com", "glassdoor.fr", "www.apec.fr", "taleez.fr", "jobsdesante.fr", "cadremploi.fr", "noreply2.jobs2web.com"]);
  });

  it("queues what it can when a list cannot be read", async () => {
    const queued: string[] = [];
    await queueSettingsSiteLogos({ ...lists, jobSites: async () => Promise.reject(new Error("down")) }, async (site) => void queued.push(site));
    expect(queued).toContain("linkedin.com");
    expect(queued).toContain("jobsdesante.fr");
    expect(queued).not.toContain("taleez.fr");
  });
});
