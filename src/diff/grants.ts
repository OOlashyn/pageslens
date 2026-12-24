import { PRIVILEGES, type PermissionNode, type Privilege } from '../graph/access.js';
import { grantSentence, type Part } from '../graph/describe.js';
import type { Scope } from '../model/kinds.js';
import { compareText as compare } from '../model/normalize.js';
import type { WebRole } from '../model/schema.js';
import {
  otherOrder,
  rank,
  roleRef,
  source,
  type Ranked,
  type Side,
  type Sides,
} from './changes.js';
import { reachDetails, type GrantFact, type Reach } from './facts.js';
import type { RoleMatch } from './roles.js';
import type { Change, ChangeClass, ChangeKind, ChangeSource } from './types.js';

// Grants: who gained or lost which privileges on a table, on which rows, and why.

const SCOPE_ORDER: Scope[] = ['global', 'account', 'contact', 'parent', 'self', 'unknown'];

/** One (role, table, scope, privilege) that differs, before privileges are joined into lines. */
interface GrantItem {
  kind: 'gained' | 'lost' | 'rows' | 'source' | 'scope';
  class: ChangeClass;
  roleKey: string;
  table: string;
  scope: Scope;
  fromScope?: Scope;
  privilege: Privilege;
  base: GrantFact[];
  head: GrantFact[];
  /** Why it was gained or lost, or why it's neutral. */
  notes: string[];
}

const keyOf = (roleKey: string, table: string, scope: Scope, privilege: Privilege) =>
  [roleKey, table, scope, privilege].join('\0');

const ids = (facts: GrantFact[]) =>
  [...new Set(facts.map((f) => f.node.permission.id))].sort(compare).join(',');

export function grantItems(sides: Sides, roles: RoleMatch): GrantItem[] {
  const index = (side: Side) => {
    const map = new Map<string, GrantFact[]>();
    for (const fact of sides[side].grants) {
      const key = keyOf(roles.keyOf(side, fact.role), fact.table, fact.scope, fact.privilege);
      map.set(key, [...(map.get(key) ?? []), fact]);
    }
    return map;
  };
  const base = index('base');
  const head = index('head');
  const keys = [...new Set([...base.keys(), ...head.keys()])].sort(compare);

  const items: GrantItem[] = [];
  for (const key of keys) {
    const [roleKey, table, scope, privilege] = key.split('\0') as [
      string,
      string,
      Scope,
      Privilege,
    ];
    const b = base.get(key) ?? [];
    const h = head.get(key) ?? [];
    const item = { roleKey, table, scope, privilege, base: b, head: h, notes: [] };
    const global = keyOf(roleKey, table, 'global', privilege);
    if (b.length > 0 && h.length > 0) {
      const reach = (facts: GrantFact[]) => [...new Set(facts.map((f) => f.reach))].sort().join();
      if (reach(b) !== reach(h)) items.push({ ...item, kind: 'rows', class: 'wider' });
      else if (ids(b) !== ids(h)) items.push({ ...item, kind: 'source', class: 'neutral' });
    } else if (h.length > 0) {
      const covered = scope !== 'global' && base.has(global);
      items.push({
        ...item,
        kind: 'gained',
        class: covered ? 'neutral' : 'wider',
        notes: covered ? ['already has it at global scope'] : [],
      });
    } else {
      const covered = scope !== 'global' && head.has(global);
      items.push({
        ...item,
        kind: 'lost',
        class: covered ? 'neutral' : 'narrower',
        notes: covered ? ['still has it at global scope'] : [],
      });
    }
  }
  return pairScopeChanges(items, sides, roles);
}

/**
 * A permission whose scope changed loses its grants at the old scope and gains them at the new
 * one: shown as one line, wider when the gain is wider, narrower when the loss is narrower.
 */
function pairScopeChanges(items: GrantItem[], sides: Sides, roles: RoleMatch): GrantItem[] {
  const paired = new Set<GrantItem>();
  const result: GrantItem[] = [];
  const gained = items.filter((i) => i.kind === 'gained');
  for (const lost of items.filter((i) => i.kind === 'lost')) {
    const permissions = new Set(lost.base.map((f) => f.node.permission.id));
    const match = gained.find(
      (g) =>
        !paired.has(g) &&
        g.roleKey === lost.roleKey &&
        g.table === lost.table &&
        g.privilege === lost.privilege &&
        g.head.some((f) => permissions.has(f.node.permission.id)),
    );
    if (!match) continue;
    paired.add(match).add(lost);
    result.push({
      ...match,
      kind: 'scope',
      class: match.class === 'wider' ? 'wider' : lost.class === 'narrower' ? 'narrower' : 'neutral',
      fromScope: lost.scope,
      base: lost.base,
      notes: [],
    });
  }
  for (const item of items) {
    if (paired.has(item)) continue;
    if (item.kind === 'gained' || item.kind === 'lost') {
      const cause = causeOf(item, sides, roles);
      if (cause) item.notes.unshift(cause);
    }
    result.push(item);
  }
  return result;
}

