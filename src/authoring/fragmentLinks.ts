import type { MarkdownIt, Token } from 'markdown-it';
import { footnoteFragmentId } from '../markdown/detail';
import { ATTR_RE, decodeAttribute, RAW_TEXT } from '../markdown/htmlTags';
import { headingIdBase } from '../markdown/render';
import { fragmentName, headingForFragment, HEADING_ID_PREFIX, reserveHeadingId, slugify } from '../shared/slug';
import type { TextEdit } from './authoring';

/** The written destination of a Markdown link to a fragment. */
interface FragmentSite {
  line: number;
  start: number;
  end: number;
  /** The `href` markdown-it gives the link. */
  href: string;
}

type Anchor =
  | { kind: 'heading'; id: string; line: number; base: string }
  | { kind: 'html' | 'footnote'; id: string };

interface Targets {
  /** The first rendered element with each id, as in `elementById` in the preview. */
  byId: Map<string, Anchor>;
  headingIds: Map<number, string>;
}

interface FragmentDocument {
  anchors: Anchor[];
  headingLines: Set<number>;
  markdownHrefs: string[];
  htmlHrefs: string[];
  htmlIds: Set<string>;
  targets: Targets;
}

/** A source line for a heading, or the identity of another rendered element. */
type Target = number | string | undefined;

export interface FragmentLinks {
  document: FragmentDocument;
  sites: FragmentSite[];
  /** The rewrite site of each Markdown link, when the marked parse can be matched to the original parse. */
  markdownSites?: (FragmentSite | undefined)[];
  previousTargets: Map<string, Target>;
}

