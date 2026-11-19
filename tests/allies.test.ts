import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { ALLY_RULES, availableAllyRules } from '../src/model/allies.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { validateList } from '../src/model/validate.ts';
import { toggleDetachment } from '../src/model/edit.ts';

// Synthetic fixtures only: no Games Workshop data.

function ds(id: string, factionId: string, keywords: string[], over: Partial<Datasheet> = {}): Datasheet {
  return {
    id, name: over.name ?? id, factionId, sourceId: 's', isLegends: false, role: '', slug: id,
    isCharacter: keywords.includes('Character'), isEpicHero: false, isBattleline: keywords.includes('Battleline'), isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [], compositions: [], maxModels: null, compositionNotes: [],
    points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost: 100 }] }] }],
    wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [],
    keywords: keywords.map((keyword) => ({ keyword, model: '', isFaction: false })),
    leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null, enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
const faction = (id: string, datasheets: Datasheet[], detachments: Detachment[] = []): FactionData =>
  ({ formatVersion: 2, id, name: id, sources: {}, stratagems: [], abilities: {}, enhancements: [], datasheets, detachments });
const det = (id: string, chapter: string | null = null): Detachment =>
  ({ id, name: `Det ${id}`, legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions: ['Take and Hold'], rules: [], chapter });

const native = faction('IMP', [
  ds('cap', 'IMP', ['Imperium', 'Character', 'Infantry']),
  ds('line', 'IMP', ['Imperium', 'Battleline', 'Infantry']),
], [det('d1')]);
const agents = faction('AoI', [
  ds('inq', 'AoI', ['Imperium', 'Character']), ds('inq2', 'AoI', ['Imperium', 'Character']), ds('inq3', 'AoI', ['Imperium', 'Character']),
  ds('ret', 'AoI', ['Imperium', 'Retinue']), ds('req', 'AoI', ['Imperium', 'Requisitioned']), ds('req2', 'AoI', ['Imperium', 'Requisitioned']),
  ds('taxi', 'AoI', ['Imperium', 'Dedicated Transport']),
]);
const knights = faction('QI', [
  ds('big', 'QI', ['Imperium', 'Titanic', 'Vehicle']), ds('big2', 'QI', ['Imperium', 'Titanic', 'Vehicle']),
  ds('arm', 'QI', ['Imperium', 'Armiger Helverin', 'Vehicle']),
]);
const rule = (id: string) => ALLY_RULES.find((r) => r.id === id)!;
const f = new FactionIndex(native, [{ rule: rule('agents'), data: agents }, { rule: rule('freeblades'), data: knights }]);

let n = 0;
const u = (datasheetId: string, over: Partial<ListUnit> = {}): ListUnit => ({
  uid: `u${++n}`, datasheetId, pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...over,
});
const list = (units: ListUnit[], over: Partial<ArmyList> = {}): ArmyList =>
  ({ ...newList('IMP', 'L'), detachmentIds: ['d1'], disposition: 'Take and Hold', units: [u('cap', { isWarlord: true }), ...units], ...over });
const codes = (l: ArmyList, fi = f) => validateList(l, fi).map((i) => i.code);

describe('ally availability', () => {
  it('offers rules whose keyword the army carries, never its own faction as an ally', () => {
    expect(availableAllyRules(native).map((r) => r.id)).toEqual(['agents', 'freeblades']);
    expect(availableAllyRules(agents).map((r) => r.id)).toEqual(['freeblades']);
  });
});

describe('Assigned Agents', () => {
  it('caps Retinue / Character / Requisitioned by battle size', () => {
    expect(codes(list([u('inq'), u('inq2'), u('ret'), u('req')]))).toEqual([]);
    expect(codes(list([u('inq'), u('inq2'), u('inq3')]))).toContain('ally-agents');
    expect(codes(list([u('req'), u('req2')]))).toContain('ally-agents');
    expect(codes(list([u('inq'), u('inq2')], { battleSize: 1000 }))).toContain('ally-agents');
  });
  it('warns that transports must start with a unit embarked', () => {
    expect(validateList(list([u('taxi')]), f).find((i) => i.code === 'ally-agent-transport')?.severity).toBe('warning');
  });
  it('needs every model in the army to be Imperium', () => {
    const mixed = new FactionIndex(faction('IMP', [...native.datasheets, ds('rogue', 'IMP', ['Infantry'])], [det('d1')]), [{ rule: rule('agents'), data: agents }]);
    expect(codes(list([u('inq'), u('rogue')]), mixed)).toContain('ally-keyword');
  });
});

describe('Freeblades', () => {
  it('allow 1 Titanic or up to 3 Armigers, never both, never Warlord or enhanced', () => {
    expect(codes(list([u('big')]))).toEqual([]);
    expect(codes(list([u('arm'), u('arm'), u('arm')]))).toEqual([]);
    expect(codes(list([u('big'), u('big2')]))).toContain('ally-knights');
    expect(codes(list([u('big'), u('arm')]))).toContain('ally-knights');
    expect(codes(list([], { units: [u('cap'), u('big', { isWarlord: true })] }))).toContain('ally-warlord');
  });
});

describe('Daemonic Pact', () => {
  const chaos = faction('CH', [ds('lord', 'CH', ['Heretic Astartes', 'Chaos', 'Character']), ds('mar', 'CH', ['Heretic Astartes', 'Chaos', 'Battleline'])], [det('d1')]);
  const daemons = faction('CD', [
    ds('bl', 'CD', ['Legiones Daemonica', 'Khorne', 'Battleline']),
    ds('beast', 'CD', ['Legiones Daemonica', 'Khorne']),
    ds('beast2', 'CD', ['Legiones Daemonica', 'Khorne']),
  ]);
  const fc = new FactionIndex(chaos, [{ rule: rule('pact'), data: daemons }]);
  const cl = (units: ListUnit[], battleSize: 1000 | 2000 = 2000): ArmyList =>
    ({ ...newList('CH', 'L'), battleSize, detachmentIds: ['d1'], disposition: 'Take and Hold', units: [u('lord', { isWarlord: true }), ...units] });
  it('caps points by battle size and keeps non-Battleline per god at or under Battleline', () => {
    expect(codes(cl([u('bl'), u('beast')]), fc)).toEqual([]);
    expect(codes(cl([u('bl'), u('beast'), u('beast2')]), fc)).toContain('ally-pact-ratio');
    expect(codes(cl([u('bl'), u('beast'), u('bl')], 1000), fc)).toContain('ally-pact-points');
  });
});

describe('chapter detachments', () => {
  const sm = new FactionIndex(faction('SM', [ds('cap', 'SM', ['Imperium', 'Character'])], [det('wolf', 'Space Wolves'), det('open')]));
  it('need their chapter, and picking one with no chapter chosen sets it', () => {
    const base: ArmyList = { ...newList('SM', 'L'), units: [u('cap', { isWarlord: true })] };
    const picked = toggleDetachment(base, sm, 'wolf');
    expect(picked.chapter).toBe('Space Wolves');
    expect(codes(picked, sm)).not.toContain('chapter-detachment');
    expect(codes({ ...picked, chapter: 'Blood Angels' }, sm)).toContain('chapter-detachment');
    expect(toggleDetachment(base, sm, 'open').chapter).toBeNull();
  });
});
