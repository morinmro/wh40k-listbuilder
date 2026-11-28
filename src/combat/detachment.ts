/**
 * Detachment rules that improve attacks and always apply, e.g. "Each time a model in a
 * Regiment unit from your army makes a ranged attack that targets a visible unit
 * (excluding MONSTERS and VEHICLES), that attack has the [LETHAL HITS] ability."
 *
 * Only sentences in that shape are read: which units (by keyword), ranged and/or melee,
 * an optional target restriction by keyword, and one effect (a weapon ability, +1 to
 * hit or wound, or re-rolling 1s). Rules that depend on a chosen unit, a board area or
 * an active doctrine aren't.
 */
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { singular } from '../model/wargear.ts';
import { keywordMatch, type Reroll, type Situation, type Target } from './engine.ts';
import { withGrants, type AttackerWeapon } from './units.ts';

export interface AttackBonus {
  detachment: string;
  rule: string;
  /** The attacking unit needs one of these keywords (lower case). */
  unitKeywords: string[];
  /** null = ranged and melee attacks. */
  kind: 'Ranged' | 'Melee' | null;
  /** Target keyword spec as weapon abilities use it ("non-monster/vehicle"); null = any target. */
  target: string | null;
  ability?: string;
  hitMod?: number;
  woundMod?: number;
  rerollHits?: Reroll;
  rerollWounds?: Reroll;
}

const plain = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.)])/g, '$1').trim();

/** "MONSTERS and VEHICLES" -> "monster/vehicle" */
const keywordSpec = (s: string) =>
  s.split(/,\s*|\s+(?:and|or)\s+/).map((w) => singular(w.trim().toLowerCase())).filter(Boolean).join('/');

function targetSpec(clause: string | undefined): string | null | undefined {
  if (!clause) return null;
  let m: RegExpExecArray | null;
  if (/^an? visible (?:unit|target)$/i.test(clause)) return null;
  if ((m = /^a visible unit \(excluding (.+?)\)$/i.exec(clause))) return `non-${keywordSpec(m[1]!)}`;
  if ((m = /^an? visible (.+?) unit$/i.exec(clause))) return keywordSpec(m[1]!);
  return undefined; // a restriction this doesn't understand
}

function effect(s: string): Partial<AttackBonus> | null {
  let m: RegExpExecArray | null;
  if ((m = /^that attack has the \[([^\]]+)\] ability$/i.exec(s))) return { ability: m[1]! };
  if (/^add 1 to the Hit roll$/i.test(s)) return { hitMod: 1 };
  if (/^add 1 to the Wound roll$/i.test(s)) return { woundMod: 1 };
  if (/^re-roll a Hit roll of 1$/i.test(s)) return { rerollHits: 'ones' };
  if (/^re-roll a Wound roll of 1$/i.test(s)) return { rerollWounds: 'ones' };
  return null;
}

export function parseAttackBonuses(html: string, detachment: string, rule: string): AttackBonus[] {
  const out: AttackBonus[] = [];
  for (const s of plain(html).split(/(?<=\.)\s+/)) {
    const m =
      /^Each time a model in an? (.+?) unit from your army makes an? (?:(ranged|melee) )?attack(?: that targets (.+?))?( or makes a melee attack)?, (.+?)\.$/i.exec(s);
    if (!m) continue;
    const target = targetSpec(m[3]);
    const fx = effect(m[5]!);
    if (target === undefined || !fx) continue;
    const kind = m[4] || !m[2] ? null : /ranged/i.test(m[2]) ? 'Ranged' : 'Melee';
    out.push({ detachment, rule, unitKeywords: m[1]!.split(/\s+or\s+/i).map((k) => k.trim().toLowerCase()), kind, target, ...fx });
  }
  return out;
}

/** The attack bonuses a list's detachments give. */
export function listAttackBonuses(list: ArmyList, f: FactionIndex): AttackBonus[] {
  return list.detachmentIds.flatMap((id) => {
    const d = f.detachments.get(id);
    return d ? d.rules.flatMap((r) => parseAttackBonuses(r.descriptionHtml, d.name, r.name)) : [];
  });
}

/** Bonuses for this attacker, phase and target. */
export function bonusesFor(bonuses: AttackBonus[], attackerKeywords: Set<string>, phase: Situation['phase'], target: Target | null): AttackBonus[] {
  const kind = phase === 'fight' ? 'Melee' : 'Ranged';
  return bonuses.filter(
    (b) =>
      (!b.kind || b.kind === kind) &&
      b.unitKeywords.some((k) => attackerKeywords.has(k)) &&
      (!b.target || (target != null && keywordMatch(b.target, target.keywords))),
  );
}

const betterReroll = (a: Reroll, b: Reroll | undefined): Reroll => (!b ? a : a === 'failed' || b === 'failed' ? 'failed' : a === 'ones' || b === 'ones' ? 'ones' : 'none');

/** Weapons and situation with the bonuses that apply (from `bonusesFor`). */
export function applyAttackBonuses(weapons: AttackerWeapon[], sit: Situation, apply: AttackBonus[]): { weapons: AttackerWeapon[]; sit: Situation } {
  if (!apply.length) return { weapons, sit };
  const grants = apply.filter((b) => b.ability).map((b) => ({ scope: 'unit' as const, kind: b.kind, abilities: [b.ability!] }));
  const next = { ...sit };
  for (const b of apply) {
    next.hitMod += b.hitMod ?? 0;
    next.woundMod += b.woundMod ?? 0;
    next.rerollHits = betterReroll(next.rerollHits, b.rerollHits);
    next.rerollWounds = betterReroll(next.rerollWounds, b.rerollWounds);
  }
  return { weapons: withGrants(weapons, grants), sit: next };
}

/** "Born Soldiers (Combined Arms): ranged attacks against non-Monster/Vehicle targets have LETHAL HITS" */
export function bonusText(b: AttackBonus): string {
  const what = b.ability ? `have ${b.ability}`
    : b.hitMod ? `add ${b.hitMod} to the Hit roll`
    : b.woundMod ? `add ${b.woundMod} to the Wound roll`
    : b.rerollHits ? 're-roll Hit rolls of 1'
    : 're-roll Wound rolls of 1';
  const kind = b.kind ? `${b.kind.toLowerCase()} attacks` : 'attacks';
  const vs = b.target ? ` against ${b.target.startsWith('non-') ? 'non-' : ''}${b.target.replace(/^non-/, '').split('/').map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase())).join('/')} targets` : '';
  return `${b.rule} (${b.detachment}): ${kind}${vs} ${what}`;
}
