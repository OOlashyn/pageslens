import { plain } from '../graph/describe.js';
import { compareText as compare } from '../model/normalize.js';
import type { WebRole } from '../model/schema.js';
import type { SiteFacts } from './facts.js';
import {
  CHANGE_CLASSES,
  CHANGE_KINDS,
  type Audience,
  type Change,
  type ChangeKind,
} from './types.js';

// What the parts of `diff` share: the two sides, and how a change is ranked in the output.

/** A side of the comparison. */
export type Side = 'base' | 'head';

/** What each side gives access to. */
export type Sides = Record<Side, SiteFacts>;

/** A change with its sort key: class, audience, role, then what the change is about. */
export interface Ranked {
  change: Change;
  order: (string | number)[];
}

export function compareOrder(a: (string | number)[], b: (string | number)[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? '';
    const y = b[i] ?? '';
    const d =
      typeof x === 'number' && typeof y === 'number' ? x - y : compare(String(x), String(y));
    if (d !== 0) return d;
  }
  return 0;
}

function audienceOf(role: WebRole): Audience {
  return role.anonymous ? 'anonymous' : role.authenticated ? 'authenticated' : 'role';
}

const AUDIENCE_ORDER: Audience[] = ['anonymous', 'authenticated', 'role'];

/** Most exposed first: Anonymous Users, Authenticated Users, other roles by name, then no role. */
export function audienceOrder(role: WebRole | undefined): (string | number)[] {
  return role ? [AUDIENCE_ORDER.indexOf(audienceOf(role)), role.name] : [AUDIENCE_ORDER.length, ''];
}

export function rank(
  change: Change,
  about: WebRole | undefined,
  rest: (string | number)[],
): Ranked {
  return {
    change,
    order: [
      CHANGE_CLASSES.indexOf(change.class),
      ...audienceOrder(about),
      ...rest,
      plain(change.message),
    ],
  };
}

/** Non-grant changes sort after a role's grants, by kind, then by table or setting. */
export function otherOrder(kind: ChangeKind, subject = ''): (string | number)[] {
  return [1, CHANGE_KINDS.indexOf(kind), 0, subject];
}

export function roleRef(role: WebRole): NonNullable<Change['role']> {
  return { id: role.id, name: role.name, audience: audienceOf(role) };
}

export function source(side: Side, record: { id: string; name: string; source: { file: string } }) {
  return { side, recordId: record.id, name: record.name, file: record.source.file };
}
