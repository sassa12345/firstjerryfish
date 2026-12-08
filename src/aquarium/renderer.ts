import { JELLYFISH_STAGE_DESIGNS } from './art';
import { sampleCurrentAt } from './simulation';
import {
  computeJellyfishTilt,
  evaluateBellMorph,
  getEffectiveJellyfishScale,
  getJellyfishDesign,
  transformBellPoint,
} from './softBody';
import { OffscreenSprite, SpriteCache } from './sprites';
import { CREATURE_PALETTES, TIME_THEMES, resolveTimePeriod } from './themes';
import {
  AmbientAnemoneEntity,
  AmbientFishEntity,
  AmbientShrimpEntity,
  CoralFan,
  CorpseEntity,
  FishingLineState,
  GardenEelCluster,
  JellyfishEntity,
  PersistedState,
  PhantomDrifterEntity,
  RareVisitorEntity,
  SardineEntity,
  SeabedVent,
  TankSimulationState,
  TentacleStrand,
  TubeWormCluster,
} from './types';

const SEABED_PATTERN = '_.-~^~-._.,-~^~-._';
const DISTANT_RIDGE_PATTERN = '..._,-~^~-,_.._,-~-,_...';
const VISIBLE_JELLY_SCRATCH: JellyfishEntity[] = [];

function drawSpriteCentered(
  ctx: CanvasRenderingContext2D,
  sp: OffscreenSprite,
  x: number,
  y: number,
  scaleX = 1,
  scaleY = 1
): void {
  const w = sp.logicalWidth * scaleX;
  const h = sp.logicalHeight * scaleY;
  ctx.drawImage(sp.canvas, sp.sx, sp.sy, sp.sw, sp.sh, x - w * 0.5, y - h * 0.5, w, h);
}

function drawSpriteTransformed(
  ctx: CanvasRenderingContext2D,
  base: DOMMatrix,
  sp: OffscreenSprite,
  x: number,
  y: number,
  angle: number,
  sx: number,
  sy: number
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const r00 = cos * sx;
  const r10 = sin * sx;
  const r01 = -sin * sy;
  const r11 = cos * sy;
  ctx.setTransform(
    base.a * r00 + base.c * r10,
    base.b * r00 + base.d * r10,
    base.a * r01 + base.c * r11,
    base.b * r01 + base.d * r11,
    base.a * x + base.c * y + base.e,
    base.b * x + base.d * y + base.f
  );
  ctx.drawImage(
    sp.canvas,
    sp.sx,
    sp.sy,
    sp.sw,
    sp.sh,
    -sp.logicalWidth * 0.5,
    -sp.logicalHeight * 0.5,
    sp.logicalWidth,
    sp.logicalHeight
  );
}

