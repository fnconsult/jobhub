"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type Ref, type RefObject, type SetStateAction } from "react";
import { useHeaderFold, type HeaderFold } from "@/components/header-fold";
import { Icons } from "@/components/icons";
import { compactTopBarPlaceOf, useTopBarPrimary } from "@/components/top-bar";
import "./FilterHeader.css";

/**
 * A page's filter header, first drawn for the Boîte de réception (#898, #1310, #1312) and shared with Mes candidatures
 * (#1314): a count line (a heading, the counts, a progress bar), then rows of chips, each with its count, on one line that
 * scrolls sideways within itself on a computer or an iPad. It sticks to the very top of the page's scrolling column, right
 * under the Top Bar. The Top Bar's filter icon (FilterTopBarTitle) folds it to its count line and unfolds it on a computer
 * or an iPad, folded by default on an iPad held upright, the Candidate's choice kept on the device (header-fold); on a
 * phone the header is behind that icon, which opens it as a panel under the bar over a scrim, closed by Échap, the scrim
 * or a choice, the focus back on the icon.
 */

/** Whether the header is open as a panel (a phone) and folded (wider), shared by the header and its Top Bar icon. */
export type FilterHeaderState = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  /** On a computer or an iPad: folded to its count line, or not; null while not known (FilterHeader.css decides). */
  fold: HeaderFold;
  toggleFold: () => void;
  /** The header's id, the panel the icon controls. */
  panelId: string;
};

/**
 * The header's state, its fold kept on the device under `foldKey` (HEADER_FOLD_KEYS); `null`: no Top Bar icon to fold it
 * (the header alone, in a test), unfolded.
 */
export function useFilterHeaderState(foldKey: string | null): FilterHeaderState {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const kept = useHeaderFold(foldKey ?? "");
  return foldKey === null ? { open, setOpen, fold: "unfolded", toggleFold: noop, panelId } : { open, setOpen, fold: kept.fold, toggleFold: kept.toggle, panelId };
}

const noop = () => {};

/** Closes the panel (a phone), the focus back where the Top Bar has the filter: its icon, or « … ». */
export function closeFilterPanel(state: FilterHeaderState) {
  state.setOpen(false);
  compactTopBarPlaceOf(state.panelId)?.focus({ preventScroll: true });
}

/**
 * The page's title in the Top Bar, then its filter icon: named by `name` (what the header shows, « Filtrer … : … »), a dot
 * while a filter is on (`on`); on a phone it opens the header as a panel under the bar and looks pressed while it is open,
 * wider it folds the header and looks pressed while it is unfolded. Before the page knows its width, both are drawn,
 * app.css showing the one for the screen's width. `header` null: no icon (the page has no header).
 */
export function FilterTopBarTitle({ title, header, id, label, name, on }: { title: string; header: FilterHeaderState | null; id: string; label: string; name: string; on: boolean }) {
  const glyph = useMemo(() => <FilterGlyph on={on} />, [on]);
  const icon = useTopBarPrimary(
    header ? { id, label, name, icon: Icons.filter, glyph, run: () => header.setOpen((open) => !open), expanded: header.open, controls: header.panelId } : null,
    header ? { run: header.toggleFold, expanded: header.fold === null ? undefined : header.fold === "unfolded" } : null,
  );
  return (
    <>
      <h1>{title}</h1>
      {icon}
    </>
  );
}

/** The filter icon, drawn in the accent while its panel is open (FilterHeader.css); while a filter is on, a dot on it. */
function FilterGlyph({ on }: { on: boolean }) {
  return (
    <span className="filter-glyph">
      <Icons.filter />
      {on ? <i className="filter-dot" aria-hidden /> : null}
    </span>
  );
}

/**
 * The header itself, `children` its count line and its rows of chips: sticky; folded to its count line wider; on a phone,
 * behind the Top Bar's icon or open as a panel under the bar, wherever the column is scrolled, over a scrim. Opened, the
 * focus goes on the chip chosen; Échap or the scrim closes it. `className`: the page's own, beside `filter-head`.
 */
