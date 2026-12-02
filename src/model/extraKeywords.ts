/**
 * Keywords a unit has in a list beyond its datasheet's:
 * - detachment rules ("Asuryani units from your army gain the YNNARI keyword"), read at import;
 * - enhancements ("The bearer has the DESTROYER CULT keyword", "Models in the bearer's unit
 *   have the SKITARII keyword", "When the bearer is attached to a X unit, ... models in that
 *   unit gain the Y keyword", "it has the X Faction keyword instead of the Y Faction keyword");
 * - wargear the unit carries ("The bearer's unit has the SMOKE and GRENADES keywords");
 * - the Space Marine chapter chosen for the list;
 * - a keyword picked for the unit: by its datasheet ("you must select one of the following keywords
 *   for it to gain") or by a detachment rule ("when you select a HERETIC ASTARTES unit to include
 *   in your army, if that unit is not an EPIC HERO and does not already have one of the following
 *   keywords, you must select one for that unit").
 *
 * A unit-wide grant reaches the whole attached unit (bodyguard and Leaders). Grants that last
 * only a phase or until your next Command phase aren't included: they aren't the unit's keywords
 * for list building, and the calculators can't tell when they apply.
 */
import type { Datasheet, DatasheetAbility } from '../shared/types.ts';
import type { ArmyList, ListUnit } from './list.ts';
import { datasheetChapter, type FactionIndex } from './faction.ts';
import { grantedKeywords, listGrants, titleCase, type GrantState } from './keywords.ts';
import { selectedDetachments } from './rules.ts';
import { carries } from '../combat/units.ts';

export interface ExtraKeyword {
  /** "Soul Forge" */
  keyword: string;
  /** Where it comes from: a detachment, enhancement or wargear name, "Chapter" or "Allegiance". */
  source: string;
  isFaction?: boolean;
  /** A Faction keyword it replaces ("instead of the WORLD EATERS Faction keyword"). */
  replaces?: string;
}

interface TextGrant {
  keywords: string[];
  /** 'bearer': the model (its own unit entry); 'unit': the whole attached unit. */
  scope: 'bearer' | 'unit';
  isFaction: boolean;
  replaces?: string;
  /** Only while the bearer is attached to a unit with this name or keyword. */
  attachedTo?: string;
}

const plain = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.:;)])/g, '$1').trim();
const low = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").trim();

