import { readFileSync } from 'node:fs';
import { basename, relative, sep } from 'node:path';
import type { Issue } from '../authoring/issues';
import { titleOf } from '../export/exportPage';
import { createMarkdown } from '../markdown/render';
import { attachTraceSources, matchTraceSource, traceabilityOf, traceSummary, type TraceHeading } from '../markdown/traceability';
import type { parseTraceSource, SourceLedger } from '../markdown/traceSources';
import { HEADING_ID_PREFIX } from '../shared/slug';
import { collectDocuments, fileHref, UsageError, type TraceOptions } from './cliOptions';
import { readTraceFiles } from './traceFiles';

interface TraceLocation {
  document: string;
  path: string;
  heading?: string;
  /** One-based line of the comment or alert. */
  line: number;
  href: string;
}

interface TraceReport {
  requirements: { id: string; references: TraceLocation[] }[];
  unusedRequirements: string[];
  todos: (TraceLocation & { text: string })[];
  changes: (TraceLocation & { change: string })[];
  omissions: (TraceLocation & { reason: string })[];
  sources?: { ledger: string; process: string; status: 'documented' | 'omitted' | 'uncovered'; location?: TraceLocation; reason?: string }[];
}

type SourceRow = NonNullable<TraceReport['sources']>[number];
type SourceMatch = Omit<SourceRow, 'ledger' | 'process'>;

/** Reads each input once and uses the same traceability analysis as the preview. */
export function collectTraceReport(inputs: string[], cwd: string, warn: (file: string, issue: Issue) => void, root = cwd): TraceReport {
  const files = collectDocuments(inputs);
  if (files.length === 0) {
    throw new UsageError('No Markdown file found.');
  }

  const md = createMarkdown();
  const declared = new Set<string>();
  const references = new Map<string, TraceLocation[]>();
  const todos: TraceReport['todos'] = [];
  const changes: TraceReport['changes'] = [];
  const omissions: TraceReport['omissions'] = [];
  const ledgerCache = new Map<string, ReturnType<typeof parseTraceSource>>();
  const coverage = new Map<SourceLedger, Map<string, SourceMatch[]>>();

  for (const file of files) {
    const source = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const tokens = md.parse(source, {});
    const { requirements, sources, traces, alerts, issues } = traceabilityOf(tokens);
    const paths = sources?.paths ?? [];
    const sourceFiles = readTraceFiles(paths, file, root, ledgerCache);
    attachTraceSources(tokens, sourceFiles);
    for (const ledger of sourceFiles.values()) {
      if (ledger && 'processes' in ledger && !coverage.has(ledger)) {
        coverage.set(ledger, new Map());
      }
    }
    for (const issue of issues) {
      if (issue.severity === 'warning') {
        warn(file, issue);
      }
    }
    for (const id of requirements ?? []) {
      declared.add(id);
    }
    if (traces.length === 0 && alerts.length === 0) {
      continue;
    }

    const document = titleOf(tokens, basename(file));
    const path = relative(cwd, file).split(sep).join('/');
    const href = fileHref(cwd, file);
    const location = (line: number, heading?: TraceHeading): TraceLocation => ({
      document,
      path,
      heading: heading?.text,
      line: line + 1,
      // Preview links to Markdown headings use the fragment without the HTML id's prefix.
      href: heading === undefined ? href : `${href}#${encodeURIComponent(heading.id.slice(HEADING_ID_PREFIX.length))}`,
    });

    const omitReasons = new Map<string, string[]>();
    for (const alert of alerts) {
      if (alert.kind === 'omit' && alert.heading) {
        const id = alert.heading.id;
        const reasons = omitReasons.get(id) ?? [];
        if (alert.text) {
          reasons.push(alert.text);
        }
        omitReasons.set(id, reasons);
      }
    }

    const summary = traceSummary(tokens);
    for (const { id, line, heading } of summary.references) {
      const where = location(line, heading);
      const refs = references.get(id);
      if (refs) {
        refs.push(where);
      } else {
        references.set(id, [where]);
      }
    }
    changes.push(...summary.changes.map(({ line, heading, change }) => ({ ...location(line, heading), change })));
    for (const trace of traces) {
      const where = location(trace.line, trace.heading);
      const reasons = omitReasons.get(trace.heading.id);
      if (reasons?.length === 0) {
        continue;
      }
      for (const id of trace.src ?? []) {
        for (const { ledger } of matchTraceSource(id, paths, sourceFiles)) {
          const ledgerRows = coverage.get(ledger)!;
          const rows = ledgerRows.get(id) ?? [];
          rows.push({
            status: reasons ? 'omitted' : 'documented',
            location: where,
            ...(reasons ? { reason: reasons.join('\n') } : {}),
          });
          ledgerRows.set(id, rows);
        }
      }
    }

    todos.push(...summary.todos.map(({ line, heading, text }) => ({ ...location(line, heading), text })));
    omissions.push(...summary.omissions.map(({ line, heading, reason }) => ({ ...location(line, heading), reason })));
  }

  const rows: SourceRow[] = [];
  for (const [ledger, processes] of coverage) {
    const path = relative(cwd, ledger.key).split(sep).join('/');
    for (const { id, line } of ledger.processes.values()) {
      const matches = processes.get(id);
      if (matches) {
        for (const match of matches) {
          rows.push({ ledger: path, process: id, ...match });
        }
      } else {
        warn(ledger.key, { line, severity: 'warning', message: `Source process "${id}" is not covered by the input documents.` });
        rows.push({ ledger: path, process: id, status: 'uncovered' });
      }
    }
  }
  return {
    requirements: [...references.keys()].sort().map((id) => ({ id, references: references.get(id)! })),
    unusedRequirements: [...declared].filter((id) => !references.has(id)).sort(),
    todos,
    changes,
    omissions,
    ...(coverage.size > 0 ? { sources: rows } : {}),
  };
}

