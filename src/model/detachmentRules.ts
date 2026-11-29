/**
 * List-building rules in detachment text, read when the list is checked:
 *
 *  - Allies: "You can include <X> units in your army[, even though they do not have the
 *    <Y> Faction keyword]", with a points cap (fixed, or per battle size), Warlord bans
 *    ("No <X> models ... can be your WARLORD", "A <Y> model must be your WARLORD") and
 *    excluded keywords. The units are already in the faction's data, so the rule decides
 *    when they're allowed.
 *  - Copy limits: "You can include up to three of each of the following models in your
 *    army: A, B, C."
 *  - Warlord permissions: "you can select a friendly <X> CHARACTER model to be your WARLORD".
 *  - Enhancement limits: "<X> units can only contain enhancements taken from this detachment."
 *
 * Plus the Core Rules' Warlord rule (11th edition): the Warlord needs the army's Faction
 * keyword, and "cannot be your Warlord" on a datasheet beats "must be".
 */
import type { Datasheet, Detachment } from '../shared/types.ts';
import type { ArmyList } from './list.ts';
import type { FactionIndex } from './faction.ts';
import { singular } from './wargear.ts';
import { listCopyLimit, type GrantState } from './keywords.ts';

const plain = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.;)])/g, '$1').trim();
const sentences = (html: string) => plain(html).split(/(?<=\.)\s+/);
const low = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").trim();
const kwSet = (ds: Datasheet) => new Set(ds.keywords.map((k) => low(k.keyword)));
const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };

export interface DetachmentAllies {
  detachment: Detachment;
  /** The rule's wording for the units, e.g. "Plague Legions". */
  label: string;
  /** Alternatives; a unit matches one when it has all of its keywords or the name. */
  pool: string[][];
  excluded: string[];
  /** Units with this Faction keyword don't need the rule ("even though they do not have ..."). */
  exceptKeyword: string | null;
  /** By battle size, or the same for all (null = no cap). */
  maxPoints: Partial<Record<number, number>> | number | null;
  noWarlord: boolean;
}

export interface CopyLimit {
  detachment: Detachment;
  names: string[];
  max: number;
}

export interface WarlordGrant {
  detachment: Detachment;
  keyword: string;
}

export interface EnhancementLimit {
  detachment: Detachment;
  keyword: string;
}

export interface DetachmentBuildRules {
  allies: DetachmentAllies[];
  copyLimits: CopyLimit[];
  warlordGrants: WarlordGrant[];
  enhancementLimits: EnhancementLimit[];
}

/** "Tech-Priest Dominus/MARSHAL" -> [["tech-priest dominus"], ["marshal"]]; words are matched to keywords later. */
const poolOf = (s: string) => s.split('/').map((x) => [low(x.replace(/^the\s+/i, ''))]);
const listOf = (s: string) =>
  s.split(/\s*;\s*|,\s*(?:and\s+)?|\s+and\s+/).map((x) => low(x.replace(/\s+units?$/i, ''))).filter(Boolean);

