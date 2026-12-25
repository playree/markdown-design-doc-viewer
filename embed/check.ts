/**
 * Checks a design document without showing it: the warnings the viewer shows above it, for a server that stores the
 * documents, for instance.
 *
 *   import { checkDesignDoc } from 'markdown-design-doc-viewer-embed/check';
 *   const warnings = checkDesignDoc(markdown).filter((issue) => issue.severity === 'warning');
 *
 * A module of its own, which uses neither the document nor mermaid: it must not import the viewer (./viewer), which
 * does.
 */
import { collectIssues } from '../src/authoring/issues';
import { createMarkdown } from '../src/markdown/render';
import { parseRulesConfig, RULES_CONFIG_FILE } from '../src/rules/config';
import { translator } from './translator';

export interface CheckOptions {
  /** The language of the messages. `en` by default, whatever the environment. */
  lang?: 'en' | 'ja';
  /** The rules the document is checked with: those of a `.mdddrc.json`, as its object or its JSON text. None by default. */
  config?: object | string;
}

/** A problem of a design document (`checkDesignDoc`). */
export interface DesignDocIssue {
  /** Its line (0-based) in the Markdown. */
  line: number;
  message: string;
  /**
   * `warning`: shown above the document by the viewer. `info`: the others, such as the arrows and headings without a
   * link, which the viewer marks where they are.
   */
  severity: 'warning' | 'info';
  /** The rule of `config` it breaks, which the viewer shows after the message (`[heading.order]`), or `config` for an error of the rules themselves. */
  rule?: string;
}

const md = createMarkdown();

/**
 * The problems of the design document `markdown`, sorted by line. The files it refers to are not read: the parts of its
 * wireframes and the processes of its source ledgers are not checked.
 */
export function checkDesignDoc(markdown: string, options: CheckOptions = {}): DesignDocIssue[] {
  const { lang = 'en', config } = options;
  const rules = config === undefined ? undefined : parseRulesConfig(config, RULES_CONFIG_FILE);
  return collectIssues(md, markdown, translator(lang), undefined, rules).map(({ line, message, severity, rule }) => ({
    line,
    message,
    severity,
    ...(rule === undefined ? {} : { rule }),
  }));
}
