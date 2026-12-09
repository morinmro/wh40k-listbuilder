import { describe, expect, it } from 'vitest';
import type { Datasheet, FactionData, WargearOption } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { buildCards, cardGear, cardKeywords, summaryRows } from '../src/export/cards.ts';
import { backupText, dedupeNames, parseBackup } from '../src/export/backup.ts';
import { parseWargearOption } from '../scripts/import/wargear.ts';
import { unitWeapons } from '../src/combat/units.ts';

// Synthetic fixtures only: no Games Workshop data.

const weapon = (name: string, type: 'Ranged' | 'Melee', line: number) => ({
  line, lineInWargear: 1, name, abilitiesHtml: '', range: type === 'Melee' ? 'Melee' : '24', type, A: '1', BS_WS: '3', S: '4', AP: '0', D: '1', dice: '',
});
const ability = (name: string, type: string, line: number) => ({ line, abilityId: '', name, descriptionHtml: `${name} text`, type, parameter: '', model: '' });

const tank: Datasheet = {
  id: 'tank', name: 'Tank', factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: 'tank',
  isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
  loadoutHtml: 'This model is equipped with: battle cannon; lascannon; armoured tracks.',
  transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
  compositions: [[{ line: 1, min: 1, max: 1, name: 'Tank' }]], maxModels: null, compositionNotes: [],
  points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: 2, sizes: [{ models: 1, maxModels: 1, cost: 150 }] }, { fromCopy: 3, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost: 165 }] }] }],
  wargearCosts: [{ name: 'Lascannon', cost: 5 }], options: [],
  wargearOptions: [
    { ...parseWargearOption(1, `This model’s lascannon can be replaced with one of the following:<ul><li>1 heavy bolter</li><li>1 heavy flamer</li></ul>`, ['Tank']), line: 1 } as WargearOption,
    { ...parseWargearOption(2, 'This model can be equipped with 1 smoke launcher.', ['Tank']), line: 2 } as WargearOption,
  ],
  weapons: [
    weapon('Battle cannon', 'Ranged', 1), weapon('Lascannon', 'Ranged', 2), weapon('Heavy bolter', 'Ranged', 3),
    weapon('Heavy flamer', 'Ranged', 4), weapon('Armoured tracks', 'Melee', 5),
  ],
  abilities: [ability('Deadly Demise', 'Core', 1), ability('Grinding Advance', 'Datasheet', 2), ability('Smoke launcher', 'Wargear', 3)],
  keywords: [{ keyword: 'Vehicle', model: '', isFaction: false }], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
  enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
};
const data: FactionData = { formatVersion: 1, id: 'X', name: 'Test', sources: {}, stratagems: [], abilities: {}, datasheets: [tank], detachments: [], enhancements: [] };
const f = new FactionIndex(data);
const u = (uid: string, wargear: Record<string, number[]> = {}): ListUnit => ({
  uid, datasheetId: 'tank', pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear,
});
const list = (units: ListUnit[]): ArmyList => ({ ...newList('X', 'Armour'), units });

describe('unit cards', () => {
  it('show only the weapons and wargear abilities the unit carries', () => {
    const g = cardGear(tank, u('a', { 1: [1, 0] }));
    expect(g.weapons.ranged.map((w) => w.name)).toEqual(['Battle cannon', 'Heavy bolter']);
    expect(g.weapons.melee.map((w) => w.name)).toEqual(['Armoured tracks']);
    expect(g.wargearAbilities).toEqual([]);
    expect(cardGear(tank, u('b', { 2: [1] })).wargearAbilities.map((a) => a.name)).toEqual(['Smoke launcher']);
  });
  it("don't show a weapon whose name only ends with a carried item's name", () => {
    // "lascannon" is the Lascannon, not also the Twin lascannon (an option the tank lacks).
    const twin = { ...tank, weapons: [...tank.weapons, weapon('Twin lascannon', 'Ranged', 6)] };
    expect(cardGear(twin, u('a')).weapons.ranged.map((w) => w.name)).toEqual(['Battle cannon', 'Lascannon']);
    expect(unitWeapons(twin, u('a')).map((w) => w.baseName)).toEqual(['Battle cannon', 'Lascannon', 'Armoured tracks']);
  });
  it('combine identical units on request, keeping each copy’s points', () => {
    const l = list([u('a'), u('b'), u('c'), u('d', { 1: [1, 0] })]);
    const combined = buildCards(l, f, { combineIdentical: true });
    expect(combined.map((c) => c.units.length)).toEqual([3, 1]);
    expect(combined[0]!.points).toEqual([155, 155, 170]); // 3rd copy costs more; lascannon +5
    expect(buildCards(l, f, { combineIdentical: false })).toHaveLength(4);
  });
  it('a smoke launcher shows its ability only on the unit that has it', () => {
    const cards = buildCards(list([u('a'), u('b', { 2: [1] })]), f, { combineIdentical: true });
    expect(cards.map((c) => c.rules.map((r) => r.name))).toEqual([['Grinding Advance'], ['Grinding Advance', 'Smoke launcher']]);
  });
});

