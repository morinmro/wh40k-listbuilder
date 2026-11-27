import { describe, expect, it } from 'vitest';
import type { Datasheet, FactionData, ModelProfile, WeaponProfile } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { situation, type Target } from '../src/combat/engine.ts';
import { chooseWeapons, expectedDamage, listAttackers, listTargets, matchJobs, runJob } from '../src/combat/matchup.ts';
import { toWeapon, type AttackerWeapon } from '../src/combat/units.ts';

// Synthetic fixtures only: no Games Workshop data.

const prof = (name: string, o: Partial<WeaponProfile> = {}): WeaponProfile => ({
  line: 1, lineInWargear: 1, name, abilitiesHtml: '', range: '24"', type: 'Ranged', A: '2', BS_WS: '3+', S: '4', AP: '0', D: '1', dice: '', ...o,
});
const melee = (name: string, o: Partial<WeaponProfile> = {}) => prof(name, { range: 'Melee', type: 'Melee', ...o });
const aw = (key: string, profiles: WeaponProfile[], parts: [string, number][]): AttackerWeapon => ({
  key: `u1:${key}:${profiles[0]!.type}`, unitName: 'Squad', baseName: key, count: parts.reduce((s, [, n]) => s + n, 0),
  kind: profiles[0]!.type, profiles, parts: new Map(parts),
});
const tgt = (t: number, sv: number, w = 1, n = 10): Target => ({
  name: 'Target', keywords: new Set(['infantry']),
  groups: [{ name: 'Body', count: n, toughness: t, wounds: w, save: sv, invuln: null, fnp: null, isCharacter: false, isBodyguard: true }],
});

describe('choosing weapons for a pairing', () => {
  it('picks the better firing mode for the target', () => {
    const gun = aw('gun', [prof('Gun – spray', { A: '4', S: '4', AP: '0' }), prof('Gun – slug', { A: '1', S: '9', AP: '-3', D: '3' })], [['Trooper', 5]]);
    const vsHorde = chooseWeapons([gun], 'shooting', tgt(3, 6), situation())[0]!;
    const vsTank = chooseWeapons([gun], 'shooting', tgt(10, 3, 12, 1), situation())[0]!;
    expect(vsHorde.name).toBe('Gun – spray');
    expect(vsTank.name).toBe('Gun – slug');
    expect(vsTank.count).toBe(5);
  });

  it('shoots pistols only with models that have no other gun', () => {
    const rifle = aw('rifle', [prof('Rifle')], [['Trooper', 9]]);
    const pistol = aw('pistol', [prof('Pistol', { abilitiesHtml: 'Pistol', range: '12"' })], [['Trooper', 9], ['Sergeant', 1]]);
    const out = chooseWeapons([rifle, pistol], 'shooting', tgt(4, 4), situation());
    expect(out.map((w) => [w.name, w.count])).toEqual([['Rifle', 9], ['Pistol', 1]]);
  });

  it('fights with each model type’s best melee weapon, plus Extra Attacks weapons', () => {
    const ccw = aw('ccw', [melee('Close combat weapon', { A: '2', S: '4' })], [['Trooper', 9], ['Sergeant', 1]]);
    const sword = aw('sword', [melee('Power sword', { A: '3', S: '5', AP: '-2' })], [['Sergeant', 1]]);
    const teeth = aw('teeth', [melee('Bite', { A: '1', abilitiesHtml: 'Extra Attacks' })], [['Trooper', 9]]);
    const out = chooseWeapons([ccw, sword, teeth], 'fight', tgt(4, 3), situation({ phase: 'fight' }));
    expect(out.map((w) => [w.name, w.count])).toEqual([['Close combat weapon', 9], ['Power sword', 1], ['Bite', 9]]);
    // No ranged weapons in the Fight phase.
    expect(chooseWeapons([aw('rifle', [prof('Rifle')], [['Trooper', 9]])], 'fight', tgt(4, 3), situation({ phase: 'fight' }))).toEqual([]);
  });

  it('estimates damage that rises with a weaker target', () => {
    const w = toWeapon(prof('Gun', { A: '4', S: '5', AP: '-1' }), 1)!;
    expect(expectedDamage(w, tgt(4, 3), situation())).toBeGreaterThan(expectedDamage(w, tgt(6, 2), situation()));
  });
});

