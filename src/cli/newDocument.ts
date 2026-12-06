/**
 * `md-design-doc new`: writes a new design document from a schema of the rules config (src/rules/template.ts), without
 * overwriting a file.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { UsageError, type NewOptions } from './cliOptions';
import { RulesConfigFiles } from './rulesConfigFiles';
import { formatMessage } from '../shared/l10n';
import { RULES_CONFIG_FILE } from '../rules/config';
import { chooseSchema, generateTemplate, type TemplateWarning } from '../rules/template';

export interface NewDocument {
  /** The rules followed, as shown in the messages. */
  config: string;
  /** The schema followed, if any. */
  schema?: string;
  warnings: TemplateWarning[];
}

/** The nearest folder of `path` (itself or above it) that exists. */
function existingFolder(path: string): string {
  let folder = path;
  while (!existsSync(folder) && dirname(folder) !== folder) {
    folder = dirname(folder);
  }
  return folder;
}

/**
 * Writes the template of `options.file`. Throws a `UsageError` for a schema that is not in the rules (or none chosen
 * among several), and an `Error` when the file exists, or the rules are not found or have errors.
 */
export function writeNewDocument(options: NewOptions, cwd = process.cwd()): NewDocument {
  if (existsSync(options.file)) {
    throw new Error(`The file exists, and is not overwritten: ${options.file}`);
  }
  const configs = new RulesConfigFiles(options.root, options.config, cwd);
  // The folder of the file may not exist yet: its rules are those of the nearest folder above it that does.
  const config = configs.configOf(join(existingFolder(dirname(options.file)), basename(options.file)));
  if (!config) {
    throw new Error(`No ${RULES_CONFIG_FILE} was found from the folder of the file up to --root: give the rules with --config.`);
  }
  if (config.errors.length > 0) {
    throw new Error(config.errors.map((error) => formatMessage('Rules config "{0}": {1}', config.name, error(formatMessage))).join('\n'));
  }
  const choice = chooseSchema(config, options.schema);
  if ('error' in choice) {
    const names = choice.names.map((name) => JSON.stringify(name)).join(', ');
    throw new UsageError(
      choice.error === 'unknown' ? `No schema "${options.schema}" in ${config.name}. Its schemas: ${names}.` : `Choose the schema with --schema: ${names}.`,
    );
  }
  const { schema } = choice;
  const { text, warnings } = generateTemplate(config, schema, basename(options.file, extname(options.file)));
  mkdirSync(dirname(options.file), { recursive: true });
  try {
    // Not over a file made since it was looked for.
    writeFileSync(options.file, text, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`The file exists, and is not overwritten: ${options.file}`);
    }
    throw error;
  }
  return { config: config.name, schema: schema?.name, warnings };
}
