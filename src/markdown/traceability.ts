import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import type { Issue } from '../authoring/issues';
import { formatMessage, type Translate } from '../shared/l10n';
import { headingText } from './linker';
import { frontMatterFields, TRACE_ALERT_KIND, traceAlertTitle, type TraceAlertKind } from './markdownExtras';
import type { RenderEnv } from './render';
import { parseTableOptions } from './tables';

const TRACE_START = /^\s*<!--[ \t]*trace[ \t]*:/;
const TRACE_INLINE = /<!--[ \t]*trace[ \t]*:/y;
const TRACE_BLOCK = 'seqnotes_trace';
const TRACE_DOCUMENT = 'seqnotesTraceDocument';
const TRACE_OFFSET = 'seqnotesTraceOffset';
const TAG_ATTRIBUTES = `(?:[^<>"']|"[^"]*"|'[^']*')*`;
// Read only the text for a diagnostic. The alert itself is still rendered from its original Markdown tokens.
const HTML_TEXT = new RegExp(
  `<!--[\\s\\S]*?(?:-->|$)|<(script|style|template)(?=[\\s/>])${TAG_ATTRIBUTES}>[\\s\\S]*?(?:</\\1\\s*>|$)|</?(?<tag>[a-z][\\w.:-]*)(?=[\\s/>])${TAG_ATTRIBUTES}>|(?<text>[^<]+|<)`,
  'gi',
);
const HTML_TEXT_BREAKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'caption', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr',
  'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

export interface TraceHeading {
  id: string;
  text: string;
  line: number;
}

interface Trace {
  heading: TraceHeading;
  line: number;
  req?: string[];
  src?: string[];
  change?: string;
}

interface TraceAlert {
  kind: TraceAlertKind;
  heading?: TraceHeading;
  line: number;
  /** The alert's Markdown without the outer blockquote or marker. */
  body: string;
  /** Empty if the alert has no readable text. */
  text: string;
}

interface Traceability {
  requirements?: string[];
  traces: Trace[];
  alerts: TraceAlert[];
  issues: Issue[];
}

/** The traceability of the parsed document, before render-time folding or comparison with an older revision. */
export function traceabilityOf(tokens: Token[]): Traceability {
  const document = tokens.find((token) => token.meta?.[TRACE_DOCUMENT])?.meta?.[TRACE_DOCUMENT] as Traceability | undefined;
  return document ?? { traces: [], alerts: [], issues: [] };
}

function traceOptions(content: string, heading: TraceHeading, line: number, warn: (message: string) => void, t: Translate): Trace | undefined {
  const start = TRACE_START.exec(content)![0].length;
  const end = content.indexOf('-->', start);
  const options = end < 0 || content.slice(end + 3).trim() ? undefined : parseTableOptions(content.slice(start, end), true);
  if (!options?.length) {
    warn(t('Write trace options as key=value with nonempty values and closed quotes.'));
    return undefined;
  }

  const trace: Trace = { heading, line };
  for (const { key, values } of options) {
    if (key !== 'req' && key !== 'src' && key !== 'change') {
      warn(t('Unknown trace key "{0}". Use req, src or change.', key));
      return undefined;
    }
    if (trace[key] !== undefined) {
      warn(t('The trace key "{0}" can only be used once.', key));
      return undefined;
    }
    if (key === 'change') {
      if (values.length !== 1) {
        warn(t('Write one value for the trace key "change".'));
        return undefined;
      }
      trace.change = values[0];
    } else {
      trace[key] = [...new Set(values)];
    }
  }
  return trace;
}

