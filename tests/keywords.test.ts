import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { listCopyLimit, listGrants, unitKeywords } from '../src/model/keywords.ts';
import { browserGroupOf } from '../src/model/sections.ts';
import { validateList } from '../src/model/validate.ts';
import { duplicateUnit } from '../src/model/edit.ts';
import { makeResolver, parseKeywordRules, type UnitRef } from '../scripts/import/keywords.ts';

// Synthetic fixtures and rules text only: no Games Workshop data.

const units: UnitRef[] = [
  { id: 'gunner', name: 'Gunner Squad', keywords: ['Infantry', 'Gunners', 'Test Army'] },
  { id: 'rider', name: 'Sky Riders', keywords: ['Mounted', 'Riders', 'Test Army'] },
  { id: 'walker', name: 'Iron Walker', keywords: ['Vehicle', 'Titanic', 'Test Army'] },
  { id: 'walker2', name: 'Steel Walker', keywords: ['Vehicle', 'Titanic', 'Test Army'] },
  { id: 'hound', name: 'Hound Engine', keywords: ['Vehicle', 'Hound', 'Test Army'] },
  { id: 'boss', name: 'Drill Boss', keywords: ['Infantry', 'Character', 'Drill', 'Officer', 'Test Army'] },
  { id: 'hero', name: 'Famous Rider', keywords: ['Mounted', 'Riders', 'Epic Hero'], isEpicHero: true },
];
const resolve = makeResolver(units);
const parse = (t: string) => parseKeywordRules(t, resolve, units);

describe('keyword grant parsing', () => {
  it('resolves unit names, keyword combinations and alternatives', () => {
    expect(resolve('GUNNER SQUADS')?.ids).toEqual(['gunner']);
    expect(resolve('Test Army Titanic')?.ids).toEqual(['walker', 'walker2']);
    expect(resolve('GUNNERS/SKY RIDERS')?.ids).toEqual(['gunner', 'rider']);
    expect(resolve('Riders')?.ids).toEqual(['rider', 'hero']);
    expect(resolve('KEYWORDS Gunners')).toEqual({ ids: ['gunner'], text: 'Gunners' });
    expect(resolve('If you pick this, Gunner Squad')?.text).toBe('Gunner Squad');
    expect(resolve('Nobody Here')).toBeNull();
  });

  it('reads the common wordings', () => {
    expect(parse('Friendly GUNNERS units have BATTLELINE . Other things happen.').grants).toMatchObject([{ keyword: 'Battleline', datasheetIds: ['gunner'] }]);
    expect(parse('KEYWORDS Sky Riders units from your army gain the BATTLELINE keyword.').grants[0]?.datasheetIds).toEqual(['rider']);
    expect(parse('Riders units (excluding Epic Heroes) from your army have the Battleline keyword.').grants[0]?.datasheetIds).toEqual(['rider']);
    // Abilities and other keywords are not kept.
    expect(parse('Friendly GUNNERS units have Stealth. Friendly GUNNERS units have SHINY.').grants).toEqual([]);
  });

  it('reads a Warlord condition', () => {
    const g = parse('If a friendly DRILL OFFICER model is your WARLORD , friendly GUNNERS units have: BATTLELINE . +1 OC .').grants;
    expect(g).toMatchObject([{ keyword: 'Battleline', datasheetIds: ['gunner'], warlord: { datasheetIds: ['boss'] } }]);
  });

  it('reads unit picks and unit requirements', () => {
    expect(parse('In the Muster Armies step, you can select one or more TEST ARMY TITANIC units from your army to gain the CHARACTER keyword.').grants[0]?.choose).toEqual({ min: 0, max: null });
    expect(parse('When mustering your army, select three HOUND units from your army. Until the end of the battle, those units have the CHARACTER keyword.').grants[0]?.choose).toEqual({ min: 3, max: 3 });
    expect(parse('You can select up to 2 IRON WALKER models from your army. The selected units gain the CHARACTER keyword.').grants[0]?.choose).toEqual({ min: 0, max: 2 });
    expect(parse('Your army must include three or more HOUND units.').requirements).toEqual([{ text: 'Your army must include three or more HOUND units.', min: 3, datasheetIds: ['hound'] }]);
  });
});

// ---- Lists using the grants ----

