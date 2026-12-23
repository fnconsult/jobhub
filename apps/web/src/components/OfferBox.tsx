"use client";

import { entryTitle, isToCapture, jobOfferVendor, offerBoxFilterOf, offerBoxSourceOf, offerBoxView, postingAge, type OfferBoxDay, type OfferBoxFilter, type OfferBoxItem } from "@jobhub/shared";
import { DISMISSAL_REASONS, type DismissalReason, type OfferBoxEntryRead, type OfferBoxResponse, type OfferBoxToCaptureRead } from "@jobhub/shared/reads";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { CardLink } from "@/components/card-opening";
import { closeFilterPanel, FilterChips, FilterCount, FilterHeader, FilterTopBarTitle, useFilterHeaderState, type FilterHeaderState } from "@/components/FilterHeader";
import { HEADER_FOLD_KEYS } from "@/components/header-fold";
import { compactTopBarPlaceOf, narrowScreen } from "@/components/top-bar";
import { buttonClass } from "@/design/button-class";
import { EmptyState } from "@/design/EmptyState";
import { EntityName } from "@/design/EntityLogo";
import { ExternalLink } from "@/components/ExternalLink";
import { SiteName } from "@/components/SiteName";
import { useHydrated } from "@/design/hydrated";
import { Pill } from "@/design/Pill";
import { ToastProvider, useToast, type ToastMessage } from "@/design/Toast";
import { routes } from "@/routes";
import { EmployerFacts } from "@/components/EmployerFacts";
import { FoundAtEmployer } from "@/components/FoundAtEmployer";
import { OfferEntry } from "@/components/OfferEntry";
import { OfferSourceLink } from "@/components/OfferSourceLink";
import { jobOfferSite } from "@/job-offers/at-a-glance";
import "./OfferBox.css";

/**
 * Recherches d'offres' main view, the Offer box (« Offres à traiter », ADR-0090, variant B): the page itself, the menu's
 * conversation following it. Its header (« N à traiter », « k traitées », a progress bar) and the source chips stay at
 * the top while it scrolls; « Aujourd'hui » then « Précédemment », each by Importance tier, their headings staying under
 * the header too. Each line: its Match Score, title, employer, place, contract, source chips, posting age and Profile,
 * « Voir l'offre sur <site> » when the Job Offer has an address of its own (the Exit Page, a new tab, #1295),
 * « Suivre » (its Application, « À postuler »), « Écarter » (its Dismissal reasons or « Écarter sans motif », then a toast
 * with « Annuler », which takes the keyboard focus, #816; an « Annuler » that fails says so above the entries) and « Lire
 * l'offre » (the Work Pane), and « Plus tard » (#817: away until Monday, a toast with « Annuler »). Its buttons wait,
 * disabled, until the page is hydrated (#446). An entry « À ne pas manquer » still à traiter is set off by a border
 * turning slowly (still under reduced motion). Each tier of « Précédemment » with two entries or more offers « Tout
 * écarter (n) » (#817): those the source chip shows, without a reason, a toast with « Annuler ». Then, folded, « Plus
 * tard » (each « revient lundi n », still counted), « Expirées sans décision » (out of the count, « Écarter » only) and
 * « Écartées », each with « Revenir sur ce choix »; then « Recherches par Profil », which opens in the Work Pane (the
 * offers received by email are entries here, under « Email », #1234). Laid out by `offerBoxView`, as the app does. An « À capturer » entry (ADR-0124) says so, with its
 * link's title, the sender's domain and day, no Match Score, in « Peu adaptées »; « Ouvrir pour capturer » opens its link
 * through the Exit Page, to use Capture there, with « Écarter » and « Plus tard » as any entry.
 *
 * On a phone (#898) the header leaves the page for the filter icon of the compact Top Bar (OfferBoxTopBarTitle), which
 * opens it as a panel under the bar, wherever the column is scrolled, over a scrim that dims the entries and closes it
 * when touched; « Aujourd'hui » says how many arrived today and how many are à traiter, and only the tier in view stays
 * pinned, named with its day, on one line. On a computer or an iPad (#1312) the same icon, at the end of the Top Bar's
 * title, folds the header to its first line (the heading, the counts, the progress bar) and unfolds it, in place: folded
 * by default on an iPad held upright, the Candidate's choice kept on the device (header-fold). At every width the
 * header sticks to the very top of the page's scrolling column, there right under the Top Bar: no entry shows above it.
 * That header, its count line, its chips and its icon are FilterHeader's, shared with Mes candidatures (#1314).
 */
/**
 * What a line's « Écarter » or « Plus tard », or a tier's « Tout écarter », needs from the page once its own button is
 * gone: where the focus goes back when the toast closes (`returnFocus`, OfferBoxPage), and how to say that « Annuler »
 * failed (null: it did not).
 */
const OfferBoxPageHandle = createContext<{ returnFocus: NonNullable<ToastMessage["returnFocus"]>; undoFailed: (message: string | null) => void }>({
  returnFocus: () => null,
  undoFailed: () => {},
});

