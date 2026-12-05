/**
 * Monte-Carlo attack simulator: one attacking unit's weapons against one target unit.
 *
 * Follows the attack sequence (hit, wound, save, damage) with the common weapon
 * abilities: Torrent, Blast, Cleave, Rapid Fire, Melta, Heavy, Ignores Cover,
 * Indirect Fire, Lance, Twin-linked, Sustained Hits, Lethal Hits, Anti-X and
 * Devastating Wounds. Unit abilities, stratagems and auras aren't read; the
 * situation's modifiers stand in for them.
 */

// ------------------------------------------------------------------ dice

export interface Dice {
  n: number;
  sides: number;
  bonus: number;
}

export function parseDice(expr: string | number): Dice {
  const s = String(expr).trim().toUpperCase().replace(/\s+/g, '');
  if (s === '' || s === '-' || s === 'N/A') return { n: 0, sides: 6, bonus: 0 };
  let m = /^(\d*)D(\d+)(?:\+(\d+))?$/.exec(s);
  if (m) return { n: Number(m[1] || 1), sides: Number(m[2]), bonus: Number(m[3] || 0) };
  m = /^-?\d+$/.exec(s);
  if (m) return { n: 0, sides: 6, bonus: Number(s) };
  throw new Error(`Cannot parse dice expression '${expr}'`);
}

export const diceMean = (d: Dice) => (d.n * (d.sides + 1)) / 2 + d.bonus;

export function diceText(d: Dice): string {
  if (!d.n) return String(d.bonus);
  return `${d.n > 1 ? d.n : ''}D${d.sides}` + (d.bonus ? `+${d.bonus}` : '');
}

/** Small, fast seeded generator (mulberry32) so results repeat for the same inputs. */
export type Rng = () => number;
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const die = (rng: Rng, sides = 6) => 1 + Math.floor(rng() * sides);

export function rollDice(d: Dice, rng: Rng): number {
  let t = d.bonus;
  for (let i = 0; i < d.n; i++) t += die(rng, d.sides);
  return t;
}

// ------------------------------------------------------------------ weapon abilities

export interface Ability {
  /** e.g. "sustained hits", "anti", "blast" */
  name: string;
  /** e.g. "1", "D3", "4+" */
  value: string;
  /** For anti-X. */
  antiKeyword: string;
  /** e.g. "non-monster/vehicle": the ability only applies against matching targets. */
  condition: string;
}

/** 'monster/vehicle' -> has any; 'non-monster/vehicle' -> has none. */
export function keywordMatch(spec: string, keywords: Set<string>): boolean {
  let s = spec.trim().toLowerCase();
  const negate = s.startsWith('non-');
  if (negate) s = s.slice(4);
  const hit = s.split('/').some((k) => keywords.has(k.trim()));
  return negate ? !hit : hit;
}

const VALUE_ABILITIES = new Set(['sustained hits', 'rapid fire', 'melta', 'blast', 'cleave']);

