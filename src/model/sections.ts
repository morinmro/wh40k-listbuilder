import type { Datasheet } from '../shared/types.ts';
import { hasKeyword } from './faction.ts';

/** Section headings, in the order the official app uses. */
export const SECTIONS = ['Characters', 'Battleline', 'Dedicated Transports', 'Other Datasheets'] as const;
export type Section = (typeof SECTIONS)[number];

export function sectionOf(ds: Datasheet): Section {
  if (ds.isCharacter) return 'Characters';
  if (ds.isBattleline) return 'Battleline';
  if (hasKeyword(ds, 'Dedicated Transport')) return 'Dedicated Transports';
  return 'Other Datasheets';
}
