import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectTraceReport, formatTraceReport } from '../src/cli/trace';
import { createMarkdown } from '../src/markdown/render';

const doc = (...lines: string[]): string => lines.join('\n');
let cwd: string;
let orders: string;
let legacy: string;

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'mddv-trace-')));
  const folder = join(cwd, 'design');
  mkdirSync(folder);
  mkdirSync(join(folder, '.hidden'));
  orders = join(folder, 'orders #1 (draft).md');
  legacy = join(cwd, 'legacy.markdown');
  writeFileSync(orders, doc(
    '\uFEFF---', 'title: \'Orders "draft", team\'', 'requirements: [R-1, R-2, UNUSED]', '---',
    '# Implementation', '', '## Process', '<!-- trace: req=R-1 change="New, pending" -->',
    '', '> [!TODO]', '> Check the "limit", including tax.',
    '', '## Process', '<!-- trace: req=R-1 src=A-01 -->',
    '', '> [!OMIT]', '> The UI sets this field.',
  ));
  writeFileSync(legacy, doc(
    '---', 'requirements: [R-1, R-2]', '---',
    '> [!TODO]', '> Confirm coverage.', '',
    '# Legacy',
    '## 見出し', '<!-- trace: req=R-1,R-2,R-OTHER -->', '',
    '> [!OMIT]', '> <!-- placeholder -->',
  ));
  writeFileSync(join(folder, '.hidden', 'ignored.md'), '# Ignored\n<!-- trace: req=HIDDEN -->');
  writeFileSync(join(folder, 'ignored.txt'), '# Ignored\n<!-- trace: req=TEXT -->');
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

