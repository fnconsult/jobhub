import { jobOfferVendor } from "@jobhub/shared";
import type { ReactNode } from "react";
import { ExternalLink } from "@/components/ExternalLink";
import { SiteName } from "@/components/SiteName";
import { EntityName } from "@/design/EntityLogo";

/**
 * « Voir l'offre sur <site> », the link to a Job Offer's own address, with a logo beside it: its vendor's Entity Logo for
 * a job board's API (France Travail, APEC, an ATS: ADR-0126 point 5, #1271), else its site's (`SiteName`, ADR-0129).
 * The link goes through the Exit Page, in a new tab (`ExternalLink`); the logo is out of the link, the words its name.
 * Showing it queues no logo: Jobbbox queued its site's when it saved the Job Offer. The Job Offer's page and the Offer
 * box draw it alike (#1295).
 *
 *   <OfferSourceLink url={jobOffer.source.url} site={site} aria-describedby={titleId}>{t("jobOffer.sourceLink", { site })}</OfferSourceLink>
 */
export function OfferSourceLink({ url, site, children, "aria-describedby": describedBy }: { url: string; site: string; children: ReactNode; "aria-describedby"?: string }) {
  const link = (
    <ExternalLink href={url} aria-describedby={describedBy}>
      {children}
    </ExternalLink>
  );
  const vendor = jobOfferVendor(url);
  if (vendor) return <EntityName entity={vendor}>{link}</EntityName>;
  return (
    <SiteName site={url} name={site} size="sm">
      {link}
    </SiteName>
  );
}
