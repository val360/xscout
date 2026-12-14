import { MiniMap, Panel, useReactFlow, useStore } from '@xyflow/react';
import { usePreferences } from '../prefs/PreferencesContext';
import { MAX_ZOOM, MIN_ZOOM, VIEWPORT_TWEEN_MS } from '../canvas/constants';
import { ChevronDown, Map, Minus, Mouse, PanelLeftOpen, Plus, Scan } from 'lucide-react';

type CanvasControlsProps = { canFitView: boolean; docked?: boolean };

export function CanvasControls({ canFitView, docked = false }: CanvasControlsProps) {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  // Subscribe to whole percentage points so a continuous zoom gesture only
  // re-renders this panel when the readout actually changes.
  const zoomPercent = useStore((state) => Math.round(state.transform[2] * 100));
  const { showMinimap, setShowMinimap, scrollMode, setScrollMode, setDrawerOpen } = usePreferences();

  const zoom = zoomPercent / 100;
  const tween = { duration: VIEWPORT_TWEEN_MS };

  const controls = (
    <>
      <div className="canvas-controls__group">
        <button
          type="button"
          className="icon-button"
          onClick={() => zoomOut(tween)}
          disabled={zoom <= MIN_ZOOM + 0.001}
          aria-label="Zoom out"
          title="Zoom out  ( − )"
        >
          <Minus />
        </button>
        <button
          type="button"
          className="canvas-controls__zoom"
          onClick={() => zoomTo(1, tween)}
          aria-label="Reset zoom to 100%"
          title="Reset zoom to 100%"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => zoomIn(tween)}
          disabled={zoom >= MAX_ZOOM - 0.001}
          aria-label="Zoom in"
          title="Zoom in  ( + )"
        >
          <Plus />
        </button>
        <span className="divider" />
        <button
          type="button"
          className="icon-button"
          onClick={() => fitView({ padding: 0.15, duration: 320 })}
          disabled={!canFitView}
          aria-label="Fit all lists in view"
          title="Fit all lists in view  ( F )"
        >
          <Scan />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => setShowMinimap(!showMinimap)}
          aria-pressed={showMinimap}
          aria-label={showMinimap ? 'Hide minimap' : 'Show minimap'}
          title={showMinimap ? 'Hide minimap' : 'Show minimap'}
        >
          <Map />
        </button>
      </div>
      <label className="canvas-controls__scroll" title={`Scroll to ${scrollMode}`}>
        <Mouse />
        {docked ? <span>{scrollMode}</span> : <>Scroll to {scrollMode} <ChevronDown /></>}
        <select
          aria-label="Scroll wheel behaviour"
          value={scrollMode}
          onChange={(event) => setScrollMode(event.target.value === 'pan' ? 'pan' : 'zoom')}
        >
          <option value="zoom">Scroll to zoom</option>
          <option value="pan">Scroll to pan (⌘/Ctrl + scroll to zoom)</option>
        </select>
      </label>
    </>
  );

  const minimap = showMinimap && canFitView && (
    <MiniMap
      pannable
      zoomable
      nodeBorderRadius={4}
      ariaLabel="Canvas minimap"
      style={docked ? { width: 44, height: 52 } : undefined}
    />
  );

  if (docked) {
    return (
      <aside className="canvas-controls canvas-rail" aria-label="Canvas tools">
        <button
          type="button"
          className="icon-button canvas-rail__expand"
          aria-label="Show lists panel"
          title="Expand watchlists (\)"
          onClick={() => setDrawerOpen(true)}
        >
          <PanelLeftOpen />
        </button>
        {controls}
        {minimap}
        <a
          href="https://reactflow.dev"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="React Flow attribution"
        >
          React Flow
        </a>
      </aside>
    );
  }

  return (
    <>
      <Panel position="bottom-left" className="canvas-controls">
        {controls}
      </Panel>
      {minimap}
    </>
  );
}
