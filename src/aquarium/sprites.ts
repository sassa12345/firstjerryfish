import { TimeTheme } from './themes';
import { ResolvedTimePeriod } from './types';

export interface OffscreenSprite {
  canvas: HTMLCanvasElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  logicalWidth: number;
  logicalHeight: number;
  scaleFactor: number;
}

interface AtlasPage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cursorX: number;
  cursorY: number;
  rowHeight: number;
}

const MONO_FONT_FAMILY = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const ATLAS_SIZE = 1024;
const ATLAS_GUTTER = 2;

export class SpriteCache {
  private glyphCache = new Map<string, OffscreenSprite>();
  private bubbleCache = new Map<string, OffscreenSprite>();
  private auraCache = new Map<string, OffscreenSprite>();
  private bgStripCache = new Map<ResolvedTimePeriod, HTMLCanvasElement>();
  private seabedCache = new Map<string, { canvas: HTMLCanvasElement; width: number; height: number }>();
  private rayGradCache = new Map<string, { grad: CanvasGradient; height: number; color: string }>();
  private pages: AtlasPage[] = [];

  private allocateRegion(pw: number, ph: number): { page: AtlasPage; sx: number; sy: number } {
    const reqW = Math.min(ATLAS_SIZE - ATLAS_GUTTER * 2, Math.max(1, pw));
    const reqH = Math.min(ATLAS_SIZE - ATLAS_GUTTER * 2, Math.max(1, ph));

    let page = this.pages[this.pages.length - 1];
    if (!page) {
      page = this.createAtlasPage();
    }

    if (page.cursorX + reqW + ATLAS_GUTTER > ATLAS_SIZE) {
      page.cursorX = ATLAS_GUTTER;
      page.cursorY += page.rowHeight + ATLAS_GUTTER;
      page.rowHeight = 0;
    }

    if (page.cursorY + reqH + ATLAS_GUTTER > ATLAS_SIZE) {
      page = this.createAtlasPage();
    }

    const sx = page.cursorX;
    const sy = page.cursorY;
    page.cursorX += reqW + ATLAS_GUTTER;
    if (reqH > page.rowHeight) {
      page.rowHeight = reqH;
    }

    return { page, sx, sy };
  }

  private createAtlasPage(): AtlasPage {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    const ctx = canvas.getContext('2d')!;
    const page: AtlasPage = {
      canvas,
      ctx,
      cursorX: ATLAS_GUTTER,
      cursorY: ATLAS_GUTTER,
      rowHeight: 0,
    };
    this.pages.push(page);
    return page;
  }

