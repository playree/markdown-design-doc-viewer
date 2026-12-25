import markdownit, { type Env, type MarkdownIt, type Token } from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { formatMessage, type Translate } from '../shared/l10n';
import { diagramKindName, diagramWording, groupWording, noteJumpWording, rowWording, type MermaidKind } from '../diagrams/diagramWording';
import { diagramTitle } from '../diagrams/diagramTitle';
import { DEFAULT_MESSAGE_WRAP_WIDTH, wrapSequenceMessages } from '../diagrams/sequenceWrap';
import { ATTR_RE, decodeAttribute, RAW_TEXT, RENDERED_HTML } from './htmlTags';
import { headingText, isMermaidFence, linkDiagrams, markDiagramGaps, type DiagramInfo, type DiagramKind, type LinkedAnchor } from './linker';
import { columnBoundaries, findDetailRanges, omitDetailRanges, type DetailRange } from './detail';
import { markdownExtras } from './markdownExtras';
import { HEADING_ID_PREFIX, reserveHeadingId, slugify } from '../shared/slug';
import { localLink } from '../shared/documentLinks';
import { detailCells, tableOptions, tableWarnings } from './tables';
import { codeBlockWarnings } from './codeColumns';
import { traceability, traceabilityOf } from './traceability';
import type { TraceSourceFiles } from './traceSources';
import { checkRules } from '../rules/check';
import type { RulesConfig } from '../rules/config';
import { composeWireframe, sourcePath, WIREFRAME_TOKEN, wireframeOf, wireframes, type WireframeFiles } from './wireframe';

export { HEADING_ID_PREFIX, slugify };

export type RenderEnv = Env & {
  /** When supplied by the authoring tools, collects the source ranges before markdown-it strips reference definitions. */
  referenceDefinitionLines?: [number, number][];
  /** Rewrites relative resource URLs (images) to something the webview can load. */
  resolveResource?: (src: string) => string;
  /**
   * Rewrites the Markdown links to local files (`localLink`: a path relative to the document, such as `other.md#heading`
   * or `spec.pdf`) for an exported file. The resolver receives the decoded path and its original URL spelling, both
   * without the query and fragment that are appended to the result. Undefined leaves the link as it is. Links written
   * in HTML are left as they are.
   */
  resolveLink?: (path: string, originalPath: string) => string | undefined;
  /** Translates the texts the preview adds (warnings, marks). English by default. */
  t?: Translate;
  /** false hides the YAML front matter instead of showing it as a table. */
  frontMatter?: boolean;
  /** false leaves out the `autonumber` numbers, so that no number is shown on the linked headings. */
  headingNumbers?: boolean;
  /**
   * The width (in half-width characters, a wide one counting as 2) that the labels of the arrows of the sequence
   * diagrams are broken into lines at. 0 leaves them as they are. `DEFAULT_MESSAGE_WRAP_WIDTH` by default.
   */
  messageWrapWidth?: number;
  /**
   * The files of the wireframes, read by the host (`loadWireframes` in wireframe.ts). Without them, the wireframes are
   * shown by their text, and their parts are not linked.
   */
  wireframes?: WireframeFiles;
  /**
   * Puts the HTML of each wireframe (`composeWireframe`) aside, by the ID this returns for it, rather than in the HTML of
   * the document: a host that sends its wireframes to the webview once (`wireframes` of the `update` message), and not
   * at each update. The block then has the ID as `data-seqnotes-wireframe-ref`, and the webview puts the HTML back.
   */
  wireframeRefs?: (html: string) => string;
  /** Source ledgers read by the host, indexed by the paths declared in the front matter. */
  traceSources?: TraceSourceFiles;
  /** The rules of the `.mdddrc.json` of the document, read by the host: what breaks them is warned of with the other warnings. */
  rules?: RulesConfig;
  /**
   * Renders for an exported file: without what only helps the author (warnings, marks of missing links)
   * or the editor sync (source lines).
   */
  forExport?: boolean;
  /**
   * Leaves the ranges of the detailed design (`<!-- detail -->`) and the columns of the tables with `detail=` out, rather
   * than folding them, with what points into them (`omitDetailRanges`). For an exported file without them (`--no-details`); not with the differences of a revision.
   */
  omitDetails?: boolean;
};