/**
 * Where a line's title and « Lire l'offre » open its Job Offer: Recherches d'offres' Work Pane by default; a Job Search's
 * or a Job Digest's own (« Offres trouvées », FoundOffers), on its page.
 */
const OfferHref = createContext<(jobOfferId: string) => string>(routes.offerBoxOffer);

/**
 * The source chip and, on a phone, whether the header is open as a panel under the Top Bar (#898), wider, whether it is
 * folded (#1312): shared by the box and its filter icon in the Top Bar when OfferBoxFilterProvider holds them both.
 * `toHandle` names the icon.
 */
type OfferBoxFilterState = {
  filter: OfferBoxFilter;
  setFilter: (filter: OfferBoxFilter) => void;
  header: FilterHeaderState;
  toHandle: number;
};

const OfferBoxFilterContext = createContext<OfferBoxFilterState | null>(null);

/** `candidateId`: whose fold this device keeps; null, the box alone, without the Top Bar's icon to fold it: unfolded. */
function useFilterState(toHandle: number, candidateId: string | null, chosen: OfferBoxFilter | null = null): OfferBoxFilterState {
  const [filter, setFilter] = useState<OfferBoxFilter>(chosen ?? "all");
  const header = useFilterHeaderState(candidateId === null ? null : HEADER_FOLD_KEYS.offerBox(candidateId));
  return { filter, setFilter, header, toHandle };
}

/** `filter`'s key written in the address's `source=` (none for « Toutes »), in place: no navigation, no new history entry. */
function writeSource(filter: OfferBoxFilter) {
  const url = new URL(window.location.href);
  if (filter === "all") url.searchParams.delete("source");
  else url.searchParams.set("source", offerBoxSourceOf(filter));
  window.history.replaceState(window.history.state, "", url);
}

/** The box's filter: the page's, shared with the Top Bar, under OfferBoxFilterProvider; its own otherwise. */
function useOfferBoxFilter(toHandle: number): OfferBoxFilterState {
  const shared = useContext(OfferBoxFilterContext);
  const own = useFilterState(toHandle, null);
  return shared ?? own;
}

/**
 * Holds the Boîte de réception's filter for both its Top Bar and its page (#898), around the layout: the filter icon is in
 * the Top Bar, the box in the page. `toHandle`: the box's « N à traiter », from the server's read. `source`: the address's
 * `source=` (#1231, ADR-0124), which chooses a chip when the page opens, or when a link brings it to the page already
 * open; an unknown value is ignored. A chip chosen then writes its key there, without loading the page again.
 * `candidateId`: the Candidate signed in, whose header fold this device keeps (#1312).
 */
export function OfferBoxFilterProvider({ candidateId, toHandle, source, children }: { candidateId: string; toHandle: number; source?: string | readonly string[]; children: ReactNode }) {
  const chosen = offerBoxFilterOf(source);
  const state = useFilterState(toHandle, candidateId, chosen);
  const { setFilter } = state;
  // A link to the page already open, with another `source=`: its chip, chosen as the address changes.
  const [read, setRead] = useState(chosen);
  if (chosen !== read) {
    setRead(chosen);
    if (chosen) setFilter(chosen);
  }
  const choose = (filter: OfferBoxFilter) => {
    setFilter(filter);
    writeSource(filter);
  };
  return <OfferBoxFilterContext.Provider value={{ ...state, setFilter: choose }}>{children}</OfferBoxFilterContext.Provider>;
}

/**
 * Recherches d'offres' title in the Top Bar (#898), then, offered to the compact Top Bar through useTopBarPrimary, the
 * Offer box's filter icon: named by the count and the source (« Filtrer les offres à traiter : 184 à traiter, toutes les
 * sources »), a dot while a source is chosen, it opens the box's header as a panel under the bar, and looks pressed
 * while it is open. On a computer or an iPad (#1312), drawn here at the end of the title, it folds the header and
 * unfolds it, looking pressed while it is unfolded. Before the page knows its width, both are drawn here, in the server's
 * HTML, app.css showing the one for the screen's width, where the bar draws it once hydrated.
 */
export function OfferBoxTopBarTitle({ title }: { title: string }) {
  const { t } = useTranslation();
  const state = useContext(OfferBoxFilterContext);
  const source = state && state.filter !== "all" ? t("offerBox.filterSource", { source: t(`offerBox.sources.${state.filter}`) }) : t("offerBox.filterAll");
  return (
    <FilterTopBarTitle
      title={title}
      header={state?.header ?? null}
      id="offer-box-filter"
      label={t("offerBox.filter")}
      name={t("offerBox.filterName", { count: state?.toHandle ?? 0, source })}
      on={!!state && state.filter !== "all"}
    />
  );
}

/**
 * Keeps the box's pinned headings stacked (#1310): its header's and its day's heading's real heights, measured again
 * whenever either changes (the chips' row, a Text Size), as `--offer-box-head` and `--offer-box-day` on `root`, which
 * OfferBox.css pins the day's heading under the header by, and the tier's under the day's. `hasDays`: the days are drawn.
 */
