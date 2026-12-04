import { describe, expect, it } from 'vitest';
import { collectIssues } from '../src/authoring/issues';
import { renderDiff } from '../src/diff/diffRender';
import { renderForExport } from '../src/export/exportPage';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { traceabilityOf, traceSummary } from '../src/markdown/traceability';
import { translatorFor } from '../src/shared/l10n';
import ja from '../l10n/bundle.l10n.ja.json';

const md = createMarkdown();
const doc = (...lines: string[]): string => lines.join('\n');
const parse = (source: string) => traceabilityOf(md.parse(source, {}));
const warnings = (source: string) => collectIssues(md, source).filter((issue) => issue.severity === 'warning');

describe('trace comments', () => {
  it('keeps the heading, section and diagram links when adding badges', () => {
    const source = doc(
      '~~~mermaid', 'sequenceDiagram', '%% @link-headings', 'A->>B: Place order', '~~~',
      '## Place order', '', '<!-- trace: req=R-02,R-14 src=A-1-3 change="Updated for <checkout>" -->',
      '', 'Continue the order.',
    );
    const html = renderDocument(md, source);
    expect(html).toContain('<h2 id="sn-place-order" data-seqnotes-trace-change="Change" data-line="5">Place order</h2>');
    expect(html).toContain('&quot;target&quot;:&quot;sn-place-order&quot;');
    expect(html).toContain(
      '<div class="seqnotes-trace" data-line="7"><span>Requirement R-02</span><span>Requirement R-14</span>' +
      '<span>Source A-1-3</span><span>Updated for &lt;checkout&gt;</span></div>',
    );
    expect(parse(source).traces).toEqual([{
      heading: { id: 'sn-place-order', text: 'Place order', line: 5 },
      line: 7,
      req: ['R-02', 'R-14'],
      src: ['A-1-3'],
      change: 'Updated for <checkout>',
    }]);
    expect(warnings(source)).toEqual([]);
  });

  it('accepts a multiline comment directly after a setext heading', () => {
    const source = doc('Place order', '===========', '<!-- trace:', 'req=R-02', 'src="A, 2", A-3', ' -->');
    expect(parse(source).traces[0]).toMatchObject({ req: ['R-02'], src: ['A, 2', 'A-3'], line: 2 });
  });

  it('reports misplaced markers and ignores examples in code', () => {
    const source = doc(
      '<!-- trace: req=first -->',
      '# Order', 'Text', '<!-- trace: req=late -->',
      '# Other', '<!-- normal comment -->', '<!-- trace: req=not-adjacent -->',
      '# Reference', '[ref]: /destination', '<!-- trace: req=after-reference -->',
      '', '> ## In quote', '> <!-- trace: req=quote -->',
      '', '- ## In list', '  <!-- trace: req=list -->',
      '', 'Inline text', 'and a comment <!-- trace: req=inline -->.',
      '', '~~~markdown', '<!-- trace: req=fence -->', '> [!OMIT]', '~~~',
      '', '`<!-- trace: req=example -->`',
    );
    expect(parse(source).traces).toEqual([]);
    expect(warnings(source).map((i) => i.line)).toEqual([0, 3, 6, 9, 12, 15, 18]);
  });

  it('diagnoses a second comment without using it', () => {
    const source = doc('# Order', '<!-- trace: req=R-02 -->', '', '<!-- trace: src=X -->');
    expect(warnings(source)).toEqual([{ line: 3, severity: 'warning', message: 'Use only one trace comment per heading.' }]);
    expect(parse(source).traces[0]).not.toHaveProperty('src');
  });

  it('points to the inline comment when an identical example in a code span comes first', () => {
    const source = doc('Example `<!-- trace: req=R-02 -->`', 'Actual <!-- trace: req=R-02 -->');
    expect(warnings(source).map((i) => i.line)).toEqual([1]);
  });

  it('points to misplaced table-cell comments on their row', () => {
    const source = doc(
      '# Order', '', '<!-- table: group -->', '| Item | Notes |', '| --- | --- |', '| Order <!-- trace: req=R-02 --> | |',
    );
    expect(warnings(source).map((i) => i.line)).toEqual([5]);
  });

  it.each([
    ['other=X', 'Unknown trace key "other". Use req, src or change.'],
    ['req=R-02 req=R-14', 'The trace key "req" can only be used once.'],
    ['change=New,Updated', 'Write one value for the trace key "change".'],
    ['req=', 'Write trace options as key=value with nonempty values and closed quotes.'],
    ['req="  "', 'Write trace options as key=value with nonempty values and closed quotes.'],
    ['req=R-02,', 'Write trace options as key=value with nonempty values and closed quotes.'],
    ['req=R-02,,R-14', 'Write trace options as key=value with nonempty values and closed quotes.'],
    ['req="R-02', 'Write trace options as key=value with nonempty values and closed quotes.'],
    ['req="R-02"src=A-1', 'Write trace options as key=value with nonempty values and closed quotes.'],
  ])('warns without displaying badges for %s', (options, message) => {
    const source = doc('# Order', `<!-- trace: ${options} -->`);
    expect(warnings(source)).toEqual([{ line: 1, severity: 'warning', message }]);
    expect(renderDocument(md, source)).not.toContain('class="seqnotes-trace"');
  });
});

