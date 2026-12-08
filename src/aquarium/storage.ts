import {
  applyOfflineTimeDecay,
  computeGrowthStage,
  createDefaultRoster,
  createDefaultState,
  rollRandomLifespanDays,
  rollReproIntervalSeconds,
  rollTankBirthGapSeconds,
  sanitizePersistedState,
} from './ecology';
import { PersistedState } from './types';

export {
  applyOfflineTimeDecay,
  computeGrowthStage,
  createDefaultRoster,
  createDefaultState,
  rollRandomLifespanDays,
  rollReproIntervalSeconds,
  rollTankBirthGapSeconds,
  sanitizePersistedState,
};

const STORAGE_KEY = 'abyssal_ascii_tank_v4';
const LEGACY_STORAGE_KEYS = [
  'abyssal_ascii_tank_v3',
  'abyssal_ascii_tank_v2',
  'abyssal_ascii_tank_v1',
];

export function loadLocalCacheState(): PersistedState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ??
      LEGACY_STORAGE_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) ??
      null;
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    return applyOfflineTimeDecay(sanitizePersistedState(parsed));
  } catch {
    return createDefaultState();
  }
}

export function saveLocalCacheState(state: PersistedState): void {
  try {
    const payload: PersistedState = {
      ...state,
      lastSavedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function exportStateAsJson(state: PersistedState): void {
  const fav = state.jellyfish.find((j) => j.isFavorite) ?? state.jellyfish[0];
  const safeName = (fav?.name ?? 'abyssal').replace(/[^a-zA-Z0-9_-]/g, '_') || 'abyssal';
  const dataStr = JSON.stringify(
    {
      ...state,
      lastSavedAt: Date.now(),
    },
    null,
    2
  );
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_tank_backup.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function computeElapsedDays(createdAt: number): number {
  const diff = Math.max(0, Date.now() - createdAt);
  return Math.floor(diff / (1000 * 60 * 60 * 24)) + 1;
}

const VIEW_PREFS_STORAGE_KEY = 'abyssal_view_prefs_v1';

export interface ViewPrefs {
  isStandardFit: boolean;
  zoom: number;
  cameraXRatio: number;
  cameraYRatio: number;
  panMode: boolean;
  hudVisible: boolean;
  focusedJellyfishId: number | null;
}

export const DEFAULT_VIEW_PREFS: ViewPrefs = {
  isStandardFit: true,
  zoom: 1.0,
  cameraXRatio: 0.5,
  cameraYRatio: 0.5,
  panMode: false,
  hudVisible: false,
  focusedJellyfishId: null,
};

export function loadViewPrefs(): ViewPrefs {
  try {
    const raw = localStorage.getItem(VIEW_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VIEW_PREFS };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_VIEW_PREFS };
    const obj = parsed as Record<string, unknown>;

    const zoom =
      typeof obj.zoom === 'number' && Number.isFinite(obj.zoom)
        ? Math.max(0.25, Math.min(2.6, obj.zoom))
        : DEFAULT_VIEW_PREFS.zoom;
    const cameraXRatio =
      typeof obj.cameraXRatio === 'number' && Number.isFinite(obj.cameraXRatio)
        ? Math.max(0, Math.min(1, obj.cameraXRatio))
        : 0.5;
    const cameraYRatio =
      typeof obj.cameraYRatio === 'number' && Number.isFinite(obj.cameraYRatio)
        ? Math.max(0, Math.min(1, obj.cameraYRatio))
        : 0.5;

    return {
      isStandardFit: typeof obj.isStandardFit === 'boolean' ? obj.isStandardFit : true,
      zoom,
      cameraXRatio,
      cameraYRatio,
      panMode: typeof obj.panMode === 'boolean' ? obj.panMode : false,
      hudVisible: typeof obj.hudVisible === 'boolean' ? obj.hudVisible : false,
      focusedJellyfishId:
        typeof obj.focusedJellyfishId === 'number' && Number.isFinite(obj.focusedJellyfishId)
          ? obj.focusedJellyfishId
          : null,
    };
  } catch {
    return { ...DEFAULT_VIEW_PREFS };
  }
}

export function saveViewPrefs(prefs: ViewPrefs): void {
  try {
    localStorage.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

