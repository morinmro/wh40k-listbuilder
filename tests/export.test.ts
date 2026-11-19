import { describe, expect, it } from 'vitest';
import type { Datasheet, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { exportListText, loadoutItems, singular } from '../src/export/text.ts';

// Synthetic fixtures only: no Games Workshop data.

function ds(id: string, over: Partial<Datasheet>): Datasheet {
  return {
    id, name: id, factionId: 'X', sourceId: 's', isLegends: false, role: '', slug: id,
    isCharacter: false, isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [], maxModels: null, compositionNotes: [], points: [], wargearCosts: [], options: [], wargearOptions: [],
    weapons: [], abilities: [], keywords: [], leads: [], acceptsLeadersOf: [], joinsAlongside: null, extraLeaders: null,
    enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
    ...over,
  };
}
const pts = (models: number, cost: number) => [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models, maxModels: models, cost }] }] }];

const data: FactionData = {
  formatVersion: 1, id: 'X', name: 'Test Faction', sources: {}, stratagems: [], abilities: {},
  datasheets: [
    ds('boss', { name: 'Boss', isCharacter: true, leads: ['squad'], points: pts(1, 60), loadoutHtml: '<b>This model is equipped with:</b> big sword; 2 pistols.' }),
    ds('aide', { name: 'Aide Team', isSupport: true, leads: ['squad'], points: pts(2, 40), compositions: [[{ line: 1, min: 2, max: 2, name: 'Aides' }]], loadoutHtml: 'Every model is equipped with: zapper.' }),
    ds('squad', {
      name: 'Squad', isBattleline: true, points: pts(5, 80),
      compositions: [[{ line: 1, min: 1, max: 1, name: 'Squad Leader' }, { line: 2, min: 4, max: 4, name: 'Troopers' }]],
      loadoutHtml: 'The Squad Leader is equipped with: pistol; blade. Every Trooper is equipped with: rifle; close combat weapon.',
    }),
    ds('walker', { name: 'Walker', points: pts(1, 90), loadoutHtml: 'This model is equipped with: walker feet; 2 cannons.' }),
  ],
  detachments: [
    { id: 'd1', name: 'First Host', legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions: ['Take and Hold'], rules: [] },
    { id: 'd2', name: 'Second Host', legendHtml: '', type: '', isBoardingActions: false, dp: 2, dpOverrides: [], dispositions: ['Take and Hold'], rules: [] },
  ],
  enhancements: [
    { id: 'e1', name: 'Shiny Thing', cost: 20, detachmentId: 'd1', detachmentName: 'First Host', isUpgrade: false, maxPerArmy: 1, legendHtml: '', descriptionHtml: '', eligibleDatasheetIds: ['boss'], epicHeroExceptionIds: [], grantsLeaderOf: [], weapons: [] },
  ],
};
const f = new FactionIndex(data);
const u = (uid: string, datasheetId: string, models: number, over: Partial<ListUnit> = {}): ListUnit => ({
  uid, datasheetId, pointsLabel: null, models, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...over,
});

describe('exportListText', () => {
  it('matches the official app layout', () => {
    const list: ArmyList = {
      ...newList('X', 'My List', 2000),
      detachmentIds: ['d1', 'd2'],
      disposition: 'Take and Hold',
      units: [
        u('b', 'boss', 1, { attachedToUid: 's', isWarlord: true, enhancementId: 'e1' }),
        u('a', 'aide', 2, { attachedToUid: 's' }),
        u('s', 'squad', 5),
        u('w', 'walker', 1),
      ],
    };
    expect(exportListText(list, f)).toBe([
      'My List',
      'Test Faction',
      'First Host and Second Host (3 Detachment Points)',
      'Take and Hold',
      'Strike Force (2,000 Points)',
      'ATTACHED UNITS',
      'Attached unit 1',
      'Boss 80 Points',
      '• Attached as: Leader (Character)',
      '• Warlord',
      '• 1x Big sword',
      '• 2x Pistol',
      '• Enhancements: Shiny Thing',
      'Aide Team 40 Points',
      '• Attached as: Support',
      '• 2x Aide',
      '◦ 2x Zapper',
      'Squad 80 Points',
      '• Attached as: Bodyguard (Battleline)',
      '• 1x Squad Leader',
      '◦ 1x Blade',
      '◦ 1x Pistol',
      '• 4x Trooper',
      '◦ 4x Close combat weapon',
      '◦ 4x Rifle',
      'OTHER DATASHEETS',
      'Walker 90 Points',
      '• 2x Cannon',
      '• 1x Walker feet',
      'Exported with 40k List Builder',
    ].join('\n'));
  });
});

describe('helpers', () => {
  it('singularises model names', () => {
    expect(['Troopers', 'Guardsmen', 'Bodies', 'Fire Dragon Exarch', 'Psychic Chorus'].map(singular))
      .toEqual(['Trooper', 'Guardsman', 'Body', 'Fire Dragon Exarch', 'Psychic Chorus']);
  });
  it('reads loadout sentences', () => {
    expect(loadoutItems('<b>The Leader is equipped with:</b> a; b. Every model is equipped with: c.')).toEqual([
      { who: 'The Leader', items: ['a', 'b'] },
      { who: 'Every model', items: ['c'] },
    ]);
  });
});
