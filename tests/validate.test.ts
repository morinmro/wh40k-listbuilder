import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, Enhancement, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { listPoints, unitPoints } from '../src/model/points.ts';
import { enhancementBlocker, enhancementChoices, leaderTargets } from '../src/model/rules.ts';
import { validateList } from '../src/model/validate.ts';

// Synthetic fixtures only: no Games Workshop data.

function ds(id: string, over: Partial<Datasheet> = {}): Datasheet {
  return {
    id, name: over.name ?? `Unit ${id}`, factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: id,
    isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [], maxModels: null, compositionNotes: [],
    points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost: 50 }] }] }],
    wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [], keywords: [], leads: [], acceptsLeadersOf: [],
    joinsAlongside: null, extraLeaders: null,
    enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
function det(id: string, dp: number, dispositions: string[], over: Partial<Detachment> = {}): Detachment {
  return { id, name: `Det ${id}`, legendHtml: '', type: '', isBoardingActions: false, dp, dpOverrides: [], dispositions, rules: [], ...over };
}
function enh(id: string, detachmentId: string, eligible: string[], over: Partial<Enhancement> = {}): Enhancement {
  return {
    id, name: `Enh ${id}`, cost: 10, detachmentId, detachmentName: `Det ${detachmentId}`, isUpgrade: false, maxPerArmy: 1,
    legendHtml: '', descriptionHtml: '', eligibleDatasheetIds: eligible, epicHeroExceptionIds: [], grantsLeaderOf: [], weapons: [],
    ...over,
  };
}

const kw = (...k: string[]) => k.map((keyword) => ({ keyword, model: '', isFaction: true }));

const data: FactionData = {
  formatVersion: 1, id: 'X', name: 'Test', sources: {}, stratagems: [], abilities: {},
  datasheets: [
    ds('hq', { name: 'Hero', isCharacter: true, leads: ['troop'] }),
    ds('hq2', { name: 'Hero Two', isCharacter: true, leads: ['troop'] }),
    ds('sup', { name: 'Helper', isCharacter: true, isSupport: true, leads: ['troop'] }),
    ds('epic', { name: 'Big Name', isCharacter: true, isEpicHero: true, leads: ['troop'] }),
    ds('boss', { name: 'Supreme', isCharacter: true, isEpicHero: true, mustBeWarlord: true }),
    ds('boss2', { name: 'Supreme Two', isCharacter: true, isEpicHero: true, mustBeWarlord: true }),
    ds('troop', {
      name: 'Troops', isBattleline: true,
      points: [{ label: null, tiers: [
        { fromCopy: 1, toCopy: 2, sizes: [{ models: 5, maxModels: 5, cost: 80 }, { models: 10, maxModels: 10, cost: 160 }] },
        { fromCopy: 3, toCopy: null, sizes: [{ models: 5, maxModels: 5, cost: 90 }, { models: 10, maxModels: 10, cost: 180 }] },
      ] }],
    }),
    ds('tank', { name: 'Tank' }),
    ds('medic', { name: 'Medic', isCharacter: true, leads: ['troop'], joinsAlongside: ['*'] }),
    ds('aide', { name: 'Aide', isCharacter: true, leads: ['troop'], joinsAlongside: ['Hero'] }),
    ds('cmd', { name: 'Command Team', isCharacter: true, leads: ['line'], keywords: [{ keyword: 'Command Squad', model: '', isFaction: false }] }),
    ds('cmd2', { name: 'Other Command Team', isCharacter: true, leads: ['line'], keywords: [{ keyword: 'Command Squad', model: '', isFaction: false }] }),
    ds('officer', { name: 'Officer', isCharacter: true, leads: ['line'] }),
    ds('line', {
      name: 'Line Troops', extraLeaders: { max: 2, minModels: null, maxOneWithKeyword: 'Command Squad' },
      points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 10, maxModels: 10, cost: 60 }] }] }],
    }),
    ds('horde', {
      name: 'Horde', extraLeaders: { max: 2, minModels: 20, maxOneWithKeyword: null },
      points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 10, maxModels: 10, cost: 60 }, { models: 20, maxModels: 20, cost: 120 }] }] }],
    }),
    ds('wolf', { name: 'Wolf', keywords: kw('Adeptus Astartes', 'Space Wolves') }),
    ds('angel', { name: 'Angel', keywords: kw('Adeptus Astartes', 'Blood Angels') }),
    ds('knight', { name: 'Walker Lord', isCharacter: true, noEnhancementsRule: 'In a Class Apart' }),
  ],
  detachments: [
    det('d1', 1, ['Take and Hold']),
    det('d1b', 1, ['Disruption']),
    det('d2', 2, ['Purge the Foe'], { dpOverrides: [{ keyword: 'Space Wolves', dp: 1 }] }),
    det('d3', 3, ['Priority Assets', 'Reconnaissance']),
    det('ba', 1, ['Take and Hold'], { isBoardingActions: true }),
  ],
  enhancements: [
    enh('e1', 'd1', ['hq', 'hq2', 'epic']),
    enh('e2', 'd1', ['hq', 'hq2']),
    enh('named', 'd1', ['epic'], { epicHeroExceptionIds: ['epic'] }),
    enh('up', 'd1', ['troop', 'tank'], { isUpgrade: true, maxPerArmy: 3 }),
    enh('far', 'd3', ['hq']),
    enh('kw', 'd1', ['hq', 'knight']),
    enh('knightOnly', 'd1', ['knight'], { namedDatasheetIds: ['knight'] }),
  ],
};
const f = new FactionIndex(data);

