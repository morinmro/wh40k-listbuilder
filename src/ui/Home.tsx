import { useEffect, useMemo, useRef, useState } from 'react';
import { backupFilename, backupText, dedupeNames, parseBackup } from '../export/backup.ts';
import { downloadFile } from '../export/text.ts';
import { buildImportedList, findFaction, parseListText } from '../export/importText.ts';
import { LIST_PAGE_ROUTE, listPageUrl, parseListPage } from '../export/importLink.ts';
import type { DataIndex } from '../shared/types.ts';
import { BATTLE_SIZES, battleSize, newId, newList, type ArmyList, type BattleSizePoints } from '../model/list.ts';
import { FactionIndex } from '../model/faction.ts';
import { listPoints } from '../model/points.ts';
import { loadFactionIndex } from '../data/load.ts';
import { loadPref, savePref } from '../data/storage.ts';
import { collectionSize, type Collection } from '../model/collection.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { Motto } from './Motto.tsx';

interface Props {
  index: DataIndex;
  lists: ArmyList[];
  collection: Collection;
  /** Open the collection page. */
  onCollection: () => void;
  onReplaceCollection: (c: Collection) => void;
  /** Lists or the collection changed since the last "Back up all" (or there never was one). */
  needsBackup: boolean;
  onBackedUp: () => void;
  onOpen: (id: string) => void;
  onCreate: (l: ArmyList) => void;
  onDelete: (id: string) => void;
  onDuplicate: (l: ArmyList) => void;
  onImport: (lists: ArmyList[]) => void;
  /** Open List vs List. */
  onMatchup: () => void;
  /** Open the Combat calculator. */
  onCombat: () => void;
}

/** Points totals per list. Loads only the factions the lists use (cached by loadFaction). */
function useListPoints(lists: ArmyList[]): Map<string, number | null> {
  const [byFaction, setByFaction] = useState<Map<string, FactionIndex | null>>(new Map());
  const factionIds = [...new Set(lists.map((l) => l.factionId))].sort().join(',');
  useEffect(() => {
    let live = true;
    const ids = factionIds ? factionIds.split(',') : [];
    Promise.all(ids.map((id) => loadFactionIndex(id).then((fi) => [id, fi] as const).catch(() => [id, null] as const)))
      .then((pairs) => live && setByFaction(new Map(pairs)));
    return () => {
      live = false;
    };
  }, [factionIds]);
  return useMemo(() => {
    const m = new Map<string, number | null>();
    for (const l of lists) {
      const f = byFaction.get(l.factionId);
      m.set(l.id, f ? listPoints(l, f) : null);
    }
    return m;
  }, [lists, byFaction]);
}

