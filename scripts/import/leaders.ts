import type { ExtraLeaders } from '../../src/shared/types.ts';

/**
 * Leader-side exception, from a datasheet's leader text:
 *   "You can attach this model to a PLAGUE MARINES unit, even if one other Leader unit has already been attached to it"
 *   "...even if one CAPTAIN, CHAPTER MASTER or LIEUTENANT model has already been attached to it"
 * Returns the names/keywords the other Leader must match, ['*'] for any Leader, or null.
 */
export function parseJoinsAlongside(text: string): string[] | null {
  const m = /even if (.+?) (?:has|have) already been attached/i.exec(text);
  if (!m) return null;
  let who = m[1]!.trim();
  if (/^one other (?:leader|character)\b/i.test(who)) return ['*'];
  who = who.replace(/^one\s+/i, '').replace(/\s+(?:models?|units?)$/i, '');
  return who
    .split(/,\s*|\s+or\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Bodyguard-side exception:
 *   "This unit can have up to two Leader units attached to it, provided no more than one of those units is a Command Squad unit."
 *   "If this unit has a Starting Strength of 20, you can attach up to two Leader units to it instead of one, provided those Leaders are not duplicates"
 */
export function parseExtraLeaders(text: string): ExtraLeaders | null {
  const m = /up to (two|three|2|3) Leader units/i.exec(text);
  if (!m) return null;
  const max = ({ two: 2, three: 3 } as Record<string, number>)[m[1]!.toLowerCase()] ?? Number(m[1]);
  const strength = /Starting Strength of (\d+)/i.exec(text);
  const kw = /no more than one of those units is an? (.+?) unit/i.exec(text);
  return {
    max,
    minModels: strength ? Number(strength[1]) : null,
    maxOneWithKeyword: kw ? kw[1]!.trim() : null,
  };
}
