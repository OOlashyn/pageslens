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
import type { Change, ChangeClass, ChangeKind, ChangeSource } from './types.js';

// Web roles: which base and head roles are the same one, and what changed about them.

interface RolePair {
  /** The key grants are compared under: the base id, for a role both sides have. */
  key: string;
  base?: WebRole;
  head?: WebRole;
}

export interface RoleMatch {
  keyOf(side: Side, role: WebRole): string;
  pair(key: string): RolePair;
  pairs: RolePair[];
}

/**
 * Pairs base and head roles: by GUID; then the Anonymous Users and Authenticated Users roles by
 * their flag; then by name, when exactly one removed and one added role share it.
 */
export function matchRoles(base: WebRole[], head: WebRole[]): RoleMatch {
  const baseIds = new Set(base.map((r) => r.id));
  const headIds = new Set(head.map((r) => r.id));
  const headToBase = new Map<string, string>();
  let unmatchedBase = base.filter((r) => !headIds.has(r.id));
  let unmatchedHead = head.filter((r) => !baseIds.has(r.id));
  const pairUp = (b: WebRole, h: WebRole) => {
    headToBase.set(h.id, b.id);
    unmatchedBase = unmatchedBase.filter((r) => r !== b);
    unmatchedHead = unmatchedHead.filter((r) => r !== h);
  };
  for (const flag of ['anonymous', 'authenticated'] as const) {
    const b = unmatchedBase.filter((r) => r[flag]);
    const h = unmatchedHead.filter((r) => r[flag]);
    if (b.length === 1 && h.length === 1) pairUp(b[0]!, h[0]!);
  }
  // Iterates the list as it was: pairing replaces unmatchedBase with a new array
  for (const b of unmatchedBase) {
    const sameBase = unmatchedBase.filter((r) => r.name === b.name);
    const sameHead = unmatchedHead.filter((r) => r.name === b.name);
    if (sameBase.length === 1 && sameHead.length === 1) pairUp(b, sameHead[0]!);
  }

  const keyOf = (side: Side, role: WebRole) =>
    side === 'base' ? role.id : (headToBase.get(role.id) ?? role.id);
  const pairs = new Map<string, RolePair>(base.map((r) => [r.id, { key: r.id, base: r }]));
  for (const role of head) {
    const key = keyOf('head', role);
    pairs.set(key, { key, ...pairs.get(key), head: role });
  }
  return { keyOf, pair: (key) => pairs.get(key)!, pairs: [...pairs.values()] };
}

export function roleChanges(roles: RoleMatch, sides: Sides): Ranked[] {
  const changes: Ranked[] = [];
  const add = (
    cls: ChangeClass,
    kind: ChangeKind,
    role: WebRole,
    message: string,
    sources: ChangeSource[],
  ) => {
    const change: Change = { class: cls, kind, message: [message], role: roleRef(role), sources };
    changes.push(rank(change, role, otherOrder(kind)));
  };

  for (const { base, head } of roles.pairs) {
    if (!head) {
      const how = sides.head.inactive.has(base!.id) ? 'deactivated' : 'removed';
      add('neutral', 'role-removed', base!, `Role "${base!.name}" ${how}`, [source('base', base!)]);
      continue;
    }
    if (!base) {
      const how = sides.base.inactive.has(head.id) ? 'activated' : 'added';
      add('neutral', 'role-added', head, `Role "${head.name}" ${how}`, [source('head', head)]);
      continue;
    }
    const sources = [source('head', head)];
    if (base.id !== head.id) {
      const as = base.name === head.name ? '' : ` as "${head.name}"`;
      add(
        'neutral',
        'role-recreated',
        head,
        `Role "${base.name}" recreated with a new id${as}`,
        sources,
      );
    } else if (base.name !== head.name) {
      add(
        'neutral',
        'role-renamed',
        head,
        `Role "${base.name}" renamed to "${head.name}"`,
        sources,
      );
    }
    const flags = [
      ['anonymous', 'the Anonymous Users role', 'every visitor'],
      ['authenticated', 'the Authenticated Users role', 'every signed-in user'],
    ] as const;
    for (const [flag, label, who] of flags) {
      if (!base[flag] && head[flag]) {
        add(
          'wider',
          'role-audience-changed',
          head,
          `"${head.name}" is now ${label}: its grants now apply to ${who}`,
          sources,
        );
      } else if (base[flag] && !head[flag]) {
        add(
          'narrower',
          'role-audience-changed',
          head,
          `"${head.name}" is no longer ${label}: its grants no longer apply to ${who}`,
          sources,
        );
      }
    }
  }
  return changes;
}
