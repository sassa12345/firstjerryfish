import { SEAWEED_TEMPLATES } from './art';
import { HUNGER_PER_SECOND } from './ecology';
import { getJellyfishDesign, transformBellPoint } from './softBody';
import {
  computeGrowthStage,
  rollRandomLifespanDays,
  rollReproIntervalSeconds,
  rollTankBirthGapSeconds,
} from './storage';
import { FOOD_COLORS, TIME_THEMES, resolveTimePeriod } from './themes';
import {
  AmbientAnemoneEntity,
  AmbientFishEntity,
  AmbientShrimpEntity,
  BiolumPlankton,
  BubbleEntity,
  CoralFan,
  CorpseEntity,
  CreaturePaletteId,
  DeathCause,
  DeepCurrentWisp,
  FoodParticle,
  GardenEelCluster,
  GrowthStage,
  JellyfishEntity,
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
  PhantomDrifterEntity,
  RareVisitorEntity,
  RareVisitorKind,
  SardineEntity,
  SeabedVent,
  TankExpansion,
  TankSimulationState,
  TentacleStrand,
  TubeWormCluster,
} from './types';

const BUBBLE_GLYPHS: BubbleEntity['glyph'][] = ['o', 'O', '°', '∘', '◌'];
const FOOD_GLYPHS: FoodParticle['glyph'][] = ['·', '∘', '✦', '✧', '*'];
const EAT_GLYPHS = ['✦', '✧', '·', '∘'];
const RIPPLE_GLYPHS = ['~', '≈', '·'];

export const MAX_ACTIVE_FOOD = 18;
const MAX_JELLYFISH = 18;
const PALETTES: CreaturePaletteId[] = ['cyan', 'mint', 'lavender', 'gold'];

function rollNextTurtleDelaySeconds(): number {
  return Math.max(600, Math.min(28800, -Math.log(Math.max(0.03, Math.random())) * 8640));
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current: number, target: number, factor: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * factor);
}

function createTentaclesForJellyfish(j: JellyfishEntity): TentacleStrand[] {
  const design = getJellyfishDesign(j);
  const depthScale = 0.72 + j.zDepth * 0.28;
  const roleScale = j.isBaby ? 0.76 : j.isFavorite ? 1.0 : 0.86;
  return design.tentacles.map((tpl, idx) => {
    const anchor = transformBellPoint(
      j,
      design,
      tpl.attachNx,
      tpl.attachNy,
      0,
      tpl.depthLayer,
      false
    );
    const segLen = tpl.segmentLen * j.scale * depthScale * roleScale;
    const nodes = [{ x: anchor.x, y: anchor.y, px: anchor.x, py: anchor.y }];
    for (let k = 0; k < tpl.glyphs.length; k++) {
      const ny = anchor.y + (k + 1) * segLen;
      nodes.push({ x: anchor.x, y: ny, px: anchor.x, py: ny });
    }
    return {
      attachNx: tpl.attachNx,
      attachNy: tpl.attachNy,
      depthLayer: tpl.depthLayer,
      segmentLen: segLen,
      phaseOffset: idx * 0.85 + j.wanderSeed,
      glyphs: [...tpl.glyphs],
      isOralArm: tpl.isOralArm,
      nodes,
    };
  });
}

function computeGoldenZone(id: number): { xRatio: number; depthRatio: number } {
  // Use uncorrelated 2D quasi-random sequence (plastic constant powers) so x and y never form a diagonal line
  const fracX = ((id * 0.7548776662) + 0.17) % 1;
  const fracY = ((id * 0.5698402909) + 0.31) % 1;
  return {
    xRatio: 0.08 + fracX * 0.84,
    depthRatio: 0.16 + fracY * 0.6,
  };
}

function spawnJellyfishFromSnapshot(
  snap: PersistedJellyfishSnapshot,
  worldWidth: number,
  seabedY: number,
  xOverride?: number,
  yOverride?: number
): JellyfishEntity {
  const zDepth = snap.isFavorite ? 0.98 : 0.6 + ((snap.id * 0.17) % 0.36);
  const zone = computeGoldenZone(snap.id);
  const x = xOverride ?? worldWidth * zone.xRatio;
  const y = yOverride ?? seabedY * zone.depthRatio;
  const reproCooldown =
    typeof snap.reproCooldownSeconds === 'number' && Number.isFinite(snap.reproCooldownSeconds)
      ? snap.reproCooldownSeconds
      : rollReproIntervalSeconds();

  const entity: JellyfishEntity = {
    id: snap.id,
    name: snap.name,
    isFavorite: snap.isFavorite,
    isBaby: snap.isBaby,
    variant: snap.variant,
    paletteId: snap.paletteId,
    stage: snap.stage,
    growthProgress: snap.growthProgress,
    fullness: snap.fullness,
    vitality: snap.vitality,
    ageSeconds: snap.ageSeconds,
    maxLifespanDays: snap.maxLifespanDays,
    reproCooldown,
    scale: 1.0,
    zDepth,
    x,
    y,
    vx: 0,
    vy: -0.9,
    angle: -Math.PI / 2 + (((snap.id * 0.6180339887) % 1) - 0.5) * 1.2,
    targetAngle: -Math.PI / 2,
    pulsePhase: (snap.id * 0.31) % 1,
    pulseSpeed: snap.isBaby ? 0.14 : 0.105,
    swayPhase: snap.id * 1.4,
    wanderSeed: snap.id * 2.39996,
    headingBias: (((snap.id * 0.75487) % 1) - 0.5) * 1.6,
    headingTimer: 2.0 + ((snap.id * 1.93) % 5.5),
    pulsePauseTimer: (snap.id * 0.67) % 1.8,
    pulseTempoJitter: 0.85 + ((snap.id * 0.43) % 0.3),
    preferredDepthDrift: (((snap.id * 0.3819) % 1) - 0.5) * 0.16,
    preferredXRatio: zone.xRatio,
    preferredDepthRatio: zone.depthRatio,
    tuckedTimer: 0,
    tuckCount: 0,
    lastTuckEpisodeAt: -20,
    overfedEmitAcc: 0,
    pokeHeat: 0,
    lastPokeAt: -10,
    tuckFactor: 0,
    tentacles: [],
    tentacleSyncedKey: `${snap.stage}:${snap.isBaby}:${snap.isFavorite}`,
  };
  entity.tentacles = createTentaclesForJellyfish(entity);
  return entity;
}

function createCorpseFromSnapshot(
  snap: PersistedCorpseSnapshot,
  worldWidth: number,
  seabedY: number
): CorpseEntity {
  return {
    id: snap.id,
    name: snap.name,
    stage: snap.stage,
    paletteId: snap.paletteId,
    x: snap.xRatio * worldWidth,
    xRatio: snap.xRatio,
    y: snap.settled ? seabedY - 5 : Math.min(seabedY - 5, snap.y),
    vy: snap.settled ? 0 : 7,
    settled: snap.settled,
    tiltAngle: snap.tiltAngle,
    diedAt: snap.diedAt,
    ageDays: snap.ageDays,
    cause: snap.cause,
    wobblePhase: snap.id * 1.1,
  };
}

function createAmbientFish(
  worldWidth: number,
  seabedY: number,
  expansion: TankExpansion
): AmbientFishEntity[] {
  const count = Math.max(4, Math.round(4 * expansion));
  const colors = [
    { color: '#6fd7e8', glow: 'rgba(111, 215, 232, 0.55)' },
    { color: '#6fe0ba', glow: 'rgba(111, 224, 186, 0.55)' },
    { color: '#a799eb', glow: 'rgba(167, 153, 235, 0.5)' },
    { color: '#7db8f0', glow: 'rgba(125, 184, 240, 0.52)' },
  ];
  return Array.from({ length: count }, (_, i) => {
    const dir = i % 2 === 0 ? 0 : Math.PI;
    const c = colors[i % colors.length];
    const depth = 0.18 + ((i * 0.29) % 0.64);
    return {
      id: 700 + i,
      x: worldWidth * (0.1 + ((i * 0.37) % 0.8)),
      y: seabedY * depth,
      vx: Math.cos(dir) * 16,
      vy: 0,
      angle: dir,
      swimPhase: i * 1.6,
      preferredDepthRatio: depth,
      wanderSeed: i * 2.3 + 0.7,
      zDepth: 0.66 + (i % 3) * 0.12,
      color: c.color,
      glowColor: c.glow,
      isLanternfish: i % 2 === 1,
    };
  });
}

function createAmbientShrimp(
  worldWidth: number,
  seabedY: number,
  expansion: TankExpansion
): AmbientShrimpEntity[] {
  const count = Math.max(3, Math.round(3 * expansion));
  return Array.from({ length: count }, (_, i) => {
    const facing: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const x = worldWidth * (0.12 + ((i * 0.29) % 0.76));
    return {
      id: 740 + i,
      x,
      y: seabedY - 4 - (i % 2) * 2,
      vx: 0,
      vy: 0,
      facing,
      state: i % 2 === 0 ? 'forage' : 'walk',
      stateTimer: 1.4 + i * 1.1,
      walkPhase: i * 1.4,
      antennaPhase: i * 2.1,
      pitchAngle: facing * 0.12,
      hoverHeight: 0,
      dartCooldown: 5 + i * 2.7,
      dartTimer: 0,
      wanderSeed: i * 2.1 + 0.4,
      targetX: Math.max(30, Math.min(worldWidth - 30, x + facing * (38 + i * 14))),
    };
  });
}

function createSardines(
  worldWidth: number,
  seabedY: number,
  expansion: TankExpansion
): SardineEntity[] {
  const count = Math.min(26, Math.max(12, Math.round(14 * expansion)));
  const centerX = worldWidth * 0.6;
  const centerY = seabedY * 0.34;
  return Array.from({ length: count }, (_, i) => {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const angle = Math.PI + (Math.random() - 0.5) * 0.25;
    const speed = 15 + Math.random() * 3;
    return {
      id: 620 + i,
      x: Math.max(36, Math.min(worldWidth - 36, centerX + (col - 2.5) * 18 + (Math.random() - 0.5) * 8)),
      y: Math.max(36, Math.min(seabedY - 64, centerY + (row - 1.2) * 14 + (Math.random() - 0.5) * 8)),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      swimPhase: i * 0.9,
      shimmerPhase: i * 1.3,
      bankAngle: 0,
      preferredDepthRatio: 0.28 + (row % 3) * 0.08,
      scale: 0.88 + (i % 3) * 0.08,
      zDepth: 0.62 + (i % 4) * 0.09,
      wanderSeed: i * 1.73,
      isHooked: false,
    };
  });
}

function createPhantomDrifters(
  worldWidth: number,
  seabedY: number,
  expansion: TankExpansion
): PhantomDrifterEntity[] {
  // Keep only delicate pelagic sea angels (no other jellyfish species)
  const count = expansion < 1 ? 1 : expansion > 1.5 ? 3 : 2;
  return Array.from({ length: count }, (_, i) => {
    const x = worldWidth * (0.24 + ((i * 0.34) % 0.56));
    const depth = 0.28 + i * 0.16;
    const y = seabedY * depth;
    const angle = (i % 2 === 0 ? 0.08 : Math.PI - 0.08) + (Math.random() - 0.5) * 0.25;
    return {
      id: 780 + i,
      kind: 'sea_angel',
      x,
      y,
      vx: Math.cos(angle) * 4,
      vy: Math.sin(angle) * 2,
      angle,
      targetAngle: angle,
      turnTimer: 5 + i * 3.1,
      phase: i * 1.7,
      shimmerOffset: i * 2.1,
      scale: 0.96,
      zDepth: 0.64 + (i % 2) * 0.12,
      preferredDepthRatio: depth,
    };
  });
}

function createAmbientAnemones(
  worldWidth: number,
  seabedY: number,
  expansion: TankExpansion
): AmbientAnemoneEntity[] {
  const ratios = expansion > 1.3 ? [0.14, 0.5, 0.86] : [0.18, 0.82];
  const palettes = [
    { base: '#62b8c9', tip: '#b6f2ff', glow: 'rgba(98, 184, 201, 0.5)' },
    { base: '#8a7cc9', tip: '#dfd6ff', glow: 'rgba(165, 140, 240, 0.5)' },
    { base: '#54b89c', tip: '#b5ffe8', glow: 'rgba(84, 184, 156, 0.5)' },
  ];

  return ratios.map((xRatio, idx) => {
    const pal = palettes[idx % palettes.length];
    const baseX = xRatio * worldWidth;
    const armCount = 5;
    const arms = Array.from({ length: armCount }, (_, aIdx) => {
      const spread = (aIdx - (armCount - 1) * 0.5) * 4.2;
      const segLen = 4.2;
      const glyphs = aIdx % 2 === 0 ? ['|', '(', ':', ';', '∘'] : ['|', ')', ':', ';', '·'];
      const nodes = [{ x: baseX + spread, y: seabedY, px: baseX + spread, py: seabedY }];
      for (let k = 0; k < glyphs.length; k++) {
        const ny = seabedY - (k + 1) * segLen;
        nodes.push({ x: baseX + spread * 1.15, y: ny, px: baseX + spread * 1.15, py: ny });
      }
      return {
        baseOffsetX: spread,
        phaseOffset: idx * 1.7 + aIdx * 0.85,
        segmentLen: segLen,
        glyphs,
        nodes,
      };
    });

    return {
      id: 800 + idx,
      xRatio,
      baseColor: pal.base,
      tipColor: pal.tip,
      glowColor: pal.glow,
      arms,
    };
  });
}

function createSeabedVents(expansion: TankExpansion): SeabedVent[] {
  const ratios = expansion > 1.4 ? [0.11, 0.34, 0.63, 0.87] : [0.23, 0.77];
  const contours = ['._/\\_.', '_./^^\\._', '._/^\\_'];
  return ratios.map((xRatio, i) => ({
    id: 900 + i,
    xRatio,
    widthChars: contours[i % contours.length].length,
    contour: contours[i % contours.length],
    phaseOffset: i * 1.9,
    bubbleAcc: 0.4 + i * 0.55,
  }));
}

