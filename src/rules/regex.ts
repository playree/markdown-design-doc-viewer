/**
 * The regular expressions of the rules of a `.mdddrc.json`, matched with re2js (RE2 in JavaScript): in linear time
 * whatever the pattern, so that a rule cannot hang the editor, and synchronously in every host.
 */
import { RE2JS } from 're2js';

const WORD_CHAR = /[A-Za-z0-9_]/;

/** A pattern of the rules, compiled once when the rules are read. */
export interface RulePattern {
  /** The pattern as written. */
  source: string;
  /** The first match in `text`, if any. */
  find(text: string): string | undefined;
  /**
   * The matches in `text` not right after nor before a letter or digit of ASCII or `_`, in order: each is the first such
   * match after the end of the previous one, so that a match refused for what is around it hides none in it.
   */
  findDelimited(text: string): { index: number; text: string }[];
}

/** Compiles `source`, or tells why it cannot be: a syntax error, or what RE2 does not have (lookarounds, backreferences). */
export function compilePattern(source: string): RulePattern | { error: string } {
  let regex: RE2JS;
  try {
    regex = RE2JS.compile(source);
  } catch (e) {
    return { error: e instanceof Error ? e.message.replace(/^error parsing regexp: /, '') : String(e) };
  }
  // The boundaries are part of the search (group 1 is the match of the pattern), unless the pattern cannot be put in a
  // group (`\Q` without `\E`): then its matches are filtered.
  let delimited: RE2JS | undefined;
  try {
    delimited = RE2JS.compile(`(?:^|[^A-Za-z0-9_])(${source})(?:$|[^A-Za-z0-9_])`);
  } catch {
    delimited = undefined;
  }
  return {
    source,
    find: (text) => {
      const matcher = regex.matcher(text);
      return matcher.find() ? (matcher.group() ?? '') : undefined;
    },
    findDelimited: (text) => {
      const matches: { index: number; text: string }[] = [];
      const matcher = (delimited ?? regex).matcher(text);
      const group = delimited ? 1 : 0;
      // From the end of the match, not of the character after it that the search took: it can be before the next one.
      for (let from = 0; from <= text.length && matcher.find(from); ) {
        const index = matcher.start(group);
        const end = matcher.end(group);
        if (delimited || (!WORD_CHAR.test(text[index - 1] ?? '') && !WORD_CHAR.test(text[end] ?? ''))) {
          matches.push({ index, text: text.slice(index, end) });
          from = end > index ? end : index + 1;
        } else {
          // A match refused by the filter: the next one can start in it.
          from = index + 1;
        }
      }
      return matches;
    },
  };
}
