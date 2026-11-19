import { FactionIndex } from '../model/faction.ts';
import { availableAllyRules } from '../model/allies.ts';
import type { DataIndex, FactionData } from '../shared/types.ts';

const base = `${import.meta.env.BASE_URL}data/`;
const factionCache = new Map<string, Promise<FactionData>>();

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export function loadIndex(): Promise<DataIndex> {
  return getJson<DataIndex>('index.json');
}

const indexCache = new Map<string, Promise<FactionIndex>>();

/** A faction plus the allied factions its army may draw on, ready to use. */
export function loadFactionIndex(id: string): Promise<FactionIndex> {
  let p = indexCache.get(id);
  if (!p) {
    p = loadFaction(id).then(async (data) => {
      const rules = availableAllyRules(data);
      const sources = await Promise.all(
        rules.map((rule) =>
          loadFaction(rule.sourceFaction)
            .then((src) => ({ rule, data: src }))
            .catch(() => null), // a missing ally faction just means no allies from it
        ),
      );
      return new FactionIndex(data, sources.filter((s): s is NonNullable<typeof s> => !!s));
    });
    p.catch(() => indexCache.delete(id));
    indexCache.set(id, p);
  }
  return p;
}

export function loadFaction(id: string): Promise<FactionData> {
  let p = factionCache.get(id);
  if (!p) {
    p = getJson<FactionData>(`factions/${encodeURIComponent(id)}.json`);
    p.catch(() => factionCache.delete(id));
    factionCache.set(id, p);
  }
  return p;
}
