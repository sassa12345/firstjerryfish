export type TimeMode = 'auto' | 'morning' | 'noon' | 'dusk' | 'night';

export type ResolvedTimePeriod = 'morning' | 'noon' | 'dusk' | 'night';

export type CreaturePaletteId = 'cyan' | 'mint' | 'lavender' | 'gold';

export type GrowthStage = 0 | 1 | 2 | 3;

export type TankExpansion = 0.75 | 1 | 1.6 | 2.4;

export type DeathCause = 'lifespan' | 'starvation' | 'culled' | 'stress' | 'temperature';

export type WaterTempStatus = 'optimal' | 'cold' | 'warm';

export interface TankEnvironmentState {
  waterTempC: number;
  waterTempStatus: WaterTempStatus;
  dayKey: string;
  pendingTempDeathTimes: number[];
}

export type AutoReloadMinutes = 0 | 15 | 30 | 60;

export interface AquariumSettings {
  timeMode: TimeMode;
  palette: CreaturePaletteId;
  soundEnabled: boolean;
  wakeLockEnabled: boolean;
  burnInShiftEnabled: boolean;
  autoReloadMinutes: AutoReloadMinutes;
  tankExpansion: TankExpansion;
}

export interface PersistedJellyfishSnapshot {
  id: number;
  name: string;
  isFavorite: boolean;
  isBaby: boolean;
  variant: 0 | 1 | 2;
  paletteId: CreaturePaletteId;
  stage: GrowthStage;
  growthProgress: number; // measured in equivalent days (~5 days per stage)
  fullness: number;
  vitality: number;
  ageSeconds: number;
  maxLifespanDays: number; // random 5 .. 90 days (5 days to 3 months)
  reproCooldownSeconds: number; // persisted 1.5..5.5 day breeding interval
}

export interface PersistedCorpseSnapshot {
  id: number;
  name: string;
  stage: GrowthStage;
  paletteId: CreaturePaletteId;
  xRatio: number;
  y: number;
  settled: boolean;
  tiltAngle: number;
  diedAt: number;
  ageDays: number;
  cause: DeathCause;
}

export interface PersistedState {
  version: number;
  createdAt: number;
  lastSavedAt: number;
  totalFedCount: number;
  totalBornCount: number;
  totalDiedCount: number;
  jellyfish: PersistedJellyfishSnapshot[];
  corpses: PersistedCorpseSnapshot[];
  environment: TankEnvironmentState;
  settings: AquariumSettings;
}

export interface TentacleNode {
  x: number;
  y: number;
  px: number;
  py: number;
}

export interface TentacleStrand {
  attachNx: number;
  attachNy: number;
  depthLayer: 'back' | 'front';
  segmentLen: number;
  phaseOffset: number;
  glyphs: string[];
  isOralArm: boolean;
  nodes: TentacleNode[];
}

export interface JellyfishEntity {
  id: number;
  name: string;
  isFavorite: boolean;
  isBaby: boolean;
  variant: 0 | 1 | 2;
  paletteId: CreaturePaletteId;
  stage: GrowthStage;
  growthProgress: number;
  fullness: number;
  vitality: number;
  ageSeconds: number;
  maxLifespanDays: number;
  reproCooldown: number;
  scale: number;
  zDepth: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  targetAngle: number;
  pulsePhase: number;
  pulseSpeed: number;
  swayPhase: number;
  wanderSeed: number;
  headingBias: number;
  headingTimer: number;
  pulsePauseTimer: number;
  pulseTempoJitter: number;
  preferredDepthDrift: number;
  preferredXRatio: number;
  preferredDepthRatio: number;
  tuckedTimer: number;
  tuckCount: number;
  lastTuckEpisodeAt: number;
  overfedEmitAcc: number;
  pokeHeat: number;
  lastPokeAt: number;
  tuckFactor: number;
  tentacles: TentacleStrand[];
  tentacleSyncedKey: string;
}

export interface CorpseEntity {
  id: number;
  name: string;
  stage: GrowthStage;
  paletteId: CreaturePaletteId;
  x: number;
  xRatio: number;
  y: number;
  vy: number;
  settled: boolean;
  tiltAngle: number;
  diedAt: number;
  ageDays: number;
  cause: DeathCause;
  wobblePhase: number;
}

export interface AmbientFishEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  swimPhase: number;
  preferredDepthRatio: number;
  wanderSeed: number;
  zDepth: number;
  color: string;
  glowColor: string;
  isLanternfish?: boolean;
}

export type ShrimpBehaviorState = 'forage' | 'walk' | 'swim' | 'dart';

export interface AmbientShrimpEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  state: ShrimpBehaviorState;
  stateTimer: number;
  walkPhase: number;
  antennaPhase: number;
  pitchAngle: number;
  hoverHeight: number;
  dartCooldown: number;
  dartTimer: number;
  wanderSeed: number;
  targetX: number;
}

export type PhantomDrifterKind = 'sea_angel';

export interface PhantomDrifterEntity {
  id: number;
  kind: PhantomDrifterKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  targetAngle: number;
  turnTimer: number;
  phase: number;
  shimmerOffset: number;
  scale: number;
  zDepth: number;
  preferredDepthRatio: number;
}

export type RareVisitorKind = 'anglerfish' | 'sunfish' | 'shark' | 'tuna' | 'ray' | 'turtle';

