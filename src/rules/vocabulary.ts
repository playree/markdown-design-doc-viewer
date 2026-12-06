/**
 * The vocabulary of the rules of a `.mdddrc.json` (`vocabulary.terms`): the names to write, and their aliases found in a
 * text, for the diagnostics (src/rules/check.ts) and the quick fixes that replace them (src/authoring/vocabularyFixes.ts).
 */
import type { RuleSet } from './config';

export interface Vocabulary {
  /** The names of the terms. */
  names: Set<string>;
  /** The name of each alias. */
  nameOf: Map<string, string>;
  /** The aliases, the longest first. */
  aliases: string[];
}

/** An alias found in a text, at [start, end). */
export interface AliasOccurrence {
  start: number;
  end: number;
  alias: string;
  name: string;
}

/** The vocabulary of the sets applied to a document, all their terms together; undefined when they have none. */
export function vocabularyOf(sets: readonly RuleSet[]): Vocabulary | undefined {
  const terms = sets.flatMap((set) => set.vocabulary?.terms ?? []);
  if (terms.length === 0) {
    return undefined;
  }
  const names = new Set(terms.map((term) => term.name));
  const nameOf = new Map<string, string>();
  for (const { name, aliases } of terms) {
    for (const alias of aliases) {
      // The config reports the aliases that are names, or of two terms: the first one is kept.
      if (!names.has(alias) && !nameOf.has(alias)) {
        nameOf.set(alias, name);
      }
    }
  }
  const aliases = [...nameOf.keys()].sort((a, b) => b.length - a.length);
  return { names, nameOf, aliases };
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
 * The aliases written in `text`, in order: not where they are part of a name (`在庫` in `在庫システム`) or of an English
 * word, the longest first where they overlap.
 */
export function aliasOccurrences(text: string, vocabulary: Vocabulary): AliasOccurrence[] {
  const taken = new Array<boolean>(text.length).fill(false);
  const take = (start: number, end: number): void => {
    taken.fill(true, start, end);
  };
  for (const name of vocabulary.names) {
    for (const start of placesOf(text, name)) {
      take(start, start + name.length);
    }
  }
  const found: AliasOccurrence[] = [];
  for (const alias of vocabulary.aliases) {
    for (const start of placesOf(text, alias)) {
      const end = start + alias.length;
      if (!taken.slice(start, end).some(Boolean)) {
        take(start, end);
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