export function parseAbilities(text: string): Ability[] {
  const out: Ability[] = [];
  for (const raw of (text || '').split(/,\s*/)) {
    let t = raw.trim().toLowerCase().replace(/[‑–]/g, '-');
    if (!t) continue;
    let cond = '';
    const colon = t.indexOf(':');
    if (colon >= 0) {
      cond = t.slice(colon + 1).trim();
      t = t.slice(0, colon).trim();
    }
    let m = /^anti-(.+?)\s+(\d)\+$/.exec(t);
    if (m) {
      out.push({ name: 'anti', value: `${m[2]}+`, antiKeyword: m[1]!, condition: cond });
      continue;
    }
    m = /^([a-z' -]+?)\s+(d?\d+(?:\+\d+)?\+?)$/.exec(t);
    if (m && VALUE_ABILITIES.has(m[1]!)) out.push({ name: m[1]!, value: m[2]!, antiKeyword: '', condition: cond });
    else out.push({ name: t, value: '', antiKeyword: '', condition: cond });
  }
  return out;
}

export function abilityText(a: Ability): string {
  const base = a.name === 'anti' ? `anti-${a.antiKeyword} ${a.value}` : `${a.name} ${a.value}`.trim();
  return base.toUpperCase() + (a.condition ? `: ${a.condition.toUpperCase()}` : '');
}

// ------------------------------------------------------------------ profiles

export interface Weapon {
  name: string;
  kind: 'Ranged' | 'Melee' | string;
  /** Inches; null for melee. */
  range: number | null;
  attacks: Dice;
  /** BS/WS; null when there's no roll (e.g. torrent "N/A"). */
  skill: number | null;
  strength: number;
  ap: number;
  damage: Dice;
  abilities: Ability[];
  /** How many models fire it. */
  count: number;
}

export function weaponHas(w: Weapon, name: string, kw: Set<string>): Ability | null {
  for (const a of w.abilities) if (a.name === name && (!a.condition || keywordMatch(a.condition, kw))) return a;
  return null;
}

export function antiThreshold(w: Weapon, kw: Set<string>): number {
  let best = 7;
  for (const a of w.abilities)
    if (a.name === 'anti' && keywordMatch(a.antiKeyword, kw) && (!a.condition || keywordMatch(a.condition, kw)))
      best = Math.min(best, parseInt(a.value, 10));
  return best;
}

export interface ModelGroup {
  name: string;
  count: number;
  toughness: number;
  wounds: number;
  save: number;
  invuln: number | null;
  fnp: number | null;
  isCharacter: boolean;
  /** False for an attached Leader's models (they don't set the unit's Toughness). */
  isBodyguard: boolean;
}

export interface Target {
  name: string;
  groups: ModelGroup[];
  /** Lower-case keywords. */
  keywords: Set<string>;
}

export const targetModels = (t: Target) => t.groups.reduce((s, g) => s + g.count, 0);

/** An attached unit uses the highest Toughness among its bodyguard models. */
export function targetToughness(t: Target): number {
  const body = t.groups.filter((g) => g.isBodyguard).map((g) => g.toughness);
  return Math.max(...(body.length ? body : t.groups.map((g) => g.toughness)));
}

// ------------------------------------------------------------------ situation

export type Reroll = 'none' | 'ones' | 'failed';

export interface Situation {
  phase: 'shooting' | 'fight';
  /** Target within half range for every weapon. */
  halfRange: boolean;
  /** Distance in inches: sets half range per weapon. */
  distance: number | null;
  /** Remained stationary (Heavy; Indirect Fire 1-3). */
  stationary: boolean;
  /** Charged this turn (Lance). */
  charged: boolean;
  /** Target has the benefit of cover (worsens BS by 1). */
  cover: boolean;
  /** Shooting with Indirect Fire at a target that isn't visible. */
  indirect: boolean;
  /** Modifier to the Hit roll (capped at +1 / -1 with the others). */
  hitMod: number;
  woundMod: number;
  /**
   * Change to the BS/WS characteristic, separate from Hit roll modifiers so both apply:
   * +1 improves it (4+ becomes 3+).
   */
  skillMod: number;
  /** Modifier to the target's save rolls. */
  saveMod: number;
  /** Change to AP (-1 turns AP-1 into AP-2). */
  apMod: number;
  /** Change to Damage per attack (e.g. -1 damage reduction). */
  damageMod: number;
  strengthMod: number;
  /** Change to A per weapon per model. */
  attacksMod: number;
  rerollHits: Reroll;
  rerollWounds: Reroll;
  critHitOn: number;
  /** Grant abilities to every weapon. */
  lethalHits: boolean;
  sustainedHits: number;
  devastatingWounds: boolean;
}

export const DEFAULT_SITUATION: Situation = {
  phase: 'shooting',
  halfRange: false,
  distance: null,
  stationary: false,
  charged: false,
  cover: false,
  indirect: false,
  hitMod: 0,
  woundMod: 0,
  skillMod: 0,
  saveMod: 0,
  apMod: 0,
  damageMod: 0,
  strengthMod: 0,
  attacksMod: 0,
  rerollHits: 'none',
  rerollWounds: 'none',
  critHitOn: 6,
  lethalHits: false,
  sustainedHits: 0,
  devastatingWounds: false,
};

export const situation = (patch: Partial<Situation> = {}): Situation => ({ ...DEFAULT_SITUATION, ...patch });

// ------------------------------------------------------------------ target state

/**
 * The target during one simulated attack. Damage goes to an already-wounded model
 * first, so each group has at most one wounded model: track models at full wounds
 * plus the wounded model's remaining wounds (0 = none).
 */
class UnitState {
  full: number[];
  wounded: number[];
  killed = 0;
  constructor(readonly groups: ModelGroup[]) {
    this.full = groups.map((g) => g.count);
    this.wounded = groups.map(() => 0);
  }

  /** Allocation order: wounded non-Character, other non-Characters in order, then Characters (wounded first). */
  current(): number | null {
    let firstChar: number | null = null;
    let firstCharWounded: number | null = null;
    this.groups.forEach((g, i) => {
      if (g.isCharacter && this.wounded[i] && firstCharWounded === null) firstCharWounded = i;
    });
    for (let i = 0; i < this.groups.length; i++) if (!this.groups[i]!.isCharacter && this.wounded[i]) return i;
    for (let i = 0; i < this.groups.length; i++) {
      const g = this.groups[i]!;
      if (!g.isCharacter && this.full[i]) return i;
      if (g.isCharacter && firstChar === null && (this.full[i] || this.wounded[i])) firstChar = i;
    }
    return firstCharWounded ?? firstChar;
  }

  /** Inflict wounds on one model of group gi (Feel No Pain per wound, excess lost). */
  apply(gi: number, wounds: number, rng: Rng): { lost: number; dead: boolean } {
    const g = this.groups[gi]!;
    let left: number;
    if (this.wounded[gi]) left = this.wounded[gi]!;
    else {
      this.full[gi]!--;
      left = g.wounds;
    }
    let lost = 0;
    for (let i = 0; i < wounds && left > 0; i++) {
      if (g.fnp && die(rng) >= g.fnp) continue;
      left--;
      lost++;
    }
    if (left <= 0) {
      this.wounded[gi] = 0;
      this.killed++;
      return { lost, dead: true };
    }
    if (left === g.wounds) {
      // Every wound was ignored: the model is back among the unwounded ones.
      this.full[gi]!++;
      this.wounded[gi] = 0;
    } else this.wounded[gi] = left;
    return { lost, dead: false };
  }

  woundsLost(): number {
    let total = 0;
    this.groups.forEach((g, i) => {
      total += g.count * g.wounds - (this.full[i]! * g.wounds + this.wounded[i]!);
    });
    return total;
  }
}

export function woundNeeded(s: number, t: number): number {
  if (s >= 2 * t) return 2;
  if (s > t) return 3;
  if (s === t) return 4;
  if (2 * s <= t) return 6;
  return 5;
}

const intOr = (v: string, d: number) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

interface WeaponConfig {
  flatBonus: number;
  rapid: Dice | null;
  torrent: boolean;
  /** Outcome per unmodified roll: 0 fail, 1 success, 2 critical. */
  hitTable: number[];
  hitReroll: Set<number>;
  sustained: Dice | null;
  lethal: boolean;
  woundTable: number[];
  woundReroll: Set<number>;
  dev: boolean;
  melta: number;
  half: boolean;
  damageMod: number;
  /** Per group, per unmodified save roll: true = the save fails. */
  saveTables: boolean[][];
}

function rerollValues(policy: Reroll, table: number[]): Set<number> {
  if (policy === 'ones') return new Set([1]);
  if (policy === 'failed') return new Set([1, 2, 3, 4, 5, 6].filter((r) => table[r] === 0));
  return new Set();
}

/** Everything about a weapon that's the same for every simulated attack. */
/** After all modifiers are added up, a Hit or Wound roll modifier is at most +1 and at least -1. */
export const capModifier = (m: number) => Math.max(-1, Math.min(1, m));

export function weaponConfig(w: Weapon, target: Target, sit: Situation): WeaponConfig {
  const kw = target.keywords;
  const ranged = w.kind === 'Ranged';
  const startModels = targetModels(target);
  const half = sit.halfRange || (ranged && sit.distance != null && w.range != null && sit.distance <= w.range / 2);
  let flat = sit.attacksMod;
  const blast = weaponHas(w, 'blast', kw);
  if (blast && ranged) flat += (blast.value ? intOr(blast.value, 1) : 1) * Math.floor(startModels / 5);
  const cleave = weaponHas(w, 'cleave', kw);
  if (cleave) flat += intOr(cleave.value, 1) * Math.floor(startModels / 5);
  const rf = weaponHas(w, 'rapid fire', kw);
  const melta = weaponHas(w, 'melta', kw);

  const heavy = ranged && sit.phase === 'shooting' && sit.stationary && !!weaponHas(w, 'heavy', kw);
  const inCover = ranged && (sit.cover || sit.indirect) && !weaponHas(w, 'ignores cover', kw);
  // Characteristic changes (cover, BS/WS modifiers) aren't Hit roll modifiers, so the cap doesn't cover them.
  const skill = (w.skill ?? 7) - sit.skillMod + (inCover ? 1 : 0);
  const hitMod = capModifier(sit.hitMod + (heavy ? 1 : 0));
  const indirectFail = sit.indirect && ranged ? (sit.stationary ? 3 : 5) : 0;
  const hitTable = [0, 0, 0, 0, 0, 0, 0];
  for (let r = 1; r <= 6; r++) {
    if (r === 1 || r <= indirectFail) hitTable[r] = 0;
    else if (r >= sit.critHitOn) hitTable[r] = 2;
    else hitTable[r] = r + hitMod >= skill ? 1 : 0;
  }
  // No hit re-rolls for indirect fire.
  const hitPolicy: Reroll = sit.indirect ? 'none' : sit.rerollHits;

  const need = woundNeeded(w.strength + sit.strengthMod, targetToughness(target));
  const wmod = capModifier(sit.woundMod + (weaponHas(w, 'lance', kw) && sit.charged ? 1 : 0));
  const anti = antiThreshold(w, kw);
  const woundTable = [0, 0, 0, 0, 0, 0, 0];
  for (let r = 1; r <= 6; r++) {
    if (r === 1) woundTable[r] = 0;
    else if (r >= Math.min(anti, 6)) woundTable[r] = 2;
    else woundTable[r] = r + wmod >= need ? 1 : 0;
  }
  const woundPolicy: Reroll = weaponHas(w, 'twin-linked', kw) ? 'failed' : sit.rerollWounds;

  const ap = w.ap + sit.apMod;
  const saveTables = target.groups.map((g) => {
    const row = [true, true, true, true, true, true, true];
    for (let r = 2; r <= 6; r++) {
      const saved = (g.invuln != null && r >= g.invuln) || r + ap + sit.saveMod >= g.save;
      row[r] = !saved;
    }
    return row;
  });

  const sus = weaponHas(w, 'sustained hits', kw);
  return {
    flatBonus: flat,
    rapid: rf && half ? parseDice(rf.value) : null,
    torrent: !!weaponHas(w, 'torrent', kw),
    hitTable,
    hitReroll: rerollValues(hitPolicy, hitTable),
    sustained: sus ? parseDice(sus.value) : sit.sustainedHits ? parseDice(sit.sustainedHits) : null,
    lethal: sit.lethalHits || !!weaponHas(w, 'lethal hits', kw),
    woundTable,
    woundReroll: rerollValues(woundPolicy, woundTable),
    dev: sit.devastatingWounds || !!weaponHas(w, 'devastating wounds', kw),
    melta: melta && half ? intOr(melta.value, 0) : 0,
    half,
    damageMod: sit.damageMod,
    saveTables,
  };
}

// ------------------------------------------------------------------ simulation

export interface WeaponStats {
  attacks: number;
  hits: number;
  critHits: number;
  wounds: number;
  critWounds: number;
  unsaved: number;
  damage: number;
  kills: number;
  mortal: number;
}

const emptyStats = (): WeaponStats => ({ attacks: 0, hits: 0, critHits: 0, wounds: 0, critWounds: 0, unsaved: 0, damage: 0, kills: 0, mortal: 0 });

export interface SimResult {
  trials: number;
  /** Average per trial, per weapon. */
  perWeapon: WeaponStats[];
  /** Chance of each number of models destroyed, 0..models. */
  killedDist: number[];
  meanKilled: number;
  meanWoundsLost: number;
  /** Chance of each number of wounds lost, 0..the unit's total wounds. */
  woundsLostDist: number[];
}

export const DEFAULT_TRIALS = 10000;
export const SEED = 40000;

/** `sits` optionally gives each weapon its own situation; default `sit` for all. */
export function simulate(
  weapons: Weapon[],
  target: Target,
  sit: Situation,
  opts: { trials?: number; seed?: number; sits?: Situation[] } = {},
): SimResult {
  const trials = opts.trials ?? DEFAULT_TRIALS;
  const rng = seededRng(opts.seed ?? SEED);
  const startModels = targetModels(target);
  const configs = weapons.map((w, i) => weaponConfig(w, target, opts.sits?.[i] ?? sit));
  const per = weapons.map(emptyStats);
  const killedHist = new Array<number>(startModels + 1).fill(0);
  let woundsLostTotal = 0;
  const woundsLostHist = new Array<number>(target.groups.reduce((s, g) => s + g.count * g.wounds, 0) + 1).fill(0);

  for (let trial = 0; trial < trials; trial++) {
    const unit = new UnitState(target.groups);
    for (let wi = 0; wi < weapons.length; wi++) {
      if (unit.killed >= startModels) break;
      const w = weapons[wi]!;
      const cfg = configs[wi]!;
      const st = per[wi]!;

      let nAtt = 0;
      for (let i = 0; i < w.count; i++) {
        nAtt += rollDice(w.attacks, rng) + cfg.flatBonus;
        if (cfg.rapid) nAtt += rollDice(cfg.rapid, rng);
      }
      nAtt = Math.max(0, nAtt);
      st.attacks += nAtt;

      // Hit rolls
      let hits = 0;
      let autoWounds = 0;
      if (cfg.torrent) hits = nAtt;
      else {
        for (let i = 0; i < nAtt; i++) {
          let r = die(rng);
          if (cfg.hitReroll.has(r)) r = die(rng);
          const o = cfg.hitTable[r];
          if (o === 2) {
            st.critHits++;
            if (cfg.sustained) hits += rollDice(cfg.sustained, rng);
            if (cfg.lethal) {
              autoWounds++;
              continue;
            }
            hits++;
          } else if (o === 1) hits++;
        }
      }
      st.hits += hits + autoWounds;

      // Wound rolls
      let wounds = autoWounds;
      const mortalPackets: number[] = [];
      for (let i = 0; i < hits; i++) {
        let r = die(rng);
        if (cfg.woundReroll.has(r)) r = die(rng);
        const o = cfg.woundTable[r];
        if (o === 2) {
          st.critWounds++;
          if (cfg.dev) {
            // Damage modifiers (e.g. -1 Damage) apply to Devastating Wounds, unlike other mortal wounds.
            mortalPackets.push(Math.max(1, rollDice(w.damage, rng) + cfg.melta + cfg.damageMod));
            continue;
          }
          wounds++;
        } else if (o === 1) wounds++;
      }
      st.wounds += wounds + mortalPackets.length;

      // Saving throws (lowest first) and damage
      const saves: number[] = [];
      for (let i = 0; i < wounds; i++) saves.push(die(rng));
      saves.sort((a, b) => a - b);
      for (const r of saves) {
        const gi = unit.current();
        if (gi === null) break;
        if (!cfg.saveTables[gi]![r]) continue;
        st.unsaved++;
        const dmg = Math.max(1, rollDice(w.damage, rng) + cfg.melta + cfg.damageMod);
        const { lost, dead } = unit.apply(gi, dmg, rng);
        st.damage += lost;
        if (dead) st.kills++;
      }

      // Devastating wounds: mortal wounds, at most one model per critical wound
      for (const mw of mortalPackets) {
        const gi = unit.current();
        if (gi === null) break;
        st.mortal += mw;
        const { lost, dead } = unit.apply(gi, mw, rng);
        st.damage += lost;
        if (dead) st.kills++;
      }
    }
    killedHist[unit.killed]!++;
    const lost = unit.woundsLost();
    woundsLostTotal += lost;
    woundsLostHist[lost]!++;
  }

  const avg = (s: WeaponStats): WeaponStats =>
    Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v / trials])) as unknown as WeaponStats;
  return {
    trials,
    perWeapon: per.map(avg),
    killedDist: killedHist.map((n) => n / trials),
    meanKilled: killedHist.reduce((s, n, k) => s + k * n, 0) / trials,
    meanWoundsLost: woundsLostTotal / trials,
    woundsLostDist: woundsLostHist.map((n) => n / trials),
  };
}

/** The smallest value whose cumulative chance reaches p (0..1) in a distribution indexed by value. */
export function percentile(dist: number[], p: number): number {
  let cum = 0;
  for (let k = 0; k < dist.length; k++) {
    cum += dist[k]!;
    if (cum >= p - 1e-9) return k;
  }
  return dist.length - 1;
}
