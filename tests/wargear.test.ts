import { describe, expect, it } from 'vitest';
import type { Datasheet, WargearOption } from '../src/shared/types.ts';
import { applyDuplicateFootnotes, parseWargearOption } from '../scripts/import/wargear.ts';
import { unitLoadout, optionMax, defaultLoadout, weaponNameCheck, loadoutItems, singular } from '../src/model/wargear.ts';
import type { ListUnit } from '../src/model/list.ts';

// Synthetic sentences in the shapes the data uses; no Games Workshop text.

const parts = ['Squad Boss', 'Troopers'];
const p = (html: string, names = parts) => parseWargearOption(1, html, names);
const ul = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

describe('parseWargearOption', () => {
  it('reads "This model\'s X can be replaced with 1 Y"', () => {
    const o = p("This model’s widget gun can be replaced with 1 doom blaster.", ['Walker']);
    expect(o).toMatchObject({ kind: 'choice', target: null, limit: { kind: 'each' }, replaces: [{ n: 1, name: 'widget gun' }], choices: [[{ n: 1, name: 'doom blaster' }]] });
  });
  it('reads a named model with a list of choices', () => {
    const o = p(`The Squad Boss can have their pistol replaced with one of the following:${ul('1 axe', '1 blade and 1 shield')}`);
    expect(o.target).toBe('Squad Boss');
    expect(o.choices).toEqual([[{ n: 1, name: 'axe' }], [{ n: 1, name: 'blade' }, { n: 1, name: 'shield' }]]);
  });
  it('reads "For every N models" limits', () => {
    const o = p("For every 5 models in this unit, 1 Trooper’s rifle can be replaced with 1 flamer.");
    expect(o).toMatchObject({ target: 'Troopers', limit: { kind: 'perModels', per: 5, n: 1 }, replaces: [{ name: 'rifle' }] });
    expect(p('For every 5 models in this unit, up to 2 Troopers can each have their rifle replaced with 1 flamer.').limit).toEqual({ kind: 'perModels', per: 5, n: 2 });
  });
  it('reads "Up to N", "Any number of" and "All models"', () => {
    expect(p('Up to 2 Troopers can each have their rifle replaced with 1 melta.').limit).toEqual({ kind: 'upTo', n: 2 });
    expect(p('Any number of models can each be equipped with 1 knife.')).toMatchObject({ limit: { kind: 'each' }, replaces: [], target: null });
    expect(p('All models in this unit can each have their rifle replaced with 1 carbine.').limit).toEqual({ kind: 'all' });
  });
  it('reads unit-level gear', () => {
    expect(p('For every 5 models in this unit, it can have 1 shrine token.')).toMatchObject({ unitLevel: true, limit: { kind: 'perModels', per: 5, n: 1 }, choices: [[{ n: 1, name: 'shrine token' }]] });
  });
  it('reads per-item replacement and multi-pick lists', () => {
    expect(p(`Each model can have each cannon it is equipped with replaced with one of the following:${ul('1 laser', '1 rocket')}`, ['Walkers']).limit).toEqual({ kind: 'eachItem' });
    const multi = p(`Any number of models can each be equipped with up to two of the following, but cannot take duplicates:${ul('1 drone', '1 pod')}`, ['Suits']);
    expect(multi).toMatchObject({ picksPerModel: 2, noDuplicates: true });
  });
  it('reads "additional" items as more of that weapon', () => {
    const o = p(`This model can be equipped with one of the following:${ul('2 meltaguns', '2 additional heavy stubbers')}`, ['Tank']);
    expect(o.choices).toEqual([[{ n: 2, name: 'meltagun' }], [{ n: 2, name: 'heavy stubber' }]]);
  });
  it('treats "None" and footnotes as notes', () => {
    expect(p('None.').kind).toBe('note');
    expect(p("* That model's rifle cannot be replaced.").kind).toBe('note');
  });
});

