import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, LayoutDashboard, List, PanelLeftOpen, Plus, RefreshCw } from 'lucide-react';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node as FlowNode,
  type Viewport,
  type XYPosition,
} from '@xyflow/react';
import { fetchWatchlistPerformance, type PerformanceRow } from './api/watchlists';
import { NodeActionsProvider, type NodeActions } from './canvas/NodeActionsContext';
import {
  CANVAS_GRID_SIZE,
  CANVAS_SNAP_GRID,
  DEFAULT_NODE_WIDTH,
  ESTIMATED_NODE_HEIGHT,
  LIST_DRAG_MIME,
  MAX_ZOOM,
  MIN_NODE_HEIGHT,
  MIN_ZOOM,
  NODE_GAP,
  VIEWPORT_TWEEN_MS,
  nodeHeightForTickers,
} from './canvas/constants';
import { CanvasControls } from './components/CanvasControls';
import { CanvasIllustration } from './components/CanvasIllustration';
import { ListsDrawer } from './components/ListsDrawer';
import { OffscreenNotice } from './components/OffscreenNotice';
import { TickerCard, TickerListNode, type TickerListNodeData } from './components/TickerListNode';
import { TopBar } from './components/TopBar';
import { Dialog, WatchlistDialog, type WatchlistDraft } from './components/WatchlistDialog';
import { XMonitor } from './components/XMonitor';
import { useMonitor } from './api/monitor';
import { WattsDashboard } from './components/WattsDashboard';
import { ListsProvider, useLists } from './lists/ListsContext';
import { PreferencesProvider, usePreferences } from './prefs/PreferencesContext';
import {
  clearLegacyCanvas,
  loadCanvas,
  loadLegacyCanvas,
  parseTickers,
  saveCanvas,
  storedViewportToViewport,
  viewportToStoredViewport,
  type CanvasNode,
  type CanvasSize,
  type LoadedCanvas,
  type StoredViewport,
} from './storage/savedLists';

const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };
const SAVE_DEBOUNCE_MS = 400;

const EMPTY_TICKERS: string[] = [];
const EMPTY_ROWS: PerformanceRow[] = [];
const EMPTY_ERRORS: string[] = [];

type RenderedNode = FlowNode<TickerListNodeData, 'tickerList'>;

