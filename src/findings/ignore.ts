import { globToRegExp } from '../util/glob.js';

/** One `ignore` entry of the config: findings on any of its files or records are left out. */
export interface IgnoreEntry {
  /** Rule or check ids the entry applies to; every one when absent. */
  ids?: readonly string[] | undefined;
  /** Globs over the finding's file. */
  files?: readonly string[] | undefined;
  /** Record GUIDs, lower-cased. */
  records?: readonly string[] | undefined;
}

/** One pattern of an `ignore` entry that matched nothing: what was ignored is probably fixed. */
export interface UnusedIgnore {
  /** The entry's position in the config's `ignore` list, from 1. */
  entry: number;
  field: 'files' | 'records';
  value: string;
}

export interface IgnoreMatcher {
  /** Whether an entry leaves out the finding; marks every pattern that matches it as used. */
  matches(id: string, finding: { recordId: string; file?: string | undefined }): boolean;
  /**
   * The patterns no finding matched. An entry that lists a rule or check that didn't run is left
   * out: its findings weren't looked for.
   */
  unused(ran: readonly string[]): UnusedIgnore[];
}

export function ignoreMatcher(entries: readonly IgnoreEntry[]): IgnoreMatcher {
  const compiled = entries.map((entry, index) => ({
    entry: index + 1,
    ids: entry.ids,
    files: (entry.files ?? []).map((glob) => ({ glob, test: globToRegExp(glob), used: false })),
    records: (entry.records ?? []).map((id) => ({ id, used: false })),
  }));
  return {
    matches(id, finding) {
      let matched = false;
      for (const entry of compiled) {
        if (entry.ids && !entry.ids.includes(id)) continue;
        for (const file of entry.files) {
          if (finding.file !== undefined && file.test.test(finding.file))
            matched = file.used = true;
        }
        for (const record of entry.records) {
          if (record.id === finding.recordId) matched = record.used = true;
        }
      }
      return matched;
    },
    unused(ran) {
      return compiled
        .filter((entry) => !entry.ids || entry.ids.every((id) => ran.includes(id)))
        .flatMap(({ entry, files, records }) => [
          ...files
            .filter((file) => !file.used)
            .map((file) => ({ entry, field: 'files' as const, value: file.glob })),
          ...records
            .filter((record) => !record.used)
            .map((record) => ({ entry, field: 'records' as const, value: record.id })),
        ]);
    },
  };
}
