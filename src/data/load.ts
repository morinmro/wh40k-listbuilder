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

export function loadFaction(id: string): Promise<FactionData> {
  let p = factionCache.get(id);
  if (!p) {
    p = getJson<FactionData>(`factions/${encodeURIComponent(id)}.json`);
    p.catch(() => factionCache.delete(id));
    factionCache.set(id, p);
  }
  return p;
}
