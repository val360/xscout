import { memo } from 'react';
import { LayoutGrid, ListFilter, Monitor, Moon, Radio, RefreshCw, Sun, Zap } from 'lucide-react';
import { usePreferences } from '../prefs/PreferencesContext';
import type { AppView } from '../storage/preferences';

type TopBarProps = {
  variant: AppView;
  nodeCount?: number;
  busy: boolean;
  onRefreshAll: () => void;
  onOpenLists?: () => void;
};

const tabs = [
  { value: 'canvas', label: 'Canvas', Icon: LayoutGrid },
  { value: 'watts', label: 'Watts', Icon: Zap },
  { value: 'monitor', label: 'X Monitor', Icon: Radio },
] as const;

const themes = [
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'system', label: 'Match system theme', Icon: Monitor },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
] as const;

function ThemePicker() {
  const { theme, setTheme } = usePreferences();
  return (
    <div className="segmented" role="group" aria-label="Colour theme">
      {themes.map(({ value, label, Icon }) => (
        <button
          type="button"
          key={value}
          aria-pressed={theme === value}
          aria-label={label}
          title={label}
          onClick={(event) => {
            setTheme(value);
            event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
          }}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}

function TopBarComponent({ variant, nodeCount, busy, onRefreshAll, onOpenLists }: TopBarProps) {
  const { setView, resolvedTheme } = usePreferences();
  const refreshLabel = busy
    ? 'Refreshing…'
    : {
        canvas: 'Refresh all',
        watts: 'Refresh quotes',
        monitor: 'Refresh feed',
      }[variant];

  return (
    <header className="topbar">
      <h1 className="topbar__brand">
        <img src="/favicon.svg" width="34" height="34" alt="" />
        xscout
      </h1>
      <nav className="workspace-tabs" role="tablist" aria-label="Workspace">
        {tabs.map(({ value, label, Icon }) => (
          <button
            key={value}
            role="tab"
            aria-selected={variant === value}
            onClick={() => {
              // A saved view can also open with an empty hash.
              if (value === 'canvas' && !window.location.hash) setView(value);
              else window.location.hash = value === 'canvas' ? '' : value;
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <div className="topbar__actions">
        {onOpenLists && (
          <button className="button phone-lists" onClick={onOpenLists}>
            <ListFilter /> Lists
          </button>
        )}
        <button
          className="button topbar__refresh"
          onClick={onRefreshAll}
          disabled={nodeCount === 0 || busy}
          aria-label={refreshLabel}
          title={variant === 'canvas' ? 'Refresh every list on the canvas (R)' : refreshLabel}
        >
          <RefreshCw className={busy ? 'is-spinning' : undefined} />
          <span>{refreshLabel}</span>
        </button>
        <div className="desktop-theme">
          <ThemePicker />
        </div>
        <button
          className="icon-button phone-theme"
          aria-label="Choose theme"
          popoverTarget="theme-picker"
        >
          {resolvedTheme === 'dark' ? <Moon /> : <Sun />}
        </button>
        <div id="theme-picker" popover="auto">
          <ThemePicker />
        </div>
      </div>
    </header>
  );
}

export const TopBar = memo(TopBarComponent);
