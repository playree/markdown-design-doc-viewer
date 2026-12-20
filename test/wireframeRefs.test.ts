import { describe, expect, it } from 'vitest';
import { renderDiff } from '../src/diff/diffRender';
import { createMarkdown, escapeHtml, renderDocument, type RenderEnv } from '../src/markdown/render';
import { receivedWireframes, SentWireframes } from '../src/shared/wireframeRefs';
import { exampleDocuments } from './exampleDocuments';

const md = createMarkdown();

/** `wireframeRefs` numbering the HTML of the wireframes, and the HTML put back as the webview does (`withWireframes`). */
function refs(): { wireframeRefs: (html: string) => string; putBack: (html: string) => string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const wireframeRefs = (html: string): string => {
    const id = Array.from(ids).find(([, known]) => known === html)?.[0] ?? `wf${ids.size}`;
    ids.set(id, html);
    return id;
  };
  const putBack = (html: string): string =>
    html.replace(/<pre class="seqnotes-wireframe-src" data-seqnotes-wireframe-ref="([^"]*)"><\/pre>/g, (_, id: string) => {
      expect(ids.has(id)).toBe(true);
      return `<pre class="seqnotes-wireframe-src">${escapeHtml(ids.get(id)!)}</pre>`;
    });
  return { wireframeRefs, putBack, ids };
}

describe('wireframeRefs', () => {
  it('puts the wireframes aside, which are the same once put back', async () => {
    const docs = await exampleDocuments(md);
    let referred = 0;
    for (const doc of docs) {
      const env = (): RenderEnv => ({ wireframes: doc.wireframes, resolveResource: (src) => `res:${src}` });
      const { wireframeRefs, putBack, ids } = refs();
      const html = renderDocument(md, doc.source, { ...env(), wireframeRefs });
      expect(html, doc.name).not.toMatch(/<pre class="seqnotes-wireframe-src">/);
      expect(putBack(html), doc.name).toBe(renderDocument(md, doc.source, env()));
      referred += ids.size;
    }
    expect(referred).toBeGreaterThan(0);
  });

  it('puts aside those of the differences too, the old blocks with them', async () => {
    const docs = await exampleDocuments(md);
    for (const doc of docs.filter((d) => Object.keys(d.wireframes).length > 0)) {
      // The wireframes changed: their blocks with the old ones.
      const before = doc.source.replace(/\]\(screens\//g, '](screens/old-');
      const wireframes = { ...doc.wireframes, ...Object.fromEntries(Object.entries(doc.wireframes).map(([src, file]) => [src.replace('screens/', 'screens/old-'), file && { ...file, html: `${file.html}<p>old</p>` }])) };
      const { wireframeRefs, putBack, ids } = refs();
      // Each with an env of its own, which parsing fills (the footnotes).
      const expected = renderDiff(md, before, doc.source, { wireframes });
      const result = renderDiff(md, before, doc.source, { wireframes, wireframeRefs });
      expect(putBack(result.html), doc.name).toBe(expected.html);
      expect(result.old.map(putBack), doc.name).toEqual(expected.old);
      expect(Array.from(ids.values()).some((html) => html.endsWith('<p>old</p>')), doc.name).toBe(true);
    }
  });
});

describe('SentWireframes', () => {
  it('sends the HTML of the wireframes the webview does not have, and the IDs of the others', () => {
    const sent = new SentWireframes();
    expect(sent.message(new Map([['a', 'A'], ['b', 'B']]))).toEqual({ a: 'A', b: 'B' });
    expect(sent.message(new Map([['a', 'A'], ['c', 'C']]))).toEqual({ a: null, c: 'C' });
    // b was not in the last update: the webview no longer has it.
    expect(sent.message(new Map([['b', 'B'], ['c', 'C']]))).toEqual({ b: 'B', c: null });
    expect(sent.message(new Map())).toEqual({});
    expect(sent.message(new Map([['c', 'C']]))).toEqual({ c: 'C' });
    sent.reset();
    expect(sent.message(new Map([['c', 'C']]))).toEqual({ c: 'C' });
  });

  it('is followed by what the webview keeps', () => {
    const sent = new SentWireframes();
    let kept = new Map<string, string>();
    for (const used of [{ a: 'A', b: 'B' }, { a: 'A', c: 'C' }, { b: 'B', c: 'C' }, {}, { c: 'C' }, { a: 'A' }]) {
      const received = receivedWireframes(kept, sent.message(new Map(Object.entries(used))));
      expect(received.missing).toBe(false);
      kept = received.wireframes;
      expect(Object.fromEntries(kept)).toEqual(used);
    }
    expect(receivedWireframes(kept, undefined)).toEqual({ wireframes: new Map(), missing: false });
  });

  it('detects references from a lost update and recovers with a full resend', () => {
    const sent = new SentWireframes();
    const first = receivedWireframes(new Map(), sent.message(new Map([['a', 'A']])));
    // The update introducing b was lost. c arrives with the next update, but b cannot be resolved.
    sent.message(new Map([['a', 'A'], ['b', 'B']]));
    const used = new Map([['b', 'B'], ['c', 'C']]);
    const received = receivedWireframes(first.wireframes, sent.message(used));
    expect(received).toEqual({ wireframes: new Map([['c', 'C']]), missing: true });
    sent.reset();
    expect(receivedWireframes(received.wireframes, sent.message(used))).toEqual({ wireframes: used, missing: false });
    expect(sent.message(used)).toEqual({ b: null, c: null });
  });

  it('restores the text as parsed in an inline pre, including line endings and an initial newline', () => {
    const received = receivedWireframes(new Map(), {
      a: '\r\n<p>A\r\nB\rC\0</p>',
      b: '<p>A\nB\nC</p>',
      c: '\n\n<p>&amp;</p>',
      d: '',
    });
    expect(received).toEqual({ wireframes: new Map([
      ['a', '<p>A\nB\nC</p>'],
      ['b', '<p>A\nB\nC</p>'],
      ['c', '\n<p>&amp;</p>'],
      ['d', ''],
    ]), missing: false });
    // An already received string is not normalized again (the second leading newline is part of the text).
    expect(receivedWireframes(received.wireframes, { c: null, d: null })).toEqual({
      wireframes: new Map([['c', '\n<p>&amp;</p>'], ['d', '']]), missing: false,
    });
  });
});
