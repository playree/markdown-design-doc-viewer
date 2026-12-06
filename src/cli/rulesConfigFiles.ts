import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { UsageError } from './cliOptions';
import { parseRulesConfig, RULES_CONFIG_FILE, unreadableRulesConfig, type RulesConfig } from '../rules/config';
import { configSearchFolders } from '../rules/configSearch';

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/**
 * The rules configs of the documents exported: that of `--config`, none with `--no-config` (`config` false), or the
 * `.mdddrc.json` nearest to each document, found from its folder up to `root` (only in its folder when it is not in
 * `root`), compared by their real paths. Each file is read once.
 */
export class RulesConfigFiles {
  private readonly configs = new Map<string, RulesConfig>();
  private readonly root: string | undefined;

  constructor(root: string, private readonly config: string | false | undefined, private readonly cwd = process.cwd()) {
    try {
      this.root = realpathSync(root);
    } catch {
      this.root = undefined;
    }
    if (typeof config === 'string' && !isFile(config)) {
      throw new UsageError(`--config must be a file: ${config}`);
    }
  }

  /** The config of `document`, if it has one. */
  configOf(document: string): RulesConfig | undefined {
    if (this.config === false) {
      return undefined;
    }
    if (this.config !== undefined) {
      return this.read(this.config);
    }
    let folder: string;
    try {
      folder = realpathSync(dirname(document));
    } catch {
      return undefined;
    }
    for (const dir of configSearchFolders(folder, this.root)) {
      const file = join(dir, RULES_CONFIG_FILE);
      if (isFile(file)) {
        return this.read(file);
      }
    }
    return undefined;
  }

  private read(file: string): RulesConfig {
    let real = file;
    try {
      real = realpathSync(file);
    } catch {
      // Reported as unreadable below.
    }
    const kept = this.configs.get(real);
    if (kept) {
      return kept;
    }
    const rel = relative(this.cwd, file);
    const name = rel && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel) ? rel.split(sep).join('/') : file;
    let config: RulesConfig;
    try {
      // A symbolic link to another file is not read: its text could be shown in the messages.
      if (this.config === undefined && basename(real) !== RULES_CONFIG_FILE) {
        throw new Error('Not a file named .mdddrc.json.');
      }
      config = parseRulesConfig(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(real)), name);
    } catch (error) {
      const reason = error instanceof TypeError ? undefined : error instanceof Error ? error.message : String(error);
      config = unreadableRulesConfig(name, (t) => (reason === undefined ? t('It is not UTF-8 text.') : t('It cannot be read: {0}', t(reason))));
    }
    this.configs.set(real, config);
    return config;
  }
}
