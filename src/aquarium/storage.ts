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

let lastLocalCacheWriteAt = 0;

export function saveLocalCacheState(state: PersistedState, force = false): void {
  const now = Date.now();
  if (!force && now - lastLocalCacheWriteAt < 10_000) {
    return;
  }
  lastLocalCacheWriteAt = now;
  try {
    const payload: PersistedState = {
      ...state,
      lastSavedAt: now,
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
