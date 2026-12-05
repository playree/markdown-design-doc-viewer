import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath, { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UsageError } from '../src/cli/cliOptions';
import { RulesConfigFiles } from '../src/cli/rulesConfigFiles';
import { checkRules } from '../src/rules/check';
import { configSearchFolders, documentConfigFolders } from '../src/rules/configSearch';
import { createMarkdown } from '../src/markdown/render';

const md = createMarkdown();
const requiring = (key: string): string => JSON.stringify({ rules: { frontMatter: { required: [key] } } });
let cwd: string;

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'mddv-rules-')));
  mkdirSync(join(cwd, 'docs', 'api', 'v1'), { recursive: true });
  mkdirSync(join(cwd, 'outside'));
  writeFileSync(join(cwd, '.mdddrc.json'), requiring('root'));
  writeFileSync(join(cwd, 'docs', '.mdddrc.json'), requiring('docs'));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

/** The messages of the rules of the config of `document` for an empty document. */
const messagesOf = (files: RulesConfigFiles, document: string): string[] => checkRules(md.parse('', {}), files.configOf(document)).map((issue) => issue.message);

describe('the folders the rules config is looked for in', () => {
  it('goes up to the root, or stays in the folder of a document outside it', () => {
    expect(configSearchFolders('/w/docs/api', '/w')).toEqual(['/w/docs/api', '/w/docs', '/w']);
    expect(configSearchFolders('/w', '/w')).toEqual(['/w']);
    expect(configSearchFolders('/other/docs', '/w')).toEqual(['/other/docs']);
    expect(configSearchFolders('/w2/docs', '/w')).toEqual(['/w2/docs']);
    expect(configSearchFolders('/w/docs', undefined)).toEqual(['/w/docs']);
    expect(configSearchFolders('C:\\w\\docs', 'C:\\w', nodePath.win32)).toEqual(['C:\\w\\docs', 'C:\\w']);
  });

  it('has none for an untitled document of VS Code, and only its folder outside the workspace', () => {
    expect(documentConfigFolders('untitled', '/', '/w')).toEqual([]);
    expect(documentConfigFolders('file', '/w/docs', '/w')).toEqual(['/w/docs', '/w']);
    expect(documentConfigFolders('file', '/home/u/notes', undefined)).toEqual(['/home/u/notes']);
    expect(documentConfigFolders('vscode-vfs', '/repo/docs', '/repo', nodePath.posix)).toEqual(['/repo/docs', '/repo']);
  });
});

describe('the rules configs of the command line', () => {
  it('uses the nearest .mdddrc.json up to --root, and only it', () => {
    const files = new RulesConfigFiles(cwd, undefined, cwd);
    expect(messagesOf(files, join(cwd, 'docs', 'api', 'v1', 'a.md'))).toEqual(['Write "docs" in the front matter.']);
    expect(messagesOf(files, join(cwd, 'a.md'))).toEqual(['Write "root" in the front matter.']);
    // Under --root docs, the config of the folder above is not looked for.
    rmSync(join(cwd, 'docs', '.mdddrc.json'));
    expect(messagesOf(new RulesConfigFiles(join(cwd, 'docs'), undefined, cwd), join(cwd, 'docs', 'api', 'a.md'))).toEqual([]);
  });

  it('looks only in the folder of a document outside --root', () => {
    const files = new RulesConfigFiles(join(cwd, 'docs'), undefined, cwd);
    expect(messagesOf(files, join(cwd, 'outside', 'a.md'))).toEqual([]);
    writeFileSync(join(cwd, 'outside', '.mdddrc.json'), requiring('outside'));
    expect(messagesOf(files, join(cwd, 'outside', 'a.md'))).toEqual(['Write "outside" in the front matter.']);
  });

  it('tells the boundary by the real paths', () => {
    // A link in --root to a folder outside it: its document is outside --root.
    symlinkSync(join(cwd, 'outside'), join(cwd, 'docs', 'linked'), 'junction');
    expect(messagesOf(new RulesConfigFiles(join(cwd, 'docs'), undefined, cwd), join(cwd, 'docs', 'linked', 'a.md'))).toEqual([]);
    // A link outside --root to a folder in it: its document is in --root.
    symlinkSync(join(cwd, 'docs', 'api'), join(cwd, 'outside', 'api'), 'junction');
    expect(messagesOf(new RulesConfigFiles(join(cwd, 'docs'), undefined, cwd), join(cwd, 'outside', 'api', 'a.md'))).toEqual(['Write "docs" in the front matter.']);
  });

  it('does not read a link to a file of another name', () => {
    writeFileSync(join(cwd, 'secret.txt'), 'not for the messages');
    symlinkSync(join(cwd, 'secret.txt'), join(cwd, 'docs', 'api', '.mdddrc.json'));
    expect(messagesOf(new RulesConfigFiles(cwd, undefined, cwd), join(cwd, 'docs', 'api', 'a.md'))).toEqual([
      'Rules config "docs/api/.mdddrc.json": It cannot be read: Not a file named .mdddrc.json.',
    ]);
  });

  it('does not go back to the config above when the nearest one is broken', () => {
    writeFileSync(join(cwd, 'docs', 'api', '.mdddrc.json'), '{ "rules": ');
    const issues = checkRules(md.parse('', {}), new RulesConfigFiles(cwd, undefined, cwd).configOf(join(cwd, 'docs', 'api', 'a.md')));
    expect(issues).toEqual([{ line: 0, severity: 'warning', rule: 'config', message: expect.stringMatching(/^Rules config "docs\/api\/\.mdddrc\.json": It is not valid JSON: /) }]);
    writeFileSync(join(cwd, 'docs', 'api', '.mdddrc.json'), Buffer.from([0x7b, 0xff, 0x7d]));
    expect(messagesOf(new RulesConfigFiles(cwd, undefined, cwd), join(cwd, 'docs', 'api', 'a.md'))).toEqual(['Rules config "docs/api/.mdddrc.json": It is not UTF-8 text.']);
  });

  it('uses the file of --config for all the documents, or none with --no-config', () => {
    writeFileSync(join(cwd, 'team.json'), requiring('team'));
    const files = new RulesConfigFiles(cwd, join(cwd, 'team.json'), cwd);
    expect(messagesOf(files, join(cwd, 'docs', 'a.md'))).toEqual(['Write "team" in the front matter.']);
    expect(messagesOf(files, join(cwd, 'outside', 'a.md'))).toEqual(['Write "team" in the front matter.']);
    expect(messagesOf(new RulesConfigFiles(cwd, false, cwd), join(cwd, 'docs', 'a.md'))).toEqual([]);
    expect(() => new RulesConfigFiles(cwd, join(cwd, 'missing.json'), cwd)).toThrow(UsageError);
  });
});
