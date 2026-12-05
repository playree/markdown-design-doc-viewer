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

const HTML_COMMENT_RE = /<!--[\s\S]*?(?:-->|$)/g;
const HTML_TAG_RE = /<[A-Za-z][^>]*>/g;
const HTML_HREF_RE = /(?<![\w-])href\s*=\s*(?:"(#[^"]*)"|'(#[^']*)'|(#[^\s"'=<>`]+))/gi;
const HTML_ID_RE = /(?<![\w-])id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
/** A reference definition, in a block quote or a list item too. */
const REFERENCE_RE = /^((?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*)\[(?:[^\\\]\n]|\\.)+\]:[ \t]*/;
/** The ids of the footnotes of markdown-it-footnote, which the webview's `scrollToFragment` tries before the headings. */
const FOOTNOTE_ID_RE = /^(?:fn\d+|fnref\d+(?::\d+)?)$/;
/** The destinations put in place of those found, to see which are those of links. */
const SITE_MARKER = '#mddv-link-site-';

const isFragment = (href: unknown): href is string => typeof href === 'string' && href.startsWith('#');

/** The values of the attributes matched by `re` in the tags of the HTML of the document (not in its comments). */
function htmlAttributes(tokens: Token[], re: RegExp): string[] {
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
  return html.flatMap((text) =>
    [...text.replace(HTML_COMMENT_RE, '').matchAll(HTML_TAG_RE)].flatMap(([tag]) => [...tag.matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3])),
  );
}

/** The `href`s of the Markdown links of the document. */
function linkHrefs(tokens: Token[]): string[] {
  return tokens.flatMap((token) => (token.children ?? []).filter((c) => c.type === 'link_open').map((c) => String(c.attrGet('href'))));
}

/** The `#fragment`s of the links of the document, Markdown and HTML, in a stable order. */
function fragmentHrefs(tokens: Token[]): string[] {
  return [...linkHrefs(tokens).filter(isFragment), ...htmlAttributes(tokens, HTML_HREF_RE)];
}

/** The ids written in the HTML of the document, as the webview gives them (`restrictId`: with the prefix of the headings). */
function htmlIds(tokens: Token[]): Set<string> {
  return new Set(htmlAttributes(tokens, HTML_ID_RE).map((id) => (id.startsWith(HEADING_ID_PREFIX) ? id : HEADING_ID_PREFIX + id)));
}

/** Where the `#fragment`s of a document lead: the source lines of its headings by their ids, which the quick fixes leave on their lines. */
interface Targets {
  headings: Map<string, number>;
  footnotes: boolean;
}

function targetsOf(tokens: Token[]): Targets {
  const headings = new Map<string, number>();
  for (const token of tokens) {
    const id = token.type === 'heading_open' ? token.attrGet('id') : null;
    if (id !== null && token.map) {
      headings.set(String(id), token.map[0]);
    }
  }
  return { headings, footnotes: tokens.some((token) => token.type === 'footnote_block_open') };
}

/** The line of the heading a `#fragment` leads to, in the order of the webview's `scrollToFragment` (a footnote first). */
function resolve({ headings, footnotes }: Targets, name: string): number | undefined {
  if (footnotes && FOOTNOTE_ID_RE.test(name)) {
    return undefined;
  }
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

/** A destination of a `#fragment` that may be that of a link: its range and what markdown-it would make of it. */
type Candidate = FragmentSite;

function candidate(md: MarkdownIt, text: string, start: number, toPosition: (offset: number) => { line: number; character: number }): Candidate | undefined {
  const destination = md.helpers.parseLinkDestination(text, start, text.length);
  const href = destination.ok ? md.normalizeLink(destination.str) : '';
  if (!isFragment(href)) {
    return undefined;
  }
  const angle = text[start] === '<';
  const { line, character } = toPosition(start + (angle ? 1 : 0));
  return { line, start: character, end: character + destination.pos - start - (angle ? 2 : 0), href };
}

/**
 * The destinations after `](` written in a paragraph (lines without a blank one), outside code spans: those of the inline
 * links, and some that are not (in an image, an escaped bracket, a fence...), which `fragmentLinksOf` tells apart.
 */
function inlineCandidates(md: MarkdownIt, lines: string[], from: number, to: number): Candidate[] {
  const starts: number[] = [];
  let text = '';
  for (let line = from; line < to; line++) {
    starts.push(text.length);
    text += `${lines[line]}\n`;
  }
  const toPosition = (offset: number): { line: number; character: number } => {
    let index = starts.length - 1;
    while (starts[index] > offset) {
      index--;
    }
    return { line: from + index, character: offset - starts[index] };
  };

  const candidates: Candidate[] = [];
  for (let i = 0; i < text.length; ) {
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
      const found = candidate(md, text, start, toPosition);
      if (found) {
        candidates.push(found);
      }
      i = start;
    } else {
      i++;
    }
  }
  return candidates;
}

