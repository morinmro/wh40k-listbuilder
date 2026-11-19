import { useState } from 'react';
import type { DataIndex } from '../shared/types.ts';
import { BATTLE_SIZES, battleSize, newId, newList, type ArmyList, type BattleSizePoints } from '../model/list.ts';

interface Props {
  index: DataIndex;
  lists: ArmyList[];
  onOpen: (id: string) => void;
  onCreate: (l: ArmyList) => void;
  onDelete: (id: string) => void;
  onDuplicate: (l: ArmyList) => void;
}

export function Home({ index, lists, onOpen, onCreate, onDelete, onDuplicate }: Props) {
  const factions = index.factions.filter((f) => f.datasheetCount > 0);
  const [name, setName] = useState('');
  const [factionId, setFactionId] = useState(factions[0]?.id ?? '');
  const [points, setPoints] = useState<BattleSizePoints>(2000);
  const factionName = (id: string) => index.factions.find((f) => f.id === id)?.name ?? id;

  return (
    <main className="page">
      <header className="page-head">
        <h1>40k List Builder</h1>
        <p className="muted small">Data exported {index.sourceUpdated} · imported {new Date(index.generatedAt).toLocaleDateString()}</p>
      </header>

      <section className="card">
        <h2>New list</h2>
        <form
          className="new-list"
          onSubmit={(e) => {
            e.preventDefault();
            if (!factionId) return;
            onCreate(newList(factionId, name.trim() || `${factionName(factionId)} ${points}`, points));
            setName('');
          }}
        >
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My army" />
          </label>
          <label>
            Faction
            <select value={factionId} onChange={(e) => setFactionId(e.target.value)}>
              {factions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label>
            Battle size
            <select value={points} onChange={(e) => setPoints(Number(e.target.value) as BattleSizePoints)}>
              {BATTLE_SIZES.map((b) => <option key={b.points} value={b.points}>{b.name} ({b.points} pts)</option>)}
            </select>
          </label>
          <button type="submit" className="primary">Create</button>
        </form>
      </section>

      <section className="card">
        <h2>Your lists</h2>
        {lists.length === 0 ? (
          <p className="muted">No lists yet. They're saved in this browser.</p>
        ) : (
          <ul className="list-index">
            {[...lists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((l) => (
              <li key={l.id}>
                <button className="link" onClick={() => onOpen(l.id)}>{l.name}</button>
                <span className="muted small">
                  {factionName(l.factionId)} · {battleSize(l.battleSize).name} · {l.units.length} units · edited {new Date(l.updatedAt).toLocaleString()}
                </span>
                <span className="row-actions">
                  <button className="ghost" onClick={() => onDuplicate({ ...structuredClone(l), id: newId(), name: `${l.name} (copy)`, updatedAt: new Date().toISOString() })}>Duplicate</button>
                  <button className="ghost danger" onClick={() => { if (confirm(`Delete "${l.name}"? This can't be undone.`)) onDelete(l.id); }}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