/** Why a grant was gained or lost, when its permissions all tell the same story. */
function causeOf(item: GrantItem, sides: Sides, roles: RoleMatch): string | undefined {
  const [from, to]: [Side, Side] = item.kind === 'lost' ? ['base', 'head'] : ['head', 'base'];
  const otherRole = roles.pair(item.roleKey)[to];
  const causes = new Set(
    item[from].map((fact) => {
      const id = fact.node.permission.id;
      const other = sides[to].permissions.get(id);
      if (!other && sides[to].inactive.has(id)) {
        return item.kind === 'lost' ? 'deactivated' : 'activated';
      }
      return item.kind === 'lost'
        ? lostCause(item, other, otherRole)
        : gainedCause(item, fact.node, other, otherRole);
    }),
  );
  return causes.size === 1 ? [...causes][0] : undefined;
}

function lostCause(
  item: GrantItem,
  now: PermissionNode | undefined,
  role: WebRole | undefined,
): string | undefined {
  if (!now) return 'removed';
  if (!role) return 'the role was removed';
  if (!now.effective) {
    return now.roles.length === 0
      ? 'the permission has no web role now'
      : 'the parent chain is broken now';
  }
  if (now.permission.table !== item.table)
    return `the permission is now on ${now.permission.table}`;
  if (!now.roles.some((r) => r.id === role.id)) {
    return now.rolesInherited
      ? 'the parent permission no longer has the role'
      : 'the role was taken off the permission';
  }
  if (!now.permission.privileges[item.privilege]) return 'the privilege was turned off';
  if (now.permission.scope !== item.scope) {
    return `the permission is now at ${now.permission.scope} scope`;
  }
  return undefined;
}

function gainedCause(
  item: GrantItem,
  node: PermissionNode,
  before: PermissionNode | undefined,
  role: WebRole | undefined,
): string | undefined {
  if (!before || !role) return undefined;
  if (!before.effective) {
    if (before.roles.length === 0) return 'the permission had no web role';
    const top = node.ancestors.at(-1);
    return top
      ? `the chain under "${top.name}" is now complete`
      : 'the parent chain is now complete';
  }
  if (before.permission.table !== item.table) {
    return `the permission was on ${before.permission.table}`;
  }
  if (!before.roles.some((r) => r.id === role.id)) {
    return before.rolesInherited || node.rolesInherited
      ? 'the parent permission now has the role'
      : 'the role was added to the permission';
  }
  if (!before.permission.privileges[item.privilege]) return 'the privilege was turned on';
  if (before.permission.scope !== item.scope) {
    return `the permission was at ${before.permission.scope} scope`;
  }
  return undefined;
}

export function grantChanges(items: GrantItem[], sides: Sides, roles: RoleMatch): Ranked[] {
  const groups = Map.groupBy(items, (item) =>
    [
      item.kind,
      item.class,
      item.roleKey,
      item.table,
      item.scope,
      item.fromScope ?? '',
      ids(item.base),
      ids(item.head),
      item.notes.join('\0'),
    ].join('\0'),
  );
  return [...groups.values()].map((group) => grantLine(group, sides, roles));
}

const KIND_OF: Record<GrantItem['kind'], (cls: ChangeClass) => ChangeKind> = {
  gained: () => 'grant-gained',
  lost: () => 'grant-lost',
  rows: () => 'grant-rows-changed',
  source: () => 'grant-source-changed',
  scope: (cls) =>
    cls === 'wider' ? 'grant-gained' : cls === 'narrower' ? 'grant-lost' : 'grant-source-changed',
};

