/**
 * Rough classification of wargear option sentences. For now this only feeds the
 * data report, to size the work of turning options into structured choices.
 * The structured parser will build on these patterns.
 */
export type OptionPattern =
  | 'per-n-models'
  | 'up-to-n'
  | 'any-number'
  | 'all-models'
  | 'replace-one-of'
  | 'replace-single'
  | 'equip-one-of'
  | 'equip-single'
  | 'note'
  | 'other';

export function classifyOption(text: string): OptionPattern {
  const t = text.toLowerCase();
  if (/for every \d+ models/.test(t)) return 'per-n-models';
  if (/\bup to \d+\b/.test(t)) return 'up-to-n';
  if (/any number of/.test(t)) return 'any-number';
  if (/\ball (?:of the )?models\b|\beach model\b/.test(t)) return 'all-models';
  if (/replaced with one of the following/.test(t)) return 'replace-one-of';
  if (/replaced with/.test(t)) return 'replace-single';
  if (/equipped with one of the following/.test(t)) return 'equip-one-of';
  if (/equipped with/.test(t)) return 'equip-single';
  if (!/replac|equip/.test(t)) return 'note';
  return 'other';
}
