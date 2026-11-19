import { useState } from 'react';
import type { FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { selectedDetachments } from '../model/rules.ts';
import { Html } from './Html.tsx';

/** Rules reference for the chosen detachments: rules, enhancements, stratagems. */
export function RulesPanel({ list, f }: { list: ArmyList; f: FactionIndex }) {
  const dets = selectedDetachments(list, f);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const match = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));

  if (dets.length === 0) return <section className="card"><p className="muted">Choose a detachment to see its rules.</p></section>;

  return (
    <section className="card rules-panel">
      <input type="search" placeholder="Search rules" value={query} onChange={(e) => setQuery(e.target.value)} />
      {dets.map((d) => {
        const enh = f.data.enhancements.filter((e) => e.detachmentId === d.id && match(e.name, e.descriptionHtml));
        const strats = f.data.stratagems.filter((s) => s.detachmentId === d.id && match(s.name, s.descriptionHtml));
        const rules = d.rules.filter((r) => match(r.name, r.descriptionHtml));
        return (
          <div key={d.id} className="rules-det">
            <h3>{d.name}</h3>
            {rules.map((r) => (
              <div key={r.id} className="rule"><b>{r.name}</b><Html html={r.descriptionHtml} /></div>
            ))}
            {enh.length > 0 && (
              <details open={!!q}>
                <summary>Enhancements &amp; upgrades ({enh.length})</summary>
                {enh.map((e) => (
                  <div key={e.id} className="rule">
                    <b>{e.name}</b> <span className="muted small">{e.cost} pts{e.isUpgrade ? ` · upgrade, up to ${e.maxPerArmy}×` : ''}</span>
                    <Html html={e.descriptionHtml} />
                  </div>
                ))}
              </details>
            )}
            {strats.length > 0 && (
              <details open={!!q}>
                <summary>Stratagems ({strats.length})</summary>
                {strats.map((s) => (
                  <div key={s.id} className="rule">
                    <b>{s.name}</b> <span className="muted small">{s.cpCost}CP · {s.type}</span>
                    <Html html={s.descriptionHtml} />
                  </div>
                ))}
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
