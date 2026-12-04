"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icons } from "@/components/icons";
import { SignOutButton } from "@/components/SignOutButton";
import { CompactTopBarActions, TopBarActionsProvider, useTopBarState } from "@/components/top-bar";
import { buttonClass } from "@/design/Button";
import { Drawer, DrawerTitle } from "@/design/Drawer";
import { Logo } from "@/design/Logo";
import { SIDEBAR_CLOSED, SIDEBAR_OPEN, SIDEBAR_STORAGE_KEY } from "@/design/sidebar-state";

/** `aria-current` of the link to the page shown. */
export const CURRENT = "page";
const MAIN_ID = "main";
/** Marks what is open inside the drawer and closes on Escape before the drawer does (the Usage Meter's card). */
const CLOSES_ON_ESCAPE = "[data-closes-on-escape]";

/**
 * What a page split into Sections tells the Top Bar (ADR-0024): the Section shown, named after
 * the page's title, and, for a Section shown alone on a phone, where the back arrow leads.
 */
export type TopBarBackLink = { href: string; label: string };
export type TopBarSection = { section: string; back: TopBarBackLink | null };
/** Sets (or clears) the Section the Top Bar names; SectionsLayout calls it. */
export const TopBarBack = createContext<(section: TopBarSection | null) => void>(() => {});

/** A page's Sections, which the sidebar takes over when the page's column has no room for their list. */
export type SidebarSectionsMenu = { title: string; label: string; items: ReadonlyArray<{ href: string; label: string; current: boolean }> };
/** Sets (or clears) the page's Sections for the sidebar; SectionsLayout calls it. */
export const SidebarSections = createContext<(menu: SidebarSectionsMenu | null) => void>(() => {});
/** Below this width (in rem) the page's column has no room for its Sections' list: the same as app.css. */
const CRAMPED_REM = 44;

/**
 * Closes the drawer, then does `action` once it has closed and given the focus back to the Menu button: what opens
 * beside the page (the Work Pane), which is inert behind the drawer. In the docked sidebar, `action` at once.
 */
export type CloseDrawerThen = (action: () => void) => void;

/** Inside the drawer, its closeDrawerThen; null in the docked sidebar and the page. */
const InDrawer = createContext<CloseDrawerThen | null>(null);

/**
 * What opens beside the page from inside the Sidebar's drawer (a HelpTerm of the Usage Meter, #608) waits for the drawer to
 * close, the page behind being inert until then: closeDrawerThen there, null anywhere else.
 */
export function useCloseDrawerThen(): CloseDrawerThen | null {
  return useContext(InDrawer);
}

/** Hides or shows the sidebar on wide screens. The state lives on <html data-sidebar>, which the CSS reads (see design/sidebar-state). */
function setHidden(hidden: boolean) {
  document.documentElement.dataset.sidebar = hidden ? SIDEBAR_CLOSED : SIDEBAR_OPEN;
  try {
    if (hidden) window.localStorage.setItem(SIDEBAR_STORAGE_KEY, SIDEBAR_CLOSED);
    else window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  } catch {
    // Storage blocked: the choice holds until the next page load.
  }
}

/**
 * The sidebar layout (#132, #134), whatever the sidebar holds: a skip link, the
 * sidebar (brand, the logo's symbol and its name (#988), and the button hiding it, `top` and the `nav` scrolling under it, the foot pinned at the bottom,
 * signing out), the Top
 * Bar with the Menu button, the page's `title` and `topBarEnd` (the Candidate's « Fiche », AI Activity's button, « Effacer »
 * or « Aide », #809; the Back Office Assistant's button), and the page as `<main>`, `beside` it (the Work Pane, the Fiche or
 * the Activité column). `title` is the page's `<h1>`: a string, an element that
 * is one itself (an editable title), or a fragment that starts with it (Recherches d'offres': the `<h1>`, then the Offer
 * box's filter icon, OfferBoxTopBarTitle, #898). Pages never render their own (ADR-0024).
 *
 * On a wide screen the sidebar sits beside the page and can be hidden
 * (remembered by this browser); the Menu button brings it back, the logo's symbol alone beside it. Below 64rem
 * it is a drawer: a modal dialog (Radix, ADR-0018) the Menu button opens, and
 * Escape, its close button or any link closes. `nav` gets the function its
 * links call to close the drawer, and `closeDrawerThen` for what opens beside the page
 * (the Work Pane): the page is inert behind the drawer, so that opens once the drawer has
 * closed, the focus back on the Menu button, which it then gives back to. Icons always come with words, but in the
 * compact Top Bar and on the brand's row: « Masquer le menu » and the drawer's « Fermer le menu », a ✕, are icons alone
 * named by their words (#1251, ADR-0009).
 *
 * `compactTopBar` (the Candidate's pages, #897): on a phone, below 40rem, the Top Bar is one line, « Menu » as an icon,
 * the title, the page's one action shown as an icon and « … » with the others in words (CompactTopBarActions); the
 * page's buttons (`topBarEnd`) then render nothing, and offer their actions to it (useTopBarAction). The server's HTML
 * holds both bars' buttons, and app.css shows those for the screen's width: the first paint is right without JavaScript.
 */
