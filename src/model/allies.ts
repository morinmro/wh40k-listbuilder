/**
 * Allies: faction rules that let an army include units from another faction
 * ("...even if they do not have the Faction keyword you selected"). The four rules
 * in the data, as written:
 *
 *  Assigned Agents  every model IMPERIUM -> Agents of the Imperium units, capped per
 *                   battle size by Retinue / Character / Requisitioned (1/1/1, 2/2/1, 3/3/2);
 *                   Dedicated Transports must start with a unit embarked.
 *  Freeblades       every model IMPERIUM -> 1 Titanic Imperial Knight or up to 3 Armigers.
 *  Dreadblades      every model CHAOS -> 1 Titanic Chaos Knight or up to 3 War Dogs.
 *  Daemonic Pact    every model CHAOS KNIGHTS or HERETIC ASTARTES -> Legiones Daemonica
 *                   units up to 250 / 500 / 750 pts; per god, non-Battleline <= Battleline.
 *  Knights and daemons included this way can't be the Warlord or take Enhancements.
 */
import type { Datasheet, FactionData } from '../shared/types.ts';

export type AllyRuleId = 'agents' | 'freeblades' | 'dreadblades' | 'pact';

export interface AllyRule {
  id: AllyRuleId;
  name: string;
  /** Faction the allied units come from. */
  sourceFaction: string;
  /** Every model in the army needs one of these keywords. */
  requires: string[];
  /** No Warlord and no Enhancements for these allies. */
  noWarlordOrEnhancements: boolean;
  /** Short limit summary for the unit browser. */
  limits: (battleSize: number) => string;
}

const hasKw = (ds: Datasheet, kw: string) => ds.keywords.some((k) => k.keyword.toLowerCase() === kw.toLowerCase());

export const AGENT_LIMITS: Record<number, { Retinue: number; Character: number; Requisitioned: number }> = {
  1000: { Retinue: 1, Character: 1, Requisitioned: 1 },
  2000: { Retinue: 2, Character: 2, Requisitioned: 1 },
  3000: { Retinue: 3, Character: 3, Requisitioned: 2 },
};
export const PACT_POINTS: Record<number, number> = { 1000: 250, 2000: 500, 3000: 750 };
export const PACT_GODS = ['Khorne', 'Tzeentch', 'Nurgle', 'Slaanesh'];

export const ALLY_RULES: AllyRule[] = [
  {
    id: 'agents', name: 'Assigned Agents', sourceFaction: 'AoI', requires: ['Imperium'], noWarlordOrEnhancements: false,
    limits: (s) => {
      const l = AGENT_LIMITS[s] ?? AGENT_LIMITS[2000]!;
      return `Retinue ${l.Retinue} · Character ${l.Character} · Requisitioned ${l.Requisitioned}`;
    },
  },
  {
    id: 'freeblades', name: 'Freeblades', sourceFaction: 'QI', requires: ['Imperium'], noWarlordOrEnhancements: true,
    limits: () => '1 Titanic or up to 3 Armigers',
  },
  {
    id: 'dreadblades', name: 'Dreadblades', sourceFaction: 'QT', requires: ['Chaos'], noWarlordOrEnhancements: true,
    limits: () => '1 Titanic or up to 3 War Dogs',
  },
  {
    id: 'pact', name: 'Daemonic Pact', sourceFaction: 'CD', requires: ['Chaos Knights', 'Heretic Astartes'], noWarlordOrEnhancements: true,
    limits: (s) => `up to ${PACT_POINTS[s] ?? 500} pts`,
  },
];

/** Allies this faction can take: its units broadly carry the required keyword, and it isn't the source itself. */
export function availableAllyRules(native: FactionData): AllyRule[] {
  const units = native.datasheets.filter((d) => !d.isLegends);
  if (!units.length) return [];
  return ALLY_RULES.filter((r) => {
    if (r.sourceFaction === native.id) return false;
    const qualifying = units.filter((d) => r.requires.some((kw) => hasKw(d, kw))).length;
    return qualifying / units.length > 0.5;
  });
}

/** The units a rule offers from its source faction. */
export function allyPool(rule: AllyRule, source: FactionData): Datasheet[] {
  const ds = source.datasheets;
  switch (rule.id) {
    case 'agents':
      return ds.filter((d) => ['Retinue', 'Character', 'Requisitioned', 'Dedicated Transport'].some((k) => hasKw(d, k)));
    case 'freeblades':
      return ds.filter((d) => hasKw(d, 'Titanic') || isArmiger(d));
    case 'dreadblades':
      return ds.filter((d) => hasKw(d, 'Titanic') || isWarDog(d));
    case 'pact':
      return ds;
  }
}

export const isArmiger = (d: Datasheet) => d.keywords.some((k) => /^armiger\b/i.test(k.keyword));
export const isWarDog = (d: Datasheet) => d.keywords.some((k) => /^war dog\b/i.test(k.keyword));
export const isTitanic = (d: Datasheet) => hasKw(d, 'Titanic');
export const agentCategory = (d: Datasheet): 'Retinue' | 'Character' | 'Requisitioned' | 'Dedicated Transport' | null =>
  hasKw(d, 'Dedicated Transport') ? 'Dedicated Transport'
    : hasKw(d, 'Character') ? 'Character'
    : hasKw(d, 'Retinue') ? 'Retinue'
    : hasKw(d, 'Requisitioned') ? 'Requisitioned'
    : null;
export { hasKw as datasheetHasKeyword };
