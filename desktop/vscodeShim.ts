/**
 * What VS Code gives the preview webview: `acquireVsCodeApi`, whose messages go to the app (host.ts), and the
 * translated titles that the extension host writes on the body (`shell()` in src/extension/previewPanel.ts).
 */
import type { FromWebview } from '../src/shared/protocol';
import { writeTitles } from '../webview/viewerContext';
import { onWebviewMessage } from './host';
import { lang, t } from './l10n';
import { createWebviewState } from './webviewState';

const { getState, setState } = createWebviewState(() => localStorage);

(window as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
  postMessage: (message: FromWebview) => onWebviewMessage(message),
  getState,
  setState,
});

document.documentElement.lang = lang;
writeTitles(document.body, t);
