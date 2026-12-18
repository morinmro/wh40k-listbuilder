/**
 * Attack bonuses read from rules text: detachment rules, unit and Leader abilities,
 * wargear and enhancements. They share one sentence shape:
 *
 *   [While <condition>, ]each time a model in <whose unit> makes a [ranged|melee] attack
 *   [that targets <target>][, if <condition>,] <effects>.
 *
 * <whose unit> decides which units get it: "a <KEYWORD> unit from your army" (detachments),
 * "this unit" (the unit's own abilities; "this model" too when the unit is one lone model), "that unit" after "While this model / the bearer
 * is leading a unit", or "the bearer's unit" (wargear, enhancements).
 * Effects: a weapon ability, +1 to the Hit or Wound roll, re-rolling 1s or any failed roll,
 * improving the attack's BS/WS, Strength or AP. "Re-roll a Hit roll of 1 and, if <condition>,
 * you can re-roll the Hit roll instead" gives both: the 1s always, the full re-roll when ticked.
 *
 * A bonus that depends on something the calculators can't see (a condition, or a target
 * restriction that isn't a keyword) gets a `condition`: the pages offer it as a box to
 * tick when it applies, instead of guessing.
 */
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { singular } from '../model/wargear.ts';
import { keywordMatch, type Reroll, type Situation, type Target } from './engine.ts';
import { withGrants, type AttackerWeapon } from './units.ts';

export interface AttackBonus {
  /** Where it comes from: the detachment, datasheet or enhancement name. */
  source: string;
  /** The rule or ability name. */
  rule: string;
  /** The attacking unit needs one of these keywords (lower case); empty = the unit it belongs to. */
  unitKeywords: string[];
  /** null = ranged and melee attacks. */
  kind: 'Ranged' | 'Melee' | null;
  /** Target keyword spec as weapon abilities use it ("non-monster/vehicle"); null = any target. */
  target: string | null;
  /** Applies only when the user says this holds (e.g. "this unit is below its Starting Strength"). */
  condition?: string;
  /** From "While this model / the bearer is leading a unit": only when attached as a Leader. */
  leading?: boolean;
  ability?: string;
  hitMod?: number;
  woundMod?: number;
  rerollHits?: Reroll;
  rerollWounds?: Reroll;
  /** Improves BS/WS (+1: 4+ becomes 3+). */
  skillMod?: number;
  strengthMod?: number;
  /** Improves AP: -1 turns AP-1 into AP-2. */
  apMod?: number;
}

/** Which units a sentence's "makes an attack" can be about, for the source being read. */
export type BonusScope =
  /** Detachment rules: "a <KEYWORD> unit from your army". */
  | 'army'
  /** A unit's own abilities: "this unit"; "that unit" while this model leads one. */
  | 'unit'
  /** Wargear and enhancements: "the bearer's unit"; "that unit" while the bearer leads one. */
  | 'bearer';

const plain = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\s+([,.:;)])/g, '$1').trim();

/** "MONSTERS and VEHICLES" -> "monster/vehicle" */
const keywordSpec = (s: string) =>
  s.split(/,\s*|\s+(?:and|or|of)\s+/).map((w) => singular(w.trim().toLowerCase())).filter(Boolean).join('/');

/** A keyword spec for the target, null for any target, or undefined when it's something else. */
function targetSpec(clause: string): string | null | undefined {
  let m: RegExpExecArray | null;
  const c = clause.replace(/^(?:an? )?(?:visible )?/i, '').trim();
  if (/^(?:enemy )?(?:unit|target)$/i.test(c)) return null;
  if ((m = /^(?:enemy )?unit \(excluding units that can FLY\)$/i.exec(c))) return 'non-fly';
  if ((m = /^(?:enemy )?unit \(excluding (.+?)\)$/i.exec(c))) return `non-${keywordSpec(m[1]!)}`;
  // Keywords are written in capitals ("MONSTER or VEHICLE unit"; the odd typo like "PSyKER" too).
  if ((m = /^(.+?) units?$/.exec(c))) {
    const words = m[1]!.split(/\s+(?:or|of|and)\s+/);
    const caps = (w: string) => w.replace(/[^A-Za-z]/g, '').length > 0 && w.replace(/[^A-Z]/g, '').length / w.replace(/[^A-Za-z]/g, '').length > 0.7;
    if (words.every(caps)) return keywordSpec(m[1]!);
  }
  return undefined;
}

