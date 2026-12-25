import { describe, expect, it } from 'vitest';
import { createWebviewState } from '../desktop/webviewState';

/** A localStorage shared by windows, which can be made to fail. */
function createStorage() {
  const values = new Map<string, string>();
  return {
    full: false,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.full) {
        throw new Error('QuotaExceededError');
      }
      values.set(key, value);
    },
  };
}

describe('createWebviewState', () => {
  it('keeps the width and the code view for the next launch, and the rest in the window', () => {
    const storage = createStorage();
    const state = createWebviewState(() => storage);
    expect(state.getState()).toBeUndefined();
    state.setState({ uri: 'a.md', split: 40, codeView: { lineNumbers: true } });
    expect(state.getState()).toEqual({ uri: 'a.md', split: 40, codeView: { lineNumbers: true } });
    expect(createWebviewState(() => storage).getState()).toEqual({ uri: '', split: 40, codeView: { lineNumbers: true } });
  });

  it('reads what another window kept', () => {
    const storage = createStorage();
    const [a, b] = [createWebviewState(() => storage), createWebviewState(() => storage)];
    a.setState({ uri: 'a.md', codeView: { lineNumbers: true } });
    b.setState({ uri: 'b.md', codeView: { lineNumbers: true, whitespace: true } });
    expect(a.getState()).toEqual({ uri: 'a.md', codeView: { lineNumbers: true, whitespace: true } });
  });

  it('does not go back to the kept state after failing to keep a newer one', () => {
    const storage = createStorage();
    const state = createWebviewState(() => storage);
    state.setState({ uri: 'a.md', split: 40, codeView: { lineNumbers: true, whitespace: false } });
    storage.full = true;
    state.setState({ ...state.getState()!, codeView: { lineNumbers: false, whitespace: false } });
    expect(state.getState()?.codeView).toEqual({ lineNumbers: false, whitespace: false });
    storage.full = false;
    const next = state.getState()!;
    state.setState({ ...next, codeView: { ...next.codeView, whitespace: true } });
    expect(createWebviewState(() => storage).getState()).toEqual({ uri: '', split: 40, codeView: { lineNumbers: false, whitespace: true } });
    // Kept again: what another window keeps is read.
    createWebviewState(() => storage).setState({ uri: 'b.md', split: 50 });
    expect(state.getState()).toEqual({ uri: 'a.md', split: 50 });
  });

  it('keeps the state in the window when the storage is unavailable', () => {
    const state = createWebviewState(() => {
      throw new Error('SecurityError');
    });
    expect(state.getState()).toBeUndefined();
    state.setState({ uri: 'a.md', split: 40 });
    expect(state.getState()).toEqual({ uri: 'a.md', split: 40 });
  });
});
