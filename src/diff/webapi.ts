import { PRIVILEGES } from '../graph/access.js';
import { unknownValue, type Part } from '../graph/describe.js';
import type { WebApiTable } from '../graph/webapi.js';
import type { SiteSetting, WebRole } from '../model/schema.js';
import {
  audienceOrder,
  compareOrder,
  otherOrder,
  rank,
  source,
  type Ranked,
  type Side,
  type Sides,
} from './changes.js';
import { sameVariable, wasUnknown } from './settings.js';
import type { Change, ChangeClass, ChangeKind } from './types.js';

// The Web API: tables enabled or disabled, and the fields it exposes.

export function webApiChanges(sides: Sides): Ranked[] {
  const tables = [...new Set([...sides.base.webApi.keys(), ...sides.head.webApi.keys()])];
  const changes: Ranked[] = [];
  for (const table of tables) {
    const before = sides.base.webApi.get(table);
    const after = sides.head.webApi.get(table);
    const add = (
      cls: ChangeClass,
      kind: ChangeKind,
      message: Part[],
      about: WebApiTable,
      setting: SiteSetting | undefined,
      extra: Partial<Change> = {},
    ) => {
      const side: Side = about === after ? 'head' : 'base';
      const change: Change = {
        class: cls,
        kind,
        message,
        table,
        ...extra,
        sources: setting ? [source(side, setting)] : [],
      };
      changes.push(rank(change, mostExposed(about), otherOrder(kind, table)));
    };

    // A download doesn't include an environment variable's value: a change to or from an unknown
    // value is wider unless it's shown narrower (specs/0007)
    if (before?.unknown.enabled || after?.unknown.enabled) {
      const was = before?.enabledSetting;
      const now = after?.enabledSetting;
      if (before?.unknown.enabled && after?.unknown.enabled && sameVariable(was, now)) continue;
      if (after?.unknown.enabled) {
        if (!before?.enabled) {
          add(
            'wider',
            'webapi-enabled',
            ['the Web API may now be enabled on ', { code: table }, `: ${unknownValue(now!)}`],
            after,
            now,
          );
        }
      } else if (after?.enabled) {
        add(
          'wider',
          'webapi-enabled',
          [
            'the Web API is now enabled on ',
            { code: table },
            `: ${wasUnknown(was!)}`,
            fieldsNote(after),
            callersNote(after),
          ],
          after,
          now,
        );
      } else {
        add(
          'narrower',
          'webapi-disabled',
          ['the Web API is no longer enabled on ', { code: table }, `: ${wasUnknown(was!)}`],
          before!,
          now ?? was,
        );
      }
      continue;
    }

    if (!before?.enabled && after?.enabled) {
      add(
        'wider',
        'webapi-enabled',
        ['the Web API is now enabled on ', { code: table }, fieldsNote(after), callersNote(after)],
        after,
        after.enabledSetting,
      );
    } else if (before?.enabled && !after?.enabled) {
      add(
        'narrower',
        'webapi-disabled',
        ['the Web API is no longer enabled on ', { code: table }],
        before,
        before.enabledSetting,
      );
    } else if (before?.enabled && after?.enabled) {
      const setting = after.fieldsSetting ?? before.fieldsSetting;
      const on: Part[] = ['the Web API on ', { code: table }];
      if (before.unknown.fields || after.unknown.fields) {
        const was = before.fieldsSetting;
        const now = after.fieldsSetting;
        if (before.unknown.fields && after.unknown.fields && sameVariable(was, now)) continue;
        if (after.unknown.fields) {
          add(
            'wider',
            'webapi-fields-wider',
            [...on, ` may now expose other columns: ${unknownValue(now!)}`],
            after,
            now,
          );
        } else {
          const exposed = after.wildcard ? 'every column (fields = *)' : after.fields.join(', ');
          const narrower = after.fields.length === 0;
          add(
            narrower ? 'narrower' : 'wider',
            narrower ? 'webapi-fields-narrower' : 'webapi-fields-wider',
            [
              ...on,
              narrower ? ' now exposes no columns' : ` now exposes ${exposed}`,
              `: ${wasUnknown(was!)}`,
            ],
            after,
            now ?? was,
          );
        }
      } else if (!before.wildcard && after.wildcard) {
        add(
          'wider',
          'webapi-fields-wider',
          [...on, ' now exposes every column (fields = *)'],
          after,
          setting,
        );
      } else if (before.wildcard && !after.wildcard) {
        const now = after.fields.length > 0 ? after.fields.join(', ') : 'none';
        add(
          'narrower',
          'webapi-fields-narrower',
          [...on, ` no longer exposes every column: fields are now ${now}`],
          after,
          setting,
        );
      } else if (!after.wildcard) {
        const lower = (fields: string[]) => fields.map((f) => f.toLowerCase());
        const added = lower(after.fields).filter((f) => !lower(before.fields).includes(f));
        const removed = lower(before.fields).filter((f) => !lower(after.fields).includes(f));
        if (added.length > 0) {
          add(
            'wider',
            'webapi-fields-wider',
            [...on, ` now also exposes ${added.join(', ')}`],
            after,
            setting,
            { fields: added },
          );
        }
        if (removed.length > 0) {
          add(
            'narrower',
            'webapi-fields-narrower',
            [...on, ` no longer exposes ${removed.join(', ')}`],
            after,
            setting,
            { fields: removed },
          );
        }
      }
    }
  }
  return changes;
}

function fieldsNote(table: WebApiTable): string {
  return table.wildcard ? ' for every column (fields = *)' : '';
}

function callersNote(table: WebApiTable): string {
  if (table.callers.length === 0) return '; no role has a table permission on it';
  const callers = [...table.callers].sort((a, b) =>
    compareOrder(audienceOrder(a.role), audienceOrder(b.role)),
  );
  const list = callers.map(
    (c) => `${c.role.name} (${PRIVILEGES.filter((p) => c.privileges[p]).join(', ')})`,
  );
  return `; callers: ${list.join(', ')}`;
}

/** The caller whose grants reach the most people, so the change sorts with that audience. */
function mostExposed(table: WebApiTable): WebRole | undefined {
  return table.callers
    .map((c) => c.role)
    .sort((a, b) => compareOrder(audienceOrder(a), audienceOrder(b)))[0];
}
