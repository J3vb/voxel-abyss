/**
 * src/textures.js
 * Procedural HTML5 <canvas> pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter) for dark charcoal/slate voxel bricks
 * (#141923 / #1c2230) with subtle pixel bevels, sparse hairline circuit veins,
 * dark metallic floor grates, restrained trim strips, and starfield skylights.
 */

import * as THREE from 'three';

function hexToRgb(hex) {
  const clean = String(hex).replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbStr(r, g, b, a = 1) {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a < 1 ? `rgba(${cr},${cg},${cb},${a})` : `rgb(${cr},${cg},${cb})`;
}

function mixHex(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbStr(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

function adjustHex(hex, factor, add = 0) {
  const { r, g, b } = hexToRgb(hex);
  return rgbStr(r * factor + add, g * factor + add, b * factor + add);
}

function configurePixelTexture(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws a sculpted dark charcoal/slate voxel masonry block with crisp mortar and subtle pixel bevels.
 */
function drawVoxelBrick(ctx, x, y, w, h, baseHex) {
  const mortar = adjustHex(baseHex, 0.48, -3);
  const shadow = adjustHex(baseHex, 0.74, -2);
  const highlight = adjustHex(baseHex, 1.32, 9);
  const cornerSpec = adjustHex(baseHex, 1.48, 14);

  // Outer mortar groove (2px)
  ctx.fillStyle = mortar;
  ctx.fillRect(x, y, w, h);

  // Main charcoal/slate brick body
  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);

  // Top & left subtle 2px pixel bevel highlight so 3D directional lighting reads cleanly
  ctx.fillStyle = highlight;
  ctx.fillRect(x + 2, y + 2, w - 5, 2);
  ctx.fillRect(x + 2, y + 2, 2, h - 5);
  ctx.fillStyle = cornerSpec;
  ctx.fillRect(x + 2, y + 2, 2, 2);

  // Bottom & right bevel shadow
  ctx.fillStyle = shadow;
  ctx.fillRect(x + 3, y + h - 4, w - 5, 2);
  ctx.fillRect(x + w - 4, y + 3, 2, h - 5);

  // Subtle internal 2x2 stone/carbon grain
  for (let py = y + 5; py < y + h - 5; py += 3) {
    for (let px = x + 5; px < x + w - 5; px += 3) {
      const hsh = ((px * 73 + py * 139) ^ (px * 19)) & 31;
      if (hsh < 3) {
        ctx.fillStyle = adjustHex(baseHex, 1.14, 4);
        ctx.fillRect(px, py, 2, 2);
      } else if (hsh > 28) {
        ctx.fillStyle = adjustHex(baseHex, 0.84, -2);
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }
}

/**
 * Generates diffuse + emissive pixel-art textures for dark charcoal/slate cyber-voxel walls
 * (#141923 / #1c2230) at 128x128 resolution so circuit veins are 60%+ thinner (1px hairlines)
 * and sparse—leaving ~94% solid sculpted slate masonry with only an occasional subtle circuit trace.
 */
export function createCyberWallTextures(wallHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  // Deep charcoal/slate stone-carbon palette (#141923 .. #1c2230) subtly tinted by biome
  const charcoalDark = mixHex('#141923', wallHex, 0.22);
  const slateMid = mixHex('#1c2230', wallHex, 0.22);
  const slateLight = mixHex('#232b3b', wallHex, 0.2);

  ctx.fillStyle = adjustHex(charcoalDark, 0.5, 0);
  ctx.fillRect(0, 0, size, size);

  // Pure black emissive base so slate bricks never self-glow
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // 4 staggered masonry courses across 128x128 (32px tall bricks)
  const rows = [
    { y: 0, h: 32, bricks: [[0, 64, slateMid], [64, 64, charcoalDark]] },
    { y: 32, h: 32, bricks: [[0, 32, charcoalDark], [32, 64, slateLight], [96, 32, charcoalDark]] },
    { y: 64, h: 32, bricks: [[0, 64, charcoalDark], [64, 64, slateMid]] },
    { y: 96, h: 32, bricks: [[0, 40, slateMid], [40, 56, charcoalDark], [96, 32, slateLight]] },
  ];

  for (const row of rows) {
    for (const [bx, bw, col] of row.bricks) {
      drawVoxelBrick(ctx, bx, row.y, bw, row.h, col);
    }
  }

  // Subtle recessed corner bolts on heavy armor bricks (non-emissive)
  const boltColor = adjustHex(slateLight, 1.32, 12);
  const boltShadow = adjustHex(charcoalDark, 0.45, 0);
  const bolts = [
    [7, 7], [56, 7], [71, 7], [120, 7],
    [39, 39], [88, 39],
    [7, 71], [56, 71], [71, 71], [120, 71],
  ];
  for (const [rx, ry] of bolts) {
    ctx.fillStyle = boltShadow;
    ctx.fillRect(rx, ry, 3, 3);
    ctx.fillStyle = boltColor;
    ctx.fillRect(rx, ry, 2, 2);
  }

  // Sparse, ultra-thin 1px hairline circuit vein (only 1 delicate stepped trace per 128x128 tile!)
  const veinGroove = adjustHex(charcoalDark, 0.42, 0);
  const diffuseVein = mixHex(slateMid, accentHex, 0.52);
  const emissiveVein = adjustHex(accentHex, 0.72, 0);
  const emissiveNode = adjustHex(accentHex, 0.95, 18);

  const drawHairlineVein = (x, y, w, h, isNode = false) => {
    ctx.fillStyle = veinGroove;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

    ctx.fillStyle = isNode ? accentHex : diffuseVein;
    ctx.fillRect(x, y, w, h);

    ectx.fillStyle = isNode ? emissiveNode : emissiveVein;
    ctx.fillRect(x, y, w, h);
  };

  // Single sparse stepped hairline conduit on upper-left/mid brick
  drawHairlineVein(24, 10, 1, 14, false);
  drawHairlineVein(24, 24, 19, 1, false);
  drawHairlineVein(43, 24, 1, 22, false);
  drawHairlineVein(43, 46, 15, 1, false);

  // Tiny secondary lower-right accent tick so repeats don't look empty, still super sparse
  drawHairlineVein(88, 80, 18, 1, false);
  drawHairlineVein(106, 80, 1, 16, false);

  // Tiny 2x2 terminal nodes at trace endpoints only
  const nodes = [
    [24, 9],
    [58, 46],
    [87, 80],
    [106, 96],
  ];
  for (const [nx, ny] of nodes) {
    drawHairlineVein(nx, ny, 2, 2, true);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for dark metallic slate floor grates
 * with sculpted bevels and only tiny, subtle corner node LEDs.
 */
export function createFloorGrateTextures(floorHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  const plateBase = mixHex('#151a24', floorHex, 0.25);
  const plateFrame = mixHex('#1e2533', floorHex, 0.22);
  const cavityDark = adjustHex(plateBase, 0.42, -2);

  // Deep non-glowing sub-floor cavity
  ctx.fillStyle = cavityDark;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Heavy beveled dark metallic slate outer border & central cross-frame
  drawVoxelBrick(ctx, 0, 0, size, 10, plateFrame);
  drawVoxelBrick(ctx, 0, size - 10, size, 10, plateFrame);
  drawVoxelBrick(ctx, 0, 10, 10, size - 20, plateFrame);
  drawVoxelBrick(ctx, size - 10, 10, 10, size - 20, plateFrame);
  drawVoxelBrick(ctx, 58, 10, 12, size - 20, plateFrame);
  drawVoxelBrick(ctx, 10, 58, size - 20, 12, plateFrame);

  // Industrial metallic grate slats inside the 4 quadrants
  const ribTop = adjustHex(plateFrame, 1.25, 9);
  const ribBase = adjustHex(plateBase, 1.06, 4);
  const ribShadow = adjustHex(plateBase, 0.58, 0);

  const quadrants = [
    [12, 12, 44, 44],
    [72, 12, 44, 44],
    [12, 72, 44, 44],
    [72, 72, 44, 44],
  ];

  for (const [qx, qy, qw, qh] of quadrants) {
    for (let sy = qy + 2; sy < qy + qh - 2; sy += 7) {
      ctx.fillStyle = ribBase;
      ctx.fillRect(qx, sy, qw, 3);
      ctx.fillStyle = ribTop;
      ctx.fillRect(qx, sy, qw, 1);
    }
    // Vertical cross-ribs
    ctx.fillStyle = ribShadow;
    ctx.fillRect(qx + 13, qy, 3, qh);
    ctx.fillRect(qx + 28, qy, 3, qh);
  }

  // Subtle metallic rivets
  const boltHi = adjustHex(plateFrame, 1.38, 16);
  const bolts = [
    [4, 4], [122, 4], [4, 122], [122, 122],
    [63, 4], [63, 122], [4, 63], [122, 63],
  ];
  ctx.fillStyle = boltHi;
  for (const [bx, by] of bolts) {
    ctx.fillRect(bx, by, 2, 2);
  }

  // Tiny subtle 2x2 corner/center status node (restrained glow, no floor grid wash)
  const subtleNodeDiff = mixHex(plateFrame, accentHex, 0.65);
  const subtleNodeEm = adjustHex(accentHex, 0.55, 0);
  ctx.fillStyle = subtleNodeDiff;
  ctx.fillRect(63, 63, 2, 2);
  ectx.fillStyle = subtleNodeEm;
  ctx.fillRect(63, 63, 2, 2);
  ectx.fillRect(63, 63, 2, 2);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for architectural trim strips:
 * dark beveled slate housing with a thin, restrained 2px inner neon filament.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#141923', repeatX = 1, repeatY = 1) {
  const width = 64;
  const height = 16;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = width;
  diffCanvas.height = height;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = width;
  emCanvas.height = height;
  const ectx = emCanvas.getContext('2d');

  const railColor = mixHex('#161c27', darkHex, 0.3);

  ctx.fillStyle = railColor;
  ctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Heavy dark slate-metal top & bottom housing rails
  ctx.fillStyle = adjustHex(railColor, 1.38, 14);
  ctx.fillRect(0, 0, width, 5);
  ctx.fillRect(0, height - 5, width, 5);
  ctx.fillStyle = adjustHex(railColor, 0.58, 0);
  ctx.fillRect(0, 4, width, 1);
  ctx.fillRect(0, height - 5, width, 1);

  // Thin 2px segmented inner filament (crisp accent line rather than thick white bar)
  const filamentEm = adjustHex(accentHex, 0.85, 0);
  for (let x = 0; x < width; x += 16) {
    ctx.fillStyle = mixHex(railColor, accentHex, 0.78);
    ctx.fillRect(x + 3, 7, 10, 2);

    ectx.fillStyle = filamentEm;
    ectx.fillRect(x + 3, 7, 10, 2);

    // Wide dark metal bracket divider
    ctx.fillStyle = adjustHex(railColor, 1.15, 6);
    ctx.fillRect(x + 13, 5, 3, 6);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates a deep-space observatory starfield + subtle nebula skylight CanvasTexture.
 */
export function createStarfieldSkylightTextures(accentHex = '#00f2ff', repeatX = 1, repeatY = 1) {
  const size = 128;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  // Deep obsidian night sky gradient
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 86);
  grad.addColorStop(0, mixHex('#0a101d', accentHex, 0.1));
  grad.addColorStop(0.6, '#060a13');
  grad.addColorStop(1, '#03060b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  // Subtle faint pixel nebula wisps
  const nebColor = mixHex('#0c1424', accentHex, 0.16);
  for (let i = 0; i < 18; i++) {
    const nx = ((i * 47 + 19) % 108) + 10;
    const ny = ((i * 71 + 31) % 108) + 10;
    const nw = 5 + (i % 3) * 3;
    ctx.fillStyle = nebColor;
    ctx.fillRect(nx, ny, nw, 3);
    ectx.fillStyle = nebColor;
    ectx.fillRect(nx, ny, nw, 3);
  }

  // Crisp pinpoint pixel stars
  for (let i = 0; i < 64; i++) {
    const sx = ((i * 97 + 13) % (size - 8)) + 4;
    const sy = ((i * 53 + 29) % (size - 8)) + 4;
    const bright = i % 11 === 0;
    const tinted = i % 6 === 0;
    const starCol = bright ? '#d8e8ff' : tinted ? mixHex('#7f9bc0', accentHex, 0.5) : '#6d84a6';
    const dim = bright ? 2 : 1;

    ctx.fillStyle = starCol;
    ctx.fillRect(sx, sy, dim, dim);
    ectx.fillStyle = starCol;
    ectx.fillRect(sx, sy, dim, dim);
  }

  // Reinforced skylight mullion cross-bars (non-emissive dark steel frame)
  ctx.fillStyle = '#141923';
  ctx.fillRect(0, 0, size, 5);
  ctx.fillRect(0, size - 5, size, 5);
  ctx.fillRect(0, 0, 5, size);
  ctx.fillRect(size - 5, 0, 5, size);
  ctx.fillRect(62, 0, 4, size);
  ctx.fillRect(0, 62, size, 4);

  ectx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 0, 0);
  ectx.fillRect(0, 0, size, 5);
  ectx.fillRect(0, size - 5, size, 5);
  ectx.fillRect(0, 0, 5, size);
  ectx.fillRect(size - 5, 0, 5, size);
  ectx.fillRect(62, 0, 4, size);
  ectx.fillRect(0, 62, size, 4);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}
