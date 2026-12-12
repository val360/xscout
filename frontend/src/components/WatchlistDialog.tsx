import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { useLists } from '../lists/ListsContext';
import { parseTickers } from '../storage/savedLists';

export function Dialog({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('[data-focus]')?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
            disabled={busy}
          >
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export type WatchlistDraft = { name: string; tickers: string[] };

export function WatchlistDialog({
  draft,
  onClose,
  onAdd,
}: {
  draft: WatchlistDraft;
  onClose: () => void;
  onAdd: (id: string, tickers: string[]) => void;
}) {
  const { createList } = useLists();
  const [name, setName] = useState(draft.name);
  const [tickers, setTickers] = useState(draft.tickers.join(', '));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await createList({
        name: name.trim(),
        tickers: [...new Set(parseTickers(tickers))],
      });
      onAdd(created.id, created.tickers);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create watchlist.');
      setBusy(false);
    }
  }

  return (
    <Dialog title="New watchlist" onClose={onClose} busy={busy}>
      <form className="create-list" onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input
            data-focus
            aria-label="New list name"
            placeholder="e.g. Growth stocks"
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            required
          />
        </label>
        <label className="field">
          <span>Tickers</span>
          <textarea
            aria-label="New list tickers"
            value={tickers}
            disabled={busy}
            placeholder="AAPL, MSFT, NVDA"
            onChange={(event) => setTickers(event.target.value)}
            rows={3}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="characters"
          />
          <small>Separate symbols with spaces or commas.</small>
        </label>
        {error && (
          <div className="banner banner--error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="button button--primary" disabled={busy || !name.trim()}>
            <Plus /> {busy ? 'Saving…' : 'Create watchlist'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
