/**
 * Keyword grants in detachment rules: "Friendly WARBIKERS units have BATTLELINE.",
 * "WAR DOG units from your army have the BATTLELINE keyword.", "If a friendly X model
 * is your WARLORD, friendly Y units have: BATTLELINE.", "you can select one or more
 * X units from your army to gain the CHARACTER keyword.", and unit requirements such as
 * "Your army must include three or more WAR DOG units."
 *
 * Only Battleline and Character matter for list building, so only those are kept.
 */
import type { KeywordGrant, UnitRequirement } from '../../src/shared/types.ts';

export interface UnitRef {
  id: string;
  name: string;
  keywords: string[];
  isEpicHero?: boolean;
}

/** Keywords that change list building. */
const KEPT = new Map([
  ['battleline', 'Battleline'],
  ['character', 'Character'],
]);

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const count = (s: string) => NUMBERS[s.toLowerCase()] ?? (Number(s) || null);

/** Lower case, plain apostrophes, each word singular. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' /-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .join(' ');
}

/**
 * Datasheets a phrase like "TEMPESTUS SCIONS", "Astra Militarum Titanic" or
 * "Wraithblades and Wraithguard" names, or null if a part names nothing.
 * Leading words that match nothing (a heading run into the sentence, such as
 * "KEYWORDS Windriders") are skipped.
 */
export type Resolver = (phrase: string) => { ids: string[]; text: string } | null;

export function makeResolver(units: UnitRef[]): Resolver {
  const entries = units.map((u) => ({
    id: u.id,
    name: norm(u.name),
    keys: new Set([norm(u.name), ...u.keywords.map(norm)]),
  }));
  /** Does the word list split into keywords (or the name) of this unit? */
  const covers = (keys: Set<string>, words: string[]): boolean => {
    const ok = new Array<boolean>(words.length + 1).fill(false);
    ok[0] = true;
    for (let i = 0; i < words.length; i++) {
      if (!ok[i]) continue;
      for (let j = i + 1; j <= words.length; j++) if (keys.has(words.slice(i, j).join(' '))) ok[j] = true;
    }
    return ok[words.length]!;
  };
  /** Datasheets for one name, plus the words that named them (leading junk dropped). */
  const one = (alt: string): { ids: string[]; text: string } | null => {
    const words = norm(alt).split(' ').filter(Boolean);
    const original = alt.trim().split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      const rest = words.slice(i);
      const ids = entries.filter((e) => e.name === rest.join(' ') || covers(e.keys, rest)).map((e) => e.id);
      if (ids.length) return { ids, text: original.slice(Math.max(0, original.length - rest.length)).join(' ') };
    }
    return null;
  };
  const all = (phrase: string): { ids: string[]; text: string } | null => {
    const ids = new Set<string>();
    const texts: string[] = [];
    const alts = phrase.split(/(\s*\/\s*|\s+and\s+|,\s*)/);
    for (let i = 0; i < alts.length; i += 2) {
      if (!alts[i]!.trim()) continue;
      const hit = one(alts[i]!);
      if (!hit) return null;
      hit.ids.forEach((id) => ids.add(id));
      texts.push(hit.text, alts[i + 1] ?? '');
    }
    return ids.size ? { ids: [...ids], text: texts.join('').trim() } : null;
  };
  return (phrase) => {
    // Text run into the start of the phrase ("KEYWORDS Windriders", "If you select this
    // Detachment, Kroot Carnivore", a battle-size table): retry from each later break.
    const starts = [0, ...[...phrase.matchAll(/KEYWORDS\s+|,\s*/g)].map((m) => m.index! + m[0].length)];
    for (const s of starts) {
      const hit = all(phrase.slice(s));
      if (hit) return hit;
    }
    return null;
  };
}

export interface ParsedKeywordRules {
  grants: Omit<KeywordGrant, 'id' | 'rule'>[];
  requirements: Omit<UnitRequirement, 'rule'>[];
  /** Grant-like sentences that named units we couldn't find. */
  unresolved: string[];
}