function createTubeWorms(expansion: TankExpansion): TubeWormCluster[] {
  const ratios = expansion > 1.4 ? [0.14, 0.37, 0.84] : [0.27, 0.73];
  const plumeChoices: ('v' | 'Y' | 'w' | '*')[] = ['v', 'Y', 'w', '*'];
  return ratios.map((xRatio, idx) => {
    const count = 3 + (idx % 2);
    const stalks = Array.from({ length: count }, (_, sIdx) => ({
      offsetX: (sIdx - (count - 1) * 0.5) * 5.2,
      heightNodes: 3 + ((idx + sIdx) % 3),
      segmentLen: 4.5,
      phaseOffset: idx * 1.5 + sIdx * 0.8,
      lean: (sIdx - (count - 1) * 0.5) * 1.4,
      plumeGlyph: plumeChoices[(idx + sIdx) % plumeChoices.length],
    }));
    return {
      id: 950 + idx,
      xRatio,
      retractFactor: 0,
      stalks,
    };
  });
}

function createGardenEels(expansion: TankExpansion): GardenEelCluster[] {
  const count = Math.max(2, Math.round(2 * expansion));
  const baseRatios = [0.39, 0.64, 0.21, 0.79, 0.51];
  const tints = ['#b7dbe8', '#c6e8da', '#a8d1e2'];
  return Array.from({ length: count }, (_, idx) => {
    const eelCount = 3 + (idx % 2);
    return {
      id: 980 + idx,
      xRatio: baseRatios[idx % baseRatios.length],
      retractFactor: 0,
      eels: Array.from({ length: eelCount }, (__, eIdx) => ({
        offsetX: (eIdx - (eelCount - 1) * 0.5) * 10.5,
        heightNodes: 4 + ((idx + eIdx) % 3),
        segmentLen: 4.4,
        phaseOffset: idx * 1.9 + eIdx * 0.95,
        facing: (eIdx + idx) % 2 === 0 ? 1 : -1,
        tint: tints[(idx + eIdx) % tints.length],
      })),
    };
  });
}

function createCoralFans(expansion: TankExpansion): CoralFan[] {
  const count = Math.max(2, Math.round(3 * expansion));
  const ratios = [0.11, 0.44, 0.89, 0.28, 0.68, 0.56, 0.93];
  const palettes = [
    { color: '#6972b8', glow: 'rgba(128, 138, 224, 0.35)' },
    { color: '#9c6fa6', glow: 'rgba(180, 126, 192, 0.35)' },
    { color: '#4d9c99', glow: 'rgba(92, 186, 182, 0.35)' },
  ];
  return Array.from({ length: count }, (_, idx) => {
    const pal = palettes[idx % palettes.length];
    return {
      id: 1020 + idx,
      xRatio: ratios[idx % ratios.length],
      height: 22 + (idx % 3) * 7,
      spread: 15 + (idx % 2) * 5,
      color: pal.color,
      glowColor: pal.glow,
      phaseOffset: idx * 1.4,
    };
  });
}

function initBiolumPlankton(state: TankSimulationState): void {
  const count = Math.min(36, Math.max(12, Math.floor((state.worldWidth * state.worldHeight) / 68000)));
  const glyphs: BiolumPlankton['glyph'][] = ['·', '˚', '.'];
  const list: BiolumPlankton[] = [];
  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random() * state.worldWidth,
      y: 28 + Math.random() * Math.max(80, state.seabedY - 56),
      vx: (Math.random() - 0.5) * 3.0,
      vy: (Math.random() - 0.5) * 1.8,
      glyph: glyphs[i % glyphs.length],
      phase: Math.random() * Math.PI * 2,
      excitement: 0,
      depth: 0.45 + Math.random() * 0.55,
    });
  }
  state.biolumPlankton = list;
}

function initDeepCurrentWisps(state: TankSimulationState): void {
  const count = Math.min(18, Math.max(6, Math.round(7 * state.lastExpansionSynced)));
  const list: DeepCurrentWisp[] = [];
  for (let i = 0; i < count; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    list.push({
      x: Math.random() * state.worldWidth,
      y: 36 + Math.random() * Math.max(90, state.seabedY - 82),
      vx: dir * (5 + Math.random() * 7),
      length: 3 + (i % 4),
      glyph: i % 2 === 0 ? '~' : '-',
      alpha: 0.05 + Math.random() * 0.07,
      phase: Math.random() * Math.PI * 2,
      depth: 0.4 + Math.random() * 0.5,
    });
  }
  state.currentWisps = list;
}

export function createInitialSimulation(
  viewportWidth: number,
  viewportHeight: number,
  persisted: PersistedState
): TankSimulationState {
  const safeVW = Math.max(320, viewportWidth);
  const safeVH = Math.max(320, viewportHeight);
  const expansion = persisted.settings.tankExpansion;
  const worldWidth = Math.round(safeVW * expansion);
  const worldHeight = Math.round(safeVH * expansion);
  const seabedY = worldHeight - 40;

  const maxJellyId = persisted.jellyfish.reduce((acc, j) => Math.max(acc, j.id), 10);
  const maxCorpseId = persisted.corpses.reduce((acc, c) => Math.max(acc, c.id), 10);
  const jellyfish = persisted.jellyfish.map((snap) =>
    spawnJellyfishFromSnapshot(snap, worldWidth, seabedY)
  );
  const corpses = persisted.corpses.map((snap) =>
    createCorpseFromSnapshot(snap, worldWidth, seabedY)
  );

  const seaweedCount = Math.max(6, Math.round(6 * expansion));
  const seaweed = Array.from({ length: seaweedCount }, (_, i) => ({
    id: 500 + i,
    xRatio: (i + 0.5) / seaweedCount + ((i % 2 === 0 ? 1 : -1) * 0.015),
    heightNodes: 8 + (i % 3) * 2,
    segmentLen: 8.0,
    phaseOffset: i * 0.9,
    tint: (i % 2 === 0 ? 'mint' : 'cyan') as 'mint' | 'cyan',
    glyphs: SEAWEED_TEMPLATES[i % SEAWEED_TEMPLATES.length],
  }));

  const state: TankSimulationState = {
    viewportWidth: safeVW,
    viewportHeight: safeVH,
    worldWidth,
    worldHeight,
    seabedY,
    cameraX: worldWidth * 0.5,
    cameraY: worldHeight * 0.5,
    zoom: 1.0,
    time: 0,
    jellyfish,
    corpses,
    ambientFish: createAmbientFish(worldWidth, seabedY, expansion),
    ambientShrimp: createAmbientShrimp(worldWidth, seabedY, expansion),
    sardines: createSardines(worldWidth, seabedY, expansion),
    phantomDrifters: createPhantomDrifters(worldWidth, seabedY, expansion),
    rareVisitor: null,
    rareVisitorTimer: 8 + Math.random() * 7,
    turtleTimer: Math.random() < 0.35 ? 16 + Math.random() * 24 : rollNextTurtleDelaySeconds(),
    sharkCooldownTimer: 120 + Math.random() * 80,
    fishingEvent: null,
    fishingTimer: 14 + Math.random() * 10,
    focusedJellyfishId: null,
    ambientAnemones: createAmbientAnemones(worldWidth, seabedY, expansion),
    seabedVents: createSeabedVents(expansion),
    tubeWorms: createTubeWorms(expansion),
    gardenEels: createGardenEels(expansion),
    coralFans: createCoralFans(expansion),
    seabedSilt: [],
    biolumPlankton: [],
    currentWisps: [],
    seaweed,
    bubbles: [],
    marineSnow: [],
    foods: [],
    reactions: [],
    currents: [],
    nextId: Math.max(maxJellyId, maxCorpseId) + 20,
    ambientBubbleTimer: 0.4,
    ambientSnowInitialized: false,
    lastExpansionSynced: expansion,
  };

  initMarineSnow(state);
  initBiolumPlankton(state);
  initDeepCurrentWisps(state);
  seedInitialBubbles(state);
  return state;
}

function initMarineSnow(state: TankSimulationState): void {
  const count = Math.min(130, Math.max(32, Math.floor((state.worldWidth * state.worldHeight) / 22000)));
  state.marineSnow = [];
  for (let i = 0; i < count; i++) {
    const depth = 0.35 + Math.random() * 0.65;
    state.marineSnow.push({
      x: Math.random() * state.worldWidth,
      y: Math.random() * state.seabedY,
      vy: (2.0 + Math.random() * 4.2) * depth,
      vx: (Math.random() - 0.5) * 2.5 * depth,
      glyph: depth > 0.72 && Math.random() > 0.4 ? '·' : '.',
      alpha: (0.08 + Math.random() * 0.2) * depth,
      phase: Math.random() * Math.PI * 2,
      depth,
    });
  }
  state.ambientSnowInitialized = true;
}

function seedInitialBubbles(state: TankSimulationState): void {
  const count = Math.min(20, Math.max(8, Math.round(8 * state.lastExpansionSynced)));
  for (let i = 0; i < count; i++) {
    const vent = state.seabedVents[i % Math.max(1, state.seabedVents.length)];
    const startX =
      vent && i % 2 === 0
        ? vent.xRatio * state.worldWidth + (Math.random() - 0.5) * 8
        : Math.random() * state.worldWidth;
    state.bubbles.push({
      id: state.nextId++,
      x: startX,
      y: Math.random() * state.seabedY,
      vx: 0,
      vy: -(16 + Math.random() * 18),
      glyph: BUBBLE_GLYPHS[Math.floor(Math.random() * BUBBLE_GLYPHS.length)],
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleAmp: 5 + Math.random() * 7,
      alpha: 0.2 + Math.random() * 0.35,
      scale: 0.7 + Math.random() * 0.35,
    });
  }
}

export const MAX_ZOOM = 2.6;

export function computeFitZoom(
  viewportWidth: number,
  viewportHeight: number,
  worldWidth: number,
  worldHeight: number
): number {
  const fitX = Math.max(1, viewportWidth) / Math.max(1, worldWidth);
  const fitY = Math.max(1, viewportHeight) / Math.max(1, worldHeight);
  return Math.max(0.25, Math.min(MAX_ZOOM, Math.min(fitX, fitY)));
}

export function computeMinZoom(fitZoom: number): number {
  return Math.max(0.25, Math.min(0.35, fitZoom * 0.78));
}

export function clampCamera(state: TankSimulationState): void {
  const halfViewW = (state.viewportWidth * 0.5) / state.zoom;
  const halfViewH = (state.viewportHeight * 0.5) / state.zoom;

  if (halfViewW * 2 >= state.worldWidth - 0.5) {
    state.cameraX = state.worldWidth * 0.5;
  } else {
    state.cameraX = Math.max(halfViewW, Math.min(state.worldWidth - halfViewW, state.cameraX));
  }

  if (halfViewH * 2 >= state.worldHeight - 0.5) {
    state.cameraY = state.worldHeight * 0.5;
  } else {
    state.cameraY = Math.max(halfViewH, Math.min(state.worldHeight - halfViewH, state.cameraY));
  }
}

export function screenToWorld(
  state: TankSimulationState,
  screenX: number,
  screenY: number
): { x: number; y: number } {
  return {
    x: state.cameraX + (screenX - state.viewportWidth * 0.5) / state.zoom,
    y: state.cameraY + (screenY - state.viewportHeight * 0.5) / state.zoom,
  };
}

export function findCorpseAt(
  state: TankSimulationState,
  worldX: number,
  worldY: number
): CorpseEntity | null {
  for (let i = state.corpses.length - 1; i >= 0; i--) {
    const c = state.corpses[i];
    if (Math.hypot(c.x - worldX, c.y - worldY) < 28) {
      return c;
    }
  }
  return null;
}

export function findJellyfishAt(
  state: TankSimulationState,
  worldX: number,
  worldY: number
): JellyfishEntity | null {
  let best: JellyfishEntity | null = null;
  let bestDist = 34;
  for (let i = state.jellyfish.length - 1; i >= 0; i--) {
    const j = state.jellyfish[i];
    const hitRadius = j.isBaby ? 24 : 32 + j.stage * 2;
    const d = Math.hypot(j.x - worldX, j.y - worldY);
    if (d < hitRadius && d < bestDist) {
      bestDist = d;
      best = j;
    }
  }
  return best;
}

export function removeCorpseById(state: TankSimulationState, corpseId: number): boolean {
  const idx = state.corpses.findIndex((c) => c.id === corpseId);
  if (idx === -1) return false;
  const target = state.corpses[idx];
  state.corpses.splice(idx, 1);
  spawnDeathMotes(state, target.x, target.y);
  return true;
}

/**
 * Smoothly reconciles live 60fps canvas entities with authoritative server state
 * without resetting positions or tentacles of existing jellyfish.
 */
export function syncSimulationWithPersisted(
  state: TankSimulationState,
  persisted: PersistedState
): void {
  const incomingJellies = new Map(persisted.jellyfish.map((s) => [s.id, s]));
  const removedCoords = new Map<number, { x: number; y: number }>();

  for (let i = state.jellyfish.length - 1; i >= 0; i--) {
    const j = state.jellyfish[i];
    const snap = incomingJellies.get(j.id);
    if (!snap) {
      removedCoords.set(j.id, { x: j.x, y: j.y });
      spawnDeathMotes(state, j.x, j.y);
      state.jellyfish.splice(i, 1);
      continue;
    }

    j.name = snap.name;
    j.isFavorite = snap.isFavorite;
    j.isBaby = snap.isBaby;
    j.paletteId = snap.paletteId;
    j.stage = snap.stage;
    j.growthProgress = snap.growthProgress;
    j.fullness = snap.fullness;
    j.vitality = snap.vitality;
    j.ageSeconds = snap.ageSeconds;
    j.maxLifespanDays = snap.maxLifespanDays;
    if (
      typeof snap.reproCooldownSeconds === 'number' &&
      Number.isFinite(snap.reproCooldownSeconds)
    ) {
      j.reproCooldown = snap.reproCooldownSeconds;
    }

    const syncKey = `${j.stage}:${j.isBaby}:${j.isFavorite}`;
    if (j.tentacleSyncedKey !== syncKey) {
      j.tentacleSyncedKey = syncKey;
      j.tentacles = createTentaclesForJellyfish(j);
    }
  }

  const existingIds = new Set(state.jellyfish.map((j) => j.id));
  for (const snap of persisted.jellyfish) {
    if (!existingIds.has(snap.id)) {
      const entity = spawnJellyfishFromSnapshot(snap, state.worldWidth, state.seabedY);
      state.jellyfish.push(entity);
      spawnEatBurst(state, entity.x, entity.y, '#7ff6ff', 'rgba(56, 242, 255, 0.85)', 5);
    }
    state.nextId = Math.max(state.nextId, snap.id + 5);
  }

  const incomingCorpses = new Map(persisted.corpses.map((c) => [c.id, c]));
  for (let i = state.corpses.length - 1; i >= 0; i--) {
    const c = state.corpses[i];
    if (!incomingCorpses.has(c.id)) {
      spawnDeathMotes(state, c.x, c.y);
      state.corpses.splice(i, 1);
    }
  }

  const existingCorpseIds = new Set(state.corpses.map((c) => c.id));
  for (const snap of persisted.corpses) {
    if (!existingCorpseIds.has(snap.id)) {
      const origin = removedCoords.get(snap.id);
      if (origin) {
        state.corpses.push({
          id: snap.id,
          name: snap.name,
          stage: snap.stage,
          paletteId: snap.paletteId,
          x: origin.x,
          xRatio: Math.max(0.06, Math.min(0.94, origin.x / Math.max(1, state.worldWidth))),
          y: origin.y,
          vy: 6.5,
          settled: false,
          tiltAngle: snap.tiltAngle,
          diedAt: snap.diedAt,
          ageDays: snap.ageDays,
          cause: snap.cause,
          wobblePhase: Math.random() * Math.PI * 2,
        });
      } else {
        state.corpses.push(createCorpseFromSnapshot(snap, state.worldWidth, state.seabedY));
      }
    }
    state.nextId = Math.max(state.nextId, snap.id + 5);
  }
}

