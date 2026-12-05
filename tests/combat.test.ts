import { describe, expect, it } from 'vitest';
import {
  diceMean,
  capModifier,
  diceText,
  weaponConfig,
  parseAbilities,
  parseDice,
  simulate,
  situation,
  type ModelGroup,
  type Situation,
  type Target,
  type Weapon,
} from '../src/combat/engine.ts';

// Monte-Carlo noise with 40k trials is ~1%, so tolerances are a few percent.
const N = 40000;

function weapon(o: { a?: string; skill?: number; s?: number; ap?: number; d?: string; abil?: string; count?: number; kind?: string; rng?: number } = {}): Weapon {
  return {
    name: 'test gun',
    kind: o.kind ?? 'Ranged',
    range: o.rng ?? 24,
    attacks: parseDice(o.a ?? '6'),
    skill: o.skill ?? 3,
    strength: o.s ?? 4,
    ap: o.ap ?? 0,
    damage: parseDice(o.d ?? '1'),
    abilities: parseAbilities(o.abil ?? ''),
    count: o.count ?? 1,
  };
}

function target(o: { n?: number; t?: number; w?: number; sv?: number; inv?: number | null; fnp?: number | null; kws?: string[] } = {}): Target {
  const g: ModelGroup = { name: 'dummy', count: o.n ?? 20, toughness: o.t ?? 4, wounds: o.w ?? 1, save: o.sv ?? 4, invuln: o.inv ?? null, fnp: o.fnp ?? null, isCharacter: false, isBodyguard: true };
  return { name: 'dummies', groups: [g], keywords: new Set(o.kws ?? ['infantry']) };
}

function close(actual: number, expected: number, tol = 0.03) {
  expect(Math.abs(actual - expected), `${actual.toFixed(4)} != ${expected.toFixed(4)}`).toBeLessThanOrEqual(Math.max(tol * Math.abs(expected), 0.02));
}

const run = (w: Weapon, t: Target, sit: Partial<Situation> = {}, trials = N) => simulate([w], t, situation(sit), { trials });
const pw = (w: Weapon, t: Target, sit: Partial<Situation> = {}) => run(w, t, sit).perWeapon[0]!;

