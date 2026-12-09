import type { ArmyList } from '../model/list.ts';
import { emptyCollection, readCollection, type Collection } from '../model/collection.ts';

/**
 * Lists are saved in this browser's local storage. They stay on this machine
 * and browser only; export a list to keep a copy elsewhere.
 */
const LISTS_KEY = 'wh40k-listbuilder:lists:v1';

export function loadLists(): ArmyList[] {
  try {
    const raw = localStorage.getItem(LISTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    // Lists saved before wargear choices existed have no `wargear` field.
    return (parsed as ArmyList[]).map((l) => ({ ...l, units: l.units.map((u) => ({ ...u, wargear: u.wargear ?? {} })) }));
  } catch {
    return [];
  }
}

export function saveLists(lists: ArmyList[]): boolean {
  try {
    localStorage.setItem(LISTS_KEY, JSON.stringify(lists));
    return true;
  } catch {
    return false;
  }
}

const COLLECTION_KEY = 'wh40k-listbuilder:collection:v1';

export function loadCollection(): Collection {
  try {
    const raw = localStorage.getItem(COLLECTION_KEY);
    return (raw && readCollection(JSON.parse(raw))) || emptyCollection();
  } catch {
    return emptyCollection();
  }
}

export function saveCollection(c: Collection): boolean {
  try {
    localStorage.setItem(COLLECTION_KEY, JSON.stringify(c));
    return true;
  } catch {
    return false;
  }
}

export function loadPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`wh40k-listbuilder:pref:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`wh40k-listbuilder:pref:${key}`, JSON.stringify(value));
  } catch {
    // Preferences are a convenience; ignore storage failures.
  }
}
