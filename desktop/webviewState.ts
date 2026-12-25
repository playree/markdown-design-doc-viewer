/** The state of the webview (`getState` and `setState` of the VS Code API) in the app, for vscodeShim.ts. */
import type { WebviewState } from '../src/shared/protocol';

/** The state of the webview kept for the next launch: the width of the diagram column, and what is shown in the code blocks. */
const STATE_KEY = 'mdDesignDoc.webviewState';

/** `storage` returns the localStorage, which can throw when it is unavailable. */
export function createWebviewState(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
  /** Keeps the document, its selected tabs and its list state in the window. Only what is kept is shared across windows. */
  let windowState: WebviewState | undefined;
  /** The last state could not be kept: what is in the storage is older than the one of the window, until one is kept. */
  let unsaved = false;

  return {
    getState(): WebviewState | undefined {
      if (unsaved) {
        return windowState;
      }
      try {
        const saved = storage().getItem(STATE_KEY);
        if (saved) {
          const { split, codeView } = JSON.parse(saved) as Pick<WebviewState, 'split' | 'codeView'>;
          return { ...(windowState ?? { uri: '' }), split, codeView };
        }
      } catch {
        // Keep the state of the window if storage is unavailable.
      }
      return windowState;
    },
    setState(state: WebviewState): void {
      windowState = state;
      try {
        storage().setItem(STATE_KEY, JSON.stringify({ split: state.split, codeView: state.codeView }));
        unsaved = false;
      } catch {
        unsaved = true;
      }
    },
  };
}
