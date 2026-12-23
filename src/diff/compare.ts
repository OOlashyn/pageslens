import { lint } from '../lint/engine.js';
import { compareText as compare } from '../model/normalize.js';
import type { Site } from '../model/schema.js';
import { compareOrder } from './changes.js';
import { siteFacts } from './facts.js';
import { grantChanges, grantItems, permissionRenames } from './grants.js';
import { pageChanges, pageSides } from './pages.js';
import { matchRoles, roleChanges } from './roles.js';
import { settingChanges } from './settings.js';
import type { Change, ChangeClass } from './types.js';
import { webApiChanges } from './webapi.js';

// Compares the facts of two sides and classifies each difference. Records match by GUID, so
// renamed or moved files aren't changes. The classification is conservative: a change that
// can't be shown to be narrower or neutral is wider. Each part of the comparison has its own file.

/** Compares head with base: every access change, classified and sorted. */
export function diffSites(base: Site | undefined, head: Site | undefined): Change[] {
  const sides = { base: siteFacts(base), head: siteFacts(head) };
  const roles = matchRoles(sides.base.roles, sides.head.roles);
  const grants = grantItems(sides, roles);
  const ranked = [
    ...roleChanges(roles, sides),
    ...grantChanges(grants, sides, roles),
    ...permissionRenames(grants, sides),
    ...webApiChanges(sides),
    ...settingChanges(sides),
    ...pageChanges(pageSides(base, head), roles, sides),
  ];
  const changes = ranked.sort((a, b) => compareOrder(a.order, b.order)).map((r) => r.change);
  return head ? withLintHints(changes, head) : changes;
}

/**
 * Wider lines whose head records also trip a lint rule say which, since that link is cheap and
 * useful. The rules run at their default severities; a pageslens.config.yaml isn't read.
 */
function withLintHints(changes: Change[], head: Site): Change[] {
  const rules = new Map<string, Set<string>>();
  for (const finding of lint(head).findings) {
    rules.set(finding.recordId, (rules.get(finding.recordId) ?? new Set()).add(finding.ruleId));
  }
  return changes.map((change) => {
    if (change.class !== 'wider') return change;
    const ids = new Set(
      change.sources
        .filter((s) => s.side === 'head')
        .flatMap((s) => [...(rules.get(s.recordId) ?? [])]),
    );
    if (ids.size === 0) return change;
    const hint = [...ids].sort(compare);
    return {
      ...change,
      message: [...change.message, ` (also reported by lint: ${hint.join(', ')})`],
      lint: hint,
    };
  });
}

export function summarize(changes: Change[]): Record<ChangeClass, number> {
  const count = (cls: ChangeClass) => changes.filter((c) => c.class === cls).length;
  return { wider: count('wider'), narrower: count('narrower'), neutral: count('neutral') };
}