function ds(over: Partial<Datasheet>): Datasheet {
  return {
    id: 'x', name: 'Squad', factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: 'x',
    isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Boss' }, { line: 2, min: 4, max: 9, name: 'Troopers' }]],
    maxModels: null, compositionNotes: [], points: [], wargearCosts: [], options: [], wargearOptions: [],
    weapons: [], abilities: [], keywords: [], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
    enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
const unit = (models: number, wargear: Record<string, number[]> = {}): ListUnit => ({
  uid: 'u', datasheetId: 'x', pointsLabel: null, models, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear,
});
const opt = (line: number, html: string) => ({ ...parseWargearOption(line, html, parts), line }) as WargearOption;

const squad = ds({
  loadoutHtml: 'The Squad Boss is equipped with: pistol; blade. Every Trooper is equipped with: rifle; knife.',
  wargearOptions: [
    opt(1, `The Squad Boss can have their pistol replaced with one of the following:${ul('1 axe', '1 plasma pistol')}`),
    opt(2, 'For every 5 models in this unit, 1 Trooper’s rifle can be replaced with 1 flamer.'),
    opt(3, 'For every 5 models in this unit, it can have 1 shrine token.'),
  ],
  wargearCosts: [{ name: 'Flamer', cost: 5 }],
});
const gear = (lo: ReturnType<typeof unitLoadout>, part: number) =>
  Object.fromEntries([...lo.parts[part]!.gear.values()].map((g) => [g.name, g.n]));

describe('unitLoadout', () => {
  it('builds the default loadout per model type', () => {
    const lo = unitLoadout(squad, unit(10));
    expect(lo.parts.map((x) => [x.name, x.count])).toEqual([['Squad Boss', 1], ['Trooper', 9]]);
    expect(gear(lo, 1)).toEqual({ Rifle: 9, Knife: 9 });
    expect(lo.problems).toEqual([]);
  });
  it('applies replacements, unit gear and per-item costs', () => {
    const lo = unitLoadout(squad, unit(10, { 1: [0, 1], 2: [2], 3: [2] }));
    expect(gear(lo, 0)).toEqual({ 'Plasma pistol': 1, Blade: 1 });
    expect(gear(lo, 1)).toEqual({ Rifle: 7, Knife: 9, Flamer: 2 });
    expect([...lo.unitGear.values()]).toEqual([{ name: 'Shrine token', n: 2 }]);
    expect(lo.wargearPoints).toBe(10);
    expect(lo.problems).toEqual([]);
  });
  it('flags taking more than the limit', () => {
    expect(unitLoadout(squad, unit(5, { 2: [2] })).problems[0]).toMatch(/at most 1/);
    expect(unitLoadout(squad, unit(5, { 1: [1, 1] })).problems[0]).toMatch(/at most 1/);
  });
  it('handles "1 other", "every other model", two-type lines and absent optional models', () => {
    const d = ds({
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Boss' }, { line: 2, min: 4, max: 4, name: 'Grunts' }, { line: 3, min: 0, max: 1, name: 'Mystic' }]],
      loadoutHtml: 'Every Grunt and Boss is equipped with: knife. 1 Grunt is equipped with: big gun. Every other model is equipped with: rifle. A Mystic is equipped with: staff.',
    });
    const lo = unitLoadout(d, { ...unit(5), datasheetId: 'x' });
    expect(lo.parts.map((x) => [x.name, Object.fromEntries([...x.gear.values()].map((g) => [g.name, g.n]))])).toEqual([
      ['Boss', { Knife: 1, Rifle: 1 }],
      ['Grunt', { Knife: 4, 'Big gun': 1, Rifle: 3 }],
    ]);
  });
  it('matches item names loosely (spacing, near-names)', () => {
    const d = ds({
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Captain' }]],
      loadoutHtml: 'This model is equipped with: las pistol; chainsword.',
      wargearOptions: [
        { ...opt(1, 'This model’s laspistol can be replaced with 1 plasma pistol.'), target: null },
        { ...opt(2, 'This model’s Astartes chainsword can be replaced with 1 power fist.'), target: null },
      ],
    });
    const lo = unitLoadout(d, { ...unit(1, { 1: [1], 2: [1] }) });
    expect(lo.problems).toEqual([]);
    expect([...lo.parts[0]!.gear.values()].map((g) => g.name).sort()).toEqual(['Plasma pistol', 'Power fist']);
  });
  it('keeps a named model\'s gear for its own options when "any model" options are taken', () => {
    // 1 Chief + 4 Sappers, all with pistol and club. "Any number of models" swaps don't
    // eat the Chief's gear before the Chief's own swaps, and paired items come from one model.
    const parts2 = ['Chief', 'Sappers'];
    const o = (line: number, html: string) => ({ ...parseWargearOption(line, html, parts2), line }) as WargearOption;
    const d = ds({
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Chief' }, { line: 2, min: 4, max: 9, name: 'Sappers' }]],
      loadoutHtml: 'Every model is equipped with: pistol; club.',
      wargearOptions: [
        o(1, '1 Sapper’s pistol and club can be replaced with 1 flamer and 1 close combat weapon.'),
        o(2, '1 Sapper’s pistol and club can be replaced with 1 pistol, 1 mine and 1 close combat weapon.'),
        o(3, 'Any number of models can each have their pistol and club replaced with 1 shotgun and 1 close combat weapon.'),
        o(4, `The Chief’s pistol can be replaced with one of the following:${ul('1 plasma pistol', '1 bolt pistol')}`),
        o(5, `The Chief’s club can be replaced with one of the following:${ul('1 power weapon', '1 chainsword')}`),
      ],
    });
    const lo = unitLoadout(d, unit(5, { 1: [1], 2: [1], 3: [2], 4: [1, 0], 5: [1, 0] }));
    expect(lo.problems).toEqual([]);
    expect(gear(lo, 0)).toEqual({ 'Plasma pistol': 1, 'Power weapon': 1 });
    expect(gear(lo, 1)).toEqual({ Flamer: 1, Pistol: 1, Mine: 1, Shotgun: 2, 'Close combat weapon': 4 });
  });
  it('applies duplicate-weapon footnotes, scaling with unit size', () => {
    const p2 = ['Squad Boss', 'Troopers'];
    const opts = [
      { ...parseWargearOption(1, `For every 10 models in this unit, up to 2 Troopers can each have their rifle replaced with one of the following*:${ul('1 flamer', '1 melta', '1 plasma')}`, p2), line: 1 } as WargearOption,
      { ...parseWargearOption(2, '* You cannot select the same weapon more than once per unit unless it contains 20 models, in which case you cannot select the same weapon more than twice per unit.', p2), line: 2 } as WargearOption,
    ];
    expect(applyDuplicateFootnotes(opts)).toBe(1);
    expect(opts[0]).toMatchObject({ maxPerChoice: 1, maxPerChoiceAt: { minModels: 20, max: 2 } });
    const d = ds({
      compositions: [[{ line: 1, min: 1, max: 2, name: 'Squad Boss' }, { line: 2, min: 9, max: 18, name: 'Troopers' }]],
      loadoutHtml: 'Every model is equipped with: rifle.',
      wargearOptions: opts,
    });
    // 10 models: 1 melta + 1 plasma is fine; 2 plasma is not.
    expect(unitLoadout(d, unit(10, { 1: [0, 1, 1] })).problems).toEqual([]);
    expect(unitLoadout(d, unit(10, { 1: [0, 0, 2] })).problems[0]).toMatch(/plasma: taken 2 times; at most 1 per unit \(2 at 20\+ models\)/);
    // 20 models: 2 of each is fine; 3 is not.
    expect(unitLoadout(d, unit(20, { 1: [0, 2, 2] })).problems).toEqual([]);
    expect(unitLoadout(d, unit(20, { 1: [0, 1, 3] })).problems[0]).toMatch(/plasma: taken 3 times; at most 2 per unit/);
  });
  it('computes limits from unit size', () => {
    const parts10 = defaultLoadout(squad, 0, 10);
    expect(squad.wargearOptions.map((o) => optionMax(o, parts10, 10))).toEqual([1, 2, 2]);
  });
});

describe('weapon profile spelling', () => {
  const w = (name: string, type = 'Melee') => ({ name, type, range: 'Melee', A: '1', BS_WS: '3+', S: '4', AP: '0', D: '1', abilities: '' }) as unknown as Datasheet['weapons'][number];
  const misspelt = ds({
    compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Boss' }, { line: 2, min: 2, max: 2, name: 'Troopers' }]],
    loadoutHtml: 'The Squad Boss is equipped with: 1 thundrous maul; 1 plasma pistol. Every Trooper is equipped with: 1 trooper combat blade; 1 banner.',
    weapons: [w('Thunderous maul'), w('Plasma pistol - standard', 'Ranged'), w('Plasma pistol - overcharge', 'Ranged'), w('Close combat weapon')],
    wargearOptions: [{ ...opt(1, 'The Squad Boss can have their thundrous maul replaced with 1 axe.'), line: 1 }],
  });
  it('gives a misspelt loadout item its weapon profile name', () => {
    const lo = unitLoadout(misspelt, unit(3));
    expect(gear(lo, 0)).toEqual({ 'Thunderous maul': 1, 'Plasma pistol': 1 });
  });
  it('still lets an option replace the item by its misspelt name', () => {
    const lo = unitLoadout(misspelt, unit(3, { 1: [1] }));
    expect(lo.problems).toEqual([]);
    expect(gear(lo, 0)).toEqual({ Axe: 1, 'Plasma pistol': 1 });
  });
  it('reports names it fixed, items paired with an unused profile, and what is left', () => {
    const c = weaponNameCheck(misspelt);
    expect(c.fixed).toEqual([['Thundrous maul', 'Thunderous maul']]);
    // Shares "combat" with the only unused profile; the banner and axe are left.
    expect(c.paired).toEqual([['Trooper combat blade', 'Close combat weapon']]);
    expect(c.unmatched).toEqual(['Banner', 'axe']);
    expect(c.unused).toEqual([]);
    expect(gear(unitLoadout(misspelt, unit(3)), 1)).toEqual({ 'Close combat weapon': 2, Banner: 2 });
  });
  it('leaves names that are more than two letters off, or close to two profiles, unfixed', () => {
    const d = ds({ loadoutHtml: 'Every model is equipped with: 1 lazzkannon.', weapons: [w('Lascannon', 'Ranged')] });
    expect(weaponNameCheck(d).fixed).toEqual([]);
    const two = ds({ loadoutHtml: 'Every model is equipped with: 1 power blades.', weapons: [w('Power blade A'), w('Power blader')] });
    expect(weaponNameCheck(two).fixed).toEqual([]);
  });
});

describe('pairing leftover names with unused weapon profiles', () => {
  const w = (name: string) => ({ name, type: 'Melee', range: 'Melee', A: '1', BS_WS: '3+', S: '4', AP: '0', D: '1', abilities: '' }) as unknown as Datasheet['weapons'][number];
  const ability = (name: string) => ({ name, type: 'Wargear', descriptionHtml: '' }) as unknown as Datasheet['abilities'][number];
  it('pairs by shared words first, then the last one of each', () => {
    const d = ds({ loadoutHtml: 'Every model is equipped with: hunting blades; beast fists.', weapons: [w('Close combat weapon'), w('Krootox fists')] });
    expect(weaponNameCheck(d).paired).toEqual([['Beast fists', 'Krootox fists'], ['Hunting blades', 'Close combat weapon']]);
  });
  it('leaves wargear that has its own ability out', () => {
    const d = ds({ loadoutHtml: 'Every model is equipped with: regimental banner.', weapons: [w('Dirk')], abilities: [ability('Regimental Banner')] });
    expect(weaponNameCheck(d)).toMatchObject({ paired: [], unmatched: ['Regimental banner'], unused: ['Dirk'] });
  });
  it('leaves it ambiguous when more than one could pair', () => {
    const d = ds({ loadoutHtml: 'Every model is equipped with: gun drone; marker drone.', weapons: [w('Drone cannon')] });
    expect(weaponNameCheck(d).paired).toEqual([]);
  });
  it('lets an option replace a paired item by the name it was written as', () => {
    const d = ds({
      loadoutHtml: 'The Squad Boss is equipped with: chrono stave. Every Trooper is equipped with: rifle.',
      weapons: [w('Aeonstave'), w('Rifle'), w('Axe')],
      wargearOptions: [{ ...opt(1, 'The Squad Boss can have their chrono stave replaced with 1 axe.'), line: 1 }],
    });
    expect(gear(unitLoadout(d, unit(5)), 0)).toEqual({ Aeonstave: 1 });
    const lo = unitLoadout(d, unit(5, { 1: [1] }));
    expect(lo.problems).toEqual([]);
    expect(gear(lo, 0)).toEqual({ Axe: 1 });
  });
});

describe('reading loadout lines', () => {
  it('ends a line missing its full stop at the next "is equipped with"', () => {
    const html = '<b>The Boss is equipped with:</b> pistol; blade.<br><br><b>1 Hero is equipped with:</b> laspistol; dirk<br><br><b>1 Hero is equipped with:</b> bolt pistol; axe.';
    expect(loadoutItems(html)).toEqual([
      { who: 'The Boss', items: ['pistol', 'blade'] },
      { who: '1 Hero', items: ['laspistol', 'dirk'] },
      { who: '1 Hero', items: ['bolt pistol', 'axe'] },
    ]);
  });
  it('carries a list on over a line break that starts no new line', () => {
    expect(loadoutItems('<b>This model is equipped with:</b> 1 big gun;<br>1 small gun; 1 feet.')).toEqual([{ who: 'This model', items: ['1 big gun', '1 small gun', '1 feet'] }]);
  });
  it('leaves notes after the full stop out', () => {
    const html = '<b>Every model is equipped with:</b> rifle; knife.<br><br><i>This unit can have two Leaders. If it does, more happens.</i>';
    expect(loadoutItems(html)).toEqual([{ who: 'Every model', items: ['rifle', 'knife'] }]);
  });
  it('reads a heading whose bold runs into the list', () => {
    expect(loadoutItems('<b>Every Sergeant is equipped with:</b> pistol. <br><br><b>Every Trooper is equipped with: rifle;</b> knife.')).toEqual([
      { who: 'Every Sergeant', items: ['pistol'] },
      { who: 'Every Trooper', items: ['rifle', 'knife'] },
    ]);
  });
});

describe('singular', () => {
  it('handles -oes plurals', () => {
    expect(['Heroes', "Boss's Heroes", 'Stinger salvoes', 'Torpedoes'].map(singular)).toEqual(['Hero', "Boss's Hero", 'Stinger salvo', 'Torpedo']);
    expect(['shoes', 'throes', 'foes'].map(singular)).toEqual(['shoe', 'throe', 'foe']);
  });
  it('gives each model type in a "Heroes" unit its own gear', () => {
    const d = ds({
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Boss' }, { line: 2, min: 2, max: 2, name: 'Boss’s Heroes' }]],
      loadoutHtml: '<b>Boss is equipped with:</b> pistol; blade.<br><br><b>1 Boss’s Hero is equipped with:</b> rifle; dirk<br><br><b>1 Boss’s Hero is equipped with:</b> rifle; banner.',
    });
    const parts = defaultLoadout(d, 0, 3).map((p) => [p.name, p.count, Object.fromEntries([...p.gear.values()].map((g) => [g.name, g.n]))]);
    expect(parts).toEqual([
      ['Boss', 1, { Pistol: 1, Blade: 1 }],
      ['Boss’s Hero', 2, { Rifle: 2, Dirk: 1, Banner: 1 }],
    ]);
  });
});
