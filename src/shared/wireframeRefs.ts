/**
 * The wireframes sent to the preview once, by their IDs (`wireframes` of the `update` message), rather than in the HTML
 * of each update: those of a screen captured from an app (`md-design-doc capture`) have its images, megabytes of them.
 */
import type { WireframeRefs } from './protocol';

/** What the host sent of the wireframes: those of the last update posted, which the webview keeps. */
export class SentWireframes {
  private sent = new Set<string>();

  /**
   * The `wireframes` of an update whose HTML refers to the wireframes `used` (their HTML by their IDs), posted now: with
   * the HTML of those the webview does not have.
   */
  message(used: ReadonlyMap<string, string>): WireframeRefs {
    const refs = Object.fromEntries(Array.from(used, ([id, html]) => [id, this.sent.has(id) ? null : html]));
    this.sent = new Set(used.keys());
    return refs;
  }

  /** The webview has none of them (a new page). */
  reset(): void {
    this.sent.clear();
  }
}

/**
 * The wireframes the webview keeps after an update (`wireframes`), and whether any of its references could not be
 * resolved (e.g. an update containing their HTML was not delivered).
 */
export function receivedWireframes(kept: ReadonlyMap<string, string>, refs: WireframeRefs | undefined): { wireframes: Map<string, string>; missing: boolean } {
  const received = new Map<string, string>();
  let missing = false;
  for (const [id, html] of Object.entries(refs ?? {})) {
    // The escaped HTML used to be parsed as the text of a <pre>: normalize its line endings, skip the first LF,
    // and drop null characters, as the HTML parser does. Do this only when receiving the HTML, not on every render.
    const known = html === null ? kept.get(id) : html.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\0/g, '');
    if (known !== undefined) {
      received.set(id, known);
    } else {
      missing = true;
    }
  }
  return { wireframes: received, missing };
}
