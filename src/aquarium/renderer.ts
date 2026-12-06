import { JELLYFISH_STAGE_DESIGNS } from './art';
import { sampleCurrentAt } from './simulation';
import {
  computeJellyfishTilt,
  evaluateBellMorph,
  getEffectiveJellyfishScale,
  getJellyfishDesign,
  transformBellPoint,
} from './softBody';
import { SpriteCache } from './sprites';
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

const MONO_FONT_FAMILY = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const SEABED_PATTERN = '_.-~^~-._.,-~^~-._';
const DISTANT_RIDGE_PATTERN = '..._,-~^~-,_.._,-~-,_...';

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

  const isFramedView = worldWidth < viewportWidth - 4 || sim.zoom < 0.99;

  // 1. Deep-sea gradient backdrop (outer void obsidian when compact/zoomed-out)
  if (isFramedView) {
    ctx.fillStyle = '#01030a';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, viewportHeight);
    bgGrad.addColorStop(0, theme.bgTop);
    bgGrad.addColorStop(0.55, theme.bgMid);
    bgGrad.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
  }

  // 2. Camera zoom/pan + burn-in shift
  ctx.save();
  ctx.translate(viewportWidth * 0.5 + pixelShift.x, viewportHeight * 0.5 + pixelShift.y);
  ctx.scale(sim.zoom, sim.zoom);
  ctx.translate(-sim.cameraX, -sim.cameraY);

  if (isFramedView) {
    ctx.save();
    const tankGrad = ctx.createLinearGradient(0, 0, 0, worldHeight);
    tankGrad.addColorStop(0, theme.bgTop);
    tankGrad.addColorStop(0.55, theme.bgMid);
    tankGrad.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = tankGrad;
    ctx.fillRect(0, 0, worldWidth, worldHeight);
    ctx.beginPath();
    ctx.rect(0, 0, worldWidth, worldHeight);
    ctx.clip();
  }

  // 3. Pelagic light shafts & drifting abyssal bioluminescent mist
  if (theme.lightRayAlpha > 0.01) {
    ctx.save();
    const rayCount = Math.max(3, Math.round(3 * sim.lastExpansionSynced));
    for (let i = 0; i < rayCount; i++) {
      const rayX =
        worldWidth * ((i + 0.5) / rayCount) + Math.sin(time * 0.09 + i * 1.7) * 26;
      const rayW = 70 + (i % 3) * 24;
      const rayGrad = ctx.createLinearGradient(rayX, 0, rayX + 70, worldHeight * 0.72);
      rayGrad.addColorStop(0, theme.lightRayColor);
      rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = theme.lightRayAlpha * (0.75 + 0.25 * Math.sin(time * 0.22 + i));
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rayX - rayW * 0.4, 0);
      ctx.lineTo(rayX + rayW * 0.4, 0);
      ctx.lineTo(rayX + rayW * 1.6, worldHeight * 0.75);
      ctx.lineTo(rayX - rayW * 0.3, worldHeight * 0.75);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Soft abyssal bioluminescent haze patches drifting calmly in the deep (tinted subtly by water temp)
  const tempStatus = persisted.environment?.waterTempStatus ?? 'optimal';
  ctx.save();
  const veilCount = Math.max(2, Math.round(2 * sim.lastExpansionSynced));
  for (let i = 0; i < veilCount; i++) {
    const vx =
      worldWidth * (0.22 + ((i * 0.39) % 0.56)) + Math.sin(time * 0.025 + i * 2.1) * 44;
    const vy =
      seabedY * (0.3 + ((i * 0.27) % 0.42)) + Math.cos(time * 0.019 + i * 1.6) * 24;
    const vr = Math.min(worldWidth, worldHeight) * 0.28;
    const veilGrad = ctx.createRadialGradient(vx, vy, 8, vx, vy, vr);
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
    veilGrad.addColorStop(0, veilColor);
    veilGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = veilGrad;
    ctx.beginPath();
    ctx.arc(vx, vy, vr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 4. Parallax marine snow & deep pelagic current wisps
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#9fd8f5';
  for (const m of sim.marineSnow) {
    ctx.font = `400 ${m.depth > 0.75 ? 9.5 : 7.5}px ${MONO_FONT_FAMILY}`;
    ctx.globalAlpha = m.alpha;
    ctx.fillText(m.glyph, m.x, m.y);
  }
  ctx.font = `400 8.5px ${MONO_FONT_FAMILY}`;
  ctx.fillStyle = '#5eb8d9';
  for (const w of sim.currentWisps) {
    ctx.globalAlpha = w.alpha;
    ctx.fillText(w.glyph.repeat(w.length), w.x, w.y);
  }
  ctx.restore();

  // 4b. Sparse reactive deep-sea bioluminescent micro-plankton
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of sim.biolumPlankton) {
    const pulse = 0.08 + 0.06 * Math.sin(time * 1.4 + p.phase) + p.excitement * 0.42;
    ctx.globalAlpha = Math.min(0.65, pulse * p.depth);
    ctx.font = `400 ${p.excitement > 0.2 ? 9.5 : 8}px ${MONO_FONT_FAMILY}`;
    ctx.fillStyle = p.excitement > 0.25 ? '#96ffee' : '#4cc9cf';
    if (p.excitement > 0.15) {
      ctx.shadowColor = 'rgba(110, 248, 232, 0.7)';
      ctx.shadowBlur = 7;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fillText(p.glyph, p.x, p.y);
  }
  ctx.restore();

  // Subtle pelagic surface meniscus shimmer
  ctx.save();
  ctx.strokeStyle = 'rgba(130, 218, 250, 0.09)';
  ctx.lineWidth = 1 / sim.zoom;
  ctx.beginPath();
  for (let x = 0; x <= worldWidth; x += 28) {
    const wy = 9 + Math.sin(time * 0.9 + x * 0.025) * 1.4;
    if (x === 0) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();
  ctx.restore();

  // 5. Distant abyssal ridge & foreground seabed ASCII contour
  renderSeabed(ctx, worldWidth, seabedY, theme.seabedColor, theme.seabedGlow);

  // 5b. Seabed cold-seep fissures
  for (const vent of sim.seabedVents) {
    renderSeabedVent(ctx, vent, worldWidth, seabedY, time);
  }

  // 5c. Disturbed benthic seabed silt specks
  if (sim.seabedSilt.length > 0) {
    ctx.save();
    ctx.font = `400 7.5px ${MONO_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#89b4cf';
    for (const silt of sim.seabedSilt) {
      ctx.globalAlpha = silt.alpha;
      ctx.fillText(silt.glyph, silt.x, silt.y);
    }
    ctx.restore();
  }

  // 5d. Delicate deep-sea sea fans (gorgonians)
  for (const fan of sim.coralFans) {
    renderCoralFan(ctx, fan, worldWidth, seabedY, time);
  }

  // 6. Swaying AA seaweed
  for (const strand of sim.seaweed) {
    const baseX = strand.xRatio * worldWidth;
    const baseY = seabedY + 2;
    const color = strand.tint === 'mint' ? '#43c59e' : '#35a9c9';
    const tipColor = '#9effe0';
    const glow = strand.tint === 'mint' ? 'rgba(67, 197, 158, 0.5)' : 'rgba(53, 169, 201, 0.5)';

    for (let k = 0; k < strand.glyphs.length; k++) {
      const t = k / Math.max(1, strand.glyphs.length - 1);
      const y = baseY - k * strand.segmentLen;
      const curr = sampleCurrentAt(sim, baseX, y);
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
      ctx.drawImage(
        glyphSprite.canvas,
        baseX + sway - glyphSprite.logicalWidth * 0.5,
        y - glyphSprite.logicalHeight * 0.5,
        glyphSprite.logicalWidth,
        glyphSprite.logicalHeight
      );
    }
  }

  // 6b. Deep-sea tube worm clusters near cold-seep vents
  for (const cluster of sim.tubeWorms) {
    renderTubeWormCluster(ctx, sim, cluster, worldWidth, seabedY, time, sprites);
  }

  // 6c. Swaying garden eel colonies peeking from sandy burrows
  for (const cluster of sim.gardenEels) {
    renderGardenEelCluster(ctx, sim, cluster, worldWidth, seabedY, time, sprites);
  }

  // 7. Ambient seabed sea anemones (non-breeding)
  for (const anem of sim.ambientAnemones) {
    renderAmbientAnemone(ctx, anem, sprites);
  }

  // 7b. Fallen jellyfish corpses resting on seabed
  for (const c of sim.corpses) {
    renderCorpse(ctx, c, sprites);
  }

  // 8. Rising AA bubbles
  for (const b of sim.bubbles) {
    const sprite = sprites.getBubble(b.glyph);
    const w = sprite.logicalWidth * b.scale;
    const h = sprite.logicalHeight * b.scale;
    ctx.save();
    ctx.globalAlpha = b.alpha;
    ctx.drawImage(sprite.canvas, b.x - w * 0.5, b.y - h * 0.5, w, h);
    ctx.restore();
  }

  const hasFocus =
    sim.focusedJellyfishId !== null &&
    sim.jellyfish.some((j) => j.id === sim.focusedJellyfishId);

  // 9. Non-breeding articulated deep-sea fauna & schooling fish
  ctx.save();
  if (hasFocus) {
    ctx.globalAlpha = 0.55;
  }
  for (const s of sim.ambientShrimp) {
    renderAmbientShrimp(ctx, s, sprites);
  }

  for (const f of sim.ambientFish) {
    renderAmbientFish(ctx, f, sprites);
  }

  for (const sd of sim.sardines) {
    renderSardine(ctx, sd, sprites);
  }

  for (const p of sim.phantomDrifters) {
    renderPhantomDrifter(ctx, p, sprites);
  }

  if (sim.rareVisitor) {
    renderRareVisitor(ctx, sim.rareVisitor, sprites);
  }

  if (sim.fishingEvent) {
    renderFishingEvent(ctx, sim.fishingEvent, sim.zoom, sprites);
  }
  ctx.restore();

  // 10. Sinking plankton food motes
  ctx.save();
  ctx.font = `500 10.5px ${MONO_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of sim.foods) {
    const fadeOut = f.settled ? Math.max(0, 1 - f.settledAge / 9) : 1;
    const pulse = f.settled ? (0.5 + 0.2 * Math.sin(time * 3 + f.wobblePhase)) * fadeOut : 0.95;
    ctx.globalAlpha = pulse;
    ctx.shadowColor = f.glowColor;
    ctx.shadowBlur = 8;
    ctx.fillStyle = f.color;
    ctx.fillText(f.glyph, f.x, f.y);
  }
  ctx.restore();

  // 11. Depth-sorted bred jellyfish (favorite, mobs, babies)
  const sortedJellies = [...sim.jellyfish].sort((a, b) => a.zDepth - b.zDepth);
  for (const j of sortedJellies) {
    const isFocused = hasFocus && j.id === sim.focusedJellyfishId;
    const vitalityDim = 0.45 + 0.55 * (j.vitality / 100);
    let depthAlpha = (0.65 + j.zDepth * 0.35) * vitalityDim;
    if (hasFocus) {
      depthAlpha = isFocused ? 1.0 : depthAlpha * 0.3;
    }
    if (isFocused) {
      ctx.save();
      const ringRadius = j.isBaby ? 24 : 34 + j.stage * 3;
      const halo = ctx.createRadialGradient(j.x, j.y + 4, ringRadius * 0.2, j.x, j.y + 4, ringRadius * 1.45);
      halo.addColorStop(0, 'rgba(127, 246, 255, 0.08)');
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(j.x, j.y + 4, ringRadius * 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(127, 246, 255, 0.16)';
      ctx.lineWidth = 0.85 / sim.zoom;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(j.x, j.y + 4, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    renderVolumetricJellyfish(ctx, j, sim.time, sprites, depthAlpha);
  }

  // 12. Symbol reactions
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const r of sim.reactions) {
    ctx.globalAlpha = r.alpha;
    ctx.font = `500 ${Math.round(11 * r.scale)}px ${MONO_FONT_FAMILY}`;
    ctx.shadowColor = r.glowColor;
    ctx.shadowBlur = 8;
    ctx.fillStyle = r.color;
    ctx.fillText(r.glyph, r.x, r.y);
  }
  ctx.restore();

  if (isFramedView) {
    ctx.restore();
    ctx.save();
    ctx.strokeStyle =
      worldWidth < viewportWidth - 4 ? 'rgba(86, 218, 255, 0.22)' : 'rgba(56, 242, 255, 0.12)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
    ctx.restore();
  } else if (worldWidth > viewportWidth + 10) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.08)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
    ctx.restore();
  }

  ctx.restore();
}

function renderSeabed(
  ctx: CanvasRenderingContext2D,
  worldWidth: number,
  seabedY: number,
  color: string,
  glow: string
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(0, seabedY - 22, 0, seabedY + 42);
  grad.addColorStop(0, 'rgba(6, 22, 42, 0)');
  grad.addColorStop(0.5, 'rgba(6, 20, 38, 0.52)');
  grad.addColorStop(1, 'rgba(2, 6, 14, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(-20, seabedY - 22, worldWidth + 40, 72);

  // Distant trench ridge silhouette behind primary seabed
  ctx.font = `400 9px ${MONO_FONT_FAMILY}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1b4163';
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.34;
  const distCharW = ctx.measureText('_').width;
  const distRepeats = Math.ceil((worldWidth + 60) / (DISTANT_RIDGE_PATTERN.length * distCharW)) + 1;
  ctx.fillText(DISTANT_RIDGE_PATTERN.repeat(distRepeats), -24, seabedY - 11);

  ctx.font = `400 10px ${MONO_FONT_FAMILY}`;
  ctx.fillStyle = color;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 5;
  ctx.globalAlpha = 0.6;

  const charW = ctx.measureText('_').width;
  const repeatCount = Math.ceil((worldWidth + 40) / (SEABED_PATTERN.length * charW)) + 1;
  const fullLine = SEABED_PATTERN.repeat(repeatCount);
  ctx.fillText(fullLine, -12, seabedY + 6);
  ctx.restore();
}

function renderSeabedVent(
  ctx: CanvasRenderingContext2D,
  vent: SeabedVent,
  worldWidth: number,
  seabedY: number,
  time: number
): void {
  const vx = vent.xRatio * worldWidth;
  const vy = seabedY + 1;
  const shimmer = 0.12 + 0.08 * Math.sin(time * 1.1 + vent.phaseOffset);

  ctx.save();
  const aura = ctx.createRadialGradient(vx, vy - 2, 2, vx, vy - 2, 24);
  aura.addColorStop(0, `rgba(92, 198, 214, ${shimmer.toFixed(3)})`);
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(vx, vy - 2, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `500 9.5px ${MONO_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#487494';
  ctx.shadowColor = 'rgba(72, 130, 170, 0.35)';
  ctx.shadowBlur = 4;
  ctx.globalAlpha = 0.68;
  ctx.fillText(vent.contour, vx, vy + 2);
  ctx.restore();
}

function renderTubeWormCluster(
  ctx: CanvasRenderingContext2D,
  sim: TankSimulationState,
  cluster: TubeWormCluster,
  worldWidth: number,
  seabedY: number,
  time: number,
  sprites: SpriteCache
): void {
  const baseX = cluster.xRatio * worldWidth;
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
      ctx.save();
      ctx.globalAlpha = isPlume ? (cluster.retractFactor > 0.3 ? 0.58 : 0.86) : 0.62;
      ctx.drawImage(
        glyphSprite.canvas,
        x - glyphSprite.logicalWidth * 0.5,
        y - glyphSprite.logicalHeight * 0.5,
        glyphSprite.logicalWidth,
        glyphSprite.logicalHeight
      );
      ctx.restore();
    }
  }
}

function renderCoralFan(
  ctx: CanvasRenderingContext2D,
  fan: CoralFan,
  worldWidth: number,
  seabedY: number,
  time: number
): void {
  const bx = fan.xRatio * worldWidth;
  const by = seabedY + 2;
  const sway = Math.sin(time * 0.55 + fan.phaseOffset) * 2.6;

  ctx.save();
  ctx.strokeStyle = fan.color;
  ctx.shadowColor = fan.glowColor;
  ctx.shadowBlur = 6;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.44;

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

    // Fine lacy cross-twigs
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
  worldWidth: number,
  seabedY: number,
  time: number,
  sprites: SpriteCache
): void {
  const baseX = cluster.xRatio * worldWidth;
  const emerge = Math.max(0.14, 1 - cluster.retractFactor * 0.86);

  for (const eel of cluster.eels) {
    const rootX = baseX + eel.offsetX;
    const curr = sampleCurrentAt(sim, rootX, seabedY - 12);

    // Tiny sandy burrow rim on seafloor
    ctx.save();
    ctx.font = `400 7px ${MONO_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4f7a96';
    ctx.globalAlpha = 0.45;
    ctx.fillText('._.', rootX, seabedY + 3);
    ctx.restore();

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
      ctx.save();
      ctx.globalAlpha = isHead ? 0.9 : 0.72;
      ctx.drawImage(
        glyphSprite.canvas,
        x - glyphSprite.logicalWidth * 0.5,
        y - glyphSprite.logicalHeight * 0.5,
        glyphSprite.logicalWidth,
        glyphSprite.logicalHeight
      );
      ctx.restore();
    }
  }
}

function renderAmbientAnemone(
  ctx: CanvasRenderingContext2D,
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
      ctx.save();
      ctx.globalAlpha = isTip ? 0.9 : 0.72;
      ctx.translate(curr.x, curr.y);
      ctx.rotate(angle);
      ctx.drawImage(
        glyphSprite.canvas,
        -glyphSprite.logicalWidth * 0.5,
        -glyphSprite.logicalHeight * 0.5,
        glyphSprite.logicalWidth,
        glyphSprite.logicalHeight
      );
      ctx.restore();
    }
  }
}

function renderAmbientFish(
  ctx: CanvasRenderingContext2D,
  f: AmbientFishEntity,
  sprites: SpriteCache
): void {
  const facingRight = Math.cos(f.angle) >= 0;
  // Articulated spine segments from nose to tail (no rigid box stretching!)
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
  const depthAlpha = 0.55 + f.zDepth * 0.32;
  const depthScale = 0.78 + f.zDepth * 0.22;

  // Pitch tilt: keep upright orientation when swimming left or right
  const baseTilt = facingRight ? f.angle : f.angle - Math.PI;
  const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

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

    ctx.save();
    ctx.globalAlpha = depthAlpha;
    ctx.translate(wx, wy);
    ctx.rotate(wrappedTilt + segSlope);
    ctx.scale(depthScale, depthScale);
    ctx.drawImage(
      glyphSprite.canvas,
      -glyphSprite.logicalWidth * 0.5,
      -glyphSprite.logicalHeight * 0.5,
      glyphSprite.logicalWidth,
      glyphSprite.logicalHeight
    );
    ctx.restore();
  }

  if (f.isLanternfish) {
    // Ventral bioluminescent photophore dots along the belly
    const dots = [4.0, 0.8, -2.6];
    const pulse = 0.55 + 0.35 * Math.sin(f.swimPhase * 0.6 + f.wanderSeed);
    for (let dIdx = 0; dIdx < dots.length; dIdx++) {
      const s = dots[dIdx];
      const wave = Math.sin(f.swimPhase - (0.5 + dIdx * 0.55)) * (0.4 + dIdx * 0.45);
      const wx = f.x + fwdX * s * depthScale + perpX * (wave + 3.1 * depthScale);
      const wy = f.y + fwdY * s * depthScale + perpY * (wave + 3.1 * depthScale);
      const dotSp = sprites.getGlyph('·', '#a8fbff', 'rgba(110, 245, 255, 0.85)', 6.0, 6.5);
      ctx.save();
      ctx.globalAlpha = depthAlpha * pulse;
      ctx.drawImage(
        dotSp.canvas,
        wx - dotSp.logicalWidth * 0.5,
        wy - dotSp.logicalHeight * 0.5,
        dotSp.logicalWidth,
        dotSp.logicalHeight
      );
      ctx.restore();
    }
  }
}

function renderAmbientShrimp(
  ctx: CanvasRenderingContext2D,
  s: AmbientShrimpEntity,
  sprites: SpriteCache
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

  // Posture curl: tucked C-curl on dart, slight forward probe when foraging
  const curl = isDarting ? 0.9 : isForaging ? 0.25 : isSwimming ? -0.15 : 0.08;
  const antSweep = Math.sin(s.antennaPhase) * (isForaging ? 1.8 : 0.9);
  const antProbe = Math.cos(s.antennaPhase * 1.15) * (isForaging ? 1.5 : 0.65);

  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.pitchAngle);
  ctx.globalAlpha = 0.92;

  // Translucent sakura-shrimp internal carapace glow
  const bodyAura = ctx.createRadialGradient(dir * 2.5, -1.2, 1, dir * 2.5, -1.2, 14);
  bodyAura.addColorStop(0, 'rgba(248, 152, 136, 0.16)');
  bodyAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bodyAura;
  ctx.beginPath();
  ctx.arc(dir * 2.5, -1.2, 14, 0, Math.PI * 2);
  ctx.fill();

  // Long sweeping whip-like dorsal antenna + probing forward antennule
  ctx.save();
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
  ctx.restore();

  // Jointed pereiopods (walking legs) & tiny feeding chelae
  ctx.save();
  ctx.strokeStyle = 'rgba(229, 136, 126, 0.72)';
  ctx.lineWidth = 0.85;
  ctx.lineCap = 'round';
  const legBases = [6.2, 3.6, 1.0, -1.6];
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
      // Front feeding claws reach forward & peck at seabed detritus
      footOffsetX = dir * (2.6 + Math.max(0, Math.sin(s.antennaPhase * 1.4)) * 1.5);
      footOffsetY = 3.5;
    }
    const kneeX = bx + dir * 0.9 + footOffsetX * 0.35;
    const kneeY = 1.1;
    ctx.beginPath();
    ctx.moveTo(bx, -0.3);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(bx + footOffsetX, footOffsetY);
    ctx.stroke();
  }
  ctx.restore();

  // Articulated carapace + curved segmented abdomen + flared tail fan
  const tailFanSpread = isDarting ? 2.5 : isSwimming ? 1.5 : 1.25;
  const spineGlyphs = [
    // Sharp rostrum beak & slanted forehead ridge
    { char: dir === 1 ? '>' : '<', dx: dir * 11.4, dy: -1.1, col: hiColor, size: 5.2, blur: 4 },
    { char: dir === 1 ? '\\' : '/', dx: dir * 8.6, dy: -1.8, col: ridgeCol, size: 5.5, blur: 4 },
    // Cephalothorax shield & dorsal ridge
    { char: '-', dx: dir * 5.4, dy: -2.4, col: ridgeCol, size: 6.2, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: dir * 3.4, dy: -1.1, col: carapaceCol, size: 6.6, blur: 4 },
    // Articulated abdomen segments stepping into natural arch
    { char: dir === 1 ? ')' : '(', dx: dir * 0.6, dy: -1.0 + curl * 0.3, col: ridgeCol, size: 6.3, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 2.3, dy: -0.4 + curl * 0.9, col: carapaceCol, size: 6.0, blur: 4 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 5.0, dy: 0.5 + curl * 1.7, col: carapaceCol, size: 5.6, blur: 3.5 },
    { char: dir === 1 ? ')' : '(', dx: -dir * 7.6, dy: 1.5 + curl * 2.7, col: tailCol, size: 5.1, blur: 3.5 },
    // Fanned uropod tail blades opening outward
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
    ctx.drawImage(
      sprite.canvas,
      part.dx - sprite.logicalWidth * 0.5,
      part.dy - sprite.logicalHeight * 0.5,
      sprite.logicalWidth,
      sprite.logicalHeight
    );
  }

  // Prominent stalked dark eye with glossy specular glint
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
}

function renderSardine(
  ctx: CanvasRenderingContext2D,
  s: SardineEntity,
  sprites: SpriteCache
): void {
  const facingRight = Math.cos(s.angle) >= 0;
  const fwdX = Math.cos(s.angle);
  const fwdY = Math.sin(s.angle);
  const perpX = -fwdY;
  const perpY = fwdX;
  const baseTilt = facingRight ? s.angle : s.angle - Math.PI;
  const wrappedTilt = Math.atan2(Math.sin(baseTilt), Math.cos(baseTilt));

  // Silver flank flashes brightly as fish banks or dashes
  const bankFlash = Math.pow(Math.max(0, Math.sin(s.shimmerPhase) * 0.5 + 0.5), 2.4);
  const scaleY = Math.max(0.58, 1 - Math.abs(s.bankAngle) * 0.45);
  const bodyCol = bankFlash > 0.62 ? '#e6f7ff' : bankFlash > 0.32 ? '#a5d6f5' : '#6ca6d4';
  const tailCol = '#7eb6e0';
  const glow = bankFlash > 0.55 ? 'rgba(210, 245, 255, 0.65)' : 'rgba(108, 166, 212, 0.4)';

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

  const depthAlpha = (0.58 + s.zDepth * 0.32) * (0.82 + bankFlash * 0.18);
  const sc = s.scale * (0.76 + s.zDepth * 0.2);

  for (const seg of segments) {
    const wave = Math.sin(s.swimPhase - seg.lag) * seg.amp;
    const wx = s.x + fwdX * seg.s * sc + perpX * wave;
    const wy = s.y + fwdY * seg.s * sc + perpY * wave;
    const segSlope = Math.cos(s.swimPhase - seg.lag) * seg.amp * 0.09;

    const sp = sprites.getGlyph(seg.char, seg.col, glow, 5.8, bankFlash > 0.55 ? 6.5 : 4.2);
    ctx.save();
    ctx.globalAlpha = depthAlpha;
    ctx.translate(wx, wy);
    ctx.rotate(wrappedTilt + segSlope);
    ctx.scale(sc, sc * scaleY);
    ctx.drawImage(
      sp.canvas,
      -sp.logicalWidth * 0.5,
      -sp.logicalHeight * 0.5,
      sp.logicalWidth,
      sp.logicalHeight
    );
    ctx.restore();
  }
}

function renderFishingEvent(
  ctx: CanvasRenderingContext2D,
  fe: FishingLineState,
  zoom: number,
  sprites: SpriteCache
): void {
  const isTaut = fe.phase === 'hooked' || fe.phase === 'reeling';

  // Water surface meniscus ripple around line entry
  ctx.save();
  const surfRipple = 0.24 + 0.14 * Math.sin(fe.lineSwayPhase * 2.2);
  ctx.strokeStyle = `rgba(176, 232, 255, ${surfRipple.toFixed(3)})`;
  ctx.lineWidth = 0.9 / zoom;
  ctx.beginPath();
  ctx.ellipse(fe.x, 9, isTaut ? 11 : 7, 2.2, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Fine monofilament line descending from surface to hook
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

  // Tiny split-shot sinker above the hook
  const sinkerSp = sprites.getGlyph('·', '#8eb6d4', 'rgba(142, 182, 212, 0.45)', 7.0, 3.0);
  ctx.save();
  ctx.globalAlpha = 0.78;
  ctx.drawImage(
    sinkerSp.canvas,
    fe.hookX - sinkerSp.logicalWidth * 0.5,
    fe.hookY - 12 - sinkerSp.logicalHeight * 0.5,
    sinkerSp.logicalWidth,
    sinkerSp.logicalHeight
  );

  // Curved steel J-hook
  const hookSp = sprites.getGlyph('¿', '#c8e4f7', 'rgba(180, 228, 255, 0.65)', 7.2, 4.5);
  ctx.globalAlpha = 0.92;
  ctx.drawImage(
    hookSp.canvas,
    fe.hookX - hookSp.logicalWidth * 0.5,
    fe.hookY - hookSp.logicalHeight * 0.5,
    hookSp.logicalWidth,
    hookSp.logicalHeight
  );

  // Tiny glinting lure/bait when waiting for a bite
  if (fe.phase === 'lowering' || fe.phase === 'waiting') {
    const glintAlpha = 0.55 + 0.35 * Math.sin(fe.lureGlint);
    const baitSp = sprites.getGlyph('✦', '#ffe8a8', 'rgba(255, 226, 138, 0.85)', 6.0, 6.5);
    ctx.globalAlpha = glintAlpha;
    ctx.drawImage(
      baitSp.canvas,
      fe.hookX + 1.5 - baitSp.logicalWidth * 0.5,
      fe.hookY + 2.5 - baitSp.logicalHeight * 0.5,
      baitSp.logicalWidth,
      baitSp.logicalHeight
    );
  }
  ctx.restore();
}

function renderPhantomDrifter(
  ctx: CanvasRenderingContext2D,
  p: PhantomDrifterEntity,
  sprites: SpriteCache
): void {
  const depthAlpha = 0.56 + p.zDepth * 0.34;
  // Translucent pelagic sea angel (clione) with rhythmic flapping wings & warm glowing heart
  const flap = Math.sin(p.phase);
  const wingSpread = 7.5 + flap * 3.8;
  const wingY = -1.5 - flap * 2.4;
  const tilt = Math.cos(p.angle) >= 0 ? 0.14 : -0.14;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(tilt);
  ctx.scale(p.scale, p.scale);

  const aura = ctx.createRadialGradient(0, -1, 1.5, 0, -1, 16);
  aura.addColorStop(0, 'rgba(255, 198, 218, 0.24)');
  aura.addColorStop(0.6, 'rgba(176, 212, 255, 0.08)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -1, 16, 0, Math.PI * 2);
  ctx.fill();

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
    ctx.drawImage(
      sp.canvas,
      part.dx - sp.logicalWidth * 0.5,
      part.dy - sp.logicalHeight * 0.5,
      sp.logicalWidth,
      sp.logicalHeight
    );
  }
  ctx.restore();
}

function renderRareVisitor(
  ctx: CanvasRenderingContext2D,
  v: RareVisitorEntity,
  sprites: SpriteCache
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

    // Soft bioluminescent lure glow ahead of the angler's mouth
    ctx.save();
    const aura = ctx.createRadialGradient(lureX, lureY, 1.5, lureX, lureY, 22);
    aura.addColorStop(0, 'rgba(162, 248, 255, 0.42)');
    aura.addColorStop(0.6, 'rgba(120, 210, 245, 0.14)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(lureX, lureY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const tailWave = Math.sin(v.swimPhase) * 2.2;
    const cells = [
      // Curved illicium stalk + glowing esca lure
      { char: dir === 1 ? '/' : '\\', dx: dir * 13, dy: -9.5, col: bodyCol, blur: 3 },
      { char: '~', dx: dir * 19.5, dy: -10.5 + lureSwirlY * 0.4, col: bodyCol, blur: 3 },
      { char: '✦', dx: dir * 25 + lureSwirlX, dy: -4 + lureSwirlY, col: '#b8fcff', blur: 9 },
      // Head, eye, gaping jaw with sharp teeth
      { char: '_', dx: dir * 8, dy: -6, col: bodyCol, blur: 4 },
      { char: '°', dx: dir * 7.5, dy: -2, col: toothCol, blur: 6 },
      { char: dir === 1 ? '(' : ')', dx: 0, dy: -4, col: bodyCol, blur: 4 },
      { char: dir === 1 ? ')' : '(', dx: -dir * 8, dy: -3, col: bodyCol, blur: 4 },
      { char: dir === 1 ? '<' : '>', dx: dir * 11, dy: 2.5, col: toothCol, blur: 5 },
      { char: '^', dx: dir * 9.5, dy: 5.2, col: toothCol, blur: 4 },
      { char: '_', dx: dir * 2, dy: 6.5, col: bodyCol, blur: 4 },
      // Fin & swaying tail
      { char: '~', dx: -dir * 3, dy: 2.5, col: bodyCol, blur: 3 },
      { char: dir === 1 ? '=' : '=', dx: -dir * 13, dy: tailWave * 0.4, col: bodyCol, blur: 4 },
      { char: dir === 1 ? '<' : '>', dx: -dir * 18.5, dy: tailWave, col: bodyCol, blur: 4 },
    ];

    ctx.save();
    ctx.globalAlpha = 0.86;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, c.blur);
      ctx.drawImage(
        sprite.canvas,
        v.x + c.dx - sprite.logicalWidth * 0.5,
        v.y + c.dy - sprite.logicalHeight * 0.5,
        sprite.logicalWidth,
        sprite.logicalHeight
      );
    }
    ctx.restore();
    return;
  }

  if (v.kind === 'sunfish') {
    const dir = v.facing;
    const bodyCol = '#84bed9';
    const hiCol = '#c8eeff';
    const glow = 'rgba(132, 190, 217, 0.42)';
    const finSwing = Math.sin(v.swimPhase) * 2.8;

    const cells = [
      // Sculling tall dorsal fin
      { char: dir === 1 ? '/' : '\\', dx: -dir * 2.5 + finSwing * 0.6, dy: -19, col: hiCol },
      { char: '|', dx: -dir * 2.5 + finSwing * 0.35, dy: -13.5, col: bodyCol },
      // Tall laterally compressed disk body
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
      // Sculling tall anal fin
      { char: '|', dx: -dir * 2.5 - finSwing * 0.35, dy: 13.5, col: bodyCol },
      { char: dir === 1 ? '\\' : '/', dx: -dir * 2.5 - finSwing * 0.6, dy: 19, col: hiCol },
    ];

    ctx.save();
    ctx.globalAlpha = 0.82;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, 5.0);
      ctx.drawImage(
        sprite.canvas,
        v.x + c.dx - sprite.logicalWidth * 0.5,
        v.y + c.dy - sprite.logicalHeight * 0.5,
        sprite.logicalWidth,
        sprite.logicalHeight
      );
    }
    ctx.restore();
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
      // Gliding cephalic lobes & eye
      { char: dir === 1 ? '>' : '<', dx: dir * 16, dy: 0.5, col: hiCol, blur: 5.5 },
      { char: '°', dx: dir * 10.5, dy: -2.0, col: hiCol, blur: 6 },
      { char: '=', dx: dir * 6, dy: 0, col: wingCol, blur: 4.5 },
      { char: '=', dx: -dir * 2, dy: 0, col: wingCol, blur: 4.5 },
      { char: '-', dx: -dir * 9.5, dy: 0.5, col: tailCol, blur: 4 },
      // Sweeping diamond pectoral wings (upper & lower silhouettes waving smoothly)
      { char: dir === 1 ? '/' : '\\', dx: dir * 3, dy: -5.5 + flapMid * 0.55, col: wingCol, blur: 4.5 },
      { char: '~', dx: -dir * 2, dy: -10.5 + flapUpper, col: hiCol, blur: 5.5 },
      { char: dir === 1 ? '\\' : '/', dx: -dir * 7, dy: -6.2 + flapMid * 0.65, col: wingCol, blur: 4.5 },
      { char: dir === 1 ? '\\' : '/', dx: dir * 3, dy: 6.2 - flapMid * 0.55, col: wingCol, blur: 4.5 },
      { char: '~', dx: -dir * 2, dy: 11.0 - flapUpper, col: hiCol, blur: 5.5 },
      { char: dir === 1 ? '/' : '\\', dx: -dir * 7, dy: 6.8 - flapMid * 0.65, col: wingCol, blur: 4.5 },
      // Trailing whip tail
      { char: '~', dx: -dir * 16, dy: 0.8 + Math.sin(v.swimPhase - 1.4) * 1.4, col: tailCol, blur: 3.5 },
      { char: '-', dx: -dir * 22.5, dy: 1.0 + Math.sin(v.swimPhase - 2.0) * 2.0, col: tailCol, blur: 3 },
      { char: '·', dx: -dir * 28, dy: 1.2 + Math.sin(v.swimPhase - 2.5) * 2.4, col: hiCol, blur: 3 },
    ];

    ctx.save();
    ctx.globalAlpha = 0.84;
    for (const c of cells) {
      const sprite = sprites.getGlyph(c.char, c.col, glow, 7.6, c.blur);
      ctx.drawImage(
        sprite.canvas,
        v.x + c.dx - sprite.logicalWidth * 0.5,
        v.y + c.dy - sprite.logicalHeight * 0.5,
        sprite.logicalWidth,
        sprite.logicalHeight
      );
    }
    ctx.restore();
    return;
  }

  if (v.kind === 'tuna') {
    // Sleek thunniform bluefin tuna: rigid muscular torso, finlets, rapid forked crescent tail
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
          { char: '/', s: 7, dy: -7.8, amp: 0.3, lag: 0.6, col: backCol, size: 7.4 }, // dorsal fin
          { char: '=', s: 5, dy: -2.4, amp: 0.35, lag: 0.65, col: backCol, size: 8.0 },
          { char: '=', s: 5, dy: 2.8, amp: 0.35, lag: 0.65, col: silverCol, size: 8.0 },
          { char: '\\', s: 4, dy: 6.4, amp: 0.4, lag: 0.7, col: flankCol, size: 6.8 }, // pectoral/pelvic
          { char: '=', s: -3, dy: -1.6, amp: 0.65, lag: 1.1, col: backCol, size: 7.8 },
          { char: '=', s: -3, dy: 2.2, amp: 0.65, lag: 1.1, col: silverCol, size: 7.8 },
          { char: '\'', s: -9, dy: -4.2, amp: 1.1, lag: 1.5, col: backCol, size: 6.2 }, // dorsal finlet
          { char: '\'', s: -14, dy: -3.5, amp: 1.6, lag: 1.9, col: backCol, size: 6.0 },
          { char: '-', s: -12, dy: 0.2, amp: 1.4, lag: 1.8, col: flankCol, size: 7.6 },
          { char: '-', s: -19, dy: 0.2, amp: 2.6, lag: 2.4, col: flankCol, size: 7.2 },
          { char: '/', s: -25.5, dy: -4.6, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 }, // crescent tail upper
          { char: '\\', s: -25.5, dy: 4.8, amp: 4.5, lag: 3.0, col: silverCol, size: 7.8 }, // crescent tail lower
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

    ctx.save();
    ctx.globalAlpha = 0.9;
    for (const seg of segments) {
      const wave = Math.sin(v.swimPhase - seg.lag) * seg.amp;
      const wx = v.x + fwdX * seg.s + perpX * (seg.dy + wave);
      const wy = v.y + fwdY * seg.s + perpY * (seg.dy + wave);
      const segSlope = Math.cos(v.swimPhase - seg.lag) * seg.amp * 0.05;

      const sp = sprites.getGlyph(seg.char, seg.col, glow, seg.size, 5.5);
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(wrappedTilt + segSlope);
      ctx.drawImage(
        sp.canvas,
        -sp.logicalWidth * 0.5,
        -sp.logicalHeight * 0.5,
        sp.logicalWidth,
        sp.logicalHeight
      );
      ctx.restore();
    }
    ctx.restore();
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
      // Far-side peeking pectoral flipper
      {
        char: '~',
        dx: dir * 10.5,
        dy: -5.2 - Math.max(0, -flap) * 2.8,
        col: flipperCol,
        size: 6.8,
        blur: 3.5,
      },
      // Domed scute carapace arch & shell rim
      { char: '_', dx: -dir * 3.5, dy: -8.6, col: shellHiCol, size: 7.4, blur: 4.5 },
      { char: '_', dx: dir * 3.0, dy: -8.6, col: shellHiCol, size: 7.4, blur: 4.5 },
      {
        char: dir === 1 ? '\\' : '/',
        dx: dir * 9.0,
        dy: -5.0,
        col: shellCol,
        size: 7.6,
        blur: 4.5,
      },
      {
        char: dir === 1 ? '/' : '\\',
        dx: -dir * 9.8,
        dy: -4.8,
        col: shellCol,
        size: 7.6,
        blur: 4.5,
      },
      { char: '#', dx: dir * 2.2, dy: -3.2, col: shellHiCol, size: 7.8, blur: 5.0 },
      { char: '=', dx: -dir * 4.2, dy: -3.2, col: shellCol, size: 7.6, blur: 4.5 },
      {
        char: dir === 1 ? ')' : '(',
        dx: dir * 10.6,
        dy: -0.2,
        col: shellCol,
        size: 7.8,
        blur: 4.5,
      },
      {
        char: dir === 1 ? '(' : ')',
        dx: -dir * 11.4,
        dy: 0.0,
        col: shellCol,
        size: 7.6,
        blur: 4.5,
      },
      { char: '=', dx: -dir * 5.2, dy: 2.4, col: flipperCol, size: 7.2, blur: 4.0 },
      { char: '=', dx: 0, dy: 2.6, col: shellCol, size: 7.4, blur: 4.0 },
      { char: '=', dx: dir * 5.4, dy: 2.2, col: flipperCol, size: 7.2, blur: 4.0 },
      // Extended head, eye & gentle beak
      { char: '-', dx: dir * 13.8, dy: -1.5, col: shellHiCol, size: 7.2, blur: 4.5 },
      { char: '°', dx: dir * 17.6, dy: -2.4, col: eyeCol, size: 7.8, blur: 6.5 },
      { char: '_', dx: dir * 17.2, dy: 0.5, col: flipperCol, size: 6.8, blur: 4.0 },
      {
        char: dir === 1 ? '>' : '<',
        dx: dir * 20.6,
        dy: -1.3,
        col: shellHiCol,
        size: 7.4,
        blur: 5.0,
      },
      // Sweeping front pectoral flipper
      {
        char: '~',
        dx: dir * 7.8,
        dy: 3.4 + flap * 2.0,
        col: shellHiCol,
        size: 7.4,
        blur: 4.5,
      },
      {
        char: dir === 1 ? '/' : '\\',
        dx: dir * (5.2 - flap * 2.2),
        dy: 7.0 + flap * 4.8,
        col: flipperCol,
        size: 7.8,
        blur: 4.5,
      },
      // Trailing rear flipper & short tail
      { char: '-', dx: -dir * 14.8, dy: 0.5, col: flipperCol, size: 6.6, blur: 3.5 },
      {
        char: dir === 1 ? '/' : '\\',
        dx: -dir * 14.2,
        dy: 3.6 - flap * 1.6,
        col: flipperCol,
        size: 7.2,
        blur: 4.0,
      },
    ];

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(wrappedTilt);
    ctx.globalAlpha = 0.88;
    for (const c of cells) {
      const sp = sprites.getGlyph(c.char, c.col, glow, c.size, c.blur);
      ctx.drawImage(
        sp.canvas,
        c.dx - sp.logicalWidth * 0.5,
        c.dy - sp.logicalHeight * 0.5,
        sp.logicalWidth,
        sp.logicalHeight
      );
    }
    ctx.restore();
    return;
  }

  // Rare Shark: articulated S-wave spine gliding briskly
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
        { char: '/', s: 4, dy: -7.5, amp: 1.0, lag: 1.3, col: bellyCol }, // dorsal fin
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
        { char: '\\', s: 4, dy: -7.5, amp: 1.0, lag: 1.3, col: bellyCol }, // dorsal fin
        { char: '=', s: 2, dy: 0, amp: 1.2, lag: 1.4, col: bodyCol },
        { char: '=', s: -5, dy: 0, amp: 2.0, lag: 1.9, col: bodyCol },
        { char: '-', s: -12, dy: 0, amp: 3.2, lag: 2.5, col: bodyCol },
        { char: '-', s: -19, dy: 0, amp: 4.5, lag: 3.1, col: bodyCol },
        { char: '<', s: -25, dy: -2.2, amp: 6.2, lag: 3.8, col: bellyCol },
        { char: '<', s: -25, dy: 2.6, amp: 6.2, lag: 3.8, col: bodyCol },
      ];

  ctx.save();
  ctx.globalAlpha = 0.88;
  for (const seg of spine) {
    const wave = Math.sin(v.swimPhase - seg.lag) * seg.amp;
    const wx = v.x + fwdX * seg.s + perpX * (seg.dy + wave);
    const wy = v.y + fwdY * seg.s + perpY * (seg.dy + wave);
    const segSlope = Math.cos(v.swimPhase - seg.lag) * seg.amp * 0.06;

    const sprite = sprites.getGlyph(seg.char, seg.col, glow, 8.2, 5.5);
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(wrappedTilt + segSlope);
    ctx.drawImage(
      sprite.canvas,
      -sprite.logicalWidth * 0.5,
      -sprite.logicalHeight * 0.5,
      sprite.logicalWidth,
      sprite.logicalHeight
    );
    ctx.restore();
  }
  ctx.restore();
}

function renderTentacleStrand(
  ctx: CanvasRenderingContext2D,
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
  for (let k = 1; k < nodes.length; k++) {
    const prev = nodes[k - 1];
    const curr = nodes[k];
    const rawAngle = Math.atan2(curr.y - prev.y, curr.x - prev.x) - Math.PI / 2;
    const wrapped = Math.atan2(Math.sin(rawAngle), Math.cos(rawAngle));
    const segAngle = Math.max(-0.78, Math.min(0.78, wrapped));
    const char = strand.glyphs[k - 1] ?? '·';
    const progress = k / nodes.length;
    const lengthFade = Math.pow(1 - progress * 0.72, 1.25);
    const layerDim = strand.depthLayer === 'back' ? 0.56 : 0.92;

    const glyphSprite = sprites.getGlyph(
      char,
      strand.isOralArm ? primaryColor : tentacleColor,
      tentacleGlow,
      fontSize,
      6
    );

    ctx.save();
    ctx.globalAlpha = baseOpacity * lengthFade * layerDim;
    ctx.translate(curr.x, curr.y);
    ctx.rotate(segAngle);
    ctx.scale(effScale, effScale);
    ctx.drawImage(
      glyphSprite.canvas,
      -glyphSprite.logicalWidth * 0.5,
      -glyphSprite.logicalHeight * 0.5,
      glyphSprite.logicalWidth,
      glyphSprite.logicalHeight
    );
    ctx.restore();
  }
}

function renderVolumetricJellyfish(
  ctx: CanvasRenderingContext2D,
  j: JellyfishEntity,
  time: number,
  sprites: SpriteCache,
  opacity: number
): void {
  const design = getJellyfishDesign(j);
  const palette = CREATURE_PALETTES[j.paletteId];
  const tilt = computeJellyfishTilt(j);
  const effScale = getEffectiveJellyfishScale(j);

  ctx.save();

  for (const strand of j.tentacles) {
    if (strand.depthLayer === 'back') {
      renderTentacleStrand(
        ctx,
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

    ctx.save();
    ctx.globalAlpha = opacity * curveShade;
    ctx.translate(pos.x, pos.y);
    ctx.rotate(tilt);
    ctx.scale(effScale, effScale);
    ctx.drawImage(
      glyphSprite.canvas,
      -glyphSprite.logicalWidth * 0.5,
      -glyphSprite.logicalHeight * 0.5,
      glyphSprite.logicalWidth,
      glyphSprite.logicalHeight
    );
    ctx.restore();
  }

  const { stretchX, stretchY } = evaluateBellMorph(j.pulsePhase, 0.5);
  const auraRx = Math.max(2, design.bellWidth * 0.52 * effScale * stretchX * (1 - j.tuckFactor * 0.22));
  const auraRy = Math.max(2, design.bellHeight * 0.54 * effScale * stretchY * (1 - j.tuckFactor * 0.16));

  ctx.save();
  ctx.translate(j.x, j.y);
  ctx.rotate(tilt);
  ctx.scale(1, auraRy / auraRx);
  const pulseLumen = j.pulsePhase >= 0.04 && j.pulsePhase <= 0.34
    ? 1 + Math.sin(((j.pulsePhase - 0.04) / 0.3) * Math.PI) * 0.35
    : 1;
  const baseGlowAlpha = Math.min(0.4, (j.isFavorite ? 0.28 : 0.2) * pulseLumen);
  const auraGrad = ctx.createRadialGradient(0, -auraRx * 0.12, auraRx * 0.08, 0, 0, auraRx);
  auraGrad.addColorStop(0, palette.glow.replace(/[\d.]+\)$/, `${baseGlowAlpha.toFixed(2)})`));
  auraGrad.addColorStop(0.65, palette.tentacleGlow.replace(/[\d.]+\)$/, '0.1)'));
  auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = opacity;
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(0, 0, auraRx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (const cell of design.bellCells) {
    if (cell.depthLayer !== 'core') continue;
    const pos = transformBellPoint(j, design, cell.nx, cell.ny, time, 'core');
    const glyphSprite = sprites.getGlyph(cell.char, palette.secondary, palette.glow, design.fontSize, 8.5);

    ctx.save();
    ctx.globalAlpha = opacity * 0.92;
    ctx.translate(pos.x, pos.y);
    ctx.rotate(tilt);
    ctx.scale(effScale, effScale);
    ctx.drawImage(
      glyphSprite.canvas,
      -glyphSprite.logicalWidth * 0.5,
      -glyphSprite.logicalHeight * 0.5,
      glyphSprite.logicalWidth,
      glyphSprite.logicalHeight
    );
    ctx.restore();
  }

  for (const strand of j.tentacles) {
    if (strand.depthLayer === 'front') {
      renderTentacleStrand(
        ctx,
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

    ctx.save();
    ctx.globalAlpha = opacity * radialShade;
    ctx.translate(pos.x, pos.y);
    ctx.rotate(tilt);
    ctx.scale(effScale, effScale);
    ctx.drawImage(
      glyphSprite.canvas,
      -glyphSprite.logicalWidth * 0.5,
      -glyphSprite.logicalHeight * 0.5,
      glyphSprite.logicalWidth,
      glyphSprite.logicalHeight
    );
    ctx.restore();
  }

  ctx.restore();
}

function renderCorpse(
  ctx: CanvasRenderingContext2D,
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
    const w = glyphSprite.logicalWidth * scale;
    const h = glyphSprite.logicalHeight * scale;
    ctx.drawImage(glyphSprite.canvas, lx - w * 0.5, ly - h * 0.5, w, h);
  }

  const limpChars = [';', ':', '.', '·'];
  for (let i = 0; i < limpChars.length; i++) {
    const glyphSprite = sprites.getGlyph(limpChars[i], '#4b657a', deadGlow, design.fontSize, 2.0);
    const w = glyphSprite.logicalWidth * scale;
    const h = glyphSprite.logicalHeight * scale;
    const lx = (i % 2 === 0 ? -3 : 3) + i * 1.4;
    const ly = bellH * 0.35 + (i + 1) * 4.2;
    ctx.drawImage(glyphSprite.canvas, lx - w * 0.5, ly - h * 0.5, w, h);
  }

  ctx.restore();
}