export function resizeSimulation(
  state: TankSimulationState,
  viewportWidth: number,
  viewportHeight: number,
  expansion: TankExpansion
): void {
  const prevW = state.worldWidth || viewportWidth;
  const prevH = state.worldHeight || viewportHeight;

  state.viewportWidth = Math.max(300, viewportWidth);
  state.viewportHeight = Math.max(300, viewportHeight);
  state.worldWidth = Math.round(state.viewportWidth * expansion);
  state.worldHeight = Math.round(state.viewportHeight * expansion);
  state.seabedY = state.worldHeight - 40;
  state.lastExpansionSynced = expansion;

  const rx = state.worldWidth / prevW;
  const ry = state.worldHeight / prevH;

  for (const j of state.jellyfish) {
    const oldX = j.x;
    const oldY = j.y;
    j.x = Math.max(40, Math.min(state.worldWidth - 40, j.x * rx));
    j.y = Math.max(40, Math.min(state.seabedY - 64, j.y * ry));
    const dx = j.x - oldX;
    const dy = j.y - oldY;
    for (const strand of j.tentacles) {
      for (const n of strand.nodes) {
        n.x += dx;
        n.y += dy;
        n.px += dx;
        n.py += dy;
      }
    }
  }

  for (const c of state.corpses) {
    c.x = c.xRatio * state.worldWidth;
    c.y = c.settled ? state.seabedY - 5 : Math.min(state.seabedY - 5, c.y * ry);
  }

  for (const f of state.ambientFish) {
    f.x = Math.max(36, Math.min(state.worldWidth - 36, f.x * rx));
    f.y = Math.max(36, Math.min(state.seabedY - 48, f.y * ry));
  }

  for (const s of state.ambientShrimp) {
    s.x = Math.max(24, Math.min(state.worldWidth - 24, s.x * rx));
    s.y = state.seabedY - 4 - s.hoverHeight;
    s.targetX = Math.max(24, Math.min(state.worldWidth - 24, s.targetX * rx));
  }

  for (const s of state.sardines) {
    s.x = Math.max(24, Math.min(state.worldWidth - 24, s.x * rx));
    s.y = Math.max(30, Math.min(state.seabedY - 52, s.y * ry));
  }

  for (const p of state.phantomDrifters) {
    p.x = Math.max(36, Math.min(state.worldWidth - 36, p.x * rx));
    p.y = Math.max(36, Math.min(state.seabedY - 48, p.y * ry));
  }

  if (state.rareVisitor) {
    state.rareVisitor.x *= rx;
    state.rareVisitor.y = Math.max(34, Math.min(state.seabedY - 44, state.rareVisitor.y * ry));
  }

  if (state.fishingEvent) {
    state.fishingEvent.x *= rx;
    state.fishingEvent.hookX *= rx;
    state.fishingEvent.hookY *= ry;
    state.fishingEvent.targetDepthY = Math.min(state.seabedY - 58, state.fishingEvent.targetDepthY * ry);
  }

  for (const silt of state.seabedSilt) {
    silt.x *= rx;
    silt.y = Math.min(state.seabedY - 1, silt.y * ry);
  }

  state.ambientAnemones = createAmbientAnemones(state.worldWidth, state.seabedY, expansion);
  state.seabedVents = createSeabedVents(expansion);
  state.tubeWorms = createTubeWorms(expansion);
  state.gardenEels = createGardenEels(expansion);
  state.coralFans = createCoralFans(expansion);

  state.cameraX *= rx;
  state.cameraY *= ry;
  clampCamera(state);
  initMarineSnow(state);
  initBiolumPlankton(state);
  initDeepCurrentWisps(state);
}

export function dropFood(state: TankSimulationState, worldX: number, worldY: number, count = 2): boolean {
  if (state.foods.length >= MAX_ACTIVE_FOOD) {
    return false;
  }
  const allowed = Math.min(count, MAX_ACTIVE_FOOD - state.foods.length);
  const clampedX = Math.max(20, Math.min(state.worldWidth - 20, worldX));
  const clampedY = Math.max(16, Math.min(state.seabedY - 36, worldY));

  for (let i = 0; i < allowed; i++) {
    const palette = FOOD_COLORS[Math.floor(Math.random() * FOOD_COLORS.length)];
    state.foods.push({
      id: state.nextId++,
      x: clampedX + (Math.random() - 0.5) * 26,
      y: clampedY + (Math.random() - 0.5) * 14,
      vx: (Math.random() - 0.5) * 8,
      vy: 8 + Math.random() * 6,
      glyph: FOOD_GLYPHS[Math.floor(Math.random() * FOOD_GLYPHS.length)],
      color: palette.color,
      glowColor: palette.glow,
      settled: false,
      settledAge: 0,
      wobblePhase: Math.random() * Math.PI * 2,
      nutrition: 8,
    });
  }
  return allowed > 0;
}

export function spawnNewJellyfish(
  state: TankSimulationState,
  opts: { isBaby?: boolean; isFavorite?: boolean; paletteId?: CreaturePaletteId; name?: string } = {}
): JellyfishEntity | null {
  if (state.jellyfish.length >= MAX_JELLYFISH) return null;
  const id = state.nextId++;
  const isBaby = opts.isBaby ?? false;
  const isFavorite = opts.isFavorite ?? false;
  const pal = opts.paletteId ?? PALETTES[id % PALETTES.length];
  const stage: GrowthStage = isBaby ? 0 : 1;
  const gp = isBaby ? 0 : 5.0;
  const snap: PersistedJellyfishSnapshot = {
    id,
    name: opts.name ?? (isFavorite ? 'Lumina' : isBaby ? `Baby-${id}` : `Mob-${id}`),
    isFavorite,
    isBaby,
    variant: (id % 3) as 0 | 1 | 2,
    paletteId: pal,
    stage,
    growthProgress: gp,
    fullness: isBaby ? 54 : 68,
    vitality: 95,
    ageSeconds: gp * 86400,
    maxLifespanDays: rollRandomLifespanDays(),
    reproCooldownSeconds: rollReproIntervalSeconds(),
  };
  const entity = spawnJellyfishFromSnapshot(
    snap,
    state.worldWidth,
    state.seabedY,
    state.cameraX + (Math.random() - 0.5) * 180,
    state.cameraY + (Math.random() - 0.5) * 120
  );
  state.jellyfish.push(entity);
  spawnEatBurst(state, entity.x, entity.y, '#7ff6ff', 'rgba(56, 242, 255, 0.85)', 6);
  return entity;
}

function registerShrinkIncident(
  state: TankSimulationState,
  j: JellyfishEntity
): void {
  if (j.tuckedTimer > 0.2 || state.time - j.lastTuckEpisodeAt < 2.5) {
    return;
  }

  j.lastTuckEpisodeAt = state.time;
  j.tuckCount += 1;
  j.pokeHeat = 0;

  if (j.tuckCount >= 2) {
    j.vitality = 0;
    j.tuckedTimer = 0;
    return;
  }

  j.tuckedTimer = 6.5;
  for (let k = 0; k < 2; k++) {
    state.reactions.push({
      id: state.nextId++,
      x: j.x + (Math.random() - 0.5) * 22,
      y: j.y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 8,
      vy: -5 - Math.random() * 5,
      glyph: '~',
      color: '#7ee8fa',
      glowColor: 'rgba(86, 224, 255, 0.72)',
      alpha: 0.75,
      life: 1.0,
      maxLife: 1.0,
      kind: 'ripple',
      scale: 0.78,
      wobblePhase: Math.random() * Math.PI * 2,
    });
  }
}

function registerPokeNearJellyfish(state: TankSimulationState, x: number, y: number, intensity: number): void {
  for (const j of state.jellyfish) {
    if (j.tuckedTimer > 0.2) continue;
    const dist = Math.hypot(x - j.x, y - j.y);
    if (dist < 64) {
      if (state.time - j.lastPokeAt > 0.22) {
        j.pokeHeat += intensity * (1 - dist / 76);
        j.lastPokeAt = state.time;
        if (j.pokeHeat >= 2.2) {
          registerShrinkIncident(state, j);
        }
      }
    }
  }
}

export function applyWaterSwipe(
  state: TankSimulationState,
  worldX: number,
  worldY: number,
  vx: number,
  vy: number
): void {
  const mag = Math.hypot(vx, vy);
  if (mag < 2) return;
  const clampedVx = Math.max(-190, Math.min(190, vx));
  const clampedVy = Math.max(-190, Math.min(190, vy));

  state.currents.push({
    x: worldX,
    y: worldY,
    vx: clampedVx,
    vy: clampedVy,
    radius: 155,
    life: 0.95,
    maxLife: 0.95,
  });

  if (worldY > state.seabedY - 46) {
    spawnSiltBurst(state, worldX, 4, clampedVx * 0.14);
  }

  registerPokeNearJellyfish(state, worldX, worldY, 0.75);

  if (Math.random() < 0.68) {
    state.reactions.push({
      id: state.nextId++,
      x: worldX + (Math.random() - 0.5) * 14,
      y: worldY + (Math.random() - 0.5) * 14,
      vx: clampedVx * 0.18 + (Math.random() - 0.5) * 8,
      vy: clampedVy * 0.18 - 4,
      glyph: RIPPLE_GLYPHS[Math.floor(Math.random() * RIPPLE_GLYPHS.length)],
      color: '#73e5ff',
      glowColor: 'rgba(68, 220, 255, 0.78)',
      alpha: 0.8,
      life: 1.05,
      maxLife: 1.05,
      kind: 'ripple',
      scale: 0.84 + Math.random() * 0.24,
      wobblePhase: Math.random() * Math.PI * 2,
    });
  }
}

function spawnEatBurst(
  state: TankSimulationState,
  x: number,
  y: number,
  color: string,
  glowColor: string,
  count: number
): void {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const speed = 12 + Math.random() * 17;
    state.reactions.push({
      id: state.nextId++,
      x,
      y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 4,
      glyph: EAT_GLYPHS[Math.floor(Math.random() * EAT_GLYPHS.length)],
      color,
      glowColor,
      alpha: 1,
      life: 0.95 + Math.random() * 0.3,
      maxLife: 1.2,
      kind: 'eat',
      scale: 0.75 + Math.random() * 0.3,
      wobblePhase: Math.random() * Math.PI * 2,
    });
  }
}

function spawnDeathMotes(state: TankSimulationState, x: number, y: number): void {
  const glyphs = ['·', '∘', '◌'];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6 + Math.random() * 0.3;
    const speed = 5 + Math.random() * 9;
    state.reactions.push({
      id: state.nextId++,
      x: x + (Math.random() - 0.5) * 10,
      y: y + (Math.random() - 0.5) * 10,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed * 0.5 + 3,
      glyph: glyphs[i % glyphs.length],
      color: '#6e8ba6',
      glowColor: 'rgba(110, 139, 166, 0.4)',
      alpha: 0.75,
      life: 1.8,
      maxLife: 1.8,
      kind: 'death',
      scale: 0.8,
      wobblePhase: Math.random() * Math.PI * 2,
    });
  }
}

function spawnSiltBurst(
  state: TankSimulationState,
  x: number,
  count: number,
  driftVx = 0
): void {
  for (let i = 0; i < count; i++) {
    if (state.seabedSilt.length >= 44) {
      state.seabedSilt.shift();
    }
    const maxLife = 1.6 + Math.random() * 1.4;
    state.seabedSilt.push({
      x: x + (Math.random() - 0.5) * 14,
      y: state.seabedY - 2 - Math.random() * 4,
      vx: driftVx + (Math.random() - 0.5) * 16,
      vy: -(6 + Math.random() * 10),
      alpha: 0.35 + Math.random() * 0.25,
      life: maxLife,
      maxLife,
      glyph: Math.random() < 0.5 ? '·' : '.',
    });
  }
}

export function sampleNaturalCurrentAt(
  state: TankSimulationState,
  x: number,
  y: number
): { fx: number; fy: number } {
  const yNorm = Math.max(0, Math.min(1, y / Math.max(1, state.seabedY)));
  // Multi-frequency slow abyssal drift with zero tank-wide bias
  const layerDrift =
    Math.sin(state.time * 0.023 + yNorm * Math.PI * 1.7) * 1.7 +
    Math.cos(state.time * 0.014 + yNorm * 2.9 + x * 0.002) * 0.7;
  const eddyX = Math.sin(state.time * 0.019 + y * 0.012 + x * 0.003) * 0.85;
  const eddyY =
    Math.cos(state.time * 0.021 + x * 0.0075) * 0.55 +
    Math.sin(state.time * 0.013 + y * 0.009) * 0.35;
  return {
    fx: layerDrift + eddyX,
    fy: eddyY,
  };
}

export function sampleCurrentAt(
  state: TankSimulationState,
  x: number,
  y: number
): { fx: number; fy: number } {
  const nat = sampleNaturalCurrentAt(state, x, y);
  if (state.currents.length === 0) return nat;
  let fx = nat.fx;
  let fy = nat.fy;
  for (let i = 0; i < state.currents.length; i++) {
    const c = state.currents[i];
    const dx = x - c.x;
    const dy = y - c.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < c.radius * c.radius) {
      const dist = Math.sqrt(distSq) + 0.001;
      const falloff = (1 - dist / c.radius) * (c.life / c.maxLife);
      if (c.vx * c.vx + c.vy * c.vy > 25) {
        fx += c.vx * falloff * 0.44;
        fy += c.vy * falloff * 0.44;
      } else {
        fx += (dx / dist) * 58 * falloff;
        fy += (dy / dist) * 58 * falloff;
      }
    }
  }
  return { fx, fy };
}

