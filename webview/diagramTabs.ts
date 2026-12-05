/**
 * The tabs of the diagrams written one right after the other, laid out with the same overview (`.seqnotes-pair-tabs` of
 * render.ts): one panel shown at a time, the others hidden until their tab is selected, or something in them is gone to
 * (`revealTab`, through `revealHidden` of webview/details.ts). Printed, all the panels are shown (preview.css).
 */

const TAB = 'seqnotes-diagram-tab';
const PANEL = 'seqnotes-tab-panel';
const SELECTED = 'seqnotes-tab-selected';
/** Class of a tab whose hidden diagram has highlighted items (`markActiveTabs`). */
const HAS_ACTIVE = 'seqnotes-tab-has-active';
/** Class of a tab whose diagram changed since the revision compared with (`markTabChanges`). */
const CHANGED = 'seqnotes-tab-changed';

const tabsOf = (pair: Element): HTMLElement[] => Array.from(pair.querySelectorAll<HTMLElement>(`:scope > .seqnotes-seq-col > .seqnotes-diagram-tabs > .${TAB}`));
const panelsOf = (pair: Element): HTMLElement[] => Array.from(pair.querySelectorAll<HTMLElement>(`:scope > .seqnotes-seq-col > .${PANEL}`));
const pairsOf = (root: ParentNode): Element[] => Array.from(root.querySelectorAll('.seqnotes-pair-tabs'));

/** Shows the diagram of the tab at `index` of `pair`, and hides the others. */
export function selectTab(pair: Element, index: number): void {
  const panels = panelsOf(pair);
  if (!panels[index]) {
    return;
  }
  panels.forEach((panel, i) => panel.classList.toggle(SELECTED, i === index));
  tabsOf(pair).forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)));
}

/** The panel of a tab not selected that holds `el`, which is not displayed. */
export function hiddenTabPanel(el: Element): HTMLElement | undefined {
  const panel = el.closest<HTMLElement>(`.${PANEL}`);
  return panel && !panel.classList.contains(SELECTED) ? panel : undefined;
}

/** Selects the tab of the diagram that holds `el`, when it is hidden. */
export function revealTab(el: Element): void {
  const panel = hiddenTabPanel(el);
  const pair = panel?.closest('.seqnotes-pair');
  if (panel && pair) {
    selectTab(pair, panelsOf(pair).indexOf(panel));
  }
}

/** The tab that stands for `el` when its diagram is hidden. */
export function tabShownAt(el: Element): Element | undefined {
  const panel = hiddenTabPanel(el);
  const pair = panel?.closest('.seqnotes-pair');
  return panel && pair ? tabsOf(pair)[panelsOf(pair).indexOf(panel)] : undefined;
}

/**
 * Marks the tabs of `root` whose diagram has highlighted items (`active`), shown when the diagram is hidden: the items
 * of a heading may be in the diagram of another tab.
 */
export function markActiveTabs(root: ParentNode, active: string): void {
  for (const pair of pairsOf(root)) {
    const panels = panelsOf(pair);
    tabsOf(pair).forEach((tab, i) => tab.classList.toggle(HAS_ACTIVE, panels[i]?.querySelector(`.${active}`) !== null));
  }
}

/** Marks the tabs whose diagram changed (in `content` marked by `markChanges` of webview/diff.ts). */
export function markTabChanges(content: ParentNode): void {
  for (const pair of pairsOf(content)) {
    const panels = panelsOf(pair);
    tabsOf(pair).forEach((tab, i) => {
      const changed = Array.from(panels[i]?.querySelectorAll('[data-seqnotes-diff]') ?? []).find((el) => !el.closest('.seqnotes-diff-old-diagram'));
      if (changed) {
        tab.classList.add(CHANGED);
        tab.dataset.seqnotesTabDiff = changed.getAttribute('data-seqnotes-diff') ?? '';
      }
    });
  }
}

/** The tab selected in each group of `root`, with the labels of its tabs, to select it again in an update. */
export interface TabState {
  labels: string;
  selected: number;
}

export function tabStates(root: ParentNode): TabState[] {
  return pairsOf(root).map((pair) => {
    const tabs = tabsOf(pair);
    return { labels: tabs.map((tab) => tab.textContent).join('\n'), selected: Math.max(0, tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')) };
  });
}

/**
 * Selects again the tabs of `states` (`tabStates`) in the groups of `root`: in the group at the same place with the same
 * tabs, or else in the first other one with them, as when a group is added before.
 */
export function restoreTabs(root: ParentNode, states: TabState[] | undefined): void {
  if (!states?.length) {
    return;
  }
  const used = new Set<TabState>();
  pairsOf(root).forEach((pair, i) => {
    const labels = tabsOf(pair).map((tab) => tab.textContent).join('\n');
    const state = states[i]?.labels === labels && !used.has(states[i]) ? states[i] : states.find((s) => s.labels === labels && !used.has(s));
    if (state) {
      used.add(state);
      selectTab(pair, state.selected);
    }
  });
}

/** Selects the tabs clicked in `root`, and those moved to with the arrow keys (Home, End) in their tab list. */
export function setUpDiagramTabs(root: HTMLElement, signal?: AbortSignal): void {
  const select = (tab: HTMLElement, focus: boolean): void => {
    const pair = tab.closest('.seqnotes-pair');
    if (!pair) {
      return;
    }
    selectTab(pair, tabsOf(pair).indexOf(tab));
    if (focus) {
      tab.focus();
    }
  };
  root.addEventListener(
    'click',
    (e) => {
      const tab = (e.target as Element).closest<HTMLElement>(`.${TAB}`);
      if (tab) {
        select(tab, false);
      }
    },
    { signal },
  );
  // Not a jump to the source line.
  root.addEventListener(
    'dblclick',
    (e) => {
      if ((e.target as Element).closest(`.${TAB}`)) {
        e.stopPropagation();
      }
    },
    { capture: true, signal },
  );
  root.addEventListener(
    'keydown',
    (e) => {
      const tab = (e.target as Element).closest<HTMLElement>(`.${TAB}`);
      const pair = tab?.closest('.seqnotes-pair');
      if (!tab || !pair) {
        return;
      }
      const tabs = tabsOf(pair);
      const index = tabs.indexOf(tab);
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next !== undefined) {
        e.preventDefault();
        select(tabs[(next + tabs.length) % tabs.length], true);
      }
    },
    { signal },
  );
}