function effects(s: string): Partial<AttackBonus>[] | null {
  const out: Partial<AttackBonus>[] = [];
  for (const part of s.split(/,?\s+and\s+(?=(?:you can )?re-roll|add|that attack|improve)|,\s+(?=(?:you can )?re-roll|add|that attack|improve)/i)) {
    const p = part.trim().replace(/\s+as well$/i, '');
    let m: RegExpExecArray | null;
    if ((m = /^that attack has the \[([^\]]+)\] ability$/i.exec(p))) out.push({ ability: m[1]! });
    else if (/^add 1 to the Hit roll$/i.test(p)) out.push({ hitMod: 1 });
    else if (/^add 1 to the Wound roll$/i.test(p)) out.push({ woundMod: 1 });
    else if (/^re-roll a Hit roll of 1$/i.test(p)) out.push({ rerollHits: 'ones' });
    else if (/^re-roll a Wound roll of 1$/i.test(p)) out.push({ rerollWounds: 'ones' });
    else if (/^you can re-roll the Hit roll$/i.test(p)) out.push({ rerollHits: 'failed' });
    else if (/^you can re-roll the Wound roll$/i.test(p)) out.push({ rerollWounds: 'failed' });
    // BS is only used by ranged attacks and WS by melee ones, whatever the sentence says.
    else if ((m = /^improve the (Ballistic|Weapon) Skill characteristic of that attack by (\d)$/i.exec(p)))
      out.push({ skillMod: +m[2]!, kind: /ballistic/i.test(m[1]!) ? 'Ranged' : 'Melee' });
    else if ((m = /^(?:improve the Strength characteristic of that attack by|add (?=\d to the Strength))\s*(\d)(?: to the Strength characteristic of that attack)?$/i.exec(p)))
      out.push({ strengthMod: +m[1]! });
    else if ((m = /^improve the Armour Penetration characteristic of that attack by (\d)$/i.exec(p))) out.push({ apMod: -m[1]! });
    else if ((m = /^improve the Strength and Armour Penetration characteristics of that attack by (\d)$/i.exec(p)))
      out.push({ strengthMod: +m[1]! }, { apMod: -m[1]! });
    // Anything else (re-roll a Damage roll...) is skipped; what's understood still applies.
  }
  return out.length ? out : null;
}

const SENTENCE =
  /^(?:(?<pre>(?:While|If|In your|Until)\b.+?), )?each time (?:a model in (?<who>.+?)|(?<self>this model)) makes an? (?:(?<kind>ranged|melee) )?attack(?: that targets (?<tgt>.+?))?(?<orMelee> or makes a melee attack)?(?:(?:,|:) (?:if|If) (?<post>.+?),)?,? (?<fx>(?:that attack|add|re-roll|you can|improve).+?)\.$/i;

/** "re-roll a Hit roll of 1 and, if <condition>, you can re-roll the Hit roll instead" */
const INSTEAD = /^(.+?),? and,? if (.+?), (you can re-roll the (?:Hit|Wound) roll) instead$/i;

/**
 * `loneModel`: the unit is a single model with no one attached, so "Each time this model makes
 * an attack" covers all its attacks. Otherwise such sentences are skipped: the calculators
 * can't give a bonus to one model's attacks only.
 */