export function parseKeywordRules(text: string, resolve: Resolver, units: UnitRef[] = []): ParsedKeywordRules {
  const out: ParsedKeywordRules = { grants: [], requirements: [], unresolved: [] };
  const epicHeroes = new Set(units.filter((u) => u.isEpicHero).map((u) => u.id));
  const add = (targets: string, keywords: string[], extra: Partial<Omit<KeywordGrant, 'id' | 'rule'>> = {}, excludeEpic = false) => {
    const kept = keywords.map((k) => KEPT.get(k.trim().toLowerCase())).filter((k): k is string => !!k);
    if (!kept.length) return;
    const hit = resolve(targets);
    if (!hit) {
      out.unresolved.push(`${targets} → ${kept.join(', ')}`);
      return;
    }
    const datasheetIds = excludeEpic ? hit.ids.filter((id) => !epicHeroes.has(id)) : hit.ids;
    for (const keyword of kept) out.grants.push({ keyword, targets: hit.text, datasheetIds, warlord: null, choose: null, ...extra });
  };

  // "If a friendly X model is your WARLORD, friendly Y units have: BATTLELINE. +1 OC."
  // and "Friendly Y units have: TYRANID WARRIORS. BATTLELINE."
  const listRe = /(?:If a friendly ([^.,]+?) model is your WARLORD\s*,\s*)?[Ff]riendly ([^.:]+?) units have:\s*((?:[A-Z][A-Z' -]*[A-Z]\s*\.\s*)+)/g;
  for (const m of text.matchAll(listRe)) {
    const items = m[3]!.split('.').map((s) => s.trim()).filter((s) => /^[A-Z][A-Z' -]*$/.test(s));
    let warlord: KeywordGrant['warlord'] = null;
    if (m[1]) {
      const hit = resolve(m[1]);
      if (!hit) out.unresolved.push(`Warlord: ${m[1]}`);
      warlord = { text: hit?.text ?? m[1].trim(), datasheetIds: hit?.ids ?? [] };
    }
    add(m[2]!, items, { warlord });
  }

  // "Friendly WARBIKERS units have BATTLELINE."
  for (const m of text.matchAll(/\bFriendly ([^.:]+?) units have ([A-Z][A-Z' -]*[A-Z])\s*\./g)) add(m[1]!, [m[2]!]);

  // "X units (excluding Epic Heroes) from your army gain/have the BATTLELINE keyword"
  const fromArmy = /(?:^|[.:]\s+|\bKEYWORDS\s+|this Detachment,\s+)([^.:]*?) (?:units|models)(?: \(([^)]*)\))? from your army (?:gain|have) the ([A-Za-z' ]+?) keywords?\b/g;
  for (const m of text.matchAll(fromArmy)) {
    // "While using the Houndpack Lance Detachment, the following rules apply: ..." leaves no prefix.
    add(m[1]!, m[3]!.split(/\s+and\s+/), {}, /epic hero/i.test(m[2] ?? ''));
  }

  // "you can select one or more X units from your army to gain the CHARACTER keyword"
  // "select three X units from your army. Until the end of the battle, those units have the CHARACTER keyword"
  // "you can select up to 2 X models from your army. The selected units gain the CHARACTER keyword"
  const chooseRe =
    /select (one or more|up to (\w+)|(\w+)) ([^.]+?) (?:units|models) from your army(?: to gain the (\w+) keyword|\.\s*(?:Until the end of the battle, those units have|The selected units gain) the (\w+) keyword)/gi;
  for (const m of text.matchAll(chooseRe)) {
    const keyword = m[5] ?? m[6] ?? '';
    const choose = m[2] ? { min: 0, max: count(m[2]) } : m[3] ? { min: count(m[3]) ?? 0, max: count(m[3]) } : { min: 0, max: null };
    add(m[4]!, [keyword], { choose });
  }

  // "Your army must include three or more WAR DOG units."
  for (const m of text.matchAll(/Your army must include (\w+) or more ([^.]+?) units\b/g)) {
    const hit = resolve(m[2]!);
    const min = count(m[1]!);
    if (!hit || !min) out.unresolved.push(`Requirement: ${m[0]}`);
    else out.requirements.push({ text: m[0].trim() + '.', min, datasheetIds: hit.ids });
  }

  // A grant written two ways in one rule shouldn't count twice.
  const seen = new Set<string>();
  out.grants = out.grants.filter((g) => {
    const k = JSON.stringify([g.keyword, [...g.datasheetIds].sort(), g.warlord?.datasheetIds, g.choose]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return out;
}
