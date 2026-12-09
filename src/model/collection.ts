/**
 * The models you own, as whole units per datasheet. A datasheet can also "count as"
 * others (a magnetised kit, a proxy): each unit of it can then fill a place in a list
 * as itself or as any of those.
 */
import type { ArmyList } from './list.ts';

export interface CollectionEntry {
  /** Name and faction, kept so the collection reads without loading every faction. */
  name: string;
  factionId: string;
}

export interface Collection {
  version: 1;
  /** Units owned, by datasheet id. */
  owned: Record<string, number>;
  /** Datasheets each owned datasheet can also be fielded as. */
  countsAs: Record<string, string[]>;
  /** Every datasheet the collection names. */
  entries: Record<string, CollectionEntry>;
  updatedAt: string | null;
}

export const emptyCollection = (): Collection => ({ version: 1, owned: {}, countsAs: {}, entries: {}, updatedAt: null });

const touch = (c: Collection): Collection => ({ ...c, updatedAt: new Date().toISOString() });

export function setOwned(c: Collection, id: string, entry: CollectionEntry, n: number): Collection {
  const owned = { ...c.owned };
  const count = Math.max(0, Math.floor(n) || 0);
  if (count) owned[id] = count;
  else delete owned[id];
  return touch(tidy({ ...c, owned, entries: { ...c.entries, [id]: entry } }));
}

export function addCountsAs(c: Collection, id: string, entry: CollectionEntry, target: string, targetEntry: CollectionEntry): Collection {
  if (id === target || (c.countsAs[id] ?? []).includes(target)) return c;
  return touch({
    ...c,
    countsAs: { ...c.countsAs, [id]: [...(c.countsAs[id] ?? []), target] },
    entries: { ...c.entries, [id]: entry, [target]: targetEntry },
  });
}

export function removeCountsAs(c: Collection, id: string, target: string): Collection {
  const left = (c.countsAs[id] ?? []).filter((t) => t !== target);
  const countsAs = { ...c.countsAs };
  if (left.length) countsAs[id] = left;
  else delete countsAs[id];
  return touch(tidy({ ...c, countsAs }));
}

/** Drop entries nothing refers to any more. */
function tidy(c: Collection): Collection {
  const used = new Set([...Object.keys(c.owned), ...Object.keys(c.countsAs), ...Object.values(c.countsAs).flat()]);
  return { ...c, entries: Object.fromEntries(Object.entries(c.entries).filter(([id]) => used.has(id))) };
}

/** Datasheets whose owned units can be fielded as `id` (itself included when owned). */
export function sourcesFor(c: Collection, id: string): string[] {
  return Object.keys(c.owned).filter((s) => s === id || (c.countsAs[s] ?? []).includes(id));
}

/** Whether any owned unit can be fielded as this datasheet. */
export const canField = (c: Collection, id: string) => sourcesFor(c, id).length > 0;

/** Whether the collection tracks this faction (owns at least one of its datasheets). */
export const tracksFaction = (c: Collection, factionId: string) =>
  Object.keys(c.owned).some((id) => c.entries[id]?.factionId === factionId);

export interface Shortfall {
  datasheetId: string;
  /** Units of it in the list. */
  need: number;
  /** How many of those owned units can cover, with the rest of the list taken into account. */
  have: number;
}

/**
 * Datasheets a list has more units of than the collection can cover. Owned units are
 * shared out across the whole list (a kit that counts as two datasheets fills only one
 * place), by matching each unit of the list to an owned unit.
 */
export function shortfalls(c: Collection, list: ArmyList): Shortfall[] {
  const need = new Map<string, number>();
  for (const u of list.units) need.set(u.datasheetId, (need.get(u.datasheetId) ?? 0) + 1);
  // One slot per list unit; each owned datasheet has as many units as are owned.
  const slots = list.units.map((u) => u.datasheetId);
  const left = new Map(Object.entries(c.owned));
  const assigned = new Map<string, number[]>(); // owned datasheet -> slots it fills
  const options = new Map(slots.map((id) => [id, sourcesFor(c, id)]));

  const tryFill = (slot: number, seen: Set<string>): boolean => {
    for (const s of options.get(slots[slot]!) ?? []) {
      if (seen.has(s)) continue;
      seen.add(s);
      if ((left.get(s) ?? 0) > 0) {
        left.set(s, left.get(s)! - 1);
        assigned.set(s, [...(assigned.get(s) ?? []), slot]);
        return true;
      }
      // Every unit of s is in use: move one of its slots to another source.
      for (const other of assigned.get(s) ?? []) {
        if (tryFill(other, seen)) {
          assigned.set(s, [...assigned.get(s)!.filter((x) => x !== other), slot]);
          return true;
        }
      }
    }
    return false;
  };
  const filled = new Map<string, number>();
  slots.forEach((id, i) => {
    if (tryFill(i, new Set())) filled.set(id, (filled.get(id) ?? 0) + 1);
  });
  return [...need].filter(([id, n]) => (filled.get(id) ?? 0) < n).map(([datasheetId, n]) => ({ datasheetId, need: n, have: filled.get(datasheetId) ?? 0 }));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A collection read from storage or a backup file; anything malformed is dropped. */
export function readCollection(v: unknown): Collection | null {
  if (!isObj(v) || !isObj(v.owned)) return null;
  const c = emptyCollection();
  const entries = isObj(v.entries) ? v.entries : {};
  for (const [id, e] of Object.entries(entries))
    if (isObj(e) && typeof e.name === 'string' && typeof e.factionId === 'string') c.entries[id] = { name: e.name, factionId: e.factionId };
  for (const [id, n] of Object.entries(v.owned)) {
    const count = Math.floor(Number(n));
    if (Number.isFinite(count) && count > 0 && c.entries[id]) c.owned[id] = count;
  }
  if (isObj(v.countsAs))
    for (const [id, ts] of Object.entries(v.countsAs)) {
      const targets = Array.isArray(ts) ? ts.filter((t): t is string => typeof t === 'string' && !!c.entries[t] && t !== id) : [];
      if (targets.length && c.entries[id]) c.countsAs[id] = [...new Set(targets)];
    }
  c.updatedAt = typeof v.updatedAt === 'string' ? v.updatedAt : null;
  return tidy(c);
}

export const collectionSize = (c: Collection) => Object.values(c.owned).reduce((s, n) => s + n, 0);

/**
 * Notes for a list the collection can't cover, once the collection tracks the list's
 * faction. They're warnings: owning the models isn't a matched-play rule.
 */
export function collectionIssues(c: Collection, list: ArmyList, nameOf: (id: string) => string | undefined): { severity: 'warning'; code: string; message: string; unitUid?: string }[] {
  if (list.checkCollection === false || !tracksFaction(c, list.factionId)) return [];
  return shortfalls(c, list).map((s) => {
    const name = nameOf(s.datasheetId) ?? c.entries[s.datasheetId]?.name ?? 'Unknown unit';
    const units = (n: number) => `${n} unit${n === 1 ? '' : 's'}`;
    return {
      severity: 'warning',
      code: 'collection',
      message: s.have
        ? `${name}: ${units(s.need)} in this list; your collection covers ${s.have}.`
        : canField(c, s.datasheetId)
          ? `${name}: the units you own that can be fielded as it are all used elsewhere in this list.`
          : `${name}: not in your collection.`,
      // Point at the last unit of it, the one the collection runs out on.
      unitUid: list.units.filter((u) => u.datasheetId === s.datasheetId).at(-1)?.uid,
    };
  });
}
