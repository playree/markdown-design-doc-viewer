/**
 * Minimal parser for mermaid flowcharts (`graph` / `flowchart`).
 * Only extracts what the preview needs: the nodes with their labels and source lines, the direction
 * of the chart, any `%% @ref <heading>` directive attached to a node and the `%% @link-headings` marker.
 * Edges, subgraphs and styles are skipped.
 */
import { headerLine, readNodes, type DiagramNode, type NodeRef, type ParsedNodeDiagram } from './diagramNodes';
import { skipFrontmatter } from './sequence';

export type FlowchartNode = DiagramNode;

export type ParsedFlowchart = ParsedNodeDiagram;

const HEADER_RE = /^\s*(?:flowchart-elk|graph|flowchart)\b(?:\s*(TB|TD|BT|RL|LR)\b|\s*([<>^]|v\b))?\s*;?/;

// A keyword must be followed by whitespace or the line end, so that nodes named e.g. `classA` are still read.
const NON_NODE_KEYWORDS = /^\s*(style|linkStyle|classDef|class|click|subgraph|end|direction|accTitle|accDescr)(?=[\s:{]|$)/;

const SUBGRAPH_RE = /^\s*subgraph\s+([^\s[]+)/;

// Characters of a node id as mermaid's lexer reads them; `-` only when it does not start a link.
const ID_RE = /^(?:[^\s[\](){}<>|&;:"@,~=-]|-(?![->.]))+/u;

// Longest openers first, so that e.g. `((` is not read as `(`.
const SHAPES: [string, string[]][] = [
  ['(((', [')))']],
  ['((', ['))']],
  ['([', ['])']],
  ['[[', [']]']],
  ['[(', [')]']],
  ['{{', ['}}']],
  ['[/', ['/]', '\\]']],
  ['[\\', ['\\]', '/]']],
  ['(-', ['-)']],
  ['[', [']']],
  ['(', [')']],
  ['{', ['}']],
  ['>', [']']],
];

// The patterns of the links are sticky: they are read at a position of the line.
// Links, with edge text in pipes (`-->|yes|`). An edge id may precede them (`e1@-->`, `edgeIds`).
const LINK_RE = /(?:[xo<]?--+[-xo>]|[xo<]?==+[=xo>]|[xo<]?-?\.+-[xo>]?|~~~+)\s*(?:\|(?:"[^"]*"|[^|"])*\|\s*)?/y;
// Links with the edge text inside them: `-- text -->`, `== text ==>`, `-. text .->`.
const TEXT_LINK_RES = [
  /[xo<]?--(?![-xo>]).*?--+[-xo>]\s*/y,
  /[xo<]?==(?![=xo>]).*?==+[=xo>]\s*/y,
  // Up to the last dot: `\.+-` would read a run of dots again from each of them.
  /[xo<]?-\..*?\.-[xo>]?\s*/y,
];

const SHAPE_DATA_LABEL_RE = /\blabel\s*:\s*(?:"([^"]*)"|'([^']*)'|([^,}\n]*))/;

/** Strips the quotes of a `"text"`, and of a markdown string `` "`text`" `` with its bold and italic marks. */
function unquote(text: string): string {
  let s = text.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1);
  }
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) {
    s = s
      .slice(1, -1)
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/(\*|_)(.+?)\1/g, '$2');
  }
  return s.trim();
}

/** Reads a node (`id`, `id[label]`, `id@{ label: ... }`, with `:::class`) at the start of `s`. */
function readNode(s: string): { node: NodeRef; length: number } | undefined {
  const id = ID_RE.exec(s);
  if (!id) {
    return undefined;
  }
  let pos = id[0].length;
  let label: string | undefined;

  if (s.startsWith('@{', pos)) {
    const end = s.indexOf('}', pos);
    if (end < 0) {
      return undefined;
    }
    const data = SHAPE_DATA_LABEL_RE.exec(s.slice(pos + 2, end));
    if (data) {
      label = unquote(data[1] ?? data[2] ?? data[3] ?? '');
    }
    pos = end + 1;
  } else {
    const shape = SHAPES.find(([open]) => s.startsWith(open, pos));
    if (shape) {
      const [open, closers] = shape;
      let start = pos + open.length;
      // A quoted label may contain the closing brackets.
      const quoted = /^\s*"/.exec(s.slice(start));
      if (quoted) {
        const close = s.indexOf('"', start + quoted[0].length);
        if (close < 0) {
          return undefined;
        }
        start = close + 1;
      }
      const ends = closers.map((closer) => s.indexOf(closer, start)).filter((i) => i >= 0);
      if (ends.length === 0) {
        return undefined;
      }
      const end = Math.min(...ends);
      label = unquote(s.slice(pos + open.length, end));
      pos = end + closers.find((closer) => s.startsWith(closer, end))!.length;
    }
  }

  const className = /^:::[^\s&;]+/.exec(s.slice(pos));
  if (className) {
    pos += className[0].length;
  }
  return { node: { id: id[0], label }, length: pos };
}

