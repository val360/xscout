import { memo, useEffect, useRef, useState } from 'react';
import {
  Cpu,
  Crosshair,
  HeartPulse,
  Keyboard,
  Landmark,
  Layers,
  Monitor,
  PanelLeftClose,
  Plus,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { LIST_DRAG_MIME } from '../canvas/constants';
import { useLists } from '../lists/ListsContext';
import { usePreferences } from '../prefs/PreferencesContext';
import { DEFAULT_PREFERENCES, DRAWER_MAX_WIDTH, DRAWER_MIN_WIDTH } from '../storage/preferences';
import { Dialog, type WatchlistDraft } from './WatchlistDialog';

const starters = [
  {
    name: 'Big Tech',
    tickers: ['AAPL', 'MSFT', 'GOOGL', 'META', 'AMZN'],
    Icon: Monitor,
    color: 'purple',
  },
  {
    name: 'Semiconductors',
    tickers: ['NVDA', 'AMD', 'TSM', 'AVGO', 'INTC'],
    Icon: Cpu,
    color: 'blue',
  },
  { name: 'Energy', tickers: ['XOM', 'CVX', 'COP', 'OXY'], Icon: Zap, color: 'orange' },
  { name: 'Financials', tickers: ['JPM', 'BAC', 'GS', 'MS', 'C'], Icon: Landmark, color: 'green' },
  { name: 'Healthcare', tickers: ['LLY', 'JNJ', 'UNH', 'ABBV'], Icon: HeartPulse, color: 'pink' },
];

const shortcuts = [
  ['Search watchlists', '/'],
  ['Toggle watchlists', '\\'],
  ['Refresh all', 'R'],
  ['Fit all cards', 'F'],
  ['Zoom in', '+'],
  ['Zoom out', '−'],
  ['Reset zoom', '0'],
];

type ListsDrawerProps = {
  pinnedListIds: Set<string>;
  onAddToCanvas: (listId: string, tickers: string[]) => void;
  onFocusList: (listId: string) => void;
  onCreate: (draft: WatchlistDraft) => void;
  mobile?: boolean;
};

function ListLabel({ name, tickers }: WatchlistDraft) {
  return (
    <span className="drawer__item-text">
      <strong>{name}</strong>
      <span>
        {tickers.slice(0, 3).join(', ') || 'No tickers'}
        {tickers.length > 3 && ` +${tickers.length - 3}`}
      </span>
    </span>
  );
}

function ListsDrawerComponent({
  pinnedListIds,
  onAddToCanvas,
  onFocusList,
  onCreate,
  mobile,
}: ListsDrawerProps) {
  const { status, lists, removeList, refresh } = useLists();
  const { drawerWidth, setDrawerWidth, setDrawerOpen } = usePreferences();
  const [query, setQuery] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [error, setError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const matches = ({ name, tickers }: WatchlistDraft) =>
    [name, ...tickers].some((value) => value.toLowerCase().includes(needle));
  const visibleLists = lists.filter(matches);
  const visibleStarters = starters.filter(
    (starter) => matches(starter) && !lists.some((list) => list.name === starter.name),
  );
  const ready = status === 'ready';

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]'))
        return;
      if ((event.target as HTMLElement)?.matches('input, textarea, select, [contenteditable]'))
        return;
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (event.key === '?') setShowKeys(true);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const handle = event.currentTarget;
    const startX = event.clientX;
    handle.setPointerCapture(event.pointerId);
    function onMove(moveEvent: PointerEvent) {
      const width = drawerWidth + moveEvent.clientX - startX;
      setDrawerWidth(Math.min(DRAWER_MAX_WIDTH, Math.max(DRAWER_MIN_WIDTH, width)));
    }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener(
      'lostpointercapture',
      () => handle.removeEventListener('pointermove', onMove),
      { once: true },
    );
  }

  return (
    <aside
      className="drawer"
      style={{ width: mobile ? undefined : drawerWidth }}
      aria-label="Ticker lists library"
    >
      {!mobile && (
        <header className="drawer__header">
          <h2>Watchlists {lists.length > 0 && <span className="chip">{lists.length}</span>}</h2>
          <button
            className="icon-button"
            aria-label="Hide lists panel"
            title="Hide lists panel (\)"
            onClick={() => setDrawerOpen(false)}
          >
            <PanelLeftClose />
          </button>
        </header>
      )}
      <div className="drawer__search">
        <Search />
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder="Search lists or tickers"
          aria-label="Search lists"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              setQuery('');
            }
          }}
        />
        {!mobile && !query && <kbd>/</kbd>}
      </div>
      <button
        type="button"
        className="button drawer__new"
        disabled={!ready}
        onClick={() => onCreate({ name: '', tickers: [] })}
      >
        <Plus /> New watchlist
      </button>
      <div className="drawer__content">
        {status === 'loading' && <p role="status">Loading watchlists…</p>}
        {(status === 'unavailable' || status === 'error') && (
          <div className="banner banner--warning">
            {status === 'unavailable'
              ? 'Connect a database with DATABASE_URL to save watchlists.'
              : 'Can’t load watchlists.'}
            <button className="button button--sm" onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        )}
        {error && (
          <div className="banner banner--error" role="alert">
            {error}
          </div>
        )}
        {ready && !visibleLists.length && !visibleStarters.length && (
          <p>No matches for “{query.trim()}”.</p>
        )}
        {visibleLists.map((list) => {
          const pinned = pinnedListIds.has(list.id);
          const confirming = pendingDelete === list.id;
          return (
            <div
              key={list.id}
              className={`drawer__item${pinned ? ' is-pinned' : ''}`}
              draggable={!mobile && !confirming}
              onDragStart={(event) => {
                event.dataTransfer.setData(LIST_DRAG_MIME, list.id);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              title={list.tickers.join(', ')}
            >
              {confirming ? (
                <>
                  <strong>Delete {list.name}?</strong>
                  <button
                    className="button button--danger button--sm"
                    onClick={() => {
                      setPendingDelete(null);
                      setError('');
                      void removeList(list.id).catch(() => setError('Could not delete watchlist.'));
                    }}
                  >
                    Delete
                  </button>
                  <button className="button button--sm" onClick={() => setPendingDelete(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <>
                  <button
                    aria-label={
                      pinned ? `Show ${list.name} on the canvas` : `Add ${list.name} to canvas`
                    }
                    className="drawer__open"
                    onClick={() =>
                      pinned ? onFocusList(list.id) : onAddToCanvas(list.id, list.tickers)
                    }
                  >
                    <Layers />
                    <ListLabel {...list} />
                    {pinned ? <Crosshair /> : <Plus />}
                  </button>
                  <button
                    className="icon-button icon-button--danger"
                    onClick={() => setPendingDelete(list.id)}
                    aria-label={`Delete ${list.name}`}
                    title="Delete watchlist"
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
          );
        })}
        {visibleStarters.length > 0 && (
          <section className="starters">
            <h3>Starter lists</h3>
            {visibleStarters.map(({ name, tickers, Icon, color }) => (
              <button
                key={name}
                aria-label={`Start with ${name}`}
                className="drawer__open"
                title={tickers.join(', ')}
                disabled={!ready}
                onClick={() => onCreate({ name, tickers })}
              >
                <span className={`starter-icon starter-icon--${color}`}>
                  <Icon />
                </span>
                <ListLabel name={name} tickers={tickers} />
                <Plus />
              </button>
            ))}
          </section>
        )}
      </div>
      {!mobile && (
        <>
          <button className="drawer__keys" onClick={() => setShowKeys(true)}>
            <Keyboard /> Keyboard shortcuts <kbd>?</kbd>
          </button>
          {showKeys && (
            <Dialog title="Keyboard shortcuts" onClose={() => setShowKeys(false)}>
              <dl className="shortcuts">
                {shortcuts.map(([task, key]) => (
                  <div key={key}>
                    <dt>{task}</dt>
                    <dd>
                      <kbd>{key}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </Dialog>
          )}
          <div
            className="drawer__resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize lists panel"
            onPointerDown={startResize}
            onDoubleClick={() => setDrawerWidth(DEFAULT_PREFERENCES.drawerWidth)}
          />
        </>
      )}
    </aside>
  );
}

// Panning the canvas shouldn't repaint the entire library.
export const ListsDrawer = memo(ListsDrawerComponent);