export function FilterHeader({ state, className, headRef, children }: { state: FilterHeaderState; className?: string; headRef?: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const ownRef = useRef<HTMLDivElement>(null);
  const own = headRef ?? ownRef;
  const { open } = state;

  // Opened as a panel under the Top Bar (a phone), wherever the column is scrolled: pinned to the column's top, the bar's
  // bottom, before it is drawn; then the focus on the chip chosen, the column left where it was.
  useLayoutEffect(() => {
    if (!open) return;
    const head = own.current;
    const column = head?.closest("main");
    // On the header's parent, which holds the scrim too.
    if (column) head?.parentElement?.style.setProperty("--filter-panel-top", `${column.getBoundingClientRect().top}px`);
    head?.querySelector<HTMLElement>('.filter-chip[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [open, own]);

  return (
    <>
      <div
        ref={own}
        id={state.panelId}
        className={className ? `filter-head ${className}` : "filter-head"}
        data-open={open || undefined}
        data-fold={state.fold ?? undefined}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open) return;
          event.preventDefault();
          closeFilterPanel(state);
        }}
      >
        {children}
      </div>
      {/* Under the open panel (a phone): the page dimmed, out of reach; touched, it closes the panel. */}
      {open ? <div className="filter-scrim" aria-hidden onClick={() => closeFilterPanel(state)} /> : null}
    </>
  );
}

/**
 * The header's first line: its heading, its counts (`counts`, said when they change) and a progress bar (`progress`: how
 * far along, of what total, and its words); on a computer or an iPad on one line, what is left of the header folded.
 */
export function FilterCount({
  title,
  titleId,
  titleRef,
  counts,
  progress,
}: {
  title: string;
  titleId: string;
  titleRef?: Ref<HTMLHeadingElement>;
  counts: ReactNode;
  progress: { value: number; max: number; label: string };
}) {
  const width: CSSProperties = { width: `${progress.max === 0 ? 100 : Math.round((100 * progress.value) / progress.max)}%` };
  return (
    <div className="filter-count">
      <h2 id={titleId} ref={titleRef} tabIndex={-1}>
        {title}
      </h2>
      <p aria-live="polite">{counts}</p>
      <div className="filter-progress" role="progressbar" aria-label={progress.label} aria-valuemin={0} aria-valuemax={progress.max} aria-valuenow={progress.value}>
        <i style={width} />
      </div>
    </div>
  );
}

/** A chip: its words, its count, its accessible name (words and count), and whether it is the one chosen. */
export type FilterChip<K extends string> = { key: K; label: string; count: number; name: string; pressed: boolean };

/**
 * A row of chips, a group named `label`, each a toggle button (`aria-pressed`) with its count, a 44px target (ADR-0009).
 * On a computer or an iPad it stays on one line, scrolling sideways within itself, the chip chosen brought into view.
 */
export function FilterChips<K extends string>({ label, chips, onChoose, className }: { label: string; chips: readonly FilterChip<K>[]; onChoose: (key: K) => void; className?: string }) {
  const row = useRef<HTMLDivElement>(null);
  const chosen = chips.find((chip) => chip.pressed)?.key;
  useLayoutEffect(() => {
    const element = row.current;
    const chip = element?.querySelector('[aria-pressed="true"]');
    if (element && chip) revealInRow(element, chip);
  }, [chosen]);
  return (
    <div ref={row} className={className ? `filter-chips ${className}` : "filter-chips"} role="group" aria-label={label}>
      {chips.map((chip) => (
        <button key={chip.key} type="button" className="filter-chip" aria-pressed={chip.pressed} aria-label={chip.name} onClick={() => onChoose(chip.key)}>
          {chip.label}
          <span className="filter-chip-count">{chip.count}</span>
        </button>
      ))}
    </div>
  );
}

/** Scrolls `row` sideways, no further than needed, to show the whole of `chip`, one of its own. */
function revealInRow(row: Element, chip: Element) {
  const bounds = row.getBoundingClientRect();
  const { left, right } = chip.getBoundingClientRect();
  if (right > bounds.right) row.scrollLeft += right - bounds.right;
  else if (left < bounds.left) row.scrollLeft -= bounds.left - left;
}
