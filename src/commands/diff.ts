import { Option, type Command } from 'commander';
import { diffSites, summarize } from '../diff/compare.js';
import { formatJson } from '../diff/format/json.js';
import { formatMarkdown } from '../diff/format/markdown.js';
import { formatText } from '../diff/format/text.js';
import { loadSides } from '../diff/inputs.js';
import type { DiffResult } from '../diff/types.js';
import { addHelpEnd, ExitCode, SETTINGS_OPTION, type CommandContext } from './context.js';

const FORMATS = {
  text: formatText,
  markdown: formatMarkdown,
  json: formatJson,
} satisfies Record<string, (result: DiffResult) => string>;

interface DiffOptions {
  settings?: string;
  format: keyof typeof FORMATS;
  site?: string;
  mergeBase?: boolean;
  failOn?: 'wider' | 'any';
}

export function addDiffCommand(program: Command, context: CommandContext): void {
  const command = program
    .command('diff')
    .description('Show what a change does to access: grants, Web API, web roles and key settings')
    .usage('[options] <base> <head>')
    .argument('<base>', 'folder or git ref to compare from')
    .argument('<head>', 'folder or git ref to compare with base')
    .option(
      '--site <path>',
      'with two refs: the site folder, relative to the current folder (default: .)',
    )
    .option(
      '--merge-base',
      'compare head with the merge base of base and head, as a pull request does',
    )
    .option(...SETTINGS_OPTION)
    .addOption(
      new Option('--format <format>', 'output format')
        .choices(Object.keys(FORMATS))
        .default('text'),
    )
    .addOption(
      new Option(
        '--fail-on <class>',
        'exit 1 when anything is wider, or when anything changed',
      ).choices(['wider', 'any']),
    )
    .action(async (base: string, head: string, options: DiffOptions) => {
      const { io, cwd, setExitCode } = context;
      const sides = await loadSides({
        base,
        head,
        ...(options.site !== undefined && { path: options.site }),
        mergeBase: options.mergeBase ?? false,
        ...(options.settings !== undefined && { settings: options.settings }),
        cwd,
      });
      const changes = diffSites(sides.base.site, sides.head.site);
      const result: DiffResult = {
        base: sides.base.side,
        head: sides.head.side,
        changes,
        summary: summarize(changes),
      };
      io.out(FORMATS[options.format](result));
      const fail =
        (options.failOn === 'wider' && result.summary.wider > 0) ||
        (options.failOn === 'any' && changes.length > 0);
      setExitCode(fail ? ExitCode.Findings : ExitCode.Ok);
    });
  addHelpEnd(command, 'commands/diff/', [
    'pageslens diff origin/main HEAD --merge-base --site path/to/site',
    'pageslens diff origin/main path/to/site',
    'pageslens diff downloads/before downloads/after',
  ]);
}