describe('combat engine', () => {
  it('parses dice', () => {
    expect(diceMean(parseDice('D6+3'))).toBe(6.5);
    expect(diceMean(parseDice('2D6'))).toBe(7);
    expect(diceMean(parseDice('3'))).toBe(3);
    expect(diceText(parseDice('D3+1'))).toBe('D3+1');
  });

  it('runs the basic sequence', () => {
    // 6 attacks, 3+ to hit, S4 v T4 (4+), Sv4+ AP0 -> 6 * 4/6 * 1/2 * 1/2 = 1.0
    const r = run(weapon(), target());
    close(r.perWeapon[0]!.hits, 4);
    close(r.meanKilled, 1);
  });

  it('uses the wound table', () => {
    for (const [s, t, p] of [[10, 5, 5 / 6], [6, 5, 4 / 6], [5, 5, 3 / 6], [4, 5, 2 / 6], [4, 8, 1 / 6], [3, 7, 1 / 6]] as const)
      close(pw(weapon({ abil: 'torrent', s }), target({ t })).wounds, 6 * p);
  });

  it('applies AP and invulnerable saves', () => {
    close(pw(weapon({ abil: 'torrent', s: 8, ap: -2 }), target({ sv: 3, inv: 4 })).unsaved, 6 * (5 / 6) * (1 / 2));
    close(pw(weapon({ abil: 'torrent', s: 8, ap: -4 }), target({ sv: 3 })).unsaved, 6 * (5 / 6));
  });

  it('worsens BS in cover unless the weapon ignores cover', () => {
    close(pw(weapon({ skill: 3 }), target(), { cover: true }).hits, 6 * (3 / 6));
    close(pw(weapon({ skill: 3, abil: 'ignores cover' }), target(), { cover: true }).hits, 6 * (4 / 6));
  });

  it('applies Heavy only when stationary', () => {
    close(pw(weapon({ skill: 4, abil: 'heavy' }), target(), { stationary: true }).hits, 6 * (4 / 6));
    close(pw(weapon({ skill: 4, abil: 'heavy' }), target()).hits, 6 * (3 / 6));
  });

  it('always hits on an unmodified 6', () => {
    close(pw(weapon({ skill: 6 }), target(), { cover: true }).hits, 1);
  });

  it('re-rolls', () => {
    close(pw(weapon({ skill: 4 }), target(), { rerollHits: 'ones' }).hits, 6 * (7 / 12));
    close(pw(weapon({ abil: 'torrent, twin-linked' }), target()).wounds, 6 * (3 / 4));
  });

  it('applies Sustained and Lethal Hits', () => {
    close(pw(weapon({ skill: 4, abil: 'sustained hits 1' }), target()).hits, 4);
    close(pw(weapon({ skill: 4, abil: 'lethal hits' }), target()).wounds, 2);
  });

  it('respects ability conditions', () => {
    close(pw(weapon({ skill: 4, abil: 'lethal hits: non-monster/vehicle' }), target({ kws: ['vehicle'] })).wounds, 6 * (3 / 6) * (1 / 2));
  });

  it('applies Anti and Devastating Wounds', () => {
    const r = run(weapon({ abil: 'torrent, anti-infantry 4+, devastating wounds', s: 3 }), target({ t: 6 }));
    close(r.perWeapon[0]!.critWounds, 3);
    close(r.meanKilled, 3);
  });

  it('kills at most one model per devastating wound', () => {
    const r = run(weapon({ a: '6', abil: 'torrent, devastating wounds', s: 3, d: '3' }), target({ n: 10, t: 6, w: 2, sv: 2 }));
    close(r.meanKilled, 1);
  });

  it('applies damage modifiers to Devastating Wounds, never below 1', () => {
    // S3 vs T6 wounds on 6+, all critical: 6 torrent attacks average 1 devastating wound.
    const dev = (d: string, damageMod: number) =>
      run(weapon({ a: '6', abil: 'torrent, devastating wounds', s: 3, d }), target({ n: 10, t: 6, w: 2, sv: 2 }), { damageMod }).perWeapon[0]!;
    close(dev('2', -1).mortal, 1); // 2 - 1 = 1 per wound
    close(dev('1', -1).mortal, 1); // never below 1
    close(dev('2', 1).mortal, 3);
  });

  it("doesn't spill damage between models", () => {
    const r = run(weapon({ abil: 'torrent', s: 12, ap: -3, d: 'D6+1' }), target({ n: 20, t: 5, w: 2, sv: 3 }));
    close(r.meanKilled, 6 * (5 / 6) * (5 / 6));
  });

  it('allocates to the wounded model first', () => {
    const r = run(weapon({ a: '4', abil: 'torrent', s: 8, d: '1' }), target({ n: 10, t: 4, w: 2, sv: 7 }), {}, 2000);
    const p = 5 / 6;
    const comb = (n: number, k: number) => [...Array(k).keys()].reduce((s, i) => (s * (n - i)) / (i + 1), 1);
    let exp = 0;
    for (let k = 0; k <= 4; k++) exp += comb(4, k) * p ** k * (1 - p) ** (4 - k) * Math.floor(k / 2);
    close(r.meanKilled, exp, 0.05);
  });

  it('applies Feel No Pain', () => {
    close(pw(weapon({ abil: 'torrent', s: 8, d: '1' }), target({ sv: 7, fnp: 5 })).damage, 6 * (5 / 6) * (4 / 6));
  });

  it('applies Blast, Rapid Fire and Melta', () => {
    const t20 = target({ n: 20 });
    close(pw(weapon({ a: 'D6+3', abil: 'blast' }), t20).attacks, 6.5 + 4);
    close(pw(weapon({ a: '2', abil: 'rapid fire 1' }), t20, { halfRange: true }).attacks, 3);
    close(pw(weapon({ a: '2', abil: 'rapid fire 1' }), t20).attacks, 2);
    const big: Target = { name: 'tank', groups: [{ name: 'tank', count: 1, toughness: 4, wounds: 100, save: 7, invuln: null, fnp: null, isCharacter: false, isBodyguard: true }], keywords: new Set(['vehicle']) };
    close(pw(weapon({ a: '1', abil: 'torrent, melta 2', s: 9, d: 'D6' }), big, { halfRange: true }).damage, (5 / 6) * 5.5);
  });

  it('applies Indirect Fire', () => {
    close(pw(weapon({ skill: 3, abil: 'indirect fire' }), target(), { indirect: true }).hits, 1);
    close(pw(weapon({ skill: 3, abil: 'indirect fire' }), target(), { indirect: true, stationary: true }).hits, 3);
  });

  it('sets half range per weapon from the distance', () => {
    close(simulate([weapon({ a: '2', abil: 'rapid fire 1', rng: 24 })], target(), situation({ distance: 10 }), { trials: 2000 }).perWeapon[0]!.attacks, 3);
    close(simulate([weapon({ a: '2', abil: 'rapid fire 1', rng: 18 })], target(), situation({ distance: 10 }), { trials: 2000 }).perWeapon[0]!.attacks, 2);
  });

  it('applies attack and strength modifiers', () => {
    const r = pw(weapon({ a: '3', abil: 'torrent', s: 4 }), target({ t: 5 }), { attacksMod: 3, strengthMod: 2 });
    close(r.attacks, 6);
    close(r.wounds, 6 * (4 / 6));
  });

  it('repeats results for the same seed', () => {
    const a = run(weapon(), target(), {}, 500);
    const b = run(weapon(), target(), {}, 500);
    expect(a).toEqual(b);
  });
});

