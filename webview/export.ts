/**
 * Script of an exported HTML file: the side-by-side layout and the arrow ⇔ step highlighting of the preview,
 * without the parts that talk to VS Code.
 */
import { setUpCodeCopy } from './codeCopy';
import { createCodeView } from './codeView';
import {
  allDetailsOpen,
  DETAIL_COLUMNS_EVENT,
  detailColumnStates,
  detailStates,
  DETAIL_SELECTOR,
  hasDetails,
  restoreDetailColumns,
  restoreDetails,
  setDetailsOpen,
  setupDetailColumns,
  type DetailState,
} from './details';
import { initTabs, setUpDiagramTabs } from './diagramTabs';
import { setupDiffBar } from './diffBar';
import { setupFootnotePopup } from './footnotePopup';
import { setUpIndexList } from './indexList';
import { activeFor, endsDrag, revealCounterpart, scrollToFragment, showActive, trackPresses, type Active } from './linking';
import { setupNoteJumps } from './noteJumps';
import { addSplitter, applySplit } from './splitter';
import { setupTableTree } from './tableTree';
import { setupToc } from './toc';
import { windowScrollHost } from './viewerContext';
import { layoutWireframes, linkTarget, remountWireframes } from './wireframe';

const root = document.getElementById('seqnotes-root')!;
const titles = document.body.dataset;
const scroll = windowScrollHost();
const width = Number(titles.seqnotesSplitMinWidth);
const splitMinWidth = Number.isFinite(width) ? width : 1000;

let pinned: Active | undefined;
let printing = false;
/** Whether each range of the detailed design (and the columns of it of each table) was open before printing, which opens them all. */
let detailsBeforePrint: { ranges: DetailState[]; columns: DetailState[] } | undefined;

trackPresses();

// The boundary of the pairs side by side, as in the preview: added before the layout, whose grid has a column for it.
// The width is not kept: the file opens with the default one.
root.querySelectorAll('.seqnotes-pair:not(.seqnotes-pair-stacked)').forEach((pair) => {
  addSplitter(pair, titles.seqnotesSplitterTitle ?? '', (percent) => {
    applySplit(document.body, percent);
  });
});

function applyLayout(): void {
  // Printed pages are laid out vertically: the sticky diagram column does not work on paper.
  document.body.classList.toggle('seqnotes-wide', !printing && window.innerWidth >= splitMinWidth);
}

applyLayout();
window.addEventListener('resize', applyLayout);
window.addEventListener('beforeprint', () => {
  printing = true;
  // The whole document is printed: the wireframes of the ranges are laid out once they are shown.
  detailsBeforePrint = { ranges: detailStates(root), columns: detailColumnStates(root) };
  setDetailsOpen(root, true);
  applyLayout();
  // At once, so that the parts are boxed where they are printed.
  layoutWireframes(root);
});
window.addEventListener('afterprint', () => {
  printing = false;
  restoreDetails(root, detailsBeforePrint?.ranges, false);
  restoreDetailColumns(root, detailsBeforePrint?.columns, false);
  detailsBeforePrint = undefined;
  applyLayout();
});

// The ranges of the detailed design (`<!-- detail -->`), and the columns of it of the tables (`detail=`): folded, or open
// with the setting `showDetails` (`--details`), and opened and folded all at once with a button at the bottom right.
if (hasDetails(root)) {
  setDetailsOpen(root, titles.seqnotesShowDetails !== undefined);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'seqnotes-details-toggle';
  const showState = (): void => {
    const open = allDetailsOpen(root);
    button.textContent = (open ? titles.seqnotesDetailsHideTitle : titles.seqnotesDetailsShowTitle) ?? '';
    button.setAttribute('aria-pressed', String(open));
  };
  button.addEventListener('click', () => {
    setDetailsOpen(root, !allDetailsOpen(root));
    showState();
  });
  // Also when one of them is opened or folded by itself (`toggle` does not bubble): once a frame, as all of them fire it
  // when they are opened or folded all at once.
  let stateQueued = false;
  const queueState = (): void => {
    if (!printing && !stateQueued) {
      stateQueued = true;
      requestAnimationFrame(() => {
        stateQueued = false;
        showState();
      });
    }
  };
  root.addEventListener(
    'toggle',
    (e) => {
      if ((e.target as Element).matches(DETAIL_SELECTOR)) {
        queueState();
      }
    },
    true,
  );
  root.addEventListener(DETAIL_COLUMNS_EVENT, queueState);
  showState();
  document.body.append(button);
}