const sheet = (id: string, name: string, extra: Partial<Datasheet> = {}): Datasheet => ({
  id, name, factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: id,
  isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
  loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
  compositions: [[{ line: 1, min: 1, max: 1, name }]], maxModels: null, compositionNotes: [],
  points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost: 50 }] }] }],
  wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [],
  keywords: [{ keyword: 'Infantry', model: '', isFaction: false }], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
  enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
  ...extra,
});
const gunner = sheet('gunner', 'Gunner Squad');
const boss = sheet('boss', 'Drill Boss', { isCharacter: true });
const other = sheet('other', 'Other Boss', { isCharacter: true });
const walker = sheet('walker', 'Iron Walker', { keywords: [{ keyword: 'Vehicle', model: '', isFaction: false }] });
const det = (id: string, extra: Partial<Detachment>): Detachment => ({
  id, name: id, legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions: ['D'], rules: [], ...extra,
});
const drill = det('Drill Strike', {
  keywordGrants: [{ id: 'drill:0', rule: 'Drill', keyword: 'Battleline', targets: 'GUNNERS', datasheetIds: ['gunner'], warlord: { text: 'DRILL OFFICER', datasheetIds: ['boss'] }, choose: null }],
});
const hammer = det('Hammer', {
  keywordGrants: [{ id: 'hammer:0', rule: 'Hammer', keyword: 'Character', targets: 'TITANIC', datasheetIds: ['walker'], warlord: null, choose: { min: 0, max: 1 } }],
  unitRequirements: [{ rule: 'Hammer', text: 'Your army must include two or more IRON WALKER units.', min: 2, datasheetIds: ['walker'] }],
});
const data: FactionData = { formatVersion: 1, id: 'X', name: 'Test', sources: {}, stratagems: [], abilities: {}, datasheets: [gunner, boss, other, walker], detachments: [drill, hammer], enhancements: [] };
const f = new FactionIndex(data);
let n = 0;
const u = (ds: Datasheet, extra: Partial<ListUnit> = {}): ListUnit => ({
  uid: `u${n++}`, datasheetId: ds.id, pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...extra,
});
const list = (detachmentIds: string[], units: ListUnit[]): ArmyList => ({ ...newList('X', 'Test'), detachmentIds, disposition: 'D', units });
const codes = (l: ArmyList) => validateList(l, f).map((i) => i.code);

describe('keyword grants in a list', () => {
  it('make units Battleline only while the Warlord condition holds', () => {
    const gunners = [1, 2, 3, 4].map(() => u(gunner));
    const withBoss = list(['Drill Strike'], [u(boss, { isWarlord: true }), ...gunners]);
    const withOther = list(['Drill Strike'], [u(other, { isWarlord: true }), ...gunners]);
    expect(listCopyLimit(listGrants(withBoss, f), gunner)).toBe(6);
    expect(listCopyLimit(listGrants(withOther, f), gunner)).toBe(3);
    expect(codes(withBoss)).not.toContain('too-many-copies');
    const msg = validateList(withOther, f).find((i) => i.code === 'too-many-copies')?.message;
    expect(msg).toMatch(/needs a Drill Officer as Warlord/);
    expect(browserGroupOf(gunner, unitKeywords(listGrants(withBoss, f), gunner))).toBe('Battleline');
    expect(browserGroupOf(gunner, unitKeywords(listGrants(withOther, f), gunner))).toBe('Infantry');
  });

  it('make picked units Characters, within the pick limit', () => {
    const picked = u(walker, { keywordPicks: ['hammer:0'], isWarlord: true });
    const l = list(['Hammer'], [picked, u(walker)]);
    const grants = listGrants(l, f);
    expect(unitKeywords(grants, walker, picked).isCharacter).toBe(true);
    expect(unitKeywords(grants, walker, l.units[1]).isCharacter).toBe(false);
    expect(codes(l)).not.toContain('warlord-not-character');
    expect(codes(l)).not.toContain('keyword-picks');
    // Two picks with a limit of one; and without the detachment the pick does nothing.
    expect(codes(list(['Hammer'], [picked, u(walker, { keywordPicks: ['hammer:0'] })]))).toContain('keyword-picks');
    expect(codes(list(['Drill Strike'], [picked]))).toContain('warlord-not-character');
  });

  it('check unit requirements', () => {
    expect(codes(list(['Hammer'], [u(walker)]))).toContain('unit-requirement');
    expect(codes(list(['Hammer'], [u(walker), u(walker)]))).not.toContain('unit-requirement');
  });

  it("doesn't copy picks when duplicating a unit", () => {
    const picked = u(walker, { keywordPicks: ['hammer:0'] });
    const { list: l, uid } = duplicateUnit(list(['Hammer'], [picked]), picked.uid, 'copy');
    expect(l.units.find((x) => x.uid === uid)?.keywordPicks).toEqual([]);
  });
});
