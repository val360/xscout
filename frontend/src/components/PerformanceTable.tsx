import { useState } from 'react';
import type { PerformanceRow } from '../api/watchlists';
import { parseTickers } from '../storage/savedLists';
import { useModifierZoom } from '../canvas/useModifierZoom';
import { ChevronDown, Plus, X } from 'lucide-react';

type PerformanceTableProps = {
  rows: PerformanceRow[];
  compact: boolean;
  pendingTickers?: string[];
  onAddTicker?: (raw: string) => void;
  onRemoveTicker?: (ticker: string) => void;
};

const performanceColumns = [
  ['1D', 'change1d', 'change1dClass'],
  ['5D', 'change5d', 'change5dClass'],
  ['2W', 'change2w', 'change2wClass'],
  ['1M', 'change1m', 'change1mClass'],
  ['3M', 'change3m', 'change3mClass'],
  ['6M', 'change6m', 'change6mClass'],
  ['1Y', 'change1y', 'change1yClass'],
  ['5Y', 'change5y', 'change5yClass'],
] as const;

export function PerformanceTable({
  rows,
  onAddTicker,
  onRemoveTicker,
  compact,
  pendingTickers,
}: PerformanceTableProps) {
  const [draft, setDraft] = useState('');
  const [period, setPeriod] = useState(0);
  const periods = compact ? [performanceColumns[period]] : performanceColumns;
  const scrollRef = useModifierZoom<HTMLDivElement>();

  function submitAdd() {
    const trimmed = draft.trim();
    if (!trimmed || !onAddTicker) {
      return;
    }
    onAddTicker(trimmed);
    setDraft('');
  }

  if (rows.length === 0 && !onAddTicker) {
    return <div className="empty">No stock data to display yet.</div>;
  }

  function removeButton(ticker: string) {
    return (
      onRemoveTicker && (
        <button
          type="button"
          className="performance-table__remove nodrag"
          aria-label={`Remove ${ticker}`}
          title={`Remove ${ticker}`}
          onClick={() => onRemoveTicker(ticker)}
        >
          <X />
        </button>
      )
    );
  }

  return (
    <>
      <div className="table-wrap nodrag nowheel" ref={scrollRef}>
        <table className="performance-table" aria-label="Watchlist performance">
          <thead>
            <tr>
              <th scope="col">Ticker</th>
              <th scope="col">Price</th>
              {compact ? (
                <>
                  <th scope="col">
                    <label className="period-picker">
                      {periods[0][0]} <ChevronDown />
                      <select
                        aria-label="Performance period"
                        value={period}
                        onChange={(event) => setPeriod(Number(event.target.value))}
                      >
                        {performanceColumns.map(([label], index) => (
                          <option key={label} value={index}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </th>
                  <th scope="col" aria-label="Actions" />
                </>
              ) : (
                <>
                  <th scope="col">Mkt Cap</th>
                  {periods.map(([label]) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {/* Reserve the final row heights before scrolling a new phone card into view. */}
            {!rows.length &&
              pendingTickers?.map((ticker, index) => (
                <tr className="pending-quote" key={`${ticker}-${index}`}>
                  <td>
                    <strong>{ticker}</strong>
                  </td>
                  <td />
                  {!compact && <td />}
                  {periods.map(([label]) => (
                    <td key={label} />
                  ))}
                  {compact && <td />}
                </tr>
              ))}
            {rows.map((row) => (
              <tr key={row.ticker}>
                <td>
                  <div className="performance-table__ticker">
                    <strong>{row.ticker}</strong>
                    {!compact && removeButton(row.ticker)}
                  </div>
                  {compact && <small>Cap {row.marketCap}</small>}
                </td>
                <td>{row.price}</td>
                {!compact && <td>{row.marketCap}</td>}
                {periods.map(([label, valueKey, classKey]) => (
                  <td key={label} className={row[classKey]}>
                    <span>{row[valueKey]}</span>
                  </td>
                ))}
                {compact && <td>{removeButton(row.ticker)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !pendingTickers?.length && (
          <div className="performance-table__empty-hint">
            No quotes yet. Add a ticker or refresh this list.
          </div>
        )}
      </div>
      {onAddTicker && (
        <form
          className="performance-table__add-wrap nodrag"
          onSubmit={(event) => {
            event.preventDefault();
            submitAdd();
          }}
        >
          <input
            className="performance-table__add-input"
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Ticker symbol to add"
            placeholder="Add ticker…"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button
            className="button button--sm performance-table__add-button nodrag"
            type="submit"
            disabled={!parseTickers(draft).length}
          >
            <Plus />
            Add
          </button>
        </form>
      )}
    </>
  );
}
