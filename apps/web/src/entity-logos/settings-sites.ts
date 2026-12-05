/**
 * The sites Paramètres lists (ADR-0126 point 3, #1269): the forbidden sites (LinkedIn, Indeed, Glassdoor), the
 * extension's Job Sites, the Job discovery sites and the Recognised senders. A site added there queues its logo; the
 * worker queues them all when it starts, so the built-in ones and those added before have theirs too. Each fetch is
 * queued only when due (`EntityLogos.enqueue`), so a restart fetches nothing again.
 */
import { FORBIDDEN_SITES, jobSitePatternDomain } from "@jobhub/shared";
import type { LogoQueue } from "./index";

/** Where Paramètres' sites are read from. */
export interface SettingsSiteLists {
  jobSites(): Promise<readonly { pattern: string }[]>;
  jobDiscoverySites(): Promise<readonly { domain: string }[]>;
  /** The platform's Recognised senders: a domain, or an address on a shared sending platform. */
  recognisedSenders(): Promise<readonly { value: string }[]>;
}

/** Queues the logo of each site Paramètres lists, once each; a list that cannot be read is left out. */
export async function queueSettingsSiteLogos(lists: SettingsSiteLists, queueLogo: LogoQueue): Promise<void> {
  const read = async <T>(list: () => Promise<readonly T[]>): Promise<readonly T[]> => list().catch(() => []);
  const [jobSites, discoverySites, senders] = await Promise.all([read(lists.jobSites), read(lists.jobDiscoverySites), read(lists.recognisedSenders)]);
  const sites = new Set<string>([
    ...FORBIDDEN_SITES,
    ...jobSites.map((site) => jobSitePatternDomain(site.pattern)),
    ...discoverySites.map((site) => site.domain),
    ...senders.map((sender) => sender.value.slice(sender.value.lastIndexOf("@") + 1)),
  ]);
  for (const site of sites) if (site) await queueLogo(site);
}
