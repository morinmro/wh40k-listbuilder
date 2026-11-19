import { useState } from 'react';
import type { FactionIndex } from '../model/faction.ts';
import type { ArmyList } from '../model/list.ts';
import { selectedDetachments } from '../model/rules.ts';
import { Html } from './Html.tsx';

/** Stratagem category from its type text ("Combined Arms – Battle Tactic Stratagem"). */
export function stratagemKind(type: string): { id: string; label: string } {
  if (/battle tactic/i.test(type)) return { id: 'tactic', label: 'Battle Tactic' };
  if (/strategic ploy/i.test(type)) return { id: 'ploy', label: 'Strategic Ploy' };
  if (/epic deed/i.test(type)) return { id: 'epic', label: 'Epic Deed' };
  if (/wargear/i.test(type)) return { id: 'wargear', label: 'Wargear' };
  return { id: 'other', label: 'Detachment' };
}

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
              <div key={r.id} className="rule-card kind-detachment">
                <div className="rule-card-head">
                  <b>{r.name}</b>
                  <span className="chip">Detachment rule</span>
                </div>
                <Html html={r.descriptionHtml} />
              </div>
            ))}
            {enh.length > 0 && (
              <details className="rules-group" open={!!q}>
                <summary>
                  <span>Enhancements &amp; upgrades</span>
                  <span className="count">{enh.length}</span>
                </summary>
                {enh.map((e) => (
                  <div key={e.id} className={`rule-card ${e.isUpgrade ? 'kind-upgrade' : 'kind-enhancement'}`}>
                    <div className="rule-card-head">
                      <b>{e.name}</b>
                      <span className="chip">{e.isUpgrade ? `Upgrade · up to ${e.maxPerArmy}×` : 'Enhancement'}</span>
                      <span className="pill">{e.cost} pts</span>
                    </div>
                    <Html html={e.descriptionHtml} />
                  </div>
                ))}
              </details>
            )}
            {strats.length > 0 && (
              <details className="rules-group" open={!!q}>
                <summary>
                  <span>Stratagems</span>
                  <span className="count">{strats.length}</span>
                </summary>
                {strats.map((s) => {
                  const kind = stratagemKind(s.type);
                  return (
                    <div key={s.id} className={`rule-card strat-${kind.id}`}>
                      <div className="rule-card-head">
                        <b>{s.name}</b>
                        {s.cpCost && <span className="pill">{s.cpCost} CP</span>}
                      </div>
                      <div className="rule-card-meta">
                        <span className="chip">{kind.label}</span>
                        {[s.turn, s.phase].filter(Boolean).join(' · ')}
                      </div>
                      <Html html={s.descriptionHtml} />
                    </div>
                  );
                })}
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
