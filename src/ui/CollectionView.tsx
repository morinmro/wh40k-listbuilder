import { useMemo, useState } from 'react';
import type { DataIndex, Datasheet } from '../shared/types.ts';
import {
  addCountsAs, collectionSize, removeCountsAs, setOwned, type Collection, type CollectionEntry,
} from '../model/collection.ts';
import { BROWSER_GROUPS, browserGroupOf } from '../model/sections.ts';
import { datasheetChapter } from '../model/faction.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { useFactionIndex } from './useFactionIndex.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';

interface Props {
  index: DataIndex;
  collection: Collection;
  onChange: (fn: (c: Collection) => Collection) => void;
  onClose: () => void;
}

/**
 * The models you own, as whole units per datasheet, one faction at a time. A datasheet
 * can also "count as" others, from any faction (a magnetised kit, a proxy).
 */
export function CollectionView({ index, collection, onChange, onClose }: Props) {
  const factions = index.factions.filter((x) => x.datasheetCount > 0);
  const factionName = (id: string) => index.factions.find((x) => x.id === id)?.name ?? id;
  const [factionId, setFactionState] = useState(() => {
    const saved = loadPref('collectionFaction', '');
    return factions.some((x) => x.id === saved) ? saved : (factions[0]?.id ?? '');
  });
  const setFaction = (id: string) => {
    setFactionState(id);
    savePref('collectionFaction', id);
  };
  const f = useFactionIndex(factionId);
  const [query, setQuery] = useState('');
  const [showLegends, setShowLegends] = useState(() => loadPref('showLegends', false));
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const unitsIn = (fid: string) =>
    Object.entries(collection.owned).reduce((s, [id, n]) => s + (collection.entries[id]?.factionId === fid ? n : 0), 0);
  /** The chapter of a datasheet that shares its name with another (e.g. two Impulsors). */
  const twinChapter = (d: Datasheet) =>
    f && f.data.datasheets.filter((o) => o.name === d.name).length > 1 ? datasheetChapter(d, f.chapters) : null;
  const entryOf = (d: Datasheet): CollectionEntry => {
    const chapter = twinChapter(d);
    return { name: chapter ? `${d.name} (${chapter})` : d.name, factionId };
  };

  const q = query.trim().toLowerCase();
  const rows = (f?.data.datasheets ?? [])
    .filter((d) => (showLegends || !d.isLegends || collection.owned[d.id]) && (!ownedOnly || collection.owned[d.id]))
    .filter((d) => !q || d.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const groups = BROWSER_GROUPS.map((g) => ({ g, rows: rows.filter((d) => browserGroupOf(d) === g) })).filter((x) => x.rows.length);
  // Owned datasheets of this faction the current data no longer has (e.g. removed in an update).
  const gone = Object.keys(collection.owned).filter((id) => collection.entries[id]?.factionId === factionId && f && !f.data.datasheets.some((d) => d.id === id));

  return (
    <main className="page collection-page">
      <header className="page-head collection-head">
        <button className="ghost" onClick={onClose}>← Lists</button>
        <h1>Collection</h1>
        <span className="spacer" />
        <ThemeSwitcher />
      </header>

      <section className="card">
        <p className="muted small">
          How many units of each datasheet you own. Lists of a faction you've recorded units for show a note
          for anything the collection can't cover, and the unit picker can show owned units only.
          {' '}You own <b>{collectionSize(collection)}</b> unit{collectionSize(collection) === 1 ? '' : 's'} in all. Your collection is saved in this browser and
          in <b>Back up all</b>.
        </p>
        <div className="collection-controls">
          <label className="field">
            Faction
            <select value={factionId} onChange={(e) => { setFaction(e.target.value); setEditing(null); }}>
              {factions.map((x) => {
                const n = unitsIn(x.id);
                return <option key={x.id} value={x.id}>{x.name}{n ? ` (${n})` : ''}</option>;
              })}
            </select>
          </label>
          <input type="search" placeholder="Search units" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search units" />
          <label className="toggle small">
            <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} />
            Owned only
          </label>
          <label className="toggle small">
            <input
              type="checkbox"
              checked={showLegends}
              onChange={(e) => {
                setShowLegends(e.target.checked);
                savePref('showLegends', e.target.checked);
              }}
            />
            Show Legends
          </label>
        </div>
      </section>

      {!f ? (
        <p className="muted">Loading {factionName(factionId)}…</p>
      ) : (
        <section className="card">
          {gone.length > 0 && (
            <div className="collection-gone">
              <p className="warn small">Owned, but no longer in the data:</p>
              <ul className="browser-list">
                {gone.map((id) => (
                  <li key={id} className="collection-row">
                    <span>{collection.entries[id]?.name ?? id}</span>
                    <span className="muted small">{collection.owned[id]} owned</span>
                    <button className="ghost danger small" onClick={() => onChange((c) => setOwned(c, id, c.entries[id]!, 0))}>Remove</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {groups.length === 0 && <p className="muted">{ownedOnly ? 'No owned units match.' : 'No units match.'}</p>}
          {groups.map(({ g, rows: gr }) => (
            <div key={g} className="browser-section">
              <h3 className="collection-group">{g}</h3>
              <ul className="browser-list">
                {gr.map((d) => {
                  const n = collection.owned[d.id] ?? 0;
                  const targets = collection.countsAs[d.id] ?? [];
                  return (
                    <li key={d.id}>
                      <div className="collection-row">
                        <span className="collection-name">
                          {d.name}
                          {twinChapter(d) && <span className="tag">{twinChapter(d)}</span>}
                          {d.isLegends && <span className="tag legends">Legends</span>}
                          {targets.length > 0 && (
                            <span className="muted small"> · counts as {targets.map((t) => collection.entries[t]?.name ?? t).join(', ')}</span>
                          )}
                        </span>
                        <span className="stepper">
                          <button className="ghost small" aria-label={`One fewer ${d.name}`} disabled={!n} onClick={() => onChange((c) => setOwned(c, d.id, entryOf(d), n - 1))}>−</button>
                          <input
                            type="number"
                            min={0}
                            value={n}
                            aria-label={`${d.name} units owned`}
                            onChange={(e) => onChange((c) => setOwned(c, d.id, entryOf(d), Number(e.target.value)))}
                          />
                          <button className="ghost small" aria-label={`One more ${d.name}`} onClick={() => onChange((c) => setOwned(c, d.id, entryOf(d), n + 1))}>+</button>
                        </span>
                        <button
                          className="link small"
                          aria-expanded={editing === d.id}
                          onClick={() => setEditing(editing === d.id ? null : d.id)}
                          title="Datasheets these models can also be fielded as"
                          aria-label={`Counts as: datasheets ${d.name} can also be fielded as`}
                        >
                          Counts as…
                        </button>
                      </div>
                      {editing === d.id && (
                        <CountsAsEditor
                          index={index}
                          ds={d}
                          entry={entryOf(d)}
                          collection={collection}
                          onChange={onChange}
                          defaultFaction={factionId}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

function CountsAsEditor({ index, ds, entry, collection, onChange, defaultFaction }: {
  index: DataIndex;
  ds: Datasheet;
  entry: CollectionEntry;
  collection: Collection;
  onChange: (fn: (c: Collection) => Collection) => void;
  defaultFaction: string;
}) {
  const [factionId, setFactionId] = useState(defaultFaction);
  const f = useFactionIndex(factionId);
  const [target, setTarget] = useState('');
  const targets = collection.countsAs[ds.id] ?? [];
  const options = useMemo(
    () => (f?.data.datasheets ?? []).filter((d) => d.id !== ds.id && !targets.includes(d.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [f, ds.id, targets],
  );
  const factionName = (id: string) => index.factions.find((x) => x.id === id)?.name ?? id;
  const picked = options.find((d) => d.id === target);
  // Same-named datasheets (a chapter's own version, a Legends one) need telling apart.
  const label = (d: Datasheet) => {
    const twins = options.filter((o) => o.name === d.name);
    const chapter = twins.length > 1 && f ? datasheetChapter(d, f.chapters) : null;
    return d.name + (chapter ? ` (${chapter})` : '') + (d.isLegends ? ' (Legends)' : '');
  };

  return (
    <div className="counts-as">
      <p className="muted small">
        Each unit of {ds.name} you own can fill one place in a list as itself or as any of these.
        {!collection.owned[ds.id] && ' (You own none yet, so this has no effect until you add some.)'}
      </p>
      {targets.length > 0 && (
        <ul className="counts-as-list">
          {targets.map((t) => (
            <li key={t}>
              {collection.entries[t]?.name ?? t}
              <span className="muted small"> · {factionName(collection.entries[t]?.factionId ?? '')}</span>
              <button className="ghost small" aria-label={`Remove ${collection.entries[t]?.name ?? t}`} onClick={() => onChange((c) => removeCountsAs(c, ds.id, t))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="counts-as-add">
        <select value={factionId} onChange={(e) => { setFactionId(e.target.value); setTarget(''); }} aria-label="Faction of the datasheet">
          {index.factions.filter((x) => x.datasheetCount > 0).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Datasheet it counts as" disabled={!f}>
          <option value="">{f ? 'Choose a datasheet' : 'Loading…'}</option>
          {options.map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
        </select>
        <button
          className="primary small"
          disabled={!picked}
          onClick={() => {
            if (!picked) return;
            onChange((c) => addCountsAs(c, ds.id, entry, picked.id, { name: label(picked), factionId }));
            setTarget('');
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}