remountWireframes(root);
// The line numbers and the marks of the spaces are not kept: the file opens without them.
setUpCodeCopy(root, titles, createCodeView(document.body, titles));

// The forms of the document do not leave it, as in the preview.
root.addEventListener('submit', (e) => e.preventDefault());

// Other links are left to the browser, as in the document.
setupFootnotePopup(
  root,
  (href) => {
    if (!href.startsWith('#')) {
      return false;
    }
    scrollToFragment(root, href, scroll);
    return true;
  },
  { container: document.body, id: 'seqnotes-footnote-popup' },
);

setupTableTree(root);
setupDetailColumns(root);

// With the `toc` setting of the export (`exportPage` in src/export/exportPage.ts).
if (titles.seqnotesToc !== undefined) {
  setupToc(root, { container: document.body, title: titles.seqnotesTocTitle ?? '', scroll }).build(true);
}

// The differences from a revision rendered in the page (`ExportPage.diff` in src/export/exportPage.ts), hidden and shown by the bar.
const { seqnotesDiffLabel: diffLabel, seqnotesDiffStats: diffStats } = titles;
if (diffLabel !== undefined && diffStats !== undefined) {
  const [added = 0, changed = 0, deleted = 0] = diffStats.split(',').map(Number);
  const onToggle = (shown: boolean): void => {
    document.body.classList.toggle('seqnotes-diff-off', !shown);
  };
  setupDiffBar(root, { onToggle }, { container: document.body, titles, scroll }).show({ label: diffLabel, stats: { added, changed, deleted } });
  // The button of the ranges of the detailed design goes above the bar.
  document.body.classList.add('seqnotes-with-diff-bar');
}

// The diagrams written one right after the other, shown in tabs.
initTabs(root, 'seqnotes');
setUpDiagramTabs(root);

// The list of the documents (index.html).
const index = root.querySelector<HTMLElement>('.seqnotes-index');
if (index) {
  setUpIndexList(index);
}

root.addEventListener('mouseover', (e) => showActive(root, activeFor(linkTarget(e)) ?? pinned));
root.addEventListener('mouseleave', () => showActive(root, pinned));

root.addEventListener('click', (e) => {
  const target = e.target as Element;
  const link = target.closest('a[href]');
  if (link) {
    const href = link.getAttribute('href')!;
    if (href.startsWith('#')) {
      e.preventDefault();
      scrollToFragment(root, href, scroll);
    }
    return;
  }
  const active = endsDrag(e) ? undefined : activeFor(linkTarget(e));
  if (active) {
    pinned = { pair: active.pair, target: active.target };
    showActive(root, pinned);
    revealCounterpart(active, scroll);
  }
});

const noteJumps = setupNoteJumps(root, {
  scroll,
  pin(active, reveal) {
    pinned = { pair: active.pair, target: active.target };
    showActive(root, pinned);
    if (reveal) {
      revealCounterpart(active, scroll);
    }
  },
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    pinned = undefined;
    showActive(root, undefined);
    noteJumps.clear();
  }
});

// Opened at a heading by a link from another exported document (`other.html#heading`): the browser finds the ID of a
// heading (`sn-heading`) but not its text, nor the anchor of a duplicate one. Once the wireframes are laid out.
function scrollToHash(): void {
  if (location.hash.length > 1) {
    scrollToFragment(root, location.hash, scroll);
  }
}
if (document.readyState === 'complete') {
  scrollToHash();
} else {
  window.addEventListener('load', scrollToHash, { once: true });
}
window.addEventListener('hashchange', scrollToHash);