export interface SimulationCallbacks {
  serverAuthoritative?: boolean;
  onEatSound: (isFavorite: boolean) => void;
  onBubblePop?: () => void;
  onJellyfishAte?: (events: { jellyfishId: number; nutrition: number }[]) => void;
  onJellyfishStressDeath?: (jellyfishId: number) => void;
  onSharkAteJellyfish?: (jellyfishId: number) => void;
  onTurtleAteJellyfish?: (jellyfishId: number) => void;
  onRosterChanged: (
    snapshots: PersistedJellyfishSnapshot[],
    corpses: PersistedCorpseSnapshot[],
    deltas: { fed: number; born: number; died: number }
  ) => void;
}

export function toPersistedSnapshots(jellyfish: JellyfishEntity[]): PersistedJellyfishSnapshot[] {
  return jellyfish.map((j) => ({
    id: j.id,
    name: j.name,
    isFavorite: j.isFavorite,
    isBaby: j.isBaby,
    variant: j.variant,
    paletteId: j.paletteId,
    stage: j.stage,
    growthProgress: j.growthProgress,
    fullness: j.fullness,
    vitality: j.vitality,
    ageSeconds: j.ageSeconds,
    maxLifespanDays: j.maxLifespanDays,
    reproCooldownSeconds: j.reproCooldown,
  }));
}

export function toPersistedCorpses(corpses: CorpseEntity[]): PersistedCorpseSnapshot[] {
  return corpses.map((c) => ({
    id: c.id,
    name: c.name,
    stage: c.stage,
    paletteId: c.paletteId,
    xRatio: c.xRatio,
    y: c.y,
    settled: c.settled,
    tiltAngle: c.tiltAngle,
    diedAt: c.diedAt,
    ageDays: c.ageDays,
    cause: c.cause,
  }));
}

export function stepSimulation(
  state: TankSimulationState,
  persisted: PersistedState,
  dtRaw: number,
  callbacks: SimulationCallbacks
): void {
  const dt = Math.min(0.05, Math.max(0.001, dtRaw));
  state.time += dt;

  if (state.lastExpansionSynced !== persisted.settings.tankExpansion) {
    resizeSimulation(
      state,
      state.viewportWidth,
      state.viewportHeight,
      persisted.settings.tankExpansion
    );
  }

  const period = resolveTimePeriod(persisted.settings.timeMode);
  const theme = TIME_THEMES[period];
  const activity = theme.activityFactor;
  const serverAuthoritative = Boolean(callbacks.serverAuthoritative);

  for (let i = state.currents.length - 1; i >= 0; i--) {
    const c = state.currents[i];
    c.life -= dt;
    c.x += c.vx * dt * 0.14;
    c.y += c.vy * dt * 0.14;
    if (c.life <= 0) {
      state.currents.splice(i, 1);
    }
  }

  let fedDelta = 0;
  let bornDelta = 0;
  let diedDelta = 0;
  const ateEvents: { jellyfishId: number; nutrition: number }[] = [];
  const newlyBorn: JellyfishEntity[] = [];
  let offlineBirthOccurred = false;

  for (let idx = state.jellyfish.length - 1; idx >= 0; idx--) {
    const j = state.jellyfish[idx];
    const result = stepSingleJellyfish(
      state,
      j,
      activity,
      theme.preferredDepthRatio,
      dt,
      callbacks,
      serverAuthoritative || offlineBirthOccurred
    );
    fedDelta += result.fedCount;
    if (result.ateNutrition > 0) {
      ateEvents.push({ jellyfishId: j.id, nutrition: result.ateNutrition });
    }

    const isFatalStress = result.deathCause === 'stress';
    if ((!serverAuthoritative && result.deathCause) || isFatalStress) {
      spawnDeathMotes(state, j.x, j.y);
      const xRatio = Math.max(0.06, Math.min(0.94, j.x / Math.max(1, state.worldWidth)));
      state.corpses.push({
        id: j.id,
        name: j.name,
        stage: j.stage,
        paletteId: j.paletteId,
        x: j.x,
        xRatio,
        y: j.y,
        vy: 6.5,
        settled: false,
        tiltAngle: (Math.random() > 0.5 ? 1 : -1) * (1.05 + Math.random() * 0.35),
        diedAt: Date.now(),
        ageDays: Math.floor(j.ageSeconds / 86400),
        cause: result.deathCause ?? 'stress',
        wobblePhase: Math.random() * Math.PI * 2,
      });
      if (state.corpses.length > 30) {
        state.corpses.shift();
      }
      state.jellyfish.splice(idx, 1);
      diedDelta += 1;
      if (serverAuthoritative && isFatalStress) {
        callbacks.onJellyfishStressDeath?.(j.id);
      }
      continue;
    }

    if (
      !serverAuthoritative &&
      result.shouldSpawnBabies > 0 &&
      state.jellyfish.length + newlyBorn.length < MAX_JELLYFISH
    ) {
      offlineBirthOccurred = true;
      const countToSpawn = Math.min(
        result.shouldSpawnBabies,
        MAX_JELLYFISH - (state.jellyfish.length + newlyBorn.length)
      );
      for (let b = 0; b < countToSpawn; b++) {
        const babyId = state.nextId++;
        const pal = Math.random() < 0.7 ? j.paletteId : PALETTES[babyId % PALETTES.length];
        const babySnap: PersistedJellyfishSnapshot = {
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
          maxLifespanDays: rollRandomLifespanDays(),
          reproCooldownSeconds: rollReproIntervalSeconds(),
        };
        const dirSign = b % 2 === 0 ? -1 : 1;
        const baby = spawnJellyfishFromSnapshot(
          babySnap,
          state.worldWidth,
          state.seabedY,
          Math.max(36, Math.min(state.worldWidth - 36, j.x + dirSign * (24 + Math.random() * 20))),
          Math.max(36, Math.min(state.seabedY - 66, j.y + 16 + Math.random() * 18))
        );
        baby.vx = dirSign * (8 + Math.random() * 6);
        baby.vy = 2 + Math.random() * 4;
        baby.angle = -Math.PI / 2 + dirSign * (0.45 + Math.random() * 0.35);
        newlyBorn.push(baby);
        bornDelta += 1;
        spawnEatBurst(state, baby.x, baby.y, '#7ff6ff', 'rgba(56, 242, 255, 0.85)', 5);
      }
    }
  }

  if (offlineBirthOccurred) {
    const minGap = rollTankBirthGapSeconds();
    for (const survivor of state.jellyfish) {
      if (survivor.reproCooldown < minGap) {
        survivor.reproCooldown = minGap + Math.random() * 43200;
      }
    }
  }

  if (ateEvents.length > 0) {
    callbacks.onJellyfishAte?.(ateEvents);
  }

  if (newlyBorn.length > 0) {
    state.jellyfish.push(...newlyBorn);
  }

  // Step corpses sinking softly onto the seabed floor
  let corpseSettledNow = false;
  for (const c of state.corpses) {
    if (!c.settled) {
      c.wobblePhase += dt * 1.4;
      c.x += Math.sin(c.wobblePhase) * 3.5 * dt;
      c.xRatio = Math.max(0.05, Math.min(0.95, c.x / Math.max(1, state.worldWidth)));
      c.y += c.vy * dt;
      if (c.y >= state.seabedY - 5) {
        c.y = state.seabedY - 5;
        c.vy = 0;
        c.settled = true;
        corpseSettledNow = true;
        spawnSiltBurst(state, c.x, 5);
      }
    }
  }

  const sharkResult = stepRareVisitor(state, dt, callbacks);
  diedDelta += sharkResult.diedDelta;

  if (
    !serverAuthoritative &&
    (fedDelta > 0 ||
      bornDelta > 0 ||
      diedDelta > 0 ||
      corpseSettledNow ||
      Math.floor(state.time * 2) !== Math.floor((state.time - dt) * 2))
  ) {
    callbacks.onRosterChanged(
      toPersistedSnapshots(state.jellyfish),
      toPersistedCorpses(state.corpses),
      { fed: fedDelta, born: bornDelta, died: diedDelta }
    );
  }

  stepAmbientFish(state, activity, dt);
  stepSardines(state, activity, dt);
  stepFishingEvent(state, dt, callbacks);
  stepAmbientShrimp(state, dt);
  stepPhantomDrifters(state, dt);
  stepAmbientAnemones(state, dt);
  stepTubeWorms(state, dt);
  stepGardenEels(state, dt);
  stepSeabedVents(state, dt);
  stepSeabedSilt(state, dt);
  stepFood(state, dt);
  stepBubbles(state, dt, callbacks);
  stepMarineSnow(state, dt);
  stepBiolumPlankton(state, dt);
  stepCurrentWisps(state, dt);
  stepReactions(state, dt);

  if (state.focusedJellyfishId !== null) {
    const focused = state.jellyfish.find((j) => j.id === state.focusedJellyfishId);
    if (focused) {
      const trackLerp = Math.min(1, dt * 3.4);
      state.cameraX += (focused.x - state.cameraX) * trackLerp;
      state.cameraY += (focused.y - state.cameraY) * trackLerp;
      clampCamera(state);
    }
  }
}