export interface RareVisitorEntity {
  id: number;
  kind: RareVisitorKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  angle: number;
  swimPhase: number;
  lurePhase: number;
  targetJellyId: number | null;
  hasEaten: boolean;
  speed: number;
}

export interface SardineEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  swimPhase: number;
  shimmerPhase: number;
  bankAngle: number;
  preferredDepthRatio: number;
  scale: number;
  zDepth: number;
  wanderSeed: number;
  isHooked?: boolean;
}

export type FishingPhase = 'lowering' | 'waiting' | 'hooked' | 'reeling';

export interface FishingLineState {
  id: number;
  x: number;
  hookX: number;
  hookY: number;
  targetDepthY: number;
  phase: FishingPhase;
  timer: number;
  lineSwayPhase: number;
  swayOffset: number;
  lureGlint: number;
  targetSardineId: number | null;
  strugglePhase: number;
  hookedFishAngle: number;
  nibbleCount: number;
}

export interface SeabedSiltParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  life: number;
  maxLife: number;
  glyph: '·' | '.';
}

export interface AmbientAnemoneEntity {
  id: number;
  xRatio: number;
  baseColor: string;
  tipColor: string;
  glowColor: string;
  arms: {
    baseOffsetX: number;
    phaseOffset: number;
    segmentLen: number;
    glyphs: string[];
    nodes: TentacleNode[];
  }[];
}

export interface SeabedVent {
  id: number;
  xRatio: number;
  widthChars: number;
  contour: string;
  phaseOffset: number;
  bubbleAcc: number;
}

export interface TubeWormCluster {
  id: number;
  xRatio: number;
  retractFactor: number;
  stalks: {
    offsetX: number;
    heightNodes: number;
    segmentLen: number;
    phaseOffset: number;
    lean: number;
    plumeGlyph: 'v' | 'Y' | 'w' | '*';
  }[];
}

export interface GardenEelCluster {
  id: number;
  xRatio: number;
  retractFactor: number;
  eels: {
    offsetX: number;
    heightNodes: number;
    segmentLen: number;
    phaseOffset: number;
    facing: 1 | -1;
    tint: string;
  }[];
}

export interface CoralFan {
  id: number;
  xRatio: number;
  height: number;
  spread: number;
  color: string;
  glowColor: string;
  phaseOffset: number;
}

export interface BiolumPlankton {
  x: number;
  y: number;
  vx: number;
  vy: number;
  glyph: '·' | '˚' | '.';
  phase: number;
  excitement: number;
  depth: number;
}

export interface DeepCurrentWisp {
  x: number;
  y: number;
  vx: number;
  length: number;
  glyph: '~' | '-';
  alpha: number;
  phase: number;
  depth: number;
}

export interface SeaweedStrand {
  id: number;
  xRatio: number;
  heightNodes: number;
  segmentLen: number;
  phaseOffset: number;
  tint: 'mint' | 'cyan';
  glyphs: string[];
}

export interface BubbleEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  glyph: 'o' | 'O' | '°' | '∘' | '◌';
  wobblePhase: number;
  wobbleAmp: number;
  alpha: number;
  scale: number;
}

export interface MarineSnowParticle {
  x: number;
  y: number;
  vy: number;
  vx: number;
  glyph: '·' | '.';
  alpha: number;
  phase: number;
  depth: number;
}

export interface FoodParticle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  glyph: '·' | '∘' | '✦' | '✧' | '*';
  color: string;
  glowColor: string;
  settled: boolean;
  settledAge: number;
  wobblePhase: number;
  nutrition: number;
}

export interface SymbolReaction {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  glyph: string;
  color: string;
  glowColor: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'eat' | 'overfed' | 'ripple' | 'birth' | 'death';
  scale: number;
  wobblePhase: number;
}

export interface CurrentImpulse {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface TankSimulationState {
  viewportWidth: number;
  viewportHeight: number;
  worldWidth: number;
  worldHeight: number;
  seabedY: number;
  cameraX: number;
  cameraY: number;
  zoom: number;
  time: number;
  jellyfish: JellyfishEntity[];
  corpses: CorpseEntity[];
  ambientFish: AmbientFishEntity[];
  ambientShrimp: AmbientShrimpEntity[];
  sardines: SardineEntity[];
  phantomDrifters: PhantomDrifterEntity[];
  rareVisitor: RareVisitorEntity | null;
  rareVisitorTimer: number;
  turtleTimer: number;
  sharkCooldownTimer: number;
  fishingEvent: FishingLineState | null;
  fishingTimer: number;
  focusedJellyfishId: number | null;
  ambientAnemones: AmbientAnemoneEntity[];
  seabedVents: SeabedVent[];
  tubeWorms: TubeWormCluster[];
  gardenEels: GardenEelCluster[];
  coralFans: CoralFan[];
  seabedSilt: SeabedSiltParticle[];
  biolumPlankton: BiolumPlankton[];
  currentWisps: DeepCurrentWisp[];
  seaweed: SeaweedStrand[];
  bubbles: BubbleEntity[];
  marineSnow: MarineSnowParticle[];
  foods: FoodParticle[];
  reactions: SymbolReaction[];
  currents: CurrentImpulse[];
  nextId: number;
  ambientBubbleTimer: number;
  ambientSnowInitialized: boolean;
  lastExpansionSynced: TankExpansion;
}