/** Diagram data embedded into the HTML for the webview script. */
export interface DiagramMeta {
  id: number;
  kind: DiagramKind;
  paired: boolean;
  /** The arrows of a sequence diagram, or the nodes of the other diagrams (with `nodeId`). */
  messages: { index: number; line: number; text: string; nodeId?: string; number?: number; numberInHeading?: boolean; target?: string; unlinked?: boolean }[];
  /**
   * The notes of a sequence diagram with a `%% @link-headings` marker, in drawing order, when one of them defines a label
   * (`anchor`) or jumps to one (`goto`, of the other diagram `gotoDiagram` when it has one), or a note of another
   * diagram jumps to one of its labels.
   */
  notes?: { index: number; line: number; text: string; anchor?: string; goto?: string; gotoDiagram?: number }[];
  /**
   * The labels, with the step of the first linked arrow after them. Those of block sections have their position
   * (`section`) and condition (`title`, `occurrence` for text matching when the fragment structures differ).
   * `jumpedFrom` is true for those a note of another diagram jumps to.
   */
  anchors?: Pick<LinkedAnchor, 'name' | 'title' | 'occurrence' | 'section' | 'firstTarget' | 'jumpedFrom'>[];
  /** The structure of the fragment blocks, for checking that their source and SVG orders agree. */
  fragments?: DiagramInfo['fragments'];
  /** The tooltip of a note that jumps (with `{0}` for the label), and of the button that goes back. */
  jumpTitles?: { goto: string; back: string };
}

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Footnotes collected by markdown-it-footnote: an inline one (`^[note]`) has its text, a reference (`[^1]`) its label. */
type FootnoteEnv = { footnotes?: { list?: { label?: string; content?: string }[] } };

/** The source text of a heading without its footnotes (`[^1]`, `^[note]`), which are not part of its text. */
function withoutFootnoteRefs(inline: Token | undefined, env: FootnoteEnv): string {
  let text = inline?.content ?? '';
  for (const child of inline?.children ?? []) {
    if (child.type !== 'footnote_ref') {
      continue;
    }
    const id = (child.meta as { id?: number } | null)?.id;
    const footnote = id === undefined ? undefined : env.footnotes?.list?.[id];
    const source = footnote?.label !== undefined ? `[^${footnote.label}]` : footnote?.content !== undefined ? `^[${footnote.content}]` : undefined;
    if (source) {
      text = text.split(source).join('');
    }
  }
  return text;
}

/** The unsuffixed id recorded on each heading by the parser. */
export function headingIdBase(token: Token): string {
  return (token.meta as { headingIdBase: string }).headingIdBase;
}

function headingIds(md: MarkdownIt): void {
  md.core.ruler.push('seqnotes_heading_ids', (state) => {
    const used = new Map<string, number>();
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'heading_open') {
        continue;
      }
      const base = HEADING_ID_PREFIX + slugify(withoutFootnoteRefs(tokens[i + 1], state.env as FootnoteEnv));
      tokens[i].meta = { ...tokens[i].meta, headingIdBase: base };
      tokens[i].attrSet('id', reserveHeadingId(base, used));
    }
  });
}

function referenceDefinitionLines(md: MarkdownIt): void {
  md.core.ruler.after('block', 'seqnotes_reference_definition_lines', (state) => {
    const lines = (state.env as RenderEnv).referenceDefinitionLines;
    if (lines) {
      for (const token of state.tokens) {
        if (token.type === 'reference_definition' && token.map) {
          lines.push(token.map);
        }
      }
    }
  });
}

function sourceLines(md: MarkdownIt): void {
  md.core.ruler.push('seqnotes_source_lines', (state) => {
    if ((state.env as RenderEnv | undefined)?.forExport) {
      return;
    }
    let inFootnotes = false;
    for (const token of state.tokens) {
      // The footnotes are gathered at the end, but keep the lines of their definitions,
      // which would break the document order of data-line that the scroll sync expects.
      if (token.type === 'footnote_block_open' || token.type === 'footnote_block_close') {
        inFootnotes = token.nesting === 1;
      } else if (token.map && token.nesting !== -1 && !inFootnotes) {
        token.attrSet('data-line', String(token.map[0]));
      }
    }
  });
}

