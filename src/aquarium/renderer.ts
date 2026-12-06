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
  CorpseEntity,
  JellyfishEntity,
  PersistedState,
  RareVisitorEntity,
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

  // 1. Deep-sea gradient backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, viewportHeight);
  bgGrad.addColorStop(0, theme.bgTop);
  bgGrad.addColorStop(0.55, theme.bgMid);
  bgGrad.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, viewportWidth, viewportHeight);

  // 2. Camera zoom/pan + burn-in shift
  ctx.save();
  ctx.translate(viewportWidth * 0.5 + pixelShift.x, viewportHeight * 0.5 + pixelShift.y);
  ctx.scale(sim.zoom, sim.zoom);
  ctx.translate(-sim.cameraX, -sim.cameraY);

  if (sim.zoom < 0.98 || worldWidth > viewportWidth + 10) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 242, 255, 0.08)';
    ctx.lineWidth = 1 / sim.zoom;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
    ctx.restore();
  }

  // 3. Pelagic light shafts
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

  // 5. Distant abyssal ridge & foreground seabed ASCII contour
  renderSeabed(ctx, worldWidth, seabedY, theme.seabedColor, theme.seabedGlow);

  // 5b. Seabed cold-seep fissures
  for (const vent of sim.seabedVents) {
    renderSeabedVent(ctx, vent, worldWidth, seabedY, time);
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

  // 9. Non-breeding articulated S-wave deep-sea lanternfish & seabed shrimp
  for (const s of sim.ambientShrimp) {
    renderAmbientShrimp(ctx, s, sprites);
  }

  for (const f of sim.ambientFish) {
    renderAmbientFish(ctx, f, sprites);
  }

  if (sim.rareVisitor) {
    renderRareVisitor(ctx, sim.rareVisitor, sprites);
  }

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
    const vitalityDim = 0.45 + 0.55 * (j.vitality / 100);
    const depthAlpha = (0.65 + j.zDepth * 0.35) * vitalityDim;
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
}

function renderAmbientShrimp(
  ctx: CanvasRenderingContext2D,
  s: AmbientShrimpEntity,
  sprites: SpriteCache
): void {
  const dir = s.facing;
  const color = '#eb9588';
  const hiColor = '#ffd5c2';
  const glow = 'rgba(235, 149, 136, 0.45)';
  const legWave = Math.sin(s.walkPhase);

  const parts = [
    { char: '~', dx: dir * 11.5, dy: -2.2 + Math.sin(s.walkPhase * 0.4) * 1.1, col: hiColor },
    { char: '-', dx: dir * 8.2, dy: -1.4 + Math.cos(s.walkPhase * 0.4) * 0.6, col: color },
    { char: '°', dx: dir * 5.2, dy: -0.9, col: hiColor },
    { char: dir === 1 ? ')' : '(', dx: dir * 2.4, dy: -0.6, col: color },
    { char: dir === 1 ? ')' : '(', dx: -dir * 0.8, dy: 0.1, col: color },
    { char: dir === 1 ? '>' : '<', dx: -dir * 4.4, dy: 0.7 + (s.dartTimer > 0 ? legWave * 1.4 : 0), col: color },
    { char: ',', dx: dir * 1.8 + legWave * 0.8, dy: 3.1, col: color },
    { char: ',', dx: -dir * 1.4 - legWave * 0.8, dy: 3.1, col: color },
  ];

  ctx.save();
  ctx.globalAlpha = 0.78;
  for (const p of parts) {
    const sprite = sprites.getGlyph(p.char, p.col, glow, 6.2, 4.0);
    ctx.drawImage(
      sprite.canvas,
      s.x + p.dx - sprite.logicalWidth * 0.5,
      s.y + p.dy - sprite.logicalHeight * 0.5,
      sprite.logicalWidth,
      sprite.logicalHeight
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
  const auraGrad = ctx.createRadialGradient(0, -auraRx * 0.12, auraRx * 0.08, 0, 0, auraRx);
  auraGrad.addColorStop(0, palette.glow.replace(/[\d.]+\)$/, j.isFavorite ? '0.28)' : '0.2)'));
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
