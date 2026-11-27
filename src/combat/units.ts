/**
 * Turns app data into combat engine inputs: an attacker's weapons from a list
 * unit's configured loadout (plus attached Leaders), and a target from any datasheet.
 */
import type { Datasheet, WeaponProfile } from '../shared/types.ts';
import type { ArmyList, ListUnit } from '../model/list.ts';
import { modelCounts } from '../model/composition.ts';
import { itemKey, partKeyMatches, unitLoadout, type Gear } from '../model/wargear.ts';
import { parseAbilities, parseDice, type ModelGroup, type Target, type Weapon } from './engine.ts';

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const int = (v: string): number | null => {
  const n = parseInt(String(v).replace(/[+"]/g, '').trim(), 10);
  return Number.isFinite(n) ? n : null;
};

/** "Bolt Rifle - Saturation" -> "Bolt Rifle" */
export const weaponBaseName = (n: string) => n.split(/\s+[–-]\s+/)[0]!.trim();
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a) || a.startsWith(b)));

export function toWeapon(p: WeaponProfile, count: number): Weapon | null {
  try {
    return {
      name: p.name,
      kind: p.type,
      range: p.type === 'Melee' ? null : int(p.range),
      attacks: parseDice(p.A),
      skill: int(p.BS_WS),
      strength: int(p.S) ?? 0,
      ap: int(p.AP) ?? 0,
      damage: parseDice(p.D),
      abilities: parseAbilities(plain(p.abilitiesHtml)),
      count,
    };
  } catch {
    return null;
  }
}

/** One weapon the attacker carries; several profiles when it has firing modes. */
export interface AttackerWeapon {
  /** Stable id within the attacker. */
  key: string;
  /** Which unit of the attack it belongs to (bodyguard or a Leader). */
  unitName: string;
  baseName: string;
  /** How many of it the unit carries. */
  count: number;
  kind: 'Ranged' | 'Melee' | string;
  profiles: WeaponProfile[];
  /** How many each model type carries (part name; '' = held by the unit). */
  parts: Map<string, number>;
}

/** Weapons a list unit carries, from its configured loadout, with counts. */
export function unitWeapons(ds: Datasheet, unit: ListUnit): AttackerWeapon[] {
  const lo = unitLoadout(ds, unit);
  // item key -> model type ('' = held by the unit) -> how many
  const counts = new Map<string, Map<string, number>>();
  const sources: [string, Gear][] = [['', lo.unitGear], ...lo.parts.map((p): [string, Gear] => [p.name, p.gear])];
  for (const [part, g] of sources)
    for (const [k, v] of g) {
      if (v.n <= 0) continue;
      const pieces = v.name.includes(', ') ? v.name.split(/,\s*/).map(itemKey) : [k];
      for (const p of pieces) {
        const m = counts.get(p) ?? new Map<string, number>();
        m.set(part, (m.get(part) ?? 0) + v.n);
        counts.set(p, m);
      }
    }
  const byBase = new Map<string, AttackerWeapon>();
  for (const w of ds.weapons) {
    const base = weaponBaseName(w.name);
    const wk = itemKey(base);
    const parts = new Map<string, number>();
    for (const [k, m] of counts) if (near(wk, k)) for (const [part, c] of m) parts.set(part, (parts.get(part) ?? 0) + c);
    const n = [...parts.values()].reduce((a, b) => a + b, 0);
    if (!n) continue;
    const key = `${unit.uid}:${wk}:${w.type}`;
    const cur = byBase.get(key);
    if (cur) cur.profiles.push(w);
    else byBase.set(key, { key, unitName: ds.name, baseName: base, count: n, kind: w.type, profiles: [w], parts });
  }
  return [...byBase.values()];
}

/** A list unit plus any Leaders attached to it, as one attacker. */
export interface AttackerUnit {
  uid: string;
  label: string;
  members: { ds: Datasheet; unit: ListUnit }[];
}

export function attackerUnits(list: ArmyList, datasheet: (id: string) => Datasheet | undefined): AttackerUnit[] {
  const out: AttackerUnit[] = [];
  const uids = new Set(list.units.map((u) => u.uid));
  for (const u of list.units) {
    if (u.attachedToUid && uids.has(u.attachedToUid)) continue;
    const ds = datasheet(u.datasheetId);
    if (!ds) continue;
    const members = [{ ds, unit: u }];
    for (const l of list.units) {
      if (l.attachedToUid !== u.uid) continue;
      const lds = datasheet(l.datasheetId);
      if (lds) members.push({ ds: lds, unit: l });
    }
    const label = members.length > 1 ? `${ds.name} + ${members.slice(1).map((m) => m.ds.name).join(' + ')}` : ds.name;
    out.push({ uid: u.uid, label: `${label} (${u.models})`, members });
  }
  // Number repeats so they can be told apart.
  const seen = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const a of out) totals.set(a.label, (totals.get(a.label) ?? 0) + 1);
  for (const a of out) {
    if ((totals.get(a.label) ?? 0) < 2) continue;
    const i = (seen.get(a.label) ?? 0) + 1;
    seen.set(a.label, i);
    a.label = `${a.label} #${i}`;
  }
  return out;
}

