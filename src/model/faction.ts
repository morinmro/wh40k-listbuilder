import type { Datasheet, Detachment, Enhancement, FactionData } from '../shared/types.ts';

/** Lookup tables over one faction's data. Build once per loaded faction. */
export class FactionIndex {
  readonly datasheets = new Map<string, Datasheet>();
  readonly detachments = new Map<string, Detachment>();
  readonly enhancements = new Map<string, Enhancement>();
  /** Chapter-style sub-faction keywords (Space Marines only for now). */
  readonly chapters: string[];

  constructor(readonly data: FactionData) {
    for (const d of data.datasheets) this.datasheets.set(d.id, d);
    for (const d of data.detachments) this.detachments.set(d.id, d);
    for (const e of data.enhancements) this.enhancements.set(e.id, e);
    this.chapters = data.id === 'SM' ? chapterKeywords(data.datasheets) : [];
  }

  /** Detachments usable in matched play. */
  get matchedPlayDetachments(): Detachment[] {
    return this.data.detachments.filter((d) => !d.isBoardingActions);
  }
}

const SM_BASE_KEYWORDS = new Set(['adeptus astartes', 'agents of the imperium']);

function chapterKeywords(datasheets: Datasheet[]): string[] {
  const set = new Set<string>();
  for (const d of datasheets)
    for (const k of d.keywords) if (k.isFaction && k.keyword && !SM_BASE_KEYWORDS.has(k.keyword.toLowerCase())) set.add(k.keyword);
  return [...set].sort();
}

/** A datasheet's chapter keyword, if it has one. */
export function datasheetChapter(ds: Datasheet, chapters: string[]): string | null {
  const lower = new Set(ds.keywords.filter((k) => k.isFaction).map((k) => k.keyword.toLowerCase()));
  return chapters.find((c) => lower.has(c.toLowerCase())) ?? null;
}

export function hasKeyword(ds: Datasheet, keyword: string): boolean {
  const k = keyword.toLowerCase();
  return ds.keywords.some((x) => x.keyword.toLowerCase() === k);
}
