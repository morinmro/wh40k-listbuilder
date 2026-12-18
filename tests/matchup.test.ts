import { describe, expect, it } from 'vitest';
import type { Datasheet, FactionData, ModelProfile, WeaponProfile } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { DEFAULT_SITUATION, situation, type Target } from '../src/combat/engine.ts';
import { armySummary, chooseWeapons, optionedPairing, defendedTarget, entryOptions, expectedDamage, listAttackers, listTargets, matchJobs, pairSituation, pairing, runJob, type MatchCell, type MatchTarget } from '../src/combat/matchup.ts';
import { applyAttackBonuses, bonusesFor, conditionKey, parseAttackBonuses } from '../src/combat/bonuses.ts';
import { buildTarget, listUnitTarget, parseLeaderDefence, parseWargearDefence, parseWeaponGrants, toWeapon, unitBonuses, unitGrants, withGrants, type AttackerWeapon } from '../src/combat/units.ts';
import { abilityOptions, choiceSection, groupAbilities, pickText } from '../src/model/abilityOptions.ts';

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

  it('fights with every model of a type, best weapon first', () => {
    const models = new Map([['Trooper', 5]]);
    // 2 of 5 swapped their chainsword for a fist: all 5 fight.
    const chain = { ...aw('chain', [melee('Chainsword', { A: '3', S: '4' })], [['Trooper', 3]]), partModels: models };
    const fist = { ...aw('fist', [melee('Fist', { A: '3', S: '8', AP: '-2', D: '2' })], [['Trooper', 2]]), partModels: models };
    const out = chooseWeapons([chain, fist], 'fight', tgt(4, 3), situation({ phase: 'fight' }));
    expect(out.map((w) => [w.name, w.count])).toEqual([['Chainsword', 3], ['Fist', 2]]);
    // Models carrying two of a melee weapon fight with one of them.
    const pair = { ...aw('pair', [melee('Scalpel')], [['Trooper', 10]]), partModels: models };
    expect(chooseWeapons([pair], 'fight', tgt(4, 3), situation({ phase: 'fight' }))[0]!.count).toBe(5);
    // Without model counts, only the best weapon's carriers fight (as before).
    const unknown = chooseWeapons([aw('chain', [melee('Chainsword')], [['Trooper', 3]]), aw('fist', [melee('Fist', { S: '8' })], [['Trooper', 2]])], 'fight', tgt(4, 3), situation({ phase: 'fight' }));
    expect(unknown.map((w) => [w.name, w.count])).toEqual([['Fist', 2]]);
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
    const att = [{ uid: 'a', label: 'Gunners', copies: 1, weapons: [aw('gun', [prof('Gun', { A: '3' })], [['Trooper', 10]])], grants: [] }];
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

// ---- Wargear that protects, and the army summary

describe('wargear saves on targets', () => {
  it('reads the unconditional wordings only', () => {
    expect(parseWargearDefence('The bearer has a <b>4+</b> invulnerable save.')).toEqual([{ scope: 'bearer', invuln: 4 }]);
    expect(parseWargearDefence('The bearer has a Wounds characteristic of 4. The bearer has a Save characteristic of 2+.')).toEqual([
      { scope: 'bearer', wounds: 4 },
      { scope: 'bearer', save: 2 },
    ]);
    expect(parseWargearDefence('Models in the bearer’s unit have the Feel No Pain 6+ ability.')).toEqual([{ scope: 'unit', fnp: 6 }]);
    expect(parseWargearDefence('While this model is leading a unit, models in that unit have a 5+ invulnerable save.')).toEqual([{ scope: 'led', invuln: 5 }]);
    expect(parseWargearDefence('The bearer has the Feel No Pain 5+ ability against mortal wounds.')).toEqual([]);
    expect(parseWargearDefence('While a friendly unit is within 6" of the bearer, models in that unit have a 4+ invulnerable save.')).toEqual([]);
  });

  it('protects only the models that carry the item, and the unit a Leader leads', () => {
    const shieldSquad = sheet('shields', 'Shield Squad', {
      models: [model('Captain', '4', '2', '3+'), model('Trooper', '4', '1', '3+')],
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Captain' }, { line: 2, min: 4, max: 9, name: 'Trooper' }]],
      loadoutHtml: 'The Captain is equipped with: sword. 1 Trooper is equipped with: rifle; storm shield. Every other model is equipped with: rifle.',
      abilities: [{ line: 1, abilityId: '', name: 'Storm shield', descriptionHtml: 'The bearer has a 4+ invulnerable save.', type: 'Wargear', parameter: '', model: '' }],
    });
    const halo = sheet('halo', 'Halo Lord', {
      isCharacter: true, models: [model('Halo Lord', '4', '5', '2+')], compositions: [[{ line: 1, min: 1, max: 1, name: 'Halo Lord' }]],
      loadoutHtml: 'This model is equipped with: iron halo.',
      abilities: [{ line: 1, abilityId: '', name: 'Iron halo', descriptionHtml: 'While this model is leading a unit, models in that unit have a 5+ invulnerable save.', type: 'Wargear', parameter: '', model: '' }],
    });
    const squadUnit = unit('q1', shieldSquad, 5);
    const alone = listUnitTarget('Shield Squad', [{ ds: shieldSquad, unit: squadUnit }]);
    expect(alone.groups.map((g) => [g.name, g.count, g.invuln])).toEqual([['Trooper', 3, null], ['Captain', 1, null], ['Trooper', 1, 4]]);
    const led = listUnitTarget('Led', [{ ds: shieldSquad, unit: squadUnit }, { ds: halo, unit: unit('h1', halo, 1, { attachedToUid: 'q1' }) }]);
    expect(led.groups.map((g) => [g.name, g.invuln])).toEqual([['Trooper', 5], ['Captain', 5], ['Trooper', 4], ['Halo Lord', 5]]);
    // The halo does nothing for the Lord on its own.
    expect(listUnitTarget('Lord', [{ ds: halo, unit: unit('h2', halo, 1) }]).groups[0]!.invuln).toBeNull();
  });
});

describe('army summary', () => {
  const mt = (uid: string, pointsEach: number[]): MatchTarget => ({
    uid, label: uid, copies: pointsEach.length, target: tgt(4, 4), points: pointsEach[0]!, pointsEach, models: 10, wounds: 10,
  });
  const c = (a: number, t: number, wounds: number): MatchCell => ({ a, t, none: false, meanKilled: 0, meanWoundsLost: wounds, destroyChance: 0, median: 0, p25: 0, p75: 0 });

  it('spreads attacks so a target isn’t removed more than once', () => {
    const atts = [{ uid: 'x', label: 'X', copies: 2, weapons: [], grants: [] }];
    const ts = [mt('A', [100]), mt('B', [100])];
    // Each attacker removes 70% of A or 50% of B.
    const s = armySummary(atts, ts, (a, t) => c(a, t, t === 0 ? 7 : 5));
    expect(s.assignments.map((x) => [x.t, Math.round(x.points)])).toEqual([[0, 70], [1, 50]]);
    expect(Math.round(s.points)).toBe(120);
    expect(s.totalPoints).toBe(200);
    expect(s.idle).toBe(0);
  });

  it('counts each copy of a combined target, and units with nothing to attack', () => {
    const atts = [{ uid: 'x', label: 'X', copies: 2, weapons: [], grants: [] }, { uid: 'y', label: 'Y', copies: 1, weapons: [], grants: [] }];
    const s = armySummary(atts, [mt('A', [75, 85])], (a, t) => (a === 1 ? { ...c(a, t, 0), none: true } : c(a, t, 10)));
    expect(s.assignments.map((x) => [x.targetCopy, x.points])).toEqual([[1, 85], [0, 75]]);
    expect(s.idle).toBe(1);
  });
});

describe('weapon abilities from unit and Leader abilities', () => {
  const ab = (name: string, descriptionHtml: string, type = 'Datasheet') => ({ line: 1, abilityId: '', name, descriptionHtml, type, parameter: '', model: '' });

  it('reads enhancement wordings for the bearer’s own weapons and the unit it leads', () => {
    expect(parseWeaponGrants('The bearer’s melee weapons have the [LETHAL HITS] and [LANCE] abilities.'))
      .toEqual([{ scope: 'self', kind: 'Melee', abilities: ['LETHAL HITS', 'LANCE'] }]);
    expect(parseWeaponGrants('Ranged weapons equipped by the bearer have the [IGNORES COVER] ability.'))
      .toEqual([{ scope: 'self', kind: 'Ranged', abilities: ['IGNORES COVER'] }]);
    expect(parseWeaponGrants('While the bearer is leading a unit, ranged weapons equipped by models in that unit have the [ASSAULT] ability.'))
      .toEqual([{ scope: 'led', kind: 'Ranged', abilities: ['ASSAULT'] }]);
  });

  it('reads leading, own-unit and wargear wordings, and skips conditional ones', () => {
    expect(parseWeaponGrants('While this model is leading a unit, ranged weapons equipped by models in that unit have the [SUSTAINED HITS 1] ability.'))
      .toEqual([{ scope: 'led', kind: 'Ranged', abilities: ['SUSTAINED HITS 1'] }]);
    expect(parseWeaponGrants('While this model is leading a unit, melee weapons equipped by models in that unit have the [LETHAL HITS] and [LANCE] abilities.'))
      .toEqual([{ scope: 'led', kind: 'Melee', abilities: ['LETHAL HITS', 'LANCE'] }]);
    expect(parseWeaponGrants('While this unit contains a Prime, ranged weapons equipped by models in this unit have the [SUSTAINED HITS 1] ability.'))
      .toEqual([{ scope: 'unit', contains: 'Prime', kind: 'Ranged', abilities: ['SUSTAINED HITS 1'] }]);
    expect(parseWeaponGrants('Ranged weapons equipped by models in the bearer’s unit have the [IGNORES COVER] ability.'))
      .toEqual([{ scope: 'bearer', kind: 'Ranged', abilities: ['IGNORES COVER'] }]);
    for (const s of [
      'Each time this unit makes a Charge move, until the end of the turn, weapons equipped by models in this unit have the [LANCE] ability.',
      'Ranged weapons equipped by models in this unit have the [LETHAL HITS] ability while targeting an enemy unit within half range.',
      'While a friendly Gaunt unit is within 6" of this model, ranged weapons equipped by models in that unit have the [ASSAULT] ability.',
    ])
      expect(parseWeaponGrants(s)).toEqual([]);
  });

  const cmd = sheet('cmd', 'Command Squad', {
    isCharacter: true,
    models: [model('Trooper', '3', '1', '4+'), model('Prime', '3', '3', '4+')],
    compositions: [[{ line: 1, min: 1, max: 1, name: 'Prime' }, { line: 2, min: 4, max: 4, name: 'Troopers' }]],
    abilities: [ab('Prime', 'While this unit contains a Prime, ranged weapons equipped by models in this unit have the [SUSTAINED HITS 1] ability.')],
  });
  const officer = sheet('off', 'Officer', {
    isCharacter: true, models: [model('Officer', '3', '3', '4+')], compositions: [[{ line: 1, min: 1, max: 1, name: 'Officer' }]],
    abilities: [ab('Orders', 'While this model is leading a unit, ranged weapons equipped by models in that unit have the [LETHAL HITS] ability.')],
  });

  it('applies own-unit grants to the whole attached unit, and leading grants only when attached', () => {
    const led = unitGrants([{ ds: squad, unit: unit('s', squad, 10) }, { ds: cmd, unit: unit('c', cmd, 5) }]);
    expect(led.map((g) => [g.source, g.abilities])).toEqual([['Prime', ['SUSTAINED HITS 1']]]);
    // Not leading: its leading ability does nothing.
    expect(unitGrants([{ ds: officer, unit: unit('o', officer, 1) }])).toEqual([]);
    expect(unitGrants([{ ds: squad, unit: unit('s', squad, 10) }, { ds: officer, unit: unit('o', officer, 1) }]).map((g) => g.source)).toEqual(['Orders']);
  });

  it('needs the named model in the unit', () => {
    const noPrime = sheet('np', 'Other Squad', { ...cmd, id: 'np', compositions: [[{ line: 2, min: 5, max: 5, name: 'Troopers' }]] });
    expect(unitGrants([{ ds: noPrime, unit: unit('n', noPrime, 5) }])).toEqual([]);
  });

  it('adds the granted abilities to matching weapons only', () => {
    const rifle = aw('rifle', [prof('Rifle', { abilitiesHtml: 'Rapid Fire 1' })], [['Trooper', 9]]);
    const knife = aw('knife', [melee('Knife')], [['Trooper', 9]]);
    const [r, k] = withGrants([rifle, knife], [{ scope: 'unit', kind: 'Ranged', abilities: ['SUSTAINED HITS 1'] }]);
    expect(r!.profiles[0]!.abilitiesHtml).toBe('Rapid Fire 1, SUSTAINED HITS 1');
    expect(k).toBe(knife);
    // Already has it: unchanged.
    const twice = withGrants([r!], [{ scope: 'unit', kind: null, abilities: ['SUSTAINED HITS 1'] }]);
    expect(twice[0]!.profiles[0]!.abilitiesHtml).toBe('Rapid Fire 1, SUSTAINED HITS 1');
    // The engine reads it.
    const plain = expectedDamage(toWeapon(rifle.profiles[0]!, 9)!, tgt(4, 4), situation());
    expect(expectedDamage(toWeapon(r!.profiles[0]!, 9)!, tgt(4, 4), situation())).toBeGreaterThan(plain);
  });
});

describe('detachment attack bonuses', () => {
  const rule = (s: string) => parseAttackBonuses(s, 'Test Det', 'Drill');

  it('reads unit keywords, attack type, target restrictions and the effect', () => {
    expect(rule('Each time a model in a Trooper unit from your army makes a ranged attack that targets a visible unit (excluding MONSTERS and VEHICLES ), that attack has the [LETHAL HITS] ability.'))
      .toEqual([{ source: 'Test Det', rule: 'Drill', unitKeywords: ['trooper'], kind: 'Ranged', target: 'non-monster/vehicle', ability: 'LETHAL HITS' }]);
    expect(rule('Each time a model in a Tank unit from your army makes a ranged attack that targets a visible MONSTER or VEHICLE unit, that attack has the [LETHAL HITS] ability.')[0])
      .toMatchObject({ unitKeywords: ['tank'], target: 'monster/vehicle' });
    expect(rule('Each time a model in a SEER or WARDEN unit from your army makes an attack, re-roll a Hit roll of 1.')[0])
      .toMatchObject({ unitKeywords: ['seer', 'warden'], kind: null, target: null, rerollHits: 'ones' });
    expect(rule('Each time a model in a KNIGHT unit from your army makes a ranged attack that targets a visible target or makes a melee attack, re-roll a Hit roll of 1.')[0])
      .toMatchObject({ kind: null, target: null });
  });

  it('turns doctrines and target conditions it can’t check into conditions, and skips “this unit” in detachments', () => {
    expect(rule('Each time a model in this unit makes an attack, add 1 to the Hit roll.')).toEqual([]);
    expect(rule('Each time a model in a Trooper unit from your army makes an attack: If the Iron Doctrine is active for that unit, re-roll a Hit roll of 1.')[0])
      .toMatchObject({ condition: 'the Iron Doctrine is active for that unit', rerollHits: 'ones' });
    expect(rule('Each time a model in a Trooper unit from your army makes a ranged attack that targets the closest eligible unit, that attack has the [LETHAL HITS] ability.')[0])
      .toMatchObject({ condition: 'the target is the closest eligible unit', target: null, ability: 'LETHAL HITS' });
  });

  it('reads "While a KEYWORD unit from your army is …, each time a model in that unit …" as a condition', () => {
    expect(rule('While a TROOPER unit from your army is affected by a Command, each time a model in that unit makes an attack, re-roll a Hit roll of 1.'))
      .toMatchObject([{ unitKeywords: ['trooper'], condition: 'the unit is affected by a Command', rerollHits: 'ones' }]);
  });

  it('reads unit, Leader, wargear and enhancement wordings', () => {
    const unit = (s: string) => parseAttackBonuses(s, 'Squad', 'Drill', 'unit');
    const bearer = (s: string) => parseAttackBonuses(s, 'Squad', 'Relic', 'bearer');
    expect(unit('Each time a model in this unit makes an attack, re-roll a Hit roll of 1.')[0]).toMatchObject({ unitKeywords: [], rerollHits: 'ones' });
    expect(unit('While this model is leading a unit, each time a model in that unit makes an attack, add 1 to the Hit roll.')[0])
      .toMatchObject({ leading: true, hitMod: 1 });
    expect(unit('While this model is leading a unit, each time a model in that unit makes an attack, you can re-roll the Wound roll.')[0])
      .toMatchObject({ leading: true, rerollWounds: 'failed' });
    // Two effects in one sentence; a condition before it.
    expect(unit('While this unit is below its Starting Strength, each time a model in this unit makes a ranged attack that targets a MONSTER or VEHICLE unit, re-roll a Hit roll of 1 and re-roll a Wound roll of 1.'))
      .toMatchObject([
        { kind: 'Ranged', target: 'monster/vehicle', condition: 'this unit is below its Starting Strength', rerollHits: 'ones' },
        { kind: 'Ranged', target: 'monster/vehicle', condition: 'this unit is below its Starting Strength', rerollWounds: 'ones' },
      ]);
    expect(unit('Each time a model in this unit makes a melee attack, if this unit made a Charge move this turn, add 1 to the Wound roll.')[0])
      .toMatchObject({ kind: 'Melee', condition: 'this unit made a Charge move this turn', woundMod: 1 });
    expect(unit('In your Shooting phase, each time a model in this unit makes an attack, add 1 to the Hit roll.')[0]).toMatchObject({ kind: 'Ranged', hitMod: 1 });
    expect(bearer('Each time a model in the bearer’s unit makes an attack, re-roll a Hit roll of 1.')[0]).toMatchObject({ rerollHits: 'ones' });
    expect(bearer('While the bearer is leading a unit, each time a model in that unit makes an attack, add 1 to the Wound roll.')[0]).toMatchObject({ leading: true, woundMod: 1 });
    // "this unit" is the bearer's datasheet's wording, not a wargear one; Critical Wound effects aren't modelled.
    expect(bearer('Each time a model in this unit makes an attack, add 1 to the Hit roll.')).toEqual([]);
    expect(unit('Each time a model in this unit makes an attack, on a Critical Wound, that attack has the [PRECISION] ability.')).toEqual([]);
  });

  it('reads "Each time this model makes an attack" for a lone model, with an "instead" upgrade', () => {
    const text = 'Each time this model makes an attack that targets an enemy unit, re-roll a Hit roll of 1 and, if that unit is within range of an objective marker you do not control, you can re-roll the Hit roll instead.';
    expect(parseAttackBonuses(text, 'Tank', 'Spearhead', 'unit', true)).toEqual([
      { source: 'Tank', rule: 'Spearhead', unitKeywords: [], kind: null, target: null, rerollHits: 'ones' },
      { source: 'Tank', rule: 'Spearhead', unitKeywords: [], kind: null, target: null, condition: 'the target is within range of an objective marker you do not control', rerollHits: 'failed' },
    ]);
    // Not a lone model (several models, or a Leader attached): one model's bonus can't be applied alone.
    expect(parseAttackBonuses(text, 'Tank', 'Spearhead', 'unit')).toEqual([]);
    expect(parseAttackBonuses(text, 'Tank', 'Spearhead', 'bearer', true)).toEqual([]);
  });

  it('reads BS/WS, Strength and AP improvements, and "While that unit is …" states as conditions', () => {
    const unit = (s: string) => parseAttackBonuses(s, 'Squad', 'Drill', 'unit');
    // Synthetic wordings in the shape of the real rules.
    expect(unit('Each time a model in this unit makes an attack that targets their Marked unit, improve the Ballistic Skill characteristic of that attack by 1 and that attack has the [IGNORES COVER] ability.'))
      .toMatchObject([
        // BS only matters to ranged attacks, so it isn't WS in the Fight phase.
        { condition: 'the target is their Marked unit', skillMod: 1, kind: 'Ranged' },
        { condition: 'the target is their Marked unit', ability: 'IGNORES COVER', kind: null },
      ]);
    expect(unit('When this unit is selected to fight, you can spend 1 token to Charge it. While that unit is Charged, each time a model in that unit makes a melee attack, improve the Strength and Armour Penetration characteristics of that attack by 1.'))
      .toMatchObject([
        { kind: 'Melee', condition: 'that unit is Charged', strengthMod: 1 },
        { kind: 'Melee', condition: 'that unit is Charged', apMod: -1 },
      ]);
    expect(unit('Each time a model in this unit makes a melee attack that targets a unit (excluding MONSTERS and VEHICLES ), improve the Armour Penetration characteristic of that attack by 1.'))
      .toMatchObject([{ kind: 'Melee', target: 'non-monster/vehicle', apMod: -1 }]);
    // "that unit" without a state or leading is still not this unit's attack.
    expect(unit('Each time a model in that unit makes an attack, add 1 to the Hit roll.')).toEqual([]);
    // Options under headings only apply while that option is chosen.
    expect(unit('Iron Imperative Ranged weapons in this unit have the [HEAVY] ability. Each time a model in this unit makes an attack, improve the Armour Penetration characteristic of that attack by 1.'))
      .toMatchObject([{ condition: 'the Iron Imperative is active', apMod: -1 }]);
  });

  it('applies BS/WS, Strength and AP bonuses to the situation', () => {
    const [s, a] = parseAttackBonuses('Each time a model in this unit makes an attack, improve the Strength and Armour Penetration characteristics of that attack by 1.', 'Squad', 'Drill', 'unit');
    const [k] = parseAttackBonuses('Each time a model in this unit makes an attack, improve the Weapon Skill characteristic of that attack by 1.', 'Squad', 'Drill', 'unit');
    const { sit } = applyAttackBonuses([], DEFAULT_SITUATION, [s!, a!, k!]);
    expect(sit).toMatchObject({ strengthMod: 1, apMod: -1, skillMod: 1, hitMod: 0 });
  });

  it('applies conditional bonuses only when ticked', () => {
    const [b] = rule('Each time a model in a Trooper unit from your army makes an attack: If the Iron Doctrine is active for that unit, re-roll a Hit roll of 1.');
    expect(bonusesFor([b!], new Set(['trooper']), 'shooting', tgt(4, 4))).toEqual([]);
    expect(bonusesFor([b!], new Set(['trooper']), 'shooting', tgt(4, 4), new Set([conditionKey(b!)]))).toEqual([b]);
  });

  it('applies only to matching units, phases and targets', () => {
    const [vsInfantry, vsVehicles] = [
      ...rule('Each time a model in a Trooper unit from your army makes a ranged attack that targets a visible unit (excluding MONSTERS and VEHICLES), that attack has the [LETHAL HITS] ability.'),
      ...rule('Each time a model in a Trooper unit from your army makes an attack, re-roll a Hit roll of 1.'),
    ];
    const all = [vsInfantry!, vsVehicles!];
    const tank: Target = { ...tgt(10, 3, 12, 1), keywords: new Set(['vehicle']) };
    expect(bonusesFor(all, new Set(['trooper']), 'shooting', tgt(3, 5))).toHaveLength(2);
    expect(bonusesFor(all, new Set(['trooper']), 'shooting', tank)).toEqual([vsVehicles]);
    expect(bonusesFor(all, new Set(['trooper']), 'fight', tgt(3, 5))).toEqual([vsVehicles]);
    expect(bonusesFor(all, new Set(['monster']), 'shooting', tgt(3, 5))).toEqual([]);

    const gun = aw('gun', [prof('Gun')], [['Trooper', 5]]);
    const out = applyAttackBonuses([gun], situation(), all);
    expect(out.weapons[0]!.profiles[0]!.abilitiesHtml).toBe('LETHAL HITS');
    expect(out.sit.rerollHits).toBe('ones');
    // Through a pairing: more damage with the rule than without.
    const att = { uid: 'a', label: 'A', copies: 1, weapons: [gun], grants: [], keywords: new Set(['trooper']) };
    const plain = pairing(att, tgt(4, 4), situation());
    const boosted = pairing({ ...att, bonuses: all }, tgt(4, 4), situation());
    expect(boosted.bonuses).toHaveLength(2);
    expect(expectedDamage(boosted.weapons[0]!, tgt(4, 4), boosted.sit)).toBeGreaterThan(expectedDamage(plain.weapons[0]!, tgt(4, 4), plain.sit));
  });
});

describe('per-unit options', () => {
  it('replaces the page settings with the attacker’s, and adds up modifiers from both sides', () => {
    const page = situation({ halfRange: false, cover: true, hitMod: 0 });
    const s = pairSituation(page, { halfRange: true, hitMod: 1, rerollHits: 'ones', apMod: -1 }, { hitMod: -1, apMod: 1, cover: false, damageMod: -1 });
    expect([s.halfRange, s.hitMod, s.rerollHits, s.apMod, s.cover, s.damageMod]).toEqual([true, 0, 'ones', 0, false, -1]);
    // Nothing set: the page's settings.
    expect(pairSituation(page)).toEqual(page);
  });

  it('gives the target better invulnerable saves and Feel No Pain only', () => {
    const t: Target = { name: 'T', keywords: new Set(), groups: [
      { name: 'A', count: 5, toughness: 4, wounds: 1, save: 3, invuln: 4, fnp: null, isCharacter: false, isBodyguard: true },
      { name: 'B', count: 1, toughness: 4, wounds: 3, save: 3, invuln: null, fnp: 6, isCharacter: true, isBodyguard: false },
    ] };
    expect(defendedTarget(t, { invuln: 5, fnp: 5 }).groups.map((g) => [g.invuln, g.fnp])).toEqual([[4, 5], [5, 5]]);
    expect(defendedTarget(t)).toBe(t);
  });

  it('lets combined entries use options set on any of their units', () => {
    expect(entryOptions({ u2: { hitMod: 1 } }, 'u1', ['u1', 'u2'])).toEqual({ hitMod: 1 });
    expect(entryOptions({}, 'u1', ['u1'])).toEqual({});
  });

  it('changes only the pairings a unit is in, so others keep their keys', () => {
    const ts = listTargets(list, f);
    const att = [
      { uid: 'a', label: 'A', copies: 1, weapons: [aw('gun', [prof('Gun')], [['Trooper', 5]])], grants: [] },
      { uid: 'b', label: 'B', copies: 1, weapons: [aw('gun', [prof('Gun')], [['Trooper', 5]])], grants: [] },
    ];
    const before = matchJobs(att, ts, situation()).map((j) => j.key);
    const after = matchJobs(att, ts, situation(), { a: { hitMod: 1 } }, { [ts[1]!.uid]: { invuln: 4 } });
    // a×t0, a×t1, b×t0, b×t1: only b×t0 is unchanged.
    expect(after.map((j, i) => j.key === before[i])).toEqual([false, false, true, false]);
    expect(after[0]!.sit.hitMod).toBe(1);
    expect(after[3]!.target.groups.every((g) => g.invuln === 4)).toBe(true);
  });
});

describe('Doctrina Imperatives', () => {
  const imp = { line: 9, abilityId: 'x', name: 'Doctrina Imperatives', descriptionHtml: '', type: 'Faction', parameter: '', model: '' };
  const kw = (...k: string[]) => k.map((keyword) => ({ keyword, model: '', isFaction: false }));
  const line = sheet('line', 'Line Cog', { models: [model('Line Cog', '3', '1', '4+')], abilities: [imp], keywords: kw('Infantry', 'Battleline') });
  const walker = sheet('walker', 'Walker Cog', { models: [model('Walker Cog', '6', '3', '3+')], abilities: [imp], keywords: kw('Vehicle') });
  const plain = sheet('plain', 'Plain Squad', { models: [model('Plain Squad', '3', '1', '5+')] });
  const fx = new FactionIndex({ ...data, datasheets: [line, walker, plain] });
  const cogs: ArmyList = { ...newList('X', 'Cogs'), units: [unit('l', line, 10), unit('w', walker, 5), unit('p', plain, 5)] };
  const fx2 = (c: Parameters<typeof listAttackers>[4]) => listAttackers(cogs, fx, false, true, c).map((a) => a.bonuses!.map((b) => ({ kind: b.kind, ability: b.ability, skillMod: b.skillMod, apMod: b.apMod })));

  it('gives Protector: [HEAVY] and +1 BS to ranged attacks of units with the ability', () => {
    const [l, w, p] = fx2({ imperative: 'protector' });
    expect(l).toEqual([
      { kind: 'Ranged', ability: 'HEAVY', skillMod: undefined, apMod: undefined },
      { kind: 'Ranged', ability: undefined, skillMod: 1, apMod: undefined },
    ]);
    expect(w).toEqual(l);
    expect(p).toEqual([]);
  });

  it('gives Conqueror +1 WS, and +1 AP to Battleline units (or all, when near Battleline)', () => {
    const [l, w] = fx2({ imperative: 'conqueror' });
    expect(l).toEqual([
      { kind: 'Melee', ability: undefined, skillMod: 1, apMod: undefined },
      { kind: null, ability: undefined, skillMod: undefined, apMod: -1 },
    ]);
    expect(w).toEqual([{ kind: 'Melee', ability: undefined, skillMod: 1, apMod: undefined }]);
    expect(fx2({ imperative: 'conqueror', nearBattleline: true })[1]).toEqual(l);
    expect(fx2({})).toEqual([[], [], []]);
  });

  it('applies the bonuses in the right phase', () => {
    const [att] = listAttackers(cogs, fx, false, true, { imperative: 'protector' });
    expect(pairing(att!, tgt(4, 4), situation()).sit.skillMod).toBe(1);
    expect(pairing(att!, tgt(4, 4), situation({ phase: 'fight' })).sit.skillMod).toBe(0);
    const [cq] = listAttackers(cogs, fx, false, true, { imperative: 'conqueror' });
    expect(pairing(cq!, tgt(4, 4), situation({ phase: 'fight' })).sit).toMatchObject({ skillMod: 1, apMod: -1 });
    expect(pairing(cq!, tgt(4, 4), situation()).sit).toMatchObject({ skillMod: 0, apMod: -1 });
  });

  it('gives Protector units -1 to be hit in melee when Battleline or near Battleline', () => {
    const ts = listTargets(cogs, fx, false, { imperative: 'protector' });
    expect(ts.map((t) => t.meleeHitMod)).toEqual([-1, undefined, undefined]);
    expect(listTargets(cogs, fx, false, { imperative: 'protector', nearBattleline: true }).map((t) => t.meleeHitMod)).toEqual([-1, -1, undefined]);
    const [att] = listAttackers(list, f);
    expect(optionedPairing(att!, ts[0]!, situation({ phase: 'fight' })).sit.hitMod).toBe(-1);
    expect(optionedPairing(att!, ts[0]!, situation()).sit.hitMod).toBe(0);
    // Adds to what's set for the unit; the engine caps the total.
    expect(optionedPairing(att!, ts[0]!, situation({ phase: 'fight' }), {}, { l: { hitMod: -1 } }).sit.hitMod).toBe(-2);
  });
});

describe('ability sections', () => {
  const ab = (line: number, name: string, descriptionHtml: string, type = 'Datasheet') => ({ line, abilityId: '', name, descriptionHtml, type, parameter: '', model: '' });
  const hero = sheet('hero', 'Test Hero', {
    abilities: [
      ab(1, 'Battle Hymns', 'In your Command phase, select one of the abilities in the Battle Hymns section. Until your next Command phase, this model has that ability.'),
      ab(2, 'Steady Aim', 'Each time a model in this unit makes a ranged attack, add 1 to the Hit roll.', 'Primarch'),
      ab(3, 'Sharp Blades', 'Melee weapons equipped by models in this unit have the [LETHAL HITS] ability.', 'Primarch'),
      ab(4, 'Tough Hide', 'Subtract 1 from the Damage characteristic of attacks against this model.'),
    ],
  });
  const seer = sheet('seer', 'Test Seer', {
    abilities: [
      ab(1, 'Seer (psyker)', 'This model has the psychic abilities listed in the Visions section.'),
      ab(2, 'Foresight', 'Each time a model in this unit makes a ranged attack, add 1 to the Hit roll.', 'Primarch'),
    ],
  });
  const lord = sheet('lord', 'Test Lord', { abilities: [ab(1, 'Aura of Dread', 'Text.', 'Primarch'), ab(2, 'Lordly', 'Text.')] });
  const knight = sheet('knight', 'Test Knight', {
    abilities: [
      ab(1, 'Relics', 'At the start of your Command phase, you can select up to two of the abilities in the Relics section.'),
      ab(2, 'Relic A', 'Text.', 'Primarch'),
    ],
  });

  it('finds the section, its name and how many are picked', () => {
    const o = abilityOptions(hero)!;
    expect([o.section, o.pick, o.upTo, o.ref?.name, o.options.map((a) => a.name)]).toEqual(['Battle Hymns', 1, false, 'Battle Hymns', ['Steady Aim', 'Sharp Blades']]);
    expect(pickText(o)).toBe('select one');
    expect(pickText(abilityOptions(knight)!)).toBe('select up to two');
    expect([abilityOptions(seer)!.section, abilityOptions(seer)!.pick]).toEqual(['Visions', null]);
    expect(abilityOptions(lord)!.section).toBeNull();
    expect(abilityOptions(squad)).toBeNull();
    expect(choiceSection(hero, hero.abilities[1]!)).toBe('Battle Hymns');
    expect(choiceSection(hero, hero.abilities[3]!)).toBeNull();
    expect(choiceSection(seer, seer.abilities[1]!)).toBeNull();
  });

  it('groups a named section after the ability that refers to it', () => {
    expect(groupAbilities(hero, hero.abilities).map((it) => it.a?.name ?? `[${it.section!.section}]`)).toEqual(['Battle Hymns', '[Battle Hymns]', 'Tough Hide']);
    expect(groupAbilities(lord, lord.abilities).map((it) => it.a?.name)).toEqual(['Aura of Dread', 'Lordly']);
  });

  it('only applies a choice when it is selected; all-active sections apply as before', () => {
    const [b] = unitBonuses([{ ds: hero, unit: unit('h', hero, 1) }]);
    expect([b?.rule, b?.hitMod, b?.condition]).toEqual(['Steady Aim', 1, 'Battle Hymns: Steady Aim is selected']);
    expect(unitGrants([{ ds: hero, unit: unit('h', hero, 1) }])).toEqual([]);
    const [s] = unitBonuses([{ ds: seer, unit: unit('z', seer, 1) }]);
    expect([s?.rule, s?.hitMod, s?.condition]).toEqual(['Foresight', 1, undefined]);
  });
});

describe('Leader abilities that protect the unit they lead', () => {
  const lead = 'While this model is leading a unit, models in that unit have';
  it('reads Feel No Pain, invulnerable saves and a better value for some units; skips conditional ones', () => {
    expect(parseLeaderDefence(`${lead} the Feel No Pain 5+ ability. If that unit has the Gear Priests keyword, models in that unit have the Feel No Pain 4+ ability instead.`))
      .toEqual([{ scope: 'led', fnp: 5 }, { scope: 'led', fnp: 4, ifKeyword: 'gear priests' }]);
    expect(parseLeaderDefence(`${lead} a 6+ invulnerable save, and a 4+ invulnerable save against Psychic Attacks.`)).toEqual([{ scope: 'led', invuln: 6 }]);
    expect(parseLeaderDefence(`${lead} the Feel No Pain 4+ ability against Psychic Attacks.`)).toEqual([]);
    expect(parseLeaderDefence(`${lead} the Feel No Pain 6+ ability. If that unit destroys an enemy unit, models in that unit have the Feel No Pain 5+ ability instead.`))
      .toEqual([{ scope: 'led', fnp: 6 }]);
  });

  it('applies them to the led unit as a target, with the keyword upgrade only for matching units', () => {
    const ab = { line: 9, abilityId: '', name: 'Ward', type: 'Datasheet', parameter: '', model: '',
      descriptionHtml: `${lead} the Feel No Pain 5+ ability. If that unit has the Gear Priests keyword, models in that unit have the Feel No Pain 4+ ability instead.` };
    const warden = { ...boss, id: 'warden', name: 'Warden', abilities: [ab] };
    const priests = { ...squad, id: 'priests', name: 'Gear Priests', keywords: [{ keyword: 'Gear Priests', model: '', isFaction: false }] };
    const fnps = (ds: Datasheet) => listUnitTarget('t', [{ ds, unit: unit('a', ds, 5) }, { ds: warden, unit: unit('b', warden, 1) }]).groups.map((g) => g.fnp);
    expect(fnps(squad)).toEqual([5, 5]);
    expect(fnps(priests)).toEqual([4, 4]);
    // Not leading: no effect.
    expect(listUnitTarget('t', [{ ds: warden, unit: unit('b', warden, 1) }]).groups.map((g) => g.fnp)).toEqual([null]);
    // The Combat calculator's target with a Leader.
    expect(buildTarget(squad, { models: 5, leader: warden }).groups.map((g) => g.fnp)).toEqual([5, 5]);
  });
});