describe('requirement declarations', () => {
  it('distinguishes absent, empty and invalid declarations', () => {
    const section = doc('# Order', '<!-- trace: req=R-02 -->');
    expect(warnings(section)).toEqual([]);
    expect(warnings(doc('---', 'requirements: []', '---', section))).toEqual([
      { line: 4, severity: 'warning', message: 'Requirement "R-02" is not declared in the front matter.' },
    ]);
    for (const rest of ['R-02, R-14', '[R-02', '{R-02: contents}', '[{R-02: contents}]', '[R-02,,R-14]', '[R-02 # Comment]', '']) {
      expect(warnings(doc('---', `requirements: ${rest}`, '---', section))).toEqual([
        { line: 1, severity: 'warning', message: 'Write "requirements" as a list of requirement IDs in the front matter.' },
      ]);
    }
  });

  it.each([
    ['requirements: [R-02, "R, 14", UNUSED,] # List'],
    ['requirements: # List', '  - R-02 # An ID, e.g. [the first]', '  - "R, 14" # Comment', '  # A comment', '  - UNUSED'],
  ])('checks declared IDs from %j even when front matter is hidden', (...declaration) => {
    const source = doc('---', 'type: design_doc', ...declaration, '---', '# Order', '<!-- trace: req=R-02,"R, 14",UNKNOWN -->');
    const line = source.split('\n').length - 1;
    expect(parse(source).requirements).toEqual(['R-02', 'R, 14', 'UNUSED']);
    expect(collectIssues(md, source)).toEqual([
      { line: 2, severity: 'info', message: 'Requirement "UNUSED" is not referenced by any heading.' },
      { line, severity: 'warning', message: 'Requirement "UNKNOWN" is not declared in the front matter.' },
    ]);
    const html = renderDocument(md, source, { frontMatter: false });
    expect(html).toContain(`data-seqnotes-jump="${line}"`);
    expect(html).toContain('Requirement UNKNOWN');
    expect(html).not.toContain('UNUSED');
  });

  it('reports multiple declarations on the second key', () => {
    const source = doc('---', 'requirements: [A]', 'requirements: []', '---', '# Order');
    expect(warnings(source)).toEqual([{ line: 2, severity: 'warning', message: 'Declare "requirements" only once in the front matter.' }]);
  });
});

