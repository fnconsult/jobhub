"use client";

import { importanceTier, matchScoreCardInWords } from "@jobhub/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import "./OfferEntry.css";

/**
 * One entry card, as the Boîte de réception draws each of its entries (ADR-0090, ADR-0124) and Mes candidatures each
 * Application (#1325): at its left, its Match Score in a square tinted by its Importance tier (« — n.c. » when it is not
 * computable, « — incomplet » when it is incomplete, `compared` criteria out of 5, #1376), on the same scale and in the same colours everywhere; then, in the text's column, its title line (the
 * title and its pills, `titleId` naming it for the card's buttons), its facts (the employer's logo and name first), its
 * tags, the offer's own address (`origin`) and whatever follows (`children`: a hint, actions). A line given nothing is
 * left out. Lists of them go in a `<ul className="offer-box-entries">`. Readable at a phone's width (#1290), each long
 * word wrapping within the card.
 *
 * `label`: the card's accessible name. `linked`: the whole card opens its title's link (Mes candidatures), the pointer
 * anywhere on it, the keyboard on its one link, focused round the card; the card's other links and buttons stay their own.
 *
 *   <ul className="offer-box-entries">
 *     <OfferEntry score={82} label="DAF H/F" title={<Link href={…}>DAF H/F</Link>} facts={<EmployerFacts … />} />
 *   </ul>
 */
export function OfferEntry({
  score,
  compared = null,
  label,
  state,
  className,
  linked = false,
  titleId,
  title,
  facts,
  tags,
  origin,
  children,
}: {
  score: number | null;
  /** How many criteria an incomplete Match Score compared (#1376): no figure then. */
  compared?: number | null;
  label: string;
  /** Where the entry stands (`data-state`): « Suivie », « Écartée »…, which its tint follows. */
  state?: string;
  className?: string;
  linked?: boolean;
  titleId?: string;
  title: ReactNode;
  facts?: ReactNode;
  tags?: ReactNode;
  origin?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <li className={className ? `offer-box-entry ${className}` : "offer-box-entry"} data-tier={importanceTier(score)} data-state={state} data-linked={linked || undefined} aria-label={label}>
      <span className="offer-box-score" aria-label={matchScoreCardInWords(score, compared, t)} role="img">
        {score ?? "—"}
        <small aria-hidden>{score !== null ? "/100" : compared ? t("offerBox.incomplete") : t("offerBox.notComputable")}</small>
      </span>
      <p className="offer-box-title" id={titleId}>
        {title}
      </p>
      {facts ? <p className="offer-box-facts">{facts}</p> : null}
      {tags ? <p className="offer-box-tags">{tags}</p> : null}
      {origin ? <p className="offer-box-origin">{origin}</p> : null}
      {children}
    </li>
  );
}
