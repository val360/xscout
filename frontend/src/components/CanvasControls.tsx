import { Panel, useReactFlow, useStore } from '@xyflow/react';
import { usePreferences } from '../prefs/PreferencesContext';
import { MAX_ZOOM, MIN_ZOOM, VIEWPORT_TWEEN_MS } from '../canvas/constants';
import { ChevronDown, Map, Minus, Mouse, Plus, Scan } from 'lucide-react';

export function CanvasControls({ canFitView }: { canFitView: boolean }) {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  // Subscribe to whole percentage points so a continuous zoom gesture only
  // re-renders this panel when the readout actually changes.
  const zoomPercent = useStore((state) => Math.round(state.transform[2] * 100));
  const { showMinimap, setShowMinimap, scrollMode, setScrollMode } = usePreferences();

  const zoom = zoomPercent / 100;
  const tween = { duration: VIEWPORT_TWEEN_MS };

  return (
    <Panel position="bottom-left" className="canvas-controls">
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
      <label className="canvas-controls__scroll">
        <Mouse /> Scroll to {scrollMode} <ChevronDown />
        <select
          aria-label="Scroll wheel behaviour"
          value={scrollMode}
          onChange={(event) => setScrollMode(event.target.value === 'pan' ? 'pan' : 'zoom')}
        >
          <option value="zoom">Scroll to zoom</option>
          <option value="pan">Scroll to pan (⌘/Ctrl + scroll to zoom)</option>
        </select>
      </label>
    </Panel>
  );
}