describe('trace alerts', () => {
  it('assigns the alerts to their immediate section, with a document-level alert before any heading', () => {
    const source = doc(
      '> [!TODO]', '> Confirm versions.', '',
      '# Order', '', '> [!todo]', '> Check the **deadline**.', '> The team will reply.', '',
      '## Set cookie', '', '> [!OMIT]', '>', '> The UI sets it.',
    );
    expect(parse(source).alerts).toEqual([
      { kind: 'todo', line: 0, heading: undefined, body: 'Confirm versions.', text: 'Confirm versions.' },
      { kind: 'todo', line: 5, heading: { line: 3, text: 'Order', id: 'sn-order' }, body: 'Check the **deadline**.\nThe team will reply.', text: 'Check the deadline. The team will reply.' },
      { kind: 'omit', line: 11, heading: { line: 9, text: 'Set cookie', id: 'sn-set-cookie' }, body: 'The UI sets it.', text: 'The UI sets it.' },
    ]);
    expect(collectIssues(md, source)).toEqual([
      { line: 0, severity: 'info', message: 'To verify: Confirm versions.' },
      { line: 5, severity: 'info', message: 'To verify: Check the deadline. The team will reply.' },
    ]);
    const html = renderDocument(md, source, { t: translatorFor(ja) });
    expect(html).toContain('<div class="markdown-alert markdown-alert-todo" data-line="5">');
    expect(html).toContain('<p class="markdown-alert-title" data-line="5">要確認</p>');
    expect(html).toContain('<p data-line="6">Check the <strong>deadline</strong>.');
    expect(html).toContain('<p class="markdown-alert-title" data-line="11">省略</p>');
    expect(html).not.toContain('seqnotes-warnings');
  });

  it('warns when the text is empty, whitespace or only invisible comments and tags', () => {
    const source = doc(
      '> [!TODO]', '',
      '> [!OMIT]', '> <!-- placeholder -->', '',
      '> [!OMIT]', '> <div><br> &nbsp;</div>', '',
      '> [!TODO]', '> <!-- placeholder --> &nbsp;',
    );
    const issues = collectIssues(md, source);
    expect(issues.map(({ line, severity }) => [line, severity])).toEqual([[0, 'warning'], [2, 'warning'], [5, 'warning'], [8, 'warning']]);
    expect(issues[1].message).toBe('Write the reason for the omission in the OMIT alert.');
  });

  it('uses the visible text of a raw HTML body in a diagnostic', () => {
    const source = doc('> [!TODO]', '> <div>Check <strong>stock &amp; prices</strong><!-- note --></div>');
    expect(collectIssues(md, source)).toEqual([{ line: 0, severity: 'info', message: 'To verify: Check stock & prices' }]);
  });

  it.each([
    ['<div>Check<BR />deadline</div>', 'Check deadline'],
    ['<div><p>Check</p><p>deadline</p></div>', 'Check deadline'],
    ['<div>Check the dead<strong>line</strong></div>', 'Check the deadline'],
    ['Check<br>the dead<strong>line</strong>', 'Check the deadline'],
  ])('preserves word boundaries in an HTML alert body (%s)', (body, summary) => {
    const source = doc('> [!TODO]', `> ${body}`);
    expect(collectIssues(md, source)).toEqual([{ line: 0, severity: 'info', message: `To verify: ${summary}` }]);
  });

  it('leaves inline markers and nested quotes as ordinary Markdown', () => {
    const source = doc(
      '> [!TODO] On the same line', '', '- Item', '', '  > [!OMIT]', '  > Nested.', '',
      '> > [!TODO]', '> > Also nested.', '', '> [!TODO]', 'An unmarked continuation.',
    );
    expect(parse(source).alerts).toEqual([]);
    expect(renderDocument(md, source)).not.toContain('markdown-alert');
  });

  it('exports the badges and alerts and hides those inside an omitted detail section', async () => {
    const source = doc(
      '# Order', '<!-- trace: req=R-02 -->', '',
      '> [!TODO]', '> Check the order.', '',
      '<!-- detail -->',
      '## Internal rule', '<!-- trace: src=A-1-4 -->', '',
      '> [!OMIT]', '> Described separately.',
    );
    const full = await renderForExport(md, source, {}, async (path) => path);
    expect(full.html).toContain('<div class="seqnotes-trace"><span>Requirement R-02</span></div>');
    expect(full.html).toContain('<details class="seqnotes-detail"');
    expect(full.html).toContain('Source A-1-4');
    expect(full.html).toContain('markdown-alert-omit');
    expect(full.html).not.toContain('data-line=');
    const basic = await renderForExport(md, source, { omitDetails: true }, async (path) => path);
    expect(basic.html).toContain('Requirement R-02');
    expect(basic.html).toContain('markdown-alert-todo');
    expect(basic.html).not.toContain('Source A-1-4');
    expect(basic.html).not.toContain('markdown-alert-omit');
  });

  it('keeps trace warnings and marks badge changes in a revision comparison', () => {
    const before = doc('# Order', '<!-- trace: req=R-02 change=New -->', '');
    const after = doc('# Order', '<!-- trace: req=R-02 change=Updated -->', '', '> [!OMIT]');
    const diff = renderDiff(md, before, after);
    expect(diff.html).toContain('data-seqnotes-jump="3"');
    expect(diff.html).toMatch(/class="seqnotes-trace"[^>]*data-seqnotes-diff="changed"/);
    expect(diff.old.join('')).toContain('<span>New</span>');
  });
});

