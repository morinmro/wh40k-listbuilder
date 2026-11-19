import type { ArmyList } from './list.ts';
import { battleSize, DP_HARD_CAP } from './list.ts';
import { datasheetChapter, type FactionIndex } from './faction.ts';
import { listPoints, unitPoints, sizeChoices } from './points.ts';
import { unitLoadout } from './wargear.ts';
import {
  attachedLeaders, availableDispositions, canLead, combinedUnit, copyLimit, dpTotal, enhancementCopies,
  enhancementFits, leaderSetProblem, selectedDetachments,
} from './rules.ts';

export type Severity = 'error' | 'warning';

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  /** The unit the issue is about, if any. */
  unitUid?: string;
}

/** Check a list against the matched-play rules. Problems are reported, never fixed. */
export function validateList(list: ArmyList, f: FactionIndex): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string, unitUid?: string) =>
    issues.push({ severity, code, message, ...(unitUid ? { unitUid } : {}) });
  const size = battleSize(list.battleSize);
  const nameOf = (uid: string) => {
    const u = list.units.find((x) => x.uid === uid);
    return (u && f.datasheets.get(u.datasheetId)?.name) ?? 'Unknown unit';
  };

  // ----- Points -----
  const points = listPoints(list, f);
  if (points > size.points) add('error', 'points-over', `List is ${points} pts, over the ${size.points} pt limit by ${points - size.points}.`);

  // ----- Detachments -----
  const dets = selectedDetachments(list, f);
  const dp = dpTotal(list, f);
  if (dets.length === 0) add('error', 'no-detachment', 'Choose at least one detachment.');
  for (const d of dets) if (d.isBoardingActions) add('error', 'boarding-actions', `${d.name} is a Boarding Actions detachment, not matched play.`);
  if (dp > DP_HARD_CAP) {
    add('error', 'dp-over', `Detachments cost ${dp} DP; no army can exceed ${DP_HARD_CAP} DP.`);
  } else if (dp > size.maxDp && !(size.singleDetachmentMayExceed && dets.length === 1)) {
    add('error', 'dp-over', `Detachments cost ${dp} DP; ${size.name} allows ${size.maxDp} DP${size.singleDetachmentMayExceed ? ' (unless you take a single detachment)' : ''}.`);
  }

  // ----- Disposition -----
  const dispositions = availableDispositions(list, f);
  if (!list.disposition) {
    if (dets.length) add('error', 'no-disposition', 'Choose a force disposition.');
  } else if (!dispositions.includes(list.disposition)) {
    add('error', 'bad-disposition', `None of your detachments allow the ${list.disposition} disposition.`);
  }

  // ----- Units: datasheet copies -----
  const byDatasheet = new Map<string, number>();
  for (const u of list.units) byDatasheet.set(u.datasheetId, (byDatasheet.get(u.datasheetId) ?? 0) + 1);
  for (const [id, n] of byDatasheet) {
    const ds = f.datasheets.get(id);
    if (!ds) continue;
    const limit = copyLimit(ds);
    if (n > limit) {
      const why = ds.isEpicHero ? 'Epic Heroes are unique' : ds.isBattleline ? 'Battleline limit is 6' : 'limit is 3';
      add('error', 'too-many-copies', `${n} × ${ds.name}: ${why}.`);
    }
  }

  // ----- Per unit -----
  const chapterOf = (dsId: string) => {
    const ds = f.datasheets.get(dsId);
    return ds ? datasheetChapter(ds, f.chapters) : null;
  };
  for (const u of list.units) {
    const ds = f.datasheets.get(u.datasheetId);
    if (!ds) {
      add('error', 'unknown-datasheet', 'A unit in this list no longer exists in the data.', u.uid);
      continue;
    }
    const pts = unitPoints(list, u, f);
    if (ds.points.length === 0) add('warning', 'no-points', `${ds.name} has no points value in the data.`, u.uid);
    else if (pts.base === null) add('error', 'bad-size', `${ds.name}: ${u.models} models isn't a legal size (${sizeChoices(ds, u.pointsLabel).join(', ')}).`, u.uid);

    for (const p of unitLoadout(ds, u).problems) add('error', 'wargear', `${ds.name}: ${p}`, u.uid);

    if (f.chapters.length) {
      const c = chapterOf(u.datasheetId);
      if (c && list.chapter && c !== list.chapter) add('error', 'wrong-chapter', `${ds.name} is ${c}, but this army is ${list.chapter}.`, u.uid);
    }

    // Enhancements
    if (u.enhancementId) {
      const e = f.enhancements.get(u.enhancementId);
      if (!e) add('error', 'unknown-enhancement', `${ds.name}'s enhancement no longer exists in the data.`, u.uid);
      else {
        const label = e.isUpgrade ? 'upgrade' : 'enhancement';
        if (!list.detachmentIds.includes(e.detachmentId)) add('error', 'enhancement-detachment', `${e.name} needs the ${e.detachmentName} detachment.`, u.uid);
        if (ds.isEpicHero && !e.epicHeroExceptionIds.includes(ds.id)) add('error', 'enhancement-epic-hero', `${ds.name} is an Epic Hero and can't take ${e.name}.`, u.uid);
        else if (!enhancementFits(ds, e)) add('error', 'enhancement-ineligible', `${ds.name} can't take the ${label} ${e.name}.`, u.uid);
      }
    }

    // Leaders
    if (u.attachedToUid) {
      const b = list.units.find((x) => x.uid === u.attachedToUid);
      const bds = b && f.datasheets.get(b.datasheetId);
      if (!b || !bds) add('error', 'leader-missing-bodyguard', `${ds.name} is attached to a unit that's no longer in the list.`, u.uid);
      else {
        if (!canLead(u, bds, f)) add('error', 'leader-ineligible', `${ds.name} can't lead ${bds.name}.`, u.uid);
        if (b.attachedToUid) add('error', 'leader-chain', `${ds.name} is attached to ${bds.name}, which is itself attached to another unit.`, u.uid);
        if (attachedLeaders(list, u.uid).length) add('error', 'leader-is-bodyguard', `${ds.name} has leaders attached but is also attached to ${bds.name}.`, u.uid);
      }
    }
  }

  // Bodyguard slots: one Leader and one Support Leader, plus datasheet exceptions
  for (const b of list.units) {
    const leaders = attachedLeaders(list, b.uid);
    if (leaders.length === 0) continue;
    const slotProblem = leaderSetProblem(f, b, leaders);
    if (slotProblem) add('error', 'leader-slots', `${nameOf(b.uid)}: ${slotProblem}`, b.uid);

    const withEnh = combinedUnit(list, b).filter((u) => u.enhancementId);
    if (withEnh.length > 1)
      add('error', 'combined-enhancements', `${nameOf(b.uid)} and its leaders have ${withEnh.length} enhancements/upgrades; a combined unit can have only 1.`, b.uid);
  }

  // Enhancement copies across the army
  const enhIds = new Set(list.units.map((u) => u.enhancementId).filter((x): x is string => !!x));
  for (const id of enhIds) {
    const e = f.enhancements.get(id);
    const n = enhancementCopies(list, id);
    if (e && n > e.maxPerArmy) add('error', 'enhancement-copies', `${e.name} is taken ${n} times (max ${e.maxPerArmy}).`);
  }

  // Chapter mixing when no chapter is chosen
  if (f.chapters.length && !list.chapter) {
    const used = new Set(list.units.map((u) => chapterOf(u.datasheetId)).filter((c): c is string => !!c));
    if (used.size > 1) add('error', 'mixed-chapters', `Units from several chapters (${[...used].join(', ')}). Choose one chapter.`);
  }

  // ----- Warlord -----
  const warlords = list.units.filter((u) => u.isWarlord);
  const forced = list.units.filter((u) => f.datasheets.get(u.datasheetId)?.mustBeWarlord);
  if (list.units.length === 0) {
    add('error', 'no-units', 'Add units to your army.');
    add('error', 'no-warlord', 'Your army needs a Warlord: add a Character and mark it as Warlord.');
  } else if (warlords.length === 0) {
    const hasCharacter = list.units.some((u) => f.datasheets.get(u.datasheetId)?.isCharacter);
    add('error', 'no-warlord', hasCharacter ? 'Choose a Warlord.' : 'Your army needs a Warlord: add a Character and mark it as Warlord.');
  }
  if (warlords.length > 1) add('error', 'many-warlords', `${warlords.length} units are marked Warlord; choose one.`);
  for (const w of warlords) {
    const ds = f.datasheets.get(w.datasheetId);
    if (ds && !ds.isCharacter) add('error', 'warlord-not-character', `${ds.name} isn't a Character, so it can't be your Warlord.`, w.uid);
  }
  // Units that "must be your Warlord": several may be taken, but one of them must be the Warlord.
  if (forced.length && !forced.some((u) => u.isWarlord)) {
    const names = [...new Set(forced.map((u) => nameOf(u.uid)))];
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    add('error', 'forced-warlord', `${who} must be your Warlord.`, forced.length === 1 ? forced[0]!.uid : undefined);
  }

  return issues;
}
