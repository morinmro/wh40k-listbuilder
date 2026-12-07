/**
 * Unit cards for the printable roster. A card shows only what the unit actually
 * fields: its models, the weapon profiles for gear it carries, its abilities
 * (wargear abilities only for wargear it has), its enhancement, and its loadout.
 */
import type { Datasheet, DatasheetAbility, Enhancement, WeaponProfile } from '../shared/types.ts';
import type { ArmyList, ListUnit } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { unitPoints } from '../model/points.ts';
import { BROWSER_GROUPS, browserGroupOf } from '../model/sections.ts';
import { listGrants, titleCase, unitKeywords } from '../model/keywords.ts';
import { extraKeywords, type ExtraKeyword } from '../model/extraKeywords.ts';
import { itemKey, loadoutSummary, unitLoadout, weaponItemMatcher, type SummaryLine } from '../model/wargear.ts';

export interface UnitCard {
  /** Identical units share a key when cards are combined. */
  key: string;
  ds: Datasheet;
  /** The list units this card stands for (more than one when combined). */
  units: ListUnit[];
  /** Points for each of those units (repeat copies can cost more). */
  points: number[];
  group: string;
  loadout: SummaryLine[];
  weapons: { ranged: WeaponProfile[]; melee: WeaponProfile[] };
  /** Carried items with no weapon profile or wargear ability to show. */
  otherWargear: string[];
  core: string[];
  faction: string[];
  rules: DatasheetAbility[];
  enhancement: Enhancement | null;
  isWarlord: boolean;
  keywords: CardKeywords;
}

export interface CardKeywords {
  /** Keywords every model has. */
  unit: string[];
  /** Keywords only some models have: [model name, keywords]. */
  byModel: [string, string[]][];
  faction: string[];
  /** Keywords the unit has in this list beyond its datasheet's (not Faction ones: those are in `faction`). */
  granted: ExtraKeyword[];
}

const ALL_MODELS = /^(?:all(?: models)?)?$/i;

/**
 * The datasheet's keywords, without repeats, split into unit-wide, per-model and Faction ones,
 * plus the unit's extra keywords in the list (a Faction one joins, or replaces, the Faction list).
 */
export function cardKeywords(ds: Datasheet, extra: ExtraKeyword[] = []): CardKeywords {
  const out: CardKeywords = { unit: [], byModel: [], faction: [], granted: extra.filter((x) => !x.isFaction) };
  const add = (list: string[], k: string) => {
    if (!list.some((x) => x.toLowerCase() === k.toLowerCase())) list.push(k);
  };
  for (const k of ds.keywords.filter((x) => x.keyword.trim())) {
    if (k.isFaction) add(out.faction, k.keyword);
    else if (ALL_MODELS.test(k.model.trim())) add(out.unit, k.keyword);
    else {
      const model = titleCase(k.model.trim());
      let row = out.byModel.find(([m]) => m.toLowerCase() === model.toLowerCase());
      if (!row) out.byModel.push((row = [model, []]));
      add(row[1], k.keyword);
    }
  }
  for (const x of extra.filter((x) => x.isFaction)) {
    if (x.replaces) out.faction = out.faction.filter((k) => k.toLowerCase() !== x.replaces!.toLowerCase());
    add(out.faction, x.keyword);
  }
  // A keyword every model has needn't be listed per model too.
  out.byModel = out.byModel
    .map(([m, ks]): [string, string[]] => [m, ks.filter((k) => !out.unit.some((u) => u.toLowerCase() === k.toLowerCase()))])
    .filter(([, ks]) => ks.length > 0);
  return out;
}

const baseName = (n: string) => n.split(/\s+[–-]\s+/)[0]!.trim();
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a) || a.startsWith(b)));

/** Every distinct item the unit carries (all model types and unit-level gear). */
function carriedItems(ds: Datasheet, unit: ListUnit): { key: string; name: string }[] {
  const lo = unitLoadout(ds, unit);
  const out = new Map<string, string>();
  for (const g of [lo.unitGear, ...lo.parts.map((p) => p.gear)])
    for (const [k, v] of g) {
      if (v.n <= 0 || /^nothing$/i.test(v.name)) continue;
      // "Harlequin's blade, flip belt" is two items written as one.
      const pieces = v.name.includes(', ') ? v.name.split(/,\s*/) : [v.name];
      for (const p of pieces.length > 1 ? pieces : [v.name]) out.set(pieces.length > 1 ? itemKey(p) : k, p);
    }
  return [...out].map(([key, name]) => ({ key, name }));
}