function createNodeId(): string {
  if ('randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `node-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createCanvasNode(listId: string, position: XYPosition, tickerCount: number): CanvasNode {
  return {
    id: createNodeId(),
    type: 'tickerList',
    position,
    style: { width: DEFAULT_NODE_WIDTH, height: nodeHeightForTickers(tickerCount) },
    // Display state is hydrated each render from the lists context.
    data: {
      listId,
      name: '',
      tickers: [],
      rows: [],
      errors: [],
      status: 'idle',
    },
  };
}

/** Guarantees a width so nodes never collapse before React Flow measures them. */
function withDefaultSize(node: CanvasNode): CanvasNode {
  if (node.style?.width !== undefined) {
    return node;
  }
  return { ...node, style: { ...node.style, width: DEFAULT_NODE_WIDTH } };
}

function serializeNodes(nodes: CanvasNode[]): CanvasNode[] {
  return nodes.map((node) => ({
    id: node.id,
    type: node.type,
    position: node.position,
    style: {
      ...node.style,
      width: node.width ?? node.style?.width,
      height: node.height ?? node.style?.height,
    },
    data: {
      listId: node.data.listId,
      name: node.data.name,
      tickers: node.data.tickers,
      rows: node.data.rows,
      errors: node.data.errors,
      status: node.data.status,
      updatedAt: node.data.updatedAt,
    },
  }));
}

/**
 * `loading` is only meaningful while a request is in flight. A canvas restored
 * from storage (after a reload, or when the workspace remounts after a visit to
 * the Watts view) has no such request, so a persisted `loading` would leave the
 * card stuck on "Refreshing…" with its refresh button disabled.
 */
function withSettledStatus(node: CanvasNode): CanvasNode {
  if (node.data.status !== 'loading') {
    return node;
  }
  return { ...node, data: { ...node.data, status: 'idle' } };
}

type InitialCanvas = LoadedCanvas & {
  /** Nodes whose refresh was cut short by the previous unmount. */
  interruptedNodeIds: string[];
};

function getInitialCanvas(): InitialCanvas {
  const stored = loadCanvas();
  if (stored) {
    return {
      ...stored,
      nodes: stored.nodes.map((node) => withDefaultSize(withSettledStatus(node))),
      interruptedNodeIds: stored.nodes
        .filter((node) => node.data.status === 'loading')
        .map((node) => node.id),
    };
  }
  return {
    nodes: [],
    edges: [] as Edge[],
    viewport: undefined,
    rawViewport: undefined,
    interruptedNodeIds: [],
  };
}

/** Cheap structural comparison so cached node data can keep its identity. */
function sameNodeData(a: TickerListNodeData, b: TickerListNodeData): boolean {
  return (
    a.listId === b.listId &&
    a.name === b.name &&
    a.tickers === b.tickers &&
    a.rows === b.rows &&
    a.errors === b.errors &&
    a.status === b.status &&
    a.updatedAt === b.updatedAt &&
    a.missing === b.missing
  );
}

const nodeTypes = {
  tickerList: TickerListNode,
};

// The stacked layout uses the same nodes and mutations, never its own copy of a list.
const compactScreen = window.matchMedia('(max-width: 960px)');

function Workspace() {
  const initialCanvas = useMemo(getInitialCanvas, []);
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(initialCanvas.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialCanvas.edges);
  const [dropActive, setDropActive] = useState(false);

  const [mobile, setMobile] = useState(compactScreen.matches);
  const [freeform, setFreeform] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [draft, setDraft] = useState<WatchlistDraft | null>(null);
  const stacked = mobile && !freeform;
  const { drawerOpen, setDrawerOpen, scrollMode, showMinimap, resolvedTheme } = usePreferences();
  useEffect(() => {
    function onResize() {
      setMobile(compactScreen.matches);
      setLibraryOpen(false);
    }
    compactScreen.addEventListener('change', onResize);
    return () => compactScreen.removeEventListener('change', onResize);
  }, []);

  const listsApi = useLists();
  const { status: listsStatus, lists, listsById } = listsApi;
  const {
    screenToFlowPosition,
    setCenter,
    getNode,
    getViewport,
    getZoom,
    zoomIn,
    zoomOut,
    zoomTo,
    fitView,
    setViewport,
  } = useReactFlow();

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(nodes);
  const listsApiRef = useRef(listsApi);
  const viewportRef = useRef<Viewport>(initialCanvas.rawViewport ?? DEFAULT_VIEWPORT);
  const storedViewportRef = useRef<StoredViewport | undefined>(initialCanvas.viewport);
  const migrationAttempted = useRef(false);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    listsApiRef.current = listsApi;
  }, [listsApi]);

  // ---------------------------------------------------------------- persistence

  const persistRef = useRef({ nodes, edges });
  const saveTimer = useRef<number | null>(null);

  const getCanvasSize = useCallback((): CanvasSize | null => {
    // A phone stack has no flow transform. Don't persist its dimensions as
    // the default 100% canvas viewport or the first card will be clipped.
    const rect = flowRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    return { width: rect.width, height: rect.height };
  }, []);

  const captureViewport = useCallback(
    (viewport: Viewport): StoredViewport | undefined => {
      const canvas = getCanvasSize();
      if (!canvas) {
        return storedViewportRef.current;
      }
      const stored = viewportToStoredViewport(viewport, canvas);
      storedViewportRef.current = stored;
      return stored;
    },
    [getCanvasSize],
  );

  const flushSave = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    saveCanvas({
      nodes: serializeNodes(persistRef.current.nodes),
      edges: persistRef.current.edges,
      viewport: storedViewportRef.current ?? captureViewport(viewportRef.current),
    });
  }, [captureViewport]);

  // Dragging, resizing and panning all fire a stream of changes; writing the
  // whole canvas to localStorage on each one stalls the interaction.
  const scheduleSave = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
    }
    saveTimer.current = window.setTimeout(flushSave, SAVE_DEBOUNCE_MS);
  }, [flushSave]);

  useEffect(() => {
    persistRef.current = { nodes, edges };
    scheduleSave();
  }, [edges, nodes, scheduleSave]);

  useEffect(() => {
    function onHide() {
      if (saveTimer.current !== null) {
        flushSave();
      }
    }
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      onHide();
    };
  }, [flushSave]);

  // ------------------------------------------------------------- node mutations

  const patchNodeData = useCallback(
    (nodeId: string, changes: Partial<TickerListNodeData>) => {
      setNodes((current) =>
        current.map((node) =>
          node.id === nodeId ? { ...node, data: { ...node.data, ...changes } } : node,
        ),
      );
    },
    [setNodes],
  );

  const refreshNode = useCallback(
    async (nodeId: string, tickersOverride?: string[]) => {
      const target = nodesRef.current.find((node) => node.id === nodeId);
      const tickers =
        tickersOverride ??
        (target ? (listsApiRef.current.listsById[target.data.listId]?.tickers ?? []) : []);

      if (tickers.length === 0) {
        patchNodeData(nodeId, {
          rows: EMPTY_ROWS,
          errors: EMPTY_ERRORS,
          status: 'idle',
          updatedAt: undefined,
        });
        return;
      }

      patchNodeData(nodeId, { errors: EMPTY_ERRORS, status: 'loading' });
      try {
        const result = await fetchWatchlistPerformance(tickers);
        patchNodeData(nodeId, {
          rows: result.rows,
          errors: result.errors,
          status: result.errors.length > 0 ? 'error' : 'ready',
          updatedAt: Date.now(),
        });
      } catch (error) {
        patchNodeData(nodeId, {
          rows: EMPTY_ROWS,
          errors: [error instanceof Error ? error.message : 'Unable to refresh performance.'],
          status: 'error',
        });
      }
    },
    [patchNodeData],
  );

  const removeNodeFromCanvas = useCallback(
    (nodeId: string) => {
      setNodes((current) => current.filter((node) => node.id !== nodeId));
      setEdges((current) =>
        current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
      );
    },
    [setEdges, setNodes],
  );

  const commitTickers = useCallback(
    (nodeId: string, listId: string, tickers: string[]) => {
      void (async () => {
        try {
          const updated = await listsApiRef.current.setTickers(listId, tickers);
          if (updated) {
            await refreshNode(nodeId, updated.tickers);
          }
        } catch (error) {
          patchNodeData(nodeId, {
            errors: [error instanceof Error ? error.message : 'Unable to update tickers.'],
            status: 'error',
          });
        }
      })();
    },
    [patchNodeData, refreshNode],
  );

  const focusNode = useCallback(
    (nodeId: string) => {
      const node = getNode(nodeId);
      if (!node) {
        return;
      }
      const width = node.measured?.width ?? (Number(node.style?.width) || DEFAULT_NODE_WIDTH);
      const height = node.measured?.height ?? (Number(node.style?.height) || ESTIMATED_NODE_HEIGHT);
      setNodes((current) =>
        current.map((entry) =>
          entry.selected === (entry.id === nodeId)
            ? entry
            : { ...entry, selected: entry.id === nodeId },
        ),
      );
      const room = getCanvasSize();
      setCenter(node.position.x + width / 2, node.position.y + height / 2, {
        zoom: room ? Math.min((room.width - 36) / width, Math.max(getZoom(), 0.85)) : 1,
        duration: 380,
      });
    },
    [getCanvasSize, getNode, getZoom, setCenter, setNodes],
  );

  // Use a second column only when it fits at the current zoom. Cards created
  // in the phone stack still need real, non-overlapping canvas coordinates.
  const nextFreePosition = useCallback((): XYPosition => {
    const rect = flowRef.current?.getBoundingClientRect();
    const origin = stacked
      ? { x: 44, y: 44 }
      : screenToFlowPosition({
          x: (rect?.left ?? 0) + 44,
          y: (rect?.top ?? 0) + 44,
        });

    const placed = nodesRef.current.map((node) => {
      const width = Math.max(
        node.measured?.width ?? 0,
        Number(node.style?.width) || 0,
        DEFAULT_NODE_WIDTH,
      );
      const height = Math.max(
        node.measured?.height ?? 0,
        Number(node.style?.height) || 0,
        MIN_NODE_HEIGHT,
      );
      return {
        left: node.position.x,
        right: node.position.x + width,
        bottom: node.position.y + height,
      };
    });

    const columns = [0, 1].map((column) => {
      const left = origin.x + column * (DEFAULT_NODE_WIDTH + NODE_GAP);
      const right = left + DEFAULT_NODE_WIDTH;
      const bottom = placed
        .filter((node) => node.left < right && node.right > left)
        .reduce((lowest, node) => Math.max(lowest, node.bottom + NODE_GAP), origin.y);
      return { x: left, y: bottom };
    });

    const fitsTwo =
      !stacked && rect && rect.width - 88 >= (2 * DEFAULT_NODE_WIDTH + NODE_GAP) * getZoom();
    return fitsTwo && columns[1].y < columns[0].y ? columns[1] : columns[0];
  }, [getZoom, screenToFlowPosition, stacked]);

  const revealCard = useCallback((id: string) => {
    requestAnimationFrame(() => {
      document.getElementById(`card-${id}`)?.scrollIntoView({ block: 'start' });
    });
  }, []);

  const addListToCanvas = useCallback(
    (listId: string, tickers: string[], position?: XYPosition) => {
      setLibraryOpen(false);
      const existing = nodesRef.current.find((node) => node.data.listId === listId);
      if (existing) {
        if (stacked) revealCard(existing.id);
        else focusNode(existing.id);
        return;
      }
      const newNode = createCanvasNode(listId, position ?? nextFreePosition(), tickers.length);
      setNodes((current) =>
        current.some((node) => node.data.listId === listId) ? current : [...current, newNode],
      );
      void refreshNode(newNode.id, tickers);
      if (stacked) {
        revealCard(newNode.id);
      } else if (!position) {
        // Keep the new watchlist in reach, even when the column extends offscreen.
        const room = getCanvasSize();
        const { x, y, zoom } = getViewport();
        const width = DEFAULT_NODE_WIDTH;
        const height = nodeHeightForTickers(tickers.length);
        const bottom = (newNode.position.y + height) * zoom + y;
        if (
          room &&
          ((newNode.position.x + width) * zoom + x > room.width ||
            height * zoom > room.height - 100)
        ) {
          setCenter(newNode.position.x + width / 2, newNode.position.y + height / 2, {
            zoom: Math.min(zoom, (room.width - 36) / width, (room.height - 100) / height),
            duration: VIEWPORT_TWEEN_MS,
          });
        } else if (room && bottom > room.height - 84) {
          // Reveal just enough of the new card, keeping the column aligned.
          setViewport(
            { x, y: y - (bottom - room.height + 84), zoom },
            { duration: VIEWPORT_TWEEN_MS },
          );
        }
      }
    },
    [
      focusNode,
      getCanvasSize,
      getViewport,
      nextFreePosition,
      refreshNode,
      revealCard,
      setCenter,
      setNodes,
      setViewport,
      stacked,
    ],
  );

  const refreshAll = useCallback(() => {
    for (const node of nodesRef.current) {
      void refreshNode(node.id);
    }
  }, [refreshNode]);

  const nodeActions = useMemo<NodeActions>(
    () => ({
      openInStack: mobile
        ? (nodeId) => {
            setFreeform(false);
            revealCard(nodeId);
          }
        : undefined,
      refresh: (nodeId) => {
        void refreshNode(nodeId);
      },
      remove: removeNodeFromCanvas,
      rename: (listId, name) => {
        void listsApiRef.current.renameList(listId, name).catch((error: unknown) => {
          console.error('Failed to rename list', error);
        });
      },
      addTickers: (nodeId, listId, raw) => {
        const parsed = parseTickers(raw);
        if (parsed.length === 0) {
          return;
        }
        const current = listsApiRef.current.listsById[listId]?.tickers ?? [];
        const merged = [...current];
        for (const ticker of parsed) {
          if (!merged.includes(ticker)) {
            merged.push(ticker);
          }
        }
        if (merged.length === current.length) {
          return;
        }
        commitTickers(nodeId, listId, merged);
      },
      removeTicker: (nodeId, listId, ticker) => {
        const current = listsApiRef.current.listsById[listId]?.tickers ?? [];
        const next = current.filter((entry) => entry !== ticker);
        if (next.length === current.length) {
          return;
        }
        commitTickers(nodeId, listId, next);
      },
    }),
    [commitTickers, mobile, refreshNode, removeNodeFromCanvas, revealCard],
  );

  // -------------------------------------------------------------- housekeeping

  // One-time v1 -> v3 migration: if a legacy canvas exists with inline
  // name/tickers, upload each node as a server list, replace the nodes
  // with id-only references, and clear the legacy key.
  useEffect(() => {
    if (migrationAttempted.current || listsStatus !== 'ready') {
      return;
    }
    migrationAttempted.current = true;

    const legacy = loadLegacyCanvas();
    if (!legacy) {
      return;
    }

    void (async () => {
      const migratedNodes: CanvasNode[] = [];
      for (const legacyNode of legacy.nodes) {
        const name = (legacyNode.data?.name ?? 'Untitled list').toString();
        const tickers = Array.isArray(legacyNode.data?.tickers)
          ? (legacyNode.data?.tickers as string[])
          : [];
        try {
          const created = await listsApiRef.current.createList({ name, tickers });
          migratedNodes.push({
            id: legacyNode.id ?? createNodeId(),
            type: 'tickerList',
            position: legacyNode.position,
            style: legacyNode.style ?? { width: DEFAULT_NODE_WIDTH },
            data: {
              listId: created.id,
              name: created.name,
              tickers: created.tickers,
              rows: [],
              errors: [],
              status: 'idle',
            },
          });
        } catch (caught) {
          console.error('Failed to migrate legacy list', name, caught);
        }
      }
      if (migratedNodes.length > 0) {
        const migratedEdges = legacy.edges ?? [];
        if (legacy.viewport) {
          viewportRef.current = legacy.viewport;
          captureViewport(legacy.viewport);
          void setViewport(legacy.viewport, { duration: 0 });
        }
        persistRef.current = { nodes: migratedNodes, edges: migratedEdges };
        saveCanvas({
          nodes: serializeNodes(migratedNodes),
          edges: migratedEdges,
          viewport: storedViewportRef.current,
        });
        setNodes(migratedNodes);
        setEdges(migratedEdges);
      }
      clearLegacyCanvas();
    })();
  }, [captureViewport, listsStatus, setEdges, setNodes, setViewport]);

  // Drop canvas nodes whose underlying server list has been deleted, but
  // only once we've successfully loaded the list catalog (so a network
  // blip can't wipe the canvas).
  useEffect(() => {
    if (listsStatus !== 'ready') {
      return;
    }
    setNodes((current) => {
      const alive = current.filter((node) => listsById[node.data.listId] !== undefined);
      return alive.length === current.length ? current : alive;
    });
  }, [listsStatus, listsById, setNodes]);

  // Finish refreshes that were in flight when the canvas last unmounted. This
  // waits for the list catalog because `refreshNode` reads tickers from it.
  const resumeAttempted = useRef(false);
  useEffect(() => {
    if (resumeAttempted.current || listsStatus !== 'ready') {
      return;
    }
    resumeAttempted.current = true;
    for (const nodeId of initialCanvas.interruptedNodeIds) {
      const node = nodesRef.current.find((entry) => entry.id === nodeId);
      if (node && listsById[node.data.listId] !== undefined) {
        void refreshNode(nodeId);
      }
    }
  }, [initialCanvas.interruptedNodeIds, listsById, listsStatus, refreshNode]);

  // ------------------------------------------------------------------ rendering

  const renderCache = useRef(
    new Map<string, { source: CanvasNode; data: TickerListNodeData; node: RenderedNode }>(),
  );

  const renderedNodes = useMemo<RenderedNode[]>(() => {
    const cache = renderCache.current;
    const seen = new Set<string>();

    const result = nodes.map((node) => {
      seen.add(node.id);
      const list = listsById[node.data.listId];
      const next: TickerListNodeData = {
        listId: node.data.listId,
        name: list?.name ?? node.data.name ?? 'Missing list',
        tickers: list?.tickers ?? node.data.tickers ?? EMPTY_TICKERS,
        rows: node.data.rows ?? EMPTY_ROWS,
        errors: node.data.errors ?? EMPTY_ERRORS,
        status: node.data.status ?? 'idle',
        updatedAt: node.data.updatedAt,
        missing: list === undefined,
      };

      const cached = cache.get(node.id);
      const dataUnchanged = cached !== undefined && sameNodeData(cached.data, next);
      if (cached !== undefined && dataUnchanged && cached.source === node) {
        return cached.node;
      }

      const data = dataUnchanged && cached ? cached.data : next;
      const rendered: RenderedNode = { ...node, data };
      cache.set(node.id, { source: node, data, node: rendered });
      return rendered;
    });

    for (const key of [...cache.keys()]) {
      if (!seen.has(key)) {
        cache.delete(key);
      }
    }
    return result;
  }, [listsById, nodes]);

  const onConnect = useCallback(
    (connection: Connection) => setEdges((current) => addEdge(connection, current)),
    [setEdges],
  );

  const handleMoveStart = useCallback(() => {
    canvasRef.current?.classList.add('is-moving');
  }, []);

  // Marking the canvas mid-drag lets CSS switch off hover highlights and
  // hit-testing on the cards you are not dragging.
  const handleNodeDragStart = useCallback(() => {
    canvasRef.current?.classList.add('is-dragging');
  }, []);

  const handleNodeDragStop = useCallback(() => {
    canvasRef.current?.classList.remove('is-dragging');
  }, []);

  const handleMoveEnd = useCallback(
    (_event: unknown, nextViewport: Viewport) => {
      canvasRef.current?.classList.remove('is-moving');
      viewportRef.current = nextViewport;
      captureViewport(nextViewport);
      scheduleSave();
    },
    [captureViewport, scheduleSave],
  );

  const handleFlowInit = useCallback(() => {
    // Switching from the stack to the overview should show the entire canvas,
    // including when the saved zoom came from a larger screen.
    if (mobile) return;
    const canvas = getCanvasSize();
    if (storedViewportRef.current && canvas) {
      const restored = storedViewportToViewport(storedViewportRef.current, canvas);
      viewportRef.current = restored;
      void setViewport(restored, { duration: 0 });
      return;
    }
    captureViewport(viewportRef.current);
  }, [captureViewport, getCanvasSize, mobile, setViewport]);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(LIST_DRAG_MIME)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDropActive(true);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      setDropActive(false);
      const listId = event.dataTransfer.getData(LIST_DRAG_MIME);
      if (!listId) {
        return;
      }
      event.preventDefault();
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addListToCanvas(listId, listsApiRef.current.listsById[listId]?.tickers ?? [], {
        x: point.x - DEFAULT_NODE_WIDTH / 2,
        y: point.y - 28,
      });
    },
    [addListToCanvas, screenToFlowPosition],
  );

  const canvasHasContent = nodes.length > 0;
  const anyLoading = useMemo(() => nodes.some((node) => node.data.status === 'loading'), [nodes]);
  // Keyed on the list ids rather than on `nodes` so dragging a card does not
  // hand the drawer a brand new Set on every frame.
  const pinnedKey = nodes
    .map((node) => node.data.listId)
    .sort()
    .join(',');
  const pinnedListIds = useMemo(() => new Set(pinnedKey ? pinnedKey.split(',') : []), [pinnedKey]);

  const focusList = useCallback(
    (listId: string) => {
      setLibraryOpen(false);
      const node = nodesRef.current.find((entry) => entry.data.listId === listId);
      if (node) {
        if (stacked) revealCard(node.id);
        else focusNode(node.id);
      }
    },
    [focusNode, revealCard, stacked],
  );

  const create = useCallback((next: WatchlistDraft) => {
    setLibraryOpen(false);
    setDraft(next);
  }, []);

  // Canvas-wide keyboard shortcuts. Typing in a field never triggers them.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        document.querySelector('dialog[open]')
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      ) {
        return;
      }
      const tween = { duration: VIEWPORT_TWEEN_MS };
      if (stacked && event.key.toLowerCase() !== 'r') return;
      switch (event.key) {
        case '\\':
          if (!mobile) setDrawerOpen(!drawerOpen);
          break;
        case 'r':
        case 'R':
          refreshAll();
          break;
        case 'f':
        case 'F':
          fitView({ padding: 0.15, duration: 320 });
          break;
        case '+':
        case '=':
          zoomIn(tween);
          break;
        case '-':
        case '_':
          zoomOut(tween);
          break;
        case '0':
          zoomTo(1, tween);
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, fitView, mobile, refreshAll, setDrawerOpen, stacked, zoomIn, zoomOut, zoomTo]);

  const library = (
    <ListsDrawer
      mobile={mobile}
      pinnedListIds={pinnedListIds}
      onAddToCanvas={addListToCanvas}
      onFocusList={focusList}
      onCreate={create}
    />
  );
  const openLibrary = () => (mobile ? setLibraryOpen(true) : setDrawerOpen(true));
  const offline = listsStatus === 'unavailable' || listsStatus === 'error';
  const browse = lists.length > 0 && (mobile || !drawerOpen);

  return (
    <div className="app-shell">
      <TopBar
        variant="canvas"
        nodeCount={nodes.length}
        busy={anyLoading}
        onRefreshAll={refreshAll}
        onOpenLists={canvasHasContent ? undefined : openLibrary}
      />

      <div className="workspace">
        {!mobile && drawerOpen && library}
        {mobile && libraryOpen && (
          <Dialog title="Watchlists" onClose={() => setLibraryOpen(false)}>
            {library}
          </Dialog>
        )}
        {draft && (
          <WatchlistDialog draft={draft} onClose={() => setDraft(null)} onAdd={addListToCanvas} />
        )}

        <section
          className={`canvas${dropActive ? ' is-drop-target' : ''}${stacked ? ' is-stacked' : ''}`}
          aria-label="Ticker list canvas"
          ref={canvasRef}
          onDragOver={handleDragOver}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDropActive(false);
            }
          }}
          onDrop={handleDrop}
        >
          {!mobile && !drawerOpen && (
            <button
              className="button show-library"
              aria-label="Show lists panel"
              onClick={openLibrary}
            >
              <PanelLeftOpen /> Watchlists
            </button>
          )}
          {mobile && canvasHasContent && (
            <div className="phone-tools">
              <button className="button button--ghost" onClick={openLibrary}>
                Watchlists <span className="chip">{nodes.length}</span> <ChevronDown />
              </button>
              <div className="segmented">
                <button
                  aria-label="Stack cards"
                  aria-pressed={stacked}
                  onClick={() => setFreeform(false)}
                >
                  <List />
                </button>
                <button
                  aria-label="Freeform canvas"
                  aria-pressed={!stacked}
                  onClick={() => setFreeform(true)}
                >
                  <LayoutDashboard />
                </button>
              </div>
              <button
                className="button button--primary"
                onClick={() => create({ name: '', tickers: [] })}
                aria-label="New watchlist"
                disabled={listsStatus !== 'ready'}
              >
                <Plus />
              </button>
            </div>
          )}
          <NodeActionsProvider actions={nodeActions}>
            {stacked ? (
              <div className="card-stack">
                {renderedNodes.map((node) => (
                  <TickerCard key={node.id} id={node.id} data={node.data} compact />
                ))}
              </div>
            ) : (
              <ReactFlow
                ref={flowRef}
                nodes={renderedNodes}
                edges={edges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onInit={handleFlowInit}
                onMoveStart={handleMoveStart}
                onMoveEnd={handleMoveEnd}
                onNodeDragStart={handleNodeDragStart}
                onNodeDragStop={handleNodeDragStop}
                defaultViewport={initialCanvas.rawViewport ?? DEFAULT_VIEWPORT}
                fitView={
                  canvasHasContent &&
                  (mobile ||
                    (storedViewportRef.current === undefined &&
                      initialCanvas.rawViewport === undefined))
                }
                fitViewOptions={{ padding: 0.15 }}
                colorMode={resolvedTheme}
                minZoom={MIN_ZOOM}
                maxZoom={MAX_ZOOM}
                snapToGrid
                snapGrid={CANVAS_SNAP_GRID}
                zoomOnScroll={scrollMode === 'zoom'}
                panOnScroll={scrollMode === 'pan'}
                panOnScrollSpeed={0.75}
                zoomOnPinch
                zoomOnDoubleClick={false}
                panOnDrag={[0, 1]}
                selectNodesOnDrag={false}
                nodeDragThreshold={2}
                elevateNodesOnSelect
                deleteKeyCode={['Delete']}
                proOptions={{ hideAttribution: false }}
                attributionPosition="bottom-right"
              >
                <Background gap={CANVAS_GRID_SIZE} size={1.05} variant={BackgroundVariant.Dots} />
                <CanvasControls canFitView={canvasHasContent} />
                <OffscreenNotice />
                {showMinimap && canvasHasContent ? (
                  <MiniMap pannable zoomable nodeBorderRadius={4} ariaLabel="Canvas minimap" />
                ) : null}
              </ReactFlow>
            )}
          </NodeActionsProvider>

          {!canvasHasContent && listsStatus !== 'loading' ? (
            <div className="canvas__placeholder">
              <CanvasIllustration />
              <h2>
                {offline
                  ? 'Watchlists unavailable'
                  : lists.length
                    ? 'Your canvas is empty'
                    : 'Build your first watchlist'}
              </h2>
              <p>
                {offline
                  ? 'We couldn’t connect to your watchlist library.'
                  : !lists.length
                    ? 'Track your favorite stocks and compare performance side by side.'
                    : mobile
                      ? 'Choose a watchlist to see its latest performance.'
                      : 'Add a watchlist from your library or drag one onto the canvas.'}
              </p>
              <button
                className="button button--primary"
                onClick={() => {
                  if (offline) void listsApi.refresh();
                  else if (browse) openLibrary();
                  else create({ name: '', tickers: [] });
                }}
              >
                {offline ? <RefreshCw /> : <Plus />}
                {offline ? 'Try again' : browse ? 'Choose watchlist' : 'Create watchlist'}
              </button>
              {mobile && !lists.length && !offline && (
                <button className="button button--ghost" onClick={openLibrary}>
                  Browse starter lists
                </button>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <ListsProvider>
        <AppViews />
      </ListsProvider>
    </PreferencesProvider>
  );
}

function AppViews() {
  const { view, setView } = usePreferences();
  const monitor = useMonitor(view === 'monitor');

  useEffect(() => {
    let syncedInitialHash = false;

    const applyHash = () => {
      const hash = window.location.hash.replace(/^#/, '');
      if (hash === 'watts' || hash === 'monitor') {
        setView(hash);
      } else if (hash === 'canvas') {
        setView('canvas');
      } else if (syncedInitialHash) {
        // Browser back/forward cleared the fragment — return to the canvas.
        setView('canvas');
      }
      syncedInitialHash = true;
    };

    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, [setView]);

  if (view === 'monitor') {
    return <XMonitor monitor={monitor} />;
  }
  if (view === 'watts') {
    return <WattsView />;
  }
  return <Workspace />;
}

function WattsView() {
  const [busy, setBusy] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  return (
    <div className="app-shell">
      <TopBar
        variant="watts"
        busy={busy}
        onRefreshAll={() => setRefreshToken((current) => current + 1)}
      />
      <WattsDashboard refreshToken={refreshToken} onBusyChange={setBusy} />
    </div>
  );
}