// ---- Targets from a list

const model = (name: string, T: string, W: string, Sv: string): ModelProfile => ({
  line: 1, name, M: '6"', T, Sv, invSv: '', invSvDescription: '', W, Ld: '7+', OC: '1', baseSize: '', baseSizeDescription: '',
});
const sheet = (id: string, name: string, extra: Partial<Datasheet>): Datasheet => ({
  id, name, factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: id,
  isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
  loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
  compositions: [[{ line: 1, min: 5, max: 10, name }]], maxModels: null, compositionNotes: [],
  points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 5, maxModels: 5, cost: 50 }, { models: 10, maxModels: 10, cost: 90 }] }] }],
  wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [],
  keywords: [{ keyword: 'Infantry', model: '', isFaction: false }], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
  enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
  ...extra,
});
const squad = sheet('squad', 'Line Squad', { models: [model('Line Squad', '3', '1', '5+')] });
const boss = sheet('boss', 'Squad Boss', {
  isCharacter: true, models: [model('Squad Boss', '3', '3', '4+')], compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Boss' }]],
  points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost: 40 }] }] }],
  keywords: [{ keyword: 'Character', model: '', isFaction: false }], leads: ['squad'],
});
const data: FactionData = { formatVersion: 1, id: 'X', name: 'Test', sources: {}, stratagems: [], abilities: {}, datasheets: [squad, boss], detachments: [], enhancements: [] };
const f = new FactionIndex(data);
const unit = (uid: string, ds: Datasheet, models: number, extra: Partial<ListUnit> = {}): ListUnit => ({
  uid, datasheetId: ds.id, pointsLabel: null, models, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...extra,
});
const list: ArmyList = { ...newList('X', 'Them'), units: [unit('s1', squad, 10), unit('b1', boss, 1, { attachedToUid: 's1' }), unit('s2', squad, 5)] };

describe('targets from a list', () => {
  it('uses each unit’s real size, with attached Leaders and their points', () => {
    const ts = listTargets(list, f);
    expect(ts.map((t) => [t.models, t.wounds, t.points])).toEqual([[11, 13, 130], [5, 5, 50]]);
    expect(ts[0]!.target.groups.map((g) => [g.name, g.count, g.isCharacter, g.isBodyguard])).toEqual([
      ['Line Squad', 10, false, true],
      ['Squad Boss', 1, true, false],
    ]);
    expect(ts[0]!.target.keywords.has('character')).toBe(true);
  });

  it('runs every pairing and marks units with no weapons for the phase', () => {
    const ts = listTargets(list, f);
    const att = [{ uid: 'a', label: 'Gunners', copies: 1, weapons: [aw('gun', [prof('Gun', { A: '3' })], [['Trooper', 10]])] }];
    const shooting = matchJobs(att, ts, situation()).map((j) => runJob(j, 500));
    expect(shooting.map((c) => [c.a, c.t, c.none])).toEqual([[0, 0, false], [0, 1, false]]);
    expect(shooting[1]!.meanWoundsLost).toBeGreaterThan(0);
    expect(matchJobs(att, ts, situation({ phase: 'fight' })).map((j) => runJob(j, 500).none)).toEqual([true, true]);
  });
  it('combines identical units into one entry, keeping each one’s points', () => {
    const l: ArmyList = { ...list, units: [...list.units, unit('s3', squad, 5), unit('s4', squad, 5), unit('s5', squad, 10)] };
    expect(listTargets(l, f).map((t) => t.label)).toEqual([
      'Line Squad + Squad Boss (10)', 'Line Squad (5) #1', 'Line Squad (5) #2', 'Line Squad (5) #3', 'Line Squad (10)',
    ]);
    const combined = listTargets(l, f, true);
    // The led squad differs from the plain 10-model squad; the three 5-model squads merge.
    expect(combined.map((t) => [t.label, t.copies])).toEqual([
      ['Line Squad + Squad Boss (10)', 1], ['Line Squad (5) ×3', 3], ['Line Squad (10)', 1],
    ]);
    expect(combined[1]!.pointsEach).toEqual([50, 50, 50]);
    expect(combined[1]!.models).toBe(5);
    expect(listAttackers(l, f, true).map((a) => a.copies)).toEqual([1, 3, 1]);
  });
});