const HTML_TAG_RE = /<!--[\s\S]*?(?:-->|$)|<(\/?)([A-Za-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const RAW_TEXT_RE = new RegExp(`^(?:${RAW_TEXT})$`, 'i');
const CONTAINER_PREFIX_RE = /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*/;
const QUOTE_PREFIX_RE = /^(?:[ \t]*>)*[ \t]*/;
const QUOTE_PREFIX_STICKY_RE = /(?:[ \t]*>)*[ \t]*/y;
const REFERENCE_LABEL_RE = /^\[(?:[^\\\]]|\\[\s\S])+\]:/;
const FOOTNOTE_ID_RE = /^(?:fn\d+|fnref\d+(?::\d+)?)$/;
const SITE_MARKER = '#mddv-link-site-';
/** Editing these destinations keeps the same Markdown delimiters and escapes. */
const SIMPLE_FRAGMENT_RE = /^#(?:[\p{L}\p{N}_-]|%[a-f\d]{2})+$/iu;
/** Removing a plain-text prefix from these ATX headings only changes their text and id. */
const PLAIN_HEADING_RE = /^ {0,3}#{1,6}[ \t]+([\p{L}\p{N} ._-]+)[ \t]*$/u;

const isFragment = (href: unknown): href is string => typeof href === 'string' && href.startsWith('#');

function markdownHrefs(tokens: Token[]): string[] {
  return tokens.flatMap((token) => (token.children ?? []).flatMap((child) => {
    const href = child.type === 'link_open' ? child.attrGet('href') : null;
    return isFragment(href) ? [href] : [];
  }));
}

function imageSources(tokens: Token[]): string[] {
  return tokens.flatMap((token) => (token.children ?? []).flatMap((child) => {
    const src = child.type === 'image' ? child.attrGet('src') : null;
    return isFragment(src) ? [src] : [];
  }));
}

function targetsOf(anchors: Anchor[], newBases?: Map<number, string>): Targets {
  const byId = new Map<string, Anchor>();
  const headingIds = new Map<number, string>();
  const used = new Map<string, number>();
  for (const original of anchors) {
    let anchor = original;
    if (anchor.kind === 'heading') {
      if (newBases) {
        const id = reserveHeadingId(newBases.get(anchor.line) ?? anchor.base, used);
        if (id !== anchor.id) {
          anchor = { ...anchor, id };
        }
      }
      headingIds.set(anchor.line, anchor.id);
    }
    if (!byId.has(anchor.id)) {
      byId.set(anchor.id, anchor);
    }
  }
  return { byId, headingIds };
}

function inspect(md: MarkdownIt, tokens: Token[]): FragmentDocument {
  const anchors: Anchor[] = [];
  const htmlHrefs: string[] = [];
  const htmlIds = new Set<string>();
  const headingLines = new Set<number>();
  const anchorName = (token: Token): string => md.renderer.rules.footnote_anchor_name!([token], 0, md.options, {}, md.renderer);
  let rawText: string | undefined;

  const readHtml = (html: string): void => {
    for (let pos = 0; pos < html.length; ) {
      // The text of a raw text element (`<!--` too) ends at its closing tag only.
      if (rawText) {
        const close = new RegExp(`</${rawText}(?=[\\s/>])[^>]*>?`, 'gi');
        close.lastIndex = pos;
        const end = close.exec(html);
        if (!end) {
          return;
        }
        rawText = undefined;
        pos = end.index + end[0].length;
        continue;
      }
      HTML_TAG_RE.lastIndex = pos;
      const match = HTML_TAG_RE.exec(html);
      if (!match) {
        return;
      }
      pos = match.index + match[0].length;
      const [, closing, tagName, attrs] = match;
      if (!tagName || closing) {
        continue;
      }
      const tag = tagName.toLowerCase();
      if (RAW_TEXT_RE.test(tag)) {
        rawText = tag;
      }
      let id: string | undefined;
      let href: string | undefined;
      for (const [, name, double, single, bare] of attrs.matchAll(ATTR_RE)) {
        const attr = name.toLowerCase();
        if (attr === 'id' && id === undefined) {
          id = decodeAttribute(md, double ?? single ?? bare ?? '');
        } else if (attr === 'href' && href === undefined && (tag === 'a' || tag === 'area')) {
          href = decodeAttribute(md, double ?? single ?? bare ?? '');
        }
      }
      if (id) {
        anchors.push({ kind: 'html', id });
        htmlIds.add(id.startsWith(HEADING_ID_PREFIX) ? id : HEADING_ID_PREFIX + id);
      }
      if (isFragment(href)) {
        htmlHrefs.push(href);
      }
    }
  };

  const footnote = (token: Token): void => {
    anchors.push({ kind: 'footnote', id: footnoteFragmentId(token, anchorName) });
  };
  for (const token of tokens) {
    if (token.type === 'heading_open' && token.map) {
      const [line, end] = token.map;
      anchors.push({ kind: 'heading', id: String(token.attrGet('id')), line, base: headingIdBase(token) });
      for (let i = line; i < end; i++) {
        headingLines.add(i);
      }
    } else if (token.type === 'footnote_open') {
      footnote(token);
    } else if (token.type === 'html_block') {
      readHtml(token.content);
    }
    for (const child of token.children ?? []) {
      if (child.type === 'html_inline') {
        readHtml(child.content);
      } else if (child.type === 'footnote_ref') {
        footnote(child);
      }
    }
  }
  return { anchors, htmlIds, htmlHrefs, headingLines, markdownHrefs: markdownHrefs(tokens), targets: targetsOf(anchors) };
}

/** Uses the same order as `scrollToFragment`: an exact footnote, a slug or a prefixed id, then an exact id. */
function resolve({ byId }: Targets, name: string): Target {
  const raw = byId.get(name);
  const anchor = raw?.kind === 'footnote' ? raw : headingForFragment(name, (id) => byId.get(id)) ?? raw;
  return anchor?.kind === 'heading' ? anchor.line : anchor && `${anchor.kind}:${anchor.id}`;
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
function candidate(md: MarkdownIt, text: string, start: number, toPosition: (offset: number) => { line: number; character: number }): FragmentSite | undefined {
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
function inlineCandidates(md: MarkdownIt, lines: string[], from: number, to: number): FragmentSite[] {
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

  const candidates: FragmentSite[] = [];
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
        // The next line of a block quote starts with its `>`s.
        QUOTE_PREFIX_STICKY_RE.lastIndex = start + 1;
        start += 1 + QUOTE_PREFIX_STICKY_RE.exec(text)![0].length;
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

/** Uses markdown-it's definition ranges, including a continuation of the label or destination on another line. */
function referenceCandidate(md: MarkdownIt, lines: string[], from: number, to: number): FragmentSite | undefined {
  const starts: number[] = [];
  const prefixes: number[] = [];
  let text = '';
  for (let line = from; line < to; line++) {
    starts.push(text.length);
    const prefix = (line === from ? CONTAINER_PREFIX_RE : QUOTE_PREFIX_RE).exec(lines[line])![0].length;
    prefixes.push(prefix);
    text += lines[line].slice(prefix) + '\n';
  }
  const label = REFERENCE_LABEL_RE.exec(text);
  if (!label) {
    return undefined;
  }
  const start = label[0].length + /^[ \t\n]*/.exec(text.slice(label[0].length))![0].length;
  return candidate(md, text, start, (offset) => {
    let index = starts.length - 1;
    while (starts[index] > offset) {
      index--;
    }
    return { line: from + index, character: offset - starts[index] + prefixes[index] };
  });
}

/** Finds the source destinations of the document's parsed Markdown links. */
export function fragmentLinksOf(md: MarkdownIt, lines: string[], tokens: Token[], referenceDefinitionLines: [number, number][]): FragmentLinks {
  const document = inspect(md, tokens);
  const previousTargets = new Map([...document.markdownHrefs, ...document.htmlHrefs]
    .map((href) => [href, resolve(document.targets, fragmentName(href))] as const));
  if (document.markdownHrefs.length === 0) {
    return { document, previousTargets, sites: [], markdownSites: [] };
  }
  const candidates: FragmentSite[] = [];
  // The paragraphs, which code spans and inline links do not cross.
  for (let from = 0; from < lines.length; ) {
    let to = from;
    while (to < lines.length && lines[to].trim() !== '') {
      to++;
    }
    if (to > from) {
      candidates.push(...inlineCandidates(md, lines, from, to));
    }
    from = to + 1;
  }
  for (const [from, to] of referenceDefinitionLines) {
    const found = referenceCandidate(md, lines, from, to);
    if (found) {
      candidates.push(found);
    }
  }
  // A candidate may be inside an earlier candidate's destination.
  candidates.sort((a, b) => a.line - b.line || a.start - b.start);
  const apart = candidates.filter((c, i) => i === 0 || candidates[i - 1].line !== c.line || candidates[i - 1].end <= c.start);
  if (apart.length === 0) {
    return { document, previousTargets, sites: [] };
  }

  // Only markers from this parse may identify candidates, even when the original document uses similar hrefs.
  const existingDestinations = [...document.markdownHrefs, ...imageSources(tokens)];
  let prefix = SITE_MARKER;
  while (existingDestinations.some((href) => href.startsWith(prefix))) {
    prefix += '-';
  }
  const markers = new Map<string, FragmentSite>();
  const edits = apart.map((site, i) => {
    const marker = prefix + i;
    markers.set(marker, site);
    return siteEdit(site, marker);
  });
  const marked = md.parse(applyEdits(lines, edits), {});
  const markedHrefs = markdownHrefs(marked);
  const markdownSites = markedHrefs.map((href) => markers.get(href));
  const aligned = markedHrefs.length === document.markdownHrefs.length &&
    markedHrefs.every((href, i) => (markdownSites[i]?.href ?? href) === document.markdownHrefs[i]);
  if (!aligned) {
    return { document, previousTargets, sites: [] };
  }
  // A reference definition can be used by both a link and an image.
  const images = new Set(imageSources(marked));
  const sites = new Set<FragmentSite>();
  for (const [i, href] of markedHrefs.entries()) {
    const site = markdownSites[i];
    if (site && !images.has(href)) {
      sites.add(site);
    }
  }
  return { document, previousTargets, sites: [...sites], markdownSites };
}

function siteEdit(site: FragmentSite, text: string): TextEdit {
  return { start: { line: site.line, character: site.start }, end: { line: site.line, character: site.end }, text };
}

/** Applies edits that do not overlap, several on a line too, each of them within a line. */
export function applyEdits(lines: string[], edits: TextEdit[]): string {
  const changed = [...lines];
  const sorted = [...edits].sort((a, b) => b.start.line - a.start.line || b.start.character - a.start.character);
  for (const edit of sorted) {
    const line = changed[edit.start.line];
    changed[edit.start.line] = line.slice(0, edit.start.character) + edit.text + line.slice(edit.end.character);
  }
  return changed.join('\n');
}

/** Predicts id changes for plain ATX headings without reparsing links or other blocks. */
function plainHeadingTargets(lines: string[], document: FragmentDocument, edits: TextEdit[]): Targets | undefined {
  const newBases = new Map<number, string>();
  const byLine = new Map<number, TextEdit[]>();
  for (const edit of edits) {
    byLine.set(edit.start.line, [...(byLine.get(edit.start.line) ?? []), edit]);
  }
  for (const [line, lineEdits] of byLine) {
    const original = lines[line];
    // All the edits of the line, with the text they put in.
    const edited = applyEdits([original], lineEdits.map((edit) => ({ ...edit, start: { ...edit.start, line: 0 }, end: { ...edit.end, line: 0 } })));
    const heading = PLAIN_HEADING_RE.exec(edited);
    if (!heading || !PLAIN_HEADING_RE.test(original) || !document.targets.headingIds.has(line)) {
      return undefined;
    }
    newBases.set(line, HEADING_ID_PREFIX + slugify(heading[1]));
  }
  return targetsOf(document.anchors, newBases);
}

/** The additional edits that keep the document's fragment links on their original targets, if possible. */
export function linkEditsFor(md: MarkdownIt, lines: string[], links: FragmentLinks, edits: TextEdit[]): TextEdit[] | undefined {
  const { document, previousTargets } = links;
  if (previousTargets.size === 0) {
    return [];
  }

  const predicted = plainHeadingTargets(lines, document, edits);
  let edited: FragmentDocument | undefined;
  const after = predicted ?? (edited = inspect(md, md.parse(applyEdits(lines, edits), {}))).targets;
  const rewrites = new Map<FragmentSite, { edit: TextEdit; name: string }>();
  for (const site of links.sites) {
    const name = fragmentName(site.href);
    const target = previousTargets.get(site.href);
    if (typeof target !== 'number' || resolve(after, name) === target) {
      continue;
    }
    const id = after.headingIds.get(target);
    if (id === undefined || document.htmlIds.has(id) || edited?.htmlIds.has(id)) {
      return undefined;
    }
    const bare = id.slice(HEADING_ID_PREFIX.length);
    const newName = document.targets.headingIds.get(target) === name || FOOTNOTE_ID_RE.test(bare) ? id : bare;
    const written = lines[site.line].slice(site.start, site.end);
    const text = `#${written.includes('%') ? encodeURIComponent(newName) : newName}`;
    rewrites.set(site, { edit: siteEdit(site, text), name: newName });
  }
  const linkEdits = [...rewrites.values()].map(({ edit }) => edit);

  // Plain headings and simple destinations outside headings preserve the parse. The marked parse tells us which
  // links share each rewritten destination (including repeated uses of a reference definition).
  if (predicted && (rewrites.size === 0 || (links.markdownSites && [...rewrites.keys()].every((site) =>
    !document.headingLines.has(site.line) && SIMPLE_FRAGMENT_RE.test(lines[site.line].slice(site.start, site.end))
  )))) {
    const markdownKept = document.markdownHrefs.every((href, i) => {
      const site = links.markdownSites?.[i];
      return resolve(after, (site && rewrites.get(site)?.name) ?? fragmentName(href)) === previousTargets.get(href);
    });
    const htmlKept = document.htmlHrefs.every((href) => resolve(after, fragmentName(href)) === previousTargets.get(href));
    return markdownKept && htmlKept ? linkEdits : undefined;
  }

  const result = rewrites.size === 0 && edited ? edited : inspect(md, md.parse(applyEdits(lines, [...edits, ...linkEdits]), {}));
  const finalIds = result.targets.headingIds;
  if (finalIds.size !== after.headingIds.size || [...after.headingIds].some(([line, id]) => finalIds.get(line) !== id)) {
    return undefined;
  }
  const kept = (before: string[], now: string[]): boolean => before.length === now.length &&
    before.every((href, i) => previousTargets.get(href) === resolve(result.targets, fragmentName(now[i])));
  return kept(document.markdownHrefs, result.markdownHrefs) && kept(document.htmlHrefs, result.htmlHrefs) ? linkEdits : undefined;
}