/** The weapon profiles, wargear abilities and leftover items for what the unit carries. */
export function cardGear(ds: Datasheet, unit: ListUnit) {
  const items = carriedItems(ds, unit);
  const isWeapon = weaponItemMatcher(ds);
  const weapons = ds.weapons.filter((w) => {
    const wk = itemKey(baseName(w.name));
    return items.some((i) => isWeapon(wk, i.key));
  });
  const wargearAbilities = ds.abilities.filter(
    (a) => /^wargear/i.test(a.type) && items.some((i) => near(itemKey(a.name), i.key)),
  );
  const otherWargear = items
    .filter((i) => !weapons.some((w) => isWeapon(itemKey(baseName(w.name)), i.key)))
    .filter((i) => !wargearAbilities.some((a) => near(itemKey(a.name), i.key)))
    .map((i) => i.name);
  return {
    weapons: {
      ranged: weapons.filter((w) => w.type === 'Ranged'),
      melee: weapons.filter((w) => w.type === 'Melee'),
    },
    wargearAbilities,
    otherWargear,
  };
}

/** Same datasheet, size, composition, wargear, enhancement and keyword picks. Warlord status doesn't count. */
export function cardSignature(u: ListUnit): string {
  const wargear = Object.entries(u.wargear ?? {})
    .filter(([, v]) => v.some((n) => n > 0))
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([u.datasheetId, u.models, u.compositionIndex, u.pointsLabel, u.enhancementId, wargear, [...(u.keywordPicks ?? [])].sort(), u.keywordChoice ?? null]);
}

export function buildCards(list: ArmyList, f: FactionIndex, opts: { combineIdentical: boolean }): UnitCard[] {
  const grants = listGrants(list, f);
  const cards: UnitCard[] = [];
  const byKey = new Map<string, UnitCard>();
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) continue;
    const pts = unitPoints(list, u, f).total;
    const key = opts.combineIdentical ? cardSignature(u) : u.uid;
    const existing = byKey.get(key);
    if (existing) {
      existing.units.push(u);
      existing.points.push(pts);
      if (u.isWarlord) existing.isWarlord = true;
      continue;
    }
    const gear = cardGear(ds, u);
    const kw = unitKeywords(grants, ds, u);
    const card: UnitCard = {
      key,
      ds,
      units: [u],
      points: [pts],
      group: browserGroupOf(ds, kw),
      loadout: loadoutSummary(ds, u),
      weapons: gear.weapons,
      otherWargear: gear.otherWargear,
      core: ds.abilities.filter((a) => a.type === 'Core').map(abilityLabel(f)),
      faction: ds.abilities.filter((a) => a.type === 'Faction').map(abilityLabel(f)),
      rules: [
        ...ds.abilities.filter((a) => !['Core', 'Faction'].includes(a.type) && !/^wargear/i.test(a.type)),
        ...gear.wargearAbilities,
      ],
      enhancement: u.enhancementId ? (f.enhancements.get(u.enhancementId) ?? null) : null,
      isWarlord: u.isWarlord,
      keywords: cardKeywords(ds, extraKeywords(list, f, u, grants)),
    };
    byKey.set(key, card);
    cards.push(card);
  }
  const order = (g: string) => (BROWSER_GROUPS as readonly string[]).indexOf(g);
  return cards.sort((a, b) => order(a.group) - order(b.group));
}

export interface SummaryRow {
  ds: Datasheet | undefined;
  /** The list units in this row (more than one when identical units are combined). */
  units: ListUnit[];
  points: number[];
  enhancement: Enhancement | null;
  /** "→ Bodyguard" or "Led by A + B", or ''. */
  attached: string;
}

/**
 * Rows for the roster summary, in list order. When combining, units merge only if
 * they'd share a card and have the same attachments (a led squad isn't the same row).
 */
export function summaryRows(list: ArmyList, f: FactionIndex, opts: { combineIdentical: boolean }): SummaryRow[] {
  const nameOf = (uid: string) => {
    const x = list.units.find((y) => y.uid === uid);
    return (x && f.datasheets.get(x.datasheetId)?.name) ?? '';
  };
  const rows: SummaryRow[] = [];
  const byKey = new Map<string, SummaryRow>();
  for (const u of list.units) {
    const leaders = list.units.filter((x) => x.attachedToUid === u.uid).map((x) => nameOf(x.uid));
    const attached = u.attachedToUid ? `→ ${nameOf(u.attachedToUid)}` : leaders.length ? `Led by ${leaders.join(' + ')}` : '';
    const pts = unitPoints(list, u, f).total;
    const key = opts.combineIdentical ? `${cardSignature(u)}|${attached}` : u.uid;
    const existing = byKey.get(key);
    if (existing) {
      existing.units.push(u);
      existing.points.push(pts);
      continue;
    }
    const row: SummaryRow = {
      ds: f.datasheets.get(u.datasheetId),
      units: [u],
      points: [pts],
      enhancement: u.enhancementId ? (f.enhancements.get(u.enhancementId) ?? null) : null,
      attached,
    };
    byKey.set(key, row);
    rows.push(row);
  }
  return rows;
}

const abilityLabel = (f: FactionIndex) => (a: DatasheetAbility) => {
  const def = a.abilityId ? f.abilities[a.abilityId] : undefined;
  return [a.name || def?.name, a.parameter].filter(Boolean).join(' ');
};