/** The attributes of a diagram's block: its source line, its differences, and its data for the webview (`DiagramMeta`). */
function diagramAttributes(token: Token, env: RenderEnv | undefined): string {
  const diagram = token.meta?.seqNotes as DiagramInfo | undefined;
  const forExport = env?.forExport === true;
  const headingNumbers = env?.headingNumbers !== false;
  // Set by `sourceLines`, which leaves it out where the document order would break.
  const line = token.attrGet('data-line');
  let attrs = line === null ? '' : ` data-line="${line}"`;
  // Set by `renderDiff`: the other blocks have it rendered with their attributes.
  for (const name of ['data-seqnotes-diff', 'data-seqnotes-diff-old']) {
    const value = token.attrGet(name);
    if (value !== null) {
      attrs += ` ${name}="${escapeHtml(String(value))}"`;
    }
  }
  if (diagram) {
    const meta: DiagramMeta = {
      id: diagram.id,
      kind: diagram.kind,
      paired: diagram.paired,
      messages: diagram.messages.map(({ index, line, text, nodeId, number, numberInHeading, target, unlinked }) => ({
        index,
        line,
        text,
        nodeId,
        number: headingNumbers ? number : undefined,
        numberInHeading,
        target,
        unlinked: forExport ? undefined : unlinked,
      })),
    };
    // All the notes, which the webview finds by their order, when one of them labels or jumps, or another diagram jumps
    // to a label of the diagram (which may be the condition of a block section).
    const notes = diagram.notes ?? [];
    if (notes.some((n) => n.anchor !== undefined || n.goto !== undefined) || diagram.anchors?.some((a) => a.jumpedFrom)) {
      const wording = noteJumpWording(env?.t ?? formatMessage);
      meta.notes = notes.map(({ index, line, text, anchor, goto, gotoDiagram }) => ({ index, line, text, anchor, goto, gotoDiagram }));
      meta.anchors = diagram.anchors?.map(({ name, title, occurrence, section, firstTarget, jumpedFrom }) => ({ name, title, occurrence, section, firstTarget, jumpedFrom }));
      meta.fragments = diagram.fragments;
      meta.jumpTitles = { goto: wording.gotoTitle, back: wording.backTitle };
    }
    attrs += ` data-seqnotes-meta="${escapeHtml(JSON.stringify(meta))}"`;
  }
  return attrs;
}

/** The source of a mermaid diagram as mermaid draws it: with the long labels of the arrows broken into lines. */
const mermaidSource = (content: string, env: RenderEnv | undefined): string =>
  wrapSequenceMessages(content, env?.messageWrapWidth ?? DEFAULT_MESSAGE_WRAP_WIDTH);

function mermaidFence(md: MarkdownIt): void {
  md.core.ruler.push('seqnotes_diagram_gaps', (state) => markDiagramGaps(state.tokens, state.src));
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env: RenderEnv | undefined, self) => {
    const token = tokens[idx];
    if (!isMermaidFence(token)) {
      return defaultFence(tokens, idx, options, env, self);
    }
    return `<div class="seqnotes-mermaid"${diagramAttributes(token, env)}><pre class="seqnotes-mermaid-src">${escapeHtml(mermaidSource(token.content, env))}</pre></div>\n`;
  };
}

/**
 * A wireframe: its HTML (`composeWireframe`) as the text of a <pre>, which the webview sanitizes and shows
 * (webview/wireframe.ts), or a placeholder with its text when its file is not there.
 */
