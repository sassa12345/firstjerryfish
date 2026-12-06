import type {
  CreaturePaletteId,
  DeathCause,
  GrowthStage,
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
  TankExpansion,
  TimeMode,
} from './types';

export const CURRENT_STATE_VERSION = 4;
export const MAX_JELLYFISH_ROSTER = 18;
export const MAX_CORPSES_STORED = 30;

const PALETTES: CreaturePaletteId[] = ['cyan', 'mint', 'lavender', 'gold'];

export function rollRandomLifespanDays(minDays = 5): number {
  const floor = Math.max(5, Math.min(85, minDays));
  return Math.round((floor + Math.random() * (90 - floor)) * 10) / 10;
}

/**
 * Per-adult breeding cooldown (~2.0 to 4.5 real days).
 * Combined with tank-wide stagger on birth, produces 1-2 babies roughly every 1-3 days.
 */
export function rollReproIntervalSeconds(): number {
  return Math.round((2.0 + Math.random() * 2.5) * 86400);
}

/**
 * Minimum tank-wide stagger (~1.0 to 2.2 real days) applied to sibling adults
 * whenever a birth occurs so multiple adults do not spawn babies simultaneously.
 */
export function rollTankBirthGapSeconds(): number {
  return Math.round((1.0 + Math.random() * 1.2) * 86400);
}

/**
 * ~5 days per growth stage:
 * Stage 0: 0..4.99d, Stage 1: 5..9.99d, Stage 2: 10..14.99d, Stage 3: 15d+
 */
export function computeGrowthStage(growthDays: number): GrowthStage {
  if (growthDays >= 15) return 3;
  if (growthDays >= 10) return 2;
  if (growthDays >= 5) return 1;
  return 0;
}

/**
 * Initial aquarium starts with 3 moderate adult jellyfish (Stage 2).
 * Over time they breed babies (~1-2 every 1-3 days), grow, and eventually pass away.
 */
export function createDefaultRoster(
  favoritePalette: CreaturePaletteId = 'cyan'
): PersistedJellyfishSnapshot[] {
  return [
    {
      id: 1,
      name: 'Lumina',
      isFavorite: true,
      isBaby: false,
      variant: 0,
      paletteId: favoritePalette,
      stage: 2,
      growthProgress: 10.6,
      fullness: 76,
      vitality: 96,
      ageSeconds: 10.6 * 86400,
      maxLifespanDays: rollRandomLifespanDays(18),
      reproCooldownSeconds: Math.round(1.2 * 86400),
    },
    {
      id: 2,
      name: 'Mob-01',
      isFavorite: false,
      isBaby: false,
      variant: 1,
      paletteId: 'mint',
      stage: 2,
      growthProgress: 10.1,
      fullness: 74,
      vitality: 94,
      ageSeconds: 10.1 * 86400,
      maxLifespanDays: rollRandomLifespanDays(16),
      reproCooldownSeconds: Math.round(2.3 * 86400),
    },
    {
      id: 3,
      name: 'Mob-02',
      isFavorite: false,
      isBaby: false,
      variant: 2,
      paletteId: 'lavender',
      stage: 2,
      growthProgress: 11.2,
      fullness: 72,
      vitality: 95,
      ageSeconds: 11.2 * 86400,
      maxLifespanDays: rollRandomLifespanDays(17),
      reproCooldownSeconds: Math.round(3.4 * 86400),
    },
  ];
}

export function createDefaultState(): PersistedState {
  const now = Date.now();
  return {
    version: CURRENT_STATE_VERSION,
    createdAt: now,
    lastSavedAt: now,
    totalFedCount: 0,
    totalBornCount: 0,
    totalDiedCount: 0,
    jellyfish: createDefaultRoster('cyan'),
    corpses: [],
    settings: {
      timeMode: 'auto',
      palette: 'cyan',
      soundEnabled: false,
      wakeLockEnabled: true,
      burnInShiftEnabled: true,
      tankExpansion: 1,
    },
  };
}

export function getNextEntityId(state: PersistedState): number {
  const maxJ = state.jellyfish.reduce((m, j) => Math.max(m, j.id), 10);
  const maxC = state.corpses.reduce((m, c) => Math.max(m, c.id), 10);
  return Math.max(maxJ, maxC) + 1;
}

