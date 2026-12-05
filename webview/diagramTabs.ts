/**
 * The tabs of the diagrams written one right after the other, laid out with the same overview (`.seqnotes-pair-tabs` of
 * render.ts): one panel shown at a time, the others hidden until their tab is selected, or something in them is gone to
 * (`revealTab`, through `revealHidden` of webview/details.ts). Printed, all the panels are shown (preview.css).
 */
import type { DiagramTabState } from '../src/shared/protocol';

const TAB = 'seqnotes-diagram-tab';
const PANEL = 'seqnotes-tab-panel';
const SELECTED = 'seqnotes-tab-selected';
const SELECTION_EVENT = 'seqnotes-tab-selection';
/** Class of a tab whose hidden diagram has highlighted items (`markActiveTabs`). */
const HAS_ACTIVE = 'seqnotes-tab-has-active';
/** Class of a tab whose diagram changed since the revision compared with (`markTabChanges`). */
const CHANGED = 'seqnotes-tab-changed';

const tabsOf = (pair: Element): HTMLElement[] => Array.from(pair.querySelectorAll<HTMLElement>(`:scope > .seqnotes-seq-col > .seqnotes-diagram-tabs > .${TAB}`));
const panelsOf = (pair: Element): HTMLElement[] => Array.from(pair.querySelectorAll<HTMLElement>(`:scope > .seqnotes-seq-col > .${PANEL}`));
const pairsOf = (root: ParentNode): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.seqnotes-pair-tabs'));

/** Shows the diagram of the tab at `index` of `pair`, and hides the others. */
function selectTab(pair: Element, index: number, notify = true): void {
  const panels = panelsOf(pair);
  if (!panels[index]) {
    return;
  }
  const changed = !panels[index].classList.contains(SELECTED);
  panels.forEach((panel, i) => panel.classList.toggle(SELECTED, i === index));
  tabsOf(pair).forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
  });
  if (changed && notify) {
    pair.dispatchEvent(new Event(SELECTION_EVENT, { bubbles: true }));
  }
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

function stateOf(pair: HTMLElement): DiagramTabState {
  const tabs = tabsOf(pair);
  return {
    heading: pair.dataset.seqnotesTabHeading,
    labels: tabs.map((tab) => tab.textContent ?? ''),
    selected: Math.max(0, tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')),
  };
}

function duplicateHeadings(groups: DiagramTabState[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { heading } of groups) {
    if (heading !== undefined) {
      if (seen.has(heading)) {
        duplicates.add(heading);
      }
      seen.add(heading);
    }
  }
  return duplicates;
}

/** The selected tab in each group, with the information needed to find it again after an update. */
export function tabStates(root: ParentNode): DiagramTabState[] {
  return pairsOf(root).map(stateOf);
}

/** Reserves the matches by heading and labels across all groups before falling back to position for a renamed tab. */
export function restoredTabIndexes(groups: DiagramTabState[], states: DiagramTabState[]): number[] {
  const matches: (DiagramTabState | undefined)[] = groups.map(() => undefined);
  const used = new Set<DiagramTabState>();
  const ambiguous = new Set([...duplicateHeadings(groups), ...duplicateHeadings(states)]);
  // A state whose heading is that of another group not matched yet is kept for it: not given to this one by position or labels.
  const keptForAnother = (group: DiagramTabState, state: DiagramTabState): boolean =>
    state.heading !== undefined &&
    state.heading !== group.heading &&
    !ambiguous.has(state.heading) &&
    groups.some((other, j) => !matches[j] && other !== group && other.heading === state.heading);
  const match = (accept: (group: DiagramTabState, state: DiagramTabState) => boolean, byPosition = false): void => {
    groups.forEach((group, i) => {
      if (matches[i]) {
        return;
      }
      const candidate = (state: DiagramTabState | undefined): state is DiagramTabState =>
        state !== undefined && !used.has(state) && !keptForAnother(group, state) && accept(group, state);
      const state = byPosition ? states[i] : states.find(candidate);
      if (candidate(state)) {
        matches[i] = state;
        used.add(state);
      }
    });
  };
  const sameCount = (group: DiagramTabState, state: DiagramTabState): boolean => group.labels.length === state.labels.length;
  const sameLabels = (group: DiagramTabState, state: DiagramTabState): boolean => sameCount(group, state) && group.labels.every((label, i) => label === state.labels[i]);
  const sameHeading = (group: DiagramTabState, state: DiagramTabState): boolean => group.heading !== undefined && group.heading === state.heading;
  const sameUniqueHeading = (group: DiagramTabState, state: DiagramTabState): boolean => group.heading !== undefined && sameHeading(group, state) && !ambiguous.has(group.heading);
  match((group, state) => sameUniqueHeading(group, state) && sameLabels(group, state));
  match(sameLabels, true);
  match((group, state) => sameHeading(group, state) && sameLabels(group, state));
  match((group, state) => sameUniqueHeading(group, state) && group.labels.some((label) => state.labels.includes(label)));
  match(sameLabels);
  match(sameUniqueHeading);
  match(sameCount, true);
  return groups.map((group, i) => {
    const state = matches[i];
    if (!state) {
      return group.selected;
    }
    const selected = group.labels.indexOf(state.labels[state.selected]);
    return selected >= 0 ? selected : sameCount(group, state) ? state.selected : group.selected;
  });
}

/** Links each tab to its panel and restores the selection in each group. */
export function initTabs(root: ParentNode, idPrefix: string, states: DiagramTabState[] = []): void {
  const pairs = pairsOf(root);
  const selected = restoredTabIndexes(pairs.map(stateOf), states);
  pairs.forEach((pair, i) => {
    const panels = panelsOf(pair);
    tabsOf(pair).forEach((tab, index) => {
      const panel = panels[index];
      if (panel) {
        const id = `${idPrefix}-diagram-${i}-${index}`;
        tab.id = `${id}-tab`;
        panel.id = `${id}-panel`;
        tab.setAttribute('aria-controls', panel.id);
        panel.setAttribute('aria-labelledby', tab.id);
      }
    });
    selectTab(pair, selected[i], false);
  });
}

/** Selects the tabs clicked in `root`, and those moved to with the arrow keys (Home, End) in their tab list. */
export function setUpDiagramTabs(root: HTMLElement, signal?: AbortSignal, onSelection?: () => void): void {
  if (onSelection) {
    root.addEventListener(SELECTION_EVENT, onSelection, { signal });
  }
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