function wireframeBlock(md: MarkdownIt): void {
  md.renderer.rules[WIREFRAME_TOKEN] = (tokens, idx, _options, env: RenderEnv | undefined) => {
    const token = tokens[idx];
    const { src, alt, options, file } = wireframeOf(token)!;
    let attrs = diagramAttributes(token, env);
    if (options.width !== undefined) {
      attrs += ` data-seqnotes-width="${options.width}"`;
    }
    if (file && options.items) {
      // Found in the page by the webview, which notes those it cannot find.
      const t = env?.t ?? formatMessage;
      const items = JSON.stringify(options.items.map(({ number, selector }) => [number, selector]));
      attrs += ` data-seqnotes-items="${escapeHtml(items)}"`;
      attrs += ` data-seqnotes-item-unmatched="${escapeHtml(t('No element of the wireframe matches item.{0}="{1}".'))}"`;
      attrs += ` data-seqnotes-item-invalid="${escapeHtml(t('item.{0}="{1}" of the wireframe is not a valid CSS selector.'))}"`;
      if (env?.forExport && options.line !== undefined) {
        // Where the problems are reported by the command line (exported without the lines of the blocks).
        attrs += ` data-seqnotes-item-line="${options.line}"`;
      }
    }
    if (alt) {
      // Its page is inert: what it shows is named by its text.
      attrs += ` role="figure" aria-label="${escapeHtml(alt)}"`;
    }
    if (!file) {
      const t = env?.t ?? formatMessage;
      const text = file === null ? t('The wireframe "{0}" could not be read.', sourcePath(src)) : alt || sourcePath(src);
      return `<div class="seqnotes-wireframe seqnotes-wireframe-missing"${attrs}><p>${escapeHtml(text)}</p></div>\n`;
    }
    const resolve = env?.resolveResource ?? ((s: string) => s);
    const html = composeWireframe(md, file, src, resolve);
    if (env?.wireframeRefs) {
      return `<div class="seqnotes-wireframe"${attrs}><pre class="seqnotes-wireframe-src" data-seqnotes-wireframe-ref="${escapeHtml(env.wireframeRefs(html))}"></pre></div>\n`;
    }
    return `<div class="seqnotes-wireframe"${attrs}><pre class="seqnotes-wireframe-src">${escapeHtml(html)}</pre></div>\n`;
  };
}

export { RENDERED_HTML };

/**
 * An HTML comment or an element whose content is text (to the end of the HTML when it is not closed), left as they
 * are, or an `<img>` tag with its attributes.
 */
const IMG_TAG_RE = new RegExp(`<!--[\\s\\S]*?-->|<(${RAW_TEXT})(?=[\\s/>])[\\s\\S]*?(?:</\\1\\s*>|$)|<img(?=[\\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>`, 'gi');
/** An opening or closing tag of an element whose content is text. */
const RAW_TEXT_TAG_RE = new RegExp(`<(/?)(${RAW_TEXT})(?=[\\s/>])`, 'gi');
/** Rewrites the `src` of the `<img>` tags of raw HTML with `resolve`, like the images of Markdown. */
function resolveHtmlImages(md: MarkdownIt, html: string, resolve: (src: string) => string): string {
  return html.replace(IMG_TAG_RE, (tag, _rawText?: string, attrs?: string) => {
    if (attrs === undefined) {
      return tag;
    }
    // Only the first `src` counts, as in the browser.
    let seen = false;
    const resolved = attrs.replace(ATTR_RE, (attr, name: string, double?: string, single?: string, bare?: string) => {
      if (seen || name.toLowerCase() !== 'src') {
        return attr;
      }
      seen = true;
      const src = decodeAttribute(md, double ?? single ?? bare ?? '');
      return src ? `${name}="${escapeHtml(resolve(src))}"` : attr;
    });
    return `${tag.slice(0, 4)}${resolved}>`;
  });
}

/**
 * Whether each inline HTML token of an inline content is inside an element whose content is text (`<textarea>`), left
 * open by the inline HTML before it: found once per content (`inRawText`), as its tokens are rendered one by one.
 */
const rawTextStates = new WeakMap<Token[], { length: number; inside: Map<Token, boolean> }>();

/** true when the inline HTML before `idx` leaves an element whose content is text (`<textarea>`) open. */
function inRawText(tokens: Token[], idx: number): boolean {
  let states = rawTextStates.get(tokens);
  if (!states || states.length !== tokens.length || !states.inside.has(tokens[idx])) {
    states = { length: tokens.length, inside: rawTextStatesOf(tokens) };
    rawTextStates.set(tokens, states);
  }
  return states.inside.get(tokens[idx]) ?? false;
}

function rawTextStatesOf(tokens: Token[]): Map<Token, boolean> {
  const inside = new Map<Token, boolean>();
  let open: string | undefined;
  for (const token of tokens) {
    if (token.type !== 'html_inline') {
      continue;
    }
    inside.set(token, open !== undefined);
    for (const [, closing, name] of token.content.matchAll(RAW_TEXT_TAG_RE)) {
      const tag = name.toLowerCase();
      if (open === undefined && !closing) {
        open = tag;
      } else if (closing && tag === open) {
        open = undefined;
      }
    }
  }
  return inside;
}