export function Home({
  index, lists, collection, onCollection, onReplaceCollection, needsBackup, onBackedUp,
  onOpen, onCreate, onDelete, onDuplicate, onImport, onMatchup, onCombat,
}: Props) {
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = async (file: File) => {
    const result = parseBackup(await file.text());
    if ('error' in result) {
      setImportMsg({ ok: false, text: result.error });
      return;
    }
    const known = new Set(index.factions.map((x) => x.id));
    const usable = result.lists.filter((l) => known.has(l.factionId));
    const skipped = result.lists.length - usable.length;
    if (usable.length) onImport(dedupeNames(usable, lists));
    // A collection in the file replaces the saved one: ask first unless there's none yet.
    let collectionNote = '';
    if (result.collection) {
      const units = collectionSize(result.collection);
      const replace =
        !Object.keys(collection.owned).length ||
        confirm(`This file has a model collection (${units} units). Replace your current collection (${collectionSize(collection)} units) with it?`);
      if (replace) onReplaceCollection(result.collection);
      collectionNote = replace ? ` Collection restored (${units} units).` : ' Kept your current collection.';
    }
    setImportMsg({
      ok: usable.length > 0 || !!result.collection,
      text: `Imported ${usable.length} list${usable.length === 1 ? '' : 's'}` + (skipped ? `; skipped ${skipped} for factions not in your data` : '') + '.' + collectionNote,
    });
  };
  const [textOpen, setTextOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [textResult, setTextResult] = useState<{ ok: boolean; text: string; notes: string[]; listId?: string } | null>(null);
  /** Import list text; true when a list was added. */
  const importText = async (text: string, extra: { author?: string | null; event?: string | null } = {}) => {
    const parsed = parseListText(text);
    const factionId = findFaction(parsed, index);
    if (!factionId) {
      setTextResult({ ok: false, text: 'No faction found: one of the lines after the list name should name a faction in your data.', notes: [] });
      return false;
    }
    try {
      const f = await loadFactionIndex(factionId);
      const { list, notes } = buildImportedList(parsed, f);
      const [named] = dedupeNames([{ ...list, author: extra.author ?? null, event: extra.event ?? null }], lists);
      onImport([named!]);
      const by = [extra.author && `by ${extra.author}`, extra.event].filter(Boolean).join(', ');
      setTextResult({
        ok: true,
        text: `Imported "${named!.name}"${by ? ` (${by})` : ''} with ${list.units.length} unit${list.units.length === 1 ? '' : 's'}.`,
        notes,
        listId: named!.id,
      });
      return true;
    } catch (e) {
      setTextResult({ ok: false, text: `Couldn't load the faction's data: ${(e as Error).message}`, notes: [] });
      return false;
    }
  };
  const [link, setLink] = useState('');
  const [fetching, setFetching] = useState(false);
  const importLink = async () => {
    const url = listPageUrl(link);
    if (!url) {
      setTextResult({ ok: false, text: 'That isn’t a listhammer.info list link (https://listhammer.info/list/…).', notes: [] });
      return;
    }
    setFetching(true);
    setTextResult(null);
    try {
      const r = await fetch(`${LIST_PAGE_ROUTE}?url=${encodeURIComponent(url)}`);
      const body = await r.text();
      if (!r.ok) {
        setTextResult({
          ok: false,
          text: r.status === 404 ? 'Link import needs the app running with npm run dev.' : `Couldn't fetch the list: ${body}`,
          notes: [],
        });
        return;
      }
      const page = parseListPage(body);
      if (!page) {
        setTextResult({ ok: false, text: 'No list found on that page. Use its Copy list button and paste the text below instead.', notes: [] });
        return;
      }
      if (await importText(page.text, page)) setLink('');
    } catch (e) {
      setTextResult({ ok: false, text: `Couldn't fetch the list: ${(e as Error).message}`, notes: [] });
    } finally {
      setFetching(false);
    }
  };
  const factions = index.factions.filter((f) => f.datasheetCount > 0);
  const totals = useListPoints(lists);
  const [name, setName] = useState('');
  const [factionId, setFactionId] = useState(factions[0]?.id ?? '');
  const [points, setPoints] = useState<BattleSizePoints>(2000);
  const factionName = (id: string) => index.factions.find((f) => f.id === id)?.name ?? id;
  // The Author for new lists, remembered between visits.
  const [author, setAuthorState] = useState(() => loadPref('defaultAuthor', ''));
  const setAuthor = (v: string) => {
    setAuthorState(v);
    savePref('defaultAuthor', v);
  };

  // Filters for the list of lists (remembered). '' = any; NONE = lists without one.
  const [filter, setFilterState] = useState(() => loadPref<ListFilter>('listFilter', { author: '', event: '', faction: '' }));
  const setFilter = (patch: Partial<ListFilter>) =>
    setFilterState((cur) => {
      const next = { ...cur, ...patch };
      savePref('listFilter', next);
      return next;
    });
  const authors = distinct(lists.map((l) => l.author));
  const events = distinct(lists.map((l) => l.event));
  const listFactions = distinct(lists.map((l) => l.factionId)).sort((a, b) => factionName(a).localeCompare(factionName(b)));
  const matchesField = (want: string, have: string | null | undefined) => !want || (want === NONE ? !have : have === want);
  const shown = lists
    .filter((l) => matchesField(filter.author, l.author) && matchesField(filter.event, l.event) && (!filter.faction || l.factionId === filter.faction))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const filtering = !!(filter.author || filter.event || filter.faction);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>40k List Builder</h1>
          <p className="home-motto"><Motto /></p>
          <p className="muted small">Data exported {index.sourceUpdated} · imported {new Date(index.generatedAt).toLocaleDateString()}</p>
        </div>
        <ThemeSwitcher />
      </header>

      <section className="card">
        <h2>New list</h2>
        <form
          className="new-list"
          onSubmit={(e) => {
            e.preventDefault();
            if (!factionId) return;
            onCreate({ ...newList(factionId, name.trim() || `${factionName(factionId)} ${points}`, points), author: author.trim() || null });
            setName('');
          }}
        >
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My army" />
          </label>
          <label>
            Author
            <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Optional" title="Remembered for new lists" />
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
        <div className="lists-head">
          <h2>Your lists</h2>
          <span className="row-actions">
            <button className="ghost" onClick={onCollection} title="The models you own">
              Collection{collectionSize(collection) ? ` (${collectionSize(collection)})` : ''}
            </button>
            <button className="ghost" onClick={onCombat} title="Simulate one unit attacking another">Combat</button>
            <button
              className="ghost"
              disabled={!lists.some((l) => l.units.length)}
              onClick={onMatchup}
              title="Simulate every unit of one list attacking every unit of another"
            >
              List vs List
            </button>
            <button className="ghost" aria-expanded={textOpen} onClick={() => setTextOpen((o) => !o)}>Import text or link</button>
            <button className="ghost" onClick={() => fileInput.current?.click()}>Import (.json)</button>
            <button
              className="ghost"
              disabled={!lists.length && !collectionSize(collection)}
              title="Save every list and your collection to a file"
              onClick={() => {
                downloadFile(backupFilename(lists, true), backupText(lists, collection), 'application/json');
                onBackedUp();
              }}
            >
              Back up all
            </button>
          </span>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = '';
            }}
          />
        </div>
        {needsBackup && (
          <p className="warn small backup-reminder">
            Your lists and collection are saved only in this browser, and they've changed since your last backup.
            Use <b>Back up all</b> to keep a copy in a file.
          </p>
        )}
        {importMsg && <p className={importMsg.ok ? 'good small' : 'bad small'}>{importMsg.text}</p>}
        {textOpen && (
          <div className="import-text">
            <form
              className="import-link"
              onSubmit={(e) => {
                e.preventDefault();
                void importLink();
              }}
            >
              <label className="field">
                Link to a list on listhammer.info
                <input type="url" value={link} placeholder="https://listhammer.info/list/…" onChange={(e) => setLink(e.target.value)} />
              </label>
              <button type="submit" className="primary" disabled={!link.trim() || fetching}>{fetching ? 'Fetching…' : 'Import link'}</button>
            </form>
            <p className="muted small">The app fetches just that page, when you click. Author and Event are filled in from it.</p>
            <label className="field">
              Or paste a list in the official app's text format
              <textarea
                value={pasted}
                rows={10}
                spellCheck={false}
                placeholder={'My list (2,000 Points)\nFaction\nDetachment (1 Detachment Point)\n...'}
                onChange={(e) => setPasted(e.target.value)}
              />
            </label>
            <span className="row-actions">
              <button className="primary" disabled={!pasted.trim()} onClick={() => void importText(pasted).then((ok) => ok && setPasted(''))}>Import</button>
              <button className="ghost" onClick={() => { setTextOpen(false); setTextResult(null); }}>Close</button>
            </span>
          </div>
        )}
        {textResult && (
          <div className="import-result small">
            <p className={textResult.ok ? 'good' : 'bad'}>
              {textResult.text}{' '}
              {textResult.listId && <button className="link" onClick={() => onOpen(textResult.listId!)}>Open it</button>}
            </p>
            {textResult.ok && (textResult.notes.length ? (
              <>
                <p className="muted">Check these:</p>
                <ul>{textResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </>
            ) : <p className="muted">Everything matched the text, including points.</p>)}
          </div>
        )}
        {lists.length > 1 && (
          <div className="list-filters">
            <FilterSelect label="Author" value={filter.author} options={authors} none="No author" set={(v) => setFilter({ author: v })} />
            <FilterSelect label="Event" value={filter.event} options={events} none="No event" set={(v) => setFilter({ event: v })} />
            <FilterSelect
              label="Faction"
              value={filter.faction}
              options={listFactions}
              optionText={factionName}
              set={(v) => setFilter({ faction: v })}
            />
            {filtering && (
              <span className="muted small">
                {shown.length} of {lists.length} lists{' '}
                <button className="link" onClick={() => setFilter({ author: '', event: '', faction: '' })}>Show all</button>
              </span>
            )}
          </div>
        )}
        {lists.length === 0 ? (
          <p className="muted">No lists yet. They're saved in this browser.</p>
        ) : !shown.length ? (
          <p className="muted">No lists match these filters.</p>
        ) : (
          <ul className="list-index">
            {shown.map((l) => (
              <li key={l.id}>
                <button className="link" onClick={() => onOpen(l.id)}>{l.name}</button>
                {(() => {
                  const total = totals.get(l.id);
                  const over = total != null && total > l.battleSize;
                  return (
                    <span className={`list-points ${over ? 'bad' : ''}`} title={over ? `${total! - l.battleSize} pts over the limit` : undefined}>
                      <b>{total == null ? '…' : total}</b>/{l.battleSize}
                    </span>
                  );
                })()}
                <span className="muted small">
                  {factionName(l.factionId)} · {battleSize(l.battleSize).name} · {l.units.length} units
                  {l.author && <> · by {l.author}</>}
                  {l.event && <> · {l.event}</>} · edited {new Date(l.updatedAt).toLocaleString()}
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

      <footer className="site-footer muted small">
        Unofficial fan project, not affiliated with or endorsed by Games Workshop. Warhammer 40,000 and
        related names are trademarks of Games Workshop Limited. Free software under the GNU GPL v3.
      </footer>
    </main>
  );
}

interface ListFilter {
  author: string;
  event: string;
  faction: string;
}
/** Filter value for lists that have no author / event. */
const NONE = '\u0000none';
const distinct = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));

function FilterSelect({ label, value, options, none, optionText, set }: {
  label: string;
  value: string;
  options: string[];
  /** Offer "lists without one" under this name. */
  none?: string;
  optionText?: (v: string) => string;
  set: (v: string) => void;
}) {
  // A saved filter for a value no list has any more still shows, so it can be cleared.
  const all = value && value !== NONE && !options.includes(value) ? [...options, value] : options;
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">All</option>
        {all.map((o) => <option key={o} value={o}>{optionText ? optionText(o) : o}</option>)}
        {none && <option value={NONE}>{none}</option>}
      </select>
    </label>
  );
}
