/**
 * List vs list: every unit of one list attacking every unit of another, using the
 * combat engine. This file builds the inputs (targets from a list, which weapons each
 * attacker uses against each target) and summarises the results.
 */
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { unitPoints } from '../model/points.ts';
import { cardSignature } from '../export/cards.ts';
import { diceMean, percentile, simulate, targetModels, weaponConfig, type SimResult, type Situation, type Target, type Weapon } from './engine.ts';
import { attackerUnits, attackerWeapons, defaultCount, listUnitTarget, toWeapon, type AppliedGrant, type AttackerUnit, type AttackerWeapon } from './units.ts';
import { applyAttackBonuses, bonusesFor, listAttackBonuses, type AttackBonus } from './bonuses.ts';
import { hasImperatives, imperativeBonuses, imperativeMeleeDefence, type ArmyRuleChoices } from './armyRules.ts';
import { keywordLookup } from '../model/extraKeywords.ts';

export type Phase = Situation['phase'];

/** Units of a list as they appear in the matrix: one entry per unit, or per set of identical units. */
interface UnitGroup {
  units: AttackerUnit[];
  label: string;
}

/**
 * Same datasheet, size, composition, wargear, enhancement and keyword picks, for the unit
 * and each attached Leader (as for combined cards in the printed roster).
 */
const groupSignature = (a: AttackerUnit) => a.members.map((m) => cardSignature(m.unit)).join('|');