describe('traceSummary', () => {
  it('lists the items with text, the changes and the requirements as the command line does', () => {
    const source = doc(
      '---', 'type: design_doc', 'requirements: [R-01, R-02]', '---',
      '> [!TODO]', '> Confirm versions.', '',
      '# Order', '<!-- trace: req=R-01,R-03 change=Updated -->', '',
      '> [!TODO]', '', '> [!OMIT]', '> The UI sets it.', '',
      '## Cookie', '<!-- trace: src=A-1 -->', '', '> [!OMIT]', '',
    );
    const order = { id: 'sn-order', text: 'Order', line: 7 };
    expect(traceSummary(md.parse(source, {}))).toEqual({
      todos: [{ line: 4, heading: undefined, text: 'Confirm versions.' }],
      omissions: [{ line: 12, heading: order, reason: 'The UI sets it.' }],
      changes: [{ line: 8, heading: order, change: 'Updated' }],
      requirements: { ids: ['R-01', 'R-02'], line: 2 },
      references: [{ id: 'R-01', line: 8, heading: order }, { id: 'R-03', line: 8, heading: order }],
    });
  });

  it('has no requirements without a declaration', () => {
    expect(traceSummary(md.parse(doc('# A', '<!-- trace: req=R-1 -->'), {}))).toMatchObject({ references: [{ id: 'R-1' }] });
    expect(traceSummary(md.parse('# A', {}))).toEqual({ todos: [], omissions: [], changes: [], references: [] });
  });
});

describe('table of contents marks', () => {
  it('marks the headings of the sections with an open question, an omission or a change, keeping their text and anchor', () => {
    const source = doc(
      '> [!TODO]', '> Before any heading.', '',
      '# Order', '<!-- trace: change=改修 -->', '', '> [!OMIT]', '> Elsewhere.', '', '> [!TODO]', '> Check it.', '',
      '## Empty', '', '> [!TODO]', '', '> [!OMIT]', '',
      '## Plain', '<!-- trace: req=R-1 -->',
    );
    const html = renderDocument(md, source, { t: translatorFor(ja) });
    expect(html).toContain('<h1 id="sn-order" data-seqnotes-trace-todo="要確認" data-seqnotes-trace-omit="省略" data-seqnotes-trace-change="変更" data-line="3">Order</h1>');
    // Alerts without text are only warnings, and a trace without a change marks nothing.
    expect(html).toContain('<h2 id="sn-empty" data-line="12">Empty</h2>');
    expect(html).toContain('<h2 id="sn-plain" data-line="18">Plain</h2>');
  });

  it('does not take a heading as changed in a comparison when an alert is added to its section', () => {
    const diff = renderDiff(md, doc('# Order', '', 'Text.'), doc('# Order', '', '> [!TODO]', '> Check it.', '', 'Text.'));
    expect(diff.html).toMatch(/<h1 id="sn-order" data-seqnotes-trace-todo="To verify" data-line="0">/);
    expect(diff.stats).toEqual({ added: 1, changed: 0, deleted: 0 });
  });
});
