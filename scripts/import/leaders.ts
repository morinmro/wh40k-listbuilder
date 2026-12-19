import type { ExtraLeaders } from '../../src/shared/types.ts';

/**
 * Leader-side exception, from a datasheet's leader text:
 *   "... to a <UNIT> unit, even if one other Leader unit has already been attached ..." -> ['*']
 *   "... even if one <A>, <B> or <C> model has already been attached ..." -> ['A', 'B', 'C']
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
 *   "up to two Leader units ..., provided no more than one of those units is a <KEYWORD> unit"
 *   "... a Starting Strength of <N>, ... up to two Leader units ... instead of one"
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
