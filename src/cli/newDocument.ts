/**
 * `md-design-doc new`: writes a new design document from a schema of the rules config (src/rules/template.ts), without
 * overwriting a file.
 */
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { UsageError, type NewOptions } from './cliOptions';
import { RulesConfigFiles } from './rulesConfigFiles';
import { formatMessage } from '../shared/l10n';
import { RULES_CONFIG_FILE } from '../rules/config';
import { isInside } from '../rules/configSearch';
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
 * The path whose rules are those of `file`: itself, or when its folder does not exist yet, the same name in the nearest
 * folder above it that does, when its folder is in `root` (outside it, only its own folder would be searched: none).
 */
function searchPath(file: string, root: string): string {
  const folder = dirname(file);
  const existing = existingFolder(folder);
  if (existing === folder) {
    return file;
  }
  try {
    const real = join(realpathSync(existing), relative(existing, folder));
    return isInside(real, realpathSync(root)) ? join(existing, basename(file)) : file;
  } catch {
    return file;
  }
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
  const config = configs.configOf(searchPath(options.file, options.root));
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
      choice.error === 'ambiguous'
        ? `Choose the schema with --schema: ${names}.`
        : names
          ? `No schema "${options.schema}" in ${config.name}. Its schemas: ${names}.`
          : `No schema "${options.schema}" in ${config.name}, which has none: leave --schema out.`,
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