function stepSingleJellyfish(
  state: TankSimulationState,
  j: JellyfishEntity,
  activity: number,
  themePreferredDepth: number,
  dt: number,
  callbacks: SimulationCallbacks,
  suppressLocalLifecycle = false
): {
  fedCount: number;
  ateNutrition: number;
  deathCause: DeathCause | null;
  shouldSpawnBabies: number;
} {
  j.ageSeconds += dt;
  j.reproCooldown = Math.max(0, j.reproCooldown - dt);

  // Real-time slow growth (~1 stage per 5 days) when healthy
  if (j.fullness > 15 && j.vitality > 25) {
    j.growthProgress += dt / 86400;
  }
  j.stage = computeGrowthStage(j.growthProgress);
  if (j.isBaby && j.stage >= 1) {
    j.isBaby = false;
    if (j.name.startsWith('Baby-')) {
      j.name = `Mob-${j.id}`;
    }
  }

  // Real-time continuous hunger calibrated so 100% -> 0% takes 3 real days (72h)
  const hungerPerSecond = HUNGER_PER_SECOND;
  j.fullness = Math.max(0, j.fullness - hungerPerSecond * dt);
  if (j.fullness <= 0) {
    j.vitality = Math.max(0, j.vitality - (3.2 / 3600) * dt);
  } else if (j.fullness > 45) {
    j.vitality = Math.min(100, j.vitality + (1.8 / 3600) * dt);
  }

  if (j.tuckCount >= 2) {
    return { fedCount: 0, ateNutrition: 0, deathCause: 'stress', shouldSpawnBabies: 0 };
  }

  if (!suppressLocalLifecycle) {
    if (j.ageSeconds >= j.maxLifespanDays * 86400) {
      return { fedCount: 0, ateNutrition: 0, deathCause: 'lifespan', shouldSpawnBabies: 0 };
    }
    if (j.vitality <= 0) {
      return { fedCount: 0, ateNutrition: 0, deathCause: 'starvation', shouldSpawnBabies: 0 };
    }
  }

  const syncKey = `${j.stage}:${j.isBaby}:${j.isFavorite}`;
  if (j.tentacleSyncedKey !== syncKey) {
    j.tentacleSyncedKey = syncKey;
    j.tentacles = createTentaclesForJellyfish(j);
  }

  const prevPhase = j.pulsePhase;
  j.pokeHeat = Math.max(0, j.pokeHeat - dt * 0.42);

  if (j.tuckedTimer > 0) {
    j.tuckedTimer = Math.max(0, j.tuckedTimer - dt);
  }

  const targetTuck = j.tuckedTimer > 0 ? 1 : 0;
  const tuckRate = targetTuck > j.tuckFactor ? 3.8 : 0.68;
  j.tuckFactor += (targetTuck - j.tuckFactor) * Math.min(1, tuckRate * dt);

  const baseHz = j.isBaby ? 0.135 : 0.102;
  const tuckSlow = 1 - j.tuckFactor * 0.35;

  if (j.pulsePauseTimer > 0 && j.tuckFactor < 0.2) {
    j.pulsePauseTimer = Math.max(0, j.pulsePauseTimer - dt);
    j.pulseSpeed = baseHz * 0.25;
    // Settle into relaxed open-umbrella float while resting between pulses
    j.pulsePhase = 0.88 + Math.sin(state.time * 0.6 + j.wanderSeed) * 0.04;
  } else {
    j.pulseSpeed = (baseHz + 0.028 * activity) * j.pulseTempoJitter * tuckSlow;
    j.pulsePhase = (j.pulsePhase + j.pulseSpeed * dt) % 1;
    if (j.pulsePhase < prevPhase) {
      // Vary tempo each stroke and frequently rest briefly between beats so motion isn't metronomic
      j.pulseTempoJitter = 0.76 + Math.random() * 0.48;
      if (Math.random() < 0.48 && j.tuckFactor < 0.2) {
        j.pulsePauseTimer = 0.9 + Math.random() * 2.9;
      }
    }
  }
  j.swayPhase += dt * (0.4 + activity * 0.15);

  // Serene deep-sea contraction thrust + slow underwater coasting glide
  if (j.pulsePauseTimer <= 0 && j.pulsePhase >= 0.04 && j.pulsePhase <= 0.28) {
    const strokeIntensity = Math.sin(((j.pulsePhase - 0.04) / 0.24) * Math.PI);
    const thrust = (j.isFavorite ? 19 : 17) * activity * strokeIntensity * (1 - j.tuckFactor * 0.45);
    j.vx += Math.cos(j.angle) * thrust * dt;
    j.vy += Math.sin(j.angle) * thrust * dt;
  }

  if (j.pulsePauseTimer <= 0 && prevPhase < 0.04 && j.pulsePhase >= 0.04) {
    j.vx += Math.cos(j.angle) * 2.1 * activity * (1 - j.tuckFactor * 0.4);
    j.vy += Math.sin(j.angle) * 2.1 * activity * (1 - j.tuckFactor * 0.4);
  }

  // Shed a soft hydrodynamic vortex-ring wake behind the bell at contraction completion
  if (
    j.pulsePauseTimer <= 0 &&
    prevPhase < 0.27 &&
    j.pulsePhase >= 0.27 &&
    state.currents.length < 18
  ) {
    const dirX = Math.cos(j.angle);
    const dirY = Math.sin(j.angle);
    const wakeDist = j.isBaby ? 12 : 18;
    state.currents.push({
      x: j.x - dirX * wakeDist,
      y: j.y - dirY * wakeDist,
      vx: -dirX * 15,
      vy: -dirY * 15,
      radius: j.isBaby ? 34 : 48,
      life: 0.46,
      maxLife: 0.46,
    });
    if (j.y > state.seabedY - 76) {
      spawnSiltBurst(state, j.x, 1, -dirX * 5);
    }
  }

  // Anisotropic fluid drag: smooth glide along bell axis, strong form resistance sideways
  const axX = Math.cos(j.angle);
  const axY = Math.sin(j.angle);
  const latX = -axY;
  const latY = axX;
  const vAxial = j.vx * axX + j.vy * axY;
  const vLat = j.vx * latX + j.vy * latY;
  const dampedAxial = vAxial * Math.pow(0.66, dt);
  const dampedLat = vLat * Math.pow(0.18, dt);
  j.vx = axX * dampedAxial + latX * dampedLat;
  j.vy = axY * dampedAxial + latY * dampedLat;

  const microBuoyancy =
    Math.sin(state.time * 0.42 + j.wanderSeed) * 0.35 +
    Math.cos(state.time * 0.27 + j.wanderSeed * 1.4) * 0.25;
  const tuckSink = j.tuckFactor * 1.9;
  j.vy += (1.35 - activity * 0.24 + microBuoyancy + tuckSink) * dt;

  const curr = sampleCurrentAt(state, j.x, j.y);
  j.vx += curr.fx * dt * 0.26;
  j.vy += curr.fy * dt * 0.26;

  let nearestFood: FoodParticle | null = null;
  if (j.fullness < 95) {
    let nearestDist = j.fullness < 55 ? 210 : 140;
    for (const f of state.foods) {
      if (f.settled) continue;
      const d = Math.hypot(f.x - j.x, f.y - j.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestFood = f;
      }
    }
  }

  // Irregular organic wandering decisions so paths never look repetitive or periodic
  j.headingTimer -= dt;
  if (j.headingTimer <= 0) {
    j.headingTimer = 3.6 + Math.random() * 7.8;
    j.headingBias = Math.max(
      -1.25,
      Math.min(1.25, j.headingBias * 0.35 + (Math.random() - 0.5) * 1.9)
    );
    j.preferredDepthDrift = Math.max(
      -0.16,
      Math.min(0.16, j.preferredDepthDrift * 0.4 + (Math.random() - 0.5) * 0.18)
    );
  }

  const preferredRatio = Math.max(
    0.14,
    Math.min(0.82, j.preferredDepthRatio * 0.78 + themePreferredDepth * 0.22 + j.preferredDepthDrift)
  );
  const subtleDrift =
    Math.sin(state.time * 0.037 + j.wanderSeed * 1.9) * 0.24 +
    Math.cos(state.time * 0.061 + j.wanderSeed * 1.37) * 0.16;

  let desiredAngle = -Math.PI / 2 + j.headingBias + subtleDrift;

  const facingRight = Math.cos(j.angle) >= 0;

  if (nearestFood && j.tuckFactor < 0.5) {
    desiredAngle = Math.atan2(nearestFood.y - j.y, nearestFood.x - j.x);
  } else {
    const preferredY = state.seabedY * preferredRatio;
    const depthOffset = (preferredY - j.y) / Math.max(1, state.seabedY);
    if (depthOffset > 0.07) {
      desiredAngle = lerpAngle(
        desiredAngle,
        facingRight ? Math.PI * 0.28 : Math.PI * 0.72,
        0.44
      );
    } else if (depthOffset < -0.07) {
      desiredAngle = lerpAngle(
        desiredAngle,
        facingRight ? -Math.PI * 0.34 : -Math.PI * 0.66,
        0.44
      );
    }
  }

  // Gentle bell-to-bell cushioning on overlapping depth plane
  for (let oi = 0; oi < state.jellyfish.length; oi++) {
    const other = state.jellyfish[oi];
    if (other.id === j.id) continue;
    if (Math.abs(j.zDepth - other.zDepth) > 0.22) continue;
    const dx = j.x - other.x;
    const dy = j.y - other.y;
    const bodyGap = j.isBaby && other.isBaby ? 28 : 42;
    const distSq = dx * dx + dy * dy;
    if (distSq > 0.01 && distSq < bodyGap * bodyGap) {
      const dist = Math.sqrt(distSq);
      const cushion = ((bodyGap - dist) / bodyGap) * 3.8 * dt;
      j.vx += (dx / dist) * cushion;
      j.vy += (dy / dist) * cushion * 0.65;
    }
  }

  const marginX = 54;
  const marginTop = 46;
  const marginBottom = state.seabedY - 82;

  if (j.x < marginX) {
    desiredAngle = lerpAngle(desiredAngle, -0.35, 0.72);
    j.headingBias = Math.abs(j.headingBias);
  } else if (j.x > state.worldWidth - marginX) {
    desiredAngle = lerpAngle(desiredAngle, -Math.PI + 0.35, 0.72);
    j.headingBias = -Math.abs(j.headingBias);
  }
  if (j.y < marginTop) {
    desiredAngle = lerpAngle(
      desiredAngle,
      facingRight ? Math.PI * 0.38 : Math.PI * 0.62,
      0.76
    );
  } else if (j.y > marginBottom) {
    desiredAngle = lerpAngle(
      desiredAngle,
      facingRight ? -Math.PI * 0.36 : -Math.PI * 0.64,
      0.84
    );
  }

  j.targetAngle = desiredAngle;
  const turnRate = nearestFood ? 0.68 : 0.34;
  j.angle = lerpAngle(j.angle, j.targetAngle, Math.min(1, turnRate * dt));

  const speed = Math.hypot(j.vx, j.vy);
  const maxSpeed = 19;
  if (speed > maxSpeed) {
    j.vx = (j.vx / speed) * maxSpeed;
    j.vy = (j.vy / speed) * maxSpeed;
  }

  j.x += j.vx * dt;
  j.y += j.vy * dt;

  if (j.x < 30) {
    j.x = 30;
    j.vx = Math.abs(j.vx) * 0.35;
  } else if (j.x > state.worldWidth - 30) {
    j.x = state.worldWidth - 30;
    j.vx = -Math.abs(j.vx) * 0.35;
  }
  if (j.y < 30) {
    j.y = 30;
    j.vy = Math.abs(j.vy) * 0.35;
  } else if (j.y > state.seabedY - 62) {
    j.y = state.seabedY - 62;
    j.vy = -Math.abs(j.vy) * 0.35;
  }

  stepTentacles(state, j, dt);

  let fedCount = 0;
  let ateNutrition = 0;
  const eatRadius = j.isBaby ? 15 : 20 + j.stage * 2;
  for (let i = state.foods.length - 1; i >= 0; i--) {
    const f = state.foods[i];
    if (f.settled) continue;
    if (Math.hypot(f.x - j.x, f.y - j.y) < eatRadius) {
      state.foods.splice(i, 1);
      fedCount += 1;
      ateNutrition += f.nutrition;
      spawnEatBurst(state, f.x, f.y, f.color, f.glowColor, 5);
      callbacks.onEatSound(j.isFavorite);

      j.fullness = Math.min(100, j.fullness + f.nutrition);
      j.vitality = Math.min(100, j.vitality + 8);
      // Gentle feeding nudge (~0.06 days per meal so stage growth still takes ~5 days)
      j.growthProgress += 0.06;
      j.stage = computeGrowthStage(j.growthProgress);
      if (j.isBaby && j.stage >= 1) {
        j.isBaby = false;
        if (j.name.startsWith('Baby-')) {
          j.name = `Mob-${j.id}`;
        }
      }

      if (j.fullness >= 75) {
        j.reproCooldown = Math.max(0, j.reproCooldown - 1800);
      }
    }
  }

  let shouldSpawnBabies = 0;
  if (
    !suppressLocalLifecycle &&
    !j.isBaby &&
    j.stage >= 1 &&
    j.fullness >= 68 &&
    j.vitality >= 72 &&
    j.reproCooldown <= 0
  ) {
    shouldSpawnBabies = Math.random() < 0.38 ? 2 : 1;
    j.reproCooldown = rollReproIntervalSeconds();
    j.fullness = Math.max(46, j.fullness - 12);
  }

  return { fedCount, ateNutrition, deathCause: null, shouldSpawnBabies };
}

function stepAmbientFish(state: TankSimulationState, activity: number, dt: number): void {
  for (const f of state.ambientFish) {
    const glideVariation = 0.75 + 0.25 * Math.sin(state.time * 0.45 + f.wanderSeed * 1.7);
    const cruiseSpeed = (8.2 + activity * 3.2) * (0.78 + f.zDepth * 0.22) * glideVariation;
    f.swimPhase += dt * (2.9 + Math.hypot(f.vx, f.vy) * 0.14);

    const targetY =
      state.seabedY * f.preferredDepthRatio +
      Math.sin(state.time * 0.17 + f.wanderSeed) * 24 +
      Math.cos(state.time * 0.11 + f.wanderSeed * 2.1) * 14;
    const vertBias = Math.max(-0.28, Math.min(0.28, (targetY - f.y) * 0.006));

    const currDir = Math.cos(f.angle) >= 0 ? 1 : -1;
    let desiredAngle = currDir === 1 ? vertBias : Math.PI - vertBias;

    if (f.x < 75) desiredAngle = vertBias;
    else if (f.x > state.worldWidth - 75) desiredAngle = Math.PI - vertBias;

    f.angle = lerpAngle(f.angle, desiredAngle, Math.min(1, 0.9 * dt));

    const curr = sampleCurrentAt(state, f.x, f.y);
    const targetVx = Math.cos(f.angle) * cruiseSpeed;
    const targetVy = Math.sin(f.angle) * cruiseSpeed;
    f.vx += (targetVx - f.vx) * 1.5 * dt + curr.fx * dt * 0.55;
    f.vy += (targetVy - f.vy) * 1.5 * dt + curr.fy * dt * 0.55;

    f.x += f.vx * dt;
    f.y += f.vy * dt;

    f.x = Math.max(24, Math.min(state.worldWidth - 24, f.x));
    f.y = Math.max(40, Math.min(state.seabedY - 46, f.y));
  }
}

function stepAmbientAnemones(state: TankSimulationState, dt: number): void {
  const damping = Math.pow(0.03, dt);
  for (const anem of state.ambientAnemones) {
    const baseX = anem.xRatio * state.worldWidth;
    const curr = sampleCurrentAt(state, baseX, state.seabedY - 12);
    for (const arm of anem.arms) {
      const rootX = baseX + arm.baseOffsetX;
      const rootY = state.seabedY + 2;
      const nodes = arm.nodes;
      if (nodes.length === 0) continue;

      nodes[0].x = rootX;
      nodes[0].y = rootY;
      nodes[0].px = rootX;
      nodes[0].py = rootY;

      for (let k = 1; k < nodes.length; k++) {
        const n = nodes[k];
        const vx = (n.x - n.px) * damping;
        const vy = (n.y - n.py) * damping;
        n.px = n.x;
        n.py = n.y;

        const sway = Math.sin(state.time * 0.7 + arm.phaseOffset + k * 0.45) * 7.5;
        const ax = sway + arm.baseOffsetX * 0.7 + curr.fx * 1.5;
        const ay = -9.5 + curr.fy * 1.5;

        n.x += vx + ax * dt * dt * 8.0;
        n.y += vy + ay * dt * dt * 8.0;
      }

      for (let iter = 0; iter < 3; iter++) {
        nodes[0].x = rootX;
        nodes[0].y = rootY;
        for (let k = 1; k < nodes.length; k++) {
          const prev = nodes[k - 1];
          const currN = nodes[k];
          const dx = currN.x - prev.x;
          const dy = currN.y - prev.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const diff = (dist - arm.segmentLen) / dist;
          if (k === 1) {
            currN.x -= dx * diff;
            currN.y -= dy * diff;
          } else {
            prev.x += dx * diff * 0.25;
            prev.y += dy * diff * 0.25;
            currN.x -= dx * diff * 0.75;
            currN.y -= dy * diff * 0.75;
          }
        }
      }
    }
  }
}

function stepTentacles(state: TankSimulationState, j: JellyfishEntity, dt: number): void {
  const design = getJellyfishDesign(j);
  const verletDamping = Math.pow(0.055, dt);
  const trailX = Math.max(-3.6, Math.min(3.6, -j.vx * 0.18));
  const effectiveSegScale = 1 - j.tuckFactor * 0.34;
  const curr = sampleCurrentAt(state, j.x, j.y + 14);
  const dtSqFactor = dt * dt * 5.2;

  for (const strand of j.tentacles) {
    // Exclude high-frequency tremble from Verlet anchor so tentacles never whip/kink
    const anchor = transformBellPoint(
      j,
      design,
      strand.attachNx,
      strand.attachNy,
      state.time,
      strand.depthLayer,
      false
    );
    const nodes = strand.nodes;
    if (nodes.length === 0) continue;

    nodes[0].x = anchor.x;
    nodes[0].y = anchor.y;
    nodes[0].px = anchor.x;
    nodes[0].py = anchor.y;

    const targetLen = strand.segmentLen * effectiveSegScale;
    const maxStep = targetLen * 1.4;
    const oralAmp = strand.isOralArm ? 3.2 : 4.4;
    const ayBase = 4.8 + Math.max(-1.2, -j.vy * 0.08) + curr.fy * 0.65;

    for (let k = 1; k < nodes.length; k++) {
      const n = nodes[k];
      const vx = Math.max(-maxStep, Math.min(maxStep, (n.x - n.px) * verletDamping));
      const vy = Math.max(-maxStep, Math.min(maxStep, (n.y - n.py) * verletDamping));
      n.px = n.x;
      n.py = n.y;

      const t = k / nodes.length;
      const swayForce =
        Math.sin(state.time * 0.45 + strand.phaseOffset - k * 0.3) * oralAmp +
        Math.cos(state.time * 0.25 + strand.phaseOffset * 1.2 - k * 0.2) * 1.8 * t;

      // Keep vertical bias softly downward so tentacles always drape calmly beneath the bell
      const ax = swayForce + trailX + curr.fx * 0.85;

      n.x += vx + ax * dtSqFactor;
      n.y += vy + ayBase * dtSqFactor;
    }

    for (let iter = 0; iter < 5; iter++) {
      nodes[0].x = anchor.x;
      nodes[0].y = anchor.y;
      for (let k = 1; k < nodes.length; k++) {
        const prev = nodes[k - 1];
        const currN = nodes[k];

        // Prevent upward inversion above parent node that flips ASCII glyphs 180deg
        if (currN.y < prev.y + targetLen * 0.22) {
          currN.y = prev.y + targetLen * 0.22;
        }

        const dx = currN.x - prev.x;
        const dy = currN.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const diff = (dist - targetLen) / dist;
        if (k === 1) {
          currN.x -= dx * diff;
          currN.y -= dy * diff;
        } else {
          prev.x += dx * diff * 0.14;
          prev.y += dy * diff * 0.14;
          currN.x -= dx * diff * 0.86;
          currN.y -= dy * diff * 0.86;
        }
      }
    }
  }
}