/** Keywords granted by an enhancement's or a wargear ability's text. */
export function parseKeywordText(html: string): TextGrant[] {
  const out: TextGrant[] = [];
  for (const s of plain(html).split(/(?<=\.)\s+/)) {
    // Only for a while: not the unit's keywords.
    if (/\bUntil the start of (?:your|the) next\b|\buntil the end of the (?:phase|turn)\b/i.test(s)) continue;
    const m = /\b(?:has|have|gains?)\b(?:[^.]*?\band)?\s+the ([A-Za-z'-]+(?: [A-Za-z'-]+){0,3}?) (Faction )?keywords?\b/.exec(s);
    if (!m) continue;
    const keywords = m[1]!.split(/\s+and\s+/).map((k) => titleCase(k.trim())).filter(Boolean);
    const before = s.slice(0, m.index);
    const scope = /\b(?:bearer's unit|models in that unit|that unit)\b/i.test(before) ? 'unit' : 'bearer';
    const replaces = /instead of the ([A-Za-z' -]+?) Faction keyword/i.exec(s)?.[1];
    const attachedTo = /When the bearer is attached to an? ([A-Za-z' -]+?) unit\b/i.exec(s)?.[1];
    out.push({ keywords, scope, isFaction: !!m[2], ...(replaces ? { replaces: titleCase(replaces) } : {}), ...(attachedTo ? { attachedTo } : {}) });
  }
  return out;
}

/** The keyword choice a datasheet asks for when it's added to an army, if any. */
export function keywordChoice(ds: Datasheet): { ability: DatasheetAbility; options: string[] } | null {
  for (const a of ds.abilities) {
    const at = a.descriptionHtml.search(/must select one of the (?:following )?keywords/i);
    if (at < 0) continue;
    // Listed in the ability ("... keywords for it to gain: KHORNE TZEENTCH ..."), or as the
    // section of abilities that follows it, each named after a keyword.
    const spans = [...a.descriptionHtml.slice(at).matchAll(/<span class="kwb">([^<]+)<\/span>/g)].map((m) => titleCase(m[1]!.trim()));
    const listed = [...new Set(spans)];
    const section = ds.abilities.filter((x) => x !== a && x.type === a.type && /^[A-Za-z]+$/.test(x.name)).map((x) => titleCase(x.name));
    const options = listed.length >= 2 ? listed : section;
    if (options.length >= 2) return { ability: a, options };
  }
  return null;
}

/** A detachment rule that has the player pick a keyword for some of the army's units. */
export interface DetachmentKeywordChoice {
  detachment: string;
  rule: string;
  /** The units it's for need one of these keywords (lower case). */
  unitKeywords: string[];
  excludeEpicHeroes: boolean;
  options: string[];
}

/** Keyword picks a detachment rule asks for, from its text. */
export function parseDetachmentKeywordChoice(html: string): Omit<DetachmentKeywordChoice, 'detachment' | 'rule'> | null {
  const t = plain(html);
  const m = /when you select an? (.+?) unit to include in your army, if that unit is (not an? EPIC HERO and )?does not already have one of the following keywords, you must select one for that unit[^:]*:\s*/i.exec(t);
  if (!m) return null;
  // "KHORNE. TZEENTCH, NURGLE, SLAANESH, CHAOS UNDIVIDED. Each time ...": the capitalised names.
  const options: string[] = [];
  for (const part of t.slice(m.index + m[0].length).split(/[.,]/)) {
    const k = part.trim();
    if (!/^[A-Z][A-Z' -]*$/.test(k)) break;
    options.push(titleCase(k));
  }
  if (options.length < 2) return null;
  return { unitKeywords: m[1]!.split(/\s+or\s+/i).map((k) => k.trim().toLowerCase()), excludeEpicHeroes: !!m[2], options };
}

export interface UnitKeywordChoice {
  /** "Daemonic Allegiance", or "Marks of Chaos (Pactbound Zealots)". */
  label: string;
  /** Where the picked keyword comes from, for listing it. */
  source: string;
  options: string[];
}

/**
 * The keyword this unit must have picked, if any: its datasheet's own choice, or else one a chosen
 * detachment asks for (not for units that already have one of its keywords).
 */
export function unitKeywordChoice(list: ArmyList, f: FactionIndex, unit: ListUnit): UnitKeywordChoice | null {
  const ds = f.datasheets.get(unit.datasheetId);
  if (!ds) return null;
  const own = keywordChoice(ds);
  if (own) return { label: titleCase(own.ability.name), source: own.ability.name, options: own.options };
  const kws = new Set(ds.keywords.map((k) => low(k.keyword)));
  for (const d of selectedDetachments(list, f))
    for (const r of d.rules) {
      const c = parseDetachmentKeywordChoice(r.descriptionHtml);
      if (!c || !c.unitKeywords.some((k) => kws.has(k)) || (c.excludeEpicHeroes && ds.isEpicHero)) continue;
      if (c.options.some((o) => kws.has(low(o)))) continue;
      return { label: `${r.name} (${d.name})`, source: r.name, options: c.options };
    }
  return null;
}

/** The members of the attached unit `unit` belongs to (bodyguard first). */
function attachedGroup(list: ArmyList, unit: ListUnit): ListUnit[] {
  const root = (unit.attachedToUid && list.units.find((u) => u.uid === unit.attachedToUid)) || unit;
  return [root, ...list.units.filter((u) => u.attachedToUid === root.uid)];
}

const hasNameOrKeyword = (ds: Datasheet, what: string) => {
  const w = low(what).replace(/s$/, '');
  return low(ds.name).replace(/s$/, '') === w || ds.keywords.some((k) => low(k.keyword) === w);
};

/** What one list unit (as bearer) grants: its enhancement and the wargear it carries. */
function bearerGrants(list: ArmyList, f: FactionIndex, u: ListUnit): (TextGrant & { source: string })[] {
  const ds = f.datasheets.get(u.datasheetId);
  if (!ds) return [];
  const out: (TextGrant & { source: string })[] = [];
  const e = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
  if (e) out.push(...parseKeywordText(e.descriptionHtml).map((g) => ({ ...g, source: e.name })));
  for (const a of ds.abilities)
    if (/^wargear$/i.test(a.type) && carries(ds, u, a.name)) out.push(...parseKeywordText(a.descriptionHtml).map((g) => ({ ...g, source: a.name })));
  // "When the bearer is attached to a X unit": only while it is.
  const bodyguard = u.attachedToUid ? list.units.find((x) => x.uid === u.attachedToUid) : undefined;
  const bodyguardDs = bodyguard && f.datasheets.get(bodyguard.datasheetId);
  return out.filter((g) => !g.attachedTo || (!!bodyguardDs && hasNameOrKeyword(bodyguardDs, g.attachedTo)));
}

/** Keywords this list unit has beyond its datasheet's. */
export function extraKeywords(list: ArmyList, f: FactionIndex, unit: ListUnit, states: GrantState[] = listGrants(list, f)): ExtraKeyword[] {
  const ds = f.datasheets.get(unit.datasheetId);
  if (!ds) return [];
  const out: ExtraKeyword[] = [];
  const has = (k: string) => ds.keywords.some((x) => low(x.keyword) === low(k)) || out.some((x) => low(x.keyword) === low(k));
  const add = (x: ExtraKeyword) => {
    if (!has(x.keyword)) out.push(x);
  };

  for (const g of grantedKeywords(states, ds, unit)) add({ keyword: g.keyword, source: g.source });
  for (const member of attachedGroup(list, unit))
    for (const g of bearerGrants(list, f, member)) {
      if (g.scope === 'bearer' && member.uid !== unit.uid) continue;
      for (const keyword of g.keywords) add({ keyword, source: g.source, ...(g.isFaction ? { isFaction: true } : {}), ...(g.replaces ? { replaces: g.replaces } : {}) });
    }
  // The list's chapter, for Space Marine units without a chapter of their own.
  if (list.chapter && f.chapters.length && ds.keywords.some((k) => k.isFaction && low(k.keyword) === 'adeptus astartes') && !datasheetChapter(ds, f.chapters))
    add({ keyword: list.chapter, source: 'Chapter', isFaction: true });
  const choice = unitKeywordChoice(list, f, unit);
  if (choice && unit.keywordChoice && choice.options.includes(unit.keywordChoice)) add({ keyword: unit.keywordChoice, source: choice.source });
  return out;
}

/** All of a list unit's keywords, lower case: its datasheet's (less any replaced) and the extra ones. */
export function listUnitKeywords(list: ArmyList, f: FactionIndex, unit: ListUnit, states?: GrantState[]): Set<string> {
  const ds = f.datasheets.get(unit.datasheetId);
  const extra = extraKeywords(list, f, unit, states);
  // Lower case only, as the calculators expect (apostrophes kept as the datasheet has them).
  const key = (k: string) => k.toLowerCase();
  const replaced = new Set(extra.filter((x) => x.replaces).map((x) => low(x.replaces!)));
  const out = new Set((ds?.keywords ?? []).filter((k) => !replaced.has(low(k.keyword))).map((k) => key(k.keyword)));
  for (const x of extra) out.add(key(x.keyword));
  return out;
}

/** `listUnitKeywords` for every unit of a list, looked up by unit. */
export function keywordLookup(list: ArmyList, f: FactionIndex): (unit: ListUnit) => Set<string> {
  const states = listGrants(list, f);
  const cache = new Map<string, Set<string>>();
  return (unit) => {
    let k = cache.get(unit.uid);
    if (!k) cache.set(unit.uid, (k = listUnitKeywords(list, f, unit, states)));
    return k;
  };
}
