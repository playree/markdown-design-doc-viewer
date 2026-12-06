/**
 * The vocabulary of the rules of a `.mdddrc.json` (`vocabulary.terms`): the names to write, and their aliases found in a
 * text, for the diagnostics (src/rules/check.ts) and the quick fixes that replace them (src/authoring/vocabularyFixes.ts).
 */
import { normalizeLabel } from '../diagrams/sequence';
import type { RuleSet } from './config';

export interface Vocabulary {
  /** The names of the terms. */
  names: Set<string>;
  /** The name of each alias. */
  nameOf: Map<string, string>;
  /** The aliases, the longest first. */
  aliases: string[];
  /** The name of each name and alias as a label (`normalizeLabel`), to compare with the names of the participants. */
  nameOfLabel: Map<string, string>;
}

/** An alias found in a text, at [start, end). */
export interface AliasOccurrence {
  start: number;
  end: number;
  alias: string;
  name: string;
}

/** The vocabulary of the applied, validated rule sets; undefined when they have no terms. */
export function vocabularyOf(sets: readonly RuleSet[]): Vocabulary | undefined {
  const terms = sets.flatMap((set) => set.vocabulary?.terms ?? []);
  if (terms.length === 0) {
    return undefined;
  }
  const names = new Set(terms.map((term) => term.name));
  const nameOf = new Map<string, string>();
  for (const { name, aliases } of terms) {
    for (const alias of aliases) {
      nameOf.set(alias, name);
    }
  }
  const aliases = [...nameOf.keys()].sort((a, b) => b.length - a.length);
  const nameOfLabel = new Map<string, string>();
  for (const [text, name] of [...nameOf, ...[...names].map((n) => [n, n] as const)]) {
    nameOfLabel.set(normalizeLabel(text), name);
  }
  return { names, nameOf, aliases, nameOfLabel };
}

/**
 * The term of the name of a participant (normalized by `normalizeLabel`): `name` when it is one of the names, the name of
 * the alias it is, or undefined.
 */
export function termOfLabel(label: string, vocabulary: Vocabulary): { name: string; isName: boolean } | undefined {
  const name = vocabulary.nameOfLabel.get(label);
  return name === undefined ? undefined : { name, isName: normalizeLabel(name) === label };
}

const WORD_CHAR = /[A-Za-z0-9_]/;

/**
 * All the places of `search` in `text`, overlapping or not. A search that starts (ends) with a letter or digit of ASCII is
 * not found right after (before) another one, so that `User` is not found in `Username`; it is in `注文User`.
 */
function* placesOf(text: string, search: string): Generator<number> {
  const before = WORD_CHAR.test(search[0]);
  const after = WORD_CHAR.test(search[search.length - 1]);
  for (let i = text.indexOf(search); i >= 0; i = text.indexOf(search, i + 1)) {
    const end = i + search.length;
    if (!(before && i > 0 && WORD_CHAR.test(text[i - 1])) && !(after && end < text.length && WORD_CHAR.test(text[end]))) {
      yield i;
    }
  }
}

/**
 * `text` as `normalizeLabel` makes it (a `<br>` and a run of whitespace a space, `#59;` its character, trimmed), with the
 * range of `text` that each of its characters comes from.
 */
function labelWithSources(text: string): { label: string; starts: number[]; ends: number[] } {
  let label = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (const m of text.matchAll(/<br\s*\/?>|#(\d+);|\s+|[\s\S]/giu)) {
    const char = m[1] !== undefined ? String.fromCharCode(Number(m[1])) : m[0];
    const space = /^\s/.test(char) || m[0].startsWith('<');
    const end = m.index + m[0].length;
    if (space && label.endsWith(' ')) {
      ends[ends.length - 1] = end;
      continue;
    }
    const chars = space ? ' ' : char;
    label += chars;
    for (let i = 0; i < chars.length; i++) {
      starts.push(m.index);
      ends.push(end);
    }
  }
  const lead = label.length - label.trimStart().length;
  const kept = label.trim().length;
  return { label: label.trim(), starts: starts.slice(lead, lead + kept), ends: ends.slice(lead, lead + kept) };
}

/**
 * The aliases written in `text`, in order: not where they are part of a name (`在庫` in `在庫システム`, also when the
 * name is written as a label, as `在庫<br>システム`) or of an English word, the longest first where they overlap. An alias
 * that contains a whole name (`旧注文API` of `注文API`) is found.
 */
export function aliasOccurrences(text: string, vocabulary: Vocabulary): AliasOccurrence[] {
  // The names, found in the text as a label, as ranges of the text.
  const { label, starts, ends } = labelWithSources(text);
  const names: [number, number][] = [];
  for (const name of new Set([...vocabulary.names].map(normalizeLabel))) {
    for (const start of name === '' ? [] : placesOf(label, name)) {
      names.push([starts[start], ends[start + name.length - 1]]);
    }
  }
  const taken = new Array<boolean>(text.length).fill(false);
  const found: AliasOccurrence[] = [];
  for (const alias of vocabulary.aliases) {
    for (const start of placesOf(text, alias)) {
      const end = start + alias.length;
      // Not in a name, nor in a part of one: an alias may contain a name as a whole.
      const inName = names.some(([a, b]) => a < end && start < b && !(start <= a && b <= end));
      if (!inName && !taken.slice(start, end).some(Boolean)) {
        taken.fill(true, start, end);
        found.push({ start, end, alias, name: vocabulary.nameOf.get(alias)! });
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** `text` with the aliases of `alias` (as found by `aliasOccurrences`) replaced by its name. */
export function replaceAlias(text: string, vocabulary: Vocabulary, alias: string): string {
  let result = '';
  let last = 0;
  for (const occurrence of aliasOccurrences(text, vocabulary).filter((o) => o.alias === alias)) {
    result += text.slice(last, occurrence.start) + occurrence.name;
    last = occurrence.end;
  }
  return result + text.slice(last);
}
