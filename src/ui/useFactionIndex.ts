import { useEffect, useState } from 'react';
import type { FactionIndex } from '../model/faction.ts';
import { loadFactionIndex } from '../data/load.ts';

/** A faction's data, loaded when needed (null while loading, or with no faction). */
export function useFactionIndex(factionId: string | undefined): FactionIndex | null {
  const [fi, setFi] = useState<{ id: string; f: FactionIndex } | null>(null);
  useEffect(() => {
    let live = true;
    if (factionId) loadFactionIndex(factionId).then((x) => live && setFi({ id: factionId, f: x })).catch(() => live && setFi(null));
    return () => {
      live = false;
    };
  }, [factionId]);
  return fi && fi.id === factionId ? fi.f : null;
}
