export interface OffscreenSprite {
  canvas: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
  scaleFactor: number;
}

const MONO_FONT_FAMILY = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export class SpriteCache {
  private glyphCache = new Map<string, OffscreenSprite>();
  private bubbleCache = new Map<string, OffscreenSprite>();

  /**
   * Supersampled individual ASCII glyph sprite with pre-baked multi-pass bioluminescent glow.
   * Allows every character in a soft-body creature to deform and flow independently at 60fps.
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

    const scaleFactor = 3; // 3x supersampling for razor-sharp high-resolution AA edges
    const padding = Math.ceil(glowBlur * 1.35 + 4);
    const logicalWidth = Math.ceil(fontSize * 0.8 + padding * 2);
    const logicalHeight = Math.ceil(fontSize * 1.2 + padding * 2);

    const canvas = document.createElement('canvas');
    canvas.width = logicalWidth * scaleFactor;
    canvas.height = logicalHeight * scaleFactor;

    const ctx = canvas.getContext('2d')!;
    ctx.scale(scaleFactor, scaleFactor);
    ctx.font = `500 ${fontSize}px ${MONO_FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    const cx = logicalWidth * 0.5;
    const cy = logicalHeight * 0.5;

    // Outer bioluminescent halo
    ctx.save();
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = glowBlur;
    ctx.fillStyle = color;
    ctx.fillText(char, cx, cy);
    ctx.restore();

    // Crisp luminous core
    ctx.save();
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = Math.max(1.5, glowBlur * 0.35);
    ctx.fillStyle = color;
    ctx.fillText(char, cx, cy);
    ctx.restore();

    const sprite: OffscreenSprite = {
      canvas,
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
}