export function SidebarShell({
  brand,
  top,
  nav,
  foot,
  title,
  wide = false,
  topBarEnd,
  beside,
  pageInert = false,
  signOut = true,
  compactTopBar = false,
  dockAt = "64rem",
  children,
}: {
  brand: { href: string; label: string };
  top?: ReactNode;
  title?: ReactNode;
  nav: (closeDrawer: () => void, closeDrawerThen: CloseDrawerThen) => ReactNode;
  /** Above signing out, in the sidebar's foot (Mon compte); gets the drawer's close functions too. */
  foot?: (closeDrawer: () => void, closeDrawerThen: CloseDrawerThen) => ReactNode;
  wide?: boolean;
  /** The Top Bar's last buttons: the Back Office Assistant's; « Effacer » on the Candidate's pages (#601). */
  topBarEnd?: ReactNode;
  /** The columns beside the page, never over it: the Work Pane under « Conversation au centre » (#602), and an object's Fiche (#603). */
  beside?: ReactNode;
  /** A column open over the page, full screen on a phone (#608): the Top Bar and the page are out of reach behind it. */
  pageInert?: boolean;
  /** « Se déconnecter » at the end of the foot; false when the foot signs out itself (the Candidate's Mon compte menu). */
  signOut?: boolean;
  /** On a phone, the Top Bar on one line, icons alone, one action shown and the others under « … » (#897). */
  compactTopBar?: boolean;
  /** The Human Coach sidebar docks from 48rem (ADR-0099); other spaces keep 64rem. */
  dockAt?: "48rem" | "64rem";
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const wideQuery = `(width >= ${dockAt})`;
  const pathname = usePathname();
  const id = useId();
  // The drawer is open on the page it was opened on: going to another page closes it.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;
  const menuButton = useRef<HTMLButtonElement>(null);
  // What waits for the drawer to close before it happens (closeDrawerThen).
  const [afterDrawer, setAfterDrawer] = useState<(() => void) | null>(null);
  const topbar = useRef<HTMLElement>(null);
  const [shownSection, setShownSection] = useState<TopBarSection | null>(null);
  const back = shownSection?.back ?? null;
  // The Section shown, after the page's title: « Mon compte › Relances ».
  const crumb = shownSection ? <span className="topbar-crumb">{shownSection.section}</span> : null;
  const [sectionsMenu, setSectionsMenu] = useState<SidebarSectionsMenu | null>(null);
  // The page's column is too narrow for its Sections' list (the Coach Panel docked beside it).
  const [cramped, setCramped] = useState(false);
  // The main menu, asked for over the Sections on this page; another page brings the Sections back.
  const [mainMenuPath, setMainMenuPath] = useState<string | null>(null);
  const sectionsInSidebar = sectionsMenu !== null && cramped;
  const showSections = sectionsInSidebar && mainMenuPath !== pathname;
  const switchButton = useRef<HTMLButtonElement>(null);
  const topBarState = useTopBarState(compactTopBar);
  const mode = topBarState.mode;

  useEffect(() => {
    const main = document.getElementById(MAIN_ID);
    if (!main) return;
    const wide = window.matchMedia(wideQuery);
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const style = getComputedStyle(main);
      const column = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setCramped(wide.matches && column < CRAMPED_REM * rem);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    measure();
    return () => observer.disconnect();
  }, [wideQuery]);

  // The Top Bar's height, for what sticks under it as the page scrolls (--topbar-height in app.css):
  // it grows with the Text Size, and takes two rows on a phone but for the compact Top Bar (#897).
  useEffect(() => {
    const bar = topbar.current;
    if (!bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--topbar-height", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--topbar-height");
    };
  }, []);

  /** Between the main menu and the page's Sections; focus stays on the button that switches them. */
  function switchMenu(toMain: boolean) {
    setMainMenuPath(toMain ? pathname : null);
    requestAnimationFrame(() => switchButton.current?.focus());
  }
  const collapseButton = useRef<HTMLButtonElement>(null);

  // Widening the window past the space's breakpoint turns the drawer back into the sidebar.
  useEffect(() => {
    const query = window.matchMedia(wideQuery);
    const onChange = () => {
      if (query.matches) setDrawerPath(null);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [wideQuery]);

  function showMenu() {
    if (window.matchMedia(wideQuery).matches) {
      setHidden(false);
      // The button that hides it again takes the focus the Menu button had.
      requestAnimationFrame(() => collapseButton.current?.focus());
    } else setDrawerPath(pathname);
  }

  function hide() {
    setHidden(true);
    requestAnimationFrame(() => menuButton.current?.focus());
  }

  const closeDrawer = () => setDrawerPath(null);
  /** The drawer's closeDrawerThen: `action` waits for the drawer to close (onCloseAutoFocus). */
  const closeDrawerThen: CloseDrawerThen = (action) => {
    setAfterDrawer(() => action);
    setDrawerPath(null);
  };
  /** The docked sidebar's: nothing to close. */
  const runNow: CloseDrawerThen = (action) => action();

  const content = (inDrawer: boolean) => (
    <>
      <div className="sidebar-head">
        <Link className="brand" href={brand.href}>
          <Logo />
          {brand.label}
        </Link>
        {inDrawer ? (
          // As « Masquer le menu »: the ✕ alone, on the brand's row at its right, named by its words (#1251, ADR-0009).
          <button
            className="button button-quiet sidebar-close"
            type="button"
            aria-label={t("sidebar.close")}
            title={t("sidebar.close")}
            onClick={closeDrawer}
          >
            <Icons.close />
          </button>
        ) : (
          // Its icon alone, at the right of the brand, named by its words (and their tooltip).
          <button
            ref={collapseButton}
            className="button button-quiet sidebar-collapse"
            type="button"
            aria-label={t("sidebar.collapse")}
            title={t("sidebar.collapse")}
            aria-controls={`${id}-sidebar`}
            onClick={hide}
          >
            <Icons.collapse />
          </button>
        )}
      </div>
      <div className="sidebar-scroll">
        {showSections && !inDrawer ? (
          // No room beside the page for its Sections: the sidebar lists them, the main menu one arrow away.
          <>
            <button ref={switchButton} className="button button-quiet sidebar-switch" type="button" onClick={() => switchMenu(true)}>
              <Icons.back />
              {t("sidebar.mainMenu")}
            </button>
            <nav className="sidebar-nav" aria-label={sectionsMenu.label}>
              <p className="sidebar-group-label">{sectionsMenu.title}</p>
              <ul>
                {sectionsMenu.items.map((item) => (
                  <li key={item.href}>
                    <Link className="sidebar-link" href={item.href} aria-current={item.current ? CURRENT : undefined}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </>
        ) : (
          <>
            {top}
            {sectionsInSidebar && !inDrawer ? (
              <button ref={switchButton} className="button button-quiet sidebar-switch sidebar-switch-forward" type="button" onClick={() => switchMenu(false)}>
                {sectionsMenu.title}
                <Icons.chevron />
              </button>
            ) : null}
            {nav(closeDrawer, inDrawer ? closeDrawerThen : runNow)}
          </>
        )}
      </div>
      <div className="sidebar-foot">
        {foot?.(closeDrawer, inDrawer ? closeDrawerThen : runNow)}
        {signOut ? <SignOutButton /> : null}
      </div>
    </>
  );

  const shell = (
    <TopBarBack.Provider value={setShownSection}>
      <SidebarSections.Provider value={setSectionsMenu}>
        <div className="app-shell" data-dock-at={dockAt === "48rem" ? dockAt : undefined}>
          <a className="skip-link" href={`#${MAIN_ID}`}>
            {t("sidebar.skipToContent")}
          </a>
          <div id={`${id}-sidebar`} className="sidebar sidebar-docked">
            {content(false)}
          </div>
          <Drawer
            open={drawerOpen}
            onOpenChange={(open) => setDrawerPath(open ? pathname : null)}
            side="left"
            className="sidebar sidebar-drawer"
            onOpenAutoFocus={(event) => {
              // Focus starts on the current page's link (or Mon compte's menu button, on its pages), where the person is.
              const here = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(`.sidebar-link[aria-current="${CURRENT}"], .sidebar-link[data-current]`);
              if (here) {
                event.preventDefault();
                here.focus();
              }
            }}
            onEscapeKeyDown={(event) => {
              // Escape closes what is open in the drawer first (the Usage Meter's card), the drawer after.
              if (event.target instanceof Element && event.target.closest(CLOSES_ON_ESCAPE)) event.preventDefault();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              menuButton.current?.focus();
              setAfterDrawer(null);
              afterDrawer?.();
            }}
          >
            <DrawerTitle className="visually-hidden">{t("sidebar.menu")}</DrawerTitle>
            <InDrawer.Provider value={closeDrawerThen}>{content(true)}</InDrawer.Provider>
          </Drawer>
          {/*
            While the drawer is open the page behind is inert and hidden. Radix's
            modal hides everything else with aria-hidden, but it spares live regions
            and their ancestors, and every page's <main> holds one (the Job Search
            notifications): without this, <main> stayed in reach behind the drawer.
          */}
          <div className="workspace" inert={drawerOpen} aria-hidden={drawerOpen || undefined}>
            <header ref={topbar} className={compactTopBar ? "topbar topbar-compactable" : "topbar"} inert={pageInert || undefined}>
              {/* While the width is not known, both: app.css shows the icon on a phone, the button with its words above. */}
              {mode !== "compact" ? (
                <button
                  key="menu"
                  ref={mode === "wide" ? menuButton : undefined}
                  className={`${buttonClass()} menu-toggle`}
                  type="button"
                  aria-expanded={drawerOpen}
                  onClick={showMenu}
                >
                  <Icons.menu />
                  {t("sidebar.menu")}
                </button>
              ) : null}
              {mode !== "wide" ? (
                <button
                  key="menu-icon"
                  ref={mode === "compact" ? menuButton : undefined}
                  className="topbar-icon menu-toggle"
                  type="button"
                  aria-label={t("sidebar.menu")}
                  title={t("sidebar.menu")}
                  aria-expanded={drawerOpen}
                  onClick={showMenu}
                >
                  <Icons.menu />
                </button>
              ) : null}
              {/* The Sidebar collapsed (#988): its logo's symbol alone leads home, named by the brand's words. */}
              <Link className="topbar-brand" href={brand.href} aria-label={brand.label} title={brand.label}>
                <Logo />
              </Link>
              <div className="topbar-title">
                {/* A Section alone on a phone: the title leads back to the list, behind an arrow, as on iOS. */}
                {typeof title === "string" ? (
                  <>
                    <h1>
                      {back ? (
                        <Link className="topbar-back" href={back.href}>
                          <Icons.back />
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                    </h1>
                    {crumb}
                  </>
                ) : (
                  <>
                    {back ? (
                      <Link className="topbar-back" href={back.href} aria-label={back.label}>
                        <Icons.back />
                      </Link>
                    ) : null}
                    {title}
                    {crumb}
                  </>
                )}
              </div>
              {topBarEnd}
              {mode !== "wide" ? <CompactTopBarActions /> : null}
            </header>
            <main id={MAIN_ID} tabIndex={-1} className={wide ? "page page-wide" : "page"} inert={pageInert || undefined}>
              {children}
            </main>
            {beside}
          </div>
        </div>
      </SidebarSections.Provider>
    </TopBarBack.Provider>
  );
  // The page's buttons, its own included, offer their actions to the compact Top Bar.
  return <TopBarActionsProvider state={topBarState}>{shell}</TopBarActionsProvider>;
}