describe('trace report', () => {
  it('combines documented and omitted processes across inputs by their resolved ledger path', () => {
    const ledgers = join(cwd, 'ledgers');
    mkdirSync(ledgers);
    writeFileSync(join(ledgers, 'shared.csv'), 'A,First\nB,Second\nC\nD\nE\n');
    writeFileSync(join(cwd, 'design', 'other.tsv'), 'A\tDifferent ledger\n');
    symlinkSync(ledgers, join(cwd, 'alias'), 'junction');
    writeFileSync(orders, doc(
      '---', 'trace-sources: [../ledgers/shared.csv, ../alias/shared.csv]', '---',
      '## Listed', '<!-- trace: src=A -->',
      '## Empty reason', '<!-- trace: src=C -->', '', '> [!OMIT]', '> <!-- placeholder -->',
      '## No src', '', '> [!OMIT]', '> No process number here.',
    ));
    writeFileSync(legacy, doc(
      '---', 'trace-sources: [alias/shared.csv]', '---',
      '## Omitted', '<!-- trace: src=A,B -->', '', '> [!OMIT]', '> Handled by the UI.',
      '### Documented separately', '<!-- trace: src=B -->',
    ));
    const other = join(cwd, 'design', 'other.md');
    writeFileSync(other, doc('---', 'trace-sources: [other.tsv]', '---', '# Separate ledger'));
    const warn = vi.fn();
    const report = collectTraceReport([orders, legacy, other], cwd, warn);
    expect(report.sources).toMatchObject([
      { ledger: 'ledgers/shared.csv', process: 'A', status: 'documented', location: { heading: 'Listed', line: 5 } },
      { ledger: 'ledgers/shared.csv', process: 'A', status: 'omitted', location: { heading: 'Omitted' }, reason: 'Handled by the UI.' },
      { ledger: 'ledgers/shared.csv', process: 'B', status: 'omitted', reason: 'Handled by the UI.' },
      { ledger: 'ledgers/shared.csv', process: 'B', status: 'documented', location: { heading: 'Documented separately' } },
      { ledger: 'ledgers/shared.csv', process: 'C', status: 'uncovered' },
      { ledger: 'ledgers/shared.csv', process: 'D', status: 'uncovered' },
      { ledger: 'ledgers/shared.csv', process: 'E', status: 'uncovered' },
      { ledger: 'design/other.tsv', process: 'A', status: 'uncovered' },
    ]);
    expect(report.omissions.map(({ reason }) => reason)).toEqual(['No process number here.', 'Handled by the UI.']);
    expect(warn.mock.calls.map(([file, issue]) => [file, issue.line])).toEqual([
      [orders, 8],
      [join(ledgers, 'shared.csv'), 2], [join(ledgers, 'shared.csv'), 3], [join(ledgers, 'shared.csv'), 4], [join(cwd, 'design', 'other.tsv'), 0],
    ]);
    const html = createMarkdown().render(formatTraceReport(report, 'md'), { forExport: true });
    expect(html).toContain('<a href="legacy.markdown#omitted">Omitted</a>');
    expect(html).toContain('<td>Handled by the UI.</td>');
    const csv = formatTraceReport(report, 'csv');
    expect(csv).toContain('text,ledger,process,status\r\n');
    expect(csv).toContain('legacy.markdown#omitted,Handled by the UI.,ledgers/shared.csv,A,omitted\r\n');
    expect(JSON.parse(formatTraceReport(report, 'json')).sources).toEqual(report.sources);
  });

  it('allows a shared ledger inside the configured root and rejects paths or symlinks outside it', () => {
    const outside = join(cwd, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'jobs.csv'), 'A,Secret');
    symlinkSync(outside, join(cwd, 'design', 'alias'), 'junction');
    writeFileSync(orders, doc('---', 'trace-sources: [../outside/jobs.csv, alias/jobs.csv]', '---', '# Apply', '<!-- trace: src=A -->'));
    const warn = vi.fn();
    expect(collectTraceReport([orders], cwd, warn, join(cwd, 'design')).sources).toBeUndefined();
    expect(warn.mock.calls.map(([, issue]) => issue.message)).toEqual([
      'Could not read source ledger "../outside/jobs.csv".', 'Could not read source ledger "alias/jobs.csv".',
    ]);
    warn.mockClear();
    expect(collectTraceReport([orders], cwd, warn).sources).toMatchObject([{ ledger: 'outside/jobs.csv', status: 'documented' }]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('matches literal quotes in process IDs, preserves repeated spaces in Markdown and protects CSV cells', () => {
    writeFileSync(join(cwd, 'jobs.csv'), '"QA""2",Quoted number\nA B\nA  B\n=1+1\n');
    writeFileSync(legacy, doc('---', 'trace-sources: [jobs.csv]', '---', '# Apply', '<!-- trace: src="QA""2","A B" -->'));
    const report = collectTraceReport([legacy], cwd, vi.fn());
    expect(report.sources).toMatchObject([
      { process: 'QA"2', status: 'documented' },
      { process: 'A B', status: 'documented' },
      { process: 'A  B', status: 'uncovered' },
      { process: '=1+1', status: 'uncovered' },
    ]);
    const html = createMarkdown().render(formatTraceReport(report, 'md'), { forExport: true });
    expect(html).toContain('<td>A B</td>');
    expect(html).toContain('<td>A\u00a0\u00a0B</td>');
    expect(formatTraceReport(report, 'csv')).toContain("jobs.csv,'=1+1,uncovered");
    expect(JSON.parse(formatTraceReport(report, 'json')).sources[3].process).toBe('=1+1');
  });

  it('reports malformed or invalid UTF-8 ledgers without using their partial contents', () => {
    writeFileSync(join(cwd, 'bad.csv'), 'A,First\nA,Repeated\n');
    writeFileSync(join(cwd, 'bad.tsv'), Buffer.from([0xff]));
    writeFileSync(legacy, doc('---', 'trace-sources: [bad.csv, bad.tsv]', '---', '# Apply', '<!-- trace: src=A -->'));
    const warn = vi.fn();
    expect(collectTraceReport([legacy], cwd, warn).sources).toBeUndefined();
    expect(warn.mock.calls.map(([, issue]) => issue.message)).toEqual([
      expect.stringContaining('Invalid source ledger "bad.csv" at line 2.'),
      'Could not read source ledger "bad.tsv".',
    ]);
  });
  it('combines files and folders, deduplicates overlaps and keeps references to same-named headings', () => {
    const warn = vi.fn();
    const report = collectTraceReport([join(cwd, 'design'), orders, legacy], cwd, warn);
    expect(report.requirements.map(({ id }) => id)).toEqual(['R-1', 'R-2', 'R-OTHER']);
    expect(report.requirements[0].references).toEqual([
      { document: 'Orders "draft", team', path: 'design/orders #1 (draft).md', heading: 'Process', line: 8, href: 'design/orders%20%231%20(draft).md#process' },
      { document: 'Orders "draft", team', path: 'design/orders #1 (draft).md', heading: 'Process', line: 14, href: 'design/orders%20%231%20(draft).md#process-1' },
      { document: 'Legacy', path: 'legacy.markdown', heading: '見出し', line: 9, href: 'legacy.markdown#%E8%A6%8B%E5%87%BA%E3%81%97' },
    ]);
    expect(report.unusedRequirements).toEqual(['UNUSED']);
    expect(report.todos).toMatchObject([
      { heading: 'Process', line: 10, text: 'Check the "limit", including tax.' },
      { document: 'Legacy', heading: undefined, href: 'legacy.markdown', line: 4, text: 'Confirm coverage.' },
    ]);
    expect(report.changes).toMatchObject([{ heading: 'Process', line: 8, change: 'New, pending' }]);
    expect(report.omissions).toMatchObject([{ heading: 'Process', line: 16, reason: 'The UI sets this field.', href: 'design/orders%20%231%20(draft).md#process-1' }]);
    expect(warn.mock.calls).toEqual([
      [legacy, { line: 8, severity: 'warning', message: 'Requirement "R-OTHER" is not declared in the front matter.' }],
      [legacy, { line: 10, severity: 'warning', message: 'Write the reason for the omission in the OMIT alert.' }],
    ]);
  });

  it('uses declarations and references across the whole input, even without a local declaration', () => {
    const declarations = join(cwd, 'requirements.md');
    const use = join(cwd, 'use.md');
    writeFileSync(declarations, doc('---', 'requirements: [R-1, R-2]', '---'));
    writeFileSync(use, doc('## Apply', '<!-- trace: req=R-1 -->'));
    const warn = vi.fn();
    const report = collectTraceReport([declarations, use], cwd, warn);
    expect(report.requirements).toMatchObject([{ id: 'R-1', references: [{ href: 'use.md#apply' }] }]);
    expect(report.unusedRequirements).toEqual(['R-2']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps links and treats input values as literal text in Markdown tables', () => {
    const special = join(cwd, 'special.md');
    writeFileSync(special, doc(
      '---', 'title: \'[Report] | draft\'', 'requirements: ["R|1", "R_[2]"]', '---',
      '# Apply', '<!-- trace: req=R|1 change="A|B" -->', '',
      '> [!TODO]', '> Review the `<field>`.',
    ));
    const report = collectTraceReport([special, orders, legacy], cwd, vi.fn());
    const markdown = formatTraceReport(report, 'md');
    const html = createMarkdown().render(markdown, { forExport: true });
    expect(html).toContain('<a href="special.md">[Report] | draft</a>');
    expect(html).toContain('<a href="special.md#apply">Apply</a>');
    expect(html).toContain('<td>R|1</td>');
    expect(html).toContain('<td>A|B</td>');
    expect(html).toContain('<li>R_[2]</li>');
    expect(html).toContain('Review the &lt;field&gt;.');
    expect(html).toContain('<a href="design/orders%20%231%20(draft).md#process-1">Process</a>');
    expect(html).toContain('<a href="legacy.markdown">Legacy</a>');
  });

  it('renders unused requirement IDs that start with Markdown list markers as literal text', () => {
    const file = join(cwd, 'requirements.md');
    const ids = ['- R-1', '+ R-2', '1. R-3', '2) R-4', '---', 'R-5'];
    writeFileSync(file, doc('---', `requirements: ${JSON.stringify(ids)}`, '---'));
    const report = collectTraceReport([file], cwd, vi.fn());
    const markdown = formatTraceReport(report, 'md');
    const html = createMarkdown().render(markdown, { forExport: true });
    for (const id of ids) {
      expect(html).toContain(`<li>${id}</li>`);
    }
    expect(markdown).toContain('\n- R-5\n');
  });

  it('uses one CSV row per entry with quoted fields and round-trippable JSON', () => {
    const report = collectTraceReport([orders, legacy], cwd, vi.fn());
    const csv = formatTraceReport(report, 'csv');
    expect(csv.split('\r\n')).toEqual([
      'kind,requirement,document,path,heading,line,href,text',
      'requirement,R-1,"Orders ""draft"", team",design/orders #1 (draft).md,Process,8,design/orders%20%231%20(draft).md#process,',
      'requirement,R-1,"Orders ""draft"", team",design/orders #1 (draft).md,Process,14,design/orders%20%231%20(draft).md#process-1,',
      'requirement,R-1,Legacy,legacy.markdown,見出し,9,legacy.markdown#%E8%A6%8B%E5%87%BA%E3%81%97,',
      'requirement,R-2,Legacy,legacy.markdown,見出し,9,legacy.markdown#%E8%A6%8B%E5%87%BA%E3%81%97,',
      'requirement,R-OTHER,Legacy,legacy.markdown,見出し,9,legacy.markdown#%E8%A6%8B%E5%87%BA%E3%81%97,',
      'unused_requirement,UNUSED,,,,,,',
      'todo,,"Orders ""draft"", team",design/orders #1 (draft).md,Process,10,design/orders%20%231%20(draft).md#process,"Check the ""limit"", including tax."',
      'todo,,Legacy,legacy.markdown,,4,legacy.markdown,Confirm coverage.',
      'change,,"Orders ""draft"", team",design/orders #1 (draft).md,Process,8,design/orders%20%231%20(draft).md#process,"New, pending"',
      'omission,,"Orders ""draft"", team",design/orders #1 (draft).md,Process,16,design/orders%20%231%20(draft).md#process-1,The UI sets this field.',
      '',
    ]);
    const json = JSON.parse(formatTraceReport(report, 'json'));
    expect(json).toEqual(JSON.parse(JSON.stringify(report)));
    expect(json.todos[1]).not.toHaveProperty('heading');
  });

  it('reports empty sections for a file without traceability and rejects a folder without Markdown', () => {
    const empty = join(cwd, 'empty');
    mkdirSync(empty);
    const warn = vi.fn();
    expect(() => collectTraceReport([empty], cwd, warn)).toThrow('No Markdown file found.');
    const plain = join(empty, 'plain.md');
    writeFileSync(plain, '# Plain');
    const report = collectTraceReport([empty], cwd, warn);
    expect(report).toEqual({ requirements: [], unusedRequirements: [], todos: [], changes: [], omissions: [] });
    expect(formatTraceReport(report, 'md')).toContain('## Requirements\n\nNone.');
    expect(formatTraceReport(report, 'csv')).toBe('kind,requirement,document,path,heading,line,href,text\r\n');
    expect(warn).not.toHaveBeenCalled();
  });
});
