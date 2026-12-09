/**
 * List backups: a .json file holding one or more lists, and with "Back up all" the
 * model collection too, to keep a copy or move them to another browser or computer.
 * Importing always creates new lists, so it never overwrites anything already saved;
 * a collection in the file replaces the saved one only when the user agrees.
 */
import { readCollection, type Collection } from '../model/collection.ts';
import { BATTLE_SIZES, LIST_FORMAT_VERSION, newId, type ArmyList, type ListUnit } from '../model/list.ts';

export interface BackupFile {
  app: 'wh40k-listbuilder';
  kind: 'list-backup';
  version: 1;
  exportedAt: string;
  lists: ArmyList[];
  /** The model collection ("Back up all" only). */
  collection?: Collection;
}

export function backupText(lists: ArmyList[], collection?: Collection): string {
  const file: BackupFile = {
    app: 'wh40k-listbuilder', kind: 'list-backup', version: 1, exportedAt: new Date().toISOString(), lists,
    ...(collection ? { collection } : {}),
  };
  return JSON.stringify(file, null, 2);
}

export function backupFilename(lists: ArmyList[], all = false): string {
  const date = new Date().toISOString().slice(0, 10);
  const base = all ? `wh40k-backup-${date}` : lists.length === 1 ? lists[0]!.name.trim() || 'army-list' : `army-lists-${date}`;
  return `${base.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}.json`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);

function readUnit(v: unknown): ListUnit | null {
  if (!isObj(v) || typeof v.uid !== 'string' || typeof v.datasheetId !== 'string') return null;
  const wargear: Record<string, number[]> = {};
  if (isObj(v.wargear)) {
    for (const [k, counts] of Object.entries(v.wargear)) {
      if (Array.isArray(counts)) wargear[k] = counts.map((n) => (Number.isFinite(n) ? Math.max(0, Math.floor(Number(n))) : 0));
    }
  }
  return {
    uid: v.uid,
    datasheetId: v.datasheetId,
    pointsLabel: strOrNull(v.pointsLabel),
    models: Number.isFinite(v.models) ? Math.max(1, Math.floor(Number(v.models))) : 1,
    compositionIndex: Number.isFinite(v.compositionIndex) ? Math.max(0, Math.floor(Number(v.compositionIndex))) : 0,
    enhancementId: strOrNull(v.enhancementId),
    attachedToUid: strOrNull(v.attachedToUid),
    isWarlord: v.isWarlord === true,
    wargear,
    ...(Array.isArray(v.keywordPicks) ? { keywordPicks: v.keywordPicks.filter((x: unknown): x is string => typeof x === 'string') } : {}),
    ...(typeof v.keywordChoice === 'string' && v.keywordChoice ? { keywordChoice: v.keywordChoice } : {}),
  };
}

function readList(v: unknown): ArmyList | null {
  if (!isObj(v) || typeof v.factionId !== 'string' || !Array.isArray(v.units)) return null;
  const size = BATTLE_SIZES.find((b) => b.points === v.battleSize)?.points ?? 2000;
  const units = v.units.map(readUnit).filter((u): u is ListUnit => !!u);
  const uids = new Set(units.map((u) => u.uid));
  const now = new Date().toISOString();
  return {
    formatVersion: LIST_FORMAT_VERSION,
    id: newId(),
    name: str(v.name, 'Imported list'),
    factionId: v.factionId,
    battleSize: size,
    chapter: strOrNull(v.chapter),
    detachmentIds: Array.isArray(v.detachmentIds) ? v.detachmentIds.filter((d): d is string => typeof d === 'string') : [],
    disposition: strOrNull(v.disposition),
    author: strOrNull(v.author),
    event: strOrNull(v.event),
    ...(v.checkCollection === false ? { checkCollection: false } : {}),
    // Drop attachments to units that didn't survive the import.
    units: units.map((u) => (u.attachedToUid && !uids.has(u.attachedToUid) ? { ...u, attachedToUid: null } : u)),
    createdAt: str(v.createdAt, now),
    updatedAt: now,
  };
}

/** Read a backup: a backup file, a bare list, or an array of lists. Lists get new ids. */
export function parseBackup(text: string): { lists: ArmyList[]; collection: Collection | null } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "This file isn't valid JSON." };
  }
  const raw = isObj(data) && Array.isArray(data.lists) ? data.lists : Array.isArray(data) ? data : [data];
  const lists = raw.map(readList).filter((l): l is ArmyList => !!l);
  const collection = isObj(data) ? readCollection(data.collection) : null;
  if (!lists.length && !collection) return { error: 'No army lists or collection found in this file.' };
  return { lists, collection };
}

/** Avoid clashing names with lists already saved. */
export function dedupeNames(incoming: ArmyList[], existing: ArmyList[]): ArmyList[] {
  const taken = new Set(existing.map((l) => l.name));
  return incoming.map((l) => {
    let name = l.name;
    if (taken.has(name)) name = `${l.name} (imported)`;
    let n = 2;
    while (taken.has(name)) name = `${l.name} (imported ${n++})`;
    taken.add(name);
    return { ...l, name };
  });
}
