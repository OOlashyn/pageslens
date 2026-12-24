import { resolve } from 'node:path';
import type { Command } from 'commander';
import { loadSiteFolder } from '../adapters/site-folder.js';
import { DocsWriteError, writeSiteDocs } from '../docs/write.js';
import { addHelpEnd, shownPath, SITE_ARGUMENT, type CommandContext } from './context.js';

export function addDocsCommand(program: Command, context: CommandContext): void {
  const command = program
    .command('docs')
    .description('Write Markdown docs for a downloaded site')
    .argument(...SITE_ARGUMENT)
    .requiredOption('--out <dir>', 'output folder')
    .action(async (path: string, options: { out: string }) => {
      const { io, cwd } = context;
      // An empty string would resolve to the current folder and overwrite files there
      if (options.out === '') throw new DocsWriteError('--out needs a folder');
      const site = await loadSiteFolder(resolve(cwd, path));
      const out = resolve(cwd, options.out);
      const files = await writeSiteDocs(site, out);
      io.out(`Wrote ${files.length} pages to ${shownPath(cwd, out)}: ${files.join(', ')}\n`);
    });
  addHelpEnd(command, 'commands/docs/');
}
