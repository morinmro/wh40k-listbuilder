import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { DataIndex } from '../shared/types.ts';
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { loadFactionIndex } from '../data/load.ts';
import { listPoints } from '../model/points.ts';
import { DEFAULT_SITUATION, type Situation } from '../combat/engine.ts';
import {
  MATCH_TRIALS, armySummary, listAttackers, pairing, listTargets, matchJobs, pointsRemoved, woundShare,
  type MatchCell, type MatchTarget, type Phase,
} from '../combat/matchup.ts';
import { grantText } from '../combat/units.ts';
import { bonusText } from '../combat/detachment.ts';
import { useSaved } from './useSaved.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  lists: ArmyList[];
  index: DataIndex;
  onClose: () => void;
}

type Metric = 'wounds' | 'models' | 'destroy';

const pct = (p: number) => (p >= 0.995 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`);
/** "75 pts", or "75–85 pts" for identical units whose repeat copies cost more. */
const ptsText = (t: MatchTarget) => {
  const lo = Math.min(...t.pointsEach);
  const hi = Math.max(...t.pointsEach);
  return lo === hi ? `${lo} pts` : `${lo}–${hi} pts`;
};
const num = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

export function MatchupView({ list, f, lists, index, onClose }: Props) {
  const useField = useSaved(`matchup:${list.id}`);
  const others = lists.filter((l) => l.units.length);
  const [savedOpp, setOppId] = useField('opponent', '');
  const opponent = others.find((l) => l.id === savedOpp) ?? others.find((l) => l.id !== list.id) ?? others[0] ?? null;
  const factionName = (id: string) => index.factions.find((x) => x.id === id)?.name ?? id;

  const [phase, setPhase] = useField<Phase>('phase', 'shooting', (v) => v === 'shooting' || v === 'fight');
  const [halfRange, setHalfRange] = useField('halfRange', false);
  const [stationary, setStationary] = useField('stationary', false);
  const [cover, setCover] = useField('cover', false);
  const [charged, setCharged] = useField('charged', false);
  const [combine, setCombine] = useField('combine', true);
  const [detRules, setDetRules] = useField('detachmentRules', true);
  /** False: this list attacks the opponent. True: the opponent attacks this list. */
  const [swapped, setSwapped] = useField('swapped', false);
  const [metric, setMetric] = useField<Metric>('metric', 'wounds', (v) => v === 'wounds' || v === 'models' || v === 'destroy');
  const sit: Situation = useMemo(
    () => ({ ...DEFAULT_SITUATION, phase, halfRange, stationary, cover, charged }),
    [phase, halfRange, stationary, cover, charged],
  );

  // The opponent's faction data (for its datasheets and points).
  const [oppF, setOppF] = useState<FactionIndex | null>(null);
  useEffect(() => {
    let live = true;
    setOppF(null);
    if (opponent) loadFactionIndex(opponent.factionId).then((x) => live && setOppF(x)).catch(() => live && setOppF(null));
    return () => {
      live = false;
    };
  }, [opponent?.factionId]);

  const attackers = useMemo(
    () => (swapped ? (opponent && oppF ? listAttackers(opponent, oppF, combine, detRules) : []) : listAttackers(list, f, combine, detRules)),
    [swapped, list, f, opponent, oppF, combine, detRules],
  );
  const targets = useMemo(
    () => (swapped ? listTargets(list, f, combine) : opponent && oppF ? listTargets(opponent, oppF, combine) : []),
    [swapped, list, f, opponent, oppF, combine],
  );
  const sides = [
    { name: list.name, points: listPoints(list, f) },
    { name: opponent?.name ?? '—', points: opponent && oppF ? listPoints(opponent, oppF) : null },
  ];
  const [attSide, defSide] = swapped ? [sides[1]!, sides[0]!] : [sides[0]!, sides[1]!];
  const sideText = (x: { name: string; points: number | null }) => (x.points == null ? '' : ` (${x.points} pts)`);
  const jobs = useMemo(() => matchJobs(attackers, targets, sit), [attackers, targets, sit]);

  // Run every pairing in a background worker; results fill in as they arrive.
  const [cells, setCells] = useState<(MatchCell | undefined)[]>([]);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    setCells([]);
    if (!jobs.length) return;
    setRunning(true);
    const worker = new Worker(new URL('../combat/matchup.worker.ts', import.meta.url), { type: 'module' });
    const T = targets.length;
    worker.onmessage = (e: MessageEvent<{ cells: MatchCell[]; done: boolean }>) => {
      setCells((prev) => {
        const next = prev.slice();
        for (const c of e.data.cells) next[c.a * T + c.t] = c;
        return next;
      });
      if (e.data.done) {
        setRunning(false);
        worker.terminate();
      }
    };
    worker.postMessage({ jobs });
    return () => {
      worker.terminate();
      setRunning(false);
    };
  }, [jobs]);

  const cell = (a: number, t: number) => cells[a * targets.length + t];
  /** 0–1, for the cell's colour. */
  const value = (c: MatchCell, tg: MatchTarget) =>
    metric === 'destroy' ? c.destroyChance : metric === 'models' ? (tg.models ? c.meanKilled / tg.models : 0) : woundShare(c, tg);
  const cellText = (c: MatchCell, tg: MatchTarget) => (metric === 'models' ? num(c.meanKilled) : pct(value(c, tg)));
  const doneCount = cells.filter(Boolean).length;
  const complete = !running && jobs.length > 0 && doneCount === jobs.length;
  const summary = complete ? armySummary(attackers, targets, cell) : null;
  const copyLabel = (tg: MatchTarget, copy: number) => (tg.copies > 1 ? `${tg.label.replace(/ ×d+$/, '')} (unit ${copy + 1} of ${tg.copies})` : tg.label);
  const [selected, setSelected] = useState<{ a: number; t: number } | null>(null);
  useEffect(() => setSelected(null), [opponent?.id, phase, combine, swapped]);

  const bestTargets = attackers.map((att, a) => ({
    att,
    picks: targets
      .map((tg, t) => ({ tg, c: cell(a, t) }))
      .filter((x): x is { tg: MatchTarget; c: MatchCell } => !!x.c && !x.c.none)
      .sort((x, y) => pointsRemoved(y.c, y.tg) - pointsRemoved(x.c, x.tg))
      .slice(0, 3),
  }));
  const threats = targets.map((tg, t) => ({
    tg,
    picks: attackers
      .map((att, a) => ({ att, c: cell(a, t) }))
      .filter((x): x is { att: (typeof attackers)[number]; c: MatchCell } => !!x.c && !x.c.none)
      .sort((x, y) => y.c.destroyChance - x.c.destroyChance || woundShare(y.c, tg) - woundShare(x.c, tg))
      .slice(0, 3),
  }));

  const sel = selected && cell(selected.a, selected.t);
  const selAtt = selected ? attackers[selected.a] : undefined;
  const selTg = selected ? targets[selected.t] : undefined;
  const selPair = selAtt && selTg ? pairing(selAtt, selTg.target, sit) : null;
  const selWeapons = selPair?.weapons ?? [];
  /** Detachment attack bonuses the attacking list has (whichever units they apply to). */
  const sideBonuses = attackers[0]?.bonuses ?? [];
  const selGrants = (selAtt?.grants ?? []).filter((g) => !g.kind || g.kind === (phase === 'fight' ? 'Melee' : 'Ranged'));
  const phaseWord = phase === 'fight' ? 'melee' : 'ranged';

  return (
    <div className="combat-page">
      <header className="builder-head">
        <button className="ghost" onClick={onClose} title="Back to the list">← {list.name}</button>
        <h1 className="combat-title">List vs List</h1>
        <span className="spacer" />
        <ThemeSwitcher />
      </header>

      <div className="matchup">
        <section className="card matchup-controls">
          <div className="matchup-control-row">
            <label className="field">
              Opponent
              <select value={opponent?.id ?? ''} disabled={!others.length} onChange={(e) => setOppId(e.target.value)}>
                {!others.length && <option>No lists with units</option>}
                {others.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} · {factionName(l.factionId)}{l.id === list.id ? ' (this list)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="seg" role="radiogroup" aria-label="Attacking">
              {([[false, 'This list attacks'], [true, 'Opponent attacks']] as const).map(([v, text]) => (
                <button key={text} role="radio" aria-checked={swapped === v} className={swapped === v ? 'on' : ''} onClick={() => setSwapped(v)}>
                  {text}
                </button>
              ))}
            </div>
            <div className="seg" role="radiogroup" aria-label="Phase">
              {(['shooting', 'fight'] as const).map((ph) => (
                <button key={ph} role="radio" aria-checked={phase === ph} className={phase === ph ? 'on' : ''} onClick={() => setPhase(ph)}>
                  {ph === 'shooting' ? 'Shooting' : 'Fight'}
                </button>
              ))}
            </div>
            <div className="combat-checks">
              {phase === 'shooting' ? (
                <>
                  <Check label="Within half range" v={halfRange} set={setHalfRange} />
                  <Check label="Remained stationary" v={stationary} set={setStationary} />
                  <Check label="Targets in cover" v={cover} set={setCover} />
                </>
              ) : (
                <Check label="Charged this turn" v={charged} set={setCharged} />
              )}
              <Check label="Combine identical units" v={combine} set={setCombine} />
              <Check label="Detachment rules" v={detRules} set={setDetRules} />
            </div>
          </div>
          {detRules && sideBonuses.length > 0 && (
            <ul className="matchup-bonuses muted small">
              {sideBonuses.map((b, i) => <li key={i}>{bonusText(b)}</li>)}
            </ul>
          )}
          <p className="muted small">
            Every unit of <b>{attSide.name}</b>{sideText(attSide)} attacks every unit of <b>{defSide.name}</b>{sideText(defSide)}, {MATCH_TRIALS.toLocaleString()} simulated
            attacks each. Shooting uses every ranged weapon (pistols only on models with no other gun) in its best mode for each
            target; in the Fight phase each model uses its best melee weapon for the target. Everything is assumed in range and
            visible. Weapons get the abilities their unit's or Leaders' abilities give them (e.g. Sustained Hits from a Leader),
            and <b>Detachment rules</b> adds the attacking army's detachment bonuses that always apply (listed above when there
            are any). Targets get the invulnerable saves, Save, Wounds and Feel No Pain their wargear gives (e.g. storm shields);
            other unit abilities, detachment rules, stratagems and conditional effects aren't included.
          </p>
        </section>

        <section className="card matchup-matrix">
          <div className="matchup-matrix-head">
            <h2>
              {phase === 'shooting' ? 'Shooting' : 'Fight'}{' '}
              <span className="muted small">
                {running ? `simulating… ${doneCount}/${jobs.length}` : jobs.length ? `${jobs.length} pairings` : ''}
              </span>
            </h2>
            <div className="seg small" role="radiogroup" aria-label="Cells show">
              {([['wounds', 'Wounds lost'], ['models', 'Models destroyed'], ['destroy', 'Chance to destroy']] as const).map(([v, text]) => (
                <button key={v} role="radio" aria-checked={metric === v} className={metric === v ? 'on' : ''} onClick={() => setMetric(v)}>
                  {text}
                </button>
              ))}
            </div>
          </div>
          {!opponent ? (
            <p className="muted">Make another list with units to compare against.</p>
          ) : !oppF ? (
            <p className="muted">Loading {factionName(opponent.factionId)}…</p>
          ) : !attackers.length || !targets.length ? (
            <p className="muted">Both lists need units.</p>
          ) : (
            <>
              <div className="matchup-table-wrap">
                <table className="matchup-table">
                  <thead>
                    <tr>
                      <th className="corner"><span className="muted small">Attacker ↓ <b>{attSide.name}</b><br />Target → <b>{defSide.name}</b></span></th>
                      {targets.map((tg) => (
                        <th key={tg.uid} className="col-head" title={`${tg.label} · ${ptsText(tg)}${tg.copies > 1 ? ' each' : ''} · ${tg.wounds} wounds${tg.copies > 1 ? ' each' : ''}`}>
                          <span>{tg.label}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {attackers.map((att, a) => (
                      <tr key={att.uid}>
                        <th className="row-head" title={att.label}>{att.label}</th>
                        {targets.map((tg, t) => {
                          const c = cell(a, t);
                          const v = c && !c.none ? value(c, tg) : 0;
                          const isSel = selected?.a === a && selected.t === t;
                          return (
                            <td key={tg.uid} className={isSel ? 'sel' : ''}>
                              <button
                                className="matchup-cell"
                                style={{ '--heat': `${Math.round(Math.min(1, v) * 100)}%` } as CSSProperties}
                                disabled={!c || c.none}
                                title={
                                  !c ? 'Simulating…' : c.none ? `No ${phaseWord} weapons`
                                    : `${att.label} → ${tg.label}\n${num(c.meanWoundsLost)} of ${tg.wounds} wounds lost (median ${c.median}, 25th–75th ${c.p25}–${c.p75})\n${num(c.meanKilled)} of ${tg.models} models destroyed\n${pct(c.destroyChance)} chance to destroy`
                                }
                                onClick={() => setSelected(isSel ? null : { a, t })}
                              >
                                {!c ? '…' : c.none ? '–' : cellText(c, tg)}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">
                {metric === 'wounds'
                  ? 'Average share of the target unit’s wounds lost.'
                  : metric === 'models'
                    ? 'Average number of the target unit’s models destroyed (shaded by the share of the unit).'
                    : 'Chance to destroy the whole target unit.'} Click a
                cell for details.{combine && ' Identical units share a row or column (×N); figures are for one of them.'}
              </p>
              {sel && selAtt && selTg && (
                <div className="matchup-detail">
                  <h3>{selAtt.label} → {selTg.label}</h3>
                  {sel.none ? (
                    <p className="muted">No {phaseWord} weapons.</p>
                  ) : (
                    <>
                      <div className="combat-headline">
                        <div><b>{num(sel.meanWoundsLost)}</b><span className="muted small">of {selTg.wounds} wounds lost (average) · median {sel.median}, 25th–75th {sel.p25}–{sel.p75}</span></div>
                        <div><b>{num(sel.meanKilled)}</b><span className="muted small">of {selTg.models} models destroyed (average)</span></div>
                        <div><b>{pct(sel.destroyChance)}</b><span className="muted small">chance to destroy the unit</span></div>
                        <div><b>{Math.round(pointsRemoved(sel, selTg))}</b><span className="muted small">of {ptsText(selTg)} removed (by wounds lost){selTg.copies > 1 ? ', per unit' : ''}</span></div>
                      </div>
                      <p className="small"><span className="muted">Weapons: </span>{selWeapons.map((w) => `${w.count}× ${w.name}`).join(', ')}</p>
                      {selGrants.map((g, i) => <p key={i} className="small muted">{grantText(g)}</p>)}
                      {selPair?.bonuses.map((b, i) => <p key={`b${i}`} className="small muted">{bonusText(b)}</p>)}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {targets.length > 0 && attackers.length > 0 && (
          <>
            <section className="card matchup-summary">
              <h2>Army summary <span className="muted small">one {phase === 'shooting' ? 'Shooting' : 'Fight'} phase, every unit attacking</span></h2>
              {!summary ? (
                <p className="muted">{running ? 'Waiting for the simulations…' : 'Nothing to show.'}</p>
              ) : (
                <>
                  <div className="combat-headline">
                    <div>
                      <b>{Math.round(summary.points)}</b>
                      <span className="muted small">of {summary.totalPoints} pts of {defSide.name} removed (expected)</span>
                    </div>
                    <div>
                      <b>{pct(summary.totalPoints ? summary.points / summary.totalPoints : 0)}</b>
                      <span className="muted small">of the army{summary.idle ? ` · ${summary.idle} unit${summary.idle === 1 ? '' : 's'} with nothing to attack` : ''}</span>
                    </div>
                  </div>
                  <div className="combat-table-wrap">
                    <table className="combat-table">
                      <thead><tr><th>Attacker</th><th>Target</th><th>Wounds</th><th>Points</th></tr></thead>
                      <tbody>
                        {summary.assignments.map((x, i) => (
                          <tr key={i}>
                            <td>{attackers[x.a]!.label.replace(/ ×d+$/, '')}</td>
                            <td>{copyLabel(targets[x.t]!, x.targetCopy)}</td>
                            <td>{pct(x.share)}</td>
                            <td>{Math.round(x.points)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="muted small">
                    Each unit attacks one target with all its weapons. Units pick in turn, each taking the attack that removes the most
                    points not already removed by earlier picks. Points count by share of wounds lost, so a unit at half wounds counts
                    half. This adds averages, so it's a rough guide rather than a simulation of the whole phase.
                  </p>
                </>
              )}
            </section>
            <section className="card matchup-list matchup-best">
              <h2>Best targets <span className="muted small">most points removed</span></h2>
              <ul>
                {bestTargets.map(({ att, picks }) => (
                  <li key={att.uid}>
                    <div className="matchup-list-name">{att.label}</div>
                    {picks.length ? (
                      <ol>
                        {picks.map(({ tg, c }) => (
                          <li key={tg.uid}>
                            {tg.label} <span className="muted small">· {Math.round(pointsRemoved(c, tg))} pts · {pct(woundShare(c, tg))} wounds · {pct(c.destroyChance)} destroy</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted small">{running ? 'Simulating…' : `No ${phaseWord} weapons.`}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            <section className="card matchup-list matchup-threats">
              <h2>Biggest threats <span className="muted small">most likely to destroy each target</span></h2>
              <ul>
                {threats.map(({ tg, picks }) => (
                  <li key={tg.uid}>
                    <div className="matchup-list-name">{tg.label} <span className="muted small">{ptsText(tg)}{tg.copies > 1 ? ' each' : ''}</span></div>
                    {picks.length ? (
                      <ol>
                        {picks.map(({ att, c }) => (
                          <li key={att.uid}>
                            {att.label} <span className="muted small">· {pct(c.destroyChance)} destroy · {pct(woundShare(c, tg))} wounds</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted small">{running ? 'Simulating…' : 'Nothing can damage it.'}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function Check({ label, v, set }: { label: string; v: boolean; set: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
}
