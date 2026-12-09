import { describe, expect, it } from 'vitest';
import {
  addCountsAs, canField, collectionIssues, emptyCollection, readCollection, removeCountsAs, setOwned, shortfalls, tracksFaction,
  type Collection,
} from '../src/model/collection.ts';
import { newId, newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { backupText, parseBackup } from '../src/export/backup.ts';

const e = (name: string, factionId = 'X') => ({ name, factionId });
const unit = (datasheetId: string): ListUnit => ({
  uid: newId(), datasheetId, pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {},
});
const list = (...ids: string[]): ArmyList => ({ ...newList('X', 'Test'), units: ids.map(unit) });

/** 1 Rhino kit that can also be built as a Razorback; 2 Squads. */
function sample(): Collection {
  let c = emptyCollection();
  c = setOwned(c, 'rhino', e('Rhino'), 1);
  c = addCountsAs(c, 'rhino', e('Rhino'), 'razor', e('Razorback'));
  c = setOwned(c, 'squad', e('Squad'), 2);
  return c;
}

describe('collection', () => {
  it('records owned units and drops ones set to zero', () => {
    let c = setOwned(emptyCollection(), 'a', e('Alpha'), 2);
    expect(c.owned).toEqual({ a: 2 });
    expect(c.updatedAt).not.toBeNull();
    c = setOwned(c, 'a', e('Alpha'), 0);
    expect(c.owned).toEqual({});
    expect(c.entries).toEqual({});
  });

  it('fields a datasheet through counts-as', () => {
    const c = sample();
    expect(canField(c, 'razor')).toBe(true);
    expect(canField(c, 'squad')).toBe(true);
    expect(canField(c, 'other')).toBe(false);
    expect(canField(removeCountsAs(c, 'rhino', 'razor'), 'razor')).toBe(false);
  });

  it('a kit that counts as two datasheets fills only one place', () => {
    const c = sample();
    expect(shortfalls(c, list('rhino'))).toEqual([]);
    expect(shortfalls(c, list('razor'))).toEqual([]);
    expect(shortfalls(c, list('rhino', 'razor'))).toEqual([{ datasheetId: 'razor', need: 1, have: 0 }]);
    expect(shortfalls(c, list('squad', 'squad', 'squad'))).toEqual([{ datasheetId: 'squad', need: 3, have: 2 }]);
  });

  it('shares owned units out so as many places as possible are filled', () => {
    // Two kits: A builds as X or Y, B only as X. A list of X and Y needs B as X and A as Y,
    // even when X comes first and would take A.
    let c = emptyCollection();
    c = setOwned(c, 'A', e('A'), 1);
    c = addCountsAs(c, 'A', e('A'), 'X', e('X'));
    c = addCountsAs(c, 'A', e('A'), 'Y', e('Y'));
    c = setOwned(c, 'B', e('B'), 1);
    c = addCountsAs(c, 'B', e('B'), 'X', e('X'));
    expect(shortfalls(c, list('X', 'Y'))).toEqual([]);
    expect(shortfalls(c, list('X', 'Y', 'X'))).toEqual([{ datasheetId: 'X', need: 2, have: 1 }]);
  });

  it('notes shortfalls only for factions the collection tracks', () => {
    const c = sample();
    expect(tracksFaction(c, 'X')).toBe(true);
    expect(tracksFaction(c, 'Y')).toBe(false);
    const l = list('squad', 'squad', 'squad', 'tank');
    const notes = collectionIssues(c, l, (id) => ({ squad: 'Squad', tank: 'Tank' })[id]);
    expect(notes.map((n) => n.message)).toEqual([
      'Squad: 3 units in this list; your collection covers 2.',
      'Tank: not in your collection.',
    ]);
    expect(notes.every((n) => n.severity === 'warning')).toBe(true);
    expect(notes[0]!.unitUid).toBe(l.units[2]!.uid);
    expect(collectionIssues(c, { ...l, factionId: 'Y' }, () => undefined)).toEqual([]);
  });

  it('reads back a saved collection and drops anything malformed', () => {
    const c = sample();
    expect(readCollection(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(readCollection({ owned: { a: 'x', b: 2 }, entries: { b: e('B') }, countsAs: { b: ['b', 'missing'] } })!.owned).toEqual({ b: 2 });
    expect(readCollection('nope')).toBeNull();
  });

  it('travels in Back up all and comes back on import', () => {
    const c = sample();
    const l = list('squad');
    const back = parseBackup(backupText([l], c));
    expect('error' in back).toBe(false);
    if ('error' in back) return;
    expect(back.lists).toHaveLength(1);
    expect(back.collection).toEqual(c);
    // A backup holding only a collection is fine too.
    const only = parseBackup(backupText([], c));
    expect('error' in only ? null : only.collection).toEqual(c);
    // A single-list file has no collection.
    const single = parseBackup(backupText([l]));
    expect('error' in single ? 'error' : single.collection).toBeNull();
  });
});

describe('collection check per list', () => {
  it('can be switched off for a list, and that survives a backup', () => {
    const c = sample();
    const l = { ...list('squad', 'squad', 'squad'), checkCollection: false };
    expect(collectionIssues(c, l, () => 'Squad')).toEqual([]);
    expect(collectionIssues(c, { ...l, checkCollection: true }, () => 'Squad')).toHaveLength(1);
    const back = parseBackup(backupText([l]));
    expect('error' in back ? null : back.lists[0]!.checkCollection).toBe(false);
    const on = parseBackup(backupText([list('squad')]));
    expect('error' in on ? null : 'checkCollection' in on.lists[0]!).toBe(false);
  });
});