export function makeCorpseFromJellyfish(
  j: PersistedJellyfishSnapshot,
  cause: DeathCause,
  settled: boolean,
  xRatio?: number,
  y?: number
): PersistedCorpseSnapshot {
  const now = Date.now();
  return {
    id: j.id,
    name: j.name,
    stage: j.stage,
    paletteId: j.paletteId,
    xRatio: xRatio ?? 0.15 + ((j.id * 0.27) % 0.7),
    y: y ?? 99999,
    settled,
    tiltAngle: (j.id % 2 === 0 ? 1 : -1) * (1.08 + (j.id % 3) * 0.16),
    diedAt: now,
    ageDays: Math.floor(Math.min(j.ageSeconds / 86400, j.maxLifespanDays)),
    cause,
  };
}

/**
 * Real-time continuous ecology step shared by the 24/7 server ticker
 * and offline catch-up when the server itself restarts after downtime.
 *
 * Calibrated for always-on aquarium pacing:
 * - Fullness drains linearly to 0% in 3 real days (100% / 72h = ~1.389% per hour)
 * - Starvation drains vitality at ~3.2% per hour (~31h once empty)
 * - Healthy growth advances at 1 real day per day (~5 days per stage)
 * - Mature healthy adults breed 1-2 babies roughly once every 1-3 days across the tank
 */
export const HUNGER_PER_HOUR = 100 / 72; // 100% -> 0% in 3 days (72 hours)
export const HUNGER_PER_SECOND = HUNGER_PER_HOUR / 3600;

export function stepHeadlessEcology(
  state: PersistedState,
  elapsedSeconds: number
): { state: PersistedState; eventOccurred: boolean } {
  const dt = Math.max(0, elapsedSeconds);
  if (dt <= 0.001) {
    return { state, eventOccurred: false };
  }

  const now = Date.now();
  const dtHours = dt / 3600;
  const dtDays = dt / 86400;

  let nextId = getNextEntityId(state);
  const surviving: PersistedJellyfishSnapshot[] = [];
  const newborn: PersistedJellyfishSnapshot[] = [];
  const corpses = [...state.corpses];
  let newlyDied = 0;
  let newlyBorn = 0;
  let stageChanged = false;
  let birthOccurredInStep = false;

  for (const j of state.jellyfish) {
    const hungerPerHour = HUNGER_PER_HOUR;
    const fullnessLoss = dtHours * hungerPerHour;
    const nextFullness = Math.max(0, j.fullness - fullnessLoss);

    let nextVitality = j.vitality;
    if (nextFullness <= 0) {
      const starveHours = Math.max(0, dtHours - j.fullness / hungerPerHour);
      nextVitality = Math.max(0, j.vitality - starveHours * 3.2);
    } else if (nextFullness > 45) {
      nextVitality = Math.min(100, j.vitality + dtHours * 1.8);
    }

    const nextAgeSeconds = j.ageSeconds + dt;
    const nextAgeDays = nextAgeSeconds / 86400;
    const reachedLifespan = nextAgeDays >= j.maxLifespanDays;

    if (nextVitality <= 0 || reachedLifespan) {
      newlyDied += 1;
      corpses.push(
        makeCorpseFromJellyfish(
          {
            ...j,
            ageSeconds: nextAgeSeconds,
          },
          reachedLifespan ? 'lifespan' : 'starvation',
          dt > 60
        )
      );
      continue;
    }

    const healthyDays = nextFullness > 15 && nextVitality > 25 ? dtDays : dtDays * 0.2;
    const nextGrowth = j.growthProgress + healthyDays;
    const nextStage = computeGrowthStage(nextGrowth);
    if (nextStage !== j.stage) {
      stageChanged = true;
    }

    let nextName = j.name;
    let nextIsBaby = j.isBaby && nextStage === 0;
    if (j.isBaby && nextStage >= 1) {
      nextIsBaby = false;
      if (nextName.startsWith('Baby-')) {
        nextName = `Mob-${j.id}`;
      }
    }

    let updatedFullness = nextFullness;
    const baseCd =
      typeof j.reproCooldownSeconds === 'number' && Number.isFinite(j.reproCooldownSeconds)
        ? j.reproCooldownSeconds
        : rollReproIntervalSeconds();
    let nextReproCooldown = Math.max(0, baseCd - dt);

    // Calm breeding cadence: 1-2 babies roughly every 1-3 days tank-wide
    if (
      !birthOccurredInStep &&
      !nextIsBaby &&
      nextStage >= 1 &&
      nextReproCooldown <= 0 &&
      updatedFullness >= 68 &&
      nextVitality >= 72 &&
      surviving.length + newborn.length < MAX_JELLYFISH_ROSTER
    ) {
      const babyCount = Math.random() < 0.38 ? 2 : 1;
      const maxSlots = MAX_JELLYFISH_ROSTER - (surviving.length + newborn.length + 1);
      const allowed = Math.max(0, Math.min(babyCount, maxSlots));
      if (allowed > 0) {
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
          newlyBorn += 1;
        }
        updatedFullness = Math.max(46, updatedFullness - 12);
        nextReproCooldown = rollReproIntervalSeconds();
        birthOccurredInStep = true;
      }
    }

    surviving.push({
      ...j,
      name: nextName,
      isBaby: nextIsBaby,
      stage: nextStage,
      growthProgress: nextGrowth,
      fullness: updatedFullness,
      vitality: nextVitality,
      ageSeconds: nextAgeSeconds,
      reproCooldownSeconds: nextReproCooldown,
    });
  }

  // If a birth happened this step, enforce a 1-2.2 day stagger on other adults so births stay ~1-3 days apart
  if (birthOccurredInStep) {
    const minGap = rollTankBirthGapSeconds();
    for (let i = 0; i < surviving.length; i++) {
      if (surviving[i].reproCooldownSeconds < minGap) {
        surviving[i] = {
          ...surviving[i],
          reproCooldownSeconds: Math.round(minGap + Math.random() * 43200),
        };
      }
    }
  }

  const allLiving = [...surviving, ...newborn].slice(0, MAX_JELLYFISH_ROSTER);

  return {
    eventOccurred: newlyDied > 0 || newlyBorn > 0 || stageChanged,
    state: {
      ...state,
      version: CURRENT_STATE_VERSION,
      lastSavedAt: now,
      totalBornCount: state.totalBornCount + newlyBorn,
      totalDiedCount: state.totalDiedCount + newlyDied,
      jellyfish: allLiving,
      corpses: corpses.slice(-MAX_CORPSES_STORED),
    },
  };
}