let n = 0;
const unit = (datasheetId: string, over: Partial<ListUnit> = {}): ListUnit => ({
  uid: `u${++n}`, datasheetId, pointsLabel: null, models: datasheetId === 'troop' ? 5 : 1, compositionIndex: 0,
  enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...over,
});
function list(units: ListUnit[], over: Partial<ArmyList> = {}): ArmyList {
  return { ...newList('X', 'Test'), detachmentIds: ['d1'], disposition: 'Take and Hold', units, ...over };
}
const codes = (l: ArmyList) => validateList(l, f).map((i) => i.code);
const hero = () => unit('hq', { isWarlord: true });

describe('a clean list', () => {
  it('has no issues', () => {
    expect(validateList(list([hero(), unit('troop')]), f)).toEqual([]);
  });
});

describe('detachment points', () => {
  const at1000 = (ids: string[], disposition = 'Take and Hold') => codes(list([hero()], { battleSize: 1000, detachmentIds: ids, disposition }));
  it('1000 pts allows 1+1, a single 2, or a single 3', () => {
    expect(at1000(['d1', 'd1b'])).not.toContain('dp-over');
    expect(at1000(['d2'], 'Purge the Foe')).not.toContain('dp-over');
    expect(at1000(['d3'], 'Priority Assets')).not.toContain('dp-over');
  });
  it('1000 pts rejects 2+1', () => {
    expect(at1000(['d2', 'd1'])).toContain('dp-over');
  });
  it('2000 pts allows 3 DP in any combination but never more', () => {
    expect(codes(list([hero()], { detachmentIds: ['d2', 'd1'] }))).not.toContain('dp-over');
    expect(codes(list([hero()], { detachmentIds: ['d3', 'd1'] }))).toContain('dp-over');
  });
  it('applies chapter DP overrides', () => {
    const l = list([hero()], { battleSize: 1000, detachmentIds: ['d2', 'd1'], chapter: 'Space Wolves' });
    expect(codes(l)).not.toContain('dp-over');
  });
  it('requires a detachment and rejects Boarding Actions', () => {
    expect(codes(list([hero()], { detachmentIds: [], disposition: null }))).toContain('no-detachment');
    expect(codes(list([hero()], { detachmentIds: ['ba'] }))).toContain('boarding-actions');
  });
});

describe('disposition', () => {
  it('must be chosen, and offered by a chosen detachment', () => {
    expect(codes(list([hero()], { disposition: null }))).toContain('no-disposition');
    expect(codes(list([hero()], { disposition: 'Disruption' }))).toContain('bad-disposition');
    expect(codes(list([hero()], { detachmentIds: ['d3'], disposition: 'Reconnaissance' }))).not.toContain('bad-disposition');
  });
});

