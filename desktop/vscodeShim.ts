/**
 * What VS Code gives the preview webview: `acquireVsCodeApi`, whose messages go to the app (host.ts), and the
 * translated titles that the extension host writes on the body (`shell()` in src/extension/previewPanel.ts).
 */
import type { FromWebview, WebviewState } from '../src/shared/protocol';
import { writeTitles } from '../webview/viewerContext';
import { onWebviewMessage } from './host';
import { lang, t } from './l10n';

/** The state of the webview kept for the next launch: the width of the diagram column, and what is shown in the code blocks. */
const STATE_KEY = 'mdDesignDoc.webviewState';

/** Keeps the document, its selected tabs and its list state in the window. Only what is kept is shared across windows. */
let windowState: WebviewState | undefined;

function getState(): WebviewState | undefined {
  try {
    const saved = localStorage.getItem(STATE_KEY);
    if (saved) {
      const { split, codeView } = JSON.parse(saved) as Pick<WebviewState, 'split' | 'codeView'>;
      return { ...(windowState ?? { uri: '' }), split, codeView };
    }
  } catch {
    // Keep the state of the window if storage is unavailable.
  }
  return windowState;
}

function setState(state: WebviewState): void {
  windowState = state;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ split: state.split, codeView: state.codeView }));
  } catch {
    // Not kept.
  }
}

(window as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
  postMessage: (message: FromWebview) => onWebviewMessage(message),
  getState,
  setState,
});

document.documentElement.lang = lang;
writeTitles(document.body, t);
