import { Command, CommanderError } from 'commander';
import pkg from '../package.json' with { type: 'json' };
import { addAlignCommand } from './commands/align.js';
import { ExitCode, type CommandContext, type Io } from './commands/context.js';
import { addDiffCommand } from './commands/diff.js';
import { addDocsCommand } from './commands/docs.js';
import { addExplainCommand } from './commands/explain.js';
import { addLintCommand } from './commands/lint.js';
import { addTestCommand } from './commands/test.js';
import { DOCS_SITE } from './docs-site.js';
import { PageslensError } from './errors.js';

export { ExitCode, type Io } from './commands/context.js';

const processIo: Io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

/** Every command, in the order `--help` lists them. */
const COMMANDS = [
  addLintCommand,
  addTestCommand,
  addDiffCommand,
  addAlignCommand,
  addDocsCommand,
  addExplainCommand,
];

export function buildProgram(context: CommandContext): Command {
  const program = new Command()
    .name('pageslens')
    .description(pkg.description)
    .version(pkg.version)
    .configureOutput({ writeOut: context.io.out, writeErr: context.io.err })
    .exitOverride()
    .showHelpAfterError(`(run "pageslens --help" for usage)`)
    .addHelpText('after', `\nDocs: ${DOCS_SITE}`);
  for (const add of COMMANDS) add(program, context);
  for (const command of program.commands) {
    command.showHelpAfterError(`(run "pageslens ${command.name()} --help" for usage)`);
  }
  return program;
}

/** Runs the command line in `cwd` (default: the current folder) and returns the exit code. */
export async function run(argv: string[], io: Io = processIo, cwd?: string): Promise<number> {
  let exitCode: number = ExitCode.Ok;
  try {
    const program = buildProgram({
      io,
      // Only when a command asks: `--version` and `explain` work without a current folder
      get cwd() {
        return cwd ?? process.cwd();
      },
      setExitCode: (code) => (exitCode = code),
    });
    await program.parseAsync(argv, { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      // --help and --version exit through here with code 0; commander has already printed them
      return error.exitCode === 0 ? ExitCode.Ok : ExitCode.Usage;
    }
    io.err(error instanceof PageslensError ? error.report() : unexpectedError(error));
    return ExitCode.Usage;
  }
}

/** A bug, or a file system error no command expects. Never exit code 1: that means findings. */
function unexpectedError(error: unknown): string {
  const { message, stack } = error instanceof Error ? error : new Error(String(error));
  if (process.env.PAGESLENS_DEBUG) return `error: unexpected error: ${stack ?? message}\n`;
  return `error: unexpected error: ${message}\n(set PAGESLENS_DEBUG=1 for the stack trace)\n`;
}
