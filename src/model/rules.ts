/**
 * List-building rules shared by the UI (to offer only sensible choices) and the
 * validator (to flag anything that is still wrong).
 */
import type { Datasheet, Detachment, Enhancement } from '../shared/types.ts';
import type { ArmyList, ListUnit } from './list.ts';
import type { FactionIndex } from './faction.ts';

export function detachmentDp(det: Detachment, chapter: string | null): number {
  if (chapter) {
    const o = det.dpOverrides.find((x) => x.keyword.toLowerCase() === chapter.toLowerCase());
    if (o) return o.dp;
  }
  return det.dp;
}

export function selectedDetachments(list: ArmyList, f: FactionIndex): Detachment[] {
  return list.detachmentIds.map((id) => f.detachments.get(id)).filter((d): d is Detachment => !!d);
}

export function dpTotal(list: ArmyList, f: FactionIndex): number {
  return selectedDetachments(list, f).reduce((s, d) => s + detachmentDp(d, list.chapter), 0);
}

/** Dispositions the chosen detachments allow, in first-seen order. */
export function availableDispositions(list: ArmyList, f: FactionIndex): string[] {
  return [...new Set(selectedDetachments(list, f).flatMap((d) => d.dispositions))];
}

/** Maximum copies of one datasheet. */
export function copyLimit(ds: Datasheet): number {
  if (ds.isEpicHero) return 1;
  return ds.isBattleline ? 6 : 3;
}

/** Can this datasheet take this enhancement, ignoring per-army and per-unit limits? */
export function enhancementFits(ds: Datasheet, e: Enhancement): boolean {
  if (!e.eligibleDatasheetIds.includes(ds.id)) return false;
  if (ds.noEnhancementsRule && !(e.namedDatasheetIds ?? []).includes(ds.id)) return false;
  return !ds.isEpicHero || e.epicHeroExceptionIds.includes(ds.id);
}

/** Enhancements from the chosen detachments that this datasheet can take. */
export function enhancementChoices(list: ArmyList, f: FactionIndex, ds: Datasheet): Enhancement[] {
  const dets = new Set(list.detachmentIds);
  return f.data.enhancements.filter((e) => dets.has(e.detachmentId) && enhancementFits(ds, e));
}

/** Bodyguard datasheet ids this unit can lead, including any granted by its enhancement. */
export function leadableIds(unit: ListUnit, f: FactionIndex): Set<string> {
  const ds = f.datasheets.get(unit.datasheetId);
  const ids = new Set(ds?.leads ?? []);
  const enh = unit.enhancementId ? f.enhancements.get(unit.enhancementId) : undefined;
  for (const id of enh?.grantsLeaderOf ?? []) ids.add(id);
  return ids;
}

export function canLead(leader: ListUnit, bodyguard: Datasheet, f: FactionIndex): boolean {
  const ids = leadableIds(leader, f);
  return ids.has(bodyguard.id) || bodyguard.acceptsLeadersOf.some((x) => ids.has(x));
}

export function isLeader(unit: ListUnit, f: FactionIndex): boolean {
  return leadableIds(unit, f).size > 0;
}

export function attachedLeaders(list: ArmyList, bodyguardUid: string): ListUnit[] {
  return list.units.filter((u) => u.attachedToUid === bodyguardUid);
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/s$/, '').trim();

/** Does `other` match one of `x`'s "even if ... has already been attached" names/keywords? */
function joinsAlongside(x: Datasheet, other: Datasheet): boolean {
  if (!x.joinsAlongside) return false;
  if (x.joinsAlongside.includes('*')) return true;
  const terms = new Set(x.joinsAlongside.map(norm));
  return terms.has(norm(other.name)) || other.keywords.some((k) => terms.has(norm(k.keyword)));
}

/**
 * Why this set of Leaders can't all be attached to this bodyguard, or null if they can.
 *
 * Normally: one Leader, plus one Support Leader. Exceptions from the data:
 *  - the bodyguard allows extra Leaders (e.g. "up to two Leader units ... no more than one Command Squad");
 *  - a Leader may join "even if" a matching Leader is already attached.
 * The same Leader datasheet can never be attached twice.
 */
export function leaderSetProblem(f: FactionIndex, bodyguard: ListUnit, leaders: ListUnit[]): string | null {
  if (leaders.length <= 1) return null;
  const dss = leaders.map((l) => f.datasheets.get(l.datasheetId)).filter((d): d is Datasheet => !!d);
  if (new Set(dss.map((d) => d.id)).size < dss.length) return 'The same Leader can’t be attached to a unit twice.';

  const bds = f.datasheets.get(bodyguard.datasheetId);
  const extra = bds?.extraLeaders && (!bds.extraLeaders.minModels || bodyguard.models >= bds.extraLeaders.minModels) ? bds.extraLeaders : null;
  if (extra) {
    if (dss.length > extra.max) return `This unit can have at most ${extra.max} Leaders.`;
    const kw = extra.maxOneWithKeyword;
    if (kw && dss.filter((d) => d.keywords.some((k) => norm(k.keyword) === norm(kw)) || norm(d.name).includes(norm(kw))).length > 1) {
      return `Only one of its Leaders can be a ${kw}.`;
    }
    return null;
  }

  if (dss.length > 2) return `${dss.length} Leaders attached; normally a unit takes one Leader and one Support Leader.`;
  const [a, b] = dss as [Datasheet, Datasheet];
  if (a.isSupport !== b.isSupport) return null;
  if (joinsAlongside(a, b) || joinsAlongside(b, a)) return null;
  return a.isSupport ? 'Only one Support Leader can be attached.' : 'Only one Leader (plus one Support Leader) can be attached.';
}

/** Units in the list this leader could join right now (slot rules included). */
export function leaderTargets(list: ArmyList, f: FactionIndex, leader: ListUnit): ListUnit[] {
  if (!f.datasheets.get(leader.datasheetId)) return [];
  if (attachedLeaders(list, leader.uid).length > 0) return []; // a bodyguard can't itself lead
  return list.units.filter((b) => {
    if (b.uid === leader.uid || b.attachedToUid) return false;
    const bds = f.datasheets.get(b.datasheetId);
    if (!bds || !canLead(leader, bds, f)) return false;
    const others = attachedLeaders(list, b.uid).filter((u) => u.uid !== leader.uid);
    return leaderSetProblem(f, b, [...others, leader]) === null;
  });
}

/** The bodyguard plus every leader attached to it. */
export function combinedUnit(list: ArmyList, unit: ListUnit): ListUnit[] {
  const bodyguardUid = unit.attachedToUid ?? unit.uid;
  const bodyguard = list.units.find((u) => u.uid === bodyguardUid);
  return [...(bodyguard ? [bodyguard] : []), ...attachedLeaders(list, bodyguardUid)];
}

export function enhancementCopies(list: ArmyList, enhancementId: string): number {
  return list.units.filter((u) => u.enhancementId === enhancementId).length;
}

/** Why this unit can't take this enhancement right now, or null if it can. */
export function enhancementBlocker(list: ArmyList, unit: ListUnit, e: Enhancement): string | null {
  const used = enhancementCopies(list, e.id) - (unit.enhancementId === e.id ? 1 : 0);
  if (used >= e.maxPerArmy) return e.maxPerArmy === 1 ? 'Already taken' : `Already taken ${e.maxPerArmy} times`;
  const other = combinedUnit(list, unit).find((u) => u.uid !== unit.uid && u.enhancementId);
  if (other) return 'Another model in this combined unit has one';
  return null;
}
