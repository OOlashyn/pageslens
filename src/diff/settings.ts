import { settingValue, unknownReason, unknownValue } from '../graph/describe.js';
import type { SiteSetting } from '../model/schema.js';
import { otherOrder, rank, source, type Ranked, type Sides } from './changes.js';
import type { Change, ChangeClass } from './types.js';

// The closed list of site settings `diff` reads, and which direction widens access.

type SettingRule =
  | { name: string; type: 'flag'; widerWhen: 'on' | 'off'; default: boolean }
  | { name: string; type: 'origins' };

/** The settings diff reads, each with the direction that widens access. */
export const DIFF_SETTINGS: SettingRule[] = [
  { name: 'Authentication/Registration/Enabled', type: 'flag', widerWhen: 'on', default: true },
  {
    name: 'Authentication/Registration/OpenRegistrationEnabled',
    type: 'flag',
    widerWhen: 'on',
    default: true,
  },
  {
    name: 'Authentication/Registration/RequiresInvitation',
    type: 'flag',
    widerWhen: 'off',
    default: false,
  },
  { name: 'Webapi/error/innererror', type: 'flag', widerWhen: 'on', default: false },
  { name: 'HTTP/Access-Control-Allow-Origin', type: 'origins' },
];

export function settingChanges(sides: Sides): Ranked[] {
  const changes: Ranked[] = [];
  for (const rule of DIFF_SETTINGS) {
    const before = sides.base.settings.get(rule.name.toLowerCase());
    const after = sides.head.settings.get(rule.name.toLowerCase());
    const add = (cls: ChangeClass, message: string) => {
      const kind = cls === 'wider' ? 'setting-wider' : 'setting-narrower';
      const sources = after ? [source('head', after)] : before ? [source('base', before)] : [];
      const change: Change = { class: cls, kind, message: [message], setting: rule.name, sources };
      changes.push(rank(change, undefined, otherOrder(kind, rule.name)));
    };

    if (before?.unknown || after?.unknown) {
      if (before?.unknown && after?.unknown && sameVariable(before, after)) continue;
      if (after?.unknown) {
        add('wider', `${unknownValue(after)}: was ${describeSetting(rule, before)}`);
      } else {
        // Narrower only when the known value is the closed end: off where on widens, no origins
        const closed =
          rule.type === 'flag'
            ? flagOn(rule, after) !== (rule.widerWhen === 'on')
            : origins(after).length === 0;
        add(
          closed ? 'narrower' : 'wider',
          `${rule.name} is now ${describeSetting(rule, after)}: ${wasUnknown(before!)}`,
        );
      }
      continue;
    }

    if (rule.type === 'flag') {
      if (flagOn(rule, before) === flagOn(rule, after)) continue;
      const turned = flagOn(rule, after) ? 'on' : 'off';
      add(
        turned === rule.widerWhen ? 'wider' : 'narrower',
        `${rule.name} turned ${turned}: was ${describeSetting(rule, before)}, now ${describeSetting(rule, after)}`,
      );
    } else {
      const b = origins(before);
      const a = origins(after);
      if (!b.includes('*') && a.includes('*')) {
        add('wider', `${rule.name} now allows any origin (*)`);
      } else if (b.includes('*') && !a.includes('*')) {
        add('narrower', `${rule.name} no longer allows any origin: now ${a.join(', ') || 'none'}`);
      } else if (!a.includes('*')) {
        const added = a.filter((o) => !b.includes(o));
        const removed = b.filter((o) => !a.includes(o));
        if (added.length > 0) add('wider', `${rule.name} now also allows ${added.join(', ')}`);
        if (removed.length > 0)
          add('narrower', `${rule.name} no longer allows ${removed.join(', ')}`);
      }
    }
  }
  return changes;
}

function flagOn(
  rule: Extract<SettingRule, { type: 'flag' }>,
  setting: SiteSetting | undefined,
): boolean {
  const value = (setting ? (setting.value?.trim() ?? '') : String(rule.default)).toLowerCase();
  return rule.default ? value !== 'false' : value === 'true';
}

function origins(setting: SiteSetting | undefined): string[] {
  return (setting?.value ?? '')
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
}

function describeSetting(rule: SettingRule, setting: SiteSetting | undefined): string {
  if (setting) return settingValue(setting);
  return rule.type === 'flag' ? `not set (defaults to ${rule.default})` : 'not set';
}

/** What base had: `it came from environment variable V, which a download doesn't include`. */
export function wasUnknown(setting: SiteSetting): string {
  return `it came from environment variable ${setting.variable ?? ''}, ${unknownReason(setting)}`;
}

/** Both settings take their value from the same environment variable. */
export function sameVariable(a: SiteSetting | undefined, b: SiteSetting | undefined): boolean {
  return (a?.variable ?? '').toLowerCase() === (b?.variable ?? '').toLowerCase();
}
