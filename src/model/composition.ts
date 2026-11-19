import type { CompositionLine, Datasheet } from '../shared/types.ts';

/** Indices of the composition alternatives that can make a unit of this size. */
export function compositionChoices(ds: Datasheet, models: number): number[] {
  const out: number[] = [];
  ds.compositions.forEach((c, i) => {
    const min = c.reduce((s, l) => s + l.min, 0);
    const max = Math.min(c.reduce((s, l) => s + l.max, 0), ds.maxModels ?? Infinity);
    if (min <= models && models <= max) out.push(i);
  });
  return out;
}

export function describeComposition(c: CompositionLine[]): string {
  return c.map((l) => `${l.min === l.max ? l.min : `${l.min}-${l.max}`} ${l.name}`).join(', ');
}

/**
 * Model counts for a unit of `models` models: every part starts at its minimum and
 * the remainder goes to the parts with the most room. Wargear choices will refine this.
 */
export function modelCounts(ds: Datasheet, compositionIndex: number, models: number): { name: string; count: number }[] {
  const choices = compositionChoices(ds, models);
  const idx = choices.includes(compositionIndex) ? compositionIndex : (choices[0] ?? 0);
  const comp = ds.compositions[idx];
  if (!comp) return [];
  const counts = comp.map((l) => ({ name: l.name, count: l.min, room: l.max - l.min }));
  let remaining = models - counts.reduce((s, c) => s + c.count, 0);
  for (const c of [...counts].sort((a, b) => b.room - a.room)) {
    if (remaining <= 0) break;
    const add = Math.min(c.room, remaining);
    c.count += add;
    remaining -= add;
  }
  return counts.filter((c) => c.count > 0).map(({ name, count }) => ({ name, count }));
}
