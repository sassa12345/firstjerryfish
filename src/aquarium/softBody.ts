import { JELLYFISH_STAGE_DESIGNS, JellyfishDesign } from './art';
import { JellyfishEntity } from './types';

export function getJellyfishDesign(j: JellyfishEntity): JellyfishDesign {
  return JELLYFISH_STAGE_DESIGNS[j.stage];
}

export function computeJellyfishTilt(j: JellyfishEntity): number {
  const rawTilt = j.angle + Math.PI / 2;
  const wrapped = Math.atan2(Math.sin(rawTilt), Math.cos(rawTilt));
  return Math.max(-0.46, Math.min(0.46, wrapped * 0.5));
}

/**
 * Rich multi-phase bell morphing curve:
 * - Contraction jet (0.04..0.28): narrow tall bullet (+1.0)
 * - Saucer bloom (0.28..0.60): wide flat umbrella (-0.95)
 * - Relaxed glide (0.60..1.0): gentle tulip settle
 */
export function evaluateBellMorph(pulsePhase: number, ny: number): {
  stretchX: number;
  stretchY: number;
  rimCurl: number;
} {
  const localPhase = (pulsePhase - ny * 0.13 + 1) % 1;

  let c = 0; // +1 = tall narrow squeeze, -1 = wide flat saucer flare
  if (localPhase >= 0.04 && localPhase <= 0.28) {
    const p = (localPhase - 0.04) / 0.24;
    c = Math.sin(p * Math.PI);
  } else if (localPhase > 0.28 && localPhase <= 0.62) {
    const p = (localPhase - 0.28) / 0.34;
    c = -0.92 * Math.sin(p * Math.PI);
  } else {
    const p = localPhase > 0.62 ? (localPhase - 0.62) / 0.38 : (localPhase + 0.38) / 0.38;
    c = 0.14 * Math.sin(p * Math.PI);
  }

  // Rim flexes horizontally far more than apex, while vertical stretch peaks at mid/upper dome
  const rimWeight = 0.24 + 0.76 * Math.pow(ny, 1.25);
  const stretchX = 1 - c * 0.24 * rimWeight;
  const stretchY = 1 + c * 0.34 * (0.55 + 0.45 * (1 - ny * 0.4));
  const rimCurl = -c * 1.5 * Math.pow(ny, 2);

  return { stretchX, stretchY, rimCurl };
}

export function getEffectiveJellyfishScale(j: JellyfishEntity): number {
  const depthScale = 0.72 + j.zDepth * 0.28;
  const roleScale = j.isBaby ? 0.76 : j.isFavorite ? 1.0 : 0.86;
  const tuckScale = 1 - j.tuckFactor * 0.26;
  return j.scale * depthScale * roleScale * tuckScale;
}

export function transformBellPoint(
  j: JellyfishEntity,
  design: JellyfishDesign,
  nx: number,
  ny: number,
  time: number,
  depthLayer: 'back' | 'core' | 'front' = 'front',
  includeTremble = true
): { x: number; y: number } {
  const rx = nx * (design.bellWidth * 0.5);
  const ry = (ny - 0.5) * design.bellHeight;

  const { stretchX, stretchY, rimCurl } = evaluateBellMorph(j.pulsePhase, ny);

  // When tucked/shrunk, bell pulls inward & rounds into a closed bud
  const tuckPinchX = 1 - j.tuckFactor * 0.24 * (0.35 + 0.65 * ny);
  const tuckPinchY = 1 - j.tuckFactor * 0.16;

  let dx = rx * stretchX * tuckPinchX;
  let dy = ry * stretchY * tuckPinchY + rimCurl;

  // 3D dome curvature foreshortening
  const radialCurve = Math.sqrt(Math.max(0, 1 - nx * nx * 0.85));
  if (depthLayer === 'back') {
    dy -= radialCurve * 1.8 * ny;
  } else if (depthLayer === 'front' && ny > 0.65) {
    dy += radialCurve * 1.1;
  }

  // Slow organic gelatinous ripple (slower underwater feel)
  dx += Math.sin(j.swayPhase * 0.42 + nx * 2.0 - ny * 2.4) * (0.24 + ny * 0.65);
  dy += Math.cos(j.swayPhase * 0.35 + nx * 1.7) * (0.12 + ny * 0.3);

  // Soft trailing lag on lateral drift
  const lateralLag = Math.max(-4.5, Math.min(4.5, -j.vx * 0.11)) * Math.pow(ny, 1.4);
  dx += lateralLag;

  // Subtle tremble only right after overfeeding/startle (excluded from tentacle anchors to prevent whip)
  let trembleX = 0;
  let trembleY = 0;
  if (includeTremble && j.tuckedTimer > 4.2) {
    const strength = Math.min(1, (j.tuckedTimer - 4.2) / 2.0);
    trembleX = Math.sin(time * 28 + ny * 4) * 0.75 * strength;
    trembleY = Math.cos(time * 24 + nx * 3) * 0.52 * strength;
  }

  const tilt = computeJellyfishTilt(j);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const effScale = getEffectiveJellyfishScale(j);
  const sx = dx * effScale;
  const sy = dy * effScale;

  return {
    x: j.x + trembleX + sx * cosT - sy * sinT,
    y: j.y + trembleY + sx * sinT + sy * cosT,
  };
}