describe('copies and points', () => {
  it('limits units to 3, Battleline to 6, Epic Heroes to 1', () => {
    expect(codes(list([hero(), unit('tank'), unit('tank'), unit('tank')]))).not.toContain('too-many-copies');
    expect(codes(list([hero(), unit('tank'), unit('tank'), unit('tank'), unit('tank')]))).toContain('too-many-copies');
    expect(codes(list([hero(), ...Array.from({ length: 6 }, () => unit('troop'))]))).not.toContain('too-many-copies');
    expect(codes(list([hero(), ...Array.from({ length: 7 }, () => unit('troop'))]))).toContain('too-many-copies');
    expect(codes(list([hero(), unit('epic'), unit('epic')]))).toContain('too-many-copies');
  });
  it('prices repeat copies by tier', () => {
    const t = [unit('troop'), unit('troop', { models: 10 }), unit('troop')];
    const l = list(t);
    expect(t.map((u) => unitPoints(l, u, f).base)).toEqual([80, 160, 90]);
    expect(listPoints(l, f)).toBe(330);
  });
  it('flags going over the points limit and illegal sizes', () => {
    expect(codes(list([hero(), unit('troop', { models: 10 })], { battleSize: 1000 }))).not.toContain('points-over');
    const big = list([hero(), ...Array.from({ length: 6 }, () => unit('troop', { models: 10 }))], { battleSize: 1000 });
    expect(codes(big)).toContain('points-over');
    expect(codes(list([hero(), unit('troop', { models: 7 })]))).toContain('bad-size');
  });
});

describe('enhancements and upgrades', () => {
  it('must come from a chosen detachment', () => {
    expect(codes(list([unit('hq', { isWarlord: true, enhancementId: 'far' })]))).toContain('enhancement-detachment');
  });
  it('blocks Epic Heroes unless the enhancement names them', () => {
    expect(codes(list([hero(), unit('epic', { enhancementId: 'e1' })]))).toContain('enhancement-epic-hero');
    expect(codes(list([hero(), unit('epic', { enhancementId: 'named' })]))).not.toContain('enhancement-epic-hero');
  });
  it('blocks units that cannot be given enhancements unless the enhancement names them', () => {
    const knight = f.datasheets.get('knight')!;
    expect(enhancementChoices(list([hero()]), f, knight).map((e) => e.id)).toEqual(['knightOnly']);
    const l = list([hero(), unit('knight', { enhancementId: 'kw' })]);
    expect(codes(l)).toContain('enhancement-banned');
    expect(validateList(l, f).find((i) => i.code === 'enhancement-banned')!.message).toBe("Walker Lord can't be given enhancements (In a Class Apart).");
    expect(codes(list([hero(), unit('knight', { enhancementId: 'knightOnly' })]))).not.toContain('enhancement-banned');
  });
  it('allows each enhancement once, each upgrade three times', () => {
    expect(codes(list([unit('hq', { isWarlord: true, enhancementId: 'e1' }), unit('hq2', { enhancementId: 'e1' })]))).toContain('enhancement-copies');
    const ups = (k: number) => list([hero(), ...Array.from({ length: k }, () => unit('troop', { enhancementId: 'up' }))]);
    expect(codes(ups(3))).not.toContain('enhancement-copies');
    expect(codes(ups(4))).toContain('enhancement-copies');
  });
  it('allows one enhancement or upgrade per combined unit', () => {
    const b = unit('troop', { enhancementId: 'up' });
    const l = list([unit('hq', { isWarlord: true, enhancementId: 'e1', attachedToUid: b.uid }), b]);
    expect(codes(l)).toContain('combined-enhancements');
    expect(enhancementBlocker(l, l.units[0]!, f.enhancements.get('e2')!)).toMatch(/combined unit/);
  });
});

