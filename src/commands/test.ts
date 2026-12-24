import { resolve } from 'node:path';
import { Option, type Command } from 'commander';
import { loadSiteFolder } from '../adapters/site-folder.js';
import { evaluatePolicy } from '../policy/evaluate.js';
import { formatJson } from '../policy/format/json.js';
import { formatSarif } from '../policy/format/sarif.js';
import { formatText } from '../policy/format/text.js';
import { loadPolicy, POLICY_FILE } from '../policy/parse.js';
import { recordLines } from '../sarif.js';
import {
  addHelpEnd,
  ExitCode,
  optionalPath,
  SETTINGS_OPTION,
  shownPath,
  SITE_ARGUMENT,
  withSettings,
  type CommandContext,
} from './context.js';

const FORMATS = ['text', 'json', 'sarif'] as const;

interface TestOptions {
  settings?: string;
  format: (typeof FORMATS)[number];
  policy?: string;
}

export function addTestCommand(program: Command, context: CommandContext): void {
  const command = program
    .command('test')
    .description(`Check the site against your requirements in ${POLICY_FILE}`)
    .argument(...SITE_ARGUMENT)
    .addOption(new Option('--format <format>', 'output format').choices(FORMATS).default('text'))
    .option('--policy <file>', `path to ${POLICY_FILE} (default: nearest one found)`)
    .option(...SETTINGS_OPTION)
    .action(async (path: string, options: TestOptions) => {
      const { io, cwd, setExitCode } = context;
      const folder = resolve(cwd, path);
      const policy = await loadPolicy(folder, optionalPath(cwd, options.policy));
      const site = await withSettings(await loadSiteFolder(folder), options.settings, cwd);
      const result = evaluatePolicy(policy, site);
      const sitePath = shownPath(cwd, site.root);
      const policyPath = shownPath(cwd, policy.path);
      if (options.format === 'sarif') {
        const evidence = result.results.flatMap((r) => r.evidence);
        const lineOf = await recordLines(
          site.root,
          evidence.flatMap((e) => (e.file ? [e.file] : [])),
        );
        io.out(formatSarif(result, sitePath, policyPath, lineOf));
      } else {
        const format = options.format === 'json' ? formatJson : formatText;
        io.out(format(result, site, sitePath, policyPath));
      }
      setExitCode(result.counts.failed > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
  addHelpEnd(command, 'commands/test/');
}
