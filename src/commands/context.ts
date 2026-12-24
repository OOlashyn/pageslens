import { relative, resolve } from 'node:path';
import type { Command } from 'commander';
import { DOCS_SITE } from '../docs-site.js';
import { applySettings, readSettingsFile } from '../model/deployment-settings.js';
import { toPosixPath } from '../model/normalize.js';
import type { Site } from '../model/schema.js';

// What the commands share. Each command's file adds it to the program: its arguments and options,
// then load, evaluate, print and set the exit code.

export const ExitCode = {
  Ok: 0,
  Findings: 1,
  Usage: 2,
} as const;

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

export interface CommandContext {
  io: Io;
  /**
   * The folder relative paths start from, and paths in the output are relative to.
   * Read it in the command's action: it fails when the current folder no longer exists.
   */
  readonly cwd: string;
  setExitCode: (code: number) => void;
}

/** The `[path]` argument of the commands that read one site. */
export const SITE_ARGUMENT = [
  '[path]',
  '.powerpages-site folder, a folder that contains one, or a classic site folder',
  '.',
] as const;

export const CONFIG_OPTION = [
  '--config <file>',
  'path to pageslens.config.yaml (default: nearest one found)',
] as const;

export const SETTINGS_OPTION = [
  '--settings <file>',
  "deployment settings file for one stage: its environment variables' values become the settings' values",
] as const;

/** A path as the output shows it: relative to the current folder, `/`-separated. */
export function shownPath(cwd: string, path: string): string {
  return toPosixPath(relative(cwd, path)) || '.';
}

/** An option's file as an absolute path. An empty one, e.g. from an unset variable, isn't given. */
export function optionalPath(cwd: string, file: string | undefined): string | undefined {
  return file ? resolve(cwd, file) : undefined;
}

/** The site with a deployment settings file's values (specs/0010), when one is given. */
export async function withSettings(
  site: Site,
  file: string | undefined,
  cwd: string,
): Promise<Site> {
  if (file === undefined) return site;
  return applySettings(site, await readSettingsFile(file, cwd));
}

/** Ends the command's help with typical calls and a link to its page on the docs site. */
export function addHelpEnd(command: Command, docs: string, examples: string[] = []): void {
  const text = [
    ...(examples.length > 0 ? ['', 'Examples:', ...examples.map((example) => `  ${example}`)] : []),
    '',
    `Docs: ${DOCS_SITE}/${docs}`,
  ];
  command.addHelpText('after', text.join('\n'));
}
