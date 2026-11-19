import { describe, expect, it } from 'vitest';
import { newList, type ListUnit } from '../src/model/list.ts';
import { duplicateUnit, removeUnit } from '../src/model/edit.ts';

const unit = (uid: string, over: Partial<ListUnit> = {}): ListUnit => ({
  uid, datasheetId: 'squad', pointsLabel: null, models: 10, compositionIndex: 1, enhancementId: null,
  attachedToUid: null, isWarlord: false, wargear: {}, ...over,
});

describe('duplicateUnit', () => {
  it('copies size, composition and wargear but not enhancement, Warlord or attachment', () => {
    const src = unit('a', { wargear: { 3: [0, 2] }, enhancementId: 'e1', isWarlord: true, attachedToUid: 'b' });
    const list = { ...newList('X', 'L'), units: [src, unit('b')] };
    const { list: next, uid } = duplicateUnit(list, 'a', 'copy');
    expect(uid).toBe('copy');
    expect(next.units.map((u) => u.uid)).toEqual(['a', 'copy', 'b']);
    const copy = next.units[1]!;
    expect(copy).toMatchObject({ datasheetId: 'squad', models: 10, compositionIndex: 1, wargear: { 3: [0, 2] } });
    expect(copy).toMatchObject({ enhancementId: null, isWarlord: false, attachedToUid: null });
    // The copy's wargear is its own: editing it doesn't change the original.
    copy.wargear[3]![1] = 5;
    expect(src.wargear[3]![1]).toBe(2);
  });
});

describe('removeUnit', () => {
  it('detaches leaders from a removed bodyguard', () => {
    const list = { ...newList('X', 'L'), units: [unit('lead', { attachedToUid: 'body' }), unit('body')] };
    expect(removeUnit(list, 'body').units).toEqual([unit('lead')]);
  });
});
