import type { Datasheet, WargearItem, WargearOption } from '../shared/types.ts';
import type { ListUnit } from '../model/list.ts';
import { choiceLimit, defaultLoadout, itemsCost, optionMax } from '../model/wargear.ts';
import { wargearLines } from '../export/text.ts';
import { Html } from './Html.tsx';

interface Props {
  ds: Datasheet;
  unit: ListUnit;
  onChange: (wargear: Record<string, number[]>) => void;
}

const describe = (items: WargearItem[]) => items.map((i) => `${i.n > 1 ? `${i.n}× ` : ''}${i.name}`).join(' + ');

export function WargearEditor({ ds, unit, onChange }: Props) {
  /** " (+5)" when a set of items carries a per-item points cost; '' otherwise. */
  const costTag = (items: WargearItem[], each = false) => {
    const pts = itemsCost(ds, items);
    return pts ? ` (+${pts}${each ? ' each' : ''})` : '';
  };
  const choiceOptions = ds.wargearOptions.filter((o) => o.kind === 'choice');
  const textOptions = ds.wargearOptions.filter((o) => o.kind !== 'choice' && !/^none\.?$/i.test(o.html.replace(/<[^>]*>/g, '').trim()));
  const parts = defaultLoadout(ds, unit.compositionIndex, unit.models);
  const current = unit.wargear ?? {};

  const setCounts = (o: WargearOption, counts: number[]) => {
    const next = { ...current };
    if (counts.every((n) => n === 0)) delete next[String(o.line)];
    else next[String(o.line)] = counts;
    onChange(next);
  };

  return (
    <div className="wargear">
      <h3>Wargear</h3>
      <div className="loadout">
        {wargearLines(ds, unit).map((l, i) => (
          <div key={i} className={l.startsWith('◦') ? 'loadout-sub' : 'loadout-line'}>{l.replace(/^[•◦]\s*/, '')}</div>
        ))}
      </div>

      {choiceOptions.length === 0 && textOptions.length === 0 && <p className="muted small">No wargear options.</p>}

      {choiceOptions.map((o) => {
        const max = optionMax(o, parts, unit.models);
        const counts = o.choices.map((_, i) => current[String(o.line)]?.[i] ?? 0);
        const total = counts.reduce((s, n) => s + n, 0);
        const single = max <= 1 && o.picksPerModel === 1;
        return (
          <div key={o.line} className={`wg-option ${total > max ? 'over' : ''}`}>
            <Html html={o.html} className="small wg-text" />
            {max === 0 ? (
              <p className="muted small">Not available at this unit size.</p>
            ) : single ? (
              <select
                value={counts.findIndex((n) => n > 0)}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setCounts(o, o.choices.map((_, j) => (j === i ? 1 : 0)));
                }}
                aria-label="Wargear choice"
              >
                <option value={-1}>{o.replaces.length ? `Keep ${o.replaces.map((r) => r.name).join(' and ')}${costTag(o.replaces)}` : 'None'}</option>
                {o.choices.map((c, i) => <option key={i} value={i}>{describe(c)}{costTag(c)}</option>)}
              </select>
            ) : (
              <div className="wg-counts">
                {o.choices.map((c, i) => (
                  <label key={i} className="wg-count">
                    <span>{describe(c)}{costTag(c, true) && <span className="muted small">{costTag(c, true)}</span>}</span>
                    <span className="stepper">
                      <button type="button" aria-label={`Fewer ${describe(c)}`} disabled={counts[i]! <= 0} onClick={() => setCounts(o, counts.map((n, j) => (j === i ? n - 1 : n)))}>−</button>
                      <span className="stepper-value">{counts[i]}</span>
                      <button type="button" aria-label={`More ${describe(c)}`} disabled={total >= max || (choiceLimit(o, unit.models) !== null && counts[i]! >= choiceLimit(o, unit.models)!)} onClick={() => setCounts(o, counts.map((n, j) => (j === i ? n + 1 : n)))}>+</button>
                    </span>
                  </label>
                ))}
                <span className={`small ${total > max ? 'bad' : 'muted'}`}>
                  {total} / {max}
                  {o.limit.kind === 'all' ? ' (all or none)' : ''}
                  {choiceLimit(o, unit.models) !== null && o.choices.length > 1 ? ` · max ${choiceLimit(o, unit.models)} of each` : ''}
                </span>
              </div>
            )}
          </div>
        );
      })}

      {textOptions.length > 0 && (
        <details className="wg-notes">
          <summary className="small">Notes{textOptions.some((o) => o.kind === 'unparsed') ? ' and options to apply yourself' : ''}</summary>
          {textOptions.map((o) => (
            <div key={o.line} className="small">
              {o.kind === 'unparsed' && <span className="tag">Not applied</span>} <Html html={o.html} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
