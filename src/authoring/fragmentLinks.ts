import type { MarkdownIt, Token } from 'markdown-it';
import { fragmentName, headingForFragment, HEADING_ID_PREFIX } from '../shared/slug';
import type { TextEdit } from './authoring';

/** The written destination of a Markdown link to a `#fragment` of the document (inline, or of a reference definition). */
interface FragmentSite {
  line: number;
  start: number;
  end: number;
  /** The `href` markdown-it gives the link. */
  href: string;
}

/** The `#fragment` links of a document, found once for the quick fixes that change its headings. */
export interface FragmentLinks {
  /** The destinations that can be rewritten. */
  sites: FragmentSite[];
  /** false when the document has no `#fragment` link at all, Markdown or HTML. */
  any: boolean;
}

const HTML_HREF_RE = /(?<![\w-])href\s*=\s*(?:"(#[^"]*)"|'(#[^']*)'|(#[^\s"'=<>`]+))/gi;
const HTML_ID_RE = /(?<![\w-])id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const REFERENCE_RE = /^((?:[ \t]*>)*[ \t]*)\[((?:[^\\\]\n]|\\.)+)\]:[ \t]*/;

/** The reference definitions markdown-it collects in the `env` of `parse`. */
export type ReferenceEnv = { references?: Record<string, { href: string; title: string }> };

const isFragment = (href: unknown): href is string => typeof href === 'string' && href.startsWith('#');

/** The HTML of the document: its blocks and inline tags. */
function htmlOf(tokens: Token[]): string[] {
  const html: string[] = [];
  for (const token of tokens) {
    if (token.type === 'html_block') {
      html.push(token.content);
    }
    for (const child of token.children ?? []) {
      if (child.type === 'html_inline') {
        html.push(child.content);
      }
    }
  }
  return html;
}

function matches(re: RegExp, texts: string[]): string[] {
  return texts.flatMap((text) => [...text.matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3]));
}

/** The `#fragment`s of the links of the document, Markdown and HTML, in a stable order. */
function fragmentHrefs(tokens: Token[]): string[] {
  const hrefs: string[] = [];
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      const href = child.type === 'link_open' ? child.attrGet('href') : null;
      if (isFragment(href)) {
        hrefs.push(href);
      }
    }
  }
  return [...hrefs, ...matches(HTML_HREF_RE, htmlOf(tokens))];
}

/** The ids written in the HTML of the document, as the webview gives them (`restrictId`: with the prefix of the headings). */
function htmlIds(tokens: Token[]): Set<string> {
  return new Set(matches(HTML_ID_RE, htmlOf(tokens)).map((id) => (id.startsWith(HEADING_ID_PREFIX) ? id : HEADING_ID_PREFIX + id)));
}

/** The source line of each heading by its id. The quick fixes leave the headings on their lines. */
function headingLinesById(tokens: Token[]): Map<string, number> {
  const headings = new Map<string, number>();
  for (const token of tokens) {
    const id = token.type === 'heading_open' ? token.attrGet('id') : null;
    if (id !== null && token.map) {
      headings.set(String(id), token.map[0]);
    }
  }
  return headings;
}

/** The line of the heading a `#fragment` leads to, in the order of the webview's `scrollToFragment`. */
function resolve(headings: Map<string, number>, name: string): number | undefined {
  return headingForFragment(name, (id) => headings.get(id)) ?? headings.get(name);
}

/** Skips a code span starting at `i` (a run of backticks), or only the run when nothing closes it. */
function skipCodeSpan(text: string, i: number): number {
  let run = i;
  while (text[run] === '`') {
    run++;
  }
  for (let j = run; j < text.length; ) {
    if (text[j] !== '`') {
      j++;
      continue;
    }
    let end = j;
    while (text[end] === '`') {
      end++;
    }
    if (end - j === run - i) {
      return end;
    }
    j = end;
  }
  return run;
}

