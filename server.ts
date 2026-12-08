import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import {
  MAX_CORPSES_STORED,
  MAX_JELLYFISH_ROSTER,
  applyOfflineTimeDecay,
  computeGrowthStage,
  createDefaultState,
  getNextEntityId,
  makeCorpseFromJellyfish,
  rollRandomLifespanDays,
  rollReproIntervalSeconds,
  rollTankBirthGapSeconds,
  sanitizePersistedState,
  stepHeadlessEcology,
} from './src/aquarium/ecology.ts';
import type { CreaturePaletteId, PersistedState } from './src/aquarium/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const HAS_BUILT_DIST = fsSync.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  (process.env.npm_lifecycle_event === 'start' && HAS_BUILT_DIST);

const BASE_DATA_DIR = path.resolve(process.cwd(), process.env.TANK_DATA_DIR || './data');
const STATE_FILE = path.resolve(BASE_DATA_DIR, 'tank-state.json');

if (!STATE_FILE.startsWith(BASE_DATA_DIR + path.sep)) {
  throw new Error('Invalid TANK_DATA_DIR path');
}

const PALETTES: CreaturePaletteId[] = ['cyan', 'mint', 'lavender', 'gold'];

let writeQueue: Promise<void> = Promise.resolve();

async function loadOrInitServerState(): Promise<PersistedState> {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    const sanitized = sanitizePersistedState(parsed);
    const caughtUp = applyOfflineTimeDecay(sanitized);
    await persistStateToDisk(caughtUp);
    return caughtUp;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      const fresh = createDefaultState();
      await persistStateToDisk(fresh);
      return fresh;
    }
    const fallback = createDefaultState();
    await persistStateToDisk(fallback);
    return fallback;
  }
}

