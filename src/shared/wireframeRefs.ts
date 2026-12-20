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
 * The wireframes the webview keeps after an update (`wireframes`), from those it kept: the HTML of all those the update
 * refers to, and no other.
 */
export function receivedWireframes(kept: ReadonlyMap<string, string>, refs: WireframeRefs | undefined): Map<string, string> {
  const received = new Map<string, string>();
  for (const [id, html] of Object.entries(refs ?? {})) {
    const known = html ?? kept.get(id);
    if (known !== undefined) {
      received.set(id, known);
    }
  }
  return received;
}