describe('wounds-lost percentiles', () => {
  it('reports the wounds-lost distribution and its percentiles', async () => {
    const { percentile } = await import('../src/combat/engine.ts');
    expect(percentile([0.1, 0.2, 0.3, 0.4], 0.25)).toBe(1);
    expect(percentile([0.1, 0.2, 0.3, 0.4], 0.5)).toBe(2);
    expect(percentile([0.1, 0.2, 0.3, 0.4], 0.75)).toBe(3);
    // 6 auto-hitting S8 attacks vs Sv7+ W1: wounds lost ~ Binomial(6, 5/6), median 5
    const r = run(weapon({ abil: 'torrent', s: 8 }), target({ sv: 7 }), {}, 20000);
    const total = r.woundsLostDist.reduce((s, x) => s + x, 0);
    close(total, 1);
    expect(percentile(r.woundsLostDist, 0.5)).toBe(5);
    expect(percentile(r.woundsLostDist, 0.25)).toBe(4);
    expect(percentile(r.woundsLostDist, 0.75)).toBe(6);
  });
});

describe('modifier caps', () => {
  const cfg = (w: Weapon, sit: Partial<Situation>) => weaponConfig(w, target({ t: 4 }), situation(sit));
  it('caps the Hit roll modifier at +1 / -1 after adding everything up', () => {
    const heavy = weapon({ skill: 4, abil: 'heavy' });
    // Heavy (+1) and +1 more is still +1: hits on 3+.
    expect(cfg(heavy, { stationary: true, hitMod: 1 }).hitTable.slice(1)).toEqual([0, 0, 1, 1, 1, 2]);
    expect(cfg(weapon({ skill: 4 }), { hitMod: -3 }).hitTable.slice(1)).toEqual([0, 0, 0, 0, 1, 2]);
    // +1 and -1 cancel out.
    expect(cfg(heavy, { stationary: true, hitMod: -1 }).hitTable.slice(1)).toEqual([0, 0, 0, 1, 1, 2]);
  });
  it('caps the Wound roll modifier the same way', () => {
    const lance = weapon({ s: 4, abil: 'lance' });
    // S4 vs T4 wounds on 4+; Lance on the charge (+1) and +1 more is still +1: 3+.
    expect(cfg(lance, { charged: true, woundMod: 1 }).woundTable.slice(1)).toEqual([0, 0, 1, 1, 1, 2]);
    expect(cfg(weapon({ s: 4 }), { woundMod: -2 }).woundTable.slice(1)).toEqual([0, 0, 0, 0, 1, 2]);
    expect(capModifier(2)).toBe(1);
  });
});

describe('BS/WS modifiers', () => {
  const hits = (sit: Partial<Situation>) => weaponConfig(weapon({ skill: 4 }), target(), situation(sit)).hitTable.slice(1);
  it('apply alongside a Hit roll modifier, outside its cap', () => {
    expect(hits({ skillMod: 1 })).toEqual([0, 0, 1, 1, 1, 2]); // BS 3+
    // BS 3+ and +1 to hit: hits on 2+.
    expect(hits({ skillMod: 1, hitMod: 1 })).toEqual([0, 1, 1, 1, 1, 2]);
    // +2 to hit is capped at +1, the BS change still counts.
    expect(hits({ skillMod: 1, hitMod: 2 })).toEqual([0, 1, 1, 1, 1, 2]);
    expect(hits({ skillMod: -1, hitMod: -1 })).toEqual([0, 0, 0, 0, 0, 2]);
  });
});
