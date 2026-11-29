import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, Enhancement, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { validateList } from '../src/model/validate.ts';
import { allyRulesFor, parseDetachmentRules } from '../src/model/detachmentRules.ts';

// Synthetic fixtures only: made-up factions, units and rules text in the data's shapes.

const kw = (keyword: string, isFaction = false) => ({ keyword, model: '', isFaction });
function ds(id: string, name: string, cost: number, keywords: ReturnType<typeof kw>[], over: Partial<Datasheet> = {}): Datasheet {
  return {
    id, name, factionId: 'HV', sourceId: 'own', isLegends: false, role: '', slug: id,
    isCharacter: keywords.some((k) => k.keyword === 'Character'), isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [[{ line: 1, min: 1, max: 1, name }]], maxModels: null, compositionNotes: [],
    points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost }] }] }],
    wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [], keywords, leads: [], acceptsLeadersOf: [],
    joinsAlongside: null, extraLeaders: null, enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
const det = (id: string, name: string, text: string): Detachment => ({
  id, name, legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions: ['Hold'],
  rules: [{ id: `${id}r`, name: 'Rule', legendHtml: '', descriptionHtml: text }],
});
const HV = kw('Hive Vanguard', true);
const ab = (descriptionHtml: string) => ({ line: 1, abilityId: '', name: 'Limit', descriptionHtml, type: 'Datasheet', parameter: '', model: '' });
const data: FactionData = {
  formatVersion: 1, id: 'HV', name: 'Hive Vanguard', stratagems: [], abilities: {},
  sources: { own: { id: 'own', name: 'Hive Vanguard', type: 'App', edition: '11', version: '1', errataDate: '', isLegends: false }, other: { id: 'other', name: 'Swarm Lords', type: 'App', edition: '11', version: '1', errataDate: '', isLegends: false } },
  datasheets: [
    ds('boss', 'Hive Boss', 100, [HV, kw('Character')]),
    ds('grunt', 'Grunts', 100, [HV, kw('Infantry')]),
    ds('jester', 'Grin Jester', 50, [HV, kw('Troupe'), kw('Character')], { abilities: [ab('Unless otherwise stated, you cannot include more than one of this model in your army.')] }),
    ds('elder', 'Hive Elder', 80, [HV, kw('Elder'), kw('Character')], { abilities: [ab('You cannot include more than one ELDER model in your army.')] }),
    ds('elder2', 'Winged Elder', 90, [HV, kw('Elder'), kw('Character')]),
    ds('mime', 'Silent Mime', 50, [kw('Troupe', true), kw('Character')], { abilities: [{ line: 1, abilityId: '', name: 'Lone', descriptionHtml: 'This model cannot be your WARLORD .', type: 'Datasheet', parameter: '', model: '' }] }),
    ds('troupelead', 'Troupe Lead', 60, [kw('Troupe', true), kw('Character')]),
    // Two units from another book, brought in by "Swarm Pact"; one is excluded by keyword.
    ds('drone', 'Swarm Drones', 300, [HV, kw('Swarm', true), kw('Fly')], { sourceId: 'other' }),
    ds('flyer', 'Swarm Flyer', 200, [HV, kw('Swarm', true), kw('Aircraft')], { sourceId: 'other' }),
    ds('queen', 'Swarm Queen', 250, [HV, kw('Swarm', true), kw('Character')], { sourceId: 'other' }),
  ],
  detachments: [
    det('pact', 'Swarm Pact',
      'You can include SWARM units in your army, even though they do not have the HIVE VANGUARD Faction keyword. ' +
      'The combined points cost of such units you can include in your army is: Incursion: Up to 250 pts Strike Force: Up to 500 pts Onslaught: Up to 750 pts ' +
      'A HIVE VANGUARD model must be your WARLORD. You cannot include units with any of the following keywords in your army using this rule: AIRCRAFT ; EPIC HERO.'),
    det('circus', 'Grand Circus',
      'You can include up to three of each of the following models in your army: Grin Jester, Troupe Lead. ' +
      'When mustering your army, you can select a friendly TROUPE CHARACTER model to be your WARLORD.'),
    det('plain', 'Plain Muster', 'Nothing special.'),
  ],
  enhancements: [
    { id: 'e1', name: 'Hive Crown', cost: 10, detachmentId: 'plain', detachmentName: 'Plain Muster', isUpgrade: false, maxPerArmy: 1, legendHtml: '', descriptionHtml: '', eligibleDatasheetIds: ['boss'], epicHeroExceptionIds: [], grantsLeaderOf: [], weapons: [] } as Enhancement,
  ],
};
const f = new FactionIndex(data);
let n = 0;
const unit = (datasheetId: string, extra: Partial<ListUnit> = {}): ListUnit => ({
  uid: `u${++n}`, datasheetId, pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...extra,
});
const list = (units: ListUnit[], detachmentIds: string[], battleSize: 1000 | 2000 = 2000): ArmyList =>
  ({ ...newList('HV', 'L', battleSize), units, detachmentIds, disposition: 'Hold' });