function resourceLinks(md: MarkdownIt): void {
  const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env: RenderEnv | undefined, self) => {
    const token = tokens[idx];
    const href = token.attrGet('href');
    const resolve = env?.resolveLink;
    const originalHref = href === null ? '' : String(href);
    const link = resolve && localLink(originalHref);
    if (!link) {
      return defaultLinkOpen(tokens, idx, options, env, self);
    }
    const target = resolve(link.path, originalHref.slice(0, originalHref.length - link.suffix.length));
    if (target === undefined) {
      return defaultLinkOpen(tokens, idx, options, env, self);
    }
    token.attrSet('href', target + link.suffix);
    try {
      return defaultLinkOpen(tokens, idx, options, env, self);
    } finally {
      // A table option can render the same inline content in two cells.
      token.attrSet('href', originalHref);
    }
  };
  const defaultImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, options, env: RenderEnv | undefined, self) => {
    const token = tokens[idx];
    const src = token.attrGet('src');
    if (!src || !env?.resolveResource) {
      return defaultImage(tokens, idx, options, env, self);
    }
    token.attrSet('src', env.resolveResource(String(src)));
    try {
      return defaultImage(tokens, idx, options, env, self);
    } finally {
      // A table option can render the same inline content in two cells.
      token.attrSet('src', src);
    }
  };
  for (const type of ['html_block', 'html_inline'] as const) {
    const defaultHtml = md.renderer.rules[type]!;
    md.renderer.rules[type] = (tokens, idx, options, env: RenderEnv | undefined, self) => {
      const html = defaultHtml(tokens, idx, options, env, self);
      const resolve = env?.resolveResource;
      const rendered = (tokens[idx].meta as Record<string, unknown> | null)?.[RENDERED_HTML] === true;
      if (!resolve || rendered || (type === 'html_inline' && inRawText(tokens, idx))) {
        return html;
      }
      return resolveHtmlImages(md, html, resolve);
    };
  }
}

export function createMarkdown(): MarkdownIt {
  const md = markdownit({ html: true, linkify: true });
  md.use(footnote).use(markdownExtras).use(tableOptions).use(wireframes).use(headingIds).use(referenceDefinitionLines).use(traceability).use(sourceLines).use(mermaidFence).use(wireframeBlock).use(resourceLinks);
  return md;
}

/**
 * A document parsed: its tokens, and the env they were parsed with, which holds what the renderer needs of the parse
 * (the footnotes and the reference definitions) besides the options.
 */
export interface ParsedDocument {
  tokens: Token[];
  env: RenderEnv;
}

export function renderDocument(md: MarkdownIt, source: string, env: RenderEnv = {}): string {
  return renderTokens(md, md.parse(source, env), env);
}

/** Renders the tokens of a document parsed with `env` (`renderDocument`, or `renderDiff` with the blocks of the revision added). */
export function renderTokens(md: MarkdownIt, tokens: Token[], env: RenderEnv): string {
  return renderTokenContent(md, tokens, env).html;
}

/**
 * What `renderTokenContent` finds in the tokens before it renders them: the diagrams and their links, the ranges of the
 * detailed design, and the warnings shown above the document, sorted by line. Found by `renderChecks`, or with the other
 * problems of the document for the diagnostics (`checkDocument` in src/authoring/issues.ts), which the preview can reuse.
 */
export interface RenderChecks {
  diagrams: DiagramInfo[];
  details: ReturnType<typeof findDetailRanges>;
  warnings: { line: number; message: string }[];
}

/** The `RenderChecks` of a document parsed with `env`, which have the `rules` of `env`. */
export function renderChecks(tokens: Token[], env: RenderEnv): RenderChecks {
  const t = env.t ?? formatMessage;
  const { diagrams, warnings: linkWarnings } = linkDiagrams(tokens, t);
  const details = findDetailRanges(tokens, columnBoundaries(diagrams), t);
  const traceWarnings = traceabilityOf(tokens).issues.filter((issue) => issue.severity === 'warning');
  const ruleWarnings = checkRules(tokens, env.rules, t, details.ranges)
    .filter((issue) => issue.severity === 'warning')
    .map((issue) => ({ line: issue.line, message: `${issue.message} [${issue.rule}]` }));
  const warnings = [...linkWarnings, ...tableWarnings(tokens), ...codeBlockWarnings(tokens), ...details.warnings, ...traceWarnings, ...ruleWarnings].sort((a, b) => a.line - b.line);
  return { diagrams, details, warnings };
}

