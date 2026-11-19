import type { Datasheet, PointsContext, PointsTier } from '../shared/types.ts';
import type { ArmyList, ListUnit } from './list.ts';
import type { FactionIndex } from './faction.ts';
import { unitLoadout } from './wargear.ts';

export function pointsContext(ds: Datasheet, label: string | null): PointsContext | undefined {
  return ds.points.find((p) => p.label === label) ?? ds.points[0];
}

function tierFor(ctx: PointsContext | undefined, copy: number): PointsTier | undefined {
  return ctx?.tiers.find((t) => t.fromCopy <= copy && (t.toCopy === null || copy <= t.toCopy)) ?? ctx?.tiers[ctx.tiers.length - 1];
}

/** Every legal unit size, expanding ranges such as "6-10 models". */
export function sizeChoices(ds: Datasheet, label: string | null): number[] {
  const tier = pointsContext(ds, label)?.tiers[0];
  const out = new Set<number>();
  for (const s of tier?.sizes ?? []) for (let m = s.models; m <= s.maxModels; m++) out.add(m);
  return [...out].sort((a, b) => a - b);
}

export function defaultSize(ds: Datasheet): number {
  return sizeChoices(ds, null)[0] ?? 1;
}

/** 1-based position of this unit among list units of the same datasheet. */
export function copyNumber(list: ArmyList, unit: ListUnit): number {
  let n = 0;
  for (const u of list.units) {
    if (u.datasheetId === unit.datasheetId) n++;
    if (u.uid === unit.uid) return n;
  }
  return n;
}

/** Points for the unit's models (no enhancement), or null if the size has no price. */
export function unitBaseCost(ds: Datasheet, unit: ListUnit, copy: number): number | null {
  const tier = tierFor(pointsContext(ds, unit.pointsLabel), copy);
  const size = tier?.sizes.find((s) => s.models <= unit.models && unit.models <= s.maxModels);
  return size ? size.cost : null;
}

export interface UnitPoints {
  base: number | null;
  enhancement: number;
  /** Per-item wargear costs ("per Lascannon: 5") for gear added by options. */
  wargear: number;
  total: number;
  copy: number;
}

export function unitPoints(list: ArmyList, unit: ListUnit, faction: FactionIndex): UnitPoints {
  const ds = faction.datasheets.get(unit.datasheetId);
  const copy = copyNumber(list, unit);
  const base = ds ? unitBaseCost(ds, unit, copy) : null;
  const enhancement = unit.enhancementId ? (faction.enhancements.get(unit.enhancementId)?.cost ?? 0) : 0;
  const wargear = ds && ds.wargearCosts.length ? unitLoadout(ds, unit).wargearPoints : 0;
  return { base, enhancement, wargear, total: (base ?? 0) + enhancement + wargear, copy };
}

export function listPoints(list: ArmyList, faction: FactionIndex): number {
  return list.units.reduce((sum, u) => sum + unitPoints(list, u, faction).total, 0);
}
