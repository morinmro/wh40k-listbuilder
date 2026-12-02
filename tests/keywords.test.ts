import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, Enhancement, FactionData } from '../src/shared/types.ts';
import { extraKeywords, keywordChoice, listUnitKeywords, parseDetachmentKeywordChoice, unitKeywordChoice } from '../src/model/extraKeywords.ts';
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
    // Without the word "keyword" it could be an ability, so only Battleline and Character count.
    expect(parse('Friendly GUNNERS units have Stealth. Friendly GUNNERS units have SHINY.').grants).toEqual([]);
  });

  it('keeps other keywords when the rule says "keyword"', () => {
    const g = parse('KEYWORDS Gunners and Riders units from your army gain the SHINY and LOUD keywords.').grants;
    expect(g.map((x) => [x.keyword, x.datasheetIds])).toEqual([['Shiny', ['gunner', 'rider', 'hero']], ['Loud', ['gunner', 'rider', 'hero']]]);
    expect(parse('Riders units (excluding Epic Heroes) from your army gain the FAST keyword.').grants[0]?.datasheetIds).toEqual(['rider']);
  });

  it('reads an exclusion after the keyword', () => {
    const big: UnitRef[] = [...units.map((u) => ({ ...u, maxWounds: 3 })), { id: 'giant', name: 'Giant Walker', keywords: ['Vehicle', 'Titanic', 'Test Army'], maxWounds: 16 }];
    const g = parseKeywordRules('Test Army Vehicle units from your army have the ARMOURED keyword (excluding Hound units and units containing one or more models with a Wounds characteristic of 13 or higher).', makeResolver(big), big).grants;
    expect(g[0]?.datasheetIds).toEqual(['walker', 'walker2']);
  });

  it("resolves another faction's units with the fallback", () => {
    const others: UnitRef[] = [{ id: 'cultist', name: 'Cultists', keywords: ['Infantry', 'Other Army'] }];
    const text = 'Other Army units from your army gain the HAUNTED keyword.';
    expect(parse(text).unresolved).toHaveLength(1);
    expect(parseKeywordRules(text, resolve, units, makeResolver(others)).grants[0]?.datasheetIds).toEqual(['cultist']);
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

// ---- Keywords from enhancements, wargear, chapters and picks ----

describe('extra keywords', () => {
  const ab = (name: string, descriptionHtml: string, type = 'Datasheet') => ({ line: 1, abilityId: '', name, descriptionHtml, type, parameter: '', model: '' });
  const enh = (id: string, descriptionHtml: string): Enhancement => ({
    id, name: id, cost: 10, detachmentId: 'd', detachmentName: 'd', isUpgrade: false, maxPerArmy: 1, legendHtml: '', descriptionHtml,
    eligibleDatasheetIds: [], epicHeroExceptionIds: [], grantsLeaderOf: [], weapons: [],
  });
  const fk = (keyword: string) => ({ keyword, model: '', isFaction: true });
  const leader = sheet('leader', 'Squad Leader', { isCharacter: true, keywords: [fk('Test Army'), { keyword: 'Character', model: '', isFaction: false }] });
  const troops = sheet('troops', 'Robot Squad', { keywords: [fk('Test Army'), { keyword: 'Robots', model: '', isFaction: false }] });
  const tank = sheet('tank', 'Smoky Tank', {
    loadoutHtml: 'This model is equipped with: big gun; smoke launcher.',
    abilities: [ab('Smoke Launcher', 'The bearer has the SMOKE keyword.', 'Wargear')],
  });
  const marine = sheet('marine', 'Line Marines', { keywords: [fk('Adeptus Astartes')] });
  const wolf = sheet('wolf', 'Wolf Marines', { keywords: [fk('Adeptus Astartes'), fk('Space Wolves')] });
  const prince = sheet('prince', 'Test Prince', {
    abilities: [ab('PATRON', 'When you select this model to include in your army, you must select one of the following keywords for it to gain: <ul><li><span class="kwb">RED</span></li><li><span class="kwb">BLUE</span></li></ul>', 'Special')],
  });
  const enhancements = [
    enh('Shiny Badge', 'Models in the bearer’s unit have the GLEAMING keyword.'),
    enh('Iron Will', 'The bearer has the Officer keyword, and can do other things.'),
    enh('Robot Whisperer', 'When the bearer is attached to a Robot Squad unit, until the end of the battle, models in that unit gain the WIRED keyword.'),
    enh('Brief Gift', 'Until the start of your next Command phase, the bearer gains the PSYKER keyword.'),
    enh('Turncoat', 'The bearer has the OTHER ARMY Faction keyword instead of the TEST ARMY Faction keyword.'),
  ];
  const xd: FactionData = { formatVersion: 1, id: 'X', name: 'Test', sources: {}, stratagems: [], abilities: {}, datasheets: [leader, troops, tank, marine, wolf, prince], detachments: [], enhancements };
  const xf = new FactionIndex(xd);
  const names = (l: ArmyList, unit: ListUnit) => extraKeywords(l, xf, unit).map((x) => `${x.keyword} (${x.source})`);

  it('reads enhancements: the bearer, its unit, an attachment condition; not temporary ones', () => {
    const t = u(troops);
    const ld = u(leader, { attachedToUid: t.uid, enhancementId: 'Shiny Badge' });
    const l = list([], [t, ld]);
    expect(names(l, ld)).toEqual(['Gleaming (Shiny Badge)']);
    expect(names(l, t)).toEqual(['Gleaming (Shiny Badge)']);
    const officer = u(leader, { attachedToUid: t.uid, enhancementId: 'Iron Will' });
    expect(names(list([], [t, officer]), t)).toEqual([]);
    expect(names(list([], [t, officer]), officer)).toEqual(['Officer (Iron Will)']);
    const wired = u(leader, { attachedToUid: t.uid, enhancementId: 'Robot Whisperer' });
    expect(names(list([], [t, wired]), t)).toEqual(['Wired (Robot Whisperer)']);
    expect(names(list([], [wired]), { ...wired, attachedToUid: null })).toEqual([]);
    const brief = u(leader, { enhancementId: 'Brief Gift' });
    expect(names(list([], [brief]), brief)).toEqual([]);
  });

  it('swaps a Faction keyword', () => {
    const turn = u(leader, { enhancementId: 'Turncoat' });
    const l = list([], [turn]);
    expect(extraKeywords(l, xf, turn)).toEqual([{ keyword: 'Other Army', source: 'Turncoat', isFaction: true, replaces: 'Test Army' }]);
    const k = listUnitKeywords(l, xf, turn);
    expect([k.has('other army'), k.has('test army')]).toEqual([true, false]);
  });

  it('reads wargear the unit carries', () => {
    const t = u(tank);
    expect(names(list([], [t]), t)).toEqual(['Smoke (Smoke Launcher)']);
  });

  it('gives Space Marine units without a chapter the list’s chapter', () => {
    const sm = new FactionIndex({ ...xd, id: 'SM' });
    const a = u(marine);
    const b = u(wolf);
    const l = { ...list([], [a, b]), chapter: 'Iron Hands' };
    expect(extraKeywords(l, sm, a)).toEqual([{ keyword: 'Iron Hands', source: 'Chapter', isFaction: true }]);
    expect(extraKeywords(l, sm, b)).toEqual([]);
  });

  it('reads a keyword the datasheet asks for, and flags it when missing', () => {
    expect(keywordChoice(prince)?.options).toEqual(['Red', 'Blue']);
    const p = u(prince, { keywordChoice: 'Blue' });
    expect(names(list([], [p]), p)).toEqual(['Blue (PATRON)']);
    const none = u(prince);
    expect(validateList(list([], [none]), xf).map((i) => i.code)).toContain('keyword-choice');
    expect(validateList(list([], [p]), xf).map((i) => i.code)).not.toContain('keyword-choice');
  });
});

describe('detachment keyword picks', () => {
  const text =
    'When mustering your army, when you select a TEST ARMY unit to include in your army, if that unit is not an EPIC HERO and does not already have one of the following keywords, you must select one for that unit and note it on your Army Roster: RED. BLUE, GREEN, PLAIN GREY. Each time a unit with one of these keywords does something, it gains a bonus.';
  const fk = (keyword: string, isFaction = false) => ({ keyword, model: '', isFaction });
  const trooper = sheet('trooper', 'Trooper', { keywords: [fk('Test Army', true), fk('Infantry')] });
  const redGuard = sheet('redguard', 'Red Guard', { keywords: [fk('Test Army', true), fk('Red')] });
  const hero = sheet('hero', 'Famous Hero', { isEpicHero: true, keywords: [fk('Test Army', true)] });
  const outsider = sheet('outsider', 'Outsider', { keywords: [fk('Other Army', true)] });
  const marks = det('Marked', { rules: [{ id: 'r', name: 'Marks', legendHtml: '', descriptionHtml: text }] });
  const mf = new FactionIndex({ ...data, datasheets: [trooper, redGuard, hero, outsider], detachments: [marks] });

  it('reads the units it is for and the keywords to pick from', () => {
    expect(parseDetachmentKeywordChoice(text)).toEqual({ unitKeywords: ['test army'], excludeEpicHeroes: true, options: ['Red', 'Blue', 'Green', 'Plain Grey'] });
  });

  it('asks only eligible units, and only with the detachment chosen', () => {
    const units = [u(trooper), u(redGuard), u(hero), u(outsider)];
    const l = list(['Marked'], units);
    expect(units.map((x) => unitKeywordChoice(l, mf, x)?.label ?? null)).toEqual(['Marks (Marked)', null, null, null]);
    expect(unitKeywordChoice(list([], units), mf, units[0]!)).toBeNull();
    expect(validateList(l, mf).filter((i) => i.code === 'keyword-choice').map((i) => i.unitUid)).toEqual([units[0]!.uid]);
    const picked = { ...units[0]!, keywordChoice: 'Plain Grey' };
    const l2 = list(['Marked'], [picked]);
    expect(extraKeywords(l2, mf, picked)).toEqual([{ keyword: 'Plain Grey', source: 'Marks' }]);
    expect(validateList(l2, mf).map((i) => i.code)).not.toContain('keyword-choice');
    // Without the detachment the pick is kept but does nothing.
    expect(extraKeywords(list([], [picked]), mf, picked)).toEqual([]);
  });
});
