import type { WargearItem, WargearLimit, WargearOption } from '../../src/shared/types.ts';
import { toPlainText } from './html.ts';

/**
 * Parse one wargear option sentence into a structured choice.
 *
 * Shape: [For every N models in this unit,] <quantifier> <model>['s X] can <action> <choices>
 *   quantifier: This model | The <name> | Each model | Any number of <models|name> | All models in this unit
 *               | Up to N <models|name> | N [other] <model|name> | it / this unit (unit-level gear)
 *   action:     's X [and Y | or Y] can be replaced with ... | can [each] have its/their X replaced with ...
 *               | can [each] replace its/their X with ... | can [each] be equipped with ...
 *               | can have each X it is equipped with replaced with ... | can have N X
 *   choices:    one of the following: <li>...</li> | up to two of the following[, but cannot take duplicates]
 *               | 1 X [and 1 Y] | up to N X
 *
 * `partNames` are the unit's composition model names, used to resolve the target model.
 */
export function parseWargearOption(line: number, html: string, partNames: string[]): WargearOption {
  const base: WargearOption = {
    line, html, kind: 'unparsed', target: null, unitLevel: false, limit: { kind: 'each' },
    replaces: [], replacesMode: 'all', choices: [], picksPerModel: 1, noDuplicates: false, maxPerChoice: null,
  };
  const listItems = [...html.matchAll(/<li>([\s\S]*?)<\/li>/gi)].map((m) => clean(toPlainText(m[1] ?? '')));
  const text = clean(toPlainText(html.replace(/<ul[\s\S]*<\/ul>/i, ' ')));

  if (!text || /^none\.?$/i.test(text) || /^\*/.test(text) || !/\bcan\b/i.test(text)) return { ...base, kind: 'note' };
  if (listItems.some((i) => /\bcan\b/i.test(i))) return base; // nested options ("You can select one of the following options")

  // Conditions such as "If this model is equipped with X, its Y can be replaced..." are dropped (shown in the text).
  let per: number | null = null;
  // "If this unit contains 10 models, 1 ..." only applies at that size: same as "for every 10 models".
  const sizeCond = /^if (?:this|the) unit contains (\d+) models,\s*/i.exec(text);
  if (sizeCond) per = Number(sizeCond[1]);
  let rest = text.replace(/^if [^,]+,\s*/i, '');
  const perM = /^for every (\d+) (?:models|[^,]+?) in (?:this|the) unit,?\s*/i.exec(rest);
  if (perM) {
    per = Number(perM[1]);
    rest = rest.slice(perM[0].length);
  }

  // Split subject from action at the first possessive or " can ".
  const splitM = /^(.*?)(?:'s?\s+(.+?)\s+can\s+(?:each\s+)?be\s+replaced\s+with:?\s*|\s+can\s+)(.*)$/i.exec(rest);
  if (!splitM) return base;
  const subject = splitM[1]!.trim();
  const possessiveItems = splitM[2];
  let action = splitM[3]!.trim();

  // ---- Quantifier / target ----
  let limit: WargearLimit = { kind: 'each' };
  let unitLevel = false;
  let who = subject.replace(/\s+in (?:this|the) unit/i, '');
  let m: RegExpExecArray | null;
  if (/^(it|its|this unit)$/i.test(who)) {
    // "it can have 1 Aspect Shrine token" is unit-level gear; "it can be equipped with" is the model itself.
    unitLevel = /^(?:this unit|it)$/i.test(who) && /^have\s/i.test(action);
    who = '';
  } else if ((m = /^any number of this model$/i.exec(who))) {
    limit = { kind: 'eachItem' };
    who = '';
  } else if ((m = /^(?:this|each|every) model$/i.exec(who))) {
    who = '';
  } else if ((m = /^any number of (.+)$/i.exec(who))) {
    who = m[1]!;
  } else if ((m = /^all (?:of )?(?:the )?(.+?)(?: in (?:this|the) unit)?$/i.exec(who))) {
    limit = { kind: 'all' };
    who = m[1]!;
  } else if ((m = /^up to (\d+|one|two|three|four) (?:other )?(.+)$/i.exec(who))) {
    limit = { kind: 'upTo', n: num(m[1]!) };
    who = m[2]!;
  } else if ((m = /^(\d+|one|a|an) (?:other )?(.+)$/i.exec(who))) {
    limit = { kind: 'upTo', n: num(m[1]!) };
    who = m[2]!;
  } else if ((m = /^the (.+)$/i.exec(who))) {
    who = m[1]!;
  }
  if (per !== null) {
    const n = limit.kind === 'upTo' ? limit.n : 1;
    limit = { kind: 'perModels', per, n };
  }
  // Drop qualifiers: "that is equipped with ...", "not equipped with ...", "each equipped with ..."
  who = who.replace(/\s+(?:that is|that are|that is not|not|each|who is)?\s*(?:not\s+)?equipped with .*$/i, '').replace(/\s+models?$/i, '').trim();
  const target = unitLevel || !who || /^models?$/i.test(who) ? null : resolvePart(who, partNames);
  if (who && !/^models?$/i.test(who) && target === undefined) return base;

  // ---- Action ----
  let replacesText: string | null = possessiveItems ?? null;
  if (replacesText === null) {
    if ((m = /^(?:each\s+)?have each (.+?) (?:it|they) (?:is|are) equipped with replaced with (.+)$/i.exec(action))) {
      replacesText = m[1]!;
      action = m[2]!;
      limit = { kind: 'eachItem' };
    } else if ((m = /^(?:each\s+)?have (?:its|their) (.+?) replaced with (.+)$/i.exec(action))) {
      replacesText = m[1]!;
      action = m[2]!;
    } else if ((m = /^(?:each\s+)?replace (?:one of )?(?:its|their) (.+?) with:? ?(.*)$/i.exec(action))) {
      replacesText = m[1]!;
      action = m[2]!;
    } else if ((m = /^(?:each\s+)?be equipped(?: with)?:? ?(.*)$/i.exec(action))) {
      action = m[1]!;
    } else if ((m = /^have (.+)$/i.exec(action)) && unitLevel) {
      action = m[1]!;
    } else {
      return base;
    }
  }

  // ---- Choices ----
  let choices: WargearItem[][];
  let picksPerModel = 1;
  let noDuplicates = false;
  // "(duplicates are not allowed)", "(you cannot select the same option more than once)"
  const maxPerChoice = /duplicates are not allowed|same option more than once/i.test(action) ? 1 : null;
  const choiceText = action
    .replace(/\*/g, '') // footnote markers ("one of the following*:")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // bracketed notes
    .split(/\.\s+(?=[A-Z])/)[0]! // trailing sentences ("... That model's boltgun cannot be replaced.")
    .replace(/\s*[:;]+\s*/g, ': ')
    .replace(/[.:\s]+$/g, '')
    .trim();
  if (/\bor can\b|,\s*or can be/i.test(choiceText)) return base; // compound options: shown as text
  /** "1 X, 1 Y" written inline, or the <li> list. */
  const listOrInline = (inline: string) =>
    inline.trim() ? inline.split(/,\s*(?=(?:\d+|one|an?)\s)/i).map(parseItems) : listItems.map(parseItems);
  if (!choiceText && listItems.length) {
    // "can be equipped with:" followed by a list: one choice per item
    choices = listItems.map(parseItems);
  } else if ((m = /^(?:(.+?)\s+and\s+)?(?:1|one) of the following(?: options)?(?::\s*(.*))?$/i.exec(choiceText))) {
    // Optionally "1 axe and one of the following: ..." where the fixed part comes with every choice.
    const fixed = m[1] ? parseItems(m[1]) : [];
    choices = listOrInline(m[2] ?? '').map((c) => [...fixed, ...c]);
  } else if ((m = /^up to (\w+) of the following(,? but cannot take duplicates|,? and can take duplicates)?(?::\s*(.*))?$/i.exec(choiceText))) {
    choices = listOrInline(m[3] ?? '');
    picksPerModel = num(m[1]!);
    noDuplicates = !!m[2] && /cannot/i.test(m[2]);
  } else if ((m = /^up to (\w+) (.+)$/i.exec(choiceText))) {
    picksPerModel = num(m[1]!);
    choices = [[{ n: 1, name: singular(m[2]!.trim()) }]];
  } else {
    choices = [parseItems(choiceText)];
  }
  if (!choices.length || choices.some((c) => !c.length || c.some((i) => !i.name || i.n < 1))) return base;
  if (picksPerModel < 1 || !Number.isFinite(picksPerModel)) return base;

  if (replacesText) replacesText = replacesText.replace(/\s+can(?:\s+each)?\s+be$/i, ''); // "their X can be replaced" typo
  const replacesMode: 'all' | 'any' = replacesText && /\s+or\s+/i.test(replacesText) ? 'any' : 'all';
  const replaces = replacesText
    ? replacesText.split(/\s*,\s*|\s+and\s+|\s+or\s+/i).filter(Boolean).map((s) => parseItem(s))
    : [];

  return {
    ...base, kind: 'choice', target: target ?? null, unitLevel, limit, replaces, replacesMode, choices, picksPerModel, noDuplicates, maxPerChoice,
  };
}

/**
 * Footnotes that limit duplicate weapons apply to the option they mark with '*':
 *   "* You cannot select the same weapon more than once per unit unless it contains 20 models,
 *      in which case you cannot select the same weapon more than twice per unit."
 *   "* You cannot select the same weapon from this list more than twice per unit."
 * Returns how many choice options got a limit.
 */
export function applyDuplicateFootnotes(options: WargearOption[]): number {
  let applied = 0;
  const times = (w: string) => (/once/i.test(w) ? 1 : /twice/i.test(w) ? 2 : /three times|thrice/i.test(w) ? 3 : null);
  for (const note of options) {
    if (note.kind !== 'note') continue;
    const t = clean(toPlainText(note.html));
    if (!/^\*/.test(t)) continue;
    const base = /cannot (?:select|take|have) the same (?:weapon|option)[^.]*?more than (once|twice|three times)/i.exec(t);
    if (!base) continue;
    const max = times(base[1]!);
    if (max === null) continue;
    const bigger = /unless (?:it|this unit) contains (\d+) models,? in which case [^.]*?more than (once|twice|three times)/i.exec(t);
    const at = bigger ? { minModels: Number(bigger[1]), max: times(bigger[2]!) ?? max } : null;
    // The option(s) this footnote marks: choice options carrying the same marker ('*' vs '**').
    const marker = /^\*+/.exec(t)![0].length;
    for (const o of options) {
      if (o.kind !== 'choice') continue;
      const runs = [...toPlainText(o.html.replace(/<ul[\s\S]*<\/ul>/i, '')).matchAll(/\*+/g)].map((m) => m[0].length);
      if (!runs.includes(marker)) continue;
      o.maxPerChoice = o.maxPerChoice === null ? max : Math.min(o.maxPerChoice, max);
      o.maxPerChoiceAt = at;
      applied++;
    }
  }
  return applied;
}

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
function num(s: string): number {
  return WORDS[s.toLowerCase()] ?? Number(s);
}

function clean(s: string): string {
  return s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

/** "1 Master-crafted Power Weapon and 1 Storm Shield" -> two items. */
function parseItems(s: string): WargearItem[] {
  const t = s.replace(/\s*(?:\([^)]*\)|\[[^\]]*\])\s*/g, ' ').replace(/\*/g, '').replace(/[.]+$/g, '').trim();
  return t.split(/\s+and\s+(?=\d)|,\s*(?=\d)/i).map(parseItem);
}

