import { describe, expect, it } from 'vitest';
import { parseSourceCsv, removeLinkMarkers } from '../scripts/import/csv.ts';
import { parseCosts } from '../scripts/import/costs.ts';
import { parseComposition } from '../scripts/import/composition.ts';
import { sanitizeHtml, toPlainText } from '../scripts/import/html.ts';

// Fixtures are synthetic: no Games Workshop text.

describe('parseSourceCsv', () => {
  it('handles BOM, trailing pipes, CRLF and multi-line fields', () => {
    const text = '﻿id|name|description|\r\n1|Alpha|one line|\r\n2|Beta|first\r\nsecond|\r\n';
    const t = parseSourceCsv(text);
    expect(t.columns).toEqual(['id', 'name', 'description']);
    expect(t.rows).toEqual([
      { id: '1', name: 'Alpha', description: 'one line' },
      { id: '2', name: 'Beta', description: 'first\nsecond' },
    ]);
    expect(t.overfullRecords).toBe(0);
    expect(t.danglingText).toBe('');
  });

  it('reports a record that never completes', () => {
    const t = parseSourceCsv('a|b|\n1|x');
    expect(t.rows).toHaveLength(0);
    expect(t.danglingText).toBe('1|x');
  });
});

const rows = (pairs: [string, string][]) => pairs.map(([description, cost], i) => ({ line: i + 1, description, cost }));

describe('parseCosts', () => {
  it('merges duplicated tables', () => {
    const r = parseCosts(rows([
      ['YOUR UNIT COSTS', ''], ['YOUR UNIT COSTS', ''], ['5 models', '85'], ['5 models', '85'],
      ['10 models', '170'], ['YOUR UNIT COSTS', ''], ['5 models', '85'],
    ]));
    expect(r.points).toEqual([{ label: null, tiers: [{ fromCopy: 1, toCopy: null, sizes: [
      { models: 5, maxModels: 5, cost: 85 }, { models: 10, maxModels: 10, cost: 170 },
    ] }] }]);
  });

  it('parses repeat-copy tiers and wargear surcharges', () => {
    const r = parseCosts(rows([
      ['YOUR 1ST TO 2ND UNITS COST', ''], ['1 model', '195'], ['YOUR 3RD+ UNIT COSTS', ''], ['1 model', '210'],
      ['WARGEAR OPTIONS', ''], ['per Widget cannon', '5'],
    ]));
    expect(r.points[0]!.tiers.map((t) => [t.fromCopy, t.toCopy, t.sizes[0]!.cost])).toEqual([[1, 2, 195], [3, null, 210]]);
    expect(r.wargearCosts).toEqual([{ name: 'Widget cannon', cost: 5 }]);
    expect(r.unparsed).toEqual([]);
  });

  it('keeps separate pricing contexts and ignores composition headers', () => {
    const r = parseCosts(rows([
      ['<div class="dsHeaderAoI">Context A</div>', ''], ['YOUR UNIT COSTS', ''], ['1 model', '100'],
      ['<div class="dsHeaderAoI">Context B</div>', ''], ['YOUR UNIT COSTS', ''],
      ['<div class="dsHeaderComp">1 Leader, 5-9 Troops</div>', ''], ['6-10 models', ' 120'],
    ]));
    expect(r.points.map((p) => p.label)).toEqual(['Context A', 'Context B']);
    expect(r.points[1]!.tiers[0]!.sizes).toEqual([{ models: 6, maxModels: 10, cost: 120 }]);
  });
});

describe('parseComposition', () => {
  const lines = (...t: string[]) => t.map((text, i) => ({ line: i + 1, text }));

  it('parses a simple unit', () => {
    const r = parseComposition(lines('1 Sarge model', '4-9 Grunt models'));
    expect(r.compositions).toEqual([[
      { line: 1, min: 1, max: 1, name: 'Sarge' }, { line: 2, min: 4, max: 9, name: 'Grunt' },
    ]]);
  });

  it('parses OR alternatives and one-of lists', () => {
    expect(parseComposition(lines('1 Sarge and 9 Grunts', 'OR', '2 Sarges and 18 Grunts')).compositions).toHaveLength(2);
    const oneOf = parseComposition(lines('One of the following:', '1 Sarge and 9 Grunts', '1 Sarge, 7 Grunts and 1 Gun Team'));
    expect(oneOf.compositions.map((c) => c.length)).toEqual([2, 3]);
  });

  it('keeps loadouts in model names and reads a model cap', () => {
    const r = parseComposition(lines('This unit can contain a maximum of 10 models.', '1-2 Vet with Big Gun, Pistol and Knife models'));
    expect(r.maxModels).toBe(10);
    expect(r.compositions[0]![0]!.name).toBe('Vet with Big Gun, Pistol and Knife');
  });
});

describe('html', () => {
  it('drops scripts, attributes and links but keeps formatting and classes', () => {
    expect(sanitizeHtml('<b onclick="x()">Hi</b><script>bad()</script><a href="/x" class="kwb">K</a><img src=x>'))
      .toBe('<b>Hi</b><span class="kwb">K</span>');
  });
  it('removing a tag never leaves a new one behind', () => {
    expect(sanitizeHtml('<<x>img src=x onerror=bad()>')).toBe('&lt;img src=x onerror=bad()>');
    expect(sanitizeHtml('<<<x>script>bad()')).not.toMatch(/<script/i);
    expect(sanitizeHtml('2 < 3')).toBe('2 &lt; 3');
  });
  it('plain text decodes entities and collapses whitespace', () => {
    expect(toPlainText('<b>A</b>&amp;<br>B  &rsquo;')).toBe('A& B ’');
  });
});

describe('leftover link markers', () => {
  it('keep only the keyword', () => {
    const r = removeLinkMarkers('<li>If a friendly 000012345ALPHA BETA OFFICER% model is your <span>WARLORD</span></li>');
    expect(r.text).toBe('<li>If a friendly ALPHA BETA OFFICER model is your <span>WARLORD</span></li>');
    expect(r.removed).toEqual(['000012345ALPHA BETA OFFICER%']);
  });
  it('leave ids and ordinary text alone', () => {
    for (const v of ['000012345', 'Roll a D6: on a 4+, 50% of the time', '000012345|Name|']) expect(removeLinkMarkers(v)).toEqual({ text: v, removed: [] });
  });
});
