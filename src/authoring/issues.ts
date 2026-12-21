import type { MarkdownIt, Token } from 'markdown-it';
import { diagramWording, groupWording, rowWording } from '../diagrams/diagramWording';
import { formatMessage, type Translate } from '../shared/l10n';
import { columnBoundaries, findDetailRanges } from '../markdown/detail';
import { headingText, linkDiagrams, numberMismatches } from '../markdown/linker';
import { normalizeLabel } from '../diagrams/sequence';
import { tableWarnings } from '../markdown/tables';
import { codeBlockWarnings } from '../markdown/codeColumns';
import { traceabilityOf } from '../markdown/traceability';
import type { WireframeFiles } from '../markdown/wireframe';
import { checkRules } from '../rules/check';
import type { RulesConfig } from '../rules/config';
import type { RenderChecks } from '../markdown/render';

export interface Issue {
  /** 0-based line in the Markdown document. */
  line: number;
  message: string;
  severity: 'warning' | 'info';
  /** The rule of a `.mdddrc.json` it breaks (src/rules/config.ts `RULE_IDS`, `pattern:<id>`), shown with it. */
  rule?: string;
}

/**
 * Problems of the arrow / node ⇔ heading links, table options, detail markers and traceability, for the editor diagnostics: the warnings shown in the preview,
 * and the arrows and headings the preview marks as unlinked. Sorted by line. The parts of the wireframes are only
 * checked with their `wireframes` read by the host.
 */
export function collectIssues(md: MarkdownIt, source: string, t: Translate = formatMessage, wireframes?: WireframeFiles, rules?: RulesConfig): Issue[] {
  return issuesOf(md.parse(source, { t, wireframes }), t, rules);
}

/**
 * `collectIssues` of a document parsed with `{ t, wireframes }` (or with its wireframes attached), which it does not change,
 * with the problems by the `rules` of its `.mdddrc.json` read by the host.
 */
export function issuesOf(tokens: Token[], t: Translate = formatMessage, rules?: RulesConfig): Issue[] {
  return checkDocument(tokens, t, rules).issues;
}

/**
 * The problems of a document (`issuesOf`), with what was found to find them: what the preview needs to render the
 * document parsed with `{ t, rules }` (`RenderChecks`, to be given to `renderTokenContent` with a copy of the tokens), so
 * that it is not found again for it.
 */
export interface DocumentChecks extends RenderChecks {
  issues: Issue[];
}

/** The `DocumentChecks` of a document parsed with `{ t, wireframes }` (or with its wireframes attached), which it does not change. */
export function checkDocument(tokens: Token[], t: Translate = formatMessage, rules?: RulesConfig): DocumentChecks {
  const { diagrams, warnings } = linkDiagrams(tokens, t);
  const details = findDetailRanges(tokens, columnBoundaries(diagrams), t);
  const issues: Issue[] = [...warnings, ...tableWarnings(tokens), ...codeBlockWarnings(tokens), ...details.warnings].map((w) => ({ line: w.line, message: w.message, severity: 'warning' }));

  for (const diagram of diagrams.filter((d) => d.paired)) {
    const wording = diagramWording(diagram.kind, t);
    // Empty without any link. The diagrams of a group share their headings, reported once (also when the first one has no link).
    const headingWording = diagram.group ? groupWording(t) : wording;
    for (const index of diagram.group && diagram.group[0] !== diagram.id ? [] : diagram.unlinkedHeadings) {
      const heading = normalizeLabel(headingText(tokens[index + 1]));
      issues.push({
        line: tokens[index].map?.[0] ?? 0,
        message: headingWording.unlinkedHeading(heading),
        severity: 'info',
      });
    }
    for (const { heading, numbers } of numberMismatches(diagram, diagrams)) {
      issues.push({
        line: heading.line,
        message: t(
          'The number of heading "{0}" does not match the numbers of the arrows linked to it ({1}). Remove the number from the heading: autonumber shows the arrow numbers on it.',
          heading.text,
          numbers.join(', '),
        ),
        severity: 'info',
      });
    }
    // Without any link, the arrows are not marked as unlinked, so the diagram is reported once instead.
    // A diagram whose only arrows have broken `@ref`s is already reported by their warnings.
    if (diagram.messages.every((m) => !m.target)) {
      if (diagram.messages.some((m) => m.ref === undefined)) {
        issues.push({
          line: tokens[diagram.fenceIndex].map?.[0] ?? 0,
          message: wording.nothingLinked,
          severity: 'info',
        });
      }
      continue;
    }
    // An arrow without a label cannot be linked by a heading, so it is not reported (nodes without a label are not marked).
    for (const m of diagram.messages.filter((m) => m.unlinked && normalizeLabel(m.text) !== '')) {
      const label = normalizeLabel(m.text);
      issues.push({
        line: m.line,
        message: wording.unlinkedItem(label),
        severity: 'info',
      });
    }
    for (const row of diagram.rows.filter((r) => r.unlinked)) {
      issues.push({ line: row.line, message: rowWording(t).unlinked(row.item), severity: 'info' });
    }
  }

  const all = issues.concat(traceabilityOf(tokens).issues, checkRules(tokens, rules, t, details.ranges)).sort((a, b) => a.line - b.line);
  // Those the preview shows, in the same order (`renderChecks`): those of the rules with their rule.
  const shown = all
    .filter((issue) => issue.severity === 'warning')
    .map(({ line, message, rule }) => ({ line, message: rule === undefined ? message : `${message} [${rule}]` }));
  return { diagrams, details, warnings: shown, issues: all };
}
