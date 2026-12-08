import { sanitizePersistedState } from './storage';
import { AquariumSettings, CreaturePaletteId, PersistedState } from './types';

async function postJson(url: string, body?: unknown): Promise<PersistedState | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive: true,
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
      keepalive: true,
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
  let disposed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let retryDelayMs = 2000;
  let lastMessageAt = Date.now();

  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const closeCurrent = () => {
    if (es) {
      es.onopen = null;
      es.onmessage = null;
      es.onerror = null;
      es.close();
      es = null;
    }
  };

  const scheduleReconnect = (delayMs?: number) => {
    if (disposed || reconnectTimer !== null) return;
    const wait = delayMs ?? retryDelayMs;
    retryDelayMs = Math.min(15000, Math.round(retryDelayMs * 1.6));
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, wait);
  };

  const connect = () => {
    if (disposed) return;
    clearReconnect();
    closeCurrent();

    const nextEs = new EventSource('/api/tank/stream');
    es = nextEs;

    nextEs.onopen = () => {
      if (disposed || es !== nextEs) return;
      retryDelayMs = 2000;
      lastMessageAt = Date.now();
      onStatusChange(true);
    };

    nextEs.onmessage = (ev) => {
      if (disposed || es !== nextEs) return;
      lastMessageAt = Date.now();
      retryDelayMs = 2000;
      try {
        const parsed = JSON.parse(ev.data) as unknown;
        onUpdate(sanitizePersistedState(parsed));
        onStatusChange(true);
      } catch {
        // ignore malformed event
      }
    };

    nextEs.onerror = () => {
      if (disposed || es !== nextEs) return;
      onStatusChange(false);
      // Force close and manually reconnect with backoff so proxies/sleep never strand EventSource
      closeCurrent();
      scheduleReconnect();
    };
  };

  const recoverNow = () => {
    if (disposed) return;
    void fetchServerTankState().then((latest) => {
      if (!disposed && latest) {
        lastMessageAt = Date.now();
        onUpdate(latest);
        onStatusChange(true);
      }
    });
    if (!es || es.readyState === EventSource.CLOSED) {
      retryDelayMs = 2000;
      connect();
    }
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      recoverNow();
    }
  };

  const handleOnline = () => {
    recoverNow();
  };

  // Watchdog: if SSE silently stalled (e.g. half-open tablet sleep socket), recycle it
  const watchdogId = window.setInterval(() => {
    if (disposed) return;
    if (document.visibilityState === 'visible' && Date.now() - lastMessageAt > 14000) {
      recoverNow();
      if (es) {
        retryDelayMs = 2000;
        connect();
      }
    }
  }, 15000);

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('online', handleOnline);
  connect();

  return () => {
    disposed = true;
    clearReconnect();
    window.clearInterval(watchdogId);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('online', handleOnline);
    closeCurrent();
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

export function requestPredatorEatOnServer(id: number): Promise<PersistedState | null> {
  return postJson('/api/tank/predator-eat', { id });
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