function grantLine(group: GrantItem[], sides: Sides, roles: RoleMatch): Ranked {
  const item = group[0]!;
  const privileges = PRIVILEGES.filter((p) => group.some((i) => i.privilege === p));
  const pair = roles.pair(item.roleKey);
  const role = (pair.head ?? pair.base)!;
  const webApiEnabled = sides.head.webApi.get(item.table)?.enabled ?? false;
  const facts = item.kind === 'lost' ? item.base : item.head;

  const names = (list: GrantFact[]) =>
    [...new Set(list.map((f) => f.node.permission.name))].sort(compare).join('", "');
  const sentence = (verb: string, list: GrantFact[]) =>
    grantSentence(
      verb,
      {
        role,
        table: item.table,
        scope: item.scope,
        permission: { name: names(list) },
        ancestors: list[0]!.node.ancestors,
      },
      privileges,
    );
  const subject: Part[] = [
    { strong: role.name },
    ': ',
    { strong: privileges.join(', ') },
    ' on ',
    { code: item.table },
  ];

  let message: Part[];
  switch (item.kind) {
    case 'gained':
      message = sentence('gained', item.head);
      break;
    case 'lost':
      message = sentence('lost', item.base);
      break;
    case 'source':
      message = [...sentence('has', item.head), ` instead of "${names(item.base)}"`];
      item.notes.push('same access');
      break;
    case 'scope':
      message = [
        ...subject,
        ` changed from ${item.fromScope} scope to ${item.scope} scope in "${names(item.head)}"`,
      ];
      break;
    case 'rows':
      message = [
        ...subject,
        ` (${item.scope} scope) may reach other rows, as ${reachChange(item)} in "${names(item.head)}"`,
      ];
      break;
  }
  const inherited = inheritedFrom(facts[0]!.node);
  if (inherited && item.kind !== 'scope') message.push(` (inherits roles from "${inherited}")`);
  for (const note of item.notes) message.push(` (${note})`);
  if (webApiEnabled) message.push(' (Web API enabled)');

  const sources = [
    ...(item.kind === 'gained' ? [] : sourcesOf('base', item.base)),
    ...(item.kind === 'lost' ? [] : sourcesOf('head', item.head)),
  ];
  const change: Change = {
    class: item.class,
    kind: KIND_OF[item.kind](item.class),
    message,
    role: roleRef(role),
    table: item.table,
    scope: item.scope,
    ...(item.fromScope && { fromScope: item.fromScope }),
    privileges,
    webApiEnabled,
    sources,
  };
  return rank(change, role, [
    0,
    0,
    SCOPE_ORDER.indexOf(item.scope),
    item.table,
    PRIVILEGES.indexOf(privileges[0]!),
    facts[0]!.node.permission.name,
  ]);
}

function sourcesOf(side: Side, facts: GrantFact[]): ChangeSource[] {
  const seen = new Map<string, ChangeSource>();
  for (const fact of facts) seen.set(fact.node.permission.id, source(side, fact.node.permission));
  return [...seen.values()].sort((a, b) => compare(a.name, b.name) || compare(a.file, b.file));
}

/** The parent a child permission without roles takes its roles from. */
function inheritedFrom(node: PermissionNode): string | undefined {
  if (!node.rolesInherited) return undefined;
  return node.ancestors.find((a) => a.roleIds.length > 0)?.name;
}

/** What changed in the relationships behind a grant, in a few words. */
function reachChange(item: GrantItem): string {
  if (ids(item.base) !== ids(item.head) || item.base.length > 1 || item.head.length > 1) {
    return 'the relationships of its permissions changed';
  }
  const before = reachDetails(item.base[0]!.node);
  const after = reachDetails(item.head[0]!.node);
  const quote = (value: string | undefined) => (value ? `"${value}"` : 'none');
  const changes: string[] = [];
  for (const [key, label] of [
    ['contactRelationship', 'contact'],
    ['accountRelationship', 'account'],
    ['parentRelationship', 'parent'],
  ] as const) {
    if (before[key] !== after[key]) {
      changes.push(
        `the ${label} relationship changed from ${quote(before[key])} to ${quote(after[key])}`,
      );
    }
  }
  if (JSON.stringify(parentsOf(before)) !== JSON.stringify(parentsOf(after))) {
    const [b, a] = [before.parents[0]?.name, after.parents[0]?.name];
    changes.push(
      b !== a
        ? `the parent permission changed from ${quote(b)} to ${quote(a)}`
        : "a parent permission's scope or relationship changed",
    );
  }
  return changes.join(' and ') || 'its relationships changed';
}

const parentsOf = (reach: Reach) => reach.parents.map((p) => [p.table, p.scope, p.reach]);

/** A table permission that kept its GUID but has a new name. */
export function permissionRenames(items: GrantItem[], sides: Sides): Ranked[] {
  const touched = new Set(
    items.flatMap((i) => [...i.base, ...i.head].map((f) => f.node.permission.id)),
  );
  const changes: Ranked[] = [];
  for (const [id, now] of sides.head.permissions) {
    const before = sides.base.permissions.get(id);
    if (!before || before.permission.name === now.permission.name) continue;
    const same = touched.has(id) ? '' : ' (same access)';
    const change: Change = {
      class: 'neutral',
      kind: 'grant-source-changed',
      message: [`"${before.permission.name}" renamed to "${now.permission.name}"${same}`],
      table: now.permission.table,
      sources: [source('head', now.permission)],
    };
    changes.push(rank(change, undefined, otherOrder(change.kind, now.permission.table)));
  }
  return changes;
}
