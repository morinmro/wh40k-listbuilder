import type { AbilityDef, Datasheet, Detachment, Enhancement, FactionData } from '../shared/types.ts';
import { allyPool, type AllyRule } from './allies.ts';

export interface AllySource {
  rule: AllyRule;
  data: FactionData;
}

export interface AllyGroup {
  rule: AllyRule;
  datasheets: Datasheet[];
}

/**
 * Lookup tables over one faction's data, plus any allied factions' units it may
 * include. Ally datasheets join the same lookup (ids are unique across factions),
 * while `data.datasheets` stays the army's own units.
 */
export class FactionIndex {
  readonly datasheets = new Map<string, Datasheet>();
  readonly detachments = new Map<string, Detachment>();
  readonly enhancements = new Map<string, Enhancement>();
  /** Shared abilities, the army's own plus its allies'. */
  readonly abilities: Record<string, AbilityDef>;
  /** Chapter-style sub-faction keywords (Space Marines only for now). */
  readonly chapters: string[];
  /** Allied units the army may include, by rule. */
  readonly allyGroups: AllyGroup[];
  private readonly allyRuleByFaction = new Map<string, AllyRule>();

  constructor(
    readonly data: FactionData,
    allies: AllySource[] = [],
  ) {
    for (const d of data.datasheets) this.datasheets.set(d.id, d);
    for (const d of data.detachments) this.detachments.set(d.id, d);
    for (const e of data.enhancements) this.enhancements.set(e.id, e);
    this.chapters = data.id === 'SM' ? chapterKeywords(data.datasheets) : [];
    this.abilities = { ...data.abilities };
    this.allyGroups = allies.map(({ rule, data: src }) => {
      const pool = allyPool(rule, src);
      for (const d of pool) if (!this.datasheets.has(d.id)) this.datasheets.set(d.id, d);
      Object.assign(this.abilities, src.abilities);
      this.allyRuleByFaction.set(src.id, rule);
      return { rule, datasheets: pool };
    });
  }

  /** Detachments usable in matched play. */
  get matchedPlayDetachments(): Detachment[] {
    return this.data.detachments.filter((d) => !d.isBoardingActions);
  }

  /** The ally rule a datasheet is included under, or null for the army's own units. */
  allyRuleOf(ds: Datasheet): AllyRule | null {
    if (ds.factionId === this.data.id) return null;
    return this.allyRuleByFaction.get(ds.factionId) ?? null;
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
