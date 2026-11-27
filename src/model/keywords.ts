/**
 * Keywords a list's detachments give its units (Battleline, Character), on top of
 * their datasheets. List rules (copy limits, categories, Warlord, enhancements) use
 * these instead of reading the datasheet alone.
 */
import type { Datasheet, Detachment, KeywordGrant } from '../shared/types.ts';
import type { ArmyList, ListUnit } from './list.ts';
import type { FactionIndex } from './faction.ts';
import { selectedDetachments } from './rules.ts';

export interface GrantState {
  grant: KeywordGrant;
  detachment: Detachment;
  /** False while a condition isn't met (e.g. the Warlord isn't the right unit). */
  active: boolean;
  /** Why it isn't active. */
  reason: string | null;
}

/** Keyword grants from the list's chosen detachments, and whether each applies. */
export function listGrants(list: ArmyList, f: FactionIndex): GrantState[] {
  const warlordDs = list.units.find((u) => u.isWarlord)?.datasheetId ?? null;
  return selectedDetachments(list, f).flatMap((detachment) =>
    (detachment.keywordGrants ?? []).map((grant) => {
      const active = !grant.warlord || (!!warlordDs && grant.warlord.datasheetIds.includes(warlordDs));
      return {
        grant,
        detachment,
        active,
        reason: active ? null : `needs a ${titleCase(grant.warlord!.text)} as Warlord`,
      };
    }),
  );
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

/** Battleline / Character from a datasheet's own keywords. */
const own = (ds: Datasheet, keyword: string) => (keyword === 'Battleline' ? ds.isBattleline : keyword === 'Character' ? ds.isCharacter : false);

export interface GrantedKeyword {
  keyword: string;
  /** "Bridgehead Strike" */
  source: string;
  grant: KeywordGrant;
}

/**
 * Keywords granted to this unit. Grants the player picks units for count only for picked
 * units; without a unit, only grants that cover every copy of the datasheet count.
 */
export function grantedKeywords(states: GrantState[], ds: Datasheet, unit?: ListUnit): GrantedKeyword[] {
  const out: GrantedKeyword[] = [];
  for (const s of states) {
    if (!s.active || !s.grant.datasheetIds.includes(ds.id) || own(ds, s.grant.keyword)) continue;
    if (s.grant.choose && !unit?.keywordPicks?.includes(s.grant.id)) continue;
    if (out.some((g) => g.keyword === s.grant.keyword)) continue;
    out.push({ keyword: s.grant.keyword, source: s.detachment.name, grant: s.grant });
  }
  return out;
}

export interface UnitKeywords {
  isBattleline: boolean;
  isCharacter: boolean;
  granted: GrantedKeyword[];
}

export function unitKeywords(states: GrantState[], ds: Datasheet, unit?: ListUnit): UnitKeywords {
  const granted = grantedKeywords(states, ds, unit);
  const has = (k: string) => own(ds, k) || granted.some((g) => g.keyword === k);
  return { isBattleline: has('Battleline'), isCharacter: has('Character'), granted };
}

/** Grants the player can pick this datasheet for, from the chosen detachments. */
export function pickableGrants(states: GrantState[], ds: Datasheet): GrantState[] {
  return states.filter((s) => s.grant.choose && s.grant.datasheetIds.includes(ds.id) && !own(ds, s.grant.keyword));
}

/** Copy limit of a datasheet in this list. */
export function listCopyLimit(states: GrantState[], ds: Datasheet): number {
  if (ds.isEpicHero) return 1;
  return unitKeywords(states, ds).isBattleline ? 6 : 3;
}

/** Datasheets this list treats as Battleline only because of a grant that isn't active yet. */
export function inactiveBattleline(states: GrantState[], ds: Datasheet): GrantState | null {
  if (ds.isBattleline) return null;
  return states.find((s) => !s.active && s.grant.keyword === 'Battleline' && s.grant.datasheetIds.includes(ds.id)) ?? null;
}
