import type { Config } from '../config/config.js';
import { ignoreMatcher, type UnusedIgnore } from '../findings/ignore.js';
import { countBySeverity, type Severity } from '../findings/severity.js';
import { buildAccessGraph } from '../graph/access.js';
import { buildPageGraph } from '../graph/pages.js';
import { buildWebApiSurface } from '../graph/webapi.js';
import { compareText as compare } from '../model/normalize.js';
import type { Site } from '../model/schema.js';
import { DOCS_SITE } from '../docs-site.js';
import { RULES } from './rules/index.js';
import type { Finding, Rule } from './types.js';

export const RULE_DOCS_BASE = `${DOCS_SITE}/rules`;

export interface LintResult {
  findings: Finding[];
  counts: Record<Severity, number>;
  /** Findings left out by the config's `ignore` entries. */
  ignored: number;
  /** File globs and record GUIDs in `ignore` entries that left out no finding. */
  unusedIgnores: UnusedIgnore[];
}

/**
 * Runs every rule that isn't turned off and leaves out ignored findings. Findings are sorted by
 * file, rule, then message.
 */
export function lint(
  site: Site,
  config: Pick<Config, 'rules'> & Partial<Pick<Config, 'ignore'>> = { rules: {} },
  rules: readonly Rule[] = RULES,
): LintResult {
  const graph = buildAccessGraph(site);
  const context = {
    site,
    graph,
    webApi: buildWebApiSurface(site, graph),
    pages: buildPageGraph(site),
  };
  const ignore = ignoreMatcher(
    (config.ignore ?? []).map(({ rules: ids, files, records }) => ({ ids, files, records })),
  );

  const findings: Finding[] = [];
  let ignored = 0;
  for (const rule of rules) {
    const setting = config.rules[rule.id];
    if (setting === 'off') continue;
    for (const { severity, ...finding } of rule.check(context)) {
      if (ignore.matches(rule.id, { recordId: finding.recordId, file: finding.source.file })) {
        ignored++;
        continue;
      }
      findings.push({
        ...finding,
        ruleId: rule.id,
        severity: setting ?? severity ?? rule.defaultSeverity,
        docs: `${RULE_DOCS_BASE}/${rule.id}/`,
      });
    }
  }

  findings.sort(
    (a, b) =>
      compare(a.source.file, b.source.file) ||
      compare(a.ruleId, b.ruleId) ||
      compare(a.message, b.message),
  );
  const ran = rules.filter((rule) => config.rules[rule.id] !== 'off').map((rule) => rule.id);
  return {
    findings,
    counts: countBySeverity(findings),
    ignored,
    unusedIgnores: ignore.unused(ran),
  };
}
