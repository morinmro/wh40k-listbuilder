/**
 * Army rules the rules-text reader can't use, written out by hand: each needs a choice made
 * during the battle, so the pages offer that choice. Only names and numbers live here.
 *
 * Doctrina Imperatives (units with that ability): one Imperative is active for the army.
 * - Protector: ranged weapons get [HEAVY] and +1 BS. Melee attacks against the unit get -1 to
 *   the Hit roll if it is Battleline or within 6" of a friendly Adeptus Mechanicus Battleline unit.
 * - Conqueror: ranged weapons get [ASSAULT] (no effect on the numbers) and melee weapons +1 WS.
 *   Its attacks get +1 AP if it is Battleline or within 6" of one.
 */
import type { Datasheet } from '../shared/types.ts';
import type { AttackBonus } from './bonuses.ts';

export type Imperative = 'protector' | 'conqueror';

/** One army's choices for its army rules. */
export interface ArmyRuleChoices {
  imperative?: Imperative | null;
  /** Units that aren't Battleline are within 6" of a friendly Battleline unit. */
  nearBattleline?: boolean;
}

export const IMPERATIVE_NAMES: Record<Imperative, string> = { protector: 'Protector Imperative', conqueror: 'Conqueror Imperative' };

const SOURCE = 'Doctrina Imperatives';

export const hasImperatives = (sheets: Datasheet[]) => sheets.some((ds) => ds.abilities.some((a) => /^doctrina imperatives$/i.test(a.name)));

/** Does the Battleline part apply to this unit? */
const battlelineClause = (keywords: ReadonlySet<string>, c: ArmyRuleChoices) => keywords.has('battleline') || !!c.nearBattleline;

/** The attack bonuses an Imperative gives a unit with the ability. */
export function imperativeBonuses(c: ArmyRuleChoices, keywords: ReadonlySet<string>): AttackBonus[] {
  if (!c.imperative) return [];
  const rule = IMPERATIVE_NAMES[c.imperative];
  const base = { source: SOURCE, rule, unitKeywords: [], target: null };
  if (c.imperative === 'protector')
    return [
      { ...base, kind: 'Ranged', ability: 'HEAVY' },
      { ...base, kind: 'Ranged', skillMod: 1 },
    ];
  return [{ ...base, kind: 'Melee', skillMod: 1 }, ...(battlelineClause(keywords, c) ? [{ ...base, kind: null, apMod: -1 }] : [])];
}

/** The Hit roll modifier for melee attacks against a unit with the ability (Protector). */
export const imperativeMeleeDefence = (c: ArmyRuleChoices, keywords: ReadonlySet<string>) =>
  c.imperative === 'protector' && battlelineClause(keywords, c) ? -1 : 0;
