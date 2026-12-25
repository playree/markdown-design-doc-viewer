/**
 * The footnotes of markdown-it-footnote, but for the rule that gathers them at the end of the document: the one of the
 * plugin makes the list of all the tokens again for each footnote, which takes seconds for a document with thousands of them.
 */
import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import footnote from 'markdown-it-footnote';

/** What the other rules of the plugin find: a reference (`[^1]`) has its label and count, an inline footnote (`^[note]`) its text. */
interface Footnote {
  label?: string;
  count?: number;
  content?: string;
  tokens?: Token[];
}

/** `footnote_tail` of the plugin, which gives the same tokens. */
function gatherFootnotes(state: StateCore): void {
  const found = (state.env as { footnotes?: { list?: Footnote[] } }).footnotes;
  if (!found) {
    return;
  }
  /** The tokens of the definitions, by label, taken out of the document. */
  const definitions = new Map<string, Token[]>();
  const tokens: Token[] = [];
  let label = '';
  let definition: Token[] | undefined;
  for (const token of state.tokens) {
    if (token.type === 'footnote_reference_open') {
      label = (token.meta as { label: string }).label;
      definition = [];
    } else if (token.type === 'footnote_reference_close') {
      // As in the plugin, a definition with another one in it is lost: its end is taken as one more of the other.
      definitions.set(label, definition ?? definitions.get(label) ?? []);
      definition = undefined;
    } else {
      (definition ?? tokens).push(token);
    }
  }
  state.tokens = tokens;
  if (!found.list) {
    return;
  }

  const add = (type: string, tag: string, nesting: -1 | 0 | 1, values: Partial<Token> = {}): void => {
    tokens.push(Object.assign(new state.Token(type, tag, nesting), values));
  };
  add('footnote_block_open', '', 1);
  found.list.forEach((note, id) => {
    add('footnote_open', '', 1, { meta: { id, label: note.label } });
    if (note.tokens) {
      add('paragraph_open', 'p', 1, { block: true });
      add('inline', '', 0, { children: note.tokens, content: note.content });
      add('paragraph_close', 'p', -1, { block: true });
    } else {
      for (const token of definitions.get(note.label ?? '') ?? []) {
        tokens.push(token);
      }
    }
    // The links back to the references are at the end of the last paragraph.
    const lastParagraph = tokens[tokens.length - 1].type === 'paragraph_close' ? tokens.pop() : undefined;
    // The count of an inline footnote is not a number when it has a reference (the plugin gives both the same id).
    const count = note.count !== undefined && note.count > 0 ? note.count : 1;
    for (let subId = 0; subId < count; subId++) {
      add('footnote_anchor', '', 0, { meta: { id, subId, label: note.label } });
    }
    if (lastParagraph) {
      tokens.push(lastParagraph);
    }
    add('footnote_close', '', -1);
  });
  add('footnote_block_close', '', -1);
}

export function footnotes(md: MarkdownIt): void {
  md.use(footnote);
  md.core.ruler.at('footnote_tail', gatherFootnotes);
}