export function parseAttackBonuses(html: string, source: string, rule: string, scope: BonusScope = 'army', loneModel = false): AttackBonus[] {
  const out: AttackBonus[] = [];
  // Rules with options under headings ("Conqueror Imperative ..."): what follows a heading only
  // applies while that option is chosen.
  let option: string | undefined;
  for (const s of plain(html).split(/(?<=\.)\s+/)) {
    const h = /^(\w+ Imperative)\b/.exec(s);
    if (h) option = h[1];
    const m = SENTENCE.exec(s.replace(/^Each/, 'each'));
    if (!m?.groups) continue;
    const g = m.groups as Record<string, string | undefined>;
    let pre = g.pre?.trim();
    if (g.self && !(scope === 'unit' && loneModel)) continue;
    const who = g.self ? 'this unit' : g.who!.trim();
    let unitKeywords: string[] = [];
    // Whose attacks: the scope decides which wordings are understood.
    const leading = pre && /^While (?:this model|the bearer) is leading a unit$/i.test(pre);
    if (scope === 'army') {
      // "a <KEYWORD> unit from your army", or "While a <KEYWORD> unit from your army is affected
      // by an Order, each time a model in that unit ..." (the state becomes the condition).
      const k = /^an? (.+?) unit from your army$/i.exec(who);
      const w = !k && /^that unit$/i.test(who) && pre ? /^While an? (.+?) unit from your army ((?:is|has|was)\b.+)$/i.exec(pre) : null;
      if (!k && !w) continue;
      unitKeywords = (k ?? w)![1]!.split(/\s+or\s+/i).map((x) => x.trim().toLowerCase());
      if (w) pre = `While the unit ${w[2]}`;
    } else if (/^that unit$/i.test(who)) {
      // "While that unit is Empowered, each time a model in that unit ..." (the state is the
      // condition); otherwise only "While this model is leading a unit".
      if (!leading && !(pre && /^While that unit (?:is|has)\b/i.test(pre))) continue;
      if (leading) pre = undefined;
    } else if (scope === 'unit' ? !/^this unit$/i.test(who) : !/^the bearer's unit$/i.test(who)) continue;
    if (leading) pre = undefined;
    // Phrases that refer to an earlier sentence ("If it does, ...") can't stand alone, and
    // effects "on a Critical Wound" (Precision, mortal wounds) aren't modelled.
    if (pre && /^If (?:it|you) do(?:es)?\b|^Until the (?:end|start) of/i.test(pre)) continue;
    if (/on a Critical (?:Hit|Wound)/i.test(s)) continue;
    // "In your Shooting phase, [..., if <condition>, until the end of the phase]": ranged attacks.
    let shootingOnly = false;
    if (pre && /^In your Shooting phase\b/i.test(pre)) {
      shootingOnly = true;
      const rest = pre.replace(/^In your Shooting phase,?\s*/i, '');
      pre = /\bif (.+?)(?:, until the end of the phase)?$/i.exec(rest)?.[1] ?? (rest || undefined);
    }
    const up = INSTEAD.exec(g.fx!);
    const fx = up ? effects(up[1]!) : effects(g.fx!);
    if (!fx) continue;
    // The upgrade: same conditions plus its own ("that unit" in it is the target).
    const upgrade = up ? effects(up[3]!) : null;
    const upCondition = up?.[2]!.replace(/^that unit\b/i, 'the target');
    let target: string | null = null;
    const conditions = [option && `the ${option} is active`, pre?.replace(/^(?:While|If) /i, ''), g.post];
    if (g.tgt) {
      const t = targetSpec(g.tgt);
      if (t === undefined) conditions.push(`the target is ${g.tgt}`);
      else target = t;
    }
    const condition = conditions.filter(Boolean).join('; ') || undefined;
    const kind = shootingOnly ? 'Ranged' : g.orMelee || !g.kind ? null : /ranged/i.test(g.kind) ? 'Ranged' : 'Melee';
    for (const e of fx) out.push({ source, rule, unitKeywords, kind, target, ...(condition ? { condition } : {}), ...(leading ? { leading: true } : {}), ...e });
    const both = [...conditions, upCondition].filter(Boolean).join('; ');
    for (const e of upgrade ?? []) out.push({ source, rule, unitKeywords, kind, target, condition: both, ...(leading ? { leading: true } : {}), ...e });
  }
  return out;
}

/** The attack bonuses a list's detachments give. */
export function listAttackBonuses(list: ArmyList, f: FactionIndex): AttackBonus[] {
  return list.detachmentIds.flatMap((id) => {
    const d = f.detachments.get(id);
    return d ? d.rules.flatMap((r) => parseAttackBonuses(r.descriptionHtml, d.name, r.name, 'army')) : [];
  });
}

/** How a conditional bonus is remembered when ticked. */
export const conditionKey = (b: AttackBonus) => `${b.source} · ${b.rule}: ${b.condition ?? ''}`;

/**
 * Bonuses for this attacker, phase and target. Conditional ones only when their condition
 * is in `conditions` (keys from `conditionKey`).
 */
export function bonusesFor(
  bonuses: AttackBonus[],
  attackerKeywords: Set<string>,
  phase: Situation['phase'],
  target: Target | null,
  conditions: ReadonlySet<string> = new Set(),
): AttackBonus[] {
  const kind = phase === 'fight' ? 'Melee' : 'Ranged';
  return bonuses.filter(
    (b) =>
      (!b.kind || b.kind === kind) &&
      (!b.unitKeywords.length || b.unitKeywords.some((k) => attackerKeywords.has(k))) &&
      (!b.target || (target != null && keywordMatch(b.target, target.keywords))) &&
      (!b.condition || conditions.has(conditionKey(b))),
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
    next.skillMod += b.skillMod ?? 0;
    next.strengthMod += b.strengthMod ?? 0;
    next.apMod += b.apMod ?? 0;
  }
  return { weapons: withGrants(weapons, grants), sit: next };
}

/** What a bonus does: "ranged attacks against non-Monster/Vehicle targets have LETHAL HITS". */
export function bonusEffectText(b: AttackBonus): string {
  const what = b.ability ? `have ${b.ability}`
    : b.hitMod ? `add ${b.hitMod} to the Hit roll`
    : b.woundMod ? `add ${b.woundMod} to the Wound roll`
    : b.skillMod ? `improve BS/WS by ${b.skillMod}`
    : b.strengthMod ? `have +${b.strengthMod} Strength`
    : b.apMod ? `improve AP by ${-b.apMod}`
    : b.rerollHits === 'failed' ? 're-roll the Hit roll'
    : b.rerollHits ? 're-roll Hit rolls of 1'
    : b.rerollWounds === 'failed' ? 're-roll the Wound roll'
    : 're-roll Wound rolls of 1';
  const kind = b.kind ? `${b.kind.toLowerCase()} attacks` : 'attacks';
  const vs = b.target
    ? ` against ${b.target.startsWith('non-') ? 'non-' : ''}${b.target.replace(/^non-/, '').split('/').map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase())).join('/')} targets`
    : '';
  return `${kind}${vs} ${what}`;
}

/** "Born Soldiers (Combined Arms): ranged attacks against non-Monster/Vehicle targets have LETHAL HITS" */
export const bonusText = (b: AttackBonus) => `${b.rule} (${b.source}): ${bonusEffectText(b)}`;