export function unitGroups(list: ArmyList, f: FactionIndex, combine: boolean): UnitGroup[] {
  const groups: UnitGroup[] = [];
  const bySig = new Map<string, UnitGroup>();
  for (const a of attackerUnits(list, (id) => f.datasheets.get(id))) {
    const sig = combine ? groupSignature(a) : a.uid;
    const g = bySig.get(sig);
    if (g) g.units.push(a);
    else {
      const ng = { units: [a], label: '' };
      bySig.set(sig, ng);
      groups.push(ng);
    }
  }
  if (!combine) {
    for (const g of groups) g.label = g.units[0]!.label;
    return groups;
  }
  // "Tempestus Scions (5) ×4"; groups that still share a name are numbered.
  const base = (g: UnitGroup) => {
    const name = g.units[0]!.label.replace(/ #\d+$/, '');
    return g.units.length > 1 ? `${name} ×${g.units.length}` : name;
  };
  const totals = new Map<string, number>();
  for (const g of groups) totals.set(base(g), (totals.get(base(g)) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const g of groups) {
    const b = base(g);
    if ((totals.get(b) ?? 0) < 2) g.label = b;
    else {
      const i = (seen.get(b) ?? 0) + 1;
      seen.set(b, i);
      g.label = `${b} #${i}`;
    }
  }
  return groups;
}

/** A unit of the defending list (with any attached Leaders) as a target; or identical units. */
export interface MatchTarget {
  uid: string;
  /** Every unit this entry stands for (its first is `uid`). */
  uids?: string[];
  label: string;
  /** How many identical units this entry stands for. */
  copies: number;
  target: Target;
  /** Points of one unit (the average when repeat copies cost more). */
  points: number;
  /** Points of each unit. */
  pointsEach: number[];
  models: number;
  wounds: number;
  /** From its army's rules (e.g. the Protector Imperative): added to melee attacks' Hit roll against it. */
  meleeHitMod?: number;
}

/** Each unit of the list at its real size and composition, with its attached Leaders. */
export function listTargets(list: ArmyList, f: FactionIndex, combine = false, rules: ArmyRuleChoices = {}): MatchTarget[] {
  const keywordsOf = keywordLookup(list, f);
  return unitGroups(list, f, combine).map((grp) => {
    const a = grp.units[0]!;
    const sheets = a.members.map((m) => m.ds);
    const meleeHitMod = hasImperatives(sheets) ? imperativeMeleeDefence(rules, new Set(a.members.flatMap((m) => [...keywordsOf(m.unit)]))) : 0;
    const target = listUnitTarget(grp.label, a.members, keywordsOf);
    const groups = target.groups;
    const pointsEach = grp.units.map((u) => u.members.reduce((s, m) => s + unitPoints(list, m.unit, f).total, 0));
    return {
      uid: a.uid,
      uids: grp.units.map((u) => u.uid),
      label: grp.label,
      copies: grp.units.length,
      target,
      points: pointsEach.reduce((s, p) => s + p, 0) / pointsEach.length,
      pointsEach,
      models: targetModels(target),
      wounds: groups.reduce((s, g) => s + g.count * g.wounds, 0),
      ...(meleeHitMod ? { meleeHitMod } : {}),
    };
  });
}

/**
 * Rough expected wounds lost from one model's attacks with this weapon: used only to
 * choose a firing mode or melee weapon, not for the results.
 */
export function expectedDamage(w: Weapon, target: Target, sit: Situation): number {
  const cfg = weaponConfig({ ...w, count: 1 }, target, sit);
  const share = (table: number[], v: number) => table.slice(1).filter((x) => x === v).length / 6;
  const attacks = Math.max(0, diceMean(w.attacks) + cfg.flatBonus + (cfg.rapid ? diceMean(cfg.rapid) : 0));
  const crit = cfg.torrent ? 0 : share(cfg.hitTable, 2);
  const hit = cfg.torrent ? 1 : share(cfg.hitTable, 1);
  const extra = cfg.sustained ? attacks * crit * diceMean(cfg.sustained) : 0;
  const rolled = attacks * (hit + (cfg.lethal ? 0 : crit)) + extra;
  const autoWounds = cfg.lethal ? attacks * crit : 0;
  const wound = share(cfg.woundTable, 1);
  const critWound = share(cfg.woundTable, 2);
  const mortals = cfg.dev ? rolled * critWound : 0;
  const wounds = rolled * (wound + (cfg.dev ? 0 : critWound)) + autoWounds;
  const g = target.groups[0];
  if (!g) return 0;
  const fail = cfg.saveTables[0]!.slice(1).filter(Boolean).length / 6;
  const perHit = Math.min(g.wounds, Math.max(1, diceMean(w.damage) + cfg.melta + cfg.damageMod));
  return (wounds * fail + mortals) * perHit;
}

const isExtraAttacks = (w: AttackerWeapon) => w.profiles.some((p) => /extra attacks/i.test(p.abilitiesHtml));

/** The best firing mode of a weapon against this target. */
function bestProfile(w: AttackerWeapon, target: Target, sit: Situation): { weapon: Weapon; score: number } | null {
  let best: { weapon: Weapon; score: number } | null = null;
  for (const p of w.profiles) {
    const weapon = toWeapon(p, 1);
    if (!weapon) continue;
    const score = expectedDamage(weapon, target, sit);
    if (!best || score > best.score) best = { weapon, score };
  }
  return best;
}

/**
 * The weapons an attacker uses against a target in a phase.
 * - Shooting: every ranged weapon (pistols only on models with no other gun), in its best mode.
 * - Fight: each model fights with its best melee weapon against this target, plus any Extra
 *   Attacks weapons. Within a model type, the models carrying the best weapon use it, then
 *   those carrying the next best, until every model of the type is fighting.
 */
export function chooseWeapons(weapons: AttackerWeapon[], phase: Phase, target: Target, sit: Situation): Weapon[] {
  const kind = phase === 'fight' ? 'Melee' : 'Ranged';
  const own = weapons.filter((w) => w.kind === kind);
  const best = new Map(own.map((w) => [w, bestProfile(w, target, sit)] as const));
  const counts = new Map<AttackerWeapon, number>();
  if (kind === 'Ranged') {
    for (const w of own) counts.set(w, defaultCount(w, weapons));
  } else {
    // Model types are per unit (the key starts with the list unit's id).
    const unitOf = (w: AttackerWeapon) => w.key.split(':')[0]!;
    const types = new Set(own.flatMap((w) => [...w.parts.keys()].map((part) => `${unitOf(w)}\u0000${part}`)));
    for (const t of types) {
      const [unit, part] = t.split('\u0000') as [string, string];
      const carried = own.filter((w) => unitOf(w) === unit && (w.parts.get(part) ?? 0) > 0);
      const ranked = carried.filter((w) => !isExtraAttacks(w)).sort((a, b) => (best.get(b)?.score ?? 0) - (best.get(a)?.score ?? 0));
      // Models of this type; unknown -> as many as carry the best weapon (only it is used).
      let left = ranked[0]?.partModels?.get(part) ?? ranked[0]?.parts.get(part) ?? 0;
      for (const w of ranked) {
        const n = Math.min(w.parts.get(part)!, left);
        if (n > 0) counts.set(w, (counts.get(w) ?? 0) + n);
        left -= n;
        if (left <= 0) break;
      }
      for (const w of carried.filter(isExtraAttacks)) counts.set(w, (counts.get(w) ?? 0) + w.parts.get(part)!);
    }
  }
  const out: Weapon[] = [];
  for (const w of own) {
    const n = counts.get(w) ?? 0;
    const b = best.get(w);
    if (n > 0 && b) out.push({ ...b.weapon, count: n });
  }
  return out;
}

/** One attacker against one target. */
export interface MatchJob {
  a: number;
  t: number;
  weapons: Weapon[];
  target: Target;
  sit: Situation;
  /** Same key, same result: lets unchanged pairings reuse earlier results. */
  key: string;
}

// ------------------------------------------------------------------ per-unit options

/** Settings for one attacking unit, on top of the page's (booleans replace, modifiers add). */
export type AttackerOptions = Partial<
  Pick<
    Situation,
    | 'halfRange' | 'stationary' | 'charged' | 'skillMod' | 'hitMod' | 'woundMod' | 'attacksMod' | 'strengthMod' | 'apMod'
    | 'damageMod' | 'rerollHits' | 'rerollWounds' | 'critHitOn' | 'lethalHits' | 'sustainedHits' | 'devastatingWounds'
  >
> & {
  /** Conditional ability bonuses ticked for this unit (keys from `conditionKey`). */
  conditions?: string[];
};

/** Settings for one target unit: what happens to attacks against it. */
export interface DefenderOptions {
  cover?: boolean;
  /** e.g. -1: "subtract 1 from the Hit roll" for attacks against it. */
  hitMod?: number;
  woundMod?: number;
  /** +1 worsens the attacks' AP (AP-2 becomes AP-1). */
  apMod?: number;
  /** -1: "subtract 1 from the Damage characteristic". */
  damageMod?: number;
  /** +1 improves its save rolls. */
  saveMod?: number;
  invuln?: number | null;
  fnp?: number | null;
}

const ADDED = ['skillMod', 'hitMod', 'woundMod', 'attacksMod', 'strengthMod', 'apMod', 'damageMod', 'saveMod'] as const;

/**
 * The situation for one pairing: the page's settings, then the attacker's (booleans and
 * choices replace, modifiers add), then the target's. The engine caps the Hit and Wound
 * roll modifiers after everything is added.
 */
export function pairSituation(sit: Situation, a: AttackerOptions = {}, d: DefenderOptions = {}): Situation {
  const out: Situation = { ...sit };
  for (const [k, v] of Object.entries(a))
    if (v !== undefined && k !== 'conditions' && !(ADDED as readonly string[]).includes(k)) (out as unknown as Record<string, unknown>)[k] = v;
  for (const k of ADDED) out[k] = sit[k] + ((a as Record<string, number | undefined>)[k] ?? 0) + ((d as Record<string, number | undefined>)[k] ?? 0);
  if (d.cover !== undefined) out.cover = d.cover;
  return out;
}

/** The target with invulnerable save and Feel No Pain overrides (the better value wins). */
export function defendedTarget(t: Target, d: DefenderOptions = {}): Target {
  if (d.invuln == null && d.fnp == null) return t;
  return {
    ...t,
    groups: t.groups.map((g) => ({
      ...g,
      invuln: d.invuln != null && (g.invuln == null || d.invuln < g.invuln) ? d.invuln : g.invuln,
      fnp: d.fnp != null && (g.fnp == null || d.fnp < g.fnp) ? d.fnp : g.fnp,
    })),
  };
}

/** Options for a phase, by unit uid. */
export type OptionsByUnit<T> = Record<string, T>;

/** Options set on any of the units an entry stands for (combined entries share them). */
export function entryOptions<T extends object>(opts: OptionsByUnit<T>, uid: string, uids?: string[]): T {
  return opts[uid] ?? (uids ?? []).map((u) => opts[u]).find(Boolean) ?? ({} as T);
}

export interface MatchAttacker {
  uid: string;
  label: string;
  /** How many identical units this entry stands for. */
  copies: number;
  weapons: AttackerWeapon[];
  /** Weapon abilities given by the unit's or its Leaders' abilities (already in `weapons`). */
  grants: AppliedGrant[];
  /** The unit's keywords (lower case), for detachment rules. */
  keywords?: Set<string>;
  /** Attack bonuses from its army's detachment rules (applied per target in `pairing`). */
  bonuses?: AttackBonus[];
  /** Every unit this entry stands for (its first is `uid`). */
  uids?: string[];
}

export function listAttackers(list: ArmyList, f: FactionIndex, combine = false, detachmentRules = true, rules: ArmyRuleChoices = {}): MatchAttacker[] {
  const army = detachmentRules ? listAttackBonuses(list, f) : [];
  const keywordsOf = keywordLookup(list, f);
  return unitGroups(list, f, combine).map((g) => {
    const members = g.units[0]!.members;
    const { weapons, grants, bonuses } = attackerWeapons(members, (id) => f.enhancements.get(id));
    const keywords = new Set(members.flatMap((m) => [...keywordsOf(m.unit)]));
    const armyRules = hasImperatives(members.map((m) => m.ds)) ? imperativeBonuses(rules, keywords) : [];
    return {
      uid: g.units[0]!.uid,
      uids: g.units.map((u) => u.uid),
      label: g.label,
      copies: g.units.length,
      weapons,
      grants,
      keywords,
      // The unit's own (abilities, wargear, enhancements), its army rules, then its detachment rules.
      bonuses: [...bonuses, ...armyRules, ...army],
    };
  });
}

/** One attacker against one target: the weapons it uses and the situation, with detachment bonuses. */
export function pairing(
  att: MatchAttacker,
  target: Target,
  sit: Situation,
  conditions: ReadonlySet<string> = new Set(),
): { weapons: Weapon[]; sit: Situation; bonuses: AttackBonus[] } {
  const apply = bonusesFor(att.bonuses ?? [], att.keywords ?? new Set(), sit.phase, target, conditions);
  const b = applyAttackBonuses(att.weapons, sit, apply);
  return { weapons: chooseWeapons(b.weapons, sit.phase, target, b.sit), sit: b.sit, bonuses: apply };
}

/** One pairing with both units' options applied. */
export function optionedPairing(
  att: MatchAttacker,
  tg: MatchTarget,
  sit: Situation,
  attOpts: OptionsByUnit<AttackerOptions> = {},
  defOpts: OptionsByUnit<DefenderOptions> = {},
  pageConditions: readonly string[] = [],
) {
  const a = entryOptions(attOpts, att.uid, att.uids);
  const set = entryOptions(defOpts, tg.uid, tg.uids);
  // Army rules on the target's side (melee only) add to what's set for it.
  const d = sit.phase === 'fight' && tg.meleeHitMod ? { ...set, hitMod: (set.hitMod ?? 0) + tg.meleeHitMod } : set;
  const target = defendedTarget(tg.target, d);
  const conditions = new Set([...pageConditions, ...(a.conditions ?? [])]);
  return { ...pairing(att, target, pairSituation(sit, a, d), conditions), target };
}

const jobKey = (weapons: Weapon[], target: Target, sit: Situation) =>
  JSON.stringify([weapons, target.groups, [...target.keywords].sort(), sit]);

export function matchJobs(
  attackers: MatchAttacker[],
  targets: MatchTarget[],
  sit: Situation,
  attOpts: OptionsByUnit<AttackerOptions> = {},
  defOpts: OptionsByUnit<DefenderOptions> = {},
  pageConditions: readonly string[] = [],
): MatchJob[] {
  const jobs: MatchJob[] = [];
  attackers.forEach((att, a) =>
    targets.forEach((tg, t) => {
      const p = optionedPairing(att, tg, sit, attOpts, defOpts, pageConditions);
      jobs.push({ a, t, weapons: p.weapons, target: p.target, sit: p.sit, key: jobKey(p.weapons, p.target, p.sit) });
    }),
  );
  return jobs;
}

/** What the page shows for one pairing. */
export interface MatchCell {
  a: number;
  t: number;
  /** No weapons for this phase. */
  none: boolean;
  meanKilled: number;
  meanWoundsLost: number;
  /** Chance the target unit is destroyed. */
  destroyChance: number;
  median: number;
  p25: number;
  p75: number;
}

export const MATCH_TRIALS = 2000;

export function runJob(job: MatchJob, trials = MATCH_TRIALS): MatchCell {
  if (!job.weapons.length) return { a: job.a, t: job.t, none: true, meanKilled: 0, meanWoundsLost: 0, destroyChance: 0, median: 0, p25: 0, p75: 0 };
  const r: SimResult = simulate(job.weapons, job.target, job.sit, { trials });
  return {
    a: job.a,
    t: job.t,
    none: false,
    meanKilled: r.meanKilled,
    meanWoundsLost: r.meanWoundsLost,
    destroyChance: r.killedDist[targetModels(job.target)] ?? 0,
    median: percentile(r.woundsLostDist, 0.5),
    p25: percentile(r.woundsLostDist, 0.25),
    p75: percentile(r.woundsLostDist, 0.75),
  };
}

/** Share of the target's wounds lost, on average. */
export const woundShare = (c: MatchCell, t: MatchTarget) => (t.wounds ? c.meanWoundsLost / t.wounds : 0);
/** The target's points, scaled by the share of its wounds lost. */
export const pointsRemoved = (c: MatchCell, t: MatchTarget) => woundShare(c, t) * t.points;

// ------------------------------------------------------------------ army summary

/** One attacking unit's target in the army summary. */
export interface Assignment {
  /** Indexes into the attackers / targets (combined entries stand for several units). */
  a: number;
  t: number;
  /** Which copy of a combined target (0 for a single unit). */
  targetCopy: number;
  /** Expected share of the target's wounds this attack removes (after earlier attacks). */
  share: number;
  points: number;
}

export interface ArmySummary {
  assignments: Assignment[];
  /** Expected points of the target list removed. */
  points: number;
  /** Points of the whole target list. */
  totalPoints: number;
  /** Attacking units with nothing useful to attack. */
  idle: number;
}

/**
 * Every attacking unit picks a target, one at a time: each pick is the attack that
 * removes the most expected points, counting only what earlier picks haven't already
 * removed from that target. A unit attacks one target with all its weapons.
 * Expected shares are added, so this is an estimate, not a simulation of the whole phase.
 */
export function armySummary(attackers: MatchAttacker[], targets: MatchTarget[], cell: (a: number, t: number) => MatchCell | undefined): ArmySummary {
  // Expand combined entries into their units.
  const units = attackers.flatMap((att, a) => Array.from({ length: att.copies }, () => a));
  const left = targets.map((tg) => tg.pointsEach.map(() => 1));
  const free = units.map(() => true);
  const assignments: Assignment[] = [];
  for (;;) {
    let best: (Assignment & { unit: number }) | null = null;
    units.forEach((a, unit) => {
      if (!free[unit]) return;
      targets.forEach((tg, t) => {
        const c = cell(a, t);
        if (!c || c.none) return;
        const share = woundShare(c, tg);
        tg.pointsEach.forEach((pts, copy) => {
          const s = Math.min(share, left[t]![copy]!);
          const points = s * pts;
          if (points > 0 && (!best || points > best.points)) best = { unit, a, t, targetCopy: copy, share: s, points };
        });
      });
    });
    if (!best) break;
    const b: Assignment & { unit: number } = best;
    free[b.unit] = false;
    left[b.t]![b.targetCopy]! -= b.share;
    assignments.push({ a: b.a, t: b.t, targetCopy: b.targetCopy, share: b.share, points: b.points });
  }
  return {
    assignments,
    points: assignments.reduce((s, x) => s + x.points, 0),
    totalPoints: targets.reduce((s, tg) => s + tg.pointsEach.reduce((x, y) => x + y, 0), 0),
    idle: free.filter(Boolean).length,
  };
}