/**
 * The destinations of the inline links (`[text](#fragment)`) written on the lines `[from, to)`, outside code spans, that are
 * those of `hrefs` (of the links markdown-it found there, in order).
 */
function inlineSites(md: MarkdownIt, lines: string[], from: number, to: number, hrefs: string[]): FragmentSite[] {
  const starts: number[] = [];
  let text = '';
  for (let line = from; line < to; line++) {
    starts.push(text.length);
    text += `${lines[line] ?? ''}\n`;
  }
  const position = (offset: number): { line: number; character: number } => {
    let index = starts.length - 1;
    while (starts[index] > offset) {
      index--;
    }
    return { line: from + index, character: offset - starts[index] };
  };

  const sites: FragmentSite[] = [];
  let next = 0;
  for (let i = 0; i < text.length && next < hrefs.length; ) {
    const c = text[i];
    if (c === '\\') {
      i += 2;
    } else if (c === '`') {
      i = skipCodeSpan(text, i);
    } else if (c === ']' && text[i + 1] === '(') {
      let start = i + 2;
      while (text[start] === ' ' || text[start] === '\t') {
        start++;
      }
      if (text[start] === '\n') {
        start++;
        while (text[start] === ' ' || text[start] === '\t') {
          start++;
        }
      }
      const destination = md.helpers.parseLinkDestination(text, start, text.length);
      const angle = text[start] === '<';
      const href = destination.ok ? md.normalizeLink(destination.str) : '';
      const found = isFragment(href) ? hrefs.indexOf(href, next) : -1;
      if (found >= 0) {
        const { line, character } = position(start + (angle ? 1 : 0));
        sites.push({ line, start: character, end: character + destination.pos - start - (angle ? 2 : 0), href });
        next = found + 1;
      }
      i = destination.ok ? destination.pos : i + 2;
    } else {
      i++;
    }
  }
  return sites;
}

/** The lines a reference definition cannot be on: those of the text, code, HTML and front matter of the document. */
function contentLines(tokens: Token[]): Set<number> {
  const lines = new Set<number>();
  for (const token of tokens) {
    if (token.map && (token.nesting === 0 || token.type === 'heading_open' || token.type === 'paragraph_open' || token.type === 'table_open')) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        lines.add(line);
      }
    }
  }
  return lines;
}

/** The destinations of the reference definitions (`[label]: #fragment`) that markdown-it took, the first of each label. */
function referenceSites(md: MarkdownIt, lines: string[], tokens: Token[], env: ReferenceEnv): FragmentSite[] {
  const references = env.references ?? {};
  if (!Object.values(references).some((r) => isFragment(r.href))) {
    return [];
  }
  const content = contentLines(tokens);
  const seen = new Set<string>();
  const sites: FragmentSite[] = [];
  for (const [line, text] of lines.entries()) {
    const match = content.has(line) ? null : REFERENCE_RE.exec(text);
    if (!match) {
      continue;
    }
    const label = md.utils.normalizeReference(match[2]);
    const start = match[0].length;
    const destination = md.helpers.parseLinkDestination(text, start, text.length);
    const angle = text[start] === '<';
    const href = references[label]?.href;
    if (seen.has(label) || !destination.ok || !isFragment(href) || md.normalizeLink(destination.str) !== href) {
      continue;
    }
    seen.add(label);
    sites.push({ line, start: start + (angle ? 1 : 0), end: destination.pos - (angle ? 1 : 0), href });
  }
  return sites;
}

