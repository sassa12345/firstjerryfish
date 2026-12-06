import React, { useEffect, useRef } from 'react';
import { AmbientAudioEngine } from '../aquarium/audio';
import { renderAquarium } from '../aquarium/renderer';
import {
  MAX_ACTIVE_FOOD,
  applyWaterSwipe,
  clampCamera,
  createInitialSimulation,
  dropFood,
  findCorpseAt,
  findJellyfishAt,
  removeCorpseById,
  resizeSimulation,
  screenToWorld,
  spawnNewJellyfish,
  stepSimulation,
  syncSimulationWithPersisted,
  toPersistedCorpses,
  toPersistedSnapshots,
} from '../aquarium/simulation';
import { SpriteCache } from '../aquarium/sprites';
import {
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
  TankSimulationState,
} from '../aquarium/types';

interface AquariumCanvasProps {
  persisted: PersistedState;
  serverConnected: boolean;
  audioEngine: AmbientAudioEngine;
  feedSignal: number;
  feedTargetSignal: { id: number; seq: number };
  zoomSignal: { target: number; seq: number };
  adoptSignal: number;
  removeCorpseSignal: { id: number; seq: number };
  panMode: boolean;
  inspectedJellyfishId: number | null;
  focusedJellyfishId: number | null;
  onRosterSync: (
    snapshots: PersistedJellyfishSnapshot[],
    corpses: PersistedCorpseSnapshot[],
    deltas: { fed: number; born: number; died: number }
  ) => void;
  onJellyfishAte: (events: { jellyfishId: number; nutrition: number }[]) => void;
  onJellyfishStressDeath: (jellyfishId: number) => void;
  onSharkAteJellyfish: (jellyfishId: number) => void;
  onTurtleAteJellyfish: (jellyfishId: number) => void;
  onSelectCorpse: (corpse: PersistedCorpseSnapshot) => void;
  onInspectJellyfish: (jellyfishId: number | null) => void;
  onFocusJellyfish: (jellyfishId: number | null) => void;
  onFoodCountChange?: (count: number) => void;
  onZoomChanged: (zoom: number) => void;
  onPixelShiftChange?: (shift: { x: number; y: number }) => void;
}

