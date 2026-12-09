import { offerBoxFilterOf, offerBoxView, type OfferBoxFilter, type OfferBoxView } from "@jobhub/shared";
import { Funnel } from "lucide-react-native";
import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type Dispatch, type ReactNode, type Ref, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { useOfferBox } from "../api/reads";
import { useCompactTopBar, useFocusTopBarPrimary, useTopBarPrimary } from "../shell/top-bar";
import { space } from "../theme/theme";
import { FilterChipRow, FilterCountLine, FilterPanel, useHeaderFold } from "../ui/FilterHeader";

/**
 * The Offer box's source chip and, on a phone, whether its header is open as a panel under the Top Bar (#899, as the
 * web's #898), with columns, whether it is folded (#1312, as the web's on a computer): shared by the box, in the thread,
 * and its filter icon in the Top Bar.
 */
type FilterState = {
  filter: OfferBoxFilter;
  setFilter: Dispatch<SetStateAction<OfferBoxFilter>>;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  folded: boolean;
  toggleFolded: () => void;
};

/** The panel's and its scrim's test ids. */
const PANEL_TEST_ID = "offer-box-filter-panel";
const SCRIM_TEST_ID = "offer-box-scrim";

const FilterContext = createContext<FilterState | null>(null);

/**
 * The Offer box's filter: the page's, under OfferBoxFilterArea, its own otherwise. `inTopBar`: its header is behind the
 * compact Top Bar's filter icon (a phone, the box in its page), and not in the box.
 */
export function useOfferBoxFilter(): { filter: OfferBoxFilter; setFilter: (filter: OfferBoxFilter) => void; inTopBar: boolean; folded: boolean } {
  const shared = useContext(FilterContext);
  const [own, setOwn] = useState<OfferBoxFilter>("all");
  const compact = useCompactTopBar();
  return shared
    ? { filter: shared.filter, setFilter: shared.setFilter, inTopBar: compact, folded: !compact && shared.folded }
    : { filter: own, setFilter: setOwn, inTopBar: false, folded: false };
}

/**
 * The Boîte de réception's page around its conversation (`children`, the Offer box leading its thread): holds the box's
 * filter for the box and for the compact Top Bar, where, on a phone (#899, as the web's #898), the box's header goes
 * behind the filter icon (OfferBoxFilterPanel). With columns the box keeps its header. `source`: the address's
 * `source=` (#1231, ADR-0124, a deep link `/recherches?source=email`), which chooses a chip when the page opens, or when a
 * link brings it to the page already open; an unknown value is ignored.
 */
export function OfferBoxFilterArea({ source, children }: { source?: string | readonly string[]; children: ReactNode }) {
  const chosen = offerBoxFilterOf(source);
  const [filter, setFilter] = useState<OfferBoxFilter>(chosen ?? "all");
  const [open, setOpen] = useState(false);
  const [folded, toggleFolded] = useHeaderFold("offerBox");
  // A link to the page already open, with another `source=`: its chip, chosen as the address changes.
  const [read, setRead] = useState(chosen);
  if (chosen !== read) {
    setRead(chosen);
    if (chosen) setFilter(chosen);
  }
  return (
    <FilterContext.Provider value={{ filter, setFilter, open, setOpen, folded, toggleFolded }}>
      <View style={{ flex: 1 }}>
        {children}
        <OfferBoxFilterPanel />
      </View>
    </FilterContext.Provider>
  );
}

/**
 * The compact Top Bar's filter icon and, opened by it, the box's header as a panel pinned under the bar, wherever the
 * thread is scrolled, over a scrim that dims the entries and the conversation's box and closes it when touched. The icon
 * is named by the count and the source (« Filtrer les offres à traiter : 2 à traiter, toutes les sources »), carries a
 * dot while a source is chosen, and looks pressed while the panel is open. The panel opens with the screen reader's
 * focus on the chip chosen; choosing a source filters the box and closes it, as Android's back and Échap do, the focus
 * back on the icon (or on « … », an AI action running in the icon's place). With columns (#1312, as the web's on a
 * computer), the same icon alone, first on the wide bar, folds the box's header to its count and unfolds it, looking
 * pressed while it is unfolded; no panel there.
 */
function OfferBoxFilterPanel() {
  const { t } = useTranslation();
  const state = useContext(FilterContext)!;
  const compact = useCompactTopBar();
  const focusPrimary = useFocusTopBarPrimary();
  const box = useOfferBox();
  const view = box.data ? offerBoxView(box.data, state.filter) : null;
  const shown = compact && view !== null;
  const open = shown && state.open;
  const chosen = useRef<ComponentRef<typeof View>>(null);

  const source = state.filter === "all" ? t("offerBox.filterAll") : t("offerBox.filterSource", { source: t(`offerBox.sources.${state.filter}`) });
  const named = view ? { label: t("offerBox.filter"), accessibleName: t("offerBox.filterName", { count: view.toHandle, source }), badge: state.filter !== "all", icon: Funnel } : null;
  useTopBarPrimary(
    named
      ? compact
        ? { ...named, expanded: state.open, run: () => state.setOpen((was) => !was) }
        : { ...named, iconOnly: true, expanded: !state.folded, run: state.toggleFolded }
      : null,
  );

  const close = () => {
    state.setOpen(false);
    focusPrimary();
  };
  const choose = (filter: OfferBoxFilter) => {
    state.setFilter(filter);
    close();
  };
  // Back to a wider window, or the box gone: closed, so it does not open again by itself.
  const { setOpen } = state;
  useEffect(() => {
    if (!shown) setOpen(false);
  }, [shown, setOpen]);

  // Échap on a hardware keyboard, Android's back, the scrim: the panel closes, the focus back on the icon.
  return (
    <FilterPanel open={open && view !== null} onClose={close} chosen={chosen} testID={PANEL_TEST_ID} scrimTestID={SCRIM_TEST_ID}>
      {view ? <OfferBoxHeader view={view} filter={state.filter} onChoose={choose} chosenRef={chosen} /> : null}
    </FilterPanel>
  );
}

/**
 * The Offer box's header: « Offres à traiter », « N à traiter · k traitées », the progress, then the source chips
 * (« Toutes » first), each with how many of its entries are à traiter. In the box with columns, in the filter's panel
 * on a phone. `chosenRef`: the chip chosen, for the focus. `folded` (with columns, #1312): without its chips.
 */
export function OfferBoxHeader({
  view,
  filter,
  onChoose,
  chosenRef,
  folded = false,
}: {
  view: OfferBoxView;
  filter: OfferBoxFilter;
  onChoose: (filter: OfferBoxFilter) => void;
  chosenRef?: Ref<ComponentRef<typeof View>>;
  folded?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space[2] }}>
      <FilterCountLine title={t("offerBox.title")} line={`${view.toHandle} ${t("offerBox.toHandle")} · ${t("offerBox.treated", { count: view.treated })}`} value={view.treated} max={view.toHandle + view.treated} />
      {folded ? null : (
        <FilterChipRow
          label={t("offerBox.chips")}
          chips={view.chips.map(({ source, toHandle }) => ({
            key: source,
            label: `${t(`offerBox.sources.${source}`)} ${toHandle}`,
            name: t("offerBox.chipCount", { source: t(`offerBox.sources.${source}`), count: toHandle }),
            selected: filter === source,
          }))}
          onChoose={onChoose}
          chosenRef={chosenRef}
        />
      )}
    </View>
  );
}
