export interface SourceProcess {
  id: string;
  description: string[];
  /** Zero-based line in the ledger. */
  line: number;
}

export interface SourceLedger {
  /** The resolved identity of the ledger, used to group CLI results. */
  key: string;
  processes: Map<string, SourceProcess>;
}

type TraceSourceFile = SourceLedger | { invalidLine: number } | undefined;

export type TraceSourceFiles = ReadonlyMap<string, TraceSourceFile>;

export function traceSourceExtension(path: string): string | undefined {
  return /\.(tsv|csv)$/i.exec(path)?.[1].toLowerCase();
}

/** A file path relative to the Markdown document, using forward slashes and literal file names. */
export function isTraceSourcePath(path: string): boolean {
  return !path.startsWith('/') && !/[:\\\x00-\x1f\x7f]/.test(path) && traceSourceExtension(path) !== undefined;
}

/** CSV records occupy one physical line. Each field may be quoted, with doubled quotes inside. */
function csvFields(row: string): string[] | undefined {
  const field = /(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y;
  const fields: string[] = [];
  for (;;) {
    const match = field.exec(row);
    if (!match) {
      return undefined;
    }
    fields.push(match[1] === undefined ? match[2] : match[1].replace(/""/g, '"'));
    if (!match[3]) {
      return fields;
    }
  }
}

/** A duplicate or malformed row invalidates the whole ledger. */
export function parseTraceSource(path: string, text: string | undefined, key = path): TraceSourceFile {
  if (text === undefined) {
    return undefined;
  }
  const csv = traceSourceExtension(path) === 'csv';
  const processes = new Map<string, SourceProcess>();
  for (const [line, row] of text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).entries()) {
    // A delimiter with an empty first field is an invalid record, even if the rest of the fields are also empty.
    if (!row.trim() && !row.includes('\t')) {
      continue;
    }
    const fields = csv ? csvFields(row) : row.split('\t');
    const id = fields?.[0].trim();
    if (!fields || !id || row.includes('\0') || processes.has(id)) {
      return { invalidLine: line };
    }
    processes.set(id, { id, description: fields.slice(1).map((field) => field.trim()).filter(Boolean), line });
  }
  return { key, processes };
}

/** Hosts decide which files the document is allowed to read. */
export async function loadTraceSources(paths: string[], read: (path: string) => Promise<string | undefined>): Promise<TraceSourceFiles> {
  return new Map(await Promise.all(paths.map(async (path) => [
    path,
    parseTraceSource(path, await Promise.resolve().then(() => read(path)).catch(() => undefined)),
  ] as const)));
}
