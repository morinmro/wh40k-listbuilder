import { describe, expect, it } from 'vitest';
import type { Datasheet } from '../src/shared/types.ts';
import { BROWSER_GROUPS, browserGroupOf, sectionOf } from '../src/model/sections.ts';

const ds = (keywords: string[], over: Partial<Datasheet> = {}) =>
  ({ keywords: keywords.map((keyword) => ({ keyword, model: '', isFaction: false })), isCharacter: false, isEpicHero: false, isBattleline: false, ...over }) as Datasheet;

describe('browserGroupOf', () => {
  it('splits Epic Heroes from Characters but keeps official sections for export', () => {
    const hero = ds(['Infantry', 'Character', 'Epic Hero'], { isCharacter: true, isEpicHero: true });
    expect(browserGroupOf(hero)).toBe('Epic Heroes');
    expect(sectionOf(hero)).toBe('Characters');
    expect(browserGroupOf(ds(['Infantry', 'Character'], { isCharacter: true }))).toBe('Characters');
  });
  it('groups other units by unit type, first match wins', () => {
    expect(browserGroupOf(ds(['Vehicle', 'Walker']))).toBe('Walkers');
    expect(browserGroupOf(ds(['Vehicle', 'Aircraft', 'Fly']))).toBe('Aircraft');
    expect(browserGroupOf(ds(['Vehicle', 'Fortification']))).toBe('Fortifications');
    expect(browserGroupOf(ds(['Infantry', 'Grenades']))).toBe('Infantry');
    expect(browserGroupOf(ds(['Swarm']))).toBe('Beasts & Swarms');
    expect(browserGroupOf(ds(['Smoke']))).toBe('Other');
  });
  it('every group a unit can land in is in the display order', () => {
    const kws = ['Fortification', 'Aircraft', 'Walker', 'Vehicle', 'Monster', 'Mounted', 'Beast', 'Swarm', 'Infantry', 'Smoke', 'Dedicated Transport'];
    const groups = [
      ...kws.map((k) => browserGroupOf(ds([k]))),
      browserGroupOf(ds([], { isCharacter: true })),
      browserGroupOf(ds([], { isCharacter: true, isEpicHero: true })),
      browserGroupOf(ds([], { isBattleline: true })),
    ];
    for (const g of groups) expect(BROWSER_GROUPS as readonly string[]).toContain(g);
  });
  it('leaves Battleline and Dedicated Transports as they are', () => {
    expect(browserGroupOf(ds(['Infantry', 'Battleline'], { isBattleline: true }))).toBe('Battleline');
    expect(browserGroupOf(ds(['Vehicle', 'Transport', 'Dedicated Transport']))).toBe('Dedicated Transports');
  });
});