/**
 * Copies tokens to be rendered (which changes them: `renderTokenContent` marks them, and `renderDiff` adds and marks
 * some), so that those of a document parsed once can be rendered again, or read by others meanwhile. What a render
 * changes is copied: the attributes, the inline children, the data of `meta` (not what it refers to, which is only
 * read, but the wireframe, whose file is attached again: `attachWireframes`).
 */
export function cloneTokens(tokens: readonly Token[]): Token[] {
  return tokens.map(cloneToken);
}

function cloneToken(token: Token): Token {
  const copy = Object.assign(Object.create(Object.getPrototypeOf(token) as object) as Token, token);
  copy.attrs = token.attrs && token.attrs.map(([name, value]) => [name, value]);
  copy.children = token.children && cloneTokens(token.children);
  if (token.meta) {
    const wireframe = wireframeOf(token);
    copy.meta = wireframe ? { ...token.meta, wireframe: { ...wireframe } } : { ...token.meta };
  }
  return copy;
}

/** A copy of a document parsed (`cloneTokens`), to be rendered with what its parse added to its env (the footnotes). */
export function cloneParsed(parsed: ParsedDocument): ParsedDocument {
  return { tokens: cloneTokens(parsed.tokens), env: { ...parsed.env } };
}

/**
 * Renders the document and tells the exporter which tokens were left out of the body. With the `checks` of the tokens
 * found already (with the same `t` and `rules` as `env`), they are not found again: not those of what `omitDetails`
 * leaves out, which changes them.
 */
