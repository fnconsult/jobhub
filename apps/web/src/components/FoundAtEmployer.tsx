"use client";

import type { JobBoardAlias } from "@jobhub/shared";
import { useTranslation } from "react-i18next";
import { ExternalLink } from "@/components/ExternalLink";

/**
 * A Job Offer an Employer lookup found (ADR-0136, #1316): « Trouvée sur le site de l'employeur » (« du recruteur » when
 * the alert named the recruiting firm), and « Voir l'annonce reçue », the job board's link the alert gave, through the
 * Exit Page. The Job Offer's page and the Offer box draw it alike; nothing without a Job board alias.
 *
 *   <FoundAtEmployer alias={jobOffer.jobBoardAlias} />
 */
export function FoundAtEmployer({ alias, title, className }: { alias: JobBoardAlias | null | undefined; title?: string; className?: string }) {
  const { t } = useTranslation();
  if (!alias) return null;
  return (
    <p className={className ?? "job-offer-found-at"} data-found-by={alias.foundBy}>
      <span>{t(`jobOffer.foundAt.${alias.foundBy}`)}</span>
      {" · "}
      <ExternalLink href={alias.url} {...(title ? { "aria-label": t("offerBox.receivedPostingLabel", { title }) } : {})}>
        {t("jobOffer.receivedPosting")}
      </ExternalLink>
    </p>
  );
}
