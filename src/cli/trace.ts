import { readFileSync } from 'node:fs';
import { basename, relative, sep } from 'node:path';
import type { Issue } from '../authoring/issues';
import { titleOf } from '../export/exportPage';
import { createMarkdown } from '../markdown/render';
import { traceabilityOf, type TraceHeading } from '../markdown/traceability';
import { HEADING_ID_PREFIX } from '../shared/slug';
import { collectDocuments, fileHref, UsageError, type TraceOptions } from './cliOptions';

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
}

/** Reads each input once and uses the same traceability analysis as the preview. */
export function collectTraceReport(inputs: string[], cwd: string, warn: (file: string, issue: Issue) => void): TraceReport {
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

  for (const file of files) {
    const source = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const tokens = md.parse(source, {});
    const { requirements, traces, alerts, issues } = traceabilityOf(tokens);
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

    for (const trace of traces) {
      const where = location(trace.line, trace.heading);
      for (const id of trace.req ?? []) {
        const refs = references.get(id);
        if (refs) {
          refs.push(where);
        } else {
          references.set(id, [where]);
        }
      }
      if (trace.change !== undefined) {
        changes.push({ ...where, change: trace.change });
      }
    }

    for (const alert of alerts) {
      if (!alert.text) {
        continue;
      }
      const where = location(alert.line, alert.heading);
      if (alert.kind === 'todo') {
        todos.push({ ...where, text: alert.text });
      } else {
        omissions.push({ ...where, reason: alert.text });
      }
    }
  }

  return {
    requirements: [...references.keys()].sort().map((id) => ({ id, references: references.get(id)! })),
    unusedRequirements: [...declared].filter((id) => !references.has(id)).sort(),
    todos,
    changes,
    omissions,
  };
}

/** Display input values literally in Markdown text, including inside table cells and link labels. */
function markdownText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}\[\]()<>#!|&~]/g, (char) => `&#${char.charCodeAt(0)};`);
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
