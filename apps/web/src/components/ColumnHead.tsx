"use client";

import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Icons } from "@/components/icons";
import { buttonClass } from "@/design/button-class";

/**
 * The head of a column beside the conversation (#1206): the Work Pane's, where every Section opens, and the side panel's
 * (« Fiche », « L'offre », « Documents », « Activité »). One layout for both: the column's name as its h2, at a panel
 * heading's size, then its actions, then ✕ « Fermer », the icon and its word, over one hairline across the column's card.
 *
 * `closeName` is the button's accessible name when it says more than its word (« Fermer le volet »): it starts with the
 * word shown, so a voice command saying what is on screen still reaches it (WCAG 2.5.3). `className` names which column
 * the head is (`work-pane-head`, `fiche-head`); its look is `column-head`'s.
 *
 * `toCoach`: on a phone, where closing the column shows the conversation (#1330, ADR-0138), ✕ « Fermer » says where it
 * leads instead: « Vers le coach », with the coach's bubble, in the same place, named by those words alone.
 */
export function ColumnHead({
  className,
  title,
  titleId,
  headingRef,
  closeName,
  toCoach = false,
  onClose,
  children,
}: {
  className: string;
  title: ReactNode;
  titleId?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  closeName?: string;
  toCoach?: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={`column-head ${className}`}>
      <h2 id={titleId} ref={headingRef} tabIndex={-1}>
        {title}
      </h2>
      {children}
      {toCoach ? (
        <button className={`${buttonClass({ variant: "quiet" })} column-head-to-coach`} type="button" onClick={onClose}>
          <Icons.coach />
          {t("conversationFirst.toCoach")}
        </button>
      ) : (
        <button className={buttonClass({ variant: "quiet" })} type="button" aria-label={closeName} onClick={onClose}>
          <Icons.close />
          {t("conversationFirst.close")}
        </button>
      )}
    </div>
  );
}