/** Finds the `#fragment` links of a document parsed into `tokens`. */
export function fragmentLinksOf(md: MarkdownIt, lines: string[], tokens: Token[]): FragmentLinks {
  if (fragmentHrefs(tokens).length === 0) {
    return { sites: [], any: false };
  }
  const candidates: Candidate[] = [];
  // The paragraphs, which code spans and inline links do not cross.
  for (let from = 0; from < lines.length; ) {
    let to = from;
    while (to < lines.length && lines[to].trim() !== '') {
      to++;
    }
    candidates.push(...(to > from ? inlineCandidates(md, lines, from, to) : []));
    from = to + 1;
  }
  for (const [line, text] of lines.entries()) {
    const reference = REFERENCE_RE.exec(text);
    const found = reference && candidate(md, text, reference[0].length, (character) => ({ line, character }));
    if (found) {
      candidates.push(found);
    }
  }
  // Apart, to be replaced together (one would be in the title of another).
  candidates.sort((a, b) => a.line - b.line || a.start - b.start);
  const apart = candidates.filter((c, i) => i === 0 || candidates[i - 1].line !== c.line || candidates[i - 1].end <= c.start);
  if (apart.length === 0) {
    return { sites: [], any: true };
  }
  // Those whose new destinations markdown-it gives links: the inline links, and the reference definitions it takes (the first of
  // a label) used by a link.
  const marked = md.parse(applyEdits(lines, apart.map((c, i) => ({ start: { line: c.line, character: c.start }, end: { line: c.line, character: c.end }, text: SITE_MARKER + i }))), {});
  const links = new Set(linkHrefs(marked).filter((href) => href.startsWith(SITE_MARKER)).map((href) => Number(href.slice(SITE_MARKER.length))));
  return { sites: apart.filter((_, i) => links.has(i)), any: true };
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
  const before = targetsOf(tokens);
  const edited = md.parse(applyEdits(lines, edits), {});
  const after = targetsOf(edited);
  const idAt = new Map([...after.headings].map(([id, line]) => [line, id]));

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
    rewrittenIds.add(id);
    // Without the prefix, unless it was written with it or would be the id of a footnote.
    const bare = id.slice(HEADING_ID_PREFIX.length);
    const newName = before.headings.get(name) === target || FOOTNOTE_ID_RE.test(bare) ? id : bare;
    const written = lines[site.line].slice(site.start, site.end);
    rewrites.push({
      start: { line: site.line, character: site.start },
      end: { line: site.line, character: site.end },
      text: `#${written.includes('%') ? encodeURIComponent(newName) : newName}`,
    });
  }

  const result = rewrites.length === 0 ? edited : md.parse(applyEdits(lines, [...edits, ...rewrites]), {});
  const targets = rewrites.length === 0 ? after : targetsOf(result);
  if (targets.headings.size !== after.headings.size || [...after.headings].some(([id, line]) => targets.headings.get(id) !== line)) {
    return undefined;
  }
  const ids = htmlIds(result);
  if ([...rewrittenIds].some((id) => ids.has(id))) {
    return undefined;
  }
  const was = fragmentHrefs(tokens).map((href) => resolve(before, fragmentName(href)));
  const now = fragmentHrefs(result).map((href) => resolve(targets, fragmentName(href)));
  return was.length === now.length && was.every((line, i) => line === now[i]) ? rewrites : undefined;
}
