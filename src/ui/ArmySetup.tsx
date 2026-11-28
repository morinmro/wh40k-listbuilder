import { chapterAllies, detachmentChapter } from '../model/chapters.ts';
import type { FactionIndex } from '../model/faction.ts';
import { BATTLE_SIZES, battleSize, DP_HARD_CAP, type ArmyList, type BattleSizePoints } from '../model/list.ts';
import { useState } from 'react';
import { availableDispositions, detachmentDp, dpTotal, selectedDetachments } from '../model/rules.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { toggleDetachment } from '../model/edit.ts';
import { Html } from './Html.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  onChange: (fn: (l: ArmyList) => ArmyList) => void;
}

export function ArmySetup({ list, f, onChange }: Props) {
  const size = battleSize(list.battleSize);
  const dp = dpTotal(list, f);
  const dispositions = availableDispositions(list, f);
  const budget = size.singleDetachmentMayExceed && list.detachmentIds.length <= 1 ? DP_HARD_CAP : size.maxDp;
  const [collapsed, setCollapsed] = useState(() => loadPref('armyCollapsed', false));
  const toggle = () => {
    setCollapsed(!collapsed);
    savePref('armyCollapsed', !collapsed);
  };
  const header = (
    <button className="card-head" onClick={toggle} aria-expanded={!collapsed}>
      <h2>Army</h2>
      <span className="muted small">{collapsed ? 'Show options ▾' : 'Collapse ▴'}</span>
    </button>
  );

  if (collapsed) {
    const dets = selectedDetachments(list, f);
    return (
      <section className="card">
        {header}
        <dl className="summary">
          {list.author && (<><dt>Author</dt><dd>{list.author}</dd></>)}
          {list.event && (<><dt>Event</dt><dd>{list.event}</dd></>)}
          <dt>Battle size</dt>
          <dd>{size.name} ({size.points} pts)</dd>
          {f.chapters.length > 0 && (<><dt>Chapter</dt><dd>{list.chapter ?? 'None'}</dd></>)}
          <dt>Detachments <span className={dp > budget ? 'bad' : 'muted'}>{dp}/{size.maxDp} DP</span></dt>
          <dd>{dets.length ? dets.map((d) => `${d.name} (${detachmentDp(d, list.chapter)} DP)`).join(', ') : <span className="bad">None chosen</span>}</dd>
          <dt>Disposition</dt>
          <dd>{list.disposition ?? <span className="bad">None chosen</span>}</dd>
        </dl>
      </section>
    );
  }

  return (
    <section className="card">
      {header}
      <div className="army-meta">
        <label className="field">
          <span>Author <span className="muted small">(optional)</span></span>
          <input value={list.author ?? ''} placeholder="Your name" onChange={(e) => onChange((l) => ({ ...l, author: e.target.value || null }))} />
        </label>
        <label className="field">
          <span>Event <span className="muted small">(optional)</span></span>
          <input value={list.event ?? ''} placeholder="Tournament or game night" onChange={(e) => onChange((l) => ({ ...l, event: e.target.value || null }))} />
        </label>
      </div>
      <label className="field">
        Battle size
        <select value={list.battleSize} onChange={(e) => onChange((l) => ({ ...l, battleSize: Number(e.target.value) as BattleSizePoints }))}>
          {BATTLE_SIZES.map((b) => (
            <option key={b.points} value={b.points}>{b.name} ({b.points} pts, {b.maxDp} DP)</option>
          ))}
        </select>
      </label>

      {f.chapters.length > 0 && (
        <label className="field">
          Chapter
          <select value={list.chapter ?? ''} onChange={(e) => onChange((l) => ({ ...l, chapter: e.target.value || null }))}>
            <option value="">None / Codex chapter</option>
            {f.chapters.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      )}

      <h3>
        Detachments <span className={`muted small ${dp > budget ? 'bad' : ''}`}>{dp} / {size.maxDp} DP</span>
      </h3>
      {size.singleDetachmentMayExceed && <p className="muted small">At {size.points} pts a single detachment may cost up to {DP_HARD_CAP} DP.</p>}
      <ul className="detachments">
        {f.matchedPlayDetachments.map((d) => {
          const on = list.detachmentIds.includes(d.id);
          const cost = detachmentDp(d, list.chapter);
          const dc = detachmentChapter(d, f.chapters);
          const allies = chapterAllies(d, f.chapters);
          const otherChapter = !!dc && !!list.chapter && dc !== list.chapter;
          return (
            <li key={d.id} className={`${on ? 'on' : ''} ${otherChapter ? 'other-chapter' : ''}`}>
              <label>
                <input type="checkbox" checked={on} onChange={() => onChange((l) => toggleDetachment(l, f, d.id))} />
                <span className="det-name">{d.name}</span>
                <span className="badge">{cost} DP</span>
              </label>
              <div className="muted small det-disp">
                {d.dispositions.join(' / ')}
                {dc && <span className="det-chapter"> · {dc} only</span>}
                {allies && <span className="det-chapter"> · adds {allies.chapter} units{allies.maxPoints != null ? ` (up to ${allies.maxPoints} pts)` : ''}</span>}
              </div>
              {on && d.rules.length > 0 && (
                <details className="det-rules">
                  <summary>Detachment rule{d.rules.length > 1 ? 's' : ''}</summary>
                  {d.rules.map((r) => (
                    <div key={r.id} className="rule">
                      <b>{r.name}</b>
                      <Html html={r.descriptionHtml} />
                    </div>
                  ))}
                </details>
              )}
            </li>
          );
        })}
      </ul>

      <h3>Force disposition</h3>
      {dispositions.length === 0 ? (
        <p className="muted small">Choose a detachment first.</p>
      ) : (
        <div className="dispositions" role="radiogroup">
          {dispositions.map((d) => (
            <label key={d} className="radio">
              <input type="radio" name="disposition" checked={list.disposition === d} onChange={() => onChange((l) => ({ ...l, disposition: d }))} />
              {d}
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
