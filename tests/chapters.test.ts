import { describe, expect, it } from 'vitest';
import type { Datasheet, Detachment, FactionData } from '../src/shared/types.ts';
import { FactionIndex } from '../src/model/faction.ts';
import { newList, type ArmyList, type ListUnit } from '../src/model/list.ts';
import { validateList } from '../src/model/validate.ts';
import { toggleDetachment } from '../src/model/edit.ts';
import { chapterAllies, detachmentChapter } from '../src/model/chapters.ts';

// Synthetic fixtures only: made-up chapters and units, no Games Workshop data.

const kw = (keyword: string, isFaction = false) => ({ keyword, model: '', isFaction });
function ds(id: string, name: string, cost: number, keywords: ReturnType<typeof kw>[]): Datasheet {
  return {
    id, name, factionId: 'SM', sourceId: 's', isLegends: false, role: '', slug: id,
    isCharacter: keywords.some((k) => k.keyword === 'Character'), isEpicHero: false, isBattleline: false, isSupport: false, mustBeWarlord: false,
    loadoutHtml: '', transportHtml: '', leaderHeadHtml: '', leaderFooterHtml: '', damaged: null, models: [],
    compositions: [[{ line: 1, min: 1, max: 1, name }]], maxModels: null, compositionNotes: [],
    points: [{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [{ models: 1, maxModels: 1, cost }] }] }],
    wargearCosts: [], options: [], wargearOptions: [], weapons: [], abilities: [], keywords, leads: [], acceptsLeadersOf: [],
    joinsAlongside: null, extraLeaders: null, enhancementIds: [], detachmentAbilityIds: [], stratagemIds: [],
  };
}
const RULE =
  '<b>WATCHER ALLIES</b> You can include Watchers units in your army, even though they do not have the same Chapter faction keyword as other units in your army. ' +
  'The combined points value of such units cannot exceed 500 points. When mustering your army, you cannot select a <span>WATCHERS</span> model to be your <span>WARLORD</span>.';
const det = (id: string, name: string, chapter: string | null, rule = ''): Detachment => ({
  id, name, legendHtml: '', type: '', isBoardingActions: false, dp: 1, dpOverrides: [], dispositions: ['Hold'], chapter,
  rules: rule ? [{ id: `${id}r`, name: 'Rule', legendHtml: '', descriptionHtml: rule }] : [],
});
const astartes = kw('Adeptus Astartes', true);
const data: FactionData = {
  formatVersion: 1, id: 'SM', name: 'Marines', sources: {}, stratagems: [], abilities: {}, enhancements: [],
  datasheets: [
    ds('cap', 'Blue Captain', 100, [astartes, kw('Azure Guard', true), kw('Character')]),
    ds('wat', 'Watch Squad', 300, [astartes, kw('Watchers', true)]),
    ds('wch', 'Watch Captain', 100, [astartes, kw('Watchers', true), kw('Character')]),
  ],
  detachments: [det('sup', 'Watch Support', 'Watchers', RULE), det('own', 'Watch Fleet', 'Watchers'), det('gen', 'Battle Line', null)],
};
const f = new FactionIndex(data);
let n = 0;
const unit = (datasheetId: string, extra: Partial<ListUnit> = {}): ListUnit => ({
  uid: `u${++n}`, datasheetId, pointsLabel: null, models: 1, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {}, ...extra,
});
const list = (units: ListUnit[], detachmentIds: string[], chapter: string | null = 'Azure Guard'): ArmyList =>
  ({ ...newList('SM', 'L'), units, detachmentIds, chapter, disposition: 'Hold' });
const codes = (l: ArmyList) => validateList(l, f).filter((i) => i.severity === 'error').map((i) => i.code);

describe('detachments that add another chapter’s units', () => {
  it('reads the rule, and treats the detachment as open to any chapter', () => {
    expect(chapterAllies(f.detachments.get('sup')!, f.chapters)).toEqual({ detachment: 'Watch Support', chapter: 'Watchers', maxPoints: 500, noWarlord: 'WATCHERS' });
    expect(detachmentChapter(f.detachments.get('sup')!, f.chapters)).toBeNull();
    expect(detachmentChapter(f.detachments.get('own')!, f.chapters)).toBe('Watchers');
  });

  it('allows the other chapter’s units with that detachment only', () => {
    const units = [unit('cap', { isWarlord: true }), unit('wat')];
    expect(codes(list(units, ['sup']))).toEqual([]);
    expect(codes(list(units, ['gen']))).toEqual(['wrong-chapter']);
    expect(codes(list(units, ['own']))).toEqual(['chapter-detachment', 'wrong-chapter']);
    // No chapter chosen: the allies don't count as mixing chapters.
    expect(codes(list(units, ['sup'], null))).toEqual([]);
  });

  it('limits their points and keeps them from being Warlord', () => {
    expect(codes(list([unit('cap', { isWarlord: true }), unit('wat'), unit('wat')], ['sup']))).toEqual(['chapter-allies-points']);
    expect(codes(list([unit('cap'), unit('wch', { isWarlord: true })], ['sup']))).toEqual(['chapter-allies-warlord']);
  });

  it('doesn’t set the army’s chapter when the detachment is picked', () => {
    expect(toggleDetachment(list([], [], null), f, 'sup').chapter).toBeNull();
    expect(toggleDetachment(list([], [], null), f, 'own').chapter).toBe('Watchers');
  });
});
