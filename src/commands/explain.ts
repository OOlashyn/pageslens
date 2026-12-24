import type { Command } from 'commander';
import { explainRule, listRules } from '../explain.js';
import type { CommandContext } from './context.js';

/** Its help has no docs link: the command prints the docs itself. */
export function addExplainCommand(program: Command, { io }: CommandContext): void {
  program
    .command('explain')
    .description('Show why a lint rule matters and how to fix it, or list the rules')
    .argument('[rule]', 'rule id, as lint prints it (default: list every rule)')
    .action(async (rule: string | undefined) => {
      io.out(rule === undefined ? listRules() : await explainRule(rule));
    });
}
