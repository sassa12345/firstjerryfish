import { sanitizePersistedState } from './storage';
import { AquariumSettings, CreaturePaletteId, PersistedState } from './types';

async function postJson(url: string, body?: unknown): Promise<PersistedState | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { state?: unknown };
    return data.state ? sanitizePersistedState(data.state) : null;
  } catch {
    return null;
  }
}

async function patchJson(url: string, body: unknown): Promise<PersistedState | null> {
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { state?: unknown };
    return data.state ? sanitizePersistedState(data.state) : null;
  } catch {
    return null;
  }
}

export async function fetchServerTankState(): Promise<PersistedState | null> {
  try {
    const res = await fetch('/api/tank', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { state?: unknown };
    return data.state ? sanitizePersistedState(data.state) : null;
  } catch {
    return null;
  }
}

export function subscribeTankStream(
  onUpdate: (state: PersistedState) => void,
  onStatusChange: (connected: boolean) => void
): () => void {
  const es = new EventSource('/api/tank/stream');
  es.onopen = () => onStatusChange(true);
  es.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data) as unknown;
      onUpdate(sanitizePersistedState(parsed));
      onStatusChange(true);
    } catch {
      // ignore malformed event
    }
  };
  es.onerror = () => {
    onStatusChange(false);
  };
  return () => {
    es.close();
  };
}

export function reportEatToServer(
  events: { jellyfishId: number; nutrition: number }[]
): Promise<PersistedState | null> {
  return postJson('/api/tank/eat', { events });
}

export function requestAdoptOnServer(): Promise<PersistedState | null> {
  return postJson('/api/tank/adopt');
}

export function requestKillOnServer(
  id: number,
  cause: 'culled' | 'stress' = 'culled'
): Promise<PersistedState | null> {
  return postJson('/api/tank/kill', { id, cause });
}

export function requestSharkEatOnServer(id: number): Promise<PersistedState | null> {
  return postJson('/api/tank/shark-eat', { id });
}

export function requestRemoveCorpseOnServer(id: number): Promise<PersistedState | null> {
  return postJson('/api/tank/corpse/remove', { id });
}

export function updateJellyfishOnServer(
  id: number,
  patch: { name?: string; paletteId?: CreaturePaletteId; isFavorite?: boolean }
): Promise<PersistedState | null> {
  return patchJson(`/api/tank/jellyfish/${id}`, patch);
}

export function updateSettingsOnServer(
  patch: Partial<AquariumSettings>
): Promise<PersistedState | null> {
  return patchJson('/api/tank/settings', patch);
}

export function importStateOnServer(state: PersistedState): Promise<PersistedState | null> {
  return postJson('/api/tank/import', state);
}

export function resetTankOnServer(): Promise<PersistedState | null> {
  return postJson('/api/tank/reset');
}