/**
 * "2 Hades autocannons" -> { n: 2, name: "Hades autocannon" }; "lasgun" -> { n: 1, name: "lasgun" };
 * "2 additional heavy stubbers" -> { n: 2, name: "heavy stubber" } (more of a weapon, not another kind).
 */
function parseItem(s: string): WargearItem {
  const t = s.replace(/[.*]+$/g, '').trim();
  const m = /^(\d+|one|two|a|an)\s+(.+)$/i.exec(t);
  const n = m ? num(m[1]!) : 1;
  const name = (m ? m[2]! : t).trim().replace(/^additional\s+/i, '');
  return { n, name: n > 1 ? singular(name) : name };
}

export function singular(name: string): string {
  return name.replace(/(\S+)$/, (w) => {
    if (/men$/i.test(w)) return w.replace(/men$/i, 'man');
    if (/ies$/i.test(w)) return w.replace(/ies$/i, 'y');
    if (/(ss|us|is|ws)$/i.test(w)) return w;
    return w.replace(/s$/i, '');
  });
}

/** Lowercase, every word singular: "Sisters Novitiate" and "Sister Novitiate" compare equal. */
export const norm = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().split(' ').map(singular).join(' ');

/** Match a subject like "Intercessor Sergeant" or "Jungle Fighter" to a composition model name. */
export function resolvePart(who: string, partNames: string[]): string | undefined {
  const w = norm(who);
  const parts = partNames.map((p) => ({ p, n: norm(p) }));
  return (
    parts.find((x) => x.n === w)?.p ??
    parts.find((x) => x.n.endsWith(w) || w.endsWith(x.n))?.p ??
    parts.find((x) => x.n.includes(w) || w.includes(x.n))?.p ??
    (parts.length === 1 ? parts[0]!.p : undefined)
  );
}
