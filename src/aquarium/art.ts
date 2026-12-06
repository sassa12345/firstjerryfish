import { GrowthStage } from './types';

export interface BellCell {
  row: number;
  col: number;
  char: string;
  nx: number;
  ny: number;
  depthLayer: 'back' | 'core' | 'front';
  isHighlight: boolean;
}

export interface TentacleTemplate {
  attachNx: number;
  attachNy: number;
  depthLayer: 'back' | 'front';
  segmentLen: number;
  isOralArm: boolean;
  glyphs: string[];
}

export interface JellyfishDesign {
  fontSize: number;
  charWidth: number;
  lineHeight: number;
  bellWidth: number;
  bellHeight: number;
  bellCells: BellCell[];
  tentacles: TentacleTemplate[];
}

const HIGHLIGHT_CHARS = new Set(['∘', '°', '✧', '✦', '~']);
const BACK_ARC_CHARS = new Set(['\'', '`', '-', '_', '.']);

function compileDesign(
  bellLines: string[],
  fontSize: number,
  tentacles: TentacleTemplate[]
): JellyfishDesign {
  const cols = Math.max(...bellLines.map((l) => l.length), 1);
  const rows = bellLines.length;
  const charWidth = fontSize * 0.56;
  const lineHeight = fontSize * 1.0;
  const bellWidth = cols * charWidth;
  const bellHeight = rows * lineHeight;

  const bellCells: BellCell[] = [];
  for (let r = 0; r < rows; r++) {
    const line = bellLines[r];
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === ' ') continue;
      const nx = cols > 1 ? ((c + 0.5) / cols) * 2 - 1 : 0;
      const ny = rows > 1 ? r / (rows - 1) : 0.5;
      const isHighlight = HIGHLIGHT_CHARS.has(ch);

      let depthLayer: 'back' | 'core' | 'front' = 'front';
      if (isHighlight && Math.abs(nx) < 0.55) {
        depthLayer = 'core';
      } else if (ny > 0.72 && Math.abs(nx) < 0.48 && BACK_ARC_CHARS.has(ch)) {
        depthLayer = 'back';
      }

      bellCells.push({
        row: r,
        col: c,
        char: ch,
        nx,
        ny,
        depthLayer,
        isHighlight,
      });
    }
  }

  return {
    fontSize,
    charWidth,
    lineHeight,
    bellWidth,
    bellHeight,
    bellCells,
    tentacles,
  };
}

