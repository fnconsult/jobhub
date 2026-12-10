"use client";

import { applicationDates, type ApplicationStatus } from "@jobhub/shared";
import Link from "next/link";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { ApplicationsMenuRow } from "@/applications/menu";
import { EmployerFacts } from "@/components/EmployerFacts";
import { OfferEntry } from "@/components/OfferEntry";
import { OfferSourceLink } from "@/components/OfferSourceLink";
import { Pill, type Tone } from "@/design/Pill";
import { routes } from "@/routes";

/** An Application Status's tint; its words carry the meaning. */
const STATUS_TONES: Record<ApplicationStatus, Tone> = {
  to_apply: "neutral",
  applied: "accent",
  followed_up: "accent",
  interview: "accent",
  offer_received: "success",
  accepted: "success",
  rejected: "neutral",
  abandoned: "neutral",
};

/**
 * Mes candidatures' Applications as cards (#1325), each drawn as the Boîte de réception draws an entry (OfferEntry): its
 * Match Score at the left, its title and its status, its employer's logo and name, then the dates (« publiée le 3 déc. »,
 * else « enregistrée le 5 déc. », and « Entretien le 17 déc. » when one is to come), its Profile and what calls for the
 * Candidate (« Relance prête », « Toujours sans réponse », « Offre expirée » or « Signalée indisponible »), and « Voir
 * l'offre sur <site> » when its Job Offer has an address. The whole card opens the Application, from its one link, named
 * by its title, its employer and its status. `today`: the day it is in Paris, which year the dates leave out; `label`: the
 * list's accessible name.
 */
export function ApplicationEntries({ rows, today, label }: { rows: readonly ApplicationsMenuRow[]; today: string; label?: string }) {
  return (
    <ul className="offer-box-entries applications-entries" aria-label={label}>
      {rows.map((row) => (
        <ApplicationEntry key={row.id} row={row} today={today} />
      ))}
    </ul>
  );
}

function ApplicationEntry({ row, today }: { row: ApplicationsMenuRow; today: string }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const status = t(`applicationStatuses.${row.status}`);
  const name = [row.title, row.employer, status].filter(Boolean).join(", ");
  const { dated, interview } = applicationDates(row, { language: i18n.language, today });
  return (
    <OfferEntry
      linked
      score={row.matchScore}
      label={name}
      titleId={titleId}
      title={
        <>
          <Link href={routes.application(row.id)} aria-label={name}>
            {row.title}
          </Link>
          <Pill tone={STATUS_TONES[row.status]}>{status}</Pill>
        </>
      }
      facts={row.employer ? <EmployerFacts employer={row.employer} domain={row.employerDomain} /> : null}
      tags={
        <>
          <span className="offer-box-age">{t(dated.kind === "posted" ? "applicationsMenu.postedOn" : "applicationsMenu.savedOn", { date: dated.day })}</span>
          {interview ? <span className="applications-entry-interview">{t("applicationsMenu.interviewOn", { date: interview })}</span> : null}
          <span className="offer-box-source">{row.profileName}</span>
          {row.toHandle ? <Pill tone="warn">{t(row.toHandle === "follow_up" ? "applicationsMenu.followUpReady" : "applicationsMenu.noAnswer")}</Pill> : null}
          {/* An Expired Job Offer, or one reported unavailable, flagged in words; its status left as the Candidate set it. */}
          {row.reportedByYou ? <Pill tone="danger">{t("applicationsMenu.reported")}</Pill> : row.expired ? <Pill tone="danger">{t("applications.expired")}</Pill> : null}
        </>
      }
      origin={
        // The offer's own address, through the Exit Page, as the Boîte de réception links it (#1295); none without one.
        row.url && row.site ? (
          <OfferSourceLink url={row.url} site={row.site} aria-describedby={titleId}>
            {t("jobOffer.sourceLink", { site: row.site })}
          </OfferSourceLink>
        ) : null
      }
    />
  );
}