export function applyOfflineTimeDecay(state: PersistedState): PersistedState {
  const now = Date.now();
  const elapsedSeconds = Math.max(0, (now - state.lastSavedAt) / 1000);
  if (elapsedSeconds <= 0.5) {
    return {
      ...state,
      lastSavedAt: now,
    };
  }
  const res = stepHeadlessEcology(state, elapsedSeconds);
  return {
    ...res.state,
    lastSavedAt: now,
  };
}

const VALID_TIME_MODES: TimeMode[] = ['auto', 'morning', 'noon', 'dusk', 'night'];
const VALID_PALETTES: CreaturePaletteId[] = ['cyan', 'mint', 'lavender', 'gold'];
const VALID_EXPANSIONS: TankExpansion[] = [0.75, 1, 1.6, 2.4];

export function sanitizePersistedState(input: unknown): PersistedState {
  const def = createDefaultState();
  if (!input || typeof input !== 'object') return def;

  const obj = input as Record<string, unknown>;
  const settingsObj =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : {};

  const palette = VALID_PALETTES.includes(settingsObj.palette as CreaturePaletteId)
    ? (settingsObj.palette as CreaturePaletteId)
    : def.settings.palette;

  const timeMode = VALID_TIME_MODES.includes(settingsObj.timeMode as TimeMode)
    ? (settingsObj.timeMode as TimeMode)
    : def.settings.timeMode;

  const tankExpansion = VALID_EXPANSIONS.includes(settingsObj.tankExpansion as TankExpansion)
    ? (settingsObj.tankExpansion as TankExpansion)
    : def.settings.tankExpansion;

  let jellyfish: PersistedJellyfishSnapshot[] = [];
  if (Array.isArray(obj.jellyfish)) {
    jellyfish = obj.jellyfish
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 24)
      .map((item, idx) => {
        const gp =
          typeof item.growthProgress === 'number' && Number.isFinite(item.growthProgress)
            ? Math.max(0, Math.min(999, item.growthProgress))
            : 10;
        const pal = VALID_PALETTES.includes(item.paletteId as CreaturePaletteId)
          ? (item.paletteId as CreaturePaletteId)
          : 'cyan';
        const variantNum =
          item.variant === 0 || item.variant === 1 || item.variant === 2
            ? item.variant
            : ((idx % 3) as 0 | 1 | 2);
        const ageSec =
          typeof item.ageSeconds === 'number' && Number.isFinite(item.ageSeconds)
            ? Math.max(0, item.ageSeconds)
            : gp * 86400;
        const maxLife =
          typeof item.maxLifespanDays === 'number' &&
          Number.isFinite(item.maxLifespanDays) &&
          item.maxLifespanDays >= 5 &&
          item.maxLifespanDays <= 90
            ? item.maxLifespanDays
            : rollRandomLifespanDays(Math.ceil(ageSec / 86400) + 5);
        const reproCd =
          typeof item.reproCooldownSeconds === 'number' &&
          Number.isFinite(item.reproCooldownSeconds) &&
          item.reproCooldownSeconds >= 0
            ? Math.min(10 * 86400, item.reproCooldownSeconds)
            : Math.round((1.1 + ((idx * 0.73) % 2.4)) * 86400);
        return {
          id: typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : idx + 1,
          name:
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim().slice(0, 24)
              : `Jelly-${idx + 1}`,
          isFavorite: Boolean(item.isFavorite),
          isBaby: Boolean(item.isBaby),
          variant: variantNum,
          paletteId: pal,
          stage: computeGrowthStage(gp),
          growthProgress: gp,
          fullness:
            typeof item.fullness === 'number' && Number.isFinite(item.fullness)
              ? Math.max(0, Math.min(100, item.fullness))
              : 65,
          vitality:
            typeof item.vitality === 'number' && Number.isFinite(item.vitality)
              ? Math.max(0, Math.min(100, item.vitality))
              : 90,
          ageSeconds: ageSec,
          maxLifespanDays: maxLife,
          reproCooldownSeconds: reproCd,
        };
      });
  } else {
    jellyfish = def.jellyfish;
  }

  let corpses: PersistedCorpseSnapshot[] = [];
  if (Array.isArray(obj.corpses)) {
    corpses = obj.corpses
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, MAX_CORPSES_STORED)
      .map((item, idx) => {
        const pal = VALID_PALETTES.includes(item.paletteId as CreaturePaletteId)
          ? (item.paletteId as CreaturePaletteId)
          : 'cyan';
        const stageRaw =
          item.stage === 0 || item.stage === 1 || item.stage === 2 || item.stage === 3
            ? item.stage
            : 1;
        const cause: DeathCause =
          item.cause === 'lifespan' || item.cause === 'culled' || item.cause === 'stress'
            ? item.cause
            : 'starvation';
        return {
          id: typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : 9000 + idx,
          name:
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim().slice(0, 24)
              : `Jelly-${idx + 1}`,
          stage: stageRaw,
          paletteId: pal,
          xRatio:
            typeof item.xRatio === 'number' && Number.isFinite(item.xRatio)
              ? Math.max(0.05, Math.min(0.95, item.xRatio))
              : 0.5,
          y: typeof item.y === 'number' && Number.isFinite(item.y) ? item.y : 99999,
          settled: typeof item.settled === 'boolean' ? item.settled : true,
          tiltAngle:
            typeof item.tiltAngle === 'number' && Number.isFinite(item.tiltAngle)
              ? item.tiltAngle
              : 1.15,
          diedAt:
            typeof item.diedAt === 'number' && Number.isFinite(item.diedAt)
              ? item.diedAt
              : Date.now(),
          ageDays:
            typeof item.ageDays === 'number' && Number.isFinite(item.ageDays)
              ? Math.max(0, Math.floor(item.ageDays))
              : 0,
          cause,
        };
      });
  }

  return {
    version: CURRENT_STATE_VERSION,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : def.createdAt,
    lastSavedAt:
      typeof obj.lastSavedAt === 'number' && Number.isFinite(obj.lastSavedAt)
        ? obj.lastSavedAt
        : Date.now(),
    totalFedCount:
      typeof obj.totalFedCount === 'number' && Number.isFinite(obj.totalFedCount)
        ? Math.max(0, Math.floor(obj.totalFedCount))
        : 0,
    totalBornCount:
      typeof obj.totalBornCount === 'number' && Number.isFinite(obj.totalBornCount)
        ? Math.max(0, Math.floor(obj.totalBornCount))
        : 0,
    totalDiedCount:
      typeof obj.totalDiedCount === 'number' && Number.isFinite(obj.totalDiedCount)
        ? Math.max(0, Math.floor(obj.totalDiedCount))
        : 0,
    jellyfish,
    corpses,
    settings: {
      timeMode,
      palette,
      soundEnabled: false,
      wakeLockEnabled:
        typeof settingsObj.wakeLockEnabled === 'boolean'
          ? settingsObj.wakeLockEnabled
          : def.settings.wakeLockEnabled,
      burnInShiftEnabled:
        typeof settingsObj.burnInShiftEnabled === 'boolean'
          ? settingsObj.burnInShiftEnabled
          : def.settings.burnInShiftEnabled,
      tankExpansion,
    },
  };
}
