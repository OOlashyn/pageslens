import { resolve } from 'node:path';
import { Option, type Command } from 'commander';
import { loadSiteFolder } from '../adapters/site-folder.js';
import { loadConfig } from '../config/config.js';
import { lint } from '../lint/engine.js';
import { formatJson } from '../lint/format/json.js';
import { formatSarif } from '../lint/format/sarif.js';
import { formatText } from '../lint/format/text.js';
import { RULES } from '../lint/rules/index.js';
import { recordLines } from '../sarif.js';
import {
  addHelpEnd,
  CONFIG_OPTION,
  ExitCode,
  optionalPath,
  SETTINGS_OPTION,
  shownPath,
  SITE_ARGUMENT,
  withSettings,
  type CommandContext,
} from './context.js';

const FORMATS = ['text', 'json', 'sarif'] as const;

interface LintOptions {
  settings?: string;
  format: (typeof FORMATS)[number];
  config?: string;
}

export function addLintCommand(program: Command, context: CommandContext): void {
  const command = program
    .command('lint')
    .description('Run the built-in rules against a downloaded site')
    .argument(...SITE_ARGUMENT)
    .addOption(new Option('--format <format>', 'output format').choices(FORMATS).default('text'))
    .option(...CONFIG_OPTION)
    .option(...SETTINGS_OPTION)
    .action(async (path: string, options: LintOptions) => {
      const { io, cwd, setExitCode } = context;
      const folder = resolve(cwd, path);
      const config = await loadConfig(
        folder,
        RULES.map((rule) => rule.id),
        optionalPath(cwd, options.config),
      );
      const site = await withSettings(await loadSiteFolder(folder), options.settings, cwd);
      const result = lint(site, config);
      const sitePath = shownPath(cwd, site.root);
      if (options.format === 'sarif') {
        const lineOf = await recordLines(
          site.root,
          result.findings.map((f) => f.source.file),
        );
        io.out(formatSarif(result, sitePath, RULES, lineOf));
      } else if (options.format === 'json') {
        io.out(formatJson(result, site, sitePath));
      } else {
        io.out(formatText(result, site, sitePath, config.path && shownPath(cwd, config.path)));
      }
      setExitCode(result.counts.error > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
  addHelpEnd(command, 'commands/lint/');
}