export function parseDetachmentRules(det: Detachment): DetachmentBuildRules {
  const out: DetachmentBuildRules = { allies: [], copyLimits: [], warlordGrants: [], enhancementLimits: [] };
  for (const r of det.rules) {
    let ally: DetachmentAllies | null = null;
    for (const s of sentences(r.descriptionHtml)) {
      let m: RegExpExecArray | null;
      if ((m = /You can include up to (two|three|four|five|six|\d+) of each of the following models in your army: (.+?)\.$/i.exec(s))) {
        out.copyLimits.push({ detachment: det, names: listOf(m[2]!), max: WORDS[low(m[1]!)] ?? Number(m[1]) });
      } else if ((m = /you can select a friendly (.+?) CHARACTER model to be your WARLORD/i.exec(s))) {
        out.warlordGrants.push({ detachment: det, keyword: low(m[1]!) });
      } else if ((m = /(?:^|\s)([A-Z][\w' -]*?) units can only contain enhancements taken from this detachment/i.exec(s))) {
        out.enhancementLimits.push({ detachment: det, keyword: low(m[1]!.replace(/^In addition\s+/i, '')) });
      } else if (
        (m = /You can include (?:the )?(.+?) units(?: \(excluding (.+?)\))? in your army(?:,? even though they do not have the (.+?) Faction keyword)?/i.exec(s)) &&
        !/^up to /i.test(m[1]!) &&
        // Other chapters' units (Deathwatch Support) are handled with the chapter rules.
        !/chapter/i.test(m[3] ?? '')
      ) {
        ally = {
          detachment: det,
          label: m[1]!.replace(/^the\s+/i, ''),
          pool: poolOf(m[1]!),
          excluded: m[2] ? listOf(m[2]) : [],
          exceptKeyword: m[3] ? low(m[3]) : null,
          maxPoints: null,
          noWarlord: false,
        };
        out.allies.push(ally);
      } else if (ally) {
        if ((m = /combined points (?:value|cost) of such units cannot exceed (\d+) points/i.exec(s))) ally.maxPoints = Number(m[1]);
        if (/combined points (?:value|cost) of such units you can include in your army is:/i.test(s)) {
          const caps: Partial<Record<number, number>> = {};
          for (const [, size, pts] of s.matchAll(/(Incursion|Strike Force|Onslaught): Up to (\d+) pts/gi))
            caps[{ incursion: 1000, 'strike force': 2000, onslaught: 3000 }[low(size!)]!] = Number(pts);
          ally.maxPoints = caps;
        }
        if (/No .+? models? from your army can be your WARLORD|cannot select an? .+? model to be your WARLORD|an? .+? model must be your WARLORD/i.test(s))
          ally.noWarlord = true;
        if ((m = /You cannot include units with any of the following keywords in your army using this rule: (.+?)\.?$/i.exec(s)))
          ally.excluded.push(...listOf(m[1]!));
      }
    }
  }
  return out;
}

/** Whether the words of a pool entry ("tyranids vanguard invader") are this unit's keywords, or its name. */
function matchesWords(ds: Datasheet, words: string): boolean {
  if (low(ds.name) === words) return true;
  const kws = [...kwSet(ds)].sort((a, b) => b.length - a.length);
  let rest = words;
  while (rest) {
    const k = kws.find((x) => rest === x || rest.startsWith(`${x} `) || singular(rest) === x || rest === singular(x));
    if (!k) return false;
    rest = rest === k || singular(rest) === k || rest === singular(k) ? '' : rest.slice(k.length + 1);
  }
  return true;
}

const hasAny = (ds: Datasheet, words: string[]) => {
  const kws = kwSet(ds);
  return words.some((w) => kws.has(w) || kws.has(singular(w)) || low(ds.name) === w);
};

// ------------------------------------------------------------------ per faction

/** The army's own Faction keyword where the faction name isn't one (Aeldari armies are Asuryani). */
const ARMY_KEYWORD: Record<string, string> = { AE: 'asuryani' };

/**
 * Warlord rules the data's text doesn't state, confirmed by the user: detachment name ->
 * datasheets (lower case) that can be Warlord with it, and whether the army must include
 * one of them as its Warlord. Devoted of Ynnead (Servants of the Whispering God): the army
 * must include Yvraine and/or the Yncarne, and one of them must be the Warlord. The Visarch
 * can't be (he can still join Yvraine's unit as a Support character).
 */
const CONFIRMED_WARLORDS: Record<string, { names: string[]; required: boolean }> = {
  'devoted of ynnead': { names: ['yvraine', 'the yncarne'], required: true },
};
const detachmentWarlords = (list: ArmyList, f: FactionIndex) =>
  list.detachmentIds.flatMap((id) => {
    const d = f.detachments.get(id);
    const w = d && CONFIRMED_WARLORDS[low(d.name)];
    return w ? [{ detachment: d, ...w }] : [];
  });

export function armyKeyword(f: FactionIndex): string | null {
  if (ARMY_KEYWORD[f.data.id]) return ARMY_KEYWORD[f.data.id]!;
  const counts = new Map<string, number>();
  let total = 0;
  for (const ds of f.data.datasheets) {
    if (ds.isLegends) continue;
    total++;
    for (const k of ds.keywords) if (k.isFaction && k.keyword.trim()) counts.set(low(k.keyword), (counts.get(low(k.keyword)) ?? 0) + 1);
  }
  const name = low(f.data.name);
  const [best, n] = counts.has(name) ? [name, counts.get(name)!] : ([...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0]);
  // Only a keyword most of the faction's units have is the army's (no check otherwise).
  return best && n * 2 >= total ? best : null;
}

const rulesCache = new WeakMap<FactionIndex, DetachmentBuildRules>();
/** Every detachment rule of the faction (selected or not). */
export function factionBuildRules(f: FactionIndex): DetachmentBuildRules {
  let r = rulesCache.get(f);
  if (!r) {
    r = { allies: [], copyLimits: [], warlordGrants: [], enhancementLimits: [] };
    for (const d of f.matchedPlayDetachments) {
      const x = parseDetachmentRules(d);
      r.allies.push(...x.allies);
      r.copyLimits.push(...x.copyLimits);
      r.warlordGrants.push(...x.warlordGrants);
      r.enhancementLimits.push(...x.enhancementLimits);
    }
    rulesCache.set(f, r);
  }
  return r;
}

/** Whether the unit's datasheet comes from this faction's own books. */
function ownSource(f: FactionIndex, ds: Datasheet): boolean {
  const src = f.data.sources[ds.sourceId];
  return !src || low(src.name).startsWith(low(f.data.name));
}

/** The ally rules a unit of this faction needs one of (empty = it's one of the army's own). */
export function allyRulesFor(f: FactionIndex, ds: Datasheet): DetachmentAllies[] {
  if (ds.factionId !== f.data.id) return [];
  const army = armyKeyword(f);
  const kws = kwSet(ds);
  return factionBuildRules(f).allies.filter((a) => {
    if (!a.pool.some(([w]) => matchesWords(ds, w!))) return false;
    // From another faction's book (e.g. Brood Brothers from the Astra Militarum book).
    if (!ownSource(f, ds)) return true;
    // "even though they do not have the <Y> Faction keyword": units with Y are the army's own.
    if (a.exceptKeyword) return !kws.has(a.exceptKeyword);
    return !army || !kws.has(army);
  });
}

export const selectedRules = (list: ArmyList, f: FactionIndex) => {
  const out: DetachmentBuildRules = { allies: [], copyLimits: [], warlordGrants: [], enhancementLimits: [] };
  for (const id of list.detachmentIds) {
    const d = f.detachments.get(id);
    if (!d) continue;
    const x = parseDetachmentRules(d);
    out.allies.push(...x.allies);
    out.copyLimits.push(...x.copyLimits);
    out.warlordGrants.push(...x.warlordGrants);
    out.enhancementLimits.push(...x.enhancementLimits);
  }
  return out;
};

/** Most copies of a datasheet the list's detachments allow beyond the usual (null = no change). */
export function detachmentCopyLimit(list: ArmyList, f: FactionIndex, ds: Datasheet): number | null {
  const hits = selectedRules(list, f).copyLimits.filter((c) => c.names.includes(low(ds.name)));
  return hits.length ? Math.max(...hits.map((c) => c.max)) : null;
}

/**
 * A datasheet's own limit on how many the army can include: "you cannot include more than
 * one of this model" (itself), "...more than one PATRIARCH model" (a keyword), or "Your army
 * can only include one A or B unit" (named datasheets together).
 */
export interface UnitLimit {
  max: number;
  /** Units counted together under the limit. */
  counts: (other: Datasheet) => boolean;
  /** The limit is on this datasheet alone (a detachment's copy limit can raise it). */
  self: boolean;
  text: string;
}

export function datasheetLimit(ds: Datasheet): UnitLimit | null {
  for (const a of ds.abilities) {
    const t = plain(a.descriptionHtml);
    let m: RegExpExecArray | null;
    if ((m = /cannot include more than (one|two|three|\d+) of this (?:model|unit) in your army/i.exec(t)))
      return { max: WORDS[low(m[1]!)] ?? (low(m[1]!) === 'one' ? 1 : Number(m[1])), counts: (o) => o.id === ds.id, self: true, text: m[0] };
    if ((m = /cannot include more than (one|two|three|\d+) (.+?) (?:models?|units?) in your army/i.exec(t))) {
      const k = low(m[2]!);
      return { max: low(m[1]!) === 'one' ? 1 : WORDS[low(m[1]!)] ?? Number(m[1]), counts: (o) => kwSet(o).has(k) || low(o.name) === k, self: false, text: m[0] };
    }
    if ((m = /Your army can only include (one|two|three|\d+) (.+?) units?\b/i.exec(t))) {
      const names = m[2]!.split(/\s+or\s+|,\s*/).map(low);
      return { max: low(m[1]!) === 'one' ? 1 : WORDS[low(m[1]!)] ?? Number(m[1]), counts: (o) => names.includes(low(o.name)), self: false, text: m[0] };
    }
  }
  return null;
}

/** Most copies of this datasheet allowed, from its own limit and the list's detachments (null = the usual limit). */
export function datasheetCopyCap(list: ArmyList, f: FactionIndex, ds: Datasheet): number | null {
  const own = datasheetLimit(ds);
  const det = detachmentCopyLimit(list, f, ds);
  if (det != null) return det;
  return own?.self ? own.max : null;
}

/**
 * Copies allowed: the usual 3 / 6 / 1, lowered by the datasheet's own limit, raised by a
 * detachment's copy limit (which wins: "unless otherwise stated").
 */
export function copyLimit(list: ArmyList, f: FactionIndex, grants: GrantState[], ds: Datasheet): { limit: number; extra: number | null; cap: number | null } {
  const usual = listCopyLimit(grants, ds);
  const extra = detachmentCopyLimit(list, f, ds);
  const cap = datasheetCopyCap(list, f, ds);
  return { limit: extra != null ? Math.max(usual, extra) : cap != null ? Math.min(usual, cap) : usual, extra, cap };
}

/** "cannot be your Warlord" in the datasheet's own abilities. */
export const cannotBeWarlord = (ds: Datasheet) =>
  ds.abilities.some((a) => /cannot be (?:selected as )?your WARLORD/i.test(plain(a.descriptionHtml)));

export type Problem = { severity: 'error' | 'warning'; code: string; message: string; unitUid?: string };

/** List-building problems from detachment rules and the Warlord rule. */
export function detachmentRuleProblems(list: ArmyList, f: FactionIndex, pointsOf: (uid: string) => number): Problem[] {
  const out: Problem[] = [];
  const chosen = selectedRules(list, f);
  const chosenAllies = (ds: Datasheet) => {
    const needs = allyRulesFor(f, ds);
    return { needs, have: needs.filter((a) => chosen.allies.some((c) => c.detachment.id === a.detachment.id && c.label === a.label)) };
  };
  const totals = new Map<DetachmentAllies, number>();
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) continue;
    const { needs, have } = chosenAllies(ds);
    if (needs.length && !have.length) {
      const dets = [...new Set(needs.map((a) => a.detachment.name))];
      out.push({ severity: 'error', code: 'detachment-ally', message: `${ds.name} can only be included with ${dets.join(' or ')}.`, unitUid: u.uid });
      continue;
    }
    for (const a of have) {
      if (hasAny(ds, a.excluded)) {
        out.push({ severity: 'error', code: 'detachment-ally-excluded', message: `${a.detachment.name} doesn't allow ${ds.name} (${a.excluded.join(', ')} units are excluded).`, unitUid: u.uid });
      }
      totals.set(a, (totals.get(a) ?? 0) + pointsOf(u.uid));
      if (a.noWarlord && u.isWarlord) out.push({ severity: 'error', code: 'detachment-ally-warlord', message: `${a.detachment.name}: ${ds.name} can't be your Warlord.`, unitUid: u.uid });
    }
    // Enhancement limits ("KILL TEAM units can only contain enhancements taken from this detachment").
    const e = u.enhancementId ? f.enhancements.get(u.enhancementId) : undefined;
    for (const lim of chosen.enhancementLimits) {
      if (e && hasAny(ds, [lim.keyword]) && e.detachmentId !== lim.detachment.id)
        out.push({ severity: 'error', code: 'detachment-enhancement', message: `${lim.detachment.name}: ${ds.name} can only take enhancements from ${lim.detachment.name}.`, unitUid: u.uid });
    }
  }
  // Datasheets' own limits on units counted together (one Patriarch, one Graves of either kind).
  const seen = new Set<string>();
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    const lim = ds && datasheetLimit(ds);
    if (!ds || !lim || lim.self || seen.has(lim.text)) continue;
    seen.add(lim.text);
    const n = list.units.filter((x) => {
      const o = f.datasheets.get(x.datasheetId);
      return !!o && lim.counts(o);
    }).length;
    if (n > lim.max) out.push({ severity: 'error', code: 'unit-limit', message: `${ds.name}: ${lim.text.replace(/^./, (c) => c.toUpperCase())} (you have ${n}).` });
  }
  for (const [a, total] of totals) {
    const cap = typeof a.maxPoints === 'number' ? a.maxPoints : a.maxPoints ? a.maxPoints[list.battleSize] ?? null : null;
    if (cap != null && total > cap) out.push({ severity: 'error', code: 'detachment-ally-points', message: `${a.detachment.name}: ${a.label} units cost ${total} pts together; at most ${cap}.` });
  }

  // Detachments whose Warlord must be one of certain datasheets (and the army must include one).
  for (const w of detachmentWarlords(list, f).filter((x) => x.required)) {
    const named = (uid: string | undefined) => {
      const ds = list.units.find((x) => x.uid === uid);
      return !!ds && w.names.includes(low(f.datasheets.get(ds.datasheetId)?.name ?? ''));
    };
    const who = w.names.map((n) => f.data.datasheets.find((d) => low(d.name) === n)?.name ?? n).join(' or ');
    const warlord = list.units.find((x) => x.isWarlord);
    if (!list.units.some((x) => named(x.uid)))
      out.push({ severity: 'error', code: 'detachment-warlord', message: `${w.detachment.name}: your army must include ${who}, as its Warlord.` });
    else if (warlord && !named(warlord.uid))
      out.push({ severity: 'error', code: 'detachment-warlord', message: `${w.detachment.name}: ${who} must be your Warlord.`, unitUid: warlord.uid });
  }

  // Warlord: needs the army's Faction keyword unless a detachment allows its keyword;
  // "cannot be your Warlord" wins over everything.
  const army = armyKeyword(f);
  for (const u of list.units.filter((x) => x.isWarlord)) {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) continue;
    if (cannotBeWarlord(ds)) {
      out.push({ severity: 'error', code: 'cannot-be-warlord', message: `${ds.name} can't be your Warlord (its datasheet says so).`, unitUid: u.uid });
      continue;
    }
    const kws = kwSet(ds);
    const granted =
      chosen.warlordGrants.some((g) => kws.has(g.keyword)) || detachmentWarlords(list, f).some((w) => w.names.includes(low(ds.name)));
    const isAlly = ds.factionId !== f.data.id;
    // Allies that already can't be Warlord under their own rule are reported there.
    const reported =
      f.allyRuleOf(ds)?.noWarlordOrEnhancements ||
      chosenAllies(ds).have.some((a) => a.noWarlord) ||
      out.some((p) => p.code === 'detachment-warlord' && p.unitUid === u.uid);
    if (army && !granted && !reported && (!kws.has(army) || isAlly)) {
      const what = army.replace(/\b\w/g, (c) => c.toUpperCase());
      out.push({ severity: 'error', code: 'warlord-faction', message: `${ds.name} doesn't have the ${what} Faction keyword, so it can't be your Warlord.`, unitUid: u.uid });
    }
  }
  return out;
}