/** Display input values literally in Markdown text, including inside table cells and link labels. */
function markdownText(value: string, preserveWhitespace = false): string {
  const text = preserveWhitespace ? value : value.replace(/\s+/g, ' ').trim();
  const escaped = text.replace(/[\\`*_{}\[\]()<>#!|&~]/g, (char) => `&#${char.charCodeAt(0)};`);
  return preserveWhitespace ? escaped.replace(/ {2,}/g, (spaces) => '&#160;'.repeat(spaces.length)).replace(/\t/g, '&#9225;') : escaped;
}

function markdownLocation({ document, href, heading, line }: TraceLocation): string[] {
  const [documentHref] = href.split('#', 1);
  return [
    `[${markdownText(document)}](<${documentHref}>)`,
    heading === undefined ? '' : `[${markdownText(heading) || 'Section'}](<${href}>)`,
    String(line),
  ];
}

function markdownTable(title: string, headers: string[], rows: string[][]): string {
  const row = (cells: string[]): string => `| ${cells.join(' | ')} |`;
  const body = rows.length === 0 ? 'None.' : [row(headers), row(headers.map(() => '---')), ...rows.map(row)].join('\n');
  return `## ${title}\n\n${body}`;
}

function markdownReport(report: TraceReport): string {
  const location = ['Document', 'Heading', 'Line'];
  const unused = report.unusedRequirements.map((id) => {
    // A list item's content can start another list or a thematic break. Escape its leading marker before parsing.
    const text = markdownText(id).replace(/^(?:[-+]|\d{1,9}\.(?= |$))/, (marker) =>
      `${marker.slice(0, -1)}&#${marker.charCodeAt(marker.length - 1)};`);
    return `- ${text}`;
  });
  return [
    '# Traceability',
    markdownTable('Requirements', ['Requirement', ...location], report.requirements.flatMap(({ id, references }) =>
      references.map((ref) => [markdownText(id), ...markdownLocation(ref)]))),
    `## Unused requirements\n\n${unused.length ? unused.join('\n') : 'None.'}`,
    markdownTable('To verify', [...location, 'To verify'], report.todos.map((todo) => [...markdownLocation(todo), markdownText(todo.text)])),
    markdownTable('Changes', [...location, 'Change'], report.changes.map((change) => [...markdownLocation(change), markdownText(change.change)])),
    markdownTable('Omissions', [...location, 'Reason'], report.omissions.map((omit) => [...markdownLocation(omit), markdownText(omit.reason)])),
    ...(report.sources ? [markdownTable('Source coverage', ['Ledger', 'Process', 'Status', ...location, 'Reason'],
      report.sources.map(({ ledger, process, status, location, reason }) => [
        markdownText(ledger, true), markdownText(process, true), { documented: 'Documented', omitted: 'Omitted', uncovered: 'Uncovered' }[status],
        ...(location ? markdownLocation(location) : ['', '', '']), markdownText(reason?.replace(/\n/g, ' · ') ?? ''),
      ]))] : []),
  ].join('\n\n') + '\n';
}

function csvReport(report: TraceReport): string {
  const location = ({ document, path, heading, line, href }: TraceLocation): string[] =>
    [document, path, heading ?? '', String(line), href];
  const rows = [
    ['kind', 'requirement', 'document', 'path', 'heading', 'line', 'href', 'text'],
    ...report.requirements.flatMap(({ id, references }) => references.map((ref) => ['requirement', id, ...location(ref), ''])),
    ...report.unusedRequirements.map((id) => ['unused_requirement', id, '', '', '', '', '', '']),
    ...report.todos.map((todo) => ['todo', '', ...location(todo), todo.text]),
    ...report.changes.map((change) => ['change', '', ...location(change), change.change]),
    ...report.omissions.map((omit) => ['omission', '', ...location(omit), omit.reason]),
  ];
  if (report.sources) {
    rows[0].push('ledger', 'process', 'status');
    for (const row of rows.slice(1)) {
      row.push('', '', '');
    }
    for (const source of report.sources) {
      // A spreadsheet can evaluate a quoted CSV field as a formula. Keep source coverage values as text in that case.
      rows.push([
        'source', '', ...(source.location ? location(source.location) : ['', '', '', '', '']), source.reason ?? '',
        source.ledger, source.process, source.status,
      ].map((value) => /^(?:[\t\r\n]|\s*[=+@\-＝＋＠－])/u.test(value) ? `'${value}` : value));
    }
  }
  const field = (value: string): string => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return rows.map((row) => row.map(field).join(',')).join('\r\n') + '\r\n';
}

export function formatTraceReport(report: TraceReport, format: TraceOptions['format']): string {
  switch (format) {
    case 'csv':
      return csvReport(report);
    case 'json':
      return JSON.stringify(report, null, 2) + '\n';
    case 'md':
      return markdownReport(report);
  }
}
