import type { Datasheet } from '../shared/types.ts';
import { hasKeyword } from './faction.ts';

/** Section headings, in the order the official app uses. */
export const SECTIONS = ['Characters', 'Battleline', 'Dedicated Transports', 'Other Datasheets'] as const;
export type Section = (typeof SECTIONS)[number];

/**
 * Finer groups for browsing units. The official sections stay for the unit list and
 * export; here Epic Heroes get their own group and "Other Datasheets" is split by
 * unit-type keyword, first match wins (a Vehicle Walker is a Walker).
 */
const TYPE_GROUPS: [keyword: string, group: string][] = [
  ['Fortification', 'Fortifications'],
  ['Aircraft', 'Aircraft'],
  ['Walker', 'Walkers'],
  ['Vehicle', 'Vehicles'],
  ['Monster', 'Monsters'],
  ['Mounted', 'Mounted'],
  ['Beast', 'Beasts & Swarms'],
  ['Swarm', 'Beasts & Swarms'],
  ['Infantry', 'Infantry'],
];

/** Display order for the groups (independent of the first-match order above). */
export const BROWSER_GROUPS = [
  'Epic Heroes', 'Characters', 'Battleline', 'Infantry', 'Walkers', 'Mounted', 'Vehicles',
  'Monsters', 'Beasts & Swarms', 'Dedicated Transports', 'Aircraft', 'Fortifications', 'Other',
] as const;

export function browserGroupOf(ds: Datasheet): string {
  if (ds.isEpicHero) return 'Epic Heroes';
  const section = sectionOf(ds);
  if (section !== 'Other Datasheets') return section;
  return TYPE_GROUPS.find(([kw]) => hasKeyword(ds, kw))?.[1] ?? 'Other';
}

export function sectionOf(ds: Datasheet): Section {
  if (ds.isCharacter) return 'Characters';
  if (ds.isBattleline) return 'Battleline';
  if (hasKeyword(ds, 'Dedicated Transport')) return 'Dedicated Transports';
  return 'Other Datasheets';
}
