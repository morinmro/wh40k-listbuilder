import type { ParsedTable } from './csv.ts';

/**
 * Collects data-quality findings during import and renders them as Markdown.
 * "Issues" are things that may make lists wrong; "notes" are informational.
 */
export class Report {
  private tables: { name: string; rows: number; overfull: number; dangling: boolean }[] = [];
  private issues = new Map<string, string[]>();
  private notes = new Map<string, string[]>();
  private options = new Map<string, string[]>();
  private summaryRows: Record<string, string> = {};
  private wargearCounts = new Map<string, number>();

  wargear(kind: string, group: string) {
    const k = `${group}:${kind}`;
    this.wargearCounts.set(k, (this.wargearCounts.get(k) ?? 0) + 1);
  }
  wargearSummary(): string {
    const parts: string[] = [];
    for (const g of ['current', 'legends']) {
      const get = (k: string) => this.wargearCounts.get(`${g}:${k}`) ?? 0;
      const total = get('choice') + get('note') + get('unparsed');
      parts.push(`${g}: ${get('choice')} parsed, ${get('note')} notes, ${get('unparsed')} not understood (of ${total})`);
    }
    return parts.join('; ');
  }

  table(name: string, t: ParsedTable) {
    this.tables.push({ name, rows: t.rows.length, overfull: t.overfullRecords, dangling: t.danglingText.length > 0 });
    if (t.overfullRecords) this.issue('Records with a stray "|" inside a field', `${name}: ${t.overfullRecords}`);
    if (t.danglingText) this.issue('Files ending mid-record', `${name}: ${t.danglingText.slice(0, 80)}`);
  }
  issue(category: string, detail: string) {
    push(this.issues, category, detail);
  }
  note(category: string, detail: string) {
    push(this.notes, category, detail);
  }
  option(pattern: string, detail: string) {
    push(this.options, pattern, detail);
  }
  summary(rows: Record<string, string>) {
    this.summaryRows = rows;
  }

  consoleSummary(): string {
    const issueCount = [...this.issues.values()].reduce((n, l) => n + l.length, 0);
    const lines = [`${issueCount} issue(s) in ${this.issues.size} categor${this.issues.size === 1 ? 'y' : 'ies'}:`];
    for (const [k, v] of this.issues) lines.push(`  - ${k}: ${v.length}`);
    return lines.join('\n');
  }

  render(): string {
    const out: string[] = ['# Data import report', '', `Generated ${new Date().toISOString()}`, '', '## Summary', ''];
    out.push('| | |', '|---|---|');
    for (const [k, v] of Object.entries(this.summaryRows)) out.push(`| ${k} | ${v} |`);

    out.push('', '## Files', '', '| File | Records | Overfull | Truncated |', '|---|---:|---:|---|');
    for (const t of this.tables) out.push(`| ${t.name} | ${t.rows} | ${t.overfull} | ${t.dangling ? 'yes' : ''} |`);

    out.push('', '## Wargear option patterns', '', 'How option sentences split by pattern (the effort estimate for structured wargear).', '');
    out.push('| Pattern | Count |', '|---|---:|');
    const opts = [...this.options].sort((a, b) => b[1].length - a[1].length);
    for (const [k, v] of opts) out.push(`| ${k} | ${v.length} |`);
    for (const k of ['other', 'note']) {
      const list = this.options.get(k);
      if (list?.length) out.push('', `<details><summary>${k} (${list.length})</summary>`, '', ...list.map((l) => `- ${l}`), '', '</details>');
    }

    out.push('', '## Issues', '');
    if (this.issues.size === 0) out.push('None.');
    for (const [k, v] of this.issues) section(out, k, v);

    out.push('', '## Notes', '');
    for (const [k, v] of this.notes) section(out, k, v);
    return out.join('\n') + '\n';
  }
}

function push(m: Map<string, string[]>, k: string, v: string) {
  let l = m.get(k);
  if (!l) m.set(k, (l = []));
  l.push(v);
}

function section(out: string[], title: string, items: string[]) {
  out.push(`### ${title} (${items.length})`, '');
  const shown = items.slice(0, 60);
  out.push(...shown.map((i) => `- ${i.replace(/\n/g, ' ')}`));
  if (items.length > shown.length) out.push(`- …and ${items.length - shown.length} more`);
  out.push('');
}
