import { useMemo, useState } from 'react';
import type { Datasheet } from '../shared/types.ts';
import { datasheetChapter, type FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { copyLimit } from '../model/rules.ts';
import { SECTIONS, sectionOf } from '../model/sections.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { DatasheetView } from './DatasheetView.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  onAdd: (ds: Datasheet) => void;
}

function fromPoints(ds: Datasheet): number | null {
  const sizes = ds.points[0]?.tiers[0]?.sizes ?? [];
  return sizes.length ? Math.min(...sizes.map((s) => s.cost)) : null;
}

export function UnitBrowser({ list, f, onAdd }: Props) {
  const [query, setQuery] = useState('');
  const [showLegends, setShowLegends] = useState(() => loadPref('showLegends', false));
  const [previewId, setPreviewId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of list.units) m.set(u.datasheetId, (m.get(u.datasheetId) ?? 0) + 1);
    return m;
  }, [list.units]);

  const q = query.trim().toLowerCase();
  const visible = f.data.datasheets
    .filter((d) => showLegends || !d.isLegends)
    .filter((d) => {
      if (!list.chapter) return true;
      const c = datasheetChapter(d, f.chapters);
      return !c || c === list.chapter;
    })
    .filter((d) => !q || d.name.toLowerCase().includes(q) || d.keywords.some((k) => k.keyword.toLowerCase() === q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const hiddenLegends = showLegends ? 0 : f.data.datasheets.filter((d) => d.isLegends).length;

  return (
    <section className="card browser">
      <h2>Add units</h2>
      <div className="browser-controls">
        <input type="search" placeholder="Search units or keywords" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="toggle small">
          <input
            type="checkbox"
            checked={showLegends}
            onChange={(e) => {
              setShowLegends(e.target.checked);
              savePref('showLegends', e.target.checked);
            }}
          />
          Show Legends{hiddenLegends ? ` (${hiddenLegends} hidden)` : ''}
        </label>
      </div>

      {visible.length === 0 && <p className="muted">No units match.</p>}
      {SECTIONS.map((section) => {
        const rows = visible.filter((d) => sectionOf(d) === section);
        if (!rows.length) return null;
        return (
          <div key={section} className="browser-section">
            <h3>{section}</h3>
            <ul className="browser-list">
              {rows.map((d) => {
                const n = counts.get(d.id) ?? 0;
                const limit = copyLimit(d);
                const pts = fromPoints(d);
                return (
                  <li key={d.id}>
                    <div className="browser-row">
                      <button className="link browser-name" onClick={() => setPreviewId(previewId === d.id ? null : d.id)} aria-expanded={previewId === d.id}>
                        {d.name}
                        {d.isLegends && <span className="tag legends">Legends</span>}
                      </button>
                      <span className="muted small">{pts === null ? 'no pts' : `${pts}`}</span>
                      <span className={`small ${n > limit ? 'bad' : 'muted'}`}>{n}/{limit}</span>
                      <button className="add" onClick={() => onAdd(d)} aria-label={`Add ${d.name}`} title={n >= limit ? 'At the limit; adding will be flagged' : 'Add to list'}>+</button>
                    </div>
                    {previewId === d.id && <DatasheetView ds={d} f={f} compact />}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
