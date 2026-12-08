import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchServerTankState,
  importStateOnServer,
  reportEatToServer,
  requestAdoptOnServer,
  requestKillOnServer,
  requestPredatorEatOnServer,
  requestRemoveCorpseOnServer,
  requestSharkEatOnServer,
  resetTankOnServer,
  subscribeTankStream,
  updateJellyfishOnServer,
  updateSettingsOnServer,
} from './aquarium/api';
import { AmbientAudioEngine } from './aquarium/audio';
import { makeCorpseFromJellyfish } from './aquarium/ecology';
import { computeMinZoom } from './aquarium/simulation';
import {
  DEFAULT_VIEW_PREFS,
  ViewPrefs,
  createDefaultState,
  loadLocalCacheState,
  loadViewPrefs,
  saveLocalCacheState,
  saveViewPrefs,
} from './aquarium/storage';
import {
  AquariumSettings,
  CreaturePaletteId,
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
} from './aquarium/types';
import { AquariumCanvas, ViewCameraPatch } from './components/AquariumCanvas';
import { HudOverlay } from './components/HudOverlay';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

export default function App() {
  const initialViewPrefsRef = useRef<ViewPrefs | null>(null);
  if (!initialViewPrefsRef.current) {
    initialViewPrefsRef.current = loadViewPrefs();
  }
  const initialPrefs = initialViewPrefsRef.current;
  const viewPrefsRef = useRef<ViewPrefs>({ ...initialPrefs });

  const [persisted, setPersisted] = useState<PersistedState>(() => loadLocalCacheState());
  const [hudVisible, setHudVisible] = useState(initialPrefs.hudVisible);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [feedSignal, setFeedSignal] = useState(0);
  const [feedTargetSignal, setFeedTargetSignal] = useState({ id: 0, seq: 0 });
  const [adoptSignal, setAdoptSignal] = useState(0);
  const [removeCorpseSignal, setRemoveCorpseSignal] = useState({ id: 0, seq: 0 });
  const [pendingCorpseRemoval, setPendingCorpseRemoval] =
    useState<PersistedCorpseSnapshot | null>(null);
  const [pendingKillJellyfish, setPendingKillJellyfish] =
    useState<PersistedJellyfishSnapshot | null>(null);
  const [inspectedJellyfishId, setInspectedJellyfishId] = useState<number | null>(null);
  const [focusedJellyfishId, setFocusedJellyfishId] = useState<number | null>(
    initialPrefs.focusedJellyfishId
  );
  const [activeFoodCount, setActiveFoodCount] = useState(0);
  const [zoom, setZoom] = useState(initialPrefs.zoom);
  const [fitZoom, setFitZoom] = useState(1.0);
  const [isStandardFit, setIsStandardFit] = useState(initialPrefs.isStandardFit);
  const [zoomSignal, setZoomSignal] = useState<{ target: number; seq: number; standardFit?: boolean }>(
    { target: initialPrefs.zoom, seq: 0 }
  );
  const [panMode, setPanMode] = useState(initialPrefs.panMode);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudShift, setHudShift] = useState({ x: 0, y: 0 });
  const [resetKey, setResetKey] = useState(0);
  const [serverSyncState, setServerSyncState] = useState<'connecting' | 'live' | 'offline'>(
    'connecting'
  );
  const [wakeLockStatus, setWakeLockStatus] = useState<'active' | 'inactive' | 'unsupported'>(() =>
    typeof navigator !== 'undefined' && 'wakeLock' in navigator ? 'inactive' : 'unsupported'
  );

  const audioRef = useRef<AmbientAudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new AmbientAudioEngine();
  }

  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const soundEnabledRef = useRef(persisted.settings.soundEnabled);
  const latestPersistedRef = useRef(persisted);
  latestPersistedRef.current = persisted;
  const lastLocalSaveAtRef = useRef(0);

  const updateViewPrefs = useCallback((patch: Partial<ViewPrefs>) => {
    const next = { ...viewPrefsRef.current, ...patch };
    viewPrefsRef.current = next;
    saveViewPrefs(next);
  }, []);

  const handleViewCameraChange = useCallback(
    (patch: ViewCameraPatch) => {
      updateViewPrefs(patch);
      if (patch.isStandardFit !== undefined) {
        setIsStandardFit(patch.isStandardFit);
      }
    },
    [updateViewPrefs]
  );

  useEffect(() => {
    updateViewPrefs({ hudVisible, panMode, focusedJellyfishId });
  }, [hudVisible, panMode, focusedJellyfishId, updateViewPrefs]);

  useEffect(() => {
    const flushCache = () => {
      saveLocalCacheState(latestPersistedRef.current);
      saveViewPrefs(viewPrefsRef.current);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushCache();
      }
    };
    window.addEventListener('pagehide', flushCache);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushCache);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const applyServerState = useCallback((next: PersistedState, forceSave = false) => {
    setPersisted((prev) => ({
      ...next,
      // Sound playback stays per-browser-session (starts muted until user toggles)
      settings: {
        ...next.settings,
        soundEnabled: prev.settings.soundEnabled,
      },
    }));
    const now = Date.now();
    if (forceSave || now - lastLocalSaveAtRef.current >= 15000) {
      lastLocalSaveAtRef.current = now;
      saveLocalCacheState(next);
    }
  }, []);

  // Connect to 24/7 server simulation via SSE stream + initial fetch
  useEffect(() => {
    let active = true;
    void fetchServerTankState().then((initial) => {
      if (!active || !initial) return;
      applyServerState(initial);
      setServerSyncState('live');
    });

    const unsubscribe = subscribeTankStream(
      (serverState) => {
        if (!active) return;
        applyServerState(serverState);
        setServerSyncState('live');
      },
      (connected) => {
        if (!active) return;
        setServerSyncState(connected ? 'live' : 'offline');
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [applyServerState]);

  useEffect(() => {
    soundEnabledRef.current = persisted.settings.soundEnabled;
  }, [persisted.settings.soundEnabled]);

  useEffect(() => {
    const engine = audioRef.current;
    return () => {
      engine?.dispose();
    };
  }, []);

  useEffect(() => {
    if (
      inspectedJellyfishId !== null &&
      !persisted.jellyfish.some((j) => j.id === inspectedJellyfishId)
    ) {
      setInspectedJellyfishId(null);
    }
    if (
      focusedJellyfishId !== null &&
      !persisted.jellyfish.some((j) => j.id === focusedJellyfishId)
    ) {
      setFocusedJellyfishId(null);
    }
  }, [persisted.jellyfish, inspectedJellyfishId, focusedJellyfishId]);

  // Screen Wake Lock with automatic recovery on focus, initial interaction, and timer
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) {
      setWakeLockStatus('unsupported');
      return;
    }

    let cancelled = false;
    const acquire = async () => {
      if (!persisted.settings.wakeLockEnabled) {
        if (wakeLockRef.current) {
          try {
            await wakeLockRef.current.release();
          } catch {
            // ignore
          }
          wakeLockRef.current = null;
        }
        if (!cancelled) setWakeLockStatus('inactive');
        return;
      }

      if (wakeLockRef.current || document.visibilityState !== 'visible') {
        return;
      }

      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled) {
          await sentinel.release();
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockStatus('active');
        sentinel.addEventListener?.('release', () => {
          wakeLockRef.current = null;
          if (!cancelled) setWakeLockStatus('inactive');
        });
      } catch {
        if (!cancelled) setWakeLockStatus('inactive');
      }
    };

    void acquire();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && persisted.settings.wakeLockEnabled) {
        void acquire();
      }
    };
    const handleFocus = () => {
      if (persisted.settings.wakeLockEnabled) {
        void acquire();
      }
    };
    const handleFirstInteraction = () => {
      if (persisted.settings.wakeLockEnabled && !wakeLockRef.current) {
        void acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pointerdown', handleFirstInteraction, { once: true, passive: true });
    const safetyInterval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        persisted.settings.wakeLockEnabled &&
        !wakeLockRef.current
      ) {
        void acquire();
      }
    }, 45_000);

    return () => {
      cancelled = true;
      window.clearInterval(safetyInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pointerdown', handleFirstInteraction);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => undefined);
        wakeLockRef.current = null;
      }
    };
  }, [persisted.settings.wakeLockEnabled]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleRosterSync = useCallback(
    (
      snapshots: PersistedJellyfishSnapshot[],
      corpses: PersistedCorpseSnapshot[],
      deltas: { fed: number; born: number; died: number }
    ) => {
      setPersisted((prev) => {
        const next: PersistedState = {
          ...prev,
          jellyfish: snapshots,
          corpses,
          totalFedCount: prev.totalFedCount + deltas.fed,
          totalBornCount: prev.totalBornCount + deltas.born,
          totalDiedCount: prev.totalDiedCount + deltas.died,
        };
        saveLocalCacheState(next);
        return next;
      });
    },
    []
  );

  const handleJellyfishAte = useCallback(
    (events: { jellyfishId: number; nutrition: number }[]) => {
      if (serverSyncState === 'live') {
        void reportEatToServer(events).then((updated) => {
          if (updated) applyServerState(updated);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleJellyfishStressDeath = useCallback(
    (jellyfishId: number) => {
      if (serverSyncState === 'live') {
        void requestKillOnServer(jellyfishId, 'stress').then((updated) => {
          if (updated) applyServerState(updated);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleSharkAteJellyfish = useCallback(
    (jellyfishId: number) => {
      if (serverSyncState === 'live') {
        void requestSharkEatOnServer(jellyfishId).then((updated) => {
          if (updated) applyServerState(updated);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleTurtleAteJellyfish = useCallback(
    (jellyfishId: number) => {
      if (serverSyncState === 'live') {
        void requestPredatorEatOnServer(jellyfishId).then((updated) => {
          if (updated) applyServerState(updated);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleAdoptJellyfish = useCallback(() => {
    if (serverSyncState === 'live') {
      void requestAdoptOnServer().then((updated) => {
        if (updated) applyServerState(updated);
      });
    } else {
      setAdoptSignal((n) => n + 1);
    }
  }, [serverSyncState, applyServerState]);

  const handleConfirmKillJellyfish = useCallback(
    (jellyfishId: number) => {
      setPendingKillJellyfish(null);
      if (serverSyncState === 'live') {
        void requestKillOnServer(jellyfishId).then((updated) => {
          if (updated) applyServerState(updated);
        });
      } else {
        setPersisted((prev) => {
          const target = prev.jellyfish.find((j) => j.id === jellyfishId);
          if (!target) return prev;
          const corpse = makeCorpseFromJellyfish(target, 'culled', false);
          const next: PersistedState = {
            ...prev,
            totalDiedCount: prev.totalDiedCount + 1,
            jellyfish: prev.jellyfish.filter((j) => j.id !== jellyfishId),
            corpses: [...prev.corpses, corpse].slice(-30),
          };
          saveLocalCacheState(next);
          return next;
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleConfirmRemoveCorpse = useCallback(
    (corpseId: number) => {
      setPendingCorpseRemoval(null);
      if (serverSyncState === 'live') {
        void requestRemoveCorpseOnServer(corpseId).then((updated) => {
          if (updated) applyServerState(updated);
        });
      } else {
        setRemoveCorpseSignal((prev) => ({ id: corpseId, seq: prev.seq + 1 }));
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<AquariumSettings>) => {
      const expansionChanged =
        patch.tankExpansion !== undefined &&
        patch.tankExpansion !== latestPersistedRef.current.settings.tankExpansion;
      if (expansionChanged && patch.tankExpansion) {
        setIsStandardFit(true);
        setZoomSignal((prev) => ({
          target: 1 / patch.tankExpansion!,
          seq: prev.seq + 1,
          standardFit: true,
        }));
      }
      setPersisted((prev) => {
        const next: PersistedState = {
          ...prev,
          settings: { ...prev.settings, ...patch },
        };
        saveLocalCacheState(next);
        lastLocalSaveAtRef.current = Date.now();
        return next;
      });
      if (serverSyncState === 'live') {
        void updateSettingsOnServer(patch).then((updated) => {
          if (updated) applyServerState(updated, true);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleUpdateJellyfish = useCallback(
    (
      id: number,
      patch: { name?: string; paletteId?: CreaturePaletteId; isFavorite?: boolean }
    ) => {
      setPersisted((prev) => {
        const nextList = prev.jellyfish.map((j) => {
          if (patch.isFavorite === true && j.id !== id) {
            return { ...j, isFavorite: false };
          }
          if (j.id !== id) return j;
          return {
            ...j,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.paletteId !== undefined ? { paletteId: patch.paletteId } : {}),
            ...(patch.isFavorite !== undefined ? { isFavorite: patch.isFavorite } : {}),
          };
        });
        const next: PersistedState = { ...prev, jellyfish: nextList };
        saveLocalCacheState(next);
        return next;
      });

      if (serverSyncState === 'live') {
        void updateJellyfishOnServer(id, patch).then((updated) => {
          if (updated) applyServerState(updated);
        });
      }
    },
    [serverSyncState, applyServerState]
  );

  const handleToggleSound = useCallback(() => {
    const nextSound = !soundEnabledRef.current;
    audioRef.current?.setEnabled(nextSound);
    setPersisted((prev) => ({
      ...prev,
      settings: { ...prev.settings, soundEnabled: nextSound },
    }));
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  const handleResetTank = useCallback(() => {
    audioRef.current?.setEnabled(false);
    setPendingCorpseRemoval(null);
    setPendingKillJellyfish(null);
    setInspectedJellyfishId(null);
    setFocusedJellyfishId(null);
    setHudVisible(false);
    setPanMode(false);
    setIsStandardFit(true);
    setZoom(1.0);
    viewPrefsRef.current = { ...DEFAULT_VIEW_PREFS };
    saveViewPrefs(viewPrefsRef.current);
    setZoomSignal((prev) => ({ target: 1.0, seq: prev.seq + 1, standardFit: true }));
    if (serverSyncState === 'live') {
      void resetTankOnServer().then((fresh) => {
        const next = fresh ?? createDefaultState();
        applyServerState(next, true);
        setResetKey((k) => k + 1);
      });
    } else {
      const fresh = createDefaultState();
      setPersisted(fresh);
      saveLocalCacheState(fresh);
      setResetKey((k) => k + 1);
    }
  }, [serverSyncState, applyServerState]);

  const handleImportState = useCallback(
    (imported: PersistedState) => {
      setPendingCorpseRemoval(null);
      setPendingKillJellyfish(null);
      setInspectedJellyfishId(null);
      setFocusedJellyfishId(null);
      if (serverSyncState === 'live') {
        void importStateOnServer(imported).then((updated) => {
          const next = updated ?? imported;
          applyServerState(next);
          setResetKey((k) => k + 1);
        });
      } else {
        setPersisted(imported);
        saveLocalCacheState(imported);
        setResetKey((k) => k + 1);
      }
    },
    [serverSyncState, applyServerState]
  );

  const inspectedJellyfish =
    inspectedJellyfishId !== null
      ? persisted.jellyfish.find((j) => j.id === inspectedJellyfishId) ?? null
      : null;
  const focusedJellyfish =
    focusedJellyfishId !== null
      ? persisted.jellyfish.find((j) => j.id === focusedJellyfishId) ?? null
      : null;

  const minZoom = computeMinZoom(fitZoom);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#02050e]">
      <AquariumCanvas
        key={resetKey}
        persisted={persisted}
        serverConnected={serverSyncState === 'live'}
        audioEngine={audioRef.current}
        initialViewPrefs={viewPrefsRef.current}
        feedSignal={feedSignal}
        feedTargetSignal={feedTargetSignal}
        zoomSignal={zoomSignal}
        adoptSignal={adoptSignal}
        removeCorpseSignal={removeCorpseSignal}
        panMode={panMode}
        inspectedJellyfishId={inspectedJellyfishId}
        focusedJellyfishId={focusedJellyfishId}
        onRosterSync={handleRosterSync}
        onJellyfishAte={handleJellyfishAte}
        onJellyfishStressDeath={handleJellyfishStressDeath}
        onSharkAteJellyfish={handleSharkAteJellyfish}
        onTurtleAteJellyfish={handleTurtleAteJellyfish}
        onSelectCorpse={(corpse) => setPendingCorpseRemoval(corpse)}
        onInspectJellyfish={setInspectedJellyfishId}
        onFocusJellyfish={setFocusedJellyfishId}
        onFoodCountChange={setActiveFoodCount}
        onZoomChanged={setZoom}
        onFitZoomChanged={setFitZoom}
        onViewCameraChange={handleViewCameraChange}
        onPixelShiftChange={setHudShift}
      />

      <HudOverlay
        persisted={persisted}
        hudVisible={hudVisible}
        drawerOpen={drawerOpen}
        isFullscreen={isFullscreen}
        zoom={zoom}
        fitZoom={fitZoom}
        minZoom={minZoom}
        isStandardFit={isStandardFit}
        panMode={panMode}
        activeFoodCount={activeFoodCount}
        wakeLockStatus={wakeLockStatus}
        hudShift={hudShift}
        pendingCorpseRemoval={pendingCorpseRemoval}
        pendingKillJellyfish={pendingKillJellyfish}
        inspectedJellyfish={inspectedJellyfish}
        focusedJellyfish={focusedJellyfish}
        serverSyncState={serverSyncState}
        onToggleHud={() => setHudVisible((v) => !v)}
        onOpenDrawer={() => setDrawerOpen(true)}
        onCloseDrawer={() => setDrawerOpen(false)}
        onFeed={() => setFeedSignal((n) => n + 1)}
        onFeedTarget={(jellyfishId) =>
          setFeedTargetSignal((prev) => ({ id: jellyfishId, seq: prev.seq + 1 }))
        }
        onAdoptJellyfish={handleAdoptJellyfish}
        onZoomStep={(nextZoom) => {
          setIsStandardFit(false);
          setZoomSignal((prev) => ({ target: nextZoom, seq: prev.seq + 1, standardFit: false }));
        }}
        onResetToStandardZoom={() => {
          setIsStandardFit(true);
          setZoomSignal((prev) => ({ target: fitZoom, seq: prev.seq + 1, standardFit: true }));
        }}
        onTogglePanMode={() => setPanMode((p) => !p)}
        onToggleSound={handleToggleSound}
        onToggleFullscreen={handleToggleFullscreen}
        onUpdateSettings={handleUpdateSettings}
        onUpdateJellyfish={handleUpdateJellyfish}
        onInspectJellyfish={setInspectedJellyfishId}
        onFocusJellyfish={setFocusedJellyfishId}
        onImportState={handleImportState}
        onResetTank={handleResetTank}
        onRequestRemoveCorpse={(corpse) => setPendingCorpseRemoval(corpse)}
        onConfirmRemoveCorpse={handleConfirmRemoveCorpse}
        onCancelRemoveCorpse={() => setPendingCorpseRemoval(null)}
        onRequestKillJellyfish={(j) => setPendingKillJellyfish(j)}
        onConfirmKillJellyfish={handleConfirmKillJellyfish}
        onCancelKillJellyfish={() => setPendingKillJellyfish(null)}
      />
    </main>
  );
}