export function renderAquarium(
  ctx: CanvasRenderingContext2D,
  sim: TankSimulationState,
  persisted: PersistedState,
  sprites: SpriteCache,
  pixelShift: { x: number; y: number }
): void {
  const { viewportWidth, viewportHeight, worldWidth, worldHeight, seabedY, time } = sim;
  const period = resolveTimePeriod(persisted.settings.timeMode);
  const theme = TIME_THEMES[period];

  const scaledW = worldWidth * sim.zoom;
  const scaledH = worldHeight * sim.zoom;
  const isFramedView = scaledW < viewportWidth - 4 || scaledH < viewportHeight - 4;

  // 1. Deep-sea gradient backdrop (cached vertical 1D strip, zero gradient allocations per frame)
  if (isFramedView) {
    ctx.fillStyle = '#01030a';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
  } else {
    const bgStrip = sprites.getBackgroundStrip(period, theme);
    ctx.drawImage(bgStrip, 0, 0, 2, 256, 0, 0, viewportWidth, viewportHeight);
  }

  // 2. Camera zoom/pan + burn-in shift
  ctx.save();
  ctx.translate(viewportWidth * 0.5 + pixelShift.x, viewportHeight * 0.5 + pixelShift.y);
  ctx.scale(sim.zoom, sim.zoom);
  ctx.translate(-sim.cameraX, -sim.cameraY);

  if (isFramedView) {
    ctx.save();
    const bgStrip = sprites.getBackgroundStrip(period, theme);
    ctx.drawImage(bgStrip, 0, 0, 2, 256, 0, 0, worldWidth, worldHeight);
    ctx.beginPath();
    ctx.rect(0, 0, worldWidth, worldHeight);
    ctx.clip();
  }

  // Visible world bounds for frustum culling
  const halfViewW = (viewportWidth * 0.5) / sim.zoom;
  const halfViewH = (viewportHeight * 0.5) / sim.zoom;
  const viewMinX = sim.cameraX - halfViewW - 80;
  const viewMaxX = sim.cameraX + halfViewW + 80;
  const viewMinY = sim.cameraY - halfViewH - 80;
  const viewMaxY = sim.cameraY + halfViewH + 80;

  const worldBaseMatrix = ctx.getTransform();

  // 3. Pelagic light shafts & drifting abyssal bioluminescent mist
  if (theme.lightRayAlpha > 0.01) {
    const rayCount = Math.max(3, Math.round(3 * sim.lastExpansionSynced));
    const rayGrad = sprites.getLightRayGradient(ctx, period, theme.lightRayColor, worldHeight);
    ctx.fillStyle = rayGrad;
    for (let i = 0; i < rayCount; i++) {
      const rayX =
        worldWidth * ((i + 0.5) / rayCount) + Math.sin(time * 0.09 + i * 1.7) * 26;
      const rayW = 70 + (i % 3) * 24;
      if (rayX + rayW * 1.6 < viewMinX || rayX - rayW * 0.4 > viewMaxX) continue;
      ctx.globalAlpha = theme.lightRayAlpha * (0.75 + 0.25 * Math.sin(time * 0.22 + i));
      ctx.setTransform(
        worldBaseMatrix.a,
        worldBaseMatrix.b,
        worldBaseMatrix.c,
        worldBaseMatrix.d,
        worldBaseMatrix.a * rayX + worldBaseMatrix.e,
        worldBaseMatrix.b * rayX + worldBaseMatrix.f
      );
      ctx.beginPath();
      ctx.moveTo(-rayW * 0.4, 0);
      ctx.lineTo(rayW * 0.4, 0);
      ctx.lineTo(rayW * 1.6, worldHeight * 0.75);
      ctx.lineTo(-rayW * 0.3, worldHeight * 0.75);
      ctx.closePath();
      ctx.fill();
    }
    ctx.setTransform(worldBaseMatrix);
    ctx.globalAlpha = 1;
  }

  // Soft abyssal bioluminescent haze patches drifting calmly in the deep (pre-baked radial sprites)
  const tempStatus = persisted.environment?.waterTempStatus ?? 'optimal';
  const veilCount = Math.max(2, Math.round(2 * sim.lastExpansionSynced));
  const vr = Math.min(worldWidth, worldHeight) * 0.28;
  for (let i = 0; i < veilCount; i++) {
    const vx =
      worldWidth * (0.22 + ((i * 0.39) % 0.56)) + Math.sin(time * 0.025 + i * 2.1) * 44;
    const vy =
      seabedY * (0.3 + ((i * 0.27) % 0.42)) + Math.cos(time * 0.019 + i * 1.6) * 24;
    if (vx + vr < viewMinX || vx - vr > viewMaxX || vy + vr < viewMinY || vy - vr > viewMaxY) {
      continue;
    }
    const veilColor =
      tempStatus === 'cold'
        ? i % 2 === 0
          ? 'rgba(76, 174, 255, 0.048)'
          : 'rgba(116, 212, 255, 0.04)'
        : tempStatus === 'warm'
        ? i % 2 === 0
          ? 'rgba(255, 154, 98, 0.044)'
          : 'rgba(245, 128, 118, 0.036)'
        : i % 2 === 0
        ? 'rgba(66, 212, 232, 0.036)'
        : 'rgba(148, 132, 245, 0.034)';
    const veilAura = sprites.getRadialAura(
      `veil:${tempStatus}:${i % 2}`,
      [
        [0, veilColor],
        [1, 'rgba(0, 0, 0, 0)'],
      ],
      128
    );
    ctx.drawImage(
      veilAura.canvas,
      veilAura.sx,
      veilAura.sy,
      veilAura.sw,
      veilAura.sh,
      vx - vr,
      vy - vr,
      vr * 2,
      vr * 2
    );
  }

  // 4. Parallax marine snow & deep pelagic current wisps (atlas-drawn, culled)
  for (let i = 0; i < sim.marineSnow.length; i++) {
    const m = sim.marineSnow[i];
    if (m.x < viewMinX || m.x > viewMaxX || m.y < viewMinY || m.y > viewMaxY) continue;
    const sp = sprites.getGlyph(m.glyph, '#9fd8f5', 'rgba(0,0,0,0)', m.depth > 0.75 ? 9.5 : 7.5, 0);
    ctx.globalAlpha = m.alpha;
    drawSpriteCentered(ctx, sp, m.x, m.y);
  }

  for (let i = 0; i < sim.currentWisps.length; i++) {
    const w = sim.currentWisps[i];
    if (w.x < viewMinX - 30 || w.x > viewMaxX + 30 || w.y < viewMinY || w.y > viewMaxY) continue;
    const sp = sprites.getGlyph(w.glyph, '#5eb8d9', 'rgba(0,0,0,0)', 8.5, 0);
    ctx.globalAlpha = w.alpha;
    const spacing = 5.0;
    const startX = w.x - ((w.length - 1) * spacing) * 0.5;
    for (let c = 0; c < w.length; c++) {
      drawSpriteCentered(ctx, sp, startX + c * spacing, w.y);
    }
  }

  // 4b. Sparse reactive deep-sea bioluminescent micro-plankton (pre-baked glow, zero live shadowBlur)
  for (let i = 0; i < sim.biolumPlankton.length; i++) {
    const p = sim.biolumPlankton[i];
    if (p.x < viewMinX || p.x > viewMaxX || p.y < viewMinY || p.y > viewMaxY) continue;
    const pulse = 0.08 + 0.06 * Math.sin(time * 1.4 + p.phase) + p.excitement * 0.42;
    ctx.globalAlpha = Math.min(0.65, pulse * p.depth);
    const excited = p.excitement > 0.2;
    const sp = sprites.getGlyph(
      p.glyph,
      p.excitement > 0.25 ? '#96ffee' : '#4cc9cf',
      'rgba(110, 248, 232, 0.7)',
      excited ? 9.5 : 8,
      p.excitement > 0.15 ? 7 : 0
    );
    drawSpriteCentered(ctx, sp, p.x, p.y);
  }
  ctx.globalAlpha = 1;

  // Subtle pelagic surface meniscus shimmer (only when top of tank is in view)
  if (viewMinY <= 24) {
    ctx.strokeStyle = 'rgba(130, 218, 250, 0.09)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.beginPath();
    const startX = Math.max(0, Math.floor(Math.max(0, viewMinX) / 28) * 28);
    const endX = Math.min(worldWidth, Math.ceil(Math.min(worldWidth, viewMaxX) / 28) * 28);
    for (let x = startX; x <= endX; x += 28) {
      const wy = 9 + Math.sin(time * 0.9 + x * 0.025) * 1.4;
      if (x === startX) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  const seabedVisible = seabedY + 60 >= viewMinY && seabedY - 120 <= viewMaxY;

  if (seabedVisible) {
    // 5. Cached seabed strip (replaces per-frame gradient, measureText, and live shadowBlur fillText)
    const seabedStrip = sprites.getSeabedStrip(
      period,
      worldWidth,
      theme.seabedColor,
      theme.seabedGlow,
      DISTANT_RIDGE_PATTERN,
      SEABED_PATTERN
    );
    ctx.drawImage(
      seabedStrip.canvas,
      -24,
      seabedY - 22,
      seabedStrip.width,
      seabedStrip.height
    );

    // 5b. Seabed cold-seep fissures
    for (const vent of sim.seabedVents) {
      const vx = vent.xRatio * worldWidth;
      if (vx < viewMinX || vx > viewMaxX) continue;
      renderSeabedVent(ctx, vent, vx, seabedY, time, sprites);
    }

    // 5c. Disturbed benthic seabed silt specks
    if (sim.seabedSilt.length > 0) {
      for (const silt of sim.seabedSilt) {
        if (silt.x < viewMinX || silt.x > viewMaxX) continue;
        const sp = sprites.getGlyph(silt.glyph, '#89b4cf', 'rgba(0,0,0,0)', 7.5, 0);
        ctx.globalAlpha = silt.alpha;
        drawSpriteCentered(ctx, sp, silt.x, silt.y);
      }
      ctx.globalAlpha = 1;
    }

    // 5d. Delicate deep-sea sea fans (gorgonians)
    for (const fan of sim.coralFans) {
      const bx = fan.xRatio * worldWidth;
      if (bx < viewMinX || bx > viewMaxX) continue;
      renderCoralFan(ctx, fan, bx, seabedY, time);
    }

    // 6. Swaying AA seaweed (sample current once per strand instead of every node)
    for (const strand of sim.seaweed) {
      const baseX = strand.xRatio * worldWidth;
      if (baseX < viewMinX || baseX > viewMaxX) continue;
      const baseY = seabedY + 2;
      const color = strand.tint === 'mint' ? '#43c59e' : '#35a9c9';
      const tipColor = '#9effe0';
      const glow = strand.tint === 'mint' ? 'rgba(67, 197, 158, 0.5)' : 'rgba(53, 169, 201, 0.5)';
      const midY = baseY - strand.glyphs.length * strand.segmentLen * 0.55;
      const curr = sampleCurrentAt(sim, baseX, midY);

      for (let k = 0; k < strand.glyphs.length; k++) {
        const t = k / Math.max(1, strand.glyphs.length - 1);
        const y = baseY - k * strand.segmentLen;
        const sway =
          (Math.sin(time * 0.9 + strand.phaseOffset + t * 2.8) * 5.8 + curr.fx * 0.14) *
          Math.pow(t, 1.45);
        const isTip = k === strand.glyphs.length - 1;
        const glyphSprite = sprites.getGlyph(
          strand.glyphs[k],
          isTip ? tipColor : color,
          glow,
          9.0,
          5.5
        );
        drawSpriteCentered(ctx, glyphSprite, baseX + sway, y);
      }
    }

    // 6b. Deep-sea tube worm clusters near cold-seep vents
    for (const cluster of sim.tubeWorms) {
      const baseX = cluster.xRatio * worldWidth;
      if (baseX < viewMinX || baseX > viewMaxX) continue;
      renderTubeWormCluster(ctx, sim, cluster, baseX, seabedY, time, sprites);
    }

    // 6c. Swaying garden eel colonies peeking from sandy burrows
    for (const cluster of sim.gardenEels) {
      const baseX = cluster.xRatio * worldWidth;
      if (baseX < viewMinX || baseX > viewMaxX) continue;
      renderGardenEelCluster(ctx, sim, cluster, baseX, seabedY, time, sprites);
    }

    // 7. Ambient seabed sea anemones (non-breeding)
    for (const anem of sim.ambientAnemones) {
      const baseX = anem.xRatio * worldWidth;
      if (baseX < viewMinX || baseX > viewMaxX) continue;
      renderAmbientAnemone(ctx, worldBaseMatrix, anem, sprites);
    }
  }

  // 7b. Fallen jellyfish corpses resting on seabed
  for (const c of sim.corpses) {
    if (c.x < viewMinX || c.x > viewMaxX || c.y < viewMinY || c.y > viewMaxY) continue;
    renderCorpse(ctx, worldBaseMatrix, c, sprites);
  }

  // 8. Rising AA bubbles
  for (const b of sim.bubbles) {
    if (b.x < viewMinX || b.x > viewMaxX || b.y < viewMinY || b.y > viewMaxY) continue;
    const sprite = sprites.getBubble(b.glyph);
    ctx.globalAlpha = b.alpha;
    drawSpriteCentered(ctx, sprite, b.x, b.y, b.scale, b.scale);
  }
  ctx.globalAlpha = 1;

  const hasFocus =
    sim.focusedJellyfishId !== null &&
    sim.jellyfish.some((j) => j.id === sim.focusedJellyfishId);

  // 9. Non-breeding articulated deep-sea fauna & schooling fish
  const faunaAlpha = hasFocus ? 0.55 : 1;

  for (const s of sim.ambientShrimp) {
    if (s.x < viewMinX || s.x > viewMaxX || s.y < viewMinY || s.y > viewMaxY) continue;
    renderAmbientShrimp(ctx, worldBaseMatrix, s, sprites, faunaAlpha);
  }

  for (const f of sim.ambientFish) {
    if (f.x < viewMinX || f.x > viewMaxX || f.y < viewMinY || f.y > viewMaxY) continue;
    renderAmbientFish(ctx, worldBaseMatrix, f, sprites, faunaAlpha);
  }

  for (const sd of sim.sardines) {
    if (sd.x < viewMinX || sd.x > viewMaxX || sd.y < viewMinY || sd.y > viewMaxY) continue;
    renderSardine(ctx, worldBaseMatrix, sd, sprites, faunaAlpha);
  }

  for (const p of sim.phantomDrifters) {
    if (p.x < viewMinX || p.x > viewMaxX || p.y < viewMinY || p.y > viewMaxY) continue;
    renderPhantomDrifter(ctx, worldBaseMatrix, p, sprites, faunaAlpha);
  }

  if (sim.rareVisitor) {
    const rv = sim.rareVisitor;
    if (rv.x >= viewMinX - 40 && rv.x <= viewMaxX + 40 && rv.y >= viewMinY - 40 && rv.y <= viewMaxY + 40) {
      renderRareVisitor(ctx, worldBaseMatrix, rv, sprites, faunaAlpha);
    }
  }

  if (sim.fishingEvent) {
    const fe = sim.fishingEvent;
    if (fe.hookX >= viewMinX - 40 && fe.hookX <= viewMaxX + 40) {
      renderFishingEvent(ctx, fe, sim.zoom, sprites, faunaAlpha);
    }
  }

  // 10. Sinking plankton food motes (pre-baked glow via SpriteCache)
  for (const f of sim.foods) {
    if (f.x < viewMinX || f.x > viewMaxX || f.y < viewMinY || f.y > viewMaxY) continue;
    const fadeOut = f.settled ? Math.max(0, 1 - f.settledAge / 9) : 1;
    const pulse = f.settled ? (0.5 + 0.2 * Math.sin(time * 3 + f.wobblePhase)) * fadeOut : 0.95;
    const sp = sprites.getGlyph(f.glyph, f.color, f.glowColor, 10.5, 8);
    ctx.globalAlpha = pulse;
    drawSpriteCentered(ctx, sp, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  // 11. Depth-sorted visible bred jellyfish (reusable scratch array, zero GC)
  VISIBLE_JELLY_SCRATCH.length = 0;
  for (let i = 0; i < sim.jellyfish.length; i++) {
    const j = sim.jellyfish[i];
    if (j.x < viewMinX - 50 || j.x > viewMaxX + 50 || j.y < viewMinY - 40 || j.y > viewMaxY + 110) {
      continue;
    }
    VISIBLE_JELLY_SCRATCH.push(j);
  }
  if (VISIBLE_JELLY_SCRATCH.length > 1) {
    VISIBLE_JELLY_SCRATCH.sort((a, b) => a.zDepth - b.zDepth);
  }

  for (let i = 0; i < VISIBLE_JELLY_SCRATCH.length; i++) {
    const j = VISIBLE_JELLY_SCRATCH[i];
    const isFocused = hasFocus && j.id === sim.focusedJellyfishId;
    const vitalityDim = 0.45 + 0.55 * (j.vitality / 100);
    let depthAlpha = (0.65 + j.zDepth * 0.35) * vitalityDim;
    if (hasFocus) {
      depthAlpha = isFocused ? 1.0 : depthAlpha * 0.3;
    }
    if (isFocused) {
      const ringRadius = j.isBaby ? 24 : 34 + j.stage * 3;
      const focusHalo = sprites.getRadialAura(
        'focus_halo',
        [
          [0, 'rgba(127, 246, 255, 0.08)'],
          [1, 'rgba(0, 0, 0, 0)'],
        ],
        96
      );
      const haloD = ringRadius * 2.9;
      ctx.globalAlpha = 1;
      ctx.drawImage(
        focusHalo.canvas,
        focusHalo.sx,
        focusHalo.sy,
        focusHalo.sw,
        focusHalo.sh,
        j.x - haloD * 0.5,
        j.y + 4 - haloD * 0.5,
        haloD,
        haloD
      );
      ctx.save();
      ctx.strokeStyle = 'rgba(127, 246, 255, 0.16)';
      ctx.lineWidth = 0.85 / sim.zoom;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(j.x, j.y + 4, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    renderVolumetricJellyfish(ctx, worldBaseMatrix, j, sim.time, sprites, depthAlpha);
  }

  // 12. Symbol reactions (pre-baked glow via SpriteCache)
  for (const r of sim.reactions) {
    if (r.x < viewMinX || r.x > viewMaxX || r.y < viewMinY || r.y > viewMaxY) continue;
    const sp = sprites.getGlyph(r.glyph, r.color, r.glowColor, 11, 8);
    ctx.globalAlpha = r.alpha;
    drawSpriteCentered(ctx, sp, r.x, r.y, r.scale, r.scale);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(worldBaseMatrix);

  if (isFramedView) {
    ctx.restore();
    ctx.save();
    ctx.strokeStyle =
      scaledW < viewportWidth - 4 ? 'rgba(86, 218, 255, 0.22)' : 'rgba(56, 242, 255, 0.12)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
    ctx.restore();
  } else if (scaledW > viewportWidth + 10 || scaledH > viewportHeight + 10) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.08)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
    ctx.restore();
  }

  ctx.restore();
}

function renderSeabedVent(
  ctx: CanvasRenderingContext2D,
  vent: SeabedVent,
  vx: number,
  seabedY: number,
  time: number,
  sprites: SpriteCache
): void {
  const vy = seabedY + 1;
  const shimmer = 0.12 + 0.08 * Math.sin(time * 1.1 + vent.phaseOffset);

  const ventAura = sprites.getRadialAura(
    'seabed_vent',
    [
      [0, 'rgba(92, 198, 214, 1)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ],
    64
  );
  ctx.globalAlpha = shimmer;
  ctx.drawImage(ventAura.canvas, ventAura.sx, ventAura.sy, ventAura.sw, ventAura.sh, vx - 24, vy - 26, 48, 48);

  const sp = sprites.getGlyph(vent.contour, '#487494', 'rgba(72, 130, 170, 0.35)', 9.5, 4);
  ctx.globalAlpha = 0.68;
  drawSpriteCentered(ctx, sp, vx, vy + 2);
  ctx.globalAlpha = 1;
}

function renderTubeWormCluster(
  ctx: CanvasRenderingContext2D,
  sim: TankSimulationState,
  cluster: TubeWormCluster,
  baseX: number,
  seabedY: number,
  time: number,
  sprites: SpriteCache
): void {
  const retractScale = 1 - cluster.retractFactor * 0.42;

  for (const stalk of cluster.stalks) {
    const rootX = baseX + stalk.offsetX;
    const curr = sampleCurrentAt(sim, rootX, seabedY - 10);
    for (let k = 1; k <= stalk.heightNodes; k++) {
      const t = k / stalk.heightNodes;
      const sway =
        stalk.lean * t +
        (Math.sin(time * 0.75 + stalk.phaseOffset + t * 1.6) * 2.6 + curr.fx * 0.07) * t * t;
      const x = rootX + sway;
      const y = seabedY + 2 - k * stalk.segmentLen * retractScale;
      const isPlume = k === stalk.heightNodes;
      const char = isPlume ? stalk.plumeGlyph : k % 2 === 0 ? ':' : '|';
      const color = isPlume ? '#d47c7e' : '#8598a6';
      const glow = isPlume ? 'rgba(212, 124, 126, 0.45)' : 'rgba(133, 152, 166, 0.25)';

      const glyphSprite = sprites.getGlyph(char, color, glow, 7.5, isPlume ? 4.5 : 2.0);
      ctx.globalAlpha = isPlume ? (cluster.retractFactor > 0.3 ? 0.58 : 0.86) : 0.62;
      drawSpriteCentered(ctx, glyphSprite, x, y);
    }
  }
  ctx.globalAlpha = 1;
}

function renderCoralFan(
  ctx: CanvasRenderingContext2D,
  fan: CoralFan,
  bx: number,
  seabedY: number,
  time: number
): void {
  const by = seabedY + 2;
  const sway = Math.sin(time * 0.55 + fan.phaseOffset) * 2.6;

  ctx.save();
  ctx.strokeStyle = fan.color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.48;

  const branches = [-0.85, -0.45, 0, 0.45, 0.85];
  for (let i = 0; i < branches.length; i++) {
    const b = branches[i];
    const tipX = bx + b * fan.spread + sway * (0.7 + Math.abs(b) * 0.3);
    const tipY = by - fan.height * (1 - Math.abs(b) * 0.22);
    const midX = bx + b * fan.spread * 0.48 + sway * 0.4;
    const midY = by - fan.height * 0.5;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();

    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(midX, midY);
    ctx.lineTo(midX + b * 4.5 + sway * 0.3, midY - 5);
    ctx.stroke();
  }
  ctx.restore();
}

function renderGardenEelCluster(
  ctx: CanvasRenderingContext2D,
  sim: TankSimulationState,
  cluster: GardenEelCluster,
  baseX: number,
  seabedY: number,
  time: number,
  sprites: SpriteCache
): void {
  const emerge = Math.max(0.14, 1 - cluster.retractFactor * 0.86);
  const rimSp = sprites.getGlyph('._.', '#4f7a96', 'rgba(0,0,0,0)', 7, 0);

  for (const eel of cluster.eels) {
    const rootX = baseX + eel.offsetX;
    const curr = sampleCurrentAt(sim, rootX, seabedY - 12);

    ctx.globalAlpha = 0.45;
    drawSpriteCentered(ctx, rimSp, rootX, seabedY + 3);

    const visibleNodes = Math.max(1, Math.round(eel.heightNodes * emerge));
    for (let k = 1; k <= visibleNodes; k++) {
      const t = k / Math.max(1, eel.heightNodes);
      const sway =
        (Math.sin(time * 1.15 + eel.phaseOffset + t * 1.8) * 3.1 + curr.fx * 0.08) *
        t *
        emerge;
      const x = rootX + sway + eel.facing * t * 1.6;
      const y = seabedY + 2 - k * eel.segmentLen * emerge;
      const isHead = k === visibleNodes;
      const char = isHead ? '°' : sway > 0.6 ? ')' : sway < -0.6 ? '(' : '|';
      const color = isHead ? '#e8f9ff' : eel.tint;
      const glow = isHead ? 'rgba(182, 240, 255, 0.55)' : 'rgba(140, 200, 224, 0.28)';

      const glyphSprite = sprites.getGlyph(char, color, glow, 7.2, isHead ? 5.0 : 2.2);
      ctx.globalAlpha = isHead ? 0.9 : 0.72;
      drawSpriteCentered(ctx, glyphSprite, x, y);
    }
  }
  ctx.globalAlpha = 1;
}

function renderAmbientAnemone(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  anem: AmbientAnemoneEntity,
  sprites: SpriteCache
): void {
  for (const arm of anem.arms) {
    const nodes = arm.nodes;
    for (let k = 1; k < nodes.length; k++) {
      const prev = nodes[k - 1];
      const curr = nodes[k];
      const angle = Math.atan2(curr.y - prev.y, curr.x - prev.x) + Math.PI / 2;
      const char = arm.glyphs[k - 1] ?? '·';
      const isTip = k === nodes.length - 1;
      const glyphSprite = sprites.getGlyph(
        char,
        isTip ? anem.tipColor : anem.baseColor,
        anem.glowColor,
        7.5,
        5
      );
      ctx.globalAlpha = isTip ? 0.9 : 0.72;
      drawSpriteTransformed(ctx, worldBase, glyphSprite, curr.x, curr.y, angle, 1, 1);
    }
  }
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderAmbientFish(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  f: AmbientFishEntity,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  const facingRight = Math.cos(f.angle) >= 0;
  const segments = facingRight
    ? [
        { char: '>', s: 8.5, amp: 0.0, lag: 0.0, bright: false },
        { char: '°', s: 4.5, amp: 0.35, lag: 0.5, bright: true },
        { char: '(', s: 0.5, amp: 0.9, lag: 1.1, bright: false },
        { char: '=', s: -3.5, amp: 1.6, lag: 1.8, bright: false },
        { char: '>', s: -7.8, amp: 2.6, lag: 2.6, bright: false },
      ]
    : [
        { char: '<', s: 8.5, amp: 0.0, lag: 0.0, bright: false },
        { char: '°', s: 4.5, amp: 0.35, lag: 0.5, bright: true },
        { char: ')', s: 0.5, amp: 0.9, lag: 1.1, bright: false },
        { char: '=', s: -3.5, amp: 1.6, lag: 1.8, bright: false },
        { char: '<', s: -7.8, amp: 2.6, lag: 2.6, bright: false },
      ];

  const fwdX = Math.cos(f.angle);
  const fwdY = Math.sin(f.angle);
  const perpX = -fwdY;
  const perpY = fwdX;
  const depthAlpha = (0.55 + f.zDepth * 0.32) * faunaAlpha;
  const depthScale = 0.78 + f.zDepth * 0.22;

  const baseTilt = facingRight ? f.angle : f.angle - Math.PI;
  const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

  ctx.globalAlpha = depthAlpha;
  for (const seg of segments) {
    const wave = Math.sin(f.swimPhase - seg.lag) * seg.amp;
    const wx = f.x + fwdX * seg.s * depthScale + perpX * wave;
    const wy = f.y + fwdY * seg.s * depthScale + perpY * wave;
    const segSlope = Math.cos(f.swimPhase - seg.lag) * seg.amp * 0.08;

    const glyphSprite = sprites.getGlyph(
      seg.char,
      seg.bright ? '#e8fbff' : f.color,
      f.glowColor,
      6.8,
      seg.bright ? 8 : 5.5
    );
    drawSpriteTransformed(
      ctx,
      worldBase,
      glyphSprite,
      wx,
      wy,
      wrappedTilt + segSlope,
      depthScale,
      depthScale
    );
  }
  ctx.setTransform(worldBase);

  if (f.isLanternfish) {
    const dots = [4.0, 0.8, -2.6];
    const pulse = 0.55 + 0.35 * Math.sin(f.swimPhase * 0.6 + f.wanderSeed);
    const dotSp = sprites.getGlyph('·', '#a8fbff', 'rgba(110, 245, 255, 0.85)', 6.0, 6.5);
    ctx.globalAlpha = depthAlpha * pulse;
    for (let dIdx = 0; dIdx < dots.length; dIdx++) {
      const s = dots[dIdx];
      const wave = Math.sin(f.swimPhase - (0.5 + dIdx * 0.55)) * (0.4 + dIdx * 0.45);
      const wx = f.x + fwdX * s * depthScale + perpX * (wave + 3.1 * depthScale);
      const wy = f.y + fwdY * s * depthScale + perpY * (wave + 3.1 * depthScale);
      drawSpriteCentered(ctx, dotSp, wx, wy);
    }
  }
  ctx.globalAlpha = 1;
}

function renderAmbientShrimp(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  s: AmbientShrimpEntity,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  const dir = s.facing;
  const carapaceCol = '#f29487';
  const ridgeCol = '#ffc5b3';
  const tailCol = '#d46f68';
  const hiColor = '#ffe4d8';
  const glow = 'rgba(242, 148, 135, 0.42)';

  const isForaging = s.state === 'forage';
  const isWalking = s.state === 'walk';
  const isSwimming = s.state === 'swim';
  const isDarting = s.state === 'dart';

  const curl = isDarting ? 0.9 : isForaging ? 0.25 : isSwimming ? -0.15 : 0.08;
  const antSweep = Math.sin(s.antennaPhase) * (isForaging ? 1.8 : 0.9);
  const antProbe = Math.cos(s.antennaPhase * 1.15) * (isForaging ? 1.5 : 0.65);

  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.pitchAngle);
  ctx.globalAlpha = 0.92 * faunaAlpha;

  const bodyAura = sprites.getRadialAura(
    'shrimp_carapace',
    [
      [0, 'rgba(248, 152, 136, 0.16)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ],
    48
  );
  ctx.drawImage(
    bodyAura.canvas,
    bodyAura.sx,
    bodyAura.sy,
    bodyAura.sw,
    bodyAura.sh,
    dir * 2.5 - 14,
    -1.2 - 14,
    28,
    28
  );

  // Antennae
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 212, 198, 0.48)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(dir * 10.5, -2.1);
  ctx.quadraticCurveTo(dir * 3.5, -10.8 + antSweep * 0.45, -dir * 11.5, -7.8 + antSweep);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 224, 212, 0.56)';
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(dir * 10.8, -1.2);
  ctx.quadraticCurveTo(dir * 15.2, -3.2 + antProbe * 0.5, dir * 18.8, -1.8 + antProbe);
  ctx.stroke();

  // Jointed pereiopods
  ctx.strokeStyle = 'rgba(229, 136, 126, 0.72)';
  ctx.lineWidth = 0.85;
  const legBases = [6.2, 3.6, 1.0, -1.6];
  ctx.beginPath();
  for (let i = 0; i < legBases.length; i++) {
    const bx = dir * legBases[i];
    const phase = s.walkPhase + i * 1.45;
    let footOffsetX = 0;
    let footOffsetY = 3.8;
    if (isWalking) {
      footOffsetX = Math.sin(phase) * 1.9;
      footOffsetY = 3.9 - Math.max(0, Math.cos(phase)) * 1.25;
    } else if (isSwimming) {
      footOffsetX = -dir * 1.8 + Math.sin(phase * 1.4) * 0.9;
      footOffsetY = 2.6 + Math.cos(phase * 1.4) * 0.5;
    } else if (isDarting) {
      footOffsetX = dir * 1.4;
      footOffsetY = 1.9;
    } else if (i === 0 && isForaging) {
      footOffsetX = dir * (2.6 + Math.max(0, Math.sin(s.antennaPhase * 1.4)) * 1.5);
      footOffsetY = 3.5;
    }
    const kneeX = bx + dir * 0.9 + footOffsetX * 0.35;
    ctx.moveTo(bx, -0.3);
    ctx.lineTo(kneeX, 1.1);
    ctx.lineTo(bx + footOffsetX, footOffsetY);
  }
  ctx.stroke();

  const tailFanSpread = isDarting ? 2.5 : isSwimming ? 1.5 : 1.25;
  const spineGlyphs = [
    { char: dir === 1 ? '>' : '<', dx: dir * 11.4, dy: -1.1, col: hiColor, size: 5.2, blur: 4 },
    { char: dir === 1 ? '\\' : '/', dx: dir * 8.6, dy: -1.8, col: ridgeCol, size: 5.5, blur: 4 },
    { char: '-', dx: dir * 5.4, dy: -2.4, col: ridgeCol, size: 6.2, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: dir * 3.4, dy: -1.1, col: carapaceCol, size: 6.6, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: dir * 0.6, dy: -1.0 + curl * 0.3, col: ridgeCol, size: 6.3, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 2.3, dy: -0.4 + curl * 0.9, col: carapaceCol, size: 6.0, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 5.0, dy: 0.5 + curl * 1.7, col: carapaceCol, size: 5.6, blur: 3.5 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 7.6, dy: 1.5 + curl * 2.7, col: tailCol, size: 5.1, blur: 3.5 },
    {
      char: dir === 1 ? '\\' : '/',
      dx: -dir * 10.2,
      dy: 1.4 + curl * 3.4 - tailFanSpread * 0.72,
      col: ridgeCol,
      size: 5.0,
      blur: 3.5,
    },
    {
      char: dir === 1 ? '/' : '\\',
      dx: -dir * 10.2,
      dy: 2.1 + curl * 3.5 + tailFanSpread * 0.72,
      col: tailCol,
      size: 5.0,
      blur: 3.5,
    },
  ];

  for (const part of spineGlyphs) {
    const sprite = sprites.getGlyph(part.char, part.col, glow, part.size, part.blur);
    drawSpriteCentered(ctx, sprite, part.dx, part.dy);
  }

  const eyeX = dir * 8.1;
  const eyeY = -2.4;
  ctx.fillStyle = '#140b12';
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, 1.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff3ea';
  ctx.beginPath();
  ctx.arc(eyeX + dir * 0.35, eyeY - 0.35, 0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderSardine(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  s: SardineEntity,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  const facingRight = Math.cos(s.angle) >= 0;
  const fwdX = Math.cos(s.angle);
  const fwdY = Math.sin(s.angle);
  const perpX = -fwdY;
  const perpY = fwdX;
  const baseTilt = facingRight ? s.angle : s.angle - Math.PI;
  const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

  const bankFlash = Math.pow(Math.max(0, Math.sin(s.shimmerPhase) * 0.5 + 0.5), 2.4);
  const scaleY = Math.max(0.58, 1 - Math.abs(s.bankAngle) * 0.45);
  const bodyCol = bankFlash > 0.62 ? '#e6f7ff' : bankFlash > 0.32 ? '#a5d6f5' : '#6ca6d4';
  const tailCol = '#7eb6e0';
  const glow = bankFlash > 0.55 ? 'rgba(210, 245, 255, 0.65)' : 'rgba(108, 166, 212, 0.4)';
  const blur = bankFlash > 0.55 ? 6.5 : 4.2;

  const segments = facingRight
    ? [
        { char: '>', s: 6.2, amp: 0.0, lag: 0.0, col: bodyCol },
        { char: '°', s: 3.1, amp: 0.25, lag: 0.4, col: '#f2fbff' },
        { char: '=', s: -0.6, amp: 0.7, lag: 1.0, col: bodyCol },
        { char: '<', s: -5.0, amp: 1.55, lag: 1.9, col: tailCol },
      ]
    : [
        { char: '<', s: 6.2, amp: 0.0, lag: 0.0, col: bodyCol },
        { char: '°', s: 3.1, amp: 0.25, lag: 0.4, col: '#f2fbff' },
        { char: '=', s: -0.6, amp: 0.7, lag: 1.0, col: bodyCol },
        { char: '>', s: -5.0, amp: 1.55, lag: 1.9, col: tailCol },
      ];

  const depthAlpha = (0.58 + s.zDepth * 0.32) * (0.82 + bankFlash * 0.18) * faunaAlpha;
  const sc = s.scale * (0.76 + s.zDepth * 0.2);

  ctx.globalAlpha = depthAlpha;
  for (const seg of segments) {
    const wave = Math.sin(s.swimPhase - seg.lag) * seg.amp;
    const wx = s.x + fwdX * seg.s * sc + perpX * wave;
    const wy = s.y + fwdY * seg.s * sc + perpY * wave;
    const segSlope = Math.cos(s.swimPhase - seg.lag) * seg.amp * 0.09;

    const sp = sprites.getGlyph(seg.char, seg.col, glow, 5.8, blur);
    drawSpriteTransformed(ctx, worldBase, sp, wx, wy, wrappedTilt + segSlope, sc, sc * scaleY);
  }
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderFishingEvent(
  ctx: CanvasRenderingContext2D,
  fe: FishingLineState,
  zoom: number,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  const isTaut = fe.phase === 'hooked' || fe.phase === 'reeling';

  ctx.save();
  ctx.globalAlpha = faunaAlpha;
  const surfRipple = 0.24 + 0.14 * Math.sin(fe.lineSwayPhase * 2.2);
  ctx.strokeStyle = `rgba(176, 232, 255, ${surfRipple.toFixed(3)})`;
  ctx.lineWidth = 0.9 / zoom;
  ctx.beginPath();
  ctx.ellipse(fe.x, 9, isTaut ? 11 : 7, 2.2, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isTaut ? 'rgba(220, 245, 255, 0.56)' : 'rgba(182, 224, 248, 0.36)';
  ctx.lineWidth = (isTaut ? 1.05 : 0.8) / zoom;
  ctx.beginPath();
  ctx.moveTo(fe.x, -24);
  if (isTaut) {
    ctx.lineTo(fe.hookX, fe.hookY - 3);
  } else {
    const midX = fe.x + fe.swayOffset * 0.45;
    const midY = Math.max(4, fe.hookY * 0.55);
    ctx.quadraticCurveTo(midX, midY, fe.hookX, fe.hookY - 3);
  }
  ctx.stroke();
  ctx.restore();

  const sinkerSp = sprites.getGlyph('·', '#8eb6d4', 'rgba(142, 182, 212, 0.45)', 7.0, 3.0);
  ctx.globalAlpha = 0.78 * faunaAlpha;
  drawSpriteCentered(ctx, sinkerSp, fe.hookX, fe.hookY - 12);

  const hookSp = sprites.getGlyph('¿', '#c8e4f7', 'rgba(180, 228, 255, 0.65)', 7.2, 4.5);
  ctx.globalAlpha = 0.92 * faunaAlpha;
  drawSpriteCentered(ctx, hookSp, fe.hookX, fe.hookY);

  if (fe.phase === 'lowering' || fe.phase === 'waiting') {
    const glintAlpha = 0.55 + 0.35 * Math.sin(fe.lureGlint);
    const baitSp = sprites.getGlyph('✦', '#ffe8a8', 'rgba(255, 226, 138, 0.85)', 6.0, 6.5);
    ctx.globalAlpha = glintAlpha * faunaAlpha;
    drawSpriteCentered(ctx, baitSp, fe.hookX + 1.5, fe.hookY + 2.5);
  }
  ctx.globalAlpha = 1;
}

function renderPhantomDrifter(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  p: PhantomDrifterEntity,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  const depthAlpha = (0.56 + p.zDepth * 0.34) * faunaAlpha;
  const flap = Math.sin(p.phase);
  const wingSpread = 7.5 + flap * 3.8;
  const wingY = -1.5 - flap * 2.4;
  const tilt = Math.cos(p.angle) >= 0 ? 0.14 : -0.14;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(tilt);
  ctx.scale(p.scale, p.scale);

  const aura = sprites.getRadialAura(
    'sea_angel_aura',
    [
      [0, 'rgba(255, 198, 218, 0.24)'],
      [0.6, 'rgba(176, 212, 255, 0.08)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ],
    64
  );
  ctx.globalAlpha = faunaAlpha;
  ctx.drawImage(aura.canvas, aura.sx, aura.sy, aura.sw, aura.sh, -16, -17, 32, 32);

  const parts = [
    { char: '^', dx: -2.2, dy: -8.5, col: '#d8eeff', glow: 'rgba(192, 232, 255, 0.6)' },
    { char: '^', dx: 2.2, dy: -8.5, col: '#d8eeff', glow: 'rgba(192, 232, 255, 0.6)' },
    { char: '(', dx: -4.2, dy: -4.2, col: '#a8d4f5', glow: 'rgba(168, 212, 245, 0.5)' },
    { char: ')', dx: 4.2, dy: -4.2, col: '#a8d4f5', glow: 'rgba(168, 212, 245, 0.5)' },
    { char: '✦', dx: 0, dy: -1.8, col: '#ffc4dc', glow: 'rgba(255, 168, 206, 0.85)' },
    { char: '~', dx: -wingSpread, dy: wingY, col: '#cceaff', glow: 'rgba(182, 230, 255, 0.6)' },
    { char: '~', dx: wingSpread, dy: wingY, col: '#cceaff', glow: 'rgba(182, 230, 255, 0.6)' },
    { char: ':', dx: 0, dy: 3.4, col: '#9cc8ed', glow: 'rgba(156, 200, 237, 0.45)' },
    { char: 'v', dx: 0, dy: 7.8, col: '#84b2db', glow: 'rgba(132, 178, 219, 0.4)' },
  ];

  ctx.globalAlpha = depthAlpha * 0.92;
  for (const part of parts) {
    const sp = sprites.getGlyph(part.char, part.col, part.glow, 6.2, 6.0);
    drawSpriteCentered(ctx, sp, part.dx, part.dy);
  }
  ctx.restore();
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderRareVisitor(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  v: RareVisitorEntity,
  sprites: SpriteCache,
  faunaAlpha: number
): void {
  if (v.kind === 'anglerfish') {
    const dir = v.facing;
    const bodyCol = '#6b8fae';
    const toothCol = '#c8e3f5';
    const glow = 'rgba(107, 143, 174, 0.4)';
    const lureSwirlX = Math.sin(v.lurePhase) * 2.2;
    const lureSwirlY = Math.cos(v.lurePhase * 1.2) * 1.6;
    const lureX = v.x + dir * 25 + lureSwirlX;
    const lureY = v.y - 4 + lureSwirlY;

    const aura = sprites.getRadialAura(
      'angler_aura',
      [
        [0, 'rgba(162, 248, 255, 0.42)'],
        [0.6, 'rgba(120, 210, 245, 0.14)'],
        [1, 'rgba(0, 0, 0, 0)'],
      ],
      64
    );
    ctx.globalAlpha = faunaAlpha;
    ctx.drawImage(aura.canvas, aura.sx, aura.sy, aura.sw, aura.sh, lureX - 22, lureY - 22, 44, 44);

    const tailWave = Math.sin(v.swimPhase) * 2.2;
    const cells = [
      { char: dir === 1 ? '/' : '\\', dx: dir * 13, dy: -9.5, col: bodyCol, blur: 3 },
      { char: '~', dx: dir * 19.5, dy: -10.5 + lureSwirlY * 0.4, col: bodyCol, blur: 3 },
      { char: '✦', dx: dir * 25 + lureSwirlX, dy: -4 + lureSwirlY, col: '#b8fcff', blur: 9 },
      { char: '_', dx: dir * 8, dy: -6, col: bodyCol, blur: 4 },
      { char: '°', dx: dir * 7.5, dy: -2, col: toothCol, blur: 6 },
      { char: dir === 1 ? '(' : ')', dx: 0, dy: -4, col: bodyCol, blur: 4 },
      { char: dir === 1 ? ')' : '(', dx: -dir * 8, dy: -3, col: bodyCol, blur: 4 },
      { char: dir === 1 ? '<' : '>', dx: dir * 11, dy: 2.5, col: toothCol, blur: 5 },
      { char: '^', dx: dir * 9.5, dy: 5.2, col: toothCol, blur: 4 },
      { char: '_', dx: dir * 2, dy: 6.5, col: bodyCol, blur: 4 },
      { char: '~', dx: -dir * 3, dy: 2.5, col: bodyCol, blur: 3 },
      { char: '=', dx: -dir * 13, dy: tailWave * 0.4, col: bodyCol, blur: 4 },
      { char: dir === 1 ? '<' : '>', dx: -dir * 18.5, dy: tailWave, col: bodyCol, blur: 4 },
    ];

    ctx.globalAlpha = 0.86 * faunaAlpha;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, c.blur);
      drawSpriteCentered(ctx, sprite, v.x + c.dx, v.y + c.dy);
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (v.kind === 'sunfish') {
    const dir = v.facing;
    const bodyCol = '#84bed9';
    const hiCol = '#c8eeff';
    const glow = 'rgba(132, 190, 217, 0.42)';
    const finSwing = Math.sin(v.swimPhase) * 2.8;

    const cells = [
      { char: dir === 1 ? '/' : '\\', dx: -dir * 2.5 + finSwing * 0.6, dy: -19, col: hiCol },
      { char: '|', dx: -dir * 2.5 + finSwing * 0.35, dy: -13.5, col: bodyCol },
      { char: '_', dx: 0, dy: -9.5, col: bodyCol },
      { char: dir === 1 ? '(' : ')', dx: dir * 7.5, dy: -5.5, col: bodyCol },
      { char: dir === 1 ? ')' : '(', dx: -dir * 8, dy: -5.5, col: bodyCol },
      { char: '°', dx: dir * 6.5, dy: -1.8, col: hiCol },
      { char: 'o', dx: dir * 10.5, dy: 0.8, col: hiCol },
      { char: '|', dx: 0, dy: 0, col: bodyCol },
      { char: dir === 1 ? '}' : '{', dx: -dir * 11, dy: 0, col: hiCol },
      { char: dir === 1 ? '(' : ')', dx: dir * 7.5, dy: 5.5, col: bodyCol },
      { char: dir === 1 ? ')' : '(', dx: -dir * 8, dy: 5.5, col: bodyCol },
      { char: '_', dx: 0, dy: 9.5, col: bodyCol },
      { char: '|', dx: -dir * 2.5 - finSwing * 0.35, dy: 13.5, col: bodyCol },
      { char: dir === 1 ? '\\' : '/', dx: -dir * 2.5 - finSwing * 0.6, dy: 19, col: hiCol },
    ];

    ctx.globalAlpha = 0.82 * faunaAlpha;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, 5.0);
      drawSpriteCentered(ctx, sprite, v.x + c.dx, v.y + c.dy);
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (v.kind === 'ray') {
    const dir = v.facing;
    const wingCol = '#7eb7d9';
    const hiCol = '#cfefff';
    const tailCol = '#6694b5';
    const glow = 'rgba(126, 183, 217, 0.44)';
    const flapUpper = Math.sin(v.swimPhase) * 4.2;
    const flapMid = Math.sin(v.swimPhase - 0.55) * 2.4;

    const cells = [
      { char: dir === 1 ? '>' : '<', dx: dir * 16, dy: 0.5, col: hiCol, blur: 5.5 },
      { char: '°', dx: dir * 10.5, dy: -2.0, col: hiCol, blur: 6 },
      { char: '=', dx: dir * 6, dy: 0, col: wingCol, blur: 4.5 },
      { char: '=', dx: -dir * 2, dy: 0, col: wingCol, blur: 4.5 },
      { char: '-', dx: -dir * 9.5, dy: 0.5, col: tailCol, blur: 4 },
      { char: dir === 1 ? '/' : '\\', dx: dir * 3, dy: -5.5 + flapMid * 0.55, col: wingCol, blur: 4.5 },
      { char: '~', dx: -dir * 2, dy: -10.5 + flapUpper, col: hiCol, blur: 5.5 },
      { char: dir === 1 ? '\\' : '/', dx: -dir * 7, dy: -6.2 + flapMid * 0.65, col: wingCol, blur: 4.5 },
      { char: dir === 1 ? '\\' : '/', dx: dir * 3, dy: 6.2 - flapMid * 0.55, col: wingCol, blur: 4.5 },
      { char: '~', dx: -dir * 2, dy: 11.0 - flapUpper, col: hiCol, blur: 5.5 },
      { char: dir === 1 ? '/' : '\\', dx: -dir * 7, dy: 6.8 - flapMid * 0.65, col: wingCol, blur: 4.5 },
      { char: '~', dx: -dir * 16, dy: 0.8 + Math.sin(v.swimPhase - 1.4) * 1.4, col: tailCol, blur: 3.5 },
      { char: '-', dx: -dir * 22.5, dy: 1.0 + Math.sin(v.swimPhase - 2.0) * 2.0, col: tailCol, blur: 3 },
      { char: '·', dx: -dir * 28, dy: 1.2 + Math.sin(v.swimPhase - 2.5) * 2.4, col: hiCol, blur: 3 },
    ];

    ctx.globalAlpha = 0.84 * faunaAlpha;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, c.blur);
      drawSpriteCentered(ctx, sprite, v.x + c.dx, v.y + c.dy);
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (v.kind === 'tuna') {
    const facingRight = Math.cos(v.angle) >= 0;
    const fwdX = Math.cos(v.angle);
    const fwdY = Math.sin(v.angle);
    const perpX = -fwdY;
    const perpY = fwdX;
    const baseTilt = facingRight ? v.angle : v.angle - Math.PI;
    const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

    const backCol = '#5c97db';
    const flankCol = '#b5dcff';
    const silverCol = '#e6f6ff';
    const glow = 'rgba(110, 178, 240, 0.48)';

    const segments = facingRight
      ? [
          { char: '>', s: 28, dy: 0, amp: 0.1, lag: 0, col: silverCol, size: 8.0 },
          { char: '/', s: 21, dy: -3.8, amp: 0.15, lag: 0.2, col: backCol, size: 7.4 },
          { char: '°', s: 19, dy: -1.4, amp: 0.15, lag: 0.25, col: silverCol, size: 8.2 },
          { char: ')', s: 13, dy: 0, amp: 0.2, lag: 0.4, col: flankCol, size: 8.4 },
          { char: '/', s: 7, dy: -7.8, amp: 0.3, lag: 0.6, col: backCol, size: 7.4 },
          { char: '=', s: 5, dy: -2.4, amp: 0.35, lag: 0.65, col: backCol, size: 8.0 },
          { char: '=', s: 5, dy: 2.8, amp: 0.35, lag: 0.65, col: silverCol, size: 8.0 },
          { char: '\\', s: 4, dy: 6.4, amp: 0.4, lag: 0.7, col: flankCol, size: 6.8 },
          { char: '=', s: -3, dy: -1.6, amp: 0.65, lag: 1.1, col: backCol, size: 7.8 },
          { char: '=', s: -3, dy: 2.2, amp: 0.65, lag: 1.1, col: silverCol, size: 7.8 },
          { char: '\'', s: -9, dy: -4.2, amp: 1.1, lag: 1.5, col: backCol, size: 6.2 },
          { char: '\'', s: -14, dy: -3.5, amp: 1.6, lag: 1.9, col: backCol, size: 6.0 },
          { char: '-', s: -12, dy: 0.2, amp: 1.4, lag: 1.8, col: flankCol, size: 7.6 },
          { char: '-', s: -19, dy: 0.2, amp: 2.6, lag: 2.4, col: flankCol, size: 7.2 },
          { char: '/', s: -25.5, dy: -4.6, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 },
          { char: '\\', s: -25.5, dy: 4.8, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 },
        ]
      : [
          { char: '<', s: 28, dy: 0, amp: 0.1, lag: 0, col: silverCol, size: 8.0 },
          { char: '\\', s: 21, dy: -3.8, amp: 0.15, lag: 0.2, col: backCol, size: 7.4 },
          { char: '°', s: 19, dy: -1.4, amp: 0.15, lag: 0.25, col: silverCol, size: 8.2 },
          { char: '(', s: 13, dy: 0, amp: 0.2, lag: 0.4, col: flankCol, size: 8.4 },
          { char: '\\', s: 7, dy: -7.8, amp: 0.3, lag: 0.6, col: backCol, size: 7.4 },
          { char: '=', s: 5, dy: -2.4, amp: 0.35, lag: 0.65, col: backCol, size: 8.0 },
          { char: '=', s: 5, dy: 2.8, amp: 0.35, lag: 0.65, col: silverCol, size: 8.0 },
          { char: '/', s: 4, dy: 6.4, amp: 0.4, lag: 0.7, col: flankCol, size: 6.8 },
          { char: '=', s: -3, dy: -1.6, amp: 0.65, lag: 1.1, col: backCol, size: 7.8 },
          { char: '=', s: -3, dy: 2.2, amp: 0.65, lag: 1.1, col: silverCol, size: 7.8 },
          { char: '\'', s: -9, dy: -4.2, amp: 1.1, lag: 1.5, col: backCol, size: 6.2 },
          { char: '\'', s: -14, dy: -3.5, amp: 1.6, lag: 1.9, col: backCol, size: 6.0 },
          { char: '-', s: -12, dy: 0.2, amp: 1.4, lag: 1.8, col: flankCol, size: 7.6 },
          { char: '-', s: -19, dy: 0.2, amp: 2.6, lag: 2.4, col: flankCol, size: 7.2 },
          { char: '\\', s: -25.5, dy: -4.6, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 },
          { char: '/', s: -25.5, dy: 4.8, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 },
        ];

    ctx.globalAlpha = 0.9 * faunaAlpha;
    for (const seg of segments) {
      const wave = Math.sin(v.swimPhase - seg.lag) * seg.amp;
      const wx = v.x + fwdX * seg.s + perpX * (seg.dy + wave);
      const wy = v.y + fwdY * seg.s + perpY * (seg.dy + wave);
      const segSlope = Math.cos(v.swimPhase - seg.lag) * seg.amp * 0.05;

      const sp = sprites.getGlyph(seg.char, seg.col, glow, seg.size, 5.5);
      drawSpriteTransformed(ctx, worldBase, sp, wx, wy, wrappedTilt + segSlope, 1, 1);
    }
    ctx.setTransform(worldBase);
    ctx.globalAlpha = 1;
    return;
  }

  if (v.kind === 'turtle') {
    const facingRight = Math.cos(v.angle) >= 0;
    const dir = facingRight ? 1 : -1;
    const baseTilt = facingRight ? v.angle : v.angle - Math.PI;
    const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

    const shellCol = '#5fc4a4';
    const shellHiCol = '#8ce3bf';
    const flipperCol = '#3d8f7a';
    const eyeCol = '#e8fff6';
    const glow = 'rgba(95, 196, 164, 0.46)';
    const flap = Math.sin(v.swimPhase);

    const cells = [
      { char: '~', dx: dir * 10.5, dy: -5.2 - Math.max(0, -flap) * 2.8, col: flipperCol, size: 6.8, blur: 3.5 },
      { char: '_', dx: -dir * 3.5, dy: -8.6, col: shellHiCol, size: 7.4, blur: 4.5 },
      { char: '_', dx: dir * 3.0, dy: -8.6, col: shellHiCol, size: 7.4, blur: 4.5 },
      { char: dir === 1 ? '\\' : '/', dx: dir * 9.0, dy: -5.0, col: shellCol, size: 7.6, blur: 4.5 },
      { char: dir === 1 ? '/' : '\\', dx: -dir * 9.8, dy: -4.8, col: shellCol, size: 7.6, blur: 4.5 },
      { char: '#', dx: dir * 2.2, dy: -3.2, col: shellHiCol, size: 7.8, blur: 5.0 },
      { char: '=', dx: -dir * 4.2, dy: -3.2, col: shellCol, size: 7.6, blur: 4.5 },
      { char: dir === 1 ? ')' : '(', dx: dir * 10.6, dy: -0.2, col: shellCol, size: 7.8, blur: 4.5 },
      { char: dir === 1 ? '(' : ')', dx: -dir * 11.4, dy: 0.0, col: shellCol, size: 7.6, blur: 4.5 },
      { char: '=', dx: -dir * 5.2, dy: 2.4, col: flipperCol, size: 7.2, blur: 4.0 },
      { char: '=', dx: 0, dy: 2.6, col: shellCol, size: 7.4, blur: 4.0 },
      { char: '=', dx: dir * 5.4, dy: 2.2, col: flipperCol, size: 7.2, blur: 4.0 },
      { char: '-', dx: dir * 13.8, dy: -1.5, col: shellHiCol, size: 7.2, blur: 4.5 },
      { char: '°', dx: dir * 17.6, dy: -2.4, col: eyeCol, size: 7.8, blur: 6.5 },
      { char: '_', dx: dir * 17.2, dy: 0.5, col: flipperCol, size: 6.8, blur: 4.0 },
      { char: dir === 1 ? '>' : '<', dx: dir * 20.6, dy: -1.3, col: shellHiCol, size: 7.4, blur: 5.0 },
      { char: '~', dx: dir * 7.8, dy: 3.4 + flap * 2.0, col: shellHiCol, size: 7.4, blur: 4.5 },
      { char: dir === 1 ? '/' : '\\', dx: dir * (5.2 - flap * 2.2), dy: 7.0 + flap * 4.8, col: flipperCol, size: 7.8, blur: 4.5 },
      { char: '-', dx: -dir * 14.8, dy: 0.5, col: flipperCol, size: 6.6, blur: 3.5 },
      { char: dir === 1 ? '/' : '\\', dx: -dir * 14.2, dy: 3.6 - flap * 1.6, col: flipperCol, size: 7.2, blur: 4.0 },
    ];

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(wrappedTilt);
    ctx.globalAlpha = 0.88 * faunaAlpha;
    for (const c of cells) {
      const sp = sprites.getGlyph(c.char, c.col, glow, c.size, c.blur);
      drawSpriteCentered(ctx, sp, c.dx, c.dy);
    }
    ctx.restore();
    ctx.setTransform(worldBase);
    ctx.globalAlpha = 1;
    return;
  }

  // Rare Shark
  const facingRight = Math.cos(v.angle) >= 0;
  const fwdX = Math.cos(v.angle);
  const fwdY = Math.sin(v.angle);
  const perpX = -fwdY;
  const perpY = fwdX;
  const baseTilt = facingRight ? v.angle : v.angle - Math.PI;
  const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

  const bodyCol = '#81a4bf';
  const bellyCol = '#bed9ed';
  const glow = 'rgba(129, 164, 191, 0.45)';

  const spine = facingRight
    ? [
        { char: '>', s: 25, dy: 0, amp: 0.2, lag: 0, col: bellyCol },
        { char: '-', s: 19, dy: -1.5, amp: 0.4, lag: 0.4, col: bodyCol },
        { char: '°', s: 15, dy: -1.5, amp: 0.5, lag: 0.6, col: bellyCol },
        { char: '|', s: 9, dy: -0.2, amp: 0.8, lag: 1.0, col: bodyCol },
        { char: '/', s: 4, dy: -7.5, amp: 1.0, lag: 1.3, col: bellyCol },
        { char: '=', s: 2, dy: 0, amp: 1.2, lag: 1.4, col: bodyCol },
        { char: '=', s: -5, dy: 0, amp: 2.0, lag: 1.9, col: bodyCol },
        { char: '-', s: -12, dy: 0, amp: 3.2, lag: 2.5, col: bodyCol },
        { char: '-', s: -19, dy: 0, amp: 4.5, lag: 3.1, col: bodyCol },
        { char: '>', s: -25, dy: -2.2, amp: 6.2, lag: 3.8, col: bellyCol },
        { char: '>', s: -25, dy: 2.6, amp: 6.2, lag: 3.8, col: bodyCol },
      ]
    : [
        { char: '<', s: 25, dy: 0, amp: 0.2, lag: 0, col: bellyCol },
        { char: '-', s: 19, dy: -1.5, amp: 0.4, lag: 0.4, col: bodyCol },
        { char: '°', s: 15, dy: -1.5, amp: 0.5, lag: 0.6, col: bellyCol },
        { char: '|', s: 9, dy: -0.2, amp: 0.8, lag: 1.0, col: bodyCol },
        { char: '\\', s: 4, dy: -7.5, amp: 1.0, lag: 1.3, col: bellyCol },
        { char: '=', s: 2, dy: 0, amp: 1.2, lag: 1.4, col: bodyCol },
        { char: '=', s: -5, dy: 0, amp: 2.0, lag: 1.9, col: bodyCol },
        { char: '-', s: -12, dy: 0, amp: 3.2, lag: 2.5, col: bodyCol },
        { char: '-', s: -19, dy: 0, amp: 4.5, lag: 3.1, col: bodyCol },
        { char: '<', s: -25, dy: -2.2, amp: 6.2, lag: 3.8, col: bellyCol },
        { char: '<', s: -25, dy: 2.6, amp: 6.2, lag: 3.8, col: bodyCol },
      ];

  ctx.globalAlpha = 0.88 * faunaAlpha;
  for (const seg of spine) {
    const wave = Math.sin(v.swimPhase - seg.lag) * seg.amp;
    const wx = v.x + fwdX * seg.s + perpX * (seg.dy + wave);
    const wy = v.y + fwdY * seg.s + perpY * (seg.dy + wave);
    const segSlope = Math.cos(v.swimPhase - seg.lag) * seg.amp * 0.06;

    const sprite = sprites.getGlyph(seg.char, seg.col, glow, 8.2, 5.5);
    drawSpriteTransformed(ctx, worldBase, sprite, wx, wy, wrappedTilt + segSlope, 1, 1);
  }
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderTentacleStrand(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  strand: TentacleStrand,
  effScale: number,
  fontSize: number,
  primaryColor: string,
  tentacleColor: string,
  tentacleGlow: string,
  sprites: SpriteCache,
  baseOpacity: number
): void {
  const nodes = strand.nodes;
  const col = strand.isOralArm ? primaryColor : tentacleColor;
  const layerDim = strand.depthLayer === 'back' ? 0.56 : 0.92;

  for (let k = 1; k < nodes.length; k++) {
    const prev = nodes[k - 1];
    const curr = nodes[k];
    const rawAngle = Math.atan2(curr.y - prev.y, curr.x - prev.x) - Math.PI / 2;
    const wrapped = Math.atan2(Math.sin(rawAngle), Math.cos(rawAngle));
    const segAngle = Math.max(-0.78, Math.min(0.78, wrapped));
    const char = strand.glyphs[k - 1] ?? '·';
    const progress = k / nodes.length;
    const lengthFade = Math.pow(1 - progress * 0.72, 1.25);

    const glyphSprite = sprites.getGlyph(char, col, tentacleGlow, fontSize, 6);
    ctx.globalAlpha = baseOpacity * lengthFade * layerDim;
    drawSpriteTransformed(ctx, worldBase, glyphSprite, curr.x, curr.y, segAngle, effScale, effScale);
  }
}

function renderVolumetricJellyfish(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  j: JellyfishEntity,
  time: number,
  sprites: SpriteCache,
  opacity: number
): void {
  const design = getJellyfishDesign(j);
  const palette = CREATURE_PALETTES[j.paletteId];
  const tilt = computeJellyfishTilt(j);
  const effScale = getEffectiveJellyfishScale(j);

  for (const strand of j.tentacles) {
    if (strand.depthLayer === 'back') {
      renderTentacleStrand(
        ctx,
        worldBase,
        strand,
        effScale,
        design.fontSize,
        palette.primary,
        palette.tentacle,
        palette.tentacleGlow,
        sprites,
        opacity
      );
    }
  }

  for (const cell of design.bellCells) {
    if (cell.depthLayer !== 'back') continue;
    const pos = transformBellPoint(j, design, cell.nx, cell.ny, time, 'back');
    const curveShade = 0.4 + 0.25 * Math.sqrt(Math.max(0, 1 - cell.nx * cell.nx * 0.85));
    const glyphSprite = sprites.getGlyph(cell.char, palette.tentacle, palette.tentacleGlow, design.fontSize, 5.5);

    ctx.globalAlpha = opacity * curveShade;
    drawSpriteTransformed(ctx, worldBase, glyphSprite, pos.x, pos.y, tilt, effScale, effScale);
  }

  // Pre-baked radial aura sprite (replaces per-frame createRadialGradient + regex replace)
  const { stretchX, stretchY } = evaluateBellMorph(j.pulsePhase, 0.5);
  const auraRx = Math.max(2, design.bellWidth * 0.52 * effScale * stretchX * (1 - j.tuckFactor * 0.22));
  const auraRy = Math.max(2, design.bellHeight * 0.54 * effScale * stretchY * (1 - j.tuckFactor * 0.16));
  const pulseLumen = j.pulsePhase >= 0.04 && j.pulsePhase <= 0.34
    ? 1 + Math.sin(((j.pulsePhase - 0.04) / 0.3) * Math.PI) * 0.35
    : 1;
  const baseGlowAlpha = Math.min(0.4, (j.isFavorite ? 0.28 : 0.2) * pulseLumen);

  const auraSprite = sprites.getRadialAura(
    `jelly_aura:${j.paletteId}`,
    [
      [0, palette.glow.replace(/[\d.]+\)$/, '0.4)')],
      [0.65, palette.tentacleGlow.replace(/[\d.]+\)$/, '0.1)')],
      [1, 'rgba(0,0,0,0)'],
    ],
    96
  );
  ctx.globalAlpha = opacity * (baseGlowAlpha / 0.4);
  drawSpriteTransformed(
    ctx,
    worldBase,
    auraSprite,
    j.x,
    j.y,
    tilt,
    (auraRx * 2) / auraSprite.logicalWidth,
    (auraRy * 2) / auraSprite.logicalHeight
  );

  for (const cell of design.bellCells) {
    if (cell.depthLayer !== 'core') continue;
    const pos = transformBellPoint(j, design, cell.nx, cell.ny, time, 'core');
    const glyphSprite = sprites.getGlyph(cell.char, palette.secondary, palette.glow, design.fontSize, 8.5);

    ctx.globalAlpha = opacity * 0.92;
    drawSpriteTransformed(ctx, worldBase, glyphSprite, pos.x, pos.y, tilt, effScale, effScale);
  }

  for (const strand of j.tentacles) {
    if (strand.depthLayer === 'front') {
      renderTentacleStrand(
        ctx,
        worldBase,
        strand,
        effScale,
        design.fontSize,
        palette.primary,
        palette.tentacle,
        palette.tentacleGlow,
        sprites,
        opacity
      );
    }
  }

  for (const cell of design.bellCells) {
    if (cell.depthLayer !== 'front') continue;
    const pos = transformBellPoint(j, design, cell.nx, cell.ny, time, 'front');
    const radialShade = 0.56 + 0.44 * Math.sqrt(Math.max(0.05, 1 - cell.nx * cell.nx * 0.88));
    const glyphSprite = sprites.getGlyph(
      cell.char,
      cell.isHighlight ? palette.secondary : palette.primary,
      palette.glow,
      design.fontSize,
      7.5
    );

    ctx.globalAlpha = opacity * radialShade;
    drawSpriteTransformed(ctx, worldBase, glyphSprite, pos.x, pos.y, tilt, effScale, effScale);
  }

  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}

function renderCorpse(
  ctx: CanvasRenderingContext2D,
  worldBase: DOMMatrix,
  c: CorpseEntity,
  sprites: SpriteCache
): void {
  const design = JELLYFISH_STAGE_DESIGNS[c.stage];
  const deadColor = '#5d7a92';
  const deadGlow = 'rgba(93, 122, 146, 0.22)';
  const scale = 0.85;
  const bellW = design.bellWidth * scale;
  const bellH = design.bellHeight * scale * 0.48;

  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.tiltAngle);
  ctx.globalAlpha = 0.52;

  for (const cell of design.bellCells) {
    if (cell.depthLayer === 'back') continue;
    const lx = cell.nx * bellW * 0.52;
    const ly = (cell.ny - 0.5) * bellH * 0.55;
    const glyphSprite = sprites.getGlyph(cell.char, deadColor, deadGlow, design.fontSize, 3.0);
    drawSpriteCentered(ctx, glyphSprite, lx, ly, scale, scale);
  }

  const limpChars = [';', ':', '.', '·'];
  for (let i = 0; i < limpChars.length; i++) {
    const glyphSprite = sprites.getGlyph(limpChars[i], '#4b657a', deadGlow, design.fontSize, 2.0);
    const lx = (i % 2 === 0 ? -3 : 3) + i * 1.4;
    const ly = bellH * 0.35 + (i + 1) * 4.2;
    drawSpriteCentered(ctx, glyphSprite, lx, ly, scale, scale);
  }

  ctx.restore();
  ctx.setTransform(worldBase);
  ctx.globalAlpha = 1;
}
