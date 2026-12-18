/**
 * Turns app data into combat engine inputs: an attacker's weapons from a list
 * unit's configured loadout (plus attached Leaders), and a target from any datasheet.
 */
import type { Datasheet, Enhancement, WeaponProfile } from '../shared/types.ts';
import { parseAttackBonuses, type AttackBonus } from './bonuses.ts';
import type { ArmyList, ListUnit } from '../model/list.ts';
import { modelCounts } from '../model/composition.ts';
import { itemKey, partKeyMatches, unitLoadout, weaponItemMatcher, type Gear } from '../model/wargear.ts';
import { parseAbilities, parseDice, type ModelGroup, type Target, type Weapon } from './engine.ts';
import { choiceSection } from '../model/abilityOptions.ts';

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
  /** How many models of each of those types the unit has (to fill each type's melee attacks). */
  partModels?: Map<string, number>;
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
  const partModels = new Map(lo.parts.map((p) => [p.name, p.count]));
  const byBase = new Map<string, AttackerWeapon>();
  const matches = weaponItemMatcher(ds);
  for (const w of ds.weapons) {
    const base = weaponBaseName(w.name);
    const wk = itemKey(base);
    const parts = new Map<string, number>();
    for (const [k, m] of counts) if (matches(wk, k)) for (const [part, c] of m) parts.set(part, (parts.get(part) ?? 0) + c);
    const n = [...parts.values()].reduce((a, b) => a + b, 0);
    if (!n) continue;
    const key = `${unit.uid}:${wk}:${w.type}`;
    const cur = byBase.get(key);
    if (cur) cur.profiles.push(w);
    else byBase.set(key, { key, unitName: ds.name, baseName: base, count: n, kind: w.type, profiles: [w], parts, partModels });
  }
  return [...byBase.values()];
}

// ------------------------------------------------------------------ abilities that give weapons abilities

/** Weapon abilities that a datasheet or wargear ability gives the weapons of a unit. */
export interface WeaponGrant {
  /**
   * 'led': while this model (or the bearer) leads a unit; 'unit': this unit; 'bearer': the
   * bearer's unit (wargear, enhancements); 'self': only this model's own weapons.
   */
  scope: 'led' | 'unit' | 'bearer' | 'self';
  /** For 'self': whose weapons (the datasheet name, as `AttackerWeapon.unitName`). */
  unitName?: string;
  /** Only while the unit contains this model or keyword. */
  contains?: string;
  /** null = every weapon. */
  kind: 'Ranged' | 'Melee' | null;
  /** e.g. ["SUSTAINED HITS 1"] */
  abilities: string[];
}

const tokens = (s: string): string[] | null =>
  /^\[[^\]]+\](?:(?:,\s*|,? and )\[[^\]]+\])*$/.test(s.trim()) ? [...s.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!.trim()) : null;
const kindOf = (s: string | undefined) => (!s ? null : /^ranged$/i.test(s) ? 'Ranged' : 'Melee');

/**
 * Unconditional weapon-ability grants in an ability's text, e.g. "While this model is
 * leading a unit, ranged weapons equipped by models in that unit have the [SUSTAINED HITS 1]
 * ability." Conditions other than leading a unit or containing a model ("after a charge",
 * "while targeting", "within 6\"") are skipped.
 */
