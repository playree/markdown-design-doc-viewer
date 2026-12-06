/**
 * Quick fixes for the aliases of the vocabulary of a `.mdddrc.json` (`vocabulary.alias`): replace an alias by its name in
 * the label of an arrow or in a heading. Arrows and headings are linked by their texts, so a fix also replaces it in what
 * is linked by the same text (the heading of the arrow, the other arrows of the heading, the `%% @ref`s to it) and
 * rewrites the `#fragment` links to the heading; it is not offered when the links would change.
 */
import type { Env, MarkdownIt, Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import { headingText, linkDiagrams, type DiagramInfo, type LinkedMessage } from '../markdown/linker';
import type { RenderEnv } from '../markdown/render';
import type { WireframeFiles } from '../markdown/wireframe';
import { appliedRuleSets, type RulesConfig } from '../rules/config';
import { aliasOccurrences, replaceAlias, vocabularyOf, type Vocabulary } from '../rules/vocabulary';
import type { QuickFix, TextEdit } from './authoring';
import { applyEdits, fragmentLinksOf, linkEditsFor, type FragmentLinks } from './fragmentLinks';

/** A fix of an alias, with the alias it replaces (named by the messages of its problems). */
export interface AliasFix extends QuickFix {
  alias: string;
}

/** A text of the source to replace the alias in: the label of an arrow, a heading or the value of a `%% @ref`. */
interface Site {
  line: number;
  /** The character of the line where `text` starts. */
  start: number;
  text: string;
}

const REF_VALUE_RE = /%%\s*@ref(?:-pair)?\s+(.+?)\s*$/;

/** The label of an arrow of a sequence diagram in the source, if it is found there as parsed. */
function labelSite(lines: string[], message: LinkedMessage): Site | undefined {
  if (message.textFromLineEnd === undefined) {
    return undefined;
  }
  const line = lines[message.line] ?? '';
  const start = line.length - message.textFromLineEnd;
  return start >= 0 && line.slice(start, start + message.text.length) === message.text ? { line: message.line, start, text: message.text } : undefined;
}

/** The text of a heading of one line in the source, after its `#`s (an ATX heading) or as it is (a setext one). */
function headingSite(lines: string[], tokens: Token[], index: number): Site | undefined {
  const open = tokens[index];
  const content = tokens[index + 1]?.content ?? '';
  const line = open.map?.[0];
  if (line === undefined || content === '' || content.includes('\n')) {
    return undefined;
  }
  const source = lines[line] ?? '';
  const start = source.indexOf(content, open.markup.startsWith('#') ? source.indexOf('#') + open.markup.length : 0);
  return start < 0 ? undefined : { line, start, text: content };
}

/** The edits at source offsets where a heading's alias is rendered as text. */
function headingEdits(md: MarkdownIt, site: Site, inline: Token, references: Env['references'], vocabulary: Vocabulary, alias: string): TextEdit[] {
  const text = headingText(inline);
  if (text === site.text) {
    return siteEdits(site, vocabulary, alias);
  }
  let marker = '\uE000';
  while (site.text.includes(marker) || text.includes(marker)) {
    marker += '\uE000';
  }
  const marked = new Set(aliasOccurrences(text, vocabulary)
    .filter((occurrence) => occurrence.alias === alias)
    .map(({ start, end }) => text.slice(0, start) + marker + text.slice(end)));
  return siteEdits(site, vocabulary, alias, (start, end) => {
    // Mark one source occurrence at a time. A link destination or HTML attribute does not put the marker in the text.
    const probe = site.text.slice(0, start) + marker + site.text.slice(end);
    return marked.has(headingText(md.parseInline(probe, { references })[0]));
  });
}

function siteEdits(site: Site, vocabulary: Vocabulary, alias: string, matches?: (start: number, end: number) => boolean): TextEdit[] {
  return aliasOccurrences(site.text, vocabulary)
    .filter((occurrence) => occurrence.alias === alias && (!matches || matches(occurrence.start, occurrence.end)))
    .map(({ start, end, name }) => ({ start: { line: site.line, character: site.start + start }, end: { line: site.line, character: site.start + end }, text: name }));
}

/** Inline links, images and HTML to preserve before the fragment rewrites. */
function headingMarkup(inline: Token | undefined): string {
  return JSON.stringify(inline?.children
    ?.filter((token) => token.type === 'link_open' || token.type === 'image' || token.type === 'html_inline')
    .map(({ type, attrs, content }) => [type, attrs, content]));
}

/** The value of a `%% @ref` / `%% @ref-pair` on `line`. */
function refSite(lines: string[], line: number): Site | undefined {
  const source = lines[line] ?? '';
  const match = REF_VALUE_RE.exec(source);
  if (!match) {
    return undefined;
  }
  const end = source.trimEnd().length;
  return { line, start: end - match[1].length, text: match[1] };
}

/** The token index of the heading with the id `id`. */
const headingIndex = (tokens: Token[], id: string): number => tokens.findIndex((token) => token.type === 'heading_open' && token.attrGet('id') === id);

/** What the links of the document are, compared by the lines of the headings (whose ids may change with their texts). */
function linksOf(tokens: Token[], diagrams: DiagramInfo[]): string {
  const targetOf = (id: string | undefined): number | string | undefined => id === undefined ? undefined : tokens[headingIndex(tokens, id)]?.map?.[0] ?? id;
  return JSON.stringify(
    diagrams.map((diagram) => ({
      items: diagram.messages.map((m) => [targetOf(m.target), m.unlinked === true]),
      unlinked: diagram.unlinkedHeadings.map((index) => tokens[index].map?.[0]),
      rows: diagram.rows.map((row) => [targetOf(row.target), row.unlinked === true]),
    })),
  );
}

/** The fix that replaces `alias` written on `line`, with what is linked by the same text, if the links can be kept. */
function aliasFix(
  md: MarkdownIt,
  lines: string[],
  tokens: Token[],
  env: RenderEnv,
  diagrams: DiagramInfo[],
  warnings: number,
  vocabulary: Vocabulary,
  line: number,
  alias: string,
  links: () => FragmentLinks,
  t: Translate,
): AliasFix | undefined {
  const has = (text: string): boolean => aliasOccurrences(text, vocabulary).some((o) => o.alias === alias);
  const messages = diagrams.flatMap((d) => d.messages);
  const origins = messages.filter((m) => m.textFromLineEnd !== undefined && m.line === line && has(m.text));
  const headings = new Set<number>();
  const heading = tokens.findIndex((token) => token.type === 'heading_open' && token.map?.[0] === line);
  if (heading >= 0 && has(headingText(tokens[heading + 1]))) {
    headings.add(heading);
  }
  const labels = new Set(origins);
  for (const message of origins) {
    // An arrow linked by its label: its heading has the same text. One linked by `%% @ref` keeps it.
    const index = message.target !== undefined && message.ref === undefined ? headingIndex(tokens, message.target) : -1;
    if (index >= 0) {
      headings.add(index);
    }
  }
  const refLines = new Set<number>();
  for (const index of headings) {
    const id = tokens[index].attrGet('id');
    for (const message of messages.filter((m) => id !== null && m.target === id)) {
      if (message.refLine !== undefined) {
        refLines.add(message.refLine);
      } else if (message.ref === undefined && message.textFromLineEnd !== undefined) {
        labels.add(message);
      }
    }
  }
  if (labels.size === 0 && headings.size === 0) {
    return undefined;
  }

  const edits: TextEdit[] = [];
  for (const site of [...[...labels].map((m) => labelSite(lines, m)), ...[...refLines].map((l) => refSite(lines, l))]) {
    if (!site) {
      return undefined;
    }
    edits.push(...siteEdits(site, vocabulary, alias));
  }
  for (const index of headings) {
    const site = headingSite(lines, tokens, index);
    if (!site) {
      return undefined;
    }
    edits.push(...headingEdits(md, site, tokens[index + 1], env.references, vocabulary, alias));
  }
  const main = edits.find((edit) => edit.start.line === line);
  if (!main) {
    return undefined;
  }

  // The same links after the edits, and the texts replaced as expected (not in the Markdown of a heading only).
  const edited = md.parse(applyEdits(lines, edits), { wireframes: env.wireframes });
  const after = linkDiagrams(edited, t);
  if (after.warnings.length !== warnings || linksOf(edited, after.diagrams) !== linksOf(tokens, diagrams)) {
    return undefined;
  }
  const textAfter = (message: LinkedMessage): string | undefined =>
    after.diagrams.find((d) => d.id === diagrams.find((b) => b.messages.includes(message))?.id)?.messages[message.index]?.text;
  if ([...labels].some((m) => textAfter(m) !== replaceAlias(m.text, vocabulary, alias))) {
    return undefined;
  }
  if ([...headings].some((index) => {
    const original = tokens[index + 1];
    const replacement = edited[index + 1];
    return headingText(replacement) !== replaceAlias(headingText(original), vocabulary, alias) || headingMarkup(replacement) !== headingMarkup(original);
  })) {
    return undefined;
  }
  const linkEdits = linkEditsFor(md, lines, links(), edits);
  if (!linkEdits) {
    return undefined;
  }
  const others = edits.filter((edit) => edit !== main);
  const fixedLines = [...new Set(others.map((edit) => edit.start.line))].filter((other) => other !== line).sort((a, b) => a - b);
  return {
    alias,
    title: t('Replace "{0}" with "{1}"', alias, vocabulary.nameOf.get(alias)!),
    edit: main,
    ...(others.length + linkEdits.length > 0 ? { otherEdits: [...others, ...linkEdits] } : {}),
    ...(fixedLines.length > 0 ? { fixedLines } : {}),
  };
}

/**
 * The fixes of the aliases reported on `lines` (`vocabulary.alias`) by the `rules` of the document: one for each alias of
 * a line, replacing it in the labels of the arrows and the heading of the line and in what is linked to them by the same
 * text, so that the links are kept.
 */
export function vocabularyFixesByLine(md: MarkdownIt, source: string, lines: number[], rules: RulesConfig | undefined, t: Translate = formatMessage, wireframes?: WireframeFiles): Map<number, AliasFix[]> {
  const fixes = new Map<number, AliasFix[]>();
  if (!rules) {
    return fixes;
  }
  const sourceLines = source.split(/\r?\n/);
  const referenceDefinitionLines: [number, number][] = [];
  const env: RenderEnv = { referenceDefinitionLines, wireframes };
  const tokens = md.parse(source, env);
  const vocabulary = vocabularyOf(appliedRuleSets(rules, tokens).sets);
  if (!vocabulary) {
    return fixes;
  }
  const { diagrams, warnings } = linkDiagrams(tokens, t);
  let links: FragmentLinks | undefined;
  const fragmentLinks = (): FragmentLinks => (links ??= fragmentLinksOf(md, sourceLines, tokens, referenceDefinitionLines));
  for (const line of new Set(lines)) {
    // The aliases of the line, in its arrows and its heading.
    const texts = [
      ...diagrams.flatMap((d) => d.messages.filter((m) => m.line === line && m.textFromLineEnd !== undefined).map((m) => m.text)),
      ...tokens.flatMap((token, i) => (token.type === 'heading_open' && token.map?.[0] === line ? [headingText(tokens[i + 1])] : [])),
    ];
    const aliases = new Set(texts.flatMap((text) => aliasOccurrences(text, vocabulary).map((o) => o.alias)));
    const found = [...aliases].flatMap((alias) => aliasFix(md, sourceLines, tokens, env, diagrams, warnings.length, vocabulary, line, alias, fragmentLinks, t) ?? []);
    if (found.length > 0) {
      fixes.set(line, found);
    }
  }
  return fixes;
}