function stepFood(state: TankSimulationState, dt: number): void {
  for (let i = state.foods.length - 1; i >= 0; i--) {
    const f = state.foods[i];
    if (!f.settled) {
      f.wobblePhase += dt * 2.4;
      const curr = sampleCurrentAt(state, f.x, f.y);
      f.vx = f.vx * Math.pow(0.35, dt) + Math.sin(f.wobblePhase) * 6 * dt + curr.fx * dt * 1.3;
      f.vy += (10 - f.vy) * 1.3 * dt + curr.fy * dt * 1.0;
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.x < 16) f.x = 16;
      if (f.x > state.worldWidth - 16) f.x = state.worldWidth - 16;

      if (f.y >= state.seabedY - 8) {
        f.y = state.seabedY - 8;
        f.vx = 0;
        f.vy = 0;
        f.settled = true;
      }
    } else {
      f.settledAge += dt;
      if (f.settledAge > 9) {
        state.foods.splice(i, 1);
      }
    }
  }
}

function stepBubbles(state: TankSimulationState, dt: number, callbacks: SimulationCallbacks): void {
  const maxBubbles = Math.round(20 * state.lastExpansionSynced);
  state.ambientBubbleTimer -= dt;
  if (state.ambientBubbleTimer <= 0 && state.bubbles.length < maxBubbles) {
    state.ambientBubbleTimer = (0.75 + Math.random() * 1.1) / state.lastExpansionSynced;
    state.bubbles.push({
      id: state.nextId++,
      x: 24 + Math.random() * Math.max(40, state.worldWidth - 48),
      y: state.seabedY - 10,
      vx: 0,
      vy: -(16 + Math.random() * 18),
      glyph: BUBBLE_GLYPHS[Math.floor(Math.random() * BUBBLE_GLYPHS.length)],
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleAmp: 4 + Math.random() * 8,
      alpha: 0.2 + Math.random() * 0.34,
      scale: 0.7 + Math.random() * 0.34,
    });
  }

  for (let i = state.bubbles.length - 1; i >= 0; i--) {
    const b = state.bubbles[i];
    b.wobblePhase += dt * 2.0;
    const curr = sampleCurrentAt(state, b.x, b.y);
    b.vx = Math.sin(b.wobblePhase) * b.wobbleAmp + curr.fx * 0.6;
    b.x += b.vx * dt;
    b.y += (b.vy + curr.fy * 0.4) * dt;

    if (b.y < 14) {
      state.bubbles.splice(i, 1);
      callbacks.onBubblePop?.();
    }
  }
}

function stepMarineSnow(state: TankSimulationState, dt: number): void {
  for (const m of state.marineSnow) {
    m.phase += dt * 0.75;
    const curr = sampleCurrentAt(state, m.x, m.y);
    // Denser abyssal thermocline near seabed slows passive settling slightly
    const depthRatio = Math.max(0, Math.min(1, m.y / Math.max(1, state.seabedY)));
    const strataFactor = depthRatio > 0.7 ? 0.78 : 1.0;
    m.x += (m.vx + Math.sin(m.phase) * 2.0 * m.depth + curr.fx * 0.48 * m.depth) * dt;
    m.y += (m.vy * strataFactor + curr.fy * 0.36 * m.depth) * dt;

    if (m.y > state.seabedY) {
      m.y = -4;
      m.x = Math.random() * state.worldWidth;
    }
    if (m.x < 0) m.x = state.worldWidth;
    if (m.x > state.worldWidth) m.x = 0;
  }
}

function stepSeabedSilt(state: TankSimulationState, dt: number): void {
  for (let i = state.seabedSilt.length - 1; i >= 0; i--) {
    const s = state.seabedSilt[i];
    s.life -= dt;
    if (s.life <= 0) {
      state.seabedSilt.splice(i, 1);
      continue;
    }
    s.vx *= Math.pow(0.24, dt);
    s.vy += 12 * dt; // slowly settles back onto sand
    s.x += s.vx * dt;
    s.y = Math.min(state.seabedY - 1, s.y + s.vy * dt);
    s.alpha = Math.min(0.45, (s.life / s.maxLife) * 0.45);
  }
}

function stepTubeWorms(state: TankSimulationState, dt: number): void {
  for (const cluster of state.tubeWorms) {
    const cx = cluster.xRatio * state.worldWidth;
    const cy = state.seabedY - 10;
    const curr = sampleCurrentAt(state, cx, cy);
    const disturbed = Math.hypot(curr.fx, curr.fy) > 12;
    const targetRetract = disturbed ? 0.65 : 0;
    const rate = disturbed ? 3.5 : 0.45;
    cluster.retractFactor += (targetRetract - cluster.retractFactor) * Math.min(1, rate * dt);
  }
}

function stepGardenEels(state: TankSimulationState, dt: number): void {
  for (const cluster of state.gardenEels) {
    const cx = cluster.xRatio * state.worldWidth;
    const cy = state.seabedY - 12;
    const curr = sampleCurrentAt(state, cx, cy);
    const currentDisturbed = Math.hypot(curr.fx, curr.fy) > 13;
    const shrimpNear = state.ambientShrimp.some(
      (s) => (s.state === 'dart' || s.state === 'swim') && Math.abs(s.x - cx) < 28
    );
    const disturbed = currentDisturbed || shrimpNear;
    const targetRetract = disturbed ? 0.88 : 0;
    const rate = disturbed ? 4.2 : 0.35;
    cluster.retractFactor += (targetRetract - cluster.retractFactor) * Math.min(1, rate * dt);
  }
}

function stepSeabedVents(state: TankSimulationState, dt: number): void {
  const maxBubbles = Math.round(24 * state.lastExpansionSynced);
  for (const vent of state.seabedVents) {
    vent.bubbleAcc -= dt;
    if (vent.bubbleAcc <= 0) {
      vent.bubbleAcc = 1.6 + Math.random() * 2.2;
      if (state.bubbles.length < maxBubbles) {
        const burst = Math.random() < 0.35 ? 2 : 1;
        for (let b = 0; b < burst; b++) {
          state.bubbles.push({
            id: state.nextId++,
            x: vent.xRatio * state.worldWidth + (Math.random() - 0.5) * 6,
            y: state.seabedY - 8 - b * 6,
            vx: 0,
            vy: -(18 + Math.random() * 14),
            glyph: b === 0 ? '∘' : '°',
            wobblePhase: Math.random() * Math.PI * 2,
            wobbleAmp: 3 + Math.random() * 4,
            alpha: 0.24 + Math.random() * 0.26,
            scale: 0.65 + Math.random() * 0.22,
          });
        }
      }
    }
  }
}

function stepBiolumPlankton(state: TankSimulationState, dt: number): void {
  const decay = Math.pow(0.45, dt);
  const hasFastVisitor =
    state.rareVisitor !== null &&
    (state.rareVisitor.kind === 'tuna' || state.rareVisitor.kind === 'shark');
  const visitor = state.rareVisitor;

  for (let i = 0; i < state.biolumPlankton.length; i++) {
    const p = state.biolumPlankton[i];
    p.phase += dt * 1.1;
    const curr = sampleCurrentAt(state, p.x, p.y);
    let agitate = Math.hypot(curr.fx, curr.fy) * 0.04;
    for (let ji = 0; ji < state.jellyfish.length; ji++) {
      const j = state.jellyfish[ji];
      const dx = p.x - j.x;
      const dy = p.y - j.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < 2116) {
        agitate += (1 - Math.sqrt(distSq) / 46) * 0.85;
      }
    }
    if (hasFastVisitor && visitor) {
      const dxV = p.x - visitor.x;
      const dyV = p.y - visitor.y;
      const distVSq = dxV * dxV + dyV * dyV;
      if (distVSq < 2916) {
        agitate += (1 - Math.sqrt(distVSq) / 54) * 1.15;
      }
    }
    p.excitement = Math.max(0, Math.min(1, p.excitement * decay + agitate * dt * 2.2));
    p.x += (p.vx + Math.sin(p.phase) * 1.8 + curr.fx * 0.38) * dt;
    p.y += (p.vy + Math.cos(p.phase * 0.7) * 1.1 + curr.fy * 0.32) * dt;

    if (p.x < 8) p.x = state.worldWidth - 8;
    if (p.x > state.worldWidth - 8) p.x = 8;
    if (p.y < 16) p.y = state.seabedY - 26;
    if (p.y > state.seabedY - 20) p.y = 20;
  }
}

function stepCurrentWisps(state: TankSimulationState, dt: number): void {
  for (const w of state.currentWisps) {
    w.phase += dt * 0.8;
    const curr = sampleCurrentAt(state, w.x, w.y);
    w.x += (curr.fx * 0.95 + w.vx * 0.28) * dt;
    w.y += (curr.fy * 0.7 + Math.sin(w.phase) * 1.2) * dt;

    if (w.x < -50) w.x = state.worldWidth + 40;
    if (w.x > state.worldWidth + 50) w.x = -40;
    if (w.y < 24) w.y = 24;
    if (w.y > state.seabedY - 40) w.y = state.seabedY - 40;
  }
}

function stepAmbientShrimp(state: TankSimulationState, dt: number): void {
  const groundBase = state.seabedY - 4;
  for (const s of state.ambientShrimp) {
    s.dartCooldown = Math.max(0, s.dartCooldown - dt);
    s.stateTimer -= dt;
    s.antennaPhase += dt * (s.state === 'forage' ? 4.8 : s.state === 'dart' ? 9.0 : 2.6);

    const curr = sampleCurrentAt(state, s.x, s.y);
    const strongCurrent = Math.hypot(curr.fx, curr.fy) > 16;
    const startledByPredator =
      state.rareVisitor !== null &&
      Math.hypot(state.rareVisitor.x - s.x, state.rareVisitor.y - s.y) < 55;

    // Realistic caridoid backward tail-flip escape ONLY when genuinely startled
    if (s.state !== 'dart' && s.dartCooldown <= 0 && (strongCurrent || startledByPredator)) {
      s.state = 'dart';
      s.dartTimer = 0.62;
      s.stateTimer = 0.62;
      s.dartCooldown = 9 + Math.random() * 11;
      s.vx = -s.facing * (38 + Math.random() * 14);
      s.vy = -(22 + Math.random() * 8);
      spawnSiltBurst(state, s.x, 3, s.facing * 8);
    }

    if (s.state === 'dart') {
      s.dartTimer = Math.max(0, s.dartTimer - dt);
      s.walkPhase += dt * 15;
      s.x += s.vx * dt;
      s.vy += 44 * dt;
      s.hoverHeight = Math.max(0, s.hoverHeight - s.vy * dt);
      s.vx *= Math.pow(0.22, dt);
      const targetPitch = -s.facing * 0.28;
      s.pitchAngle += (targetPitch - s.pitchAngle) * Math.min(1, 8 * dt);

      if (s.hoverHeight <= 0.1 && s.vy > 0) {
        s.hoverHeight = 0;
        s.vy = 0;
        s.vx = 0;
        spawnSiltBurst(state, s.x, 2);
        // Freeze momentarily on sand after tail-flip just like real benthic shrimp
        s.state = 'forage';
        s.stateTimer = 1.8 + Math.random() * 2.5;
      }
    } else if (s.state === 'swim') {
      // Gentle pleopod swimming just above the seabed in a smooth arc
      s.walkPhase += dt * 9.5;
      const progress = 1 - Math.max(0, s.stateTimer) / 1.8;
      const arcHeight = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI) * 14;
      s.hoverHeight += (arcHeight - s.hoverHeight) * Math.min(1, 5 * dt);
      const swimSpeed = 12 + Math.sin(state.time * 2.1 + s.wanderSeed) * 2.2;
      s.vx += (s.facing * swimSpeed - s.vx) * Math.min(1, 3.5 * dt);
      s.x += s.vx * dt;
      s.pitchAngle += (-s.facing * 0.14 - s.pitchAngle) * Math.min(1, 4 * dt);

      if (s.stateTimer <= 0) {
        s.hoverHeight = 0;
        s.vx = 0;
        s.state = 'forage';
        s.stateTimer = 1.6 + Math.random() * 3.0;
      }
    } else if (s.state === 'walk') {
      // Short, deliberate scurrying steps across the sand
      s.hoverHeight = Math.max(0, s.hoverHeight - dt * 18);
      const distToTarget = s.targetX - s.x;
      if (Math.abs(distToTarget) < 6 || s.stateTimer <= 0) {
        s.vx = 0;
        s.state = 'forage';
        s.stateTimer = 1.5 + Math.random() * 3.4;
      } else {
        s.facing = distToTarget >= 0 ? 1 : -1;
        const speed = 9.5 + Math.sin(s.wanderSeed + state.time * 1.4) * 2.0;
        s.vx += (s.facing * speed - s.vx) * Math.min(1, 6 * dt);
        s.x += s.vx * dt;
        s.walkPhase += dt * 11;
        s.pitchAngle += (s.facing * 0.04 - s.pitchAngle) * Math.min(1, 5 * dt);
      }
    } else {
      // 'forage': still or tiny micro-creeping while probing sand & scavenging detritus
      s.hoverHeight = Math.max(0, s.hoverHeight - dt * 16);
      s.vx *= Math.pow(0.05, dt);
      s.x += s.vx * dt;
      const probePitch = s.facing * (0.14 + Math.sin(s.antennaPhase * 0.7) * 0.05);
      s.pitchAngle += (probePitch - s.pitchAngle) * Math.min(1, 4 * dt);

      // Scavenge settled food particles on the seabed
      let nearestFoodIdx = -1;
      let nearestFoodDist = 88;
      for (let fi = 0; fi < state.foods.length; fi++) {
        const f = state.foods[fi];
        if (f.y < state.seabedY - 22) continue;
        const d = Math.abs(f.x - s.x);
        if (d < nearestFoodDist) {
          nearestFoodDist = d;
          nearestFoodIdx = fi;
        }
      }

      if (nearestFoodIdx !== -1) {
        const food = state.foods[nearestFoodIdx];
        if (nearestFoodDist < 10) {
          state.foods.splice(nearestFoodIdx, 1);
          spawnEatBurst(state, food.x, food.y, '#ffd5c2', 'rgba(235, 149, 136, 0.55)', 2);
          s.stateTimer = 1.4 + Math.random() * 2.0;
        } else {
          s.targetX = food.x;
          s.facing = food.x >= s.x ? 1 : -1;
          s.state = 'walk';
          s.stateTimer = 2.4;
        }
      } else if (s.stateTimer <= 0) {
        const roll = Math.random();
        if (roll < 0.62) {
          const stepDist = 28 + Math.random() * 68;
          const dir = Math.random() < 0.75 ? s.facing : (s.facing === 1 ? -1 : 1);
          s.targetX = Math.max(26, Math.min(state.worldWidth - 26, s.x + dir * stepDist));
          s.facing = s.targetX >= s.x ? 1 : -1;
          s.state = 'walk';
          s.stateTimer = 1.1 + Math.random() * 1.4;
        } else if (roll < 0.8) {
          s.state = 'swim';
          s.stateTimer = 1.8;
        } else {
          // Turn calmly in place and continue probing sand
          s.facing = s.facing === 1 ? -1 : 1;
          s.stateTimer = 1.5 + Math.random() * 2.5;
        }
      }
    }

    if (s.x < 22) {
      s.x = 22;
      s.facing = 1;
      s.targetX = 48 + Math.random() * 60;
    } else if (s.x > state.worldWidth - 22) {
      s.x = state.worldWidth - 22;
      s.facing = -1;
      s.targetX = state.worldWidth - 48 - Math.random() * 60;
    }

    s.y = groundBase - s.hoverHeight;
  }
}

