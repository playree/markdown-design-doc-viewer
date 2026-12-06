/**
 * The regular expressions of the rules of a `.mdddrc.json`, matched with re2js (RE2 in JavaScript): in linear time
 * whatever the pattern, so that a rule cannot hang the editor, and synchronously in every host.
 */
import { RE2JS } from 're2js';

/** A pattern of the rules, compiled once when the rules are read. */
export interface RulePattern {
  /** The pattern as written. */
  source: string;
  /** The first match in `text`, if any. */
  find(text: string): string | undefined;
  /** The matches in `text` that do not overlap, in order, each searched for from the end of the previous one. */
  findAll(text: string): { index: number; text: string }[];
}

/** Compiles `source`, or tells why it cannot be: a syntax error, or what RE2 does not have (lookarounds, backreferences). */
export function compilePattern(source: string): RulePattern | { error: string } {
  let regex: RE2JS;
  try {
    regex = RE2JS.compile(source);
  } catch (e) {
    return { error: e instanceof Error ? e.message.replace(/^error parsing regexp: /, '') : String(e) };
  }
  return {
    source,
    find: (text) => {
      const matcher = regex.matcher(text);
      return matcher.find() ? (matcher.group() ?? '') : undefined;
    },
    findAll: (text) => {
      const matches: { index: number; text: string }[] = [];
      const matcher = regex.matcher(text);
      while (matcher.find()) {
        const index = matcher.start();
        const end = matcher.end();
        matches.push({ index, text: text.slice(index, end) });
        // find() goes on from the end of the match, and past an empty one by itself.
      }
      return matches;
    },
  };
}