/** The end of the match of a sticky `re` at `pos`. */
function endOfMatch(re: RegExp, line: string, pos: number): number | undefined {
  re.lastIndex = pos;
  return re.test(line) ? re.lastIndex : undefined;
}

/**
 * Finds the end of the edge id (`e1@`) at a position of `line`: after the last `@` right before a link, among the characters
 * up to a space or a quote. It is the same for all the positions of such a run, so each run is only read once.
 */
function edgeIds(line: string): (pos: number) => number | undefined {
  let runEnd = -1;
  /** The position of that `@` in the run, -1 without one. */
  let at = -1;
  return (pos) => {
    if (pos >= runEnd) {
      runEnd = endOfMatch(/[^\s"]*/y, line, pos)!;
      const run = line.slice(pos, runEnd);
      let index = run.lastIndexOf('@');
      while (index > 0 && endOfMatch(LINK_RE, line, pos + index + 1) === undefined) {
        index = run.lastIndexOf('@', index - 1);
      }
      at = index > 0 ? pos + index : -1;
    }
    // An id has at least one character.
    return at > pos ? at + 1 : undefined;
  };
}

/** The end of the link at `pos`. */
function readLink(line: string, pos: number, edgeIdEnd: (pos: number) => number | undefined): number | undefined {
  const link = endOfMatch(LINK_RE, line, edgeIdEnd(pos) ?? pos);
  if (link !== undefined) {
    return link;
  }
  for (const re of TEXT_LINK_RES) {
    const end = endOfMatch(re, line, pos);
    if (end !== undefined) {
      return end;
    }
  }
  return undefined;
}

/** The nodes of a statement line like `A[label] --> B & C`. Stops at the first part it cannot read. */
function readStatements(line: string): NodeRef[] {
  const nodes: NodeRef[] = [];
  const edgeIdEnd = edgeIds(line);
  const skipSpaces = (from: number): number => endOfMatch(/\s*/y, line, from)!;
  let expectNode = true;
  for (let pos = skipSpaces(0); pos < line.length; pos = skipSpaces(pos)) {
    if (line[pos] === ';') {
      pos++;
      expectNode = true;
    } else if (expectNode) {
      const read = readNode(line.slice(pos));
      if (!read) {
        break;
      }
      nodes.push(read.node);
      pos = skipSpaces(pos + read.length);
      if (line[pos] === '&') {
        pos++;
      } else {
        expectNode = false;
      }
    } else {
      const end = readLink(line, pos, edgeIdEnd);
      if (end === undefined) {
        break;
      }
      pos = end;
      expectNode = true;
    }
  }
  return nodes;
}

export function isFlowchart(source: string): boolean {
  const lines = source.split(/\r?\n/);
  return headerLine(lines, skipFrontmatter(lines), HEADER_RE) !== undefined;
}

/**
 * @param source  fence content (without the ``` lines)
 * @param firstLine  0-based document line of the first content line
 */
export function parseFlowchart(source: string, firstLine: number): ParsedFlowchart {
  const lines = source.split(/\r?\n/);
  const start = skipFrontmatter(lines);
  const head = headerLine(lines, start, HEADER_RE);
  const direction = head?.match[1] ?? head?.match[2];
  const horizontal = direction === 'LR' || direction === 'RL' || direction === '<' || direction === '>';

  const subgraphs = new Set<string>();
  const statement = (raw: string, i: number): NodeRef[] => {
    const subgraph = SUBGRAPH_RE.exec(raw);
    if (subgraph) {
      subgraphs.add(subgraph[1]);
    }
    if (NON_NODE_KEYWORDS.test(raw)) {
      return [];
    }
    return readStatements(i === head?.index ? raw.slice(head.match[0].length) : raw);
  };
  return { ...readNodes(lines, start, firstLine, { firstWins: false, idIsLabel: false }, { statement, excluded: subgraphs }), horizontal };
}