export function parseWeaponGrants(html: string): WeaponGrant[] {
  const text = plain(html).replace(/[’‘]/g, "'").replace(/\s+,/g, ',');
  const out: WeaponGrant[] = [];
  const contains = (s: string | undefined) => (s ? { contains: s.replace(/^(?:an?|one or more)\s+/i, '').replace(/\s+models?$/i, '').trim() } : {});
  for (const s of text.split(/(?<=\.)\s+/)) {
    let m: RegExpExecArray | null;
    let t: string[] | null;
    if (
      (m = /^While (?:this model|this unit|the bearer) is leading a unit(?: and contains (.+?))?, (?:models in that unit have a Move characteristic of \S+ and )?(?:(ranged|melee) )?weapons equipped by models in that unit have the (.+?) abilit(?:y|ies)\.?$/i.exec(s)) &&
      (t = tokens(m[3]!))
    )
      out.push({ scope: 'led', ...contains(m[1]), kind: kindOf(m[2]), abilities: t });
    else if ((m = /^While this model is leading a unit, each time a model in that unit makes an attack, that attack has the (\[[^\]]+\]) ability\b/i.exec(s)) && (t = tokens(m[1]!)))
      out.push({ scope: 'led', kind: null, abilities: t });
    else if ((m = /^(?:While this unit contains (.+?), )?(?:(ranged|melee) )?weapons equipped by models in this unit have the (.+?) abilit(?:y|ies)\.?$/i.exec(s)) && (t = tokens(m[3]!)))
      out.push({ scope: 'unit', ...contains(m[1]), kind: kindOf(m[2]), abilities: t });
    else if ((m = /^(?:(ranged|melee) )?weapons equipped by models in the bearer's unit have the (.+?) abilit(?:y|ies)\.?$/i.exec(s)) && (t = tokens(m[2]!)))
      out.push({ scope: 'bearer', kind: kindOf(m[1]), abilities: t });
    // The model's own weapons: "The bearer's ranged weapons have ...", "Melee weapons equipped by the bearer have ...".
    else if ((m = /^(?:The bearer's|This model's) (?:(ranged|melee) )?weapons have the (.+?) abilit(?:y|ies)\.?$/i.exec(s)) && (t = tokens(m[2]!)))
      out.push({ scope: 'self', kind: kindOf(m[1]), abilities: t });
    else if ((m = /^(?:(ranged|melee) )?weapons equipped by (?:the bearer|this model) have the (.+?) abilit(?:y|ies)\.?$/i.exec(s)) && (t = tokens(m[2]!)))
      out.push({ scope: 'self', kind: kindOf(m[1]), abilities: t });
  }
  return out;
}

/** A grant that applies to an attacker, with where it came from. */
export interface AppliedGrant extends WeaponGrant {
  source: string;
  from: string;
}

type Member = { ds: Datasheet; unit: ListUnit };

const looseKey = (s: string) => itemKey(s).replace(/s$/, '');

/** Whether any member of the unit has the named model or keyword. */
function unitContains(members: Member[], what: string): boolean {
  const key = looseKey(what);
  return members.some(({ ds, unit }) => {
    const present = modelGroups(ds, unit.models, unit.compositionIndex).map((g) => g.name);
    return (
      looseKey(ds.name) === key ||
      present.some((n) => looseKey(n) === key) ||
      ds.keywords.some((k) => looseKey(k.keyword) === key && (!k.model || present.some((n) => partKeyMatches(n, k.model))))
    );
  });
}

/** Whether the unit carries the wargear item an ability is named after. */
export function carries(ds: Datasheet, unit: ListUnit, abilityName: string): boolean {
  const key = itemKey(abilityName);
  const lo = unitLoadout(ds, unit);
  return [lo.unitGear, ...lo.parts.map((p) => p.gear)].some((g) => [...g].some(([k, v]) => v.n > 0 && near(key, k)));
}

/** The weapon-ability grants that apply to a unit and its attached Leaders. */
/** Looks up an enhancement by id (a faction's enhancements). */
export type EnhancementOf = (id: string) => Enhancement | undefined;

export function unitGrants(members: Member[], enhancementOf?: EnhancementOf): AppliedGrant[] {
  const out: AppliedGrant[] = [];
  members.forEach((m, i) => {
    for (const a of m.ds.abilities) {
      // An ability picked from a section (one at a time) isn't always active; grants can't be
      // made conditional, so it gives none.
      if (choiceSection(m.ds, a)) continue;
      const wargear = /^wargear/i.test(a.type);
      for (const g of parseWeaponGrants(a.descriptionHtml)) {
        if (g.scope === 'led' && i === 0) continue; // only while leading
        if (g.scope === 'bearer' ? !wargear || !carries(m.ds, m.unit, a.name) : wargear && g.scope !== 'self') continue;
        if (g.scope === 'self' && wargear && !carries(m.ds, m.unit, a.name)) continue;
        if (g.contains && !unitContains(g.scope === 'led' ? [m] : members, g.contains)) continue;
        out.push({ ...g, ...(g.scope === 'self' ? { unitName: m.ds.name } : {}), source: a.name, from: m.ds.name });
      }
    }
    // The model's enhancement: its weapons, its unit, or the unit it leads.
    const e = m.unit.enhancementId ? enhancementOf?.(m.unit.enhancementId) : undefined;
    if (e)
      for (const g of parseWeaponGrants(e.descriptionHtml)) {
        if (g.scope === 'unit' || (g.scope === 'led' && i === 0)) continue;
        out.push({ ...g, ...(g.scope === 'self' ? { unitName: m.ds.name } : {}), source: e.name, from: m.ds.name });
      }
  });
  return out;
}

/** Attack bonuses from the unit's and its Leaders' abilities, wargear and enhancements. */
export function unitBonuses(members: Member[], enhancementOf?: EnhancementOf): AttackBonus[] {
  const out: AttackBonus[] = [];
  // "Each time this model makes an attack" only counts when this model is the whole unit.
  const loneModel = members.length === 1 && members[0]!.unit.models <= 1;
  members.forEach((m, i) => {
    const keep = (b: AttackBonus) => !(b.leading && i === 0);
    for (const a of m.ds.abilities) {
      const wargear = /^wargear/i.test(a.type);
      if (wargear && !carries(m.ds, m.unit, a.name)) continue;
      const parsed = parseAttackBonuses(a.descriptionHtml, m.ds.name, a.name, wargear ? 'bearer' : 'unit', loneModel).filter(keep);
      // An ability picked from a section only applies while it's the one selected.
      const section = choiceSection(m.ds, a);
      const picked = `${section}: ${a.name} is selected`;
      out.push(...(section ? parsed.map((b) => ({ ...b, condition: b.condition ? `${picked}; ${b.condition}` : picked })) : parsed));
    }
    const e = m.unit.enhancementId ? enhancementOf?.(m.unit.enhancementId) : undefined;
    if (e) out.push(...parseAttackBonuses(e.descriptionHtml, `${m.ds.name}'s enhancement`, e.name, 'bearer').filter(keep));
  });
  return out;
}

/** "Tempestor Prime (Militarum Tempestus Command Squad): ranged weapons have SUSTAINED HITS 1" */
export const grantText = (g: AppliedGrant) =>
  `${g.source}${g.source === g.from ? '' : ` (${g.from})`}: ${g.kind ? `${g.kind.toLowerCase()} weapons` : 'all weapons'} have ${g.abilities.join(', ')}`;

const hasAbility =(html: string, token: string) => {
  const [t] = parseAbilities(token.toLowerCase());
  return !!t && parseAbilities(plain(html)).some((a) => a.name === t.name && a.antiKeyword === t.antiKeyword);
};

/** Weapons with the granted abilities added to each matching profile. */
export function withGrants(weapons: AttackerWeapon[], grants: WeaponGrant[]): AttackerWeapon[] {
  if (!grants.length) return weapons;
  return weapons.map((w) => {
    const add = grants.filter((g) => (!g.kind || g.kind === w.kind) && (!g.unitName || g.unitName === w.unitName)).flatMap((g) => g.abilities);
    if (!add.length) return w;
    return {
      ...w,
      profiles: w.profiles.map((p) => {
        let html = p.abilitiesHtml;
        for (const t of add) if (!hasAbility(html, t)) html = html.trim() ? `${html}, ${t}` : t;
        return html === p.abilitiesHtml ? p : { ...p, abilitiesHtml: html };
      }),
    };
  });
}

/** Every weapon of a unit and its attached Leaders, with abilities granted to them. */
export function attackerWeapons(members: Member[], enhancementOf?: EnhancementOf): { weapons: AttackerWeapon[]; grants: AppliedGrant[]; bonuses: AttackBonus[] } {
  const grants = unitGrants(members, enhancementOf);
  return { weapons: withGrants(members.flatMap((m) => unitWeapons(m.ds, m.unit)), grants), grants, bonuses: unitBonuses(members, enhancementOf) };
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
    // What the Leader's own abilities give the unit it leads.
    const defences = leaderDefences(opts.leader).filter((d) => !d.ifKeyword || lowerKeywords(ds).has(d.ifKeyword));
    groups.splice(0, groups.length, ...groups.map((g) => defences.reduce(applyDefence, g)));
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

// ------------------------------------------------------------------ wargear that protects

/** A defensive effect from a wargear ability: on its bearer, the bearer's whole unit, or the unit it leads. */
export interface WargearDefence {
  scope: 'bearer' | 'unit' | 'led';
  invuln?: number;
  save?: number;
  wounds?: number;
  fnp?: number;
  /** Only while the unit it's in (or leads) has this keyword (lower case). */
  ifKeyword?: string;
}

/**
 * What a Leader's own abilities give the unit it leads: "While this model is leading a unit,
 * models in that unit have the Feel No Pain 5+ ability" (or an invulnerable save), and a better
 * value for some units: "If that unit has the X keyword, models in that unit have the Feel No
 * Pain 4+ ability instead." Effects only against some attacks ("against Psychic Attacks") or
 * after something happens are skipped.
 */
export function parseLeaderDefence(html: string): WargearDefence[] {
  const text = plain(html).replace(/[’‘]/g, "'");
  const out: WargearDefence[] = [];
  const LEAD = /^While this model is leading a unit, models in that unit have /i;
  for (const s of text.split(/(?<=\.)\s+/)) {
    let m: RegExpExecArray | null;
    if (LEAD.test(s)) {
      const rest = s.replace(LEAD, '');
      if ((m = /^the Feel No Pain (\d)\+ ability\s*\.$/i.exec(rest))) out.push({ scope: 'led', fnp: +m[1]! });
      // "a 6+ invulnerable save, and a 4+ invulnerable save against ...": the first part holds always.
      else if ((m = /^an? (\d)\+ invulnerable save(?:\s*\.$|,)/i.exec(rest))) out.push({ scope: 'led', invuln: +m[1]! });
    } else if ((m = /^If that unit has the (.+?) keyword, models in that unit have the Feel No Pain (\d)\+ ability instead\s*\.$/i.exec(s)))
      out.push({ scope: 'led', fnp: +m[2]!, ifKeyword: m[1]!.toLowerCase() });
    else if ((m = /^If that unit has the (.+?) keyword, models in that unit have an? (\d)\+ invulnerable save instead\s*\.$/i.exec(s)))
      out.push({ scope: 'led', invuln: +m[2]!, ifKeyword: m[1]!.toLowerCase() });
  }
  return out;
}

/** A Leader datasheet's own (not wargear) defensive effects on the unit it leads. */
const leaderDefences = (ds: Datasheet) => ds.abilities.filter((a) => !/^wargear/i.test(a.type)).flatMap((a) => parseLeaderDefence(a.descriptionHtml));

/**
 * Unconditional save, Wounds and Feel No Pain effects in a wargear ability's text.
 * Conditional ones ("within 6\"", "against mortal wounds", "the first time...") are skipped.
 */
export function parseWargearDefence(html: string): WargearDefence[] {
  const text = plain(html).replace(/[’‘]/g, "'");
  const out: WargearDefence[] = [];
  for (const s of text.split(/(?<=\.)\s+/)) {
    let m: RegExpExecArray | null;
    if ((m = /^The bearer has an? (\d)\+ invulnerable save\b/i.exec(s))) out.push({ scope: 'bearer', invuln: +m[1]! });
    else if ((m = /^The bearer has a Wounds characteristic of (\d+)\s*.$/i.exec(s))) out.push({ scope: 'bearer', wounds: +m[1]! });
    else if ((m = /^The bearer has (?:a Move characteristic of \S+ and )?a Save characteristic of (\d)\+/i.exec(s))) out.push({ scope: 'bearer', save: +m[1]! });
    else if ((m = /^The bearer has an? (\d)\+ Save characteristic\b/i.exec(s))) out.push({ scope: 'bearer', save: +m[1]! });
    else if ((m = /^The bearer has the Feel No Pain (\d)\+ ability\s*.$/i.exec(s))) out.push({ scope: 'bearer', fnp: +m[1]! });
    else if ((m = /^Models in the bearer's unit have an? (\d)\+ invulnerable save\s*.$/i.exec(s))) out.push({ scope: 'unit', invuln: +m[1]! });
    else if ((m = /^Models in the bearer's unit have the Feel No Pain (\d)\+ ability\s*.$/i.exec(s))) out.push({ scope: 'unit', fnp: +m[1]! });
    else if ((m = /^While (?:the bearer|this model) is leading a unit, models in that unit have (?:a|the) (\d)\+ invulnerable save\s*.$/i.exec(s)))
      out.push({ scope: 'led', invuln: +m[1]! });
  }
  return out;
}

const better = (a: number | null, b: number | undefined) => (b == null ? a : a == null ? b : Math.min(a, b));

function applyDefence(g: ModelGroup, d: WargearDefence): ModelGroup {
  return {
    ...g,
    invuln: better(g.invuln, d.invuln),
    fnp: better(g.fnp, d.fnp),
    save: d.save ?? g.save,
    wounds: d.wounds ?? g.wounds,
  };
}

/** A list unit's model groups with its wargear's protective effects. */
interface ProtectedMember {
  groups: ModelGroup[];
  /** Effects on the whole target unit (or, for 'led', the unit this Leader leads). */
  shared: WargearDefence[];
}

function protectedMember(ds: Datasheet, unit: ListUnit, bodyguard: boolean): ProtectedMember {
  let groups = modelGroups(ds, unit.models, unit.compositionIndex, bodyguard);
  const shared: WargearDefence[] = bodyguard ? [] : leaderDefences(ds);
  const abilities = ds.abilities
    .filter((a) => /^wargear/i.test(a.type))
    .map((a) => ({ a, effects: parseWargearDefence(a.descriptionHtml) }))
    .filter((x) => x.effects.length);
  if (!abilities.length) return { groups, shared };
  const lo = unitLoadout(ds, unit);
  const profileOf = (part: string) => Math.max(0, ds.models.findIndex((p) => partKeyMatches(p.name, part)));
  for (const { a, effects } of abilities) {
    const key = itemKey(a.name);
    // Bearers per model profile.
    const bearers = new Map<string, number>();
    for (const p of lo.parts)
      for (const [k, v] of p.gear)
        if (v.n > 0 && near(key, k)) {
          const name = ds.models[profileOf(p.name)]?.name ?? '';
          bearers.set(name, (bearers.get(name) ?? 0) + v.n);
        }
    // Gear held by the unit as a whole counts for a one-model unit.
    if (unit.models === 1 && [...lo.unitGear].some(([k, v]) => v.n > 0 && near(key, k)) && groups[0]) bearers.set(groups[0].name, 1);
    if (!bearers.size) continue;
    for (const d of effects) {
      if (d.scope !== 'bearer') {
        shared.push(d);
        continue;
      }
      // Split each group into models without and with the item; the bearers go last,
      // as a player would allocate attacks to other models first.
      const next: ModelGroup[] = [];
      const late: ModelGroup[] = [];
      for (const g of groups) {
        const n = Math.min(g.count, bearers.get(g.name) ?? 0);
        if (!n) next.push(g);
        else {
          if (g.count > n) next.push({ ...g, count: g.count - n });
          (g.isCharacter ? next : late).push(applyDefence({ ...g, count: n }, d));
        }
      }
      const firstChar = next.findIndex((g) => g.isCharacter);
      groups = firstChar < 0 ? [...next, ...late] : [...next.slice(0, firstChar), ...late, ...next.slice(firstChar)];
    }
  }
  return { groups, shared };
}

/**
 * A list unit (plus attached Leaders) as a target, with real sizes and the protective
 * effects of the wargear its models carry.
 */
export function listUnitTarget(
  name: string,
  members: { ds: Datasheet; unit: ListUnit }[],
  /** A unit's keywords in its list (lower case); the datasheet's when not given. */
  keywordsOf?: (unit: ListUnit) => Iterable<string>,
): Target {
  const keywords = new Set<string>();
  const groups: ModelGroup[] = [];
  const shared: WargearDefence[] = [];
  const kw = (m: { ds: Datasheet; unit: ListUnit }) => new Set(keywordsOf ? keywordsOf(m.unit) : lowerKeywords(m.ds));
  // "If that unit has the X keyword": the unit being led (the bodyguard).
  const led = members[0] ? kw(members[0]) : new Set<string>();
  members.forEach((m, i) => {
    const pm = protectedMember(m.ds, m.unit, i === 0);
    groups.push(...(i === 0 ? pm.groups : pm.groups.map((g) => ({ ...g, isCharacter: true }))));
    shared.push(...pm.shared.filter((d) => (d.scope === 'unit' || (d.scope === 'led' && i > 0)) && (!d.ifKeyword || led.has(d.ifKeyword))));
    for (const k of kw(m)) keywords.add(k);
  });
  // Unit-wide effects are invulnerable saves and Feel No Pain only.
  return { name, keywords, groups: groups.map((g) => shared.reduce(applyDefence, g)) };
}
