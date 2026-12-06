export type TimeMode = 'auto' | 'morning' | 'noon' | 'dusk' | 'night';

export type ResolvedTimePeriod = 'morning' | 'noon' | 'dusk' | 'night';

export type CreaturePaletteId = 'cyan' | 'mint' | 'lavender' | 'gold';

export type GrowthStage = 0 | 1 | 2 | 3;

export type TankExpansion = 1 | 1.6 | 2.4;

export type DeathCause = 'lifespan' | 'starvation' | 'culled' | 'stress';

export interface AquariumSettings {
  timeMode: TimeMode;
  palette: CreaturePaletteId;
  soundEnabled: boolean;
  wakeLockEnabled: boolean;
  burnInShiftEnabled: boolean;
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
}

export interface AmbientShrimpEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  walkPhase: number;
  dartCooldown: number;
  dartTimer: number;
  wanderSeed: number;
  targetX: number;
}

export type RareVisitorKind = 'anglerfish' | 'sunfish' | 'shark';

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
  rareVisitor: RareVisitorEntity | null;
  rareVisitorTimer: number;
  sharkCooldownTimer: number;
  ambientAnemones: AmbientAnemoneEntity[];
  seabedVents: SeabedVent[];
  tubeWorms: TubeWormCluster[];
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