// The same subset of front matter used for metadata: a flow list on one line, or a block list of scalar IDs.
// Quoted IDs may contain spaces or commas. Block-list comments and a flow list's trailing comment are allowed.
const QUOTED_ID = /[ \t]*(?:'((?:[^']|'')*)'|("(?:[^"\\]|\\.)*"))/y;
const FLOW_ID = /[ \t]*([^\s,\[\]{}'"#!&*|>@`%][^,\[\]{}'"\n]*)/y;
const BLOCK_ID = /[ \t]*([^\s\[\]{}'"#!&*|>@`%].*)/y;

function readRequirementId(source: string, start: number, flow = false): { value: string; end: number } | undefined {
  QUOTED_ID.lastIndex = start;
  const quoted = QUOTED_ID.exec(source);
  if (quoted) {
    let value: string;
    try {
      value = quoted[1] === undefined ? JSON.parse(quoted[2]) as string : quoted[1].replace(/''/g, "'");
    } catch {
      return undefined;
    }
    return value.trim() ? { value: value.trim(), end: QUOTED_ID.lastIndex } : undefined;
  }

  const plain = flow ? FLOW_ID : BLOCK_ID;
  plain.lastIndex = start;
  const m = plain.exec(source);
  if (!m) {
    return undefined;
  }
  const value = m[1].replace(/[ \t]+#.*$/, '').trim();
  if (/:(?:\s|$)/.test(value) || (flow && /[ \t]+#/.test(m[1]))) {
    return undefined;
  }
  return { value, end: plain.lastIndex };
}

const blankOrComment = (source: string): boolean => /^\s*(?:#.*)?$/.test(source);

function requirementIds(rest: string, lines: string[]): string[] | undefined {
  const body = lines.filter((line) => !blankOrComment(line));
  if (rest.startsWith('[') && body.length === 0) {
    const ids: string[] = [];
    let pos = 1;
    for (;;) {
      while (sourceSpace(rest[pos])) {
        pos++;
      }
      if (rest[pos] === ']' && blankOrComment(rest.slice(pos + 1))) {
        return ids;
      }
      const item = readRequirementId(rest, pos, true);
      if (!item) {
        return undefined;
      }
      ids.push(item.value);
      pos = item.end;
      while (sourceSpace(rest[pos])) {
        pos++;
      }
      if (rest[pos] !== ',') {
        return rest[pos] === ']' && blankOrComment(rest.slice(pos + 1)) ? ids : undefined;
      }
      pos++;
    }
  }
  if (!blankOrComment(rest) || body.length === 0) {
    return undefined;
  }

  const ids: string[] = [];
  const indent = /^ */.exec(body[0])![0];
  for (const line of body) {
    const marker = /^ *-[ \t]+/.exec(line)?.[0];
    const item = marker && marker.startsWith(indent + '-') ? readRequirementId(line, marker.length) : undefined;
    if (!item || !blankOrComment(line.slice(item.end))) {
      return undefined;
    }
    ids.push(item.value);
  }
  return ids;
}

function sourceSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\t';
}

function requirementsOf(token: Token, issues: Issue[], t: Translate): { ids: string[]; line: number } | undefined {
  const fields = frontMatterFields(token.content).filter(({ key }) => key === 'requirements');
  if (!fields.length) {
    return undefined;
  }
  const [field, duplicate] = fields;
  const firstLine = (token.map?.[0] ?? 0) + 1;
  if (duplicate) {
    issues.push({ line: firstLine + duplicate.line, severity: 'warning', message: t('Declare "requirements" only once in the front matter.') });
    return undefined;
  }
  const line = firstLine + field.line;
  const ids = requirementIds(field.rest, field.lines);
  if (!ids) {
    issues.push({ line, severity: 'warning', message: t('Write "requirements" as a list of requirement IDs in the front matter.') });
    return undefined;
  }
  return { ids: [...new Set(ids)], line };
}

/** Plain text of an alert body. Comments and empty formatting do not supply a reason. */
function alertText(md: MarkdownIt, tokens: Token[]): string {
  const chunks: string[] = [];
  for (const token of tokens) {
    if (token.type === 'inline') {
      chunks.push((token.children ?? []).map((child) => {
        switch (child.type) {
          case 'text':
          case 'code_inline':
          case 'image':
            return child.content;
          case 'hardbreak':
          case 'softbreak':
            return ' ';
          case 'html_inline': {
            const tag = /^<\/?([a-z][\w.:-]*)(?=[\s/>])/i.exec(child.content)?.[1];
            return tag && HTML_TEXT_BREAKS.has(tag.toLowerCase()) ? ' ' : '';
          }
          default:
            return '';
        }
      }).join(''));
    } else if (token.type === 'fence' || token.type === 'code_block') {
      chunks.push(token.content);
    } else if (token.type === 'html_block') {
      const text: string[] = [];
      for (const match of token.content.matchAll(HTML_TEXT)) {
        const { tag, text: content } = match.groups!;
        if (content) {
          text.push(content);
        } else if (tag && HTML_TEXT_BREAKS.has(tag.toLowerCase())) {
          text.push(' ');
        }
      }
      chunks.push(md.utils.unescapeAll(text.join('')));
    }
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

function analyzeTraceability(md: MarkdownIt, state: StateCore): void {
  const { tokens } = state;
  const t = (state.env as RenderEnv | undefined)?.t ?? formatMessage;
  const traces: Trace[] = [];
  const alerts: TraceAlert[] = [];
  const issues: Issue[] = [];
  const requirements = tokens[0]?.type === 'front_matter' ? requirementsOf(tokens[0], issues, t) : undefined;
  const declared = requirements && new Set(requirements.ids);
  const used = new Set<string>();
  const misplacedInlineLines = new Set<number>();
  const lines = state.src.split('\n');
  let heading: TraceHeading | undefined;
  let traceAfter: number | undefined;
  let traceSeen = false;
  let tableRowLine: number | undefined;

  for (const [i, token] of tokens.entries()) {
    const [line, end] = token.map ?? [-1, -1];
    if (token.type === 'tr_open') {
      tableRowLine = token.map?.[0];
    } else if (token.type === 'tr_close') {
      tableRowLine = undefined;
    }
    const warn = (message: string, at = line): void => {
      issues.push({ line: at, severity: 'warning', message });
    };
    if (token.type === 'heading_open' && token.level === 0 && line >= 0) {
      heading = { id: String(token.attrGet('id')), text: headingText(tokens[i + 1]), line };
      traceAfter = end;
      traceSeen = false;
    } else if (token.type === 'html_block' && line >= 0 && TRACE_START.test(token.content)) {
      if (!heading || token.level !== 0 || traceAfter === undefined || lines.slice(traceAfter, line).some((source) => source.trim())) {
        warn(t('Write the trace comment on its own after a top-level heading.'));
        traceAfter = undefined;
        continue;
      }
      traceAfter = end;
      if (traceSeen) {
        warn(t('Use only one trace comment per heading.'));
        continue;
      }
      traceSeen = true;
      const trace = traceOptions(token.content, heading, line, warn, t);
      if (trace) {
        traces.push(trace);
        token.type = TRACE_BLOCK;
        token.tag = 'div';
        token.attrSet('class', 'seqnotes-trace');
        token.meta = { ...token.meta, trace };
        for (const id of trace.req ?? []) {
          used.add(id);
          if (declared && !declared.has(id)) {
            warn(t('Requirement "{0}" is not declared in the front matter.', id));
          }
        }
      }
    } else if (token.type === 'inline') {
      const inlineLine = token.map?.[0] ?? tableRowLine;
      if (inlineLine === undefined) {
        continue;
      }
      let offset = 0;
      let at = inlineLine;
      for (const child of token.children ?? []) {
        const start = child.meta?.[TRACE_OFFSET] as number | undefined;
        if (start !== undefined) {
          at += token.content.slice(offset, start).split('\n').length - 1;
          offset = start;
          // Table options can copy the cell's inline tokens to another presentation of the same row.
          if (!misplacedInlineLines.has(at)) {
            misplacedInlineLines.add(at);
            warn(t('Write the trace comment on its own after a top-level heading.'), at);
          }
        }
      }
    } else if (token.level === 0 && token.nesting !== -1) {
      traceAfter = undefined;
      const kind = token.meta?.[TRACE_ALERT_KIND] as TraceAlertKind | undefined;
      if (!kind || line < 0) {
        continue;
      }
      let close = i + 1;
      while (tokens[close].type !== 'blockquote_close' || tokens[close].level !== token.level) {
        close++;
      }
      const text = alertText(md, tokens.slice(i + 4, close));
      const body = lines.slice(line + 1, end).map((source) => source.replace(/^ {0,3}>[ \t]?/, '')).join('\n').trim();
      alerts.push({ kind, heading, line, body, text });
      if (!text) {
        warn(kind === 'todo' ? t('Write what needs to be verified in the TODO alert.') : t('Write the reason for the omission in the OMIT alert.'));
      } else if (kind === 'todo') {
        const summary = text.length > 120 ? text.slice(0, 120).trimEnd() + '…' : text;
        issues.push({ line, severity: 'info', message: t('To verify: {0}', summary) });
      }
    }
  }

  if (requirements) {
    for (const id of requirements.ids) {
      if (!used.has(id)) {
        issues.push({ line: requirements.line, severity: 'info', message: t('Requirement "{0}" is not referenced by any heading.', id) });
      }
    }
  }
  if (traces.length || alerts.length || issues.length || requirements) {
    const document: Traceability = { requirements: requirements?.ids, traces, alerts, issues };
    tokens[0].meta = { ...tokens[0].meta, [TRACE_DOCUMENT]: document };
  }
}

export function traceability(md: MarkdownIt): void {
  // Preserve the source position of misplaced inline comments without matching identical text inside code spans.
  md.inline.ruler.before('html_inline', 'seqnotes_trace_comment', (state, silent) => {
    if (!md.options.html || state.skipHtmlSpecial || state.src[state.pos] !== '<') {
      return false;
    }
    TRACE_INLINE.lastIndex = state.pos;
    if (!TRACE_INLINE.test(state.src)) {
      return false;
    }
    const end = state.src.indexOf('-->', TRACE_INLINE.lastIndex);
    if (end < 0 || end + 3 > state.posMax) {
      return false;
    }
    if (!silent) {
      const token = state.push('html_inline', '', 0);
      token.content = state.src.slice(state.pos, end + 3);
      token.meta = { [TRACE_OFFSET]: state.pos };
    }
    state.pos = end + 3;
    return true;
  });
  md.core.ruler.push('seqnotes_traceability', (state) => analyzeTraceability(md, state));
  md.renderer.rules[TRACE_BLOCK] = (tokens, idx, _options, env: RenderEnv | undefined, self) => {
    const token = tokens[idx];
    const { req, src, change } = token.meta?.trace as Trace;
    const t = env?.t ?? formatMessage;
    const { escapeHtml } = md.utils;
    const badges = [
      ...req?.map((id) => t('Requirement {0}', id)) ?? [],
      ...src?.map((id) => t('Source {0}', id)) ?? [],
      ...(change === undefined ? [] : [change]),
    ];
    return `<div${self.renderAttrs(token)}>${badges.map((badge) => `<span>${escapeHtml(badge)}</span>`).join('')}</div>\n`;
  };
}