export function renderTokenContent(md: MarkdownIt, tokens: Token[], env: RenderEnv, checks?: RenderChecks): { html: string; omitted?: ReadonlySet<number> } {
  const t = env.t ?? formatMessage;
  const { diagrams, details, warnings } = checks && !env.omitDetails ? checks : renderChecks(tokens, env);
  // Found in the whole document, as the warnings and links are: what is left out does not change them.
  const omitted = env.omitDetails
    ? omitDetailRanges(
        tokens,
        details.ranges,
        diagrams,
        (token) => md.renderer.rules.footnote_anchor_name!([token], 0, md.options, env, md.renderer),
        detailCells(tokens),
      )
    : undefined;
  for (const diagram of diagrams) {
    const fence = tokens[diagram.fenceIndex];
    fence.meta = { ...fence.meta, seqNotes: diagram };
    // The diagrams of a group share their headings, marked once.
    const wording = diagram.group ? groupWording(t) : diagramWording(diagram.kind, t);
    const marksHeadings = !env.forExport && (diagram.group === undefined || diagram.group[0] === diagram.id);
    for (const index of marksHeadings ? diagram.unlinkedHeadings : []) {
      tokens[index].attrJoin('class', 'seqnotes-unlinked');
      const heading = tokens[index];
      const title = heading.attrGet('title');
      heading.attrSet('title', title ? `${wording.unlinkedHeadingTitle}\n${title}` : wording.unlinkedHeadingTitle);
      // Shown by the CSS (`content: attr(...)`).
      tokens[index].attrSet('data-seqnotes-mark', wording.unlinkedHeadingMark);
    }
    for (const row of diagram.rows) {
      if (row.target) {
        // Highlighted with the section of the heading linked to the same part (webview/linking.ts).
        tokens[row.index].attrSet('data-seqnotes-section', row.target);
        tokens[row.index].attrJoin('class', 'seqnotes-row');
      } else if (row.unlinked && !env.forExport) {
        const rows = rowWording(t);
        tokens[row.index].attrJoin('class', 'seqnotes-unlinked');
        tokens[row.cell].attrSet('title', rows.title);
        tokens[row.cell].attrSet('data-seqnotes-mark', rows.mark);
      }
    }
  }

  const renderSlice = (slice: Token[]): string => md.renderer.render(slice, md.options, env);
  const opens = new Map(details.ranges.map((range) => [range.start, range]));
  const closes = new Map(details.ranges.map((range) => [range.end, range]));
  const closed = new Set<DetailRange>();
  /**
   * Renders the tokens from `from` to `to` (a column, or what is between them), with the ranges of the detailed design in
   * them folded (or left out with `omitDetails`): a range never spans the columns (`columnBoundaries`).
   */
  const render = (from: number, to: number): string => {
    if (omitted) {
      // The ranges are whole blocks at the top level, so the blocks left are rendered as they are.
      return renderSlice(tokens.slice(from, to).filter((_, i) => !omitted.has(from + i)));
    }
    let html = '';
    let pos = from;
    for (let i = from; i < to; i++) {
      const close = closes.get(i);
      // Not that of a section that ends where `from` starts: it is closed with the column before.
      if (close && i > from) {
        closed.add(close);
        html += `${renderSlice(tokens.slice(pos, i))}</details>\n`;
        // The end marker, a comment, is left out.
        pos = close.explicit ? i + 1 : i;
      }
      const open = opens.get(i);
      if (open) {
        html += renderSlice(tokens.slice(pos, i)) + detailOpen(open, tokens, env, t);
        // So is the start marker.
        pos = i + 1;
      }
    }
    html += renderSlice(tokens.slice(pos, to));
    const close = closes.get(to);
    if (close && !close.explicit && !closed.has(close)) {
      closed.add(close);
      html += '</details>\n';
    }
    return html;
  };

  let html = '';
  if (warnings.length > 0 && !env.forExport) {
    // Lets the webview keep the panel hidden while the warnings stay the same, even if their lines move.
    const key = warnings.map((w) => w.message).join('\n');
    html += `<div class="seqnotes-warnings" data-seqnotes-key="${escapeHtml(key)}">`;
    for (const w of warnings) {
      // Not data-line: the warnings sit above the content, and the scroll sync expects data-line in document order.
      html += `<p data-seqnotes-jump="${w.line}">${escapeHtml(t('⚠ Line {0}: {1}', w.line + 1, w.message))}</p>`;
    }
    html += '</div>\n';
  }

  const ranges = numberRanges(diagrams, t);
  const rangeHtml = (diagram: DiagramInfo): string => {
    const range = ranges.get(diagram);
    return range === undefined ? '' : `<div class="seqnotes-number-range">${escapeHtml(range)}</div>`;
  };
  let pos = 0;
  for (const diagram of diagrams) {
    // A group is laid out with its first diagram.
    if (!diagram.paired || (diagram.group && diagram.group[0] !== diagram.id)) {
      continue;
    }
    html += render(pos, diagram.fenceIndex);
    const group = diagram.group?.map((id) => diagrams[id]) ?? [diagram];
    // A horizontal diagram is too wide to be put beside its overview.
    const stacked = group.some((d) => d.stacked);
    const heading = diagram.tabHeading;
    const tabHeading = heading ? ` data-seqnotes-tab-heading="${escapeHtml(heading)}"` : '';
    html += `<div class="seqnotes-pair${stacked ? ' seqnotes-pair-stacked' : ''}${group.length > 1 ? ' seqnotes-pair-tabs' : ''}" data-diagram="${diagram.id}"${tabHeading}>`;
    if (group.length > 1) {
      const labels = tabLabels(group, tokens, t);
      // The first tab is shown until the webview selects another one (webview/diagramTabs.ts).
      html += '<div class="seqnotes-seq-col"><div class="seqnotes-diagram-tabs" role="tablist">';
      html += labels
        .map((label, i) => `<button type="button" class="seqnotes-diagram-tab" role="tab" aria-selected="${i === 0}">${escapeHtml(label)}</button>`)
        .join('');
      html += '</div>';
      group.forEach((member, i) => {
        // Up to the next diagram: the blocks of a revision deleted after it (`renderDiff`), if any.
        const end = i + 1 < group.length ? group[i + 1].fenceIndex : member.fenceIndex + 1;
        const selected = i === 0 ? ' seqnotes-tab-selected' : '';
        html += `<div class="seqnotes-tab-panel${selected}" role="tabpanel" data-seqnotes-tab-label="${escapeHtml(labels[i])}">`;
        html += `${rangeHtml(member)}${render(member.fenceIndex, end)}</div>`;
      });
      html += '</div>';
    } else {
      html += `<div class="seqnotes-seq-col">${rangeHtml(diagram)}${render(diagram.fenceIndex, diagram.fenceIndex + 1)}</div>`;
    }
    html += `<div class="seqnotes-overview-col">${render(diagram.overviewStart, diagram.rangeEnd)}</div>`;
    html += '</div>\n';
    pos = diagram.rangeEnd;
  }
  html += render(pos, tokens.length);
  return { html, omitted };
}

