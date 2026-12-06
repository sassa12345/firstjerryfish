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
import {
  createDefaultState,
  loadLocalCacheState,
  saveLocalCacheState,
} from './aquarium/storage';
import {
  AquariumSettings,
  CreaturePaletteId,
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
} from './aquarium/types';
import { AquariumCanvas } from './components/AquariumCanvas';
import { HudOverlay } from './components/HudOverlay';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

const SESSION_RESTORE_KEY = 'abyssal_session_restore_v1';

interface SessionRestoreState {
  hudVisible?: boolean;
  focusedJellyfishId?: number | null;
  panMode?: boolean;
}

function readAndClearSessionRestore(): SessionRestoreState {
  try {
    const raw = sessionStorage.getItem(SESSION_RESTORE_KEY);
    if (!raw) return {};
    sessionStorage.removeItem(SESSION_RESTORE_KEY);
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as SessionRestoreState) : {};
  } catch {
    return {};
  }
}

export default function App() {
  const initialSessionRef = useRef<SessionRestoreState | null>(null);
  if (initialSessionRef.current === null) {
    initialSessionRef.current = readAndClearSessionRestore();
  }

  const [persisted, setPersisted] = useState<PersistedState>(() => loadLocalCacheState());
  const [hudVisible, setHudVisible] = useState(() => Boolean(initialSessionRef.current?.hudVisible));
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
  const [focusedJellyfishId, setFocusedJellyfishId] = useState<number | null>(() =>
    typeof initialSessionRef.current?.focusedJellyfishId === 'number'
      ? initialSessionRef.current.focusedJellyfishId
      : null
  );
  const [activeFoodCount, setActiveFoodCount] = useState(0);
  const [zoom, setZoom] = useState(1.0);
  const [zoomSignal, setZoomSignal] = useState({ target: 1.0, seq: 0 });
  const [panMode, setPanMode] = useState(() => Boolean(initialSessionRef.current?.panMode));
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
  const persistedLatestRef = useRef(persisted);
  persistedLatestRef.current = persisted;
  const uiInteractionBusyRef = useRef(false);
  uiInteractionBusyRef.current =
    drawerOpen || pendingKillJellyfish !== null || pendingCorpseRemoval !== null;
  const sessionViewRef = useRef<SessionRestoreState>({
    hudVisible,
    focusedJellyfishId,
    panMode,
  });
  sessionViewRef.current = {
    hudVisible,
    focusedJellyfishId,
    panMode,
  };

  const applyServerState = useCallback((next: PersistedState) => {
    setPersisted((prev) => ({
      ...next,
      // Sound playback stays per-browser-session (starts muted until user toggles)
      settings: {
        ...next.settings,
        soundEnabled: prev.settings.soundEnabled,
      },
    }));
    saveLocalCacheState(next);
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

  // Force-flush local cache cleanly when backgrounding/unloading
  useEffect(() => {
    const flushNow = () => saveLocalCacheState(persistedLatestRef.current, true);
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flushNow);
    };
  }, []);

  const performCleanRestart = useCallback(async () => {
    saveLocalCacheState(persistedLatestRef.current, true);
    try {
      sessionStorage.setItem(SESSION_RESTORE_KEY, JSON.stringify(sessionViewRef.current));
    } catch {
      // ignore storage quota
    }

    // Verify server/network reachability before full reload so offline tablets never hit a blank error screen
    let canReload = false;
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
      window.clearTimeout(timeoutId);
      canReload = res.ok;
    } catch {
      canReload = false;
    }

    if (canReload) {
      window.location.reload();
      return;
    }

    // Offline fallback: remount canvas + purge GPU sprite cache without leaving the app
    setDrawerOpen(false);
    setResetKey((k) => k + 1);
  }, []);

  // Periodic automatic clean restart (default every 15 min) for 24/7 always-on stability
  const autoReloadMinutes = persisted.settings.autoReloadMinutes;
  useEffect(() => {
    if (autoReloadMinutes <= 0) return;

    let cancelled = false;
    let timerId: number | null = null;
    const intervalMs = autoReloadMinutes * 60_000;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        if (uiInteractionBusyRef.current) {
          schedule(30_000);
          return;
        }
        void performCleanRestart().finally(() => {
          // Reschedule if offline fallback remounted in-place instead of reloading
          if (!cancelled) {
            schedule(intervalMs);
          }
        });
      }, delayMs);
    };

    schedule(intervalMs);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [autoReloadMinutes, performCleanRestart]);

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
      setPersisted((prev) => {
        const next: PersistedState = {
          ...prev,
          settings: { ...prev.settings, ...patch },
        };
        saveLocalCacheState(next, true);
        return next;
      });
      if (serverSyncState === 'live') {
        void updateSettingsOnServer(patch).then((updated) => {
          if (updated) applyServerState(updated);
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
    setZoom(1.0);
    setPanMode(false);
    if (serverSyncState === 'live') {
      void resetTankOnServer().then((fresh) => {
        const next = fresh ?? createDefaultState();
        applyServerState(next);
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

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#02050e]">
      <AquariumCanvas
        key={resetKey}
        persisted={persisted}
        serverConnected={serverSyncState === 'live'}
        audioEngine={audioRef.current}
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
        onPixelShiftChange={setHudShift}
      />

      <HudOverlay
        persisted={persisted}
        hudVisible={hudVisible}
        drawerOpen={drawerOpen}
        isFullscreen={isFullscreen}
        zoom={zoom}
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
        onZoomStep={(nextZoom) =>
          setZoomSignal((prev) => ({ target: nextZoom, seq: prev.seq + 1 }))
        }
        onTogglePanMode={() => setPanMode((p) => !p)}
        onToggleSound={handleToggleSound}
        onToggleFullscreen={handleToggleFullscreen}
        onUpdateSettings={handleUpdateSettings}
        onUpdateJellyfish={handleUpdateJellyfish}
        onInspectJellyfish={setInspectedJellyfishId}
        onFocusJellyfish={setFocusedJellyfishId}
        onImportState={handleImportState}
        onResetTank={handleResetTank}
        onTriggerRestart={() => void performCleanRestart()}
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