function persistStateToDisk(state: PersistedState): Promise<void> {
  const snapshot = JSON.stringify(state, null, 2);
  const task = writeQueue.then(async () => {
    await fs.mkdir(BASE_DATA_DIR, { recursive: true });
    const tmpFile = `${STATE_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmpFile, snapshot, 'utf8');
    await fs.rename(tmpFile, STATE_FILE);
  });
  writeQueue = task.catch(() => undefined);
  return task;
}

async function startServer(): Promise<void> {
  let liveState = await loadOrInitServerState();
  const sseClients = new Set<Response>();
  let lastDiskSaveAt = Date.now();

  const broadcastState = () => {
    if (sseClients.size === 0) return;
    const payload = `data: ${JSON.stringify(liveState)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const commitState = async (nextState: PersistedState, saveImmediately = true) => {
    liveState = nextState;
    broadcastState();
    if (saveImmediately) {
      lastDiskSaveAt = Date.now();
      await persistStateToDisk(liveState);
    }
  };

  // Continuous 24/7 server-side aquarium simulation loop (ticks every 2 seconds)
  const simInterval = setInterval(() => {
    try {
      const now = Date.now();
      const dtSeconds = Math.max(0.5, Math.min(30, (now - liveState.lastSavedAt) / 1000));
      const result = stepHeadlessEcology(liveState, dtSeconds, {
        simulateTurtlePredation: sseClients.size === 0,
      });
      liveState = result.state;
      broadcastState();

      if (result.eventOccurred || now - lastDiskSaveAt >= 15000) {
        lastDiskSaveAt = now;
        void persistStateToDisk(liveState);
      }
    } catch (err) {
      console.error('Simulation loop tick error:', err);
    }
  }, 2000);

  // Keepalive ping for SSE clients
  const pingInterval = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20000);

  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      simulationRunning: true,
      livingCount: liveState.jellyfish.length,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/api/tank', (_req: Request, res: Response) => {
    res.json({ exists: true, state: liveState });
  });

  app.get('/api/tank/stream', (req: Request, res: Response) => {
    req.socket?.setNoDelay?.(true);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`data: ${JSON.stringify(liveState)}\n\n`);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.post('/api/tank/eat', async (req: Request, res: Response) => {
    const body = req.body as { events?: unknown };
    if (!body || !Array.isArray(body.events)) {
      res.status(400).json({ error: 'invalid_eat_events' });
      return;
    }

    let fedTotal = 0;
    let bornTotal = 0;
    let nextId = getNextEntityId(liveState);
    const newborn: PersistedState['jellyfish'] = [];

    const eventMap = new Map<number, number>();
    for (const ev of body.events) {
      if (!ev || typeof ev !== 'object') continue;
      const item = ev as { jellyfishId?: unknown; nutrition?: unknown };
      if (typeof item.jellyfishId === 'number' && typeof item.nutrition === 'number') {
        const safeNutr = Math.max(1, Math.min(30, item.nutrition));
        eventMap.set(item.jellyfishId, (eventMap.get(item.jellyfishId) ?? 0) + safeNutr);
      }
    }

    let birthOccurredNow = false;
    const updated = liveState.jellyfish.map((j) => {
      const gained = eventMap.get(j.id);
      if (!gained) return j;
      fedTotal += 1;

      const nextFullness = Math.min(100, j.fullness + gained);
      const nextVitality = Math.min(100, j.vitality + 8);
      const nextGrowth = j.growthProgress + 0.06;
      const nextStage = computeGrowthStage(nextGrowth);
      let nextIsBaby = j.isBaby;
      let nextName = j.name;
      if (nextIsBaby && nextStage >= 1) {
        nextIsBaby = false;
        if (nextName.startsWith('Baby-')) {
          nextName = `Mob-${j.id}`;
        }
      }

      // Gentle 30-minute breeding readiness nudge on meal (never bypassing 1-3 day rhythm)
      let nextReproCooldown =
        typeof j.reproCooldownSeconds === 'number' && Number.isFinite(j.reproCooldownSeconds)
          ? j.reproCooldownSeconds
          : rollReproIntervalSeconds();
      if (nextFullness >= 75) {
        nextReproCooldown = Math.max(0, nextReproCooldown - 1800);
      }

      let postBreedFullness = nextFullness;
      if (
        !birthOccurredNow &&
        !nextIsBaby &&
        nextStage >= 1 &&
        nextFullness >= 74 &&
        nextVitality >= 72 &&
        nextReproCooldown <= 0 &&
        liveState.jellyfish.length + newborn.length < MAX_JELLYFISH_ROSTER
      ) {
        const babyCount = Math.random() < 0.38 ? 2 : 1;
        const allowed = Math.min(
          babyCount,
          MAX_JELLYFISH_ROSTER - (liveState.jellyfish.length + newborn.length)
        );
        for (let b = 0; b < allowed; b++) {
          const babyId = nextId++;
          const pal = Math.random() < 0.7 ? j.paletteId : PALETTES[babyId % PALETTES.length];
          newborn.push({
            id: babyId,
            name: `Baby-${babyId}`,
            isFavorite: false,
            isBaby: true,
            variant: (babyId % 3) as 0 | 1 | 2,
            paletteId: pal,
            stage: 0,
            growthProgress: 0,
            fullness: 54,
            vitality: 95,
            ageSeconds: 0,
            maxLifespanDays: rollRandomLifespanDays(5),
            reproCooldownSeconds: rollReproIntervalSeconds(),
          });
          bornTotal += 1;
        }
        nextReproCooldown = rollReproIntervalSeconds();
        postBreedFullness = Math.max(46, nextFullness - 12);
        birthOccurredNow = true;
      }

      return {
        ...j,
        name: nextName,
        isBaby: nextIsBaby,
        stage: nextStage,
        growthProgress: nextGrowth,
        fullness: postBreedFullness,
        vitality: nextVitality,
        reproCooldownSeconds: nextReproCooldown,
      };
    });

    if (birthOccurredNow) {
      const minGap = rollTankBirthGapSeconds();
      for (let i = 0; i < updated.length; i++) {
        if (updated[i].reproCooldownSeconds < minGap) {
          updated[i] = {
            ...updated[i],
            reproCooldownSeconds: Math.round(minGap + Math.random() * 43200),
          };
        }
      }
    }

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        totalFedCount: liveState.totalFedCount + fedTotal,
        totalBornCount: liveState.totalBornCount + bornTotal,
        jellyfish: [...updated, ...newborn].slice(0, MAX_JELLYFISH_ROSTER),
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  app.post('/api/tank/adopt', async (_req: Request, res: Response) => {
    if (liveState.jellyfish.length >= MAX_JELLYFISH_ROSTER) {
      res.status(409).json({ error: 'roster_full' });
      return;
    }
    const id = getNextEntityId(liveState);
    const hasFav = liveState.jellyfish.some((j) => j.isFavorite);
    const pal = PALETTES[id % PALETTES.length];
    const newcomer = {
      id,
      name: !hasFav ? 'Lumina' : `Mob-${id}`,
      isFavorite: !hasFav,
      isBaby: false,
      variant: (id % 3) as 0 | 1 | 2,
      paletteId: pal,
      stage: 1 as const,
      growthProgress: 5.0,
      fullness: 70,
      vitality: 95,
      ageSeconds: 5.0 * 86400,
      maxLifespanDays: rollRandomLifespanDays(10),
      reproCooldownSeconds: rollReproIntervalSeconds(),
    };

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        totalBornCount: liveState.totalBornCount + 1,
        jellyfish: [...liveState.jellyfish, newcomer],
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  app.post('/api/tank/kill', async (req: Request, res: Response) => {
    const body = req.body as { id?: unknown; cause?: unknown };
    const id = Number(body?.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'invalid_id' });
      return;
    }
    const target = liveState.jellyfish.find((j) => j.id === id);
    if (!target) {
      res.status(404).json({ error: 'not_found' });
      return;
    }

    const safeCause = body?.cause === 'stress' ? 'stress' : 'culled';
    const corpse = makeCorpseFromJellyfish(target, safeCause, false);
    const remaining = liveState.jellyfish.filter((j) => j.id !== id);

    // Promote another survivor if the favorite died so HUD stays helpful
    if (target.isFavorite && remaining.length > 0 && !remaining.some((j) => j.isFavorite)) {
      remaining[0] = { ...remaining[0], isFavorite: true };
    }

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        totalDiedCount: liveState.totalDiedCount + 1,
        jellyfish: remaining,
        corpses: [...liveState.corpses, corpse].slice(-MAX_CORPSES_STORED),
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  const handlePredatorEat = async (req: Request, res: Response) => {
    const id = Number((req.body as { id?: unknown })?.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'invalid_id' });
      return;
    }
    const target = liveState.jellyfish.find((j) => j.id === id);
    if (!target) {
      res.status(404).json({ error: 'not_found' });
      return;
    }

    const remaining = liveState.jellyfish.filter((j) => j.id !== id);
    if (target.isFavorite && remaining.length > 0 && !remaining.some((j) => j.isFavorite)) {
      remaining[0] = { ...remaining[0], isFavorite: true };
    }

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        totalDiedCount: liveState.totalDiedCount + 1,
        jellyfish: remaining,
      },
      true
    );
    res.json({ ok: true, state: liveState });
  };

  app.post('/api/tank/shark-eat', handlePredatorEat);
  app.post('/api/tank/predator-eat', handlePredatorEat);

  app.post('/api/tank/corpse/remove', async (req: Request, res: Response) => {
    const id = Number((req.body as { id?: unknown })?.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'invalid_id' });
      return;
    }
    const nextCorpses = liveState.corpses.filter((c) => c.id !== id);
    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        corpses: nextCorpses,
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  app.patch('/api/tank/jellyfish/:id', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'invalid_id' });
      return;
    }
    const body = req.body as {
      name?: unknown;
      paletteId?: unknown;
      isFavorite?: unknown;
    };

    const nextList = liveState.jellyfish.map((j) => {
      if (body.isFavorite === true) {
        if (j.id !== id) return { ...j, isFavorite: false };
      }
      if (j.id !== id) return j;
      const nextName =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 24)
          : j.name;
      const nextPal =
        typeof body.paletteId === 'string' &&
        PALETTES.includes(body.paletteId as CreaturePaletteId)
          ? (body.paletteId as CreaturePaletteId)
          : j.paletteId;
      return {
        ...j,
        name: nextName,
        paletteId: nextPal,
        isFavorite: typeof body.isFavorite === 'boolean' ? body.isFavorite : j.isFavorite,
      };
    });

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        jellyfish: nextList,
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  app.patch('/api/tank/settings', async (req: Request, res: Response) => {
    const nextSanitized = sanitizePersistedState({
      ...liveState,
      settings: {
        ...liveState.settings,
        ...(req.body && typeof req.body === 'object' ? req.body : {}),
      },
    });

    await commitState(
      {
        ...liveState,
        lastSavedAt: Date.now(),
        settings: nextSanitized.settings,
      },
      true
    );
    res.json({ ok: true, state: liveState });
  });

  app.post('/api/tank/import', async (req: Request, res: Response) => {
    const imported = sanitizePersistedState(req.body);
    await commitState({ ...imported, lastSavedAt: Date.now() }, true);
    res.json({ ok: true, state: liveState });
  });

  app.post('/api/tank/reset', async (_req: Request, res: Response) => {
    const fresh = createDefaultState();
    await commitState(fresh, true);
    res.json({ ok: true, state: liveState });
  });

  if (!IS_PRODUCTION) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Abyssal ASCII server running continuously on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = async () => {
    clearInterval(simInterval);
    clearInterval(pingInterval);
    await persistStateToDisk({ ...liveState, lastSavedAt: Date.now() });
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void gracefulShutdown());
  process.on('SIGTERM', () => void gracefulShutdown());
  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception in aquarium server:', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection in aquarium server:', reason);
  });
}

void startServer();
