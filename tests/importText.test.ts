import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, Enhancement, FactionData, WargearOption } from '../src/shared/types.ts';
import { parseWargearOption } from '../scripts/import/wargear.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newId, newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { exportListText } from '../src/export/text.ts';
import { buildImportedList, findFaction, parseListText, splitNames } from '../src/export/importText.ts';
import { unitLoadout } from '../src/model/wargear.ts';

// Synthetic lists and data only: no Games Workshop content.

const ul = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
function ds(over: Partial<Datasheet>): Datasheet {
  return {
    id: 'x', name: 'Squad', factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: 'x',
    isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [], maxModels: null, compositionNotes: [], points: [], wargearCosts: [], options: [], wargearOptions: [],
    weapons: [], abilities: [], keywords: [], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
    enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
const pts = (...sizes: [number, number][]) => [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: sizes.map(([m, c]) => ({ models: m, maxModels: m, cost: c })) }] }];
const opt = (line: number, html: string, parts: string[]) => ({ ...parseWargearOption(line, html, parts), line }) as WargearOption;

const squad = ds({
  id: 'sq', name: 'Line Squad', points: pts([5, 50], [10, 95]),
  compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Boss' }, { line: 2, min: 4, max: 9, name: 'Troopers' }]],
  loadoutHtml: 'The Squad Boss is equipped with: pistol; blade. Every Trooper is equipped with: rifle; knife.',
  wargearOptions: [
    opt(1, `The Squad Boss can have their pistol replaced with one of the following:${ul('1 axe', '1 plasma pistol')}`, ['Squad Boss', 'Troopers']),
    opt(2, `For every 5 models in this unit, 1 Trooper’s rifle can be replaced with one of the following:${ul('1 flamer', '1 melta')}`, ['Squad Boss', 'Troopers']),
  ],
  keywords: [{ keyword: 'Infantry', model: '', isFaction: false }],
});
const boss = ds({
  id: 'bo', name: 'Field Captain', isCharacter: true, points: pts([1, 60]), leads: ['sq'],
  compositions: [[{ line: 1, min: 1, max: 1, name: 'Field Captain' }]],
  loadoutHtml: 'This model is equipped with: pistol; sword.',
  keywords: [{ keyword: 'Character', model: '', isFaction: false }],
});
const walker = ds({
  id: 'wa', name: 'Walker', points: pts([1, 120]), compositions: [[{ line: 1, min: 1, max: 1, name: 'Walker' }]],
  loadoutHtml: 'This model is equipped with: twin cannon; stomp.',
  wargearOptions: [opt(1, 'This model’s twin cannon can be replaced with 1 doom blaster.', ['Walker'])],
});
const det = (id: string, name: string, dispositions: string[]): Detachment => ({
  id, name, legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions, rules: [],
});
const enh: Enhancement = {
  id: 'e1', name: 'Glow Sword', cost: 15, detachmentId: 'd1', detachmentName: 'Iron and Fire', isUpgrade: false, maxPerArmy: 1,
  legendHtml: '', descriptionHtml: '', eligibleDatasheetIds: ['bo'], epicHeroExceptionIds: [], grantsLeaderOf: [], weapons: [],
};
const data: FactionData = {
  formatVersion: 1, id: 'X', name: 'Test Legion', sources: {}, stratagems: [], abilities: {},
  datasheets: [squad, boss, walker], detachments: [det('d1', 'Iron and Fire', ['Hold Fast']), det('d2', 'Second Wave', ['Hold Fast', 'Strike Hard'])],
  enhancements: [enh],
};
const f = new FactionIndex(data);

const TEXT = `Muster (395 Points)

Test Legion
Iron and Fire, and Second Wave (2 Detachment Points)
Strike Hard
Strike Force (2,000 Points)

ATTACHED UNITS

Attached unit 1

Field Captain (75 Points)
• Attached as: Leader (Character)
• Warlord
• 1x Pistol
• 1x Sword
• Enhancements: Glow Sword

Line Squad (95 Points)
• Attached as: Bodyguard
• 1x Squad Boss
◦ 1x Blade
◦ 1x Plasma Pistol
• 9x Trooper
◦ 9x Knife
◦ 7x Rifle
◦ 1x Flamer
◦ 1x Melta

OTHER DATASHEETS

Walker (120 Points)
• 1x Doom Blaster
• 1x Stomp

Walker 120 Points
• 1x Stomp
• 1x Twin Cannon

Exported with Some App`;