// Delicate, genuinely small deep-sea jellyfish bells (~20-40px) + long gossamer tentacles (~50-85px)
export const JELLYFISH_STAGE_DESIGNS: Record<GrowthStage, JellyfishDesign> = {
  // Stage 0: Baby / Ephyra (tiny compact dome, fine trailing filaments)
  0: compileDesign(
    [
      '  .-.  ',
      ' /·∘·\\ ',
      ' `---\' ',
    ],
    5.4,
    [
      { attachNx: -0.58, attachNy: 0.84, depthLayer: 'back', segmentLen: 3.8, isOralArm: false, glyphs: ['|', ':', ';', ':', '\'', '·', '.', '·', '.'] },
      { attachNx: -0.18, attachNy: 0.92, depthLayer: 'front', segmentLen: 4.1, isOralArm: true, glyphs: ['~', '|', ':', ';', ':', '\'', '·', '.', '·', '.'] },
      { attachNx: 0.18, attachNy: 0.92, depthLayer: 'front', segmentLen: 4.1, isOralArm: true, glyphs: ['~', '|', ':', ';', ':', '\'', '·', '.', '·', '.'] },
      { attachNx: 0.58, attachNy: 0.84, depthLayer: 'back', segmentLen: 3.8, isOralArm: false, glyphs: ['|', ':', ';', ':', '\'', '·', '.', '·', '.'] },
    ]
  ),
  // Stage 1: Young / Juvenile
  1: compileDesign(
    [
      '  .---.  ',
      ' .\'·∘·\'. ',
      '| ~ ✧ ~ |',
      ' `-----\' ',
    ],
    5.5,
    [
      { attachNx: -0.64, attachNy: 0.82, depthLayer: 'back', segmentLen: 4.0, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', '\'', '\'', '·', '.', '.'] },
      { attachNx: -0.32, attachNy: 0.92, depthLayer: 'front', segmentLen: 4.3, isOralArm: false, glyphs: ['|', '|', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.0, attachNy: 0.9, depthLayer: 'front', segmentLen: 4.5, isOralArm: true, glyphs: ['~', '|', ';', ':', ';', ':', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.32, attachNy: 0.92, depthLayer: 'front', segmentLen: 4.3, isOralArm: false, glyphs: ['|', '|', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.64, attachNy: 0.82, depthLayer: 'back', segmentLen: 4.0, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', '\'', '\'', '·', '.', '.'] },
    ]
  ),
  // Stage 2: Adult (sleek narrower translucent bell + 6 long gossamer strands)
  2: compileDesign(
    [
      '   .---.   ',
      ' .\'·∘·∘\'. ',
      '/ .\'---\'. \\',
      '| ( ~·~ ) |',
      ' `-------\' ',
    ],
    5.6,
    [
      { attachNx: -0.68, attachNy: 0.8, depthLayer: 'back', segmentLen: 4.2, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '.', '.'] },
      { attachNx: -0.38, attachNy: 0.9, depthLayer: 'front', segmentLen: 4.4, isOralArm: false, glyphs: ['|', '|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: -0.14, attachNy: 0.94, depthLayer: 'front', segmentLen: 4.6, isOralArm: true, glyphs: ['~', '|', ';', '~', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.14, attachNy: 0.94, depthLayer: 'front', segmentLen: 4.6, isOralArm: true, glyphs: ['~', '|', ';', '~', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.38, attachNy: 0.9, depthLayer: 'front', segmentLen: 4.4, isOralArm: false, glyphs: ['|', '|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.68, attachNy: 0.8, depthLayer: 'back', segmentLen: 4.2, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '.', '.'] },
    ]
  ),
  // Stage 3: Elder (compact vertical bell + long flowing curtain of tentacles)
  3: compileDesign(
    [
      '   .-----.   ',
      ' .\' ·∘✦∘· \'. ',
      '/ .\'-----\'. \\',
      '||  ~ ✧ ~  ||',
      ' `---------\' ',
    ],
    5.8,
    [
      { attachNx: -0.7, attachNy: 0.8, depthLayer: 'back', segmentLen: 4.3, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.', '.'] },
      { attachNx: -0.46, attachNy: 0.9, depthLayer: 'front', segmentLen: 4.5, isOralArm: false, glyphs: ['|', '|', ';', '|', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.', '.'] },
      { attachNx: -0.22, attachNy: 0.94, depthLayer: 'front', segmentLen: 4.7, isOralArm: true, glyphs: ['~', '|', ';', '~', ':', ';', ':', ';', ':', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.0, attachNy: 0.84, depthLayer: 'back', segmentLen: 4.8, isOralArm: true, glyphs: ['|', '~', '|', ':', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.', '.'] },
      { attachNx: 0.22, attachNy: 0.94, depthLayer: 'front', segmentLen: 4.7, isOralArm: true, glyphs: ['~', '|', ';', '~', ':', ';', ':', ';', ':', ':', '\'', '\'', '·', '·', '.'] },
      { attachNx: 0.46, attachNy: 0.9, depthLayer: 'front', segmentLen: 4.5, isOralArm: false, glyphs: ['|', '|', ';', '|', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.', '.'] },
      { attachNx: 0.7, attachNy: 0.8, depthLayer: 'back', segmentLen: 4.3, isOralArm: false, glyphs: ['|', ';', ':', ';', ':', ';', ':', '\'', '\'', '·', '·', '.', '.'] },
    ]
  ),
};

export const SEAWEED_TEMPLATES: string[][] = [
  ['|', '(', '|', ')', '|', '(', '|', ')', '|', '∘'],
  ['|', ')', '|', '(', '|', ')', '|', '·'],
  ['|', '(', '|', ')', '|', '(', '|', ')', '|', '(', '|', '✧'],
];