export const AquariumCanvas: React.FC<AquariumCanvasProps> = ({
  persisted,
  serverConnected,
  audioEngine,
  feedSignal,
  feedTargetSignal,
  zoomSignal,
  adoptSignal,
  removeCorpseSignal,
  panMode,
  inspectedJellyfishId,
  focusedJellyfishId,
  onRosterSync,
  onJellyfishAte,
  onJellyfishStressDeath,
  onSharkAteJellyfish,
  onTurtleAteJellyfish,
  onSelectCorpse,
  onInspectJellyfish,
  onFocusJellyfish,
  onFoodCountChange,
  onZoomChanged,
  onPixelShiftChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<TankSimulationState | null>(null);
  const spritesRef = useRef<SpriteCache | null>(null);
  const persistedRef = useRef<PersistedState>(persisted);
  const serverConnectedRef = useRef(serverConnected);
  const inspectedJellyfishIdRef = useRef<number | null>(inspectedJellyfishId);
  const focusedJellyfishIdRef = useRef<number | null>(focusedJellyfishId);
  const preFocusZoomRef = useRef<number>(1.0);
  const focusZoomTargetRef = useRef<number | null>(null);
  const onRosterSyncRef = useRef(onRosterSync);
  const onJellyfishAteRef = useRef(onJellyfishAte);
  const onJellyfishStressDeathRef = useRef(onJellyfishStressDeath);
  const onSharkAteJellyfishRef = useRef(onSharkAteJellyfish);
  const onTurtleAteJellyfishRef = useRef(onTurtleAteJellyfish);
  const onSelectCorpseRef = useRef(onSelectCorpse);
  const onInspectJellyfishRef = useRef(onInspectJellyfish);
  const onFocusJellyfishRef = useRef(onFocusJellyfish);
  const onFoodCountRef = useRef(onFoodCountChange);
  const onZoomChangedRef = useRef(onZoomChanged);
  const onPixelShiftRef = useRef(onPixelShiftChange);

  persistedRef.current = persisted;
  serverConnectedRef.current = serverConnected;
  inspectedJellyfishIdRef.current = inspectedJellyfishId;
  focusedJellyfishIdRef.current = focusedJellyfishId;
  onRosterSyncRef.current = onRosterSync;
  onJellyfishAteRef.current = onJellyfishAte;
  onJellyfishStressDeathRef.current = onJellyfishStressDeath;
  onSharkAteJellyfishRef.current = onSharkAteJellyfish;
  onTurtleAteJellyfishRef.current = onTurtleAteJellyfish;
  onSelectCorpseRef.current = onSelectCorpse;
  onInspectJellyfishRef.current = onInspectJellyfish;
  onFocusJellyfishRef.current = onFocusJellyfish;
  onFoodCountRef.current = onFoodCountChange;
  onZoomChangedRef.current = onZoomChanged;
  onPixelShiftRef.current = onPixelShiftChange;

  // Reconcile server-authoritative roster/corpses smoothly without snapping positions
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    syncSimulationWithPersisted(sim, persisted);
  }, [persisted]);

  // Sync single-jellyfish focus mode into simulation camera + smooth zoom
  const prevFocusRef = useRef<number | null>(null);
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    sim.focusedJellyfishId = focusedJellyfishId;

    if (focusedJellyfishId !== null && prevFocusRef.current === null) {
      preFocusZoomRef.current = sim.zoom;
      focusZoomTargetRef.current = Math.max(sim.zoom, 1.55);
    } else if (focusedJellyfishId === null && prevFocusRef.current !== null) {
      focusZoomTargetRef.current = preFocusZoomRef.current;
    }
    prevFocusRef.current = focusedJellyfishId;
  }, [focusedJellyfishId]);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const gestureRef = useRef<{
    active: boolean;
    longPressed: boolean;
    mode: 'water' | 'pan';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    movedDist: number;
  }>({
    active: false,
    longPressed: false,
    mode: 'water',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    movedDist: 0,
  });

  // Feed button: gentle dispersed plankton shower across 3 points in upper-mid view
  useEffect(() => {
    if (feedSignal === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    const spanW = (sim.viewportWidth * 0.55) / sim.zoom;
    const topY = Math.max(22, sim.cameraY - (sim.viewportHeight * 0.34) / sim.zoom);
    const offsets = [-0.35, 0, 0.35];
    for (const off of offsets) {
      dropFood(sim, sim.cameraX + off * spanW + (Math.random() - 0.5) * 24, topY, 2);
    }
    onFoodCountRef.current?.(sim.foods.length);
  }, [feedSignal]);

  // Targeted single-bite feed slightly above a tapped/inspected jellyfish
  useEffect(() => {
    if (feedTargetSignal.seq === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    const target = sim.jellyfish.find((j) => j.id === feedTargetSignal.id);
    if (!target) return;
    dropFood(sim, target.x + (Math.random() - 0.5) * 10, Math.max(18, target.y - 28), 1);
    onFoodCountRef.current?.(sim.foods.length);
  }, [feedTargetSignal]);

  useEffect(() => {
    if (zoomSignal.seq === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    focusZoomTargetRef.current = null;
    sim.zoom = Math.max(0.42, Math.min(2.4, zoomSignal.target));
    if (Math.abs(sim.zoom - 1) < 0.03 && sim.lastExpansionSynced <= 1 && sim.focusedJellyfishId === null) {
      sim.cameraX = sim.worldWidth * 0.5;
      sim.cameraY = sim.worldHeight * 0.5;
    }
    clampCamera(sim);
    onZoomChangedRef.current(sim.zoom);
  }, [zoomSignal]);

  // Offline fallback adopt
  useEffect(() => {
    if (adoptSignal === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    const hasFav = sim.jellyfish.some((j) => j.isFavorite);
    const created = spawnNewJellyfish(sim, {
      isFavorite: !hasFav,
      isBaby: false,
    });
    if (created) {
      onRosterSyncRef.current(
        toPersistedSnapshots(sim.jellyfish),
        toPersistedCorpses(sim.corpses),
        {
          fed: 0,
          born: 1,
          died: 0,
        }
      );
    }
  }, [adoptSignal]);

  // Offline fallback corpse removal
  useEffect(() => {
    if (removeCorpseSignal.seq === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    if (removeCorpseById(sim, removeCorpseSignal.id)) {
      onRosterSyncRef.current(
        toPersistedSnapshots(sim.jellyfish),
        toPersistedCorpses(sim.corpses),
        {
          fed: 0,
          born: 0,
          died: 0,
        }
      );
    }
  }, [removeCorpseSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!spritesRef.current) {
      spritesRef.current = new SpriteCache();
    }

    const updateCanvasSize = () => {
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1.5, 1.5), 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(320, Math.floor(rect.height));

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!simRef.current) {
        simRef.current = createInitialSimulation(w, h, persistedRef.current);
      } else {
        resizeSimulation(simRef.current, w, h, persistedRef.current.settings.tankExpansion);
      }
    };

    updateCanvasSize();
    const ro = new ResizeObserver(updateCanvasSize);
    ro.observe(canvas);

    let rafId = 0;
    let lastTimestamp = performance.now();
    let shiftNotifyAcc = 0;
    let lastFoodCount = -1;

    const frame = (now: number) => {
      const dt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;

      const sim = simRef.current;
      const sprites = spritesRef.current;
      const currentPersisted = persistedRef.current;

      if (sim && sprites) {
        try {
          sim.focusedJellyfishId = focusedJellyfishIdRef.current;

          if (focusZoomTargetRef.current !== null) {
            const zDiff = focusZoomTargetRef.current - sim.zoom;
            if (Math.abs(zDiff) < 0.01) {
              sim.zoom = focusZoomTargetRef.current;
              focusZoomTargetRef.current = null;
              clampCamera(sim);
              onZoomChangedRef.current(sim.zoom);
            } else {
              sim.zoom += zDiff * Math.min(1, Math.max(0.001, dt) * 4.5);
              clampCamera(sim);
            }
          }

          stepSimulation(sim, currentPersisted, dt, {
            serverAuthoritative: serverConnectedRef.current,
            onEatSound: (isFav) => {
              if (isFav) {
                audioEngine.playEatChime();
              }
            },
            onBubblePop: () => {
              if (Math.random() < 0.3) {
                audioEngine.playBubblePlink();
              }
            },
            onJellyfishAte: (events) => {
              onJellyfishAteRef.current(events);
            },
            onJellyfishStressDeath: (jellyfishId) => {
              onJellyfishStressDeathRef.current(jellyfishId);
            },
            onSharkAteJellyfish: (jellyfishId) => {
              onSharkAteJellyfishRef.current(jellyfishId);
            },
            onTurtleAteJellyfish: (jellyfishId) => {
              onTurtleAteJellyfishRef.current(jellyfishId);
            },
            onRosterChanged: (snapshots, corpses, deltas) => {
              // When connected to continuous server, server SSE is authoritative for stats/roster;
              // only push local roster sync when running in offline fallback mode.
              if (!serverConnectedRef.current) {
                onRosterSyncRef.current(snapshots, corpses, deltas);
              }
            },
          });

          if (sim.foods.length !== lastFoodCount) {
            lastFoodCount = sim.foods.length;
            onFoodCountRef.current?.(lastFoodCount);
          }

          const shift = currentPersisted.settings.burnInShiftEnabled
            ? {
                x: Math.sin(sim.time * 0.026) * 8,
                y: Math.cos(sim.time * 0.019) * 5,
              }
            : { x: 0, y: 0 };

          shiftNotifyAcc += dt;
          if (shiftNotifyAcc > 1.5 && onPixelShiftRef.current) {
            shiftNotifyAcc = 0;
            onPixelShiftRef.current({ x: Math.round(shift.x * 0.4), y: Math.round(shift.y * 0.4) });
          }

          renderAquarium(ctx, sim, currentPersisted, sprites, shift);
        } catch (err) {
          console.error('Aquarium frame error recovered:', err);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      clearLongPressTimer();
      cancelAnimationFrame(rafId);
      ro.disconnect();
      spritesRef.current?.dispose();
      spritesRef.current = null;
      simRef.current = null;
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [audioEngine]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const before = screenToWorld(sim, sx, sy);
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.max(0.42, Math.min(2.4, sim.zoom * zoomFactor));
    focusZoomTargetRef.current = null;
    sim.zoom = nextZoom;

    if (sim.focusedJellyfishId === null) {
      sim.cameraX = before.x - (sx - sim.viewportWidth * 0.5) / sim.zoom;
      sim.cameraY = before.y - (sy - sim.viewportHeight * 0.5) / sim.zoom;
    }
    clampCamera(sim);
    onZoomChanged(sim.zoom);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    pointersRef.current.set(e.pointerId, { x, y });
    canvas.setPointerCapture(e.pointerId);

    if (pointersRef.current.size === 2) {
      clearLongPressTimer();
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchRef.current = {
        dist: Math.max(10, dist),
        midX: (pts[0].x + pts[1].x) * 0.5,
        midY: (pts[0].y + pts[1].y) * 0.5,
      };
      gestureRef.current.active = false;
      return;
    }

    const now = performance.now();
    const isPanGesture = panMode || e.button === 1 || e.button === 2 || e.shiftKey;

    gestureRef.current = {
      active: true,
      longPressed: false,
      mode: isPanGesture ? 'pan' : 'water',
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      lastTime: now,
      movedDist: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x, y });
    }

    if (pointersRef.current.size === 2 && pinchRef.current) {
      clearLongPressTimer();
      const pts = Array.from(pointersRef.current.values());
      const newDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const newMidX = (pts[0].x + pts[1].x) * 0.5;
      const newMidY = (pts[0].y + pts[1].y) * 0.5;

      const scaleDelta = newDist / pinchRef.current.dist;
      sim.zoom = Math.max(0.42, Math.min(2.4, sim.zoom * scaleDelta));
      sim.cameraX -= (newMidX - pinchRef.current.midX) / sim.zoom;
      sim.cameraY -= (newMidY - pinchRef.current.midY) / sim.zoom;
      clampCamera(sim);
      onZoomChanged(sim.zoom);

      pinchRef.current = { dist: newDist, midX: newMidX, midY: newMidY };
      return;
    }

    const g = gestureRef.current;
    if (!g.active) return;

    const now = performance.now();
    const dt = Math.max(0.008, (now - g.lastTime) / 1000);
    const dx = x - g.lastX;
    const dy = y - g.lastY;
    g.movedDist += Math.hypot(dx, dy);

    if (g.movedDist >= 10) {
      clearLongPressTimer();
    }

    if (g.mode === 'pan') {
      if (g.movedDist >= 10 && sim.focusedJellyfishId !== null) {
        onFocusJellyfishRef.current(null);
      }
      sim.cameraX -= dx / sim.zoom;
      sim.cameraY -= dy / sim.zoom;
      clampCamera(sim);
    } else if (g.movedDist >= 10) {
      const worldPos = screenToWorld(sim, x, y);
      const vx = (dx / dt) / sim.zoom;
      const vy = (dy / dt) / sim.zoom;
      if (Math.hypot(dx, dy) > 3) {
        applyWaterSwipe(sim, worldPos.x, worldPos.y, vx * 0.42, vy * 0.42);
      }
    }

    g.lastX = x;
    g.lastY = y;
    g.lastTime = now;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    clearLongPressTimer();
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }

    const g = gestureRef.current;
    const sim = simRef.current;
    if (g.active && !g.longPressed && sim && g.mode === 'water' && g.movedDist < 12) {
      const worldPos = screenToWorld(sim, g.startX, g.startY);
      const tappedJellyfish = findJellyfishAt(sim, worldPos.x, worldPos.y);
      if (tappedJellyfish) {
        onInspectJellyfishRef.current(tappedJellyfish.id);
      } else {
        const tappedCorpse = findCorpseAt(sim, worldPos.x, worldPos.y);
        if (tappedCorpse) {
          onSelectCorpseRef.current({
            id: tappedCorpse.id,
            name: tappedCorpse.name,
            stage: tappedCorpse.stage,
            paletteId: tappedCorpse.paletteId,
            xRatio: tappedCorpse.xRatio,
            y: tappedCorpse.y,
            settled: tappedCorpse.settled,
            tiltAngle: tappedCorpse.tiltAngle,
            diedAt: tappedCorpse.diedAt,
            ageDays: tappedCorpse.ageDays,
            cause: tappedCorpse.cause,
          });
        } else if (inspectedJellyfishIdRef.current !== null) {
          onInspectJellyfishRef.current(null);
        } else if (sim.foods.length < MAX_ACTIVE_FOOD) {
          dropFood(sim, worldPos.x, worldPos.y, 2);
          onFoodCountRef.current?.(sim.foods.length);
        }
      }
    }
    g.active = false;
    g.longPressed = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onWheel={handleWheel}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`block w-full h-full touch-none ${
        panMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
      }`}
      aria-label="深海ASCIIアート水槽キャンバス"
    />
  );
};