describe('parsing the text', () => {
  it('reads the header, units, roles, models and gear', () => {
    const p = parseListText(TEXT);
    expect(p.name).toBe('Muster');
    expect(p.header).toEqual(['Test Legion', 'Iron and Fire, and Second Wave (2 Detachment Points)', 'Strike Hard', 'Strike Force (2,000 Points)']);
    expect(p.units.map((u) => [u.name, u.points, u.role, u.group, u.warlord, u.enhancement])).toEqual([
      ['Field Captain', 75, 'Leader', 1, true, 'Glow Sword'],
      ['Line Squad', 95, 'Bodyguard', 1, false, null],
      ['Walker', 120, null, null, false, null],
      ['Walker', 120, null, null, false, null],
    ]);
    expect(p.units[1]!.models.map((m) => [m.n, m.name, m.gear.length])).toEqual([[1, 'Squad Boss', 2], [9, 'Trooper', 4]]);
    expect(p.units[0]!.gear).toEqual([{ n: 1, name: 'Pistol', lead: true }, { n: 1, name: 'Sword' }]);
  });

  it('splits names on commas and "and", keeping names that contain "and"', () => {
    expect(splitNames('Iron and Fire, and Second Wave', ['Iron and Fire', 'Second Wave'])).toEqual(['Iron and Fire', 'Second Wave']);
    expect(splitNames('Second Wave and Iron and Fire', ['Iron and Fire', 'Second Wave'])).toEqual(['Second Wave', 'Iron and Fire']);
    expect(splitNames('Alpha, Beta and Gamma', [])).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('finds the faction from the header', () => {
    const index = { formatVersion: 2, generatedAt: '', sourceUpdated: '', factions: [{ id: 'X', name: 'Test Legion', datasheetCount: 3, legendsDatasheetCount: 0, detachmentCount: 2 }] };
    expect(findFaction(parseListText(TEXT), index)).toBe('X');
  });
});

describe('building the list', () => {
  const { list, notes } = buildImportedList(parseListText(TEXT), f);

  it('sets the header choices', () => {
    expect([list.name, list.detachmentIds, list.disposition, list.battleSize]).toEqual(['Muster', ['d1', 'd2'], 'Strike Hard', 2000]);
    expect(notes).toEqual([]);
  });

  it('attaches Leaders, and sets Warlord and enhancements', () => {
    const [cap, sq] = list.units;
    expect(cap!.attachedToUid).toBe(sq!.uid);
    expect([cap!.isWarlord, cap!.enhancementId]).toEqual([true, 'e1']);
  });

  it('finds the wargear choices that give the listed gear', () => {
    const sq = list.units[1]!;
    expect(sq.models).toBe(10);
    expect(sq.wargear).toEqual({ 1: [0, 1], 2: [1, 1] });
    expect(list.units[2]!.wargear).toEqual({ 1: [1] });
    expect(list.units[3]!.wargear).toEqual({});
  });

  it('notes units, detachments and points it can’t match', () => {
    const r = buildImportedList(parseListText(TEXT.replace('Second Wave', 'Third Wave').replace('Walker (120', 'Walker (130').replace('Field Captain (75', 'Mystery Man (75')), f);
    expect(r.notes).toEqual([
      'Detachment not found: Third Wave.',
      'Force disposition Strike Hard isn\'t one the chosen detachments allow, so none is set.',
      'Unit not found: Mystery Man.',
      'Walker: 130 pts in the text, 120 pts here.',
    ]);
  });

  it('reads the newer layout: items after a bullet on their own lines, title-case headers', () => {
    const NEWER = `Muster (395 points)
Test Legion
Iron and Fire, and Second Wave (2 Detachment Points)
Strike Hard
Strike Force (2000 points)
Attached Units
Attached Unit 1
Field Captain 75 points
• Attached as: Leader (Character)
• Warlord
• 1x Pistol
1x Sword (Relic)
• Enhancement: Glow Sword
Line Squad 95 points
• Attached as: Bodyguard
• 1x Squad Boss
• 1x Blade
1x Plasma Pistol
• 9x Trooper
• 9x Knife
7x Rifle
1x Flamer
1x Melta
OTHER DATASHEETS
Walker 120 points
• 1x Doom Blaster
1x Stomp
Exported with Some App`;
    const r = buildImportedList(parseListText(NEWER), f);
    expect(r.notes).toEqual([]);
    const [cap, sq, walker] = r.list.units;
    expect([cap!.attachedToUid, cap!.isWarlord, cap!.enhancementId]).toEqual([sq!.uid, true, 'e1']);
    expect([sq!.models, sq!.wargear]).toEqual([10, { 1: [0, 1], 2: [1, 1] }]);
    expect(walker!.wargear).toEqual({ 1: [1] });
  });

  it('gives gear after a model line to that model, and moves takers between options', () => {
    const parts = ['Scout Boss', 'Scouts'];
    const scouts = ds({
      id: 'sc', name: 'Recon Squad', points: pts([5, 65]),
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Scout Boss' }, { line: 2, min: 4, max: 4, name: 'Scouts' }]],
      loadoutHtml: 'Every model is equipped with: pistol; rifle.',
      wargearOptions: [
        opt(1, 'The Scout Boss can have their rifle replaced with 1 shotgun.', parts),
        opt(2, 'Any number of Scout models can each have their rifle replaced with 1 shotgun.', parts),
        opt(3, `For every 5 models in this unit, 1 Scout model can have their rifle replaced with one of the following:${ul('1 heavy gun', '1 rocket launcher')}`, parts),
      ],
    });
    const g = new FactionIndex({ ...data, datasheets: [scouts] });
    const text = `Recon (65 points)
Test Legion
Iron and Fire (1 Detachment Point)
Hold Fast
Incursion (1000 points)
OTHER DATASHEETS
Recon Squad 65 points
• 1x Scout Boss
• 1x Pistol
1x Shotgun
• 4x Scout
• 4x Pistol
1x Rocket Launcher
3x Shotgun`;
    const r = buildImportedList(parseListText(text), g);
    expect(r.notes).toEqual([]);
    expect(r.list.units[0]!.wargear).toEqual({ 1: [1], 2: [3], 3: [0, 1] });
  });

  it('tries two wargear changes together when no single one helps', () => {
    const parts = ['Squad Boss', 'Troopers'];
    const medics = ds({
      id: 'md', name: 'Command Team', points: pts([5, 85]),
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Boss' }, { line: 2, min: 4, max: 4, name: 'Troopers' }]],
      loadoutHtml: 'The Squad Boss is equipped with: pistol; blade. Every Trooper is equipped with: rifle; knife.',
      wargearOptions: [
        opt(1, `Any number of Troopers can each have their rifle replaced with one of the following:${ul('1 flamer', '1 melta', '1 plasma gun')}`, parts),
        opt(2, `1 Trooper’s rifle can be replaced with one of the following:${ul('1 pistol and 1 medkit', '1 rifle, 1 pistol and 1 medkit')}`, parts),
      ],
    });
    const g = new FactionIndex({ ...data, datasheets: [medics] });
    // Taking the medkit without the rifle first looks best; then the plasma gun needs the
    // medkit choice switched to the one keeping the rifle, at the same time.
    const text = `Command (85 points)
Test Legion
Iron and Fire (1 Detachment Point)
Hold Fast
Incursion (1000 points)
OTHER DATASHEETS
Command Team 85 points
• 1x Squad Boss
• 1x Pistol
1x Blade
• 4x Trooper
• 4x Knife
1x Flamer
1x Medkit
1x Melta
1x Pistol
1x Plasma gun
1x Rifle`;
    const r = buildImportedList(parseListText(text), g);
    expect(r.notes).toEqual([]);
    expect(r.list.units[0]!.wargear).toEqual({ 1: [1, 1, 1], 2: [0, 1] });
  });

  it('names a model line the datasheet has no model for', () => {
    const team = ds({
      id: 'tm', name: 'Strike Team', points: pts([2, 40]),
      compositions: [[{ line: 1, min: 2, max: 2, name: 'Trooper' }]],
      loadoutHtml: 'Every Trooper is equipped with: rifle; knife.',
    });
    const g = new FactionIndex({ ...data, datasheets: [team] });
    const text = `Strike (40 points)
Test Legion
OTHER DATASHEETS
Strike Team 40 points
• 1x Trooper
◦ 1x Rifle
◦ 1x Knife
• 1x Gunslinger
◦ 1x Rifle
◦ 1x Knife`;
    const r = buildImportedList(parseListText(text), g);
    expect(r.notes).toEqual(['Strike Team: the datasheet has no model called "Gunslinger" (1x in the text); its gear was matched against the whole unit.']);
    // Newer exports: the model line is followed straight away by its first item.
    const newer = `Strike (40 points)
Test Legion
OTHER DATASHEETS
Strike Team 40 points
• 1x Trooper
• 1x Rifle
1x Knife
• 1x Gunslinger
• 1x Rifle
1x Knife`;
    const n = buildImportedList(parseListText(newer), g);
    expect(n.notes).toEqual(r.notes);
    expect(n.list.units[0]!.models).toBe(2);
  });

  it('reads back its own export', () => {
    const own: ArmyList = { ...newList('X', 'Round trip'), detachmentIds: ['d1'], disposition: 'Hold Fast' };
    const u = (datasheetId: string, models: number, extra: Partial<ListUnit> = {}): ListUnit => ({
      uid: newId(), datasheetId, pointsLabel: null, models, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...extra,
    });
    const s = u('sq', 5, { wargear: { 1: [1, 0], 2: [0, 1] } });
    own.units = [s, u('bo', 1, { attachedToUid: s.uid, isWarlord: true, enhancementId: 'e1' }), u('wa', 1)];
    const back = buildImportedList(parseListText(exportListText(own, f)), f);
    expect(back.notes).toEqual([]);
    const shape = (l: ArmyList) => l.units.map((x) => [x.datasheetId, x.models, x.wargear, x.isWarlord, x.enhancementId, !!x.attachedToUid]).sort();
    expect(shape(back.list)).toEqual(shape(own));
    expect(unitLoadout(squad, back.list.units.find((x) => x.datasheetId === 'sq')!).problems).toEqual([]);
  });
});