function stepSardines(state: TankSimulationState, activity: number, dt: number): void {
  const sardines = state.sardines;
  if (sardines.length === 0) return;

  // Compute loose school anchor patrol so the school sweeps organically across the tank
  const anchorX =
    state.worldWidth * (0.5 + 0.33 * Math.sin(state.time * 0.048)) +
    Math.cos(state.time * 0.023) * 42;
  const anchorY =
    state.seabedY * (0.34 + 0.11 * Math.sin(state.time * 0.065));

  const fe = state.fishingEvent;

  for (const s of sardines) {
    if (s.isHooked) {
      continue;
    }

    let sepX = 0;
    let sepY = 0;
    let aliX = 0;
    let aliY = 0;
    let cohX = 0;
    let cohY = 0;
    let aliCount = 0;
    let cohCount = 0;

    for (let oi = 0; oi < sardines.length; oi++) {
      const other = sardines[oi];
      if (other.id === s.id || other.isHooked) continue;
      const dx = other.x - s.x;
      const dy = other.y - s.y;
      const dSq = dx * dx + dy * dy;
      if (dSq >= 13225) continue;
      if (dSq > 0.01 && dSq < 324) {
        const d = Math.sqrt(dSq);
        const push = (18 - d) / 18;
        sepX -= (dx / d) * push;
        sepY -= (dy / d) * push;
      }
      if (dSq < 5476) {
        aliX += other.vx;
        aliY += other.vy;
        aliCount++;
      }
      cohX += other.x;
      cohY += other.y;
      cohCount++;
    }

    let steerX = sepX * 52;
    let steerY = sepY * 52;

    if (aliCount > 0) {
      steerX += (aliX / aliCount - s.vx) * 1.15;
      steerY += (aliY / aliCount - s.vy) * 1.15;
    }
    if (cohCount > 0) {
      steerX += ((cohX / cohCount) - s.x) * 0.36;
      steerY += ((cohY / cohCount) - s.y) * 0.36;
    }

    // Gentle attraction to sweeping school patrol point
    steerX += (anchorX - s.x) * 0.11;
    steerY += (anchorY - s.y) * 0.15;

    // Curious inspection & bite when fishing hook is waiting nearby
    let chasingBait = false;
    if (fe && fe.phase === 'waiting' && fe.targetSardineId === s.id) {
      chasingBait = true;
      steerX += (fe.hookX - s.x) * 2.4;
      steerY += (fe.hookY - s.y) * 2.4;
    } else if (fe && (fe.phase === 'hooked' || fe.phase === 'reeling')) {
      const dfx = s.x - fe.hookX;
      const dfy = s.y - fe.hookY;
      const dfSq = dfx * dfx + dfy * dfy;
      if (dfSq > 0.01 && dfSq < 7225) {
        const df = Math.sqrt(dfSq);
        const flee = ((85 - df) / 85) * 95;
        steerX += (dfx / df) * flee;
        steerY += (dfy / df) * flee;
      }
    }

    // Flee dramatically from Tuna / Shark / large visitors (flash-expansion wave!)
    let startled = false;
    if (state.rareVisitor) {
      const rx = s.x - state.rareVisitor.x;
      const ry = s.y - state.rareVisitor.y;
      const rDistSq = rx * rx + ry * ry;
      const fearRadius =
        state.rareVisitor.kind === 'tuna' || state.rareVisitor.kind === 'shark' ? 145 : 92;
      if (rDistSq > 0.01 && rDistSq < fearRadius * fearRadius) {
        const rDist = Math.sqrt(rDistSq);
        const urge = Math.pow(1 - rDist / fearRadius, 1.1) * 155;
        steerX += (rx / rDist) * urge;
        steerY += (ry / rDist) * urge;
        startled = true;
      }
    }

    // Cushion around jellyfish bells
    for (let ji = 0; ji < state.jellyfish.length; ji++) {
      const j = state.jellyfish[ji];
      const jdx = s.x - j.x;
      const jdy = s.y - j.y;
      const jdSq = jdx * jdx + jdy * jdy;
      if (jdSq > 0.01 && jdSq < 1764) {
        const jd = Math.sqrt(jdSq);
        steerX += (jdx / jd) * 44;
        steerY += (jdy / jd) * 44;
      }
    }

    // Soft boundary reflection
    const padX = 56;
    if (s.x < padX) steerX += (padX - s.x) * 2.1;
    else if (s.x > state.worldWidth - padX) steerX -= (s.x - (state.worldWidth - padX)) * 2.1;
    if (s.y < 34) steerY += (34 - s.y) * 2.2;
    else if (s.y > state.seabedY - 58) steerY -= (s.y - (state.seabedY - 58)) * 2.2;

    const curr = sampleCurrentAt(state, s.x, s.y);
    if (Math.hypot(curr.fx, curr.fy) > 16) {
      startled = true;
    }

    const prevAngle = s.angle;
    s.vx += (steerX + curr.fx * 0.72) * dt;
    s.vy += (steerY + curr.fy * 0.72) * dt;

    const minSpeed = 11 + activity * 2.5;
    const maxSpeed = startled ? 52 : chasingBait ? 28 : 24 + activity * 3;
    const speed = Math.hypot(s.vx, s.vy) || 0.001;
    if (speed > maxSpeed) {
      s.vx = (s.vx / speed) * maxSpeed;
      s.vy = (s.vy / speed) * maxSpeed;
    } else if (speed < minSpeed) {
      s.vx = (s.vx / speed) * minSpeed;
      s.vy = (s.vy / speed) * minSpeed;
    }

    s.x = Math.max(18, Math.min(state.worldWidth - 18, s.x + s.vx * dt));
    s.y = Math.max(24, Math.min(state.seabedY - 46, s.y + s.vy * dt));

    const targetAngle = Math.atan2(s.vy, s.vx);
    s.angle = lerpAngle(s.angle, targetAngle, Math.min(1, 7.5 * dt));
    const turnDelta = normalizeAngle(s.angle - prevAngle);
    s.bankAngle += (Math.max(-0.5, Math.min(0.5, turnDelta * 12)) - s.bankAngle) * Math.min(1, 6 * dt);

    s.swimPhase += dt * (4.5 + speed * 0.24);
    s.shimmerPhase += dt * (startled ? 11.5 : 2.1 + Math.abs(turnDelta) * 18);
  }
}

function stepFishingEvent(
  state: TankSimulationState,
  dt: number,
  callbacks: SimulationCallbacks
): void {
  if (!state.fishingEvent) {
    state.fishingTimer -= dt;
    if (state.fishingTimer <= 0 && state.sardines.length > 0) {
      const avgX =
        state.sardines.reduce((sum, s) => sum + s.x, 0) / state.sardines.length;
      const dropX = Math.max(
        64,
        Math.min(
          state.worldWidth - 64,
          avgX * 0.55 + state.worldWidth * (0.2 + Math.random() * 0.6) * 0.45
        )
      );
      state.fishingEvent = {
        id: state.nextId++,
        x: dropX,
        hookX: dropX,
        hookY: -10,
        targetDepthY: state.seabedY * (0.28 + Math.random() * 0.28),
        phase: 'lowering',
        timer: 22,
        lineSwayPhase: Math.random() * Math.PI * 2,
        swayOffset: 0,
        lureGlint: 0,
        targetSardineId: null,
        strugglePhase: 0,
        hookedFishAngle: -Math.PI * 0.5,
        nibbleCount: 0,
      };
    }
    return;
  }

  const fe = state.fishingEvent;
  fe.lineSwayPhase += dt * 1.4;
  fe.lureGlint += dt * 3.1;
  const curr = sampleCurrentAt(state, fe.hookX, Math.max(20, fe.hookY));

  if (fe.phase === 'lowering') {
    fe.hookY += 36 * dt;
    fe.swayOffset += (curr.fx * 0.45 + Math.sin(fe.lineSwayPhase) * 4 - fe.swayOffset) * Math.min(1, 2.5 * dt);
    fe.hookX = fe.x + fe.swayOffset;
    if (fe.hookY >= fe.targetDepthY) {
      fe.hookY = fe.targetDepthY;
      fe.phase = 'waiting';
      fe.timer = 22;
    }
    return;
  }

  if (fe.phase === 'waiting') {
    fe.timer -= dt;
    fe.swayOffset += (curr.fx * 0.55 + Math.sin(fe.lineSwayPhase) * 5 - fe.swayOffset) * Math.min(1, 2.5 * dt);
    fe.hookX = fe.x + fe.swayOffset;
    fe.hookY = fe.targetDepthY + Math.sin(fe.lineSwayPhase * 0.85) * 3.2;

    // Pick nearest curious sardine if none targeted yet
    let target =
      fe.targetSardineId !== null
        ? state.sardines.find((s) => s.id === fe.targetSardineId && !s.isHooked) ?? null
        : null;
    if (!target) {
      let bestDist = 250;
      for (const s of state.sardines) {
        if (s.isHooked) continue;
        const d = Math.hypot(s.x - fe.hookX, s.y - fe.hookY);
        if (d < bestDist) {
          bestDist = d;
          target = s;
        }
      }
      fe.targetSardineId = target ? target.id : null;
    }

    if (target) {
      const dist = Math.hypot(target.x - fe.hookX, target.y - fe.hookY);
      if (dist < 16) {
        if (fe.nibbleCount === 0) {
          fe.nibbleCount = 1;
          fe.swayOffset += (Math.random() > 0.5 ? 1 : -1) * 5;
          target.vx = -target.vx * 0.4;
          if (state.bubbles.length < 36) {
            state.bubbles.push({
              id: state.nextId++,
              x: fe.hookX,
              y: fe.hookY - 4,
              vx: 0,
              vy: -22,
              glyph: '∘',
              wobblePhase: Math.random() * 6,
              wobbleAmp: 3,
              alpha: 0.45,
              scale: 0.72,
            });
          }
        } else {
          // Fish takes the hook!
          target.isHooked = true;
          fe.phase = 'hooked';
          fe.timer = 0.85;
          fe.hookY -= 10;
          fe.strugglePhase = 0;
          state.reactions.push({
            id: state.nextId++,
            x: fe.hookX,
            y: fe.hookY,
            vx: 0,
            vy: -6,
            glyph: '~',
            color: '#9eeeff',
            glowColor: 'rgba(130, 236, 255, 0.78)',
            alpha: 0.9,
            life: 0.85,
            maxLife: 0.85,
            kind: 'ripple',
            scale: 0.92,
            wobblePhase: 0,
          });
          callbacks.onBubblePop?.();
        }
      }
    }

    if (fe.timer <= 0) {
      fe.targetSardineId = null;
      fe.phase = 'reeling';
    }
    return;
  }

  const hookedFish =
    fe.targetSardineId !== null
      ? state.sardines.find((s) => s.id === fe.targetSardineId && s.isHooked) ?? null
      : null;

  if (fe.phase === 'hooked') {
    fe.timer -= dt;
    fe.strugglePhase += dt * 24;
    fe.swayOffset *= Math.pow(0.25, dt);
    const thrashX = Math.sin(fe.strugglePhase) * 4.2;
    fe.hookX = fe.x + thrashX;
    if (hookedFish) {
      hookedFish.x = fe.hookX;
      hookedFish.y = fe.hookY + 6;
      hookedFish.angle = -Math.PI * 0.5 + Math.sin(fe.strugglePhase * 1.15) * 0.36;
      hookedFish.swimPhase += dt * 22;
      hookedFish.shimmerPhase += dt * 12;
    }
    if (fe.timer <= 0) {
      fe.phase = 'reeling';
    }
    return;
  }

  // 'reeling'
  fe.strugglePhase += dt * 24;
  const reelSpeed = hookedFish ? 30 : 48;
  fe.hookY -= reelSpeed * dt;
  const thrashX = hookedFish ? Math.sin(fe.strugglePhase) * 3.4 : Math.sin(fe.lineSwayPhase) * 2.0;
  fe.hookX = fe.x + thrashX + curr.fx * 0.14;

  // Strong user water swipe right over the hooked fish can knock it free!
  if (hookedFish && Math.hypot(curr.fx, curr.fy) > 58 && Math.random() < 0.04) {
    hookedFish.isHooked = false;
    hookedFish.vx = (Math.random() - 0.5) * 24;
    hookedFish.vy = 26;
    hookedFish.angle = Math.PI * 0.45;
    fe.targetSardineId = null;
  } else if (hookedFish) {
    hookedFish.x = fe.hookX;
    hookedFish.y = fe.hookY + 6;
    hookedFish.angle = -Math.PI * 0.5 + Math.sin(fe.strugglePhase * 1.15) * 0.32;
    hookedFish.swimPhase += dt * 22;
    hookedFish.shimmerPhase += dt * 11;
    if (Math.random() < 0.09 && state.bubbles.length < 36) {
      state.bubbles.push({
        id: state.nextId++,
        x: fe.hookX + (Math.random() - 0.5) * 6,
        y: fe.hookY + 4,
        vx: 0,
        vy: -24,
        glyph: '∘',
        wobblePhase: Math.random() * 6,
        wobbleAmp: 2.5,
        alpha: 0.42,
        scale: 0.65,
      });
    }
  }

  if (fe.hookY < -28) {
    if (hookedFish) {
      const idx = state.sardines.findIndex((s) => s.id === hookedFish.id);
      if (idx !== -1) {
        state.sardines.splice(idx, 1);
      }
      // Quietly enter a replacement sardine from off-screen so school persists 24/7
      const fromLeft = Math.random() < 0.5;
      state.sardines.push({
        id: state.nextId++,
        x: fromLeft ? 20 : state.worldWidth - 20,
        y: state.seabedY * (0.26 + Math.random() * 0.24),
        vx: fromLeft ? 18 : -18,
        vy: 0,
        angle: fromLeft ? 0 : Math.PI,
        swimPhase: Math.random() * 6,
        shimmerPhase: 0,
        bankAngle: 0,
        preferredDepthRatio: 0.34,
        scale: 0.92,
        zDepth: 0.72,
        wanderSeed: Math.random() * 6,
        isHooked: false,
      });
    }
    state.fishingEvent = null;
    state.fishingTimer = 38 + Math.random() * 42;
  }
}