function usePinnedHeights(root: RefObject<HTMLElement | null>, head: RefObject<HTMLElement | null>, hasDays: boolean) {
  useEffect(() => {
    const box = root.current;
    const header = head.current;
    if (!box || !header || typeof ResizeObserver === "undefined") return;
    const day = box.querySelector<HTMLElement>(".offer-box-day-heading");
    const measure = () => {
      box.style.setProperty("--offer-box-head", `${header.offsetHeight}px`);
      if (day?.offsetHeight) box.style.setProperty("--offer-box-day", `${day.offsetHeight}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    if (day) observer.observe(day);
    measure();
    return () => observer.disconnect();
  }, [root, head, hasDays]);
}

export function OfferBox({ box }: { box: OfferBoxResponse }) {
  return (
    <ToastProvider>
      <OfferBoxPage box={box} />
    </ToastProvider>
  );
}

function OfferBoxPage({ box }: { box: OfferBoxResponse }) {
  const { t } = useTranslation();
  const { filter, setFilter, header } = useOfferBoxFilter(box.toHandle);
  const { open, panelId } = header;
  const view = offerBoxView(box, filter);
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [undoFailed, setUndoFailed] = useState<string | null>(null);
  // The toast closed, the focus goes back to the box's heading. On a phone, with the header behind the Top Bar's filter
  // icon, its heading is hidden at the top of the box, and focusing it would scroll the entries back up there: the
  // focus goes where the compact Top Bar has the filter, always in view, as when the panel closes (#898): its icon, or
  // « … » while an AI action runs, Activité in the icon's place. With neither, to the heading, without scrolling.
  const [handle] = useState(() => ({
    returnFocus: () => {
      const title = heading.current;
      if (head.current?.hasAttribute("data-open")) return title;
      const place = compactTopBarPlaceOf(panelId);
      if (place) return place;
      return title && narrowScreen() ? { element: title, preventScroll: true as const } : title;
    },
    undoFailed: setUndoFailed,
  }));
  const total = view.toHandle + view.treated;

  // A source chosen: on a phone, the panel closes, the focus back where the Top Bar has the filter (its icon, or « … »).
  function choose(source: OfferBoxFilter) {
    setFilter(source);
    if (open) closeFilterPanel(header);
  }

  usePinnedHeights(root, head, !(box.entries.length === 0 && box.toCapture.length === 0));

  return (
    <OfferBoxPageHandle.Provider value={handle}>
      <section ref={root} className="offer-box" aria-labelledby={titleId}>
        {/* On a computer or an iPad, the count line (#1310): the heading, the counts, the progress bar; then the chips, the
            chosen one brought into view in its row (chosen by a link's `source=`, « Partage » may lie past its end). */}
        <FilterHeader state={header} className="offer-box-head" headRef={head}>
          <FilterCount
            title={t("offerBox.title")}
            titleId={titleId}
            titleRef={heading}
            counts={
              <>
                <b>{view.toHandle}</b> {t("offerBox.toHandle")}
                <span>{t("offerBox.treated", { count: view.treated })}</span>
              </>
            }
            progress={{ value: view.treated, max: total, label: t("offerBox.progress", { treated: view.treated, total }) }}
          />
          <FilterChips
            label={t("offerBox.chips")}
            chips={view.chips.map(({ source, toHandle }) => ({
              key: source,
              label: t(`offerBox.sources.${source}`),
              count: toHandle,
              name: t("offerBox.chipCount", { source: t(`offerBox.sources.${source}`), count: toHandle }),
              pressed: filter === source,
            }))}
            onChoose={choose}
          />
        </FilterHeader>

        {undoFailed ? (
          <p className="field-error" role="alert">
            {undoFailed}
          </p>
        ) : null}

        {box.entries.length === 0 && box.toCapture.length === 0 ? (
          <EmptyState headingLevel={3} title={t("offerBox.empty")}>{t("offerBox.emptyText")}</EmptyState>
        ) : (
          <>
            {view.toHandle === 0 ? <EmptyState headingLevel={3} title={t("offerBox.allDone")}>{t("offerBox.allDoneText")}</EmptyState> : null}
            <OfferBoxDaySection
              name={t("offerBox.today")}
              line={t("offerBox.todayLine", { count: view.arrivedToday, toHandle: view.toHandle })}
              day={view.today}
              today={box.today}
              nothing={t("offerBox.nothingToday")}
              followed={(count) => t("offerBox.followedToday", { count })}
            />
            <OfferBoxDaySection
              name={t("offerBox.earlier")}
              day={view.earlier}
              today={box.today}
              nothing={t("offerBox.nothingEarlier")}
              followed={(count) => t("offerBox.followedEarlier", { count })}
              showDay
              dismissAll
            />
          </>
        )}

        <FoldedEntries className="offer-box-later" summary={t("offerBox.laterBlock", { count: view.later.length })} hint={t("offerBox.laterHint")} entries={view.later} today={box.today} />
        <FoldedEntries className="offer-box-expired" summary={t("offerBox.expiredBlock", { count: view.expired.length })} hint={t("offerBox.expiredHint")} entries={view.expired} today={box.today} />
        <FoldedEntries className="offer-box-dismissed" summary={t("offerBox.dismissedBlock", { count: view.dismissed.length })} hint={t("offerBox.dismissedHint")} entries={view.dismissed} today={box.today} />

        <p className="offer-box-foot">
          <Link href={routes.jobSearchesByProfile}>{t("offerBox.byProfile")}</Link>
        </p>
      </section>
    </OfferBoxPageHandle.Provider>
  );
}

/**
 * A Job Search's or a Job Digest's « Offres trouvées » (#932 follow-up), in the side panel: its Job Offers as Recherches
 * d'offres shows them, each with its Match Score, its source, its age and « Suivre », « Écarter », « Plus tard », « Lire
 * l'offre », under « Aujourd'hui » and « Précédemment » by Importance tier, then folded « Plus tard », « Expirées sans
 * décision » and « Écartées »; without the header, its count and source chips (the Job Offers are this object's alone).
 * `box` holds this object's entries of the Candidate's Offer box; each opens in the Work Pane at its address on the page
 * of `of`, the Job Search or the Job Digest.
 * `rest`: the Job Offers found that have no entry (shown as before, under the entries).
 */
export function FoundOffers({ box, of, rest }: { box: OfferBoxResponse; of: { kind: "job_search" | "job_digest"; id: string }; rest?: ReactNode }) {
  const offerHref = useMemo(
    () => (jobOfferId: string) => (of.kind === "job_search" ? routes.jobSearchOffer(of.id, jobOfferId) : routes.jobDigestOffer(of.id, jobOfferId)),
    [of.kind, of.id],
  );
  return (
    <ToastProvider>
      <OfferHref.Provider value={offerHref}>
        <FoundOffersList box={box} rest={rest} />
      </OfferHref.Provider>
    </ToastProvider>
  );
}

function FoundOffersList({ box, rest }: { box: OfferBoxResponse; rest?: ReactNode }) {
  const { t } = useTranslation();
  const view = offerBoxView(box);
  const root = useRef<HTMLDivElement>(null);
  const [undoFailed, setUndoFailed] = useState<string | null>(null);
  // The toast closed, the focus goes back to the list (its button is gone).
  const [handle] = useState(() => ({ returnFocus: () => root.current, undoFailed: setUndoFailed }));
  return (
    <OfferBoxPageHandle.Provider value={handle}>
      <div ref={root} className="offer-box offer-box--found" tabIndex={-1}>
        {undoFailed ? (
          <p className="field-error" role="alert">
            {undoFailed}
          </p>
        ) : null}
        {box.entries.length > 0 ? (
          <>
            {view.today.tiers.length > 0 || view.today.followed.length > 0 ? (
              <OfferBoxDaySection
                name={t("offerBox.today")}
                day={view.today}
                today={box.today}
                nothing={t("offerBox.nothingToday")}
                followed={(count) => t("offerBox.followedToday", { count })}
              />
            ) : null}
            {view.earlier.tiers.length > 0 || view.earlier.followed.length > 0 ? (
              <OfferBoxDaySection
                name={t("offerBox.earlier")}
                day={view.earlier}
                today={box.today}
                nothing={t("offerBox.nothingEarlier")}
                followed={(count) => t("offerBox.followedEarlier", { count })}
                showDay
                dismissAll
              />
            ) : null}
            <FoldedEntries className="offer-box-later" summary={t("offerBox.laterBlock", { count: view.later.length })} hint={t("offerBox.laterHint")} entries={view.later} today={box.today} />
            <FoldedEntries className="offer-box-expired" summary={t("offerBox.expiredBlock", { count: view.expired.length })} hint={t("offerBox.expiredHint")} entries={view.expired} today={box.today} />
            <FoldedEntries className="offer-box-dismissed" summary={t("offerBox.dismissedBlock", { count: view.dismissed.length })} hint={t("offerBox.dismissedHint")} entries={view.dismissed} today={box.today} />
          </>
        ) : null}
        {rest}
      </div>
    </OfferBoxPageHandle.Provider>
  );
}

/** « Plus tard », « Expirées sans décision » or « Écartées »: folded at the foot of the box, absent when empty. */
function FoldedEntries({ className, summary, hint, entries, today }: { className: string; summary: string; hint: string; entries: OfferBoxItem[]; today: string }) {
  if (entries.length === 0) return null;
  return (
    <details className={`offer-box-followed ${className}`}>
      <summary>{summary}</summary>
      <p className="offer-box-nothing">{hint}</p>
      <ul className="offer-box-entries">
        {entries.map((entry) => (
          <OfferBoxLine key={entry.id} entry={entry} today={today} showDay />
        ))}
      </ul>
    </details>
  );
}

/** « Tout écarter (n) » is offered on a tier of « Précédemment » from this many entries. */
const DISMISS_ALL_FROM = 2;

/**
 * « Aujourd'hui » or « Précédemment »: its tiers (with « Tout écarter » for « Précédemment »), then its entries already
 * suivies, folded. `line`, under its heading on a phone (#898): « 12 arrivées aujourd'hui · 184 à traiter ». Each tier's
 * heading names the day too, on a phone, where it alone stays pinned (hidden from screen readers: the day's region says it).
 */
function OfferBoxDaySection({
  name,
  line,
  day,
  today,
  nothing,
  followed,
  showDay = false,
  dismissAll = false,
}: {
  name: string;
  line?: string;
  day: OfferBoxDay;
  today: string;
  nothing: string;
  followed: (count: number) => string;
  showDay?: boolean;
  dismissAll?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section className="offer-box-day" aria-labelledby={id}>
      <h3 id={id} className="offer-box-day-heading">
        {name}
      </h3>
      {line ? <p className="offer-box-day-line">{line}</p> : null}
      {day.tiers.length === 0 ? <p className="offer-box-nothing">{nothing}</p> : null}
      {day.tiers.map(({ tier, entries }) => (
        <section key={tier} className="offer-box-tier" data-tier={tier} aria-labelledby={`${id}-${tier}`}>
          <div className="offer-box-tier-heading">
            <span className="offer-box-tier-day" aria-hidden>
              {name} ·{" "}
            </span>
            <h4 id={`${id}-${tier}`}>
              {t(`offerBox.tiers.${tier}`)}
              <span> · {t(`offerBox.tierHints.${tier}`)}</span>
            </h4>
            {dismissAll && entries.length >= DISMISS_ALL_FROM ? <DismissAllButton entries={entries} tierName={t(`offerBox.tiers.${tier}`)} /> : null}
          </div>
          <ul className="offer-box-entries">
            {entries.map((entry) => (
              <OfferBoxLine key={entry.id} entry={entry} today={today} showDay={showDay} />
            ))}
          </ul>
        </section>
      ))}
      {day.followed.length > 0 ? (
        <details className="offer-box-followed">
          <summary>{followed(day.followed.length)}</summary>
          <ul className="offer-box-entries">
            {day.followed.map((entry) => (
              <OfferBoxLine key={entry.id} entry={entry} today={today} showDay={showDay} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/** A day as the Offer box writes it, in French time: « 9 nov. ». */
const parisDate = (instant: string, language: string) => new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(new Date(instant));

/** One Offer box entry: a Job Offer's, or an « À capturer » link's (ToCaptureLine). */
function OfferBoxLine({ entry, today, showDay }: { entry: OfferBoxItem; today: string; showDay: boolean }) {
  return isToCapture(entry) ? <ToCaptureLine entry={entry} showDay={showDay} /> : <JobOfferLine entry={entry} today={today} showDay={showDay} />;
}

/** Where an entry stands, as its title's pill says: « Suivie », « Plus tard · revient lundi n », « Écartée » and its reason. */
function StatePill({ entry }: { entry: OfferBoxItem }) {
  const { t, i18n } = useTranslation();
  if (entry.state === "followed") return <Pill tone="success">{t("offerBox.followed")}</Pill>;
  if (entry.state === "later" && entry.laterUntil) return <Pill tone="accent">{t("offerBox.laterUntil", { date: parisDate(entry.laterUntil, i18n.language) })}</Pill>;
  if (entry.state === "dismissed") {
    return <Pill>{entry.dismissalReason ? t("offerBox.dismissedWithReason", { reason: t(`offerBox.dismissalReasons.${entry.dismissalReason}`) }) : t("offerBox.dismissed")}</Pill>;
  }
  return null;
}

/**
 * An « À capturer » entry (ADR-0124): « À capturer », its link's title, the company its email named (#1257, at the head of
 * the facts as a Job Offer's employer is), the sender's domain and the day its email was read, no Match Score (« n.c. »), « Email » and « Non classée »; « Ouvrir pour capturer » (the Exit Page, a new tab: the
 * extension's Capture is used there), « Écarter » and « Plus tard » while undecided, « Revenir sur ce choix » once écartée.
 */
function ToCaptureLine({ entry, showDay }: { entry: OfferBoxToCaptureRead; showDay: boolean }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const receivedOn = parisDate(`${entry.arrivalDay}T12:00:00Z`, i18n.language);
  return (
    <OfferEntry
      className="offer-box-entry--to-capture"
      score={null}
      state={entry.state}
      label={entry.title}
      titleId={titleId}
      title={
        <>
          <span>{entry.title}</span>
          <Pill tone="warn">{t("offerBox.toCapture")}</Pill>
          <StatePill entry={entry} />
        </>
      }
      facts={
        <>
          {entry.employer ? `${entry.employer} · ` : null}
          {/* The sender's logo, beside « reçue de <domain> » (#1269): its domain's, none for a shared sending platform. */}
          <SiteName site={entry.senderDomain}>{t("offerBox.toCaptureFrom", { domain: entry.senderDomain, date: receivedOn })}</SiteName>
        </>
      }
      tags={
        <>
          {showDay ? <span className="offer-box-arrived">{t("offerBox.arrivedOn", { date: receivedOn })}</span> : null}
          {entry.sources.map(({ source }) => (
            <span key={source} className="offer-box-source">
              {t(`offerBox.sources.${source}`)}
            </span>
          ))}
          <span className="offer-box-profile">{t("offerBox.unsorted")}</span>
        </>
      }
    >
      {entry.state !== "dismissed" ? <p className="offer-box-hint">{t("offerBox.toCaptureHint")}</p> : null}
      <div className="offer-box-actions">
        {entry.state === "dismissed" ? (
          <ReconsiderButton entry={entry} />
        ) : (
          <>
            <ExternalLink className={buttonClass({ variant: "primary", size: "sm" })} href={entry.link} aria-describedby={titleId}>
              {t("offerBox.openToCapture")}
            </ExternalLink>
            <DismissButton entry={entry} describedBy={titleId} />
            {entry.state === "to_handle" ? <LaterButton entry={entry} /> : null}
          </>
        )}
      </div>
    </OfferEntry>
  );
}

/** The most « Voir l'offre sur <site> » links a card shows (#1385): its first copy's, then its other copies'. */
const MAX_SOURCE_LINKS = 3;

/**
 * One Job Offer's entry. Its title and « Lire l'offre » open its Job Offer, « Voir la candidature » its Application: on a
 * phone, from the Boîte de réception, the list's coach box leaving, the Application on its Fiche (#1332, CardLink). In
 * « Offres trouvées », on a Job Search's or a Job Digest's Fiche, they are plain links: the Application on its conversation.
 */
function JobOfferLine({ entry, today, showDay }: { entry: OfferBoxEntryRead; today: string; showDay: boolean }) {
  const { t, i18n } = useTranslation();
  const { jobOffer } = entry;
  const age = postingAge({ postedAt: jobOffer.postedAt, firstArrivalAt: entry.firstArrivalAt }, today);
  const arrivedOn = parisDate(`${entry.arrivalDay}T12:00:00Z`, i18n.language);
  const facts = [jobOffer.location, jobOffer.contractType ? t(`cvReview.contractTypes.${jobOffer.contractType}`) : null];
  const posted = age.postedDaysAgo === null ? null : age.postedDaysAgo === 0 ? t("offerBox.postedToday") : t("offerBox.postedAgo", { count: age.postedDaysAgo });
  const titleId = useId();
  const offerHref = useContext(OfferHref);
  // The vendor it came from (France Travail, APEC, an ATS), with its Entity Logo (ADR-0126 point 5, #1271).
  const vendor = jobOfferVendor(jobOffer.url);
  // Named as on the Job Offer's page: the name its page gave, else its address's host (#1295).
  const site = jobOffer.site ?? jobOfferSite({ source: { url: jobOffer.url ?? undefined } });
  const links = [...(jobOffer.url && site ? [{ url: jobOffer.url, site }] : []), ...entry.copies].slice(0, MAX_SOURCE_LINKS);
  return (
    <OfferEntry
      score={entry.matchScore}
      compared={entry.matchScoreCompared}
      state={entry.state}
      label={jobOffer.title}
      titleId={titleId}
      title={
        <>
          <CardLink href={offerHref(jobOffer.id)}>{jobOffer.title}</CardLink>
          <StatePill entry={entry} />
        </>
      }
      facts={
        jobOffer.employer?.trim() || facts.some(Boolean) ? (
          // The employer's logo, lazily: only the entries in view load theirs (ADR-0126, #1265).
          <EmployerFacts employer={jobOffer.employer} domain={jobOffer.employerDomain} facts={facts} />
        ) : null
      }
      tags={
        <>
          {showDay ? <span className="offer-box-arrived">{t("offerBox.arrivedOn", { date: arrivedOn })}</span> : null}
          {entry.sources.map(({ source }) => (
            <span key={source} className="offer-box-source">
              {t(`offerBox.sources.${source}`)}
            </span>
          ))}
          {vendor ? (
            <span className="offer-box-vendor">
              <EntityName entity={vendor}>{t("jobSearch.source", { site: vendor.name })}</EntityName>
            </span>
          ) : null}
          {posted || age.leavesInDays !== null ? (
            <span className="offer-box-age" data-soon={age.leavesInDays !== null || undefined}>
              {[posted, age.leavesInDays !== null ? t("offerBox.leavesIn", { count: age.leavesInDays }) : null].filter(Boolean).join(" · ")}
            </span>
          ) : null}
          <span className="offer-box-profile">{entry.profile?.name ?? t("offerBox.unsorted")}</span>
        </>
      }
      origin={
        // The offer's own address, through the Exit Page, as the Job Offer's page links it (#1295); none without one.
        // Then each other site publishing the same job (« même poste », #1385): MAX_SOURCE_LINKS links in all.
        links.length > 0 ? (
          <>
            {links.map((link) => (
              <OfferSourceLink key={link.url} url={link.url} site={link.site} aria-describedby={titleId}>
                {t("jobOffer.sourceLink", { site: link.site })}
              </OfferSourceLink>
            ))}
          </>
        ) : null
      }
    >
      {/* Found by an Employer lookup (ADR-0136): « Trouvée sur le site de l'employeur » and « Voir l'annonce reçue ». */}
      <FoundAtEmployer alias={jobOffer.jobBoardAlias} title={jobOffer.title} className="offer-box-found-at" />
      <div className="offer-box-actions">
        {entry.state === "followed" && entry.applicationId ? (
          <CardLink className={buttonClass({ size: "sm" })} href={routes.application(entry.applicationId)} aria-describedby={titleId}>
            {t("offerBox.seeApplication")}
          </CardLink>
        ) : entry.state === "dismissed" ? (
          <ReconsiderButton entry={entry} />
        ) : entry.state !== "expired" && entry.scoredWith ? (
          <FollowButton jobOfferId={jobOffer.id} profileId={entry.scoredWith.id} describedBy={titleId} />
        ) : null}
        {entry.state === "to_handle" || entry.state === "later" || entry.state === "expired" ? <DismissButton entry={entry} describedBy={titleId} /> : null}
        {entry.state === "to_handle" ? <LaterButton entry={entry} /> : null}
        <CardLink className={buttonClass({ variant: "quiet", size: "sm" })} href={offerHref(jobOffer.id)} aria-describedby={titleId}>
          {t("offerBox.read")}
        </CardLink>
      </div>
    </OfferEntry>
  );
}

/** « Suivre »: saves the Job Offer as an Application (« À postuler ») with the entry's Profile; the page then shows it « Suivie ». */
function FollowButton({ jobOfferId, profileId, describedBy }: { jobOfferId: string; profileId: string; describedBy: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const hydrated = useHydrated();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function follow() {
    setWorking(true);
    setFailed(false);
    const status = await fetch("/api/applications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobOfferId, profileId }) }).then(
      (response) => response.status,
      () => 0,
    );
    if (status === 200 || status === 201) {
      router.refresh();
      return;
    }
    setWorking(false);
    setFailed(true);
  }

  return (
    <>
      <button className={buttonClass({ variant: "primary", size: "sm" })} type="button" onClick={follow} disabled={!hydrated || working} aria-describedby={describedBy}>
        {working ? t("offerBox.following") : t("offerBox.follow")}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("offerBox.followError")}
        </p>
      ) : null}
    </>
  );
}

/** « Écarter » (`POST`) or « Revenir sur ce choix » (`DELETE`) one entry: whether it was done. */
async function decide(entryId: string, method: "POST" | "DELETE", reason?: DismissalReason | null): Promise<boolean> {
  const init: RequestInit =
    method === "POST" ? { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: reason ?? null }) } : { method };
  const status = await fetch(`/api/offer-box/${encodeURIComponent(entryId)}/dismissal`, init).then(
    (response) => response.status,
    () => 0,
  );
  return status === 204;
}

/**
 * « Écarter »: opens « Pourquoi ? (facultatif) », the Dismissal reasons and « Écarter sans motif ». Once écartée, the
 * page refreshes (the entry leaves the count, into « Écartées ») and a toast says so, with « Annuler », which takes the
 * keyboard focus since this line's buttons go; the toast closed, the focus goes to the box's heading (on a phone, to the
 * Top Bar's filter icon, the header behind it). An « Annuler »
 * that fails is said above the entries.
 */
function DismissButton({ entry, describedBy }: { entry: OfferBoxItem; describedBy: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const page = useContext(OfferBoxPageHandle);
  const hydrated = useHydrated();
  const reasonsId = useId();
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = entryTitle(entry);

  async function dismiss(reason: DismissalReason | null) {
    setWorking(true);
    setFailed(false);
    page.undoFailed(null);
    const done = await decide(entry.id, "POST", reason);
    setWorking(false);
    if (!done) {
      setFailed(true);
      return;
    }
    setOpen(false);
    toast({
      message: t("offerBox.dismissedToast", { title }),
      action: {
        label: t("offerBox.undo"),
        focus: true,
        onAction: () =>
          void decide(entry.id, "DELETE").then((undone) => {
            page.undoFailed(undone ? null : t("offerBox.undoError"));
            if (undone) router.refresh();
          }),
      },
      returnFocus: page.returnFocus,
    });
    router.refresh();
  }

  return (
    <>
      <button
        className={buttonClass({ size: "sm" })}
        type="button"
        aria-expanded={open}
        aria-controls={open ? reasonsId : undefined}
        aria-describedby={describedBy}
        disabled={!hydrated}
        onClick={() => setOpen(!open)}
      >
        {t("offerBox.dismiss")}
      </button>
      {open ? (
        <div id={reasonsId} className="offer-box-reasons" role="group" aria-label={t("offerBox.dismissWhy")}>
          <span aria-hidden>{t("offerBox.dismissWhy")}</span>
          {DISMISSAL_REASONS.map((reason) => (
            <button key={reason} className={buttonClass({ size: "sm" })} type="button" disabled={!hydrated || working} onClick={() => void dismiss(reason)}>
              {t(`offerBox.dismissalReasons.${reason}`)}
            </button>
          ))}
          <button className={buttonClass({ variant: "quiet", size: "sm" })} type="button" disabled={!hydrated || working} onClick={() => void dismiss(null)}>
            {t("offerBox.dismissWithoutReason")}
          </button>
        </div>
      ) : null}
      {failed ? (
        <p className="field-error" role="alert">
          {t("offerBox.dismissError")}
        </p>
      ) : null}
    </>
  );
}

/** « Revenir sur ce choix »: the entry écartée is à traiter again, and the page refreshes. */
function ReconsiderButton({ entry }: { entry: OfferBoxItem }) {
  const { t } = useTranslation();
  const router = useRouter();
  const hydrated = useHydrated();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function reconsider() {
    setWorking(true);
    setFailed(false);
    if (await decide(entry.id, "DELETE")) {
      router.refresh();
      return;
    }
    setWorking(false);
    setFailed(true);
  }

  return (
    <>
      <button
        className={buttonClass({ size: "sm" })}
        type="button"
        disabled={!hydrated || working}
        aria-label={t("offerBox.reconsiderLabel", { title: entryTitle(entry) })}
        onClick={() => void reconsider()}
      >
        {t("offerBox.reconsider")}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("offerBox.reconsiderError")}
        </p>
      ) : null}
    </>
  );
}

/** A write to the Offer box: its answer's status and body (0 and null when it did not reach the server). */
async function send(path: string, method: "POST" | "DELETE", body?: unknown): Promise<{ status: number; json: unknown }> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const response = await fetch(path, init).catch(() => null);
  if (!response) return { status: 0, json: null };
  return { status: response.status, json: await response.json().catch(() => null) };
}

/**
 * « Plus tard » (#817): the entry away until the next Monday 00:00 Paris time, no date to pick. Once done, the page
 * refreshes (the entry into « Plus tard », still counted) and a toast says when it comes back, with « Annuler », which
 * takes the keyboard focus since this line's buttons go.
 */
function LaterButton({ entry }: { entry: OfferBoxItem }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const page = useContext(OfferBoxPageHandle);
  const hydrated = useHydrated();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const path = `/api/offer-box/${encodeURIComponent(entry.id)}/later`;

  async function later() {
    setWorking(true);
    setFailed(false);
    page.undoFailed(null);
    const { status, json } = await send(path, "POST");
    setWorking(false);
    const laterUntil = json && typeof json === "object" && "laterUntil" in json && typeof json.laterUntil === "string" ? json.laterUntil : null;
    if (status !== 200 || !laterUntil) {
      setFailed(true);
      return;
    }
    toast({
      message: t("offerBox.laterToast", { title: entryTitle(entry), date: parisDate(laterUntil, i18n.language) }),
      action: {
        label: t("offerBox.undo"),
        focus: true,
        onAction: () =>
          void send(path, "DELETE").then(({ status: undone }) => {
            page.undoFailed(undone === 204 ? null : t("offerBox.laterUndoError"));
            if (undone === 204) router.refresh();
          }),
      },
      returnFocus: page.returnFocus,
    });
    router.refresh();
  }

  return (
    <>
      <button
        className={buttonClass({ variant: "quiet", size: "sm" })}
        type="button"
        disabled={!hydrated || working}
        aria-label={t("offerBox.laterLabel", { title: entryTitle(entry) })}
        onClick={() => void later()}
      >
        {t("offerBox.later")}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("offerBox.laterError")}
        </p>
      ) : null}
    </>
  );
}

/**
 * « Tout écarter (n) » on a tier of « Précédemment » (#817): the entries it shows, within the source chip, écartées
 * without a reason. Then the page refreshes and a toast says how many, with « Annuler », which puts back exactly those.
 */
function DismissAllButton({ entries, tierName }: { entries: OfferBoxItem[]; tierName: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const page = useContext(OfferBoxPageHandle);
  const hydrated = useHydrated();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function dismissAll() {
    setWorking(true);
    setFailed(false);
    page.undoFailed(null);
    const { status, json } = await send("/api/offer-box/dismissals", "POST", { entryIds: entries.map((entry) => entry.id) });
    setWorking(false);
    const dismissed = json && typeof json === "object" && "dismissed" in json && Array.isArray(json.dismissed) ? (json.dismissed as string[]) : null;
    if (status !== 200 || !dismissed) {
      setFailed(true);
      return;
    }
    toast({
      message: t("offerBox.dismissedAllToast", { count: dismissed.length }),
      action: {
        label: t("offerBox.undo"),
        focus: true,
        onAction: () =>
          void send("/api/offer-box/dismissals", "DELETE", { entryIds: dismissed }).then(({ status: undone }) => {
            page.undoFailed(undone === 204 ? null : t("offerBox.undoAllError"));
            if (undone === 204) router.refresh();
          }),
      },
      returnFocus: page.returnFocus,
    });
    router.refresh();
  }

  return (
    <>
      <button
        className={buttonClass({ variant: "quiet", size: "sm" })}
        type="button"
        disabled={!hydrated || working}
        aria-label={t("offerBox.dismissAllLabel", { tier: tierName, count: entries.length })}
        onClick={() => void dismissAll()}
      >
        {t("offerBox.dismissAll", { count: entries.length })}
      </button>
      {failed ? (
        <p className="field-error" role="alert">
          {t("offerBox.dismissAllError")}
        </p>
      ) : null}
    </>
  );
}