export const lowerKeywords = (ds: Datasheet) => new Set(ds.keywords.map((k) => k.keyword.toLowerCase()));

export function feelNoPain(ds: Datasheet): number | null {
  let best: number | null = null;
  for (const a of ds.abilities)
    if (/^feel no pain/i.test(a.name)) {
      const v = int(a.parameter) ?? int(a.name.replace(/^feel no pain/i, ''));
      if (v != null && (best == null || v < best)) best = v;
    }
  return best;
}

/** Model groups for a datasheet at a size, largest non-Character group first. */
export function modelGroups(ds: Datasheet, models: number, compositionIndex = 0, bodyguard = true): ModelGroup[] {
  const profiles = ds.models;
  if (!profiles.length) return [];
  const counts = modelCounts(ds, compositionIndex, models);
  const perProfile = new Map<number, number>();
  for (const c of counts) {
    let i = profiles.findIndex((p) => partKeyMatches(p.name, c.name));
    if (i < 0) i = 0;
    perProfile.set(i, (perProfile.get(i) ?? 0) + c.count);
  }
  if (!perProfile.size) perProfile.set(0, models || 1);
  const unitChar = ds.keywords.some((k) => k.keyword.toLowerCase() === 'character' && !k.model);
  const charModels = ds.keywords.filter((k) => k.keyword.toLowerCase() === 'character' && k.model).map((k) => k.model);
  const fnp = feelNoPain(ds);
  const groups: ModelGroup[] = [];
  profiles.forEach((p, i) => {
    const n = perProfile.get(i) ?? 0;
    if (!n) return;
    groups.push({
      name: p.name,
      count: n,
      toughness: int(p.T) ?? 1,
      wounds: int(p.W) ?? 1,
      save: int(p.Sv) ?? 7,
      invuln: int(p.invSv),
      fnp,
      isCharacter: unitChar || charModels.some((m) => partKeyMatches(p.name, m)),
      isBodyguard: bodyguard,
    });
  });
  return groups.sort((a, b) => Number(a.isCharacter) - Number(b.isCharacter) || b.count - a.count);
}

/** The model counts the datasheet allows (from its compositions). */
export function sizeRange(ds: Datasheet): { min: number; max: number } {
  const sums = ds.compositions.map((c) => ({ min: c.reduce((s, l) => s + l.min, 0), max: c.reduce((s, l) => s + l.max, 0) }));
  if (!sums.length) return { min: 1, max: 1 };
  const min = Math.min(...sums.map((s) => s.min));
  const max = Math.min(ds.maxModels ?? Infinity, Math.max(...sums.map((s) => s.max)));
  return { min: Math.max(1, min), max: Math.max(1, min, max) };
}

export interface TargetOptions {
  models: number;
  leader?: Datasheet | null;
  /** Overrides for every model (null = keep the datasheet's). */
  invuln?: number | null;
  fnp?: number | null;
}

export function buildTarget(ds: Datasheet, opts: TargetOptions): Target {
  const groups = modelGroups(ds, opts.models);
  const keywords = lowerKeywords(ds);
  let name = ds.name;
  if (opts.leader) {
    const lg = modelGroups(opts.leader, sizeRange(opts.leader).min, 0, false).map((g) => ({ ...g, isCharacter: true }));
    groups.push(...lg);
    for (const k of lowerKeywords(opts.leader)) keywords.add(k);
    name = `${ds.name} led by ${opts.leader.name}`;
  }
  for (const g of groups) {
    if (opts.invuln != null && (g.invuln == null || opts.invuln < g.invuln)) g.invuln = opts.invuln;
    if (opts.fnp != null && (g.fnp == null || opts.fnp < g.fnp)) g.fnp = opts.fnp;
  }
  return { name, groups, keywords };
}

export const isPistol = (w: AttackerWeapon) => w.profiles.every((p) => /\bpistol\b/i.test(p.abilitiesHtml));

/**
 * How many of a weapon fire by default. A model that has a Pistol and other ranged
 * weapons shoots the other weapons, so those models' pistols don't count.
 */
export function defaultCount(w: AttackerWeapon, all: AttackerWeapon[]): number {
  if (w.kind !== 'Ranged' || !isPistol(w)) return w.count;
  const hasOtherGun = (part: string) =>
    all.some((x) => x !== w && x.unitName === w.unitName && x.kind === 'Ranged' && !isPistol(x) && (x.parts.get(part) ?? 0) > 0);
  return [...w.parts].reduce((s, [part, n]) => s + (hasOtherGun(part) ? 0 : n), 0);
}
