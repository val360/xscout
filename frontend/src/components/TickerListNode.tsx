import { memo, useEffect, useState } from 'react';
import { NodeResizer, useStore, type NodeProps } from '@xyflow/react';
import type { PerformanceRow } from '../api/watchlists';
import { MIN_NODE_HEIGHT, MIN_NODE_WIDTH } from '../canvas/constants';
import { useNodeActions } from '../canvas/NodeActionsContext';
import { PerformanceTable } from './PerformanceTable';
import { ArrowDown, ArrowUp, ChevronRight, GripVertical, RefreshCw, X } from 'lucide-react';

export type TickerListStatus = 'idle' | 'loading' | 'ready' | 'error';

// Node `data` carries the layout id plus _derived_ list content (name,
// tickers) supplied by `App.tsx` from the lists context. Mutations go through
// `useNodeActions`, which keeps this object's identity stable across canvas
// interactions.
export type TickerListNodeData = {
  listId: string;
  name: string;
  tickers: string[];
  rows: PerformanceRow[];
  errors: string[];
  status: TickerListStatus;
  updatedAt?: number;
  missing?: boolean;
} & Record<string, unknown>;

function formatUpdatedAt(timestamp: number | undefined): string {
  if (!timestamp) {
    return 'Not loaded yet';
  }
  const time = new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Updated ${time}`;
}

export function TickerCard({
  id,
  data: nodeData,
  selected,
  compact = false,
}: {
  id: string;
  data: TickerListNodeData;
  selected?: boolean;
  compact?: boolean;
}) {
  const actions = useNodeActions();
  const [name, setName] = useState(nodeData.name);

  useEffect(() => {
    setName(nodeData.name);
  }, [nodeData.name]);

  const loading = nodeData.status === 'loading';

  function commitName() {
    const cleaned = name.trim();
    if (!cleaned) {
      setName(nodeData.name);
      return;
    }
    if (cleaned === nodeData.name) {
      return;
    }
    actions.rename(nodeData.listId, cleaned);
  }

  return (
    <article
      id={`card-${id}`}
      className={`ticker-node${loading ? ' is-loading' : ''}`}
      data-selected={selected}
    >
      <span className="ticker-node__progress" aria-hidden="true" />

      <header className="ticker-node__header" title={compact ? undefined : 'Drag to move'}>
        {!compact && <GripVertical className="ticker-node__grip" />}
        <input
          className="ticker-node__title nodrag"
          aria-label="Ticker list name"
          value={name}
          spellCheck={false}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              setName(nodeData.name);
              event.currentTarget.blur();
            }
          }}
        />
        <span className="chip" title={nodeData.tickers.join(', ') || 'No tickers yet'}>
          {nodeData.tickers.length}
        </span>
        <div className="ticker-node__actions nodrag">
          <button
            className="icon-button"
            type="button"
            disabled={loading || nodeData.missing}
            aria-label="Refresh performance data"
            title="Refresh performance"
            onClick={() => actions.refresh(id)}
          >
            <RefreshCw className={loading ? 'is-spinning' : undefined} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label={`Remove ${nodeData.name || 'this list'} from the canvas`}
            title="Remove from canvas (the list stays in your library)"
            onClick={() => actions.remove(id)}
          >
            <X />
          </button>
        </div>
      </header>

      <p className="ticker-node__meta" aria-live="polite">
        {loading ? 'Refreshing…' : formatUpdatedAt(nodeData.updatedAt)}
      </p>

      {nodeData.missing ? (
        <div className="banner banner--error">This list is no longer in your library.</div>
      ) : null}

      {nodeData.errors.length > 0 ? (
        <div className="banner banner--error nodrag nowheel">
          {nodeData.errors.map((error) => (
            <div key={error}>{error}</div>
          ))}
        </div>
      ) : null}

      <PerformanceTable
        compact={compact}
        pendingTickers={loading ? nodeData.tickers : undefined}
        rows={nodeData.rows}
        onAddTicker={
          nodeData.missing ? undefined : (raw) => actions.addTickers(id, nodeData.listId, raw)
        }
        onRemoveTicker={
          nodeData.missing
            ? undefined
            : (ticker) => actions.removeTicker(id, nodeData.listId, ticker)
        }
      />
    </article>
  );
}

// An 880px table scales down to ~5px text on a phone. Keep the actual node
// geometry for dragging, but show a tappable summary until the user zooms in.
function CardOverview({ data, onOpen }: { data: TickerListNodeData; onOpen: () => void }) {
  const up = data.rows.filter((row) => row.change1dClass === 'positive').length;
  const down = data.rows.filter((row) => row.change1dClass === 'negative').length;
  return (
    <div className="card-overview">
      <div className="overview-grip">
        <GripVertical />
      </div>
      <button className="nodrag" onClick={onOpen} aria-label={`Open ${data.name} in stack`}>
        <strong>{data.name}</strong>
        <span>{data.tickers.join(' · ') || 'No tickers'}</span>
        <span className="overview-moves">
          {data.status === 'loading' ? (
            'Refreshing…'
          ) : !data.rows.length ? (
            'No quotes'
          ) : (
            <>
              1D
              <span className="positive">
                <ArrowUp /> {up}
              </span>
              <span className="negative">
                <ArrowDown /> {down}
              </span>
            </>
          )}
        </span>
        <ChevronRight />
      </button>
    </div>
  );
}

function TickerListNodeComponent({ id, data, selected }: NodeProps) {
  const { openInStack } = useNodeActions();
  const zoomedOut = useStore((state) => state.transform[2] < 0.8);
  return (
    <div className="node-shell">
      <NodeResizer minWidth={MIN_NODE_WIDTH} minHeight={MIN_NODE_HEIGHT} />
      {openInStack && zoomedOut ? (
        <CardOverview data={data as TickerListNodeData} onOpen={() => openInStack(id)} />
      ) : (
        <TickerCard id={id} data={data as TickerListNodeData} selected={selected} />
      )}
    </div>
  );
}

export const TickerListNode = memo(TickerListNodeComponent);