describe('leaders', () => {
  it('allows one Leader plus one Support Leader per bodyguard', () => {
    const b = unit('troop');
    expect(codes(list([unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('sup', { attachedToUid: b.uid }), b]))).toEqual([]);
    expect(codes(list([unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('hq2', { attachedToUid: b.uid }), b]))).toContain('leader-slots');
  });
  it('honours leaders that can join alongside another Leader', () => {
    const b = unit('troop');
    expect(codes(list([unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('medic', { attachedToUid: b.uid }), b]))).toEqual([]);
    expect(codes(list([unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('aide', { attachedToUid: b.uid }), b]))).toEqual([]);
    expect(codes(list([unit('hq2', { isWarlord: true, attachedToUid: b.uid }), unit('aide', { attachedToUid: b.uid }), b]))).toContain('leader-slots');
  });
  it('honours bodyguards that take extra Leaders', () => {
    const b = unit('line', { models: 10 });
    expect(codes(list([unit('cmd', { isWarlord: true, attachedToUid: b.uid }), unit('officer', { attachedToUid: b.uid }), b]))).toEqual([]);
    expect(codes(list([unit('cmd', { isWarlord: true, attachedToUid: b.uid }), unit('cmd2', { attachedToUid: b.uid }), b]))).toContain('leader-slots');
  });
  it('caps a combined unit at two Leaders in total, Support Leaders included', () => {
    const b = unit('troop');
    const three = [unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('medic', { attachedToUid: b.uid }), unit('sup', { attachedToUid: b.uid }), b];
    expect(codes(list(three))).toContain('leader-slots');
    const f2 = new FactionIndex({ ...data, datasheets: data.datasheets.map((d) => (d.id === 'sup' ? { ...d, leads: ['line'] } : d)) });
    const l = unit('line', { models: 10 });
    const withSupport = [unit('cmd', { isWarlord: true, attachedToUid: l.uid }), unit('officer', { attachedToUid: l.uid }), unit('sup', { attachedToUid: l.uid }), l];
    expect(validateList(list(withSupport), f2).map((i) => i.code)).toContain('leader-slots');
  });
  it('applies starting-strength conditions on extra Leaders', () => {
    const f2 = new FactionIndex({ ...data, datasheets: data.datasheets.map((d) => (d.id === 'hq' || d.id === 'hq2' ? { ...d, leads: ['troop', 'horde'] } : d)) });
    const at = (models: number) => {
      const b = unit('horde', { models });
      return validateList(list([unit('hq', { isWarlord: true, attachedToUid: b.uid }), unit('hq2', { attachedToUid: b.uid }), b]), f2).map((i) => i.code);
    };
    expect(at(20)).toEqual([]);
    expect(at(10)).toContain('leader-slots');
  });
  it('never allows the same Leader twice', () => {
    const b = unit('troop');
    expect(codes(list([unit('medic', { attachedToUid: b.uid }), unit('medic', { attachedToUid: b.uid }), hero(), b]))).toContain('leader-slots');
  });
  it('rejects ineligible bodyguards and only offers open slots', () => {
    const t = unit('tank');
    expect(codes(list([unit('hq', { isWarlord: true, attachedToUid: t.uid }), t]))).toContain('leader-ineligible');
    const b = unit('troop');
    const h1 = unit('hq', { isWarlord: true, attachedToUid: b.uid });
    const h2 = unit('hq2');
    const s = unit('sup');
    const l = list([h1, h2, s, b, t]);
    expect(leaderTargets(l, f, h2)).toEqual([]);
    expect(leaderTargets(l, f, s).map((u) => u.uid)).toEqual([b.uid]);
  });
});

describe('empty list', () => {
  it('is not legal: it needs units and a Warlord', () => {
    expect(codes(list([]))).toEqual(['no-units', 'no-warlord']);
  });
  it('asks for a Character when there is nobody who could be Warlord', () => {
    const issues = validateList(list([unit('troop')]), f);
    expect(issues.find((i) => i.code === 'no-warlord')?.message).toMatch(/add a Character/);
  });
});

describe('warlord', () => {
  it('requires exactly one Character warlord', () => {
    expect(codes(list([unit('hq')]))).toContain('no-warlord');
    expect(codes(list([hero(), unit('hq2', { isWarlord: true })]))).toContain('many-warlords');
    expect(codes(list([unit('tank', { isWarlord: true })]))).toContain('warlord-not-character');
  });
  it('enforces must-be-Warlord units', () => {
    expect(codes(list([hero(), unit('boss')]))).toContain('forced-warlord');
    expect(codes(list([unit('boss', { isWarlord: true })]))).toEqual([]);
  });
  it('allows several must-be-Warlord units as long as one of them is the Warlord', () => {
    expect(codes(list([unit('boss', { isWarlord: true }), unit('boss2')]))).toEqual([]);
    expect(codes(list([unit('boss'), unit('boss2', { isWarlord: true })]))).toEqual([]);
    const issues = validateList(list([hero(), unit('boss'), unit('boss2')]), f);
    expect(issues.find((i) => i.code === 'forced-warlord')?.message).toBe('Supreme or Supreme Two must be your Warlord.');
  });
});