describe('summary rows', () => {
  it('merge identical units, keeping each copy’s points', () => {
    const rows = summaryRows(list([u('a'), u('b'), u('c'), u('d', { 1: [1, 0] })]), f, { combineIdentical: true });
    // 4th tank: 3rd+ copy (165), lascannon swapped away so no +5.
    expect(rows.map((r) => [r.units.length, r.points])).toEqual([[3, [155, 155, 170]], [1, [165]]]);
  });
  it('keep units with different attachments apart, and every unit apart when not combining', () => {
    const lead = { ...u('lead'), datasheetId: 'tank', attachedToUid: 'a' };
    const rows = summaryRows(list([u('a'), u('b'), lead]), f, { combineIdentical: true });
    expect(rows.map((r) => r.attached)).toEqual(['Led by Tank', '', '→ Tank']);
    expect(summaryRows(list([u('a'), u('b')]), f, { combineIdentical: false })).toHaveLength(2);
  });
});

describe('backups', () => {
  it('round-trip lists as new lists with new ids', () => {
    const original = list([u('a', { 1: [0, 1] }), { ...u('lead'), attachedToUid: 'a' }]);
    const parsed = parseBackup(backupText([original]));
    if ('error' in parsed) throw new Error(parsed.error);
    const [copy] = parsed.lists;
    expect(copy!.id).not.toBe(original.id);
    expect(copy!.units).toEqual(original.units);
    expect(copy!.name).toBe('Armour');
  });
  it('keep the optional author and event', () => {
    const parsed = parseBackup(backupText([{ ...list([u('a')]), author: 'Sam', event: 'Club Night' }]));
    if ('error' in parsed) throw new Error(parsed.error);
    expect([parsed.lists[0]!.author, parsed.lists[0]!.event]).toEqual(['Sam', 'Club Night']);
    const old = parseBackup(JSON.stringify(list([u('a')])));
    if ('error' in old) throw new Error(old.error);
    expect([old.lists[0]!.author, old.lists[0]!.event]).toEqual([null, null]);
  });
  it('accept a bare list or an array, and reject junk', () => {
    expect('lists' in parseBackup(JSON.stringify(list([u('a')])))).toBe(true);
    expect('lists' in parseBackup(JSON.stringify([list([u('a')])]))).toBe(true);
    expect(parseBackup('not json')).toEqual({ error: "This file isn't valid JSON." });
    expect(parseBackup('{"hello":1}')).toEqual({ error: 'No army lists or collection found in this file.' });
  });
  it('drop attachments to missing units and clean bad values', () => {
    const raw = { factionId: 'X', name: 'L', battleSize: 1234, units: [{ uid: 'x', datasheetId: 'tank', attachedToUid: 'gone', models: -3, wargear: { 1: ['a', 2] } }] };
    const parsed = parseBackup(JSON.stringify(raw));
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.lists[0]!.battleSize).toBe(2000);
    expect(parsed.lists[0]!.units[0]).toMatchObject({ attachedToUid: null, models: 1, wargear: { 1: [0, 2] } });
  });
  it('rename imports that clash with saved lists', () => {
    const a = list([]);
    expect(dedupeNames([a, a], [a]).map((l) => l.name)).toEqual(['Armour (imported)', 'Armour (imported 2)']);
  });
});

describe('combining ignores Warlord status', () => {
  it('puts the Warlord with identical units and keeps the Warlord mark', () => {
    const cards = buildCards(list([u('a'), { ...u('b'), isWarlord: true }]), f, { combineIdentical: true });
    expect(cards).toHaveLength(1);
    expect(cards[0]!.isWarlord).toBe(true);
    const rows = summaryRows(list([{ ...u('a'), isWarlord: true }, u('b')]), f, { combineIdentical: true });
    expect(rows.map((r) => r.units.length)).toEqual([2]);
  });
});

describe('card keywords', () => {
  it('splits unit-wide, per-model and Faction keywords, without repeats', () => {
    const kw = (keyword: string, model = '', isFaction = false) => ({ keyword, model, isFaction });
    const ds = {
      ...tank,
      keywords: [
        kw('Test Faction', '', true), kw('Infantry', 'ALL MODELS'), kw('Grenades', 'ALL'), kw('Character', 'SQUAD LEADER'),
        kw('Infantry', 'ALL MODELS'), kw('Infantry', 'Squad Leader'), kw('Banner', 'Standard Bearer'), kw('Character', 'SQUAD LEADER'),
      ],
    };
    const k = cardKeywords(ds, []);
    expect(k.unit).toEqual(['Infantry', 'Grenades']);
    expect(k.byModel).toEqual([['Squad Leader', ['Character']], ['Standard Bearer', ['Banner']]]);
    expect(k.faction).toEqual(['Test Faction']);
  });
});
