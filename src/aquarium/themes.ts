import { CreaturePaletteId, GrowthStage, ResolvedTimePeriod, TimeMode } from './types';

export interface TimeTheme {
  period: ResolvedTimePeriod;
  labelJa: string;
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  lightRayColor: string;
  lightRayAlpha: number;
  seabedColor: string;
  seabedGlow: string;
  activityFactor: number; // 1.0 active day, ~0.48 deep night
  preferredDepthRatio: number; // higher = deeper in tank
}

export const TIME_THEMES: Record<ResolvedTimePeriod, TimeTheme> = {
  morning: {
    period: 'morning',
    labelJa: '朝',
    bgTop: '#06182c',
    bgMid: '#041122',
    bgBottom: '#020712',
    lightRayColor: 'rgba(130, 224, 248, 1)',
    lightRayAlpha: 0.055,
    seabedColor: '#254a66',
    seabedGlow: 'rgba(56, 242, 255, 0.12)',
    activityFactor: 0.92,
    preferredDepthRatio: 0.42,
  },
  noon: {
    period: 'noon',
    labelJa: '昼',
    bgTop: '#071d33',
    bgMid: '#051326',
    bgBottom: '#020814',
    lightRayColor: 'rgba(154, 236, 255, 1)',
    lightRayAlpha: 0.075,
    seabedColor: '#2b5878',
    seabedGlow: 'rgba(100, 245, 200, 0.14)',
    activityFactor: 1.0,
    preferredDepthRatio: 0.38,
  },
  dusk: {
    period: 'dusk',
    labelJa: '夕方',
    bgTop: '#0a1428',
    bgMid: '#050c1d',
    bgBottom: '#02050f',
    lightRayColor: 'rgba(185, 154, 255, 1)',
    lightRayAlpha: 0.04,
    seabedColor: '#2a4168',
    seabedGlow: 'rgba(185, 154, 255, 0.14)',
    activityFactor: 0.8,
    preferredDepthRatio: 0.48,
  },
  night: {
    period: 'night',
    labelJa: '深夜',
    bgTop: '#020610',
    bgMid: '#02050e',
    bgBottom: '#010309',
    lightRayColor: 'rgba(56, 160, 220, 1)',
    lightRayAlpha: 0.015,
    seabedColor: '#1b354d',
    seabedGlow: 'rgba(56, 242, 255, 0.09)',
    activityFactor: 0.46,
    preferredDepthRatio: 0.68,
  },
};

export function resolveTimePeriod(mode: TimeMode, date = new Date()): ResolvedTimePeriod {
  if (mode !== 'auto') {
    return mode;
  }
  const hour = date.getHours();
  if (hour >= 5 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 16) return 'noon';
  if (hour >= 16 && hour < 20) return 'dusk';
  return 'night';
}

export interface CreaturePalette {
  id: CreaturePaletteId;
  labelJa: string;
  primary: string;
  secondary: string;
  glow: string;
  tentacle: string;
  tentacleGlow: string;
}

export const CREATURE_PALETTES: Record<CreaturePaletteId, CreaturePalette> = {
  cyan: {
    id: 'cyan',
    labelJa: '深海シアン',
    primary: '#7ff6ff',
    secondary: '#b8fcff',
    glow: 'rgba(56, 242, 255, 0.85)',
    tentacle: '#52cde6',
    tentacleGlow: 'rgba(56, 220, 255, 0.6)',
  },
  mint: {
    id: 'mint',
    labelJa: '淡ミント',
    primary: '#7efad4',
    secondary: '#c8ffed',
    glow: 'rgba(100, 245, 200, 0.82)',
    tentacle: '#4cd4ac',
    tentacleGlow: 'rgba(80, 230, 180, 0.6)',
  },
  lavender: {
    id: 'lavender',
    labelJa: '淡ラベンダー',
    primary: '#cbb3ff',
    secondary: '#eae0ff',
    glow: 'rgba(185, 154, 255, 0.82)',
    tentacle: '#9e82eb',
    tentacleGlow: 'rgba(165, 130, 255, 0.6)',
  },
  gold: {
    id: 'gold',
    labelJa: '淡ゴールド',
    primary: '#ffe38f',
    secondary: '#fff3c4',
    glow: 'rgba(255, 216, 117, 0.82)',
    tentacle: '#e6b85c',
    tentacleGlow: 'rgba(255, 196, 80, 0.58)',
  },
};

export const GROWTH_STAGE_LABELS: Record<GrowthStage, string> = {
  0: '幼生 / Ephyra',
  1: '稚クラゲ / Juvenile',
  2: '成体 / Adult',
  3: '深海の主 / Elder',
};

export const FOOD_COLORS = [
  { color: '#7efad4', glow: 'rgba(100, 245, 200, 0.9)' },
  { color: '#ffe38f', glow: 'rgba(255, 216, 117, 0.9)' },
  { color: '#7ff6ff', glow: 'rgba(56, 242, 255, 0.9)' },
  { color: '#cbb3ff', glow: 'rgba(185, 154, 255, 0.9)' },
];