function stepPhantomDrifters(state: TankSimulationState, dt: number): void {
  for (const p of state.phantomDrifters) {
    p.phase += dt * 2.6;
    p.shimmerOffset += dt * 1.2;
    p.turnTimer -= dt;

    if (p.turnTimer <= 0) {
      p.turnTimer = 5.5 + Math.random() * 8.5;
      const facingRight = Math.cos(p.angle) >= 0;
      const baseHeading = facingRight ? 0 : Math.PI;
      p.targetAngle = baseHeading + (Math.random() - 0.5) * 0.7;
    }

    const targetY = state.seabedY * p.preferredDepthRatio;
    const depthDiff = (targetY - p.y) / Math.max(1, state.seabedY);
    if (Math.abs(depthDiff) > 0.12) {
      const facingRight = Math.cos(p.angle) >= 0;
      p.targetAngle = lerpAngle(
        p.targetAngle,
        depthDiff > 0 ? (facingRight ? 0.35 : Math.PI - 0.35) : facingRight ? -0.35 : -Math.PI + 0.35,
        0.3
      );
    }

    if (p.x < 48) p.targetAngle = (Math.random() - 0.5) * 0.5;
    else if (p.x > state.worldWidth - 48) p.targetAngle = Math.PI + (Math.random() - 0.5) * 0.5;
    if (p.y < 38) p.targetAngle = Math.cos(p.angle) >= 0 ? 0.45 : Math.PI - 0.45;
    else if (p.y > state.seabedY - 68) p.targetAngle = Math.cos(p.angle) >= 0 ? -0.45 : -Math.PI + 0.45;

    p.angle = lerpAngle(p.angle, p.targetAngle, Math.min(1, 0.42 * dt));

    const baseSpeed = 6.0;
    const pulseBoost = 0.78 + 0.36 * Math.max(0, Math.sin(p.phase));
    const curr = sampleCurrentAt(state, p.x, p.y);

    const targetVx = Math.cos(p.angle) * baseSpeed * pulseBoost;
    const targetVy = Math.sin(p.angle) * baseSpeed * pulseBoost;
    p.vx += (targetVx - p.vx) * Math.min(1, 1.2 * dt) + curr.fx * dt * 0.22;
    p.vy += (targetVy - p.vy) * Math.min(1, 1.2 * dt) + curr.fy * dt * 0.22;

    p.x = Math.max(24, Math.min(state.worldWidth - 24, p.x + p.vx * dt));
    p.y = Math.max(28, Math.min(state.seabedY - 56, p.y + p.vy * dt));
  }
}

function spawnRareVisitor(state: TankSimulationState, kind: RareVisitorKind): RareVisitorEntity {
  const fromLeft = Math.random() < 0.5;
  const facing: 1 | -1 = fromLeft ? 1 : -1;
  const startX = fromLeft ? -78 : state.worldWidth + 78;

  let y = state.seabedY * 0.5;
  let speed = 13;
  let targetJellyId: number | null = null;

  if (kind === 'anglerfish') {
    y = state.seabedY * (0.54 + Math.random() * 0.26);
    speed = 11 + Math.random() * 4;
  } else if (kind === 'sunfish') {
    y = state.seabedY * (0.26 + Math.random() * 0.34);
    speed = 10 + Math.random() * 3.5;
  } else if (kind === 'ray') {
    y = state.seabedY * (0.38 + Math.random() * 0.3);
    speed = 16 + Math.random() * 4;
  } else if (kind === 'tuna') {
    const avgSardineY =
      state.sardines.length > 0
        ? state.sardines.reduce((sum, s) => sum + s.y, 0) / state.sardines.length
        : state.seabedY * 0.34;
    y = Math.max(44, Math.min(state.seabedY * 0.6, avgSardineY + (Math.random() - 0.5) * 40));
    speed = 42 + Math.random() * 10;
  } else if (kind === 'turtle') {
    y = state.seabedY * (0.28 + Math.random() * 0.36);
    speed = 14 + Math.random() * 3.5;
    // ~1% chance per visit across ~10 visits/day => ~once every 10 days (equal odds including favorite)
    const willHunt = state.jellyfish.length > 0 && Math.random() < 0.01;
    if (willHunt) {
      const chosen = state.jellyfish[Math.floor(Math.random() * state.jellyfish.length)];
      targetJellyId = chosen.id;
    }
  } else {
    y = state.seabedY * (0.28 + Math.random() * 0.36);
    speed = 36;
    const candidates = state.jellyfish.filter((j) => !j.isFavorite);
    const pool = candidates.length > 0 ? candidates : state.jellyfish;
    if (pool.length > 0) {
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      targetJellyId = chosen.id;
    }
  }

  return {
    id: state.nextId++,
    kind,
    x: startX,
    y,
    vx: facing * speed,
    vy: 0,
    facing,
    angle: facing === 1 ? 0 : Math.PI,
    swimPhase: Math.random() * Math.PI * 2,
    lurePhase: Math.random() * Math.PI * 2,
    targetJellyId,
    hasEaten: false,
    speed,
  };
}

function stepRareVisitor(
  state: TankSimulationState,
  dt: number,
  callbacks: SimulationCallbacks
): { diedDelta: number } {
  let diedDelta = 0;
  state.sharkCooldownTimer = Math.max(0, state.sharkCooldownTimer - dt);
  state.turtleTimer = Math.max(0, state.turtleTimer - dt);

  if (!state.rareVisitor) {
    if (state.turtleTimer <= 0) {
      state.rareVisitor = spawnRareVisitor(state, 'turtle');
      state.turtleTimer = rollNextTurtleDelaySeconds();
      return { diedDelta };
    }

    state.rareVisitorTimer -= dt;
    if (state.rareVisitorTimer <= 0) {
      let chosenKind: RareVisitorKind;
      if (state.sharkCooldownTimer <= 0 && state.jellyfish.length >= 2 && Math.random() < 0.2) {
        chosenKind = 'shark';
        state.sharkCooldownTimer = 210 + Math.random() * 140;
      } else {
        const r = Math.random();
        chosenKind = r < 0.38 ? 'tuna' : r < 0.62 ? 'ray' : r < 0.82 ? 'anglerfish' : 'sunfish';
      }
      state.rareVisitor = spawnRareVisitor(state, chosenKind);
      state.rareVisitorTimer = 24 + Math.random() * 24;
    }
    return { diedDelta };
  }

  const v = state.rareVisitor;
  v.lurePhase += dt * 1.9;
  v.swimPhase +=
    dt *
    (v.kind === 'tuna'
      ? 9.5
      : v.kind === 'shark'
      ? 6.4
      : v.kind === 'turtle'
      ? 2.5
      : v.kind === 'ray'
      ? 2.6
      : v.kind === 'sunfish'
      ? 3.2
      : 3.8);

  if (v.kind === 'shark') {
    if (!v.hasEaten && v.targetJellyId !== null) {
      const targetIdx = state.jellyfish.findIndex((j) => j.id === v.targetJellyId);
      if (targetIdx !== -1) {
        const victim = state.jellyfish[targetIdx];
        const dx = victim.x - v.x;
        const dy = victim.y - v.y;
        const dist = Math.hypot(dx, dy);
        const targetAngle = Math.atan2(dy, dx);
        v.angle = lerpAngle(v.angle, targetAngle, Math.min(1, 2.2 * dt));
        v.facing = Math.cos(v.angle) >= 0 ? 1 : -1;
        const huntSpeed = dist < 130 ? 46 : 36;
        v.vx = Math.cos(v.angle) * huntSpeed;
        v.vy = Math.sin(v.angle) * huntSpeed;

        if (dist < 24) {
          v.hasEaten = true;
          v.targetJellyId = null;
          spawnEatBurst(state, victim.x, victim.y, '#9ad9eb', 'rgba(154, 217, 235, 0.78)', 7);
          spawnDeathMotes(state, victim.x, victim.y);
          state.jellyfish.splice(targetIdx, 1);
          diedDelta += 1;
          callbacks.onSharkAteJellyfish?.(victim.id);
        }
      } else {
        v.hasEaten = true;
        v.targetJellyId = null;
      }
    } else {
      const exitAngle = v.facing === 1 ? 0 : Math.PI;
      v.angle = lerpAngle(v.angle, exitAngle, Math.min(1, 1.4 * dt));
      v.vx = Math.cos(v.angle) * 38;
      v.vy = Math.sin(v.angle) * 20;
    }
  } else if (v.kind === 'turtle') {
    if (!v.hasEaten && v.targetJellyId !== null) {
      const targetIdx = state.jellyfish.findIndex((j) => j.id === v.targetJellyId);
      if (targetIdx !== -1) {
        const victim = state.jellyfish[targetIdx];
        const dx = victim.x - v.x;
        const dy = victim.y - v.y;
        const dist = Math.hypot(dx, dy);
        const targetAngle = Math.atan2(dy, dx);
        v.angle = lerpAngle(v.angle, targetAngle, Math.min(1, 1.8 * dt));
        v.facing = Math.cos(v.angle) >= 0 ? 1 : -1;
        const huntSpeed = dist < 120 ? 30 : 22;
        v.vx = Math.cos(v.angle) * huntSpeed;
        v.vy = Math.sin(v.angle) * huntSpeed;

        if (dist < 24) {
          v.hasEaten = true;
          v.targetJellyId = null;
          spawnEatBurst(state, victim.x, victim.y, '#78e3b8', 'rgba(120, 227, 184, 0.78)', 7);
          spawnDeathMotes(state, victim.x, victim.y);
          state.jellyfish.splice(targetIdx, 1);
          diedDelta += 1;
          callbacks.onTurtleAteJellyfish?.(victim.id);
        }
      } else {
        v.hasEaten = true;
        v.targetJellyId = null;
      }
    } else {
      const vertWave = Math.sin(state.time * 0.4 + v.lurePhase) * 2.6;
      const exitAngle = Math.atan2(vertWave, v.facing * v.speed);
      v.angle = lerpAngle(v.angle, exitAngle, Math.min(1, 1.4 * dt));
      v.vx = Math.cos(v.angle) * v.speed;
      v.vy = Math.sin(v.angle) * v.speed;
    }
  } else if (v.kind === 'tuna') {
    // Sleek pelagic tuna cruises briskly and lightly curves toward sardine school
    let targetY = v.y;
    if (state.sardines.length > 0) {
      const ahead = state.sardines.filter((s) => !s.isHooked && (v.facing === 1 ? s.x > v.x - 40 : s.x < v.x + 40));
      if (ahead.length > 0) {
        targetY = ahead.reduce((sum, s) => sum + s.y, 0) / ahead.length;
      }
    }
    const dy = Math.max(-45, Math.min(45, targetY - v.y));
    const desiredVy = dy * 0.45 + Math.sin(state.time * 0.9 + v.lurePhase) * 3.5;
    v.vx = v.facing * v.speed;
    v.vy += (desiredVy - v.vy) * Math.min(1, 1.8 * dt);
    v.angle = Math.atan2(v.vy, v.vx);
  } else {
    const vertWave =
      Math.sin(state.time * 0.45 + v.lurePhase) *
      (v.kind === 'ray' ? 3.6 : v.kind === 'sunfish' ? 2.4 : 1.6);
    v.vx = v.facing * v.speed;
    v.vy = vertWave;
    v.angle = Math.atan2(v.vy, v.vx);
  }

  v.x += v.vx * dt;
  v.y = Math.max(36, Math.min(state.seabedY - 40, v.y + v.vy * dt));

  if ((v.facing === 1 && v.x > state.worldWidth + 105) || (v.facing === -1 && v.x < -105)) {
    state.rareVisitor = null;
  }

  return { diedDelta };
}

function stepReactions(state: TankSimulationState, dt: number): void {
  for (let i = state.reactions.length - 1; i >= 0; i--) {
    const r = state.reactions[i];
    r.life -= dt;
    if (r.life <= 0) {
      state.reactions.splice(i, 1);
      continue;
    }
    r.wobblePhase += dt * 3.6;
    r.x += (r.vx + (r.kind === 'overfed' ? Math.sin(r.wobblePhase) * 10 : 0)) * dt;
    r.y += r.vy * dt;
    r.vx *= Math.pow(0.32, dt);
    if (r.kind !== 'overfed') {
      r.vy *= Math.pow(0.38, dt);
    }
    r.alpha = Math.max(0, r.life / r.maxLife);
  }
}
