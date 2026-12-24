import { resolve } from 'node:path';
import { Option, type Command } from 'commander';
import { loadSiteFolder } from '../adapters/site-folder.js';
import { alignSites } from '../align/compare.js';
import { formatJson } from '../align/format/json.js';
import { formatMarkdown } from '../align/format/markdown.js';
import { formatSarif } from '../align/format/sarif.js';
import { formatText } from '../align/format/text.js';
import type { AlignSide } from '../align/types.js';
import { loadConfig } from '../config/config.js';
import { PageslensError } from '../errors.js';
import { RULES } from '../lint/rules/index.js';
import { readSettingsFile } from '../model/deployment-settings.js';
import type { Site } from '../model/schema.js';
import { recordLines } from '../sarif.js';
import {
  addHelpEnd,
  CONFIG_OPTION,
  ExitCode,
  optionalPath,
  SETTINGS_OPTION,
  shownPath,
  type CommandContext,
} from './context.js';

const FORMATS = ['text', 'json', 'markdown', 'sarif'] as const;

interface AlignOptions {
  settings?: string;
  format: (typeof FORMATS)[number];
  config?: string;
}

/** `align` was given the wrong kind of folder: exit code 2, like a usage error. */
export class AlignInputError extends PageslensError {
  constructor(message: string) {
    super(message);
    this.name = 'AlignInputError';
  }
}

const FORMAT_NAMES: Record<Site['format'], string> = {
  'code-download': 'a code site download',
  'classic-download': 'a classic site download',
  solution: 'an unpacked solution',
};

function alignSide(site: Site, cwd: string): AlignSide {
  return {
    path: shownPath(cwd, site.root),
    format: site.format,
    layout: site.layout,
    site: { id: site.website.id, name: site.website.name },
    ...(site.solution && { solution: site.solution }),
  };
}

export function addAlignCommand(program: Command, context: CommandContext): void {
  const command = program
    .command('align')
    .description('Check that a download and the solution describe the same site')
    .argument(
      '<site>',
      'the download: .powerpages-site folder, a folder that contains one, or a classic site folder',
    )
    .argument('<solution>', 'the unpacked solution (XML format), or a pac solution clone project')
    .addOption(new Option('--format <format>', 'output format').choices(FORMATS).default('text'))
    .option(...CONFIG_OPTION)
    .option(...SETTINGS_OPTION)
    .action(async (sitePath: string, solutionPath: string, options: AlignOptions) => {
      const { io, cwd, setExitCode } = context;
      const config = await loadConfig(
        resolve(cwd, sitePath),
        RULES.map((rule) => rule.id),
        optionalPath(cwd, options.config),
      );
      const site = await loadSiteFolder(resolve(cwd, sitePath));
      const solution = await loadSiteFolder(resolve(cwd, solutionPath));
      const compares = 'align compares a download with a solution';
      if (site.format === 'solution') {
        throw new AlignInputError(`${sitePath} is ${FORMAT_NAMES[site.format]}; ${compares}`);
      }
      if (solution.format !== 'solution') {
        throw new AlignInputError(
          `${solutionPath} is ${FORMAT_NAMES[solution.format]}; ${compares}`,
        );
      }
      const sides = { site: alignSide(site, cwd), solution: alignSide(solution, cwd) };
      const settings =
        options.settings === undefined ? undefined : await readSettingsFile(options.settings, cwd);
      const result = await alignSites(site, solution, sides, config.align, settings);
      if (options.format === 'sarif') {
        const files = (key: 'siteFile' | 'solutionFile') =>
          result.findings.flatMap((f) => (f[key] ? [f[key]] : []));
        io.out(
          formatSarif(result, {
            site: await recordLines(site.root, files('siteFile')),
            solution: await recordLines(solution.root, files('solutionFile')),
          }),
        );
      } else if (options.format === 'text') {
        io.out(formatText(result, config.path && shownPath(cwd, config.path)));
      } else {
        io.out((options.format === 'json' ? formatJson : formatMarkdown)(result));
      }
      setExitCode(result.counts.error > 0 ? ExitCode.Findings : ExitCode.Ok);
    });
  addHelpEnd(command, 'commands/align/', [
    'pageslens align path/to/site path/to/solution',
    'pageslens align path/to/site path/to/solution --settings deployment-settings/prod.json',
  ]);
}
