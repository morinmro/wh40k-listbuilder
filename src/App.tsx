import { useCallback, useEffect, useRef, useState } from 'react';
import { DATA_FORMAT_VERSION, type DataIndex } from './shared/types.ts';
import { loadIndex } from './data/load.ts';
import { loadCollection, loadLists, loadPref, saveCollection, saveLists, savePref } from './data/storage.ts';
import type { Collection } from './model/collection.ts';
import { CollectionView } from './ui/CollectionView.tsx';
import type { ArmyList } from './model/list.ts';
import { Home } from './ui/Home.tsx';
import { Builder } from './ui/Builder.tsx';
import { MatchupView } from './ui/MatchupView.tsx';
import { CombatView } from './ui/CombatView.tsx';

type IndexState = { status: 'loading' } | { status: 'missing' } | { status: 'ok'; index: DataIndex };

export function App() {
  const [indexState, setIndexState] = useState<IndexState>({ status: 'loading' });
  const [lists, setLists] = useState<ArmyList[]>(() => loadLists());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [collection, setCollection] = useState<Collection>(() => loadCollection());
  /** List vs List, Combat or the collection, opened from the home page. */
  const [tool, setTool] = useState<'matchup' | 'combat' | 'collection' | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [collectionSaveFailed, setCollectionSaveFailed] = useState(false);
  // When lists or the collection last changed (not on first load), for the backup reminder.
  const loaded = useRef({ lists, collection });
  const [changedAt, setChangedAt] = useState<string | null>(() => loadPref<string | null>('changedAt', null));
  const [backedUpAt, setBackedUpAt] = useState<string | null>(() => loadPref<string | null>('backedUpAt', null));
  const markChanged = () => {
    const now = new Date().toISOString();
    setChangedAt(now);
    savePref('changedAt', now);
  };

  useEffect(() => {
    loadIndex()
      .then((index) => setIndexState({ status: 'ok', index }))
      .catch(() => setIndexState({ status: 'missing' }));
  }, []);

  useEffect(() => {
    setSaveFailed(!saveLists(lists));
    if (lists !== loaded.current.lists) markChanged();
  }, [lists]);

  useEffect(() => {
    setCollectionSaveFailed(!saveCollection(collection));
    if (collection !== loaded.current.collection) markChanged();
  }, [collection]);

  const updateActive = useCallback(
    (fn: (l: ArmyList) => ArmyList) =>
      setLists((ls) => ls.map((l) => (l.id === activeId ? { ...fn(l), updatedAt: new Date().toISOString() } : l))),
    [activeId],
  );

  if (indexState.status === 'loading') return <main className="page"><p className="muted">Loading data…</p></main>;
  if (indexState.status === 'missing')
    return (
      <main className="page">
        <h1>40k List Builder</h1>
        <p className="warn">
          No data found. Put the data extracts in <code>source-data/</code> and run <code>npm run import-data</code>.
        </p>
      </main>
    );

  const { index } = indexState;
  const active = lists.find((l) => l.id === activeId);

  return (
    <>
      {index.formatVersion !== DATA_FORMAT_VERSION && (
        <div className="banner warn">The imported data is from an older importer. Run <code>npm run import-data</code> again.</div>
      )}
      {saveFailed && <div className="banner warn">Couldn't save lists in this browser's storage. Export your list to keep it.</div>}
      {collectionSaveFailed && <div className="banner warn">Couldn't save your collection in this browser's storage. Use Back up all to keep it.</div>}
      {tool === 'collection' && !active ? (
        <CollectionView index={index} collection={collection} onChange={setCollection} onClose={() => setTool(null)} />
      ) : tool === 'matchup' && !active ? (
        <MatchupView lists={lists} index={index} backLabel="Lists" onClose={() => setTool(null)} onOpenList={setActiveId} />
      ) : tool === 'combat' && !active ? (
        <CombatView lists={lists} index={index} backLabel="Lists" onClose={() => setTool(null)} />
      ) : active ? (
        <Builder
          // A new list starts fresh (not inside the previous list's List vs List).
          key={active.id}
          list={active}
          lists={lists}
          collection={collection}
          index={index}
          onChange={updateActive}
          onClose={() => setActiveId(null)}
          // Opened from List vs List: back returns there.
          backLabel={tool === 'matchup' ? 'List vs List' : tool === 'combat' ? 'Combat' : 'Lists'}
          onOpenList={(id) => {
            setTool('matchup');
            setActiveId(id);
          }}
        />
      ) : (
        <Home
          index={index}
          lists={lists}
          collection={collection}
          onCollection={() => setTool('collection')}
          onReplaceCollection={setCollection}
          needsBackup={(lists.length > 0 || Object.keys(collection.owned).length > 0) && (!backedUpAt || (!!changedAt && changedAt > backedUpAt))}
          onBackedUp={() => {
            const now = new Date().toISOString();
            setBackedUpAt(now);
            savePref('backedUpAt', now);
          }}
          onOpen={setActiveId}
          onCreate={(l) => {
            setLists((ls) => [l, ...ls]);
            setActiveId(l.id);
          }}
          onDelete={(id) => setLists((ls) => ls.filter((l) => l.id !== id))}
          onDuplicate={(l) => setLists((ls) => [l, ...ls])}
          onImport={(imported) => setLists((ls) => [...imported, ...ls])}
          onMatchup={() => setTool('matchup')}
          onCombat={() => setTool('combat')}
        />
      )}
    </>
  );
}