const codes = (l: ArmyList) => validateList(l, f).filter((i) => i.severity === 'error').map((i) => i.code).sort();

describe('reading detachment list-building rules', () => {
  it('reads allies with caps, Warlord bans and exclusions; copy limits; Warlord permissions', () => {
    const pact = parseDetachmentRules(f.detachments.get('pact')!);
    expect(pact.allies).toHaveLength(1);
    expect(pact.allies[0]).toMatchObject({ label: 'SWARM', exceptKeyword: 'hive vanguard', excluded: ['aircraft', 'epic hero'], maxPoints: { 1000: 250, 2000: 500, 3000: 750 }, noWarlord: true });
    const circus = parseDetachmentRules(f.detachments.get('circus')!);
    expect(circus.copyLimits).toEqual([{ detachment: f.detachments.get('circus'), names: ['grin jester', 'troupe lead'], max: 3 }]);
    expect(circus.warlordGrants.map((g) => g.keyword)).toEqual(['troupe']);
  });

  it('treats units from another book as allies even when they carry the army keyword', () => {
    expect(allyRulesFor(f, f.datasheets.get('drone')!).map((a) => a.detachment.id)).toEqual(['pact']);
    expect(allyRulesFor(f, f.datasheets.get('grunt')!)).toEqual([]);
  });
});

describe('checking lists', () => {
  const boss = () => unit('boss', { isWarlord: true });

  it('needs the detachment for its allies, and applies its points cap by battle size', () => {
    expect(codes(list([boss(), unit('drone')], ['plain']))).toEqual(['detachment-ally']);
    expect(codes(list([boss(), unit('drone')], ['pact']))).toEqual([]);
    expect(codes(list([boss(), unit('drone'), unit('queen')], ['pact']))).toEqual(['detachment-ally-points']);
    expect(codes(list([boss(), unit('drone')], ['pact'], 1000))).toEqual(['detachment-ally-points']);
  });

  it('excludes listed keywords and keeps allies from being Warlord', () => {
    expect(codes(list([boss(), unit('flyer')], ['pact']))).toEqual(['detachment-ally-excluded']);
    expect(codes(list([unit('queen', { isWarlord: true })], ['pact']))).toEqual(['detachment-ally-warlord']);
  });

  it('raises copy limits for named models', () => {
    const jesters = [1, 2, 3, 4].map(() => unit('jester'));
    // Its datasheet allows one; the detachment allows three.
    expect(codes(list([boss(), ...jesters.slice(0, 2)], ['plain']))).toEqual(['too-many-copies']);
    expect(codes(list([boss(), ...jesters.slice(0, 3)], ['circus']))).toEqual([]);
    expect(codes(list([boss(), ...jesters], ['circus']))).toEqual(['too-many-copies']);
  });

  it('counts units under a shared datasheet limit together', () => {
    expect(codes(list([boss(), unit('elder')], ['plain']))).toEqual([]);
    expect(codes(list([boss(), unit('elder'), unit('elder2')], ['plain']))).toEqual(['unit-limit']);
  });

  it('needs the army Faction keyword for the Warlord, unless a detachment allows it', () => {
    expect(codes(list([unit('troupelead', { isWarlord: true })], ['plain']))).toEqual(['warlord-faction']);
    expect(codes(list([unit('troupelead', { isWarlord: true })], ['circus']))).toEqual([]);
    // "cannot be your Warlord" wins.
    expect(codes(list([unit('mime', { isWarlord: true })], ['circus']))).toEqual(['cannot-be-warlord']);
  });
});