/** Finds the `#fragment` links of a document parsed into `tokens` with `env`. */
export function fragmentLinksOf(md: MarkdownIt, lines: string[], tokens: Token[], env: ReferenceEnv): FragmentLinks {
  if (fragmentHrefs(tokens).length === 0) {
    return { sites: [], any: false };
  }
  // The links of each block, by its lines: the cells of a table row (inline tokens without lines) share those of the row.
  const blocks = new Map<string, { from: number; to: number; hrefs: string[] }>();
  let map: [number, number] | null = null;
  for (const token of tokens) {
    map = token.map ?? map;
    const hrefs = token.type === 'inline' ? (token.children ?? []).filter((c) => c.type === 'link_open').map((c) => c.attrGet('href')).filter(isFragment) : [];
    if (hrefs.length > 0 && map) {
      const key = `${map[0]}:${map[1]}`;
      const block = blocks.get(key) ?? { from: map[0], to: map[1], hrefs: [] };
      block.hrefs.push(...hrefs);
      blocks.set(key, block);
    }
  }
  const sites = [...blocks.values()].flatMap(({ from, to, hrefs }) => inlineSites(md, lines, from, to, hrefs));
  return { sites: [...sites, ...referenceSites(md, lines, tokens, env)], any: true };
}

/** Applies edits that do not overlap, several on a line too. */
function applyEdits(lines: string[], edits: TextEdit[]): string {
  const changed = [...lines];
  const sorted = [...edits].sort((a, b) => b.start.line - a.start.line || b.start.character - a.start.character);
  for (const edit of sorted) {
    const line = changed[edit.start.line];
    changed[edit.start.line] = line.slice(0, edit.start.character) + edit.text + line.slice(edit.end.character);
  }
  return changed.join('\n');
}

/**
 * The edits that keep the `#fragment` links of the document leading to the same headings once `edits` (which change the
 * text of headings on their lines) are applied: a link to a heading whose id changes, or to one after it with the same
 * text whose suffix (`-1`) shifts, is rewritten to its new id, in the way it was written (with the prefix or not,
 * percent-encoded or not). Undefined when the links cannot be kept: a link written in HTML would lead elsewhere, a link
 * to no heading (e.g. to an `id` written in HTML) would lead to a heading, or a rewritten link would change the id of a
 * heading or clash with an `id` written in HTML.
 */
export function linkEditsFor(md: MarkdownIt, lines: string[], tokens: Token[], links: FragmentLinks, edits: TextEdit[]): TextEdit[] | undefined {
  if (!links.any) {
    return [];
  }
  const before = headingLinesById(tokens);
  const edited = md.parse(applyEdits(lines, edits), {});
  const after = headingLinesById(edited);
  const idAt = new Map([...after].map(([id, line]) => [line, id]));

  const rewrites: TextEdit[] = [];
  const rewrittenIds = new Set<string>();
  for (const site of links.sites) {
    const name = fragmentName(site.href);
    const target = resolve(before, name);
    if (target === undefined || resolve(after, name) === target) {
      continue;
    }
    const id = idAt.get(target);
    if (id === undefined) {
      return undefined;
    }
    const written = lines[site.line].slice(site.start, site.end);
    rewrittenIds.add(id);
    const newName = before.get(name) === target ? id : id.slice(HEADING_ID_PREFIX.length);
    rewrites.push({
      start: { line: site.line, character: site.start },
      end: { line: site.line, character: site.end },
      text: `#${written.includes('%') ? encodeURIComponent(newName) : newName}`,
    });
  }

  const result = rewrites.length === 0 ? edited : md.parse(applyEdits(lines, [...edits, ...rewrites]), {});
  const headings = rewrites.length === 0 ? after : headingLinesById(result);
  if (headings.size !== after.size || [...after].some(([id, line]) => headings.get(id) !== line)) {
    return undefined;
  }
  const ids = htmlIds(result);
  if ([...rewrittenIds].some((id) => ids.has(id))) {
    return undefined;
  }
  const was = fragmentHrefs(tokens).map((href) => resolve(before, fragmentName(href)));
  const now = fragmentHrefs(result).map((href) => resolve(headings, fragmentName(href)));
  return was.length === now.length && was.every((line, i) => line === now[i]) ? rewrites : undefined;
}