  /**
   * 2x supersampled ASCII glyph sprite packed into a shared GPU texture atlas.
   * Eliminates hundreds of per-glyph HTMLCanvasElement backing textures and live shadowBlur passes.
   */
  getGlyph(
    char: string,
    color: string,
    glowColor: string,
    fontSize: number,
    glowBlur = 8
  ): OffscreenSprite {
    const key = `${char}|${color}|${glowColor}|${fontSize}|${glowBlur}`;
    const existing = this.glyphCache.get(key);
    if (existing) return existing;

    const scaleFactor = 2;
    const padding = glowBlur > 0 ? Math.ceil(glowBlur * 1.35 + 2) : 2;
    const logicalWidth = Math.ceil(fontSize * 0.8 + padding * 2);
    const logicalHeight = Math.ceil(fontSize * 1.2 + padding * 2);
    const sw = logicalWidth * scaleFactor;
    const sh = logicalHeight * scaleFactor;

    const { page, sx, sy } = this.allocateRegion(sw, sh);
    const ctx = page.ctx;

    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sw, sh);
    ctx.clip();
    ctx.translate(sx, sy);
    ctx.scale(scaleFactor, scaleFactor);
    ctx.font = `500 ${fontSize}px ${MONO_FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    const cx = logicalWidth * 0.5;
    const cy = logicalHeight * 0.5;

    if (glowBlur > 0) {
      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = glowBlur;
      ctx.fillStyle = color;
      ctx.fillText(char, cx, cy);
      ctx.restore();

      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = Math.max(1.5, glowBlur * 0.35);
      ctx.fillStyle = color;
      ctx.fillText(char, cx, cy);
      ctx.restore();
    } else {
      ctx.fillStyle = color;
      ctx.fillText(char, cx, cy);
    }

    ctx.restore();

    const sprite: OffscreenSprite = {
      canvas: page.canvas,
      sx,
      sy,
      sw,
      sh,
      logicalWidth,
      logicalHeight,
      scaleFactor,
    };
    this.glyphCache.set(key, sprite);
    return sprite;
  }

  getBubble(glyph: 'o' | 'O' | '°' | '∘' | '◌'): OffscreenSprite {
    const existing = this.bubbleCache.get(glyph);
    if (existing) return existing;
    const sprite = this.getGlyph(glyph, '#a3ebff', 'rgba(110, 228, 255, 0.72)', 12, 6);
    this.bubbleCache.set(glyph, sprite);
    return sprite;
  }

  /**
   * Pre-baked radial aura sprite packed into the atlas to replace per-frame createRadialGradient().
   */
  getRadialAura(key: string, stops: readonly [number, string][], sizePx = 96): OffscreenSprite {
    const existing = this.auraCache.get(key);
    if (existing) return existing;

    const { page, sx, sy } = this.allocateRegion(sizePx, sizePx);
    const ctx = page.ctx;
    const half = sizePx * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sizePx, sizePx);
    ctx.clip();
    ctx.translate(sx, sy);

    const grad = ctx.createRadialGradient(half, half * 0.88, Math.max(1, half * 0.08), half, half, half);
    for (const [offset, col] of stops) {
      grad.addColorStop(offset, col);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const sprite: OffscreenSprite = {
      canvas: page.canvas,
      sx,
      sy,
      sw: sizePx,
      sh: sizePx,
      logicalWidth: sizePx,
      logicalHeight: sizePx,
      scaleFactor: 1,
    };
    this.auraCache.set(key, sprite);
    return sprite;
  }

  getBackgroundStrip(period: ResolvedTimePeriod, theme: TimeTheme): HTMLCanvasElement {
    const existing = this.bgStripCache.get(period);
    if (existing) return existing;

    const strip = document.createElement('canvas');
    strip.width = 2;
    strip.height = 256;
    const ctx = strip.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, theme.bgTop);
    grad.addColorStop(0.55, theme.bgMid);
    grad.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 2, 256);

    this.bgStripCache.set(period, strip);
    return strip;
  }

  getLightRayGradient(
    ctx: CanvasRenderingContext2D,
    period: ResolvedTimePeriod,
    lightRayColor: string,
    worldHeight: number
  ): CanvasGradient {
    const h = Math.round(worldHeight * 0.72);
    const existing = this.rayGradCache.get(period);
    if (existing && existing.height === h && existing.color === lightRayColor) {
      return existing.grad;
    }
    const grad = ctx.createLinearGradient(0, 0, 70, h);
    grad.addColorStop(0, lightRayColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    this.rayGradCache.set(period, { grad, height: h, color: lightRayColor });
    return grad;
  }

  getSeabedStrip(
    period: ResolvedTimePeriod,
    worldWidth: number,
    seabedColor: string,
    seabedGlow: string,
    distantRidgePattern: string,
    seabedPattern: string
  ): { canvas: HTMLCanvasElement; width: number; height: number } {
    const roundedW = Math.ceil(worldWidth);
    const key = `${period}|${roundedW}`;
    const existing = this.seabedCache.get(key);
    if (existing) return existing;

    // Limit cache entries when user resizes window continuously
    if (this.seabedCache.size >= 4) {
      for (const item of this.seabedCache.values()) {
        item.canvas.width = 0;
        item.canvas.height = 0;
      }
      this.seabedCache.clear();
    }

    const scaleFactor = 2;
    const width = roundedW + 48;
    const height = 72;
    const canvas = document.createElement('canvas');
    canvas.width = width * scaleFactor;
    canvas.height = height * scaleFactor;

    const ctx = canvas.getContext('2d')!;
    ctx.scale(scaleFactor, scaleFactor);
    // Local origin: x = worldX + 24, y = worldY - (seabedY - 22)
    // So seabedY sits at localY = 22
    const localSeabedY = 22;

    const grad = ctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(6, 22, 42, 0)');
    grad.addColorStop(0.5, 'rgba(6, 20, 38, 0.52)');
    grad.addColorStop(1, 'rgba(2, 6, 14, 0.94)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.font = `400 9px ${MONO_FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1b4163';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.34;
    const distCharW = ctx.measureText('_').width;
    const distRepeats = Math.ceil((roundedW + 60) / (distantRidgePattern.length * distCharW)) + 1;
    ctx.fillText(distantRidgePattern.repeat(distRepeats), 0, localSeabedY - 11);

    ctx.font = `400 10px ${MONO_FONT_FAMILY}`;
    ctx.fillStyle = seabedColor;
    ctx.shadowColor = seabedGlow;
    ctx.shadowBlur = 5;
    ctx.globalAlpha = 0.6;
    const charW = ctx.measureText('_').width;
    const repeatCount = Math.ceil((roundedW + 40) / (seabedPattern.length * charW)) + 1;
    ctx.fillText(seabedPattern.repeat(repeatCount), 12, localSeabedY + 6);

    const entry = { canvas, width, height };
    this.seabedCache.set(key, entry);
    return entry;
  }

  dispose(): void {
    this.glyphCache.clear();
    this.bubbleCache.clear();
    this.auraCache.clear();
    this.rayGradCache.clear();
    for (const strip of this.bgStripCache.values()) {
      strip.width = 0;
      strip.height = 0;
    }
    this.bgStripCache.clear();
    for (const entry of this.seabedCache.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    this.seabedCache.clear();
    for (const page of this.pages) {
      page.canvas.width = 0;
      page.canvas.height = 0;
    }
    this.pages = [];
  }
}
