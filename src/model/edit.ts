/** Pure list edits used by the UI. Each returns a new list. */
import type { Datasheet } from '../shared/types.ts';
import { newId, type ArmyList, type ListUnit } from './list.ts';
import { defaultSize } from './points.ts';
import type { FactionIndex } from './faction.ts';
import { detachmentChapter } from './chapters.ts';
import { availableDispositions } from './rules.ts';

export function addUnit(list: ArmyList, ds: Datasheet, uid: string = newId()): { list: ArmyList; uid: string } {
  const unit: ListUnit = {
    uid,
    datasheetId: ds.id,
    pointsLabel: ds.points[0]?.label ?? null,
    models: defaultSize(ds),
    compositionIndex: 0,
    enhancementId: null,
    attachedToUid: null,
    // A unit that must be the Warlord becomes it, if nobody else is yet.
    isWarlord: ds.mustBeWarlord && !list.units.some((u) => u.isWarlord),
    wargear: {},
  };
  return { list: { ...list, units: [...list.units, unit] }, uid: unit.uid };
}

export function duplicateUnit(list: ArmyList, uid: string, newUid: string = newId()): { list: ArmyList; uid: string } {
  const src = list.units.find((u) => u.uid === uid);
  if (!src) return { list, uid };
  const copy: ListUnit = {
    ...src,
    uid: newUid,
    isWarlord: false,
    enhancementId: null,
    attachedToUid: null,
    // Like enhancements, "this unit gains Character" picks are per unit, not copied.
    keywordPicks: [],
    // Own copy of the choices, so the two units never share arrays.
    wargear: Object.fromEntries(Object.entries(src.wargear ?? {}).map(([k, v]) => [k, [...v]])),
  };
  const i = list.units.findIndex((u) => u.uid === uid);
  const units = [...list.units];
  units.splice(i + 1, 0, copy);
  return { list: { ...list, units }, uid: copy.uid };
}

export function removeUnit(list: ArmyList, uid: string): ArmyList {
  return {
    ...list,
    units: list.units
      .filter((u) => u.uid !== uid)
      .map((u) => (u.attachedToUid === uid ? { ...u, attachedToUid: null } : u)),
  };
}

export function updateUnit(list: ArmyList, uid: string, patch: Partial<ListUnit>): ArmyList {
  let units = list.units.map((u) => (u.uid === uid ? { ...u, ...patch } : u));
  // Only one Warlord: choosing a new one clears the old.
  if (patch.isWarlord) units = units.map((u) => (u.uid === uid ? u : { ...u, isWarlord: false }));
  return { ...list, units };
}

export function toggleDetachment(list: ArmyList, f: FactionIndex, detachmentId: string): ArmyList {
  const has = list.detachmentIds.includes(detachmentId);
  const next: ArmyList = {
    ...list,
    detachmentIds: has ? list.detachmentIds.filter((d) => d !== detachmentId) : [...list.detachmentIds, detachmentId],
  };
  // Picking a chapter's detachment with no chapter chosen yet sets the chapter.
  const det = f.detachments.get(detachmentId);
  const dc = det ? detachmentChapter(det, f.chapters) : null;
  if (!has && dc && !list.chapter) next.chapter = dc;
  const options = availableDispositions(next, f);
  // Keep the disposition if still offered; pick the only option if there's exactly one.
  if (!next.disposition || !options.includes(next.disposition)) next.disposition = options.length === 1 ? options[0]! : null;
  return next;
}