/**
 * The labels of the tabs of the diagrams of a group: their titles, or else the names of their kinds, numbered when
 * several of them have the same label.
 */
function tabLabels(group: DiagramInfo[], tokens: Token[], t: Translate): string[] {
  const labels = group.map((d) => diagramTitle(tokens[d.fenceIndex].content, d.kind as MermaidKind) ?? diagramKindName(d.kind as MermaidKind, t));
  const repeated = new Set(labels.filter((label, i) => labels.indexOf(label) !== i));
  const used = new Set(labels.filter((label) => !repeated.has(label)));
  const next = new Map<string, number>();
  return labels.map((label) => {
    if (!repeated.has(label)) {
      return label;
    }
    // Not the label of another tab (`Flow 1` after `Flow`, `Flow`).
    let n = next.get(label) ?? 1;
    while (used.has(`${label} ${n}`)) {
      n++;
    }
    next.set(label, n + 1);
    used.add(`${label} ${n}`);
    return `${label} ${n}`;
  });
}

/**
 * The text showing the range of the `autonumber` numbers of each sequence diagram laid out with its overview, when the
 * document has a long sequence split into such diagrams: one of them continues the numbers of the one before (starts
 * with `autonumber <start>` above 1). Not for a diagram that numbers its arrows again in the middle, whose numbers are
 * not a range.
 */
function numberRanges(diagrams: DiagramInfo[], t: Translate): Map<DiagramInfo, string> {
  if (!diagrams.some((d) => d.numbers?.continues)) {
    return new Map();
  }
  const numbered = diagrams
    .filter((d) => d.numbers && !d.numbers.restarts)
    .map((d) => [d, d.messages.map((m) => m.number).filter((n) => n !== undefined)] as const)
    .filter(([, numbers]) => numbers.length > 0);
  return new Map(
    numbered.map(([d, numbers]) => {
      const first = numbers[0];
      const last = numbers[numbers.length - 1];
      return [d, first === last ? t('Number {0}', first) : t('Numbers {0}–{1}', first, last)];
    }),
  );
}

/**
 * The start of a folded range of the detailed design: a <details> (closed: the webview opens it with the setting
 * `mdDesignDoc.showDetails`), with the line of its start for the editor sync, and a summary with its text (by default, that of the
 * heading of its section) and size.
 */
function detailOpen(range: DetailRange, tokens: Token[], env: RenderEnv, t: Translate): string {
  let boundary = range.end;
  while (tokens[boundary]?.meta?.[RENDERED_HTML] === true) {
    boundary++;
  }
  const boundaryLine = tokens[boundary]?.map?.[0];
  const lastLine = boundaryLine === undefined ? range.endLine : Math.max(range.endLine, boundaryLine - (range.explicit ? 0 : 1));
  const lines = env.forExport ? '' : ` data-line="${range.line}" data-seqnotes-end-line="${lastLine}"`;
  const headingId = range.heading === undefined || env.forExport ? null : tokens[range.heading].attrGet('id');
  const section = headingId === null ? '' : ` data-seqnotes-detail-heading="${escapeHtml(String(headingId))}"`;
  const heading = range.heading === undefined ? '' : headingText(tokens[range.heading + 1]).trim();
  const label = range.label ?? (heading || t('Details'));
  const size = range.lines === 1 ? t('1 line') : t('{0} lines', range.lines);
  return `<details class="seqnotes-detail"${lines}${section}><summary><span class="seqnotes-detail-label">${escapeHtml(label)}</span><span class="seqnotes-detail-size">${escapeHtml(size)}</span></summary>\n`;
}
