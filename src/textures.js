/**
 * src/textures.js
 * Procedural HTML5 <canvas> pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter) for dark slate/carbon voxel bricks,
 * metallic grates, glowing emissive trims, and starfield skylights.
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
 * Helper to draw a beveled dark slate/carbon voxel brick on diffuse canvas.
 */
function drawVoxelBrick(ctx, x, y, w, h, baseHex) {
  const mortar = adjustHex(baseHex, 0.52, -4);
  const shadow = adjustHex(baseHex, 0.76, -2);
  const highlight = adjustHex(baseHex, 1.28, 12);
  const cornerSpec = adjustHex(baseHex, 1.45, 20);

  // Outer mortar groove
  ctx.fillStyle = mortar;
  ctx.fillRect(x, y, w, h);

  // Main slate block face
  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);

  // Top & left crisp 1px bevel highlight (catches 3D directional light feel)
  ctx.fillStyle = highlight;
  ctx.fillRect(x + 1, y + 1, w - 3, 1);
  ctx.fillRect(x + 1, y + 1, 1, h - 3);
  ctx.fillStyle = cornerSpec;
  ctx.fillRect(x + 1, y + 1, 2, 1);

  // Bottom & right 1px bevel shadow
  ctx.fillStyle = shadow;
  ctx.fillRect(x + 2, y + h - 2, w - 3, 1);
  ctx.fillRect(x + w - 2, y + 2, 1, h - 3);

  // Subtle internal pixel grain (2x2 texels) so blocks feel sculpted, never flat black
  for (let py = y + 3; py < y + h - 3; py += 2) {
    for (let px = x + 3; px < x + w - 3; px += 2) {
      const hsh = ((px * 73 + py * 139) ^ (px * 19)) & 31;
      if (hsh < 4) {
        ctx.fillStyle = adjustHex(baseHex, 1.12, 5);
        ctx.fillRect(px, py, 2, 2);
      } else if (hsh > 27) {
        ctx.fillStyle = adjustHex(baseHex, 0.86, -3);
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }
}

/**
 * Generates diffuse + emissive pixel-art textures for dark slate/carbon cyber-voxel brick walls
 * (#1c222e / #252d3d blended with biome wall tint) accented by crisp, thin biome-colored circuit veins.
 * Only the neon circuit lines appear on `emissiveMap` so stone/metal blocks catch realistic 3D light & shadow.
 */
export function createCyberWallTextures(wallHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 64;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  // Blend biome wall tint into rich charcoal/slate carbon palette (#1c222e .. #252d3d)
  const slateDark = mixHex('#1c222e', wallHex, 0.35);
  const slateMid = mixHex('#252d3d', wallHex, 0.32);
  const slateLight = mixHex('#2d374a', wallHex, 0.28);

  ctx.fillStyle = adjustHex(slateDark, 0.55, 0);
  ctx.fillRect(0, 0, size, size);

  // Pure black emissive base so non-vein slate bricks have zero self-glow
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Staggered running-bond voxel masonry courses (4 rows of 16px height)
  const rows = [
    { y: 0, h: 16, bricks: [[0, 32, slateMid], [32, 32, slateDark]] },
    { y: 16, h: 16, bricks: [[0, 16, slateDark], [16, 32, slateLight], [48, 16, slateDark]] },
    { y: 32, h: 16, bricks: [[0, 32, slateLight], [32, 32, slateMid]] },
    { y: 48, h: 16, bricks: [[0, 20, slateMid], [20, 28, slateDark], [48, 16, slateMid]] },
  ];

  for (const row of rows) {
    for (const [bx, bw, col] of row.bricks) {
      drawVoxelBrick(ctx, bx, row.y, bw, row.h, col);
    }
  }

  // Recessed metallic panel bolts on select bricks
  const boltColor = adjustHex(slateLight, 1.35, 16);
  const boltShadow = adjustHex(slateDark, 0.5, 0);
  const bolts = [
    [4, 4], [27, 4], [36, 4], [59, 4],
    [19, 20], [44, 20],
    [4, 36], [27, 36], [36, 36], [59, 36],
  ];
  for (const [rx, ry] of bolts) {
    ctx.fillStyle = boltShadow;
    ctx.fillRect(rx, ry, 2, 2);
    ctx.fillStyle = boltColor;
    ctx.fillRect(rx, ry, 1, 1);
  }

  // Thin, vibrant 1px biome-colored glowing circuit veins routed cleanly through brick channels
  const veinChannel = adjustHex(slateDark, 0.45, 0);
  const dimVein = mixHex(slateMid, accentHex, 0.65);
  const hotVein = adjustHex(accentHex, 1.0, 55);

  const drawCircuitVein = (x, y, w, h, isNode = false) => {
    // Dark etched groove around vein on diffuse so line looks inlaid in stone/metal
    ctx.fillStyle = veinChannel;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

    ctx.fillStyle = isNode ? hotVein : dimVein;
    ctx.fillRect(x, y, w, h);

    ectx.fillStyle = isNode ? hotVein : accentHex;
    ectx.fillRect(x, y, w, h);
  };

  // Vertical stepped circuit trace (upper-left to mid-center, like concept art)
  drawCircuitVein(12, 3, 1, 10, false);
  drawCircuitVein(12, 12, 11, 1, false);
  drawCircuitVein(23, 12, 1, 13, false);
  drawCircuitVein(23, 24, 9, 1, false);

  // Secondary right-side circuit branch
  drawCircuitVein(46, 7, 12, 1, false);
  drawCircuitVein(51, 7, 1, 16, false);
  drawCircuitVein(42, 22, 10, 1, false);

  // Lower horizontal bus + vertical drop
  drawCircuitVein(8, 40, 18, 1, false);
  drawCircuitVein(16, 40, 1, 16, false);
  drawCircuitVein(16, 55, 14, 1, false);
  drawCircuitVein(40, 42, 16, 1, false);
  drawCircuitVein(48, 42, 1, 14, false);

  // Crisp 2x2 glowing junction nodes
  const nodes = [
    [12, 3], [31, 24], [46, 7], [41, 22],
    [8, 40], [29, 55], [55, 42], [48, 55],
  ];
  for (const [nx, ny] of nodes) {
    drawCircuitVein(nx, ny, 2, 2, true);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for heavy industrial slate/steel floor grates
 * with beveled borders, recessed vents, and thin glowing sub-floor conduit lines.
 */
export function createFloorGrateTextures(floorHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 64;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  const plateBase = mixHex('#1e2533', floorHex, 0.35);
  const plateFrame = mixHex('#283142', floorHex, 0.28);
  const cavityDark = adjustHex(plateBase, 0.42, -3);

  // Sub-grate dark cavity
  ctx.fillStyle = cavityDark;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Subtle thin 1px under-floor glowing energy filament along central axis
  ctx.fillStyle = mixHex(cavityDark, accentHex, 0.45);
  ctx.fillRect(31, 0, 2, size);
  ctx.fillRect(0, 31, size, 2);

  ectx.fillStyle = adjustHex(accentHex, 0.48, 0);
  ctx.fillRect(31, 6, 1, 20);
  ctx.fillRect(32, 38, 1, 20);
  ctx.fillRect(6, 31, 20, 1);
  ctx.fillRect(38, 32, 20, 1);

  // Heavy beveled slate-steel outer tile frame & cross-girder
  drawVoxelBrick(ctx, 0, 0, size, 6, plateFrame);
  drawVoxelBrick(ctx, 0, size - 6, size, 6, plateFrame);
  drawVoxelBrick(ctx, 0, 6, 6, size - 12, plateFrame);
  drawVoxelBrick(ctx, size - 6, 6, 6, size - 12, plateFrame);
  drawVoxelBrick(ctx, 28, 6, 8, size - 12, plateFrame);
  drawVoxelBrick(ctx, 6, 28, size - 12, 8, plateFrame);

  // Industrial grate ribs inside the 4 recessed quadrants
  const ribTop = adjustHex(plateFrame, 1.22, 10);
  const ribBase = adjustHex(plateBase, 1.05, 4);
  const ribShadow = adjustHex(plateBase, 0.62, 0);

  const quadrants = [
    [7, 7, 20, 20],
    [37, 7, 20, 20],
    [7, 37, 20, 20],
    [37, 37, 20, 20],
  ];

  for (const [qx, qy, qw, qh] of quadrants) {
    for (let sy = qy + 1; sy < qy + qh - 1; sy += 4) {
      ctx.fillStyle = ribBase;
      ctx.fillRect(qx, sy, qw, 2);
      ctx.fillStyle = ribTop;
      ctx.fillRect(qx, sy, qw, 1);
    }
    // Vertical cross-bar stiffeners
    ctx.fillStyle = ribShadow;
    ctx.fillRect(qx + 6, qy, 2, qh);
    ctx.fillRect(qx + 13, qy, 2, qh);
  }

  // Corner hex bolts
  const boltHi = adjustHex(plateFrame, 1.45, 22);
  const bolts = [
    [2, 2], [60, 2], [2, 60], [60, 60],
    [31, 2], [31, 60], [2, 31], [60, 31],
  ];
  ctx.fillStyle = boltHi;
  for (const [bx, by] of bolts) {
    ctx.fillRect(bx, by, 2, 2);
  }

  // Crisp 2x2 intersection node LED
  ctx.fillStyle = accentHex;
  ctx.fillRect(31, 31, 2, 2);
  ectx.fillStyle = adjustHex(accentHex, 1.0, 50);
  ectx.fillRect(31, 31, 2, 2);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for glowing emissive trim strips
 * housed inside dark beveled slate-metal rails.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#1c222e', repeatX = 1, repeatY = 1) {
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

  const railColor = mixHex('#1c222e', darkHex, 0.35);

  ctx.fillStyle = railColor;
  ctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Beveled slate-metal top & bottom lip
  ctx.fillStyle = adjustHex(railColor, 1.42, 18);
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height - 4, width, 4);
  ctx.fillStyle = adjustHex(railColor, 0.6, 0);
  ctx.fillRect(0, 3, width, 1);
  ctx.fillRect(0, height - 4, width, 1);

  // Segmented vibrant neon core bars (controlled height so bloom stays crisp, not blown out)
  const coreHot = adjustHex(accentHex, 1.0, 80);
  for (let x = 0; x < width; x += 16) {
    ctx.fillStyle = accentHex;
    ctx.fillRect(x + 2, 5, 12, 6);
    ectx.fillStyle = accentHex;
    ctx.fillStyle = coreHot;
    ctx.fillRect(x + 3, 6, 10, 4);

    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 2, 5, 12, 6);
    ectx.fillStyle = coreHot;
    ectx.fillRect(x + 3, 7, 10, 2);

    // Metal bracket divider
    ctx.fillStyle = adjustHex(railColor, 1.15, 6);
    ctx.fillRect(x + 14, 4, 2, 8);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates a deep-space observatory starfield + nebula skylight CanvasTexture
 * for coffered ceiling skylight panels (as seen in the Nexus / Data Core reference art).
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

  // Deep abyssal space gradient
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 86);
  grad.addColorStop(0, mixHex('#0d1628', accentHex, 0.16));
  grad.addColorStop(0.6, '#080d18');
  grad.addColorStop(1, '#04070e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  // Subtle pixel nebula cloud patches
  const nebColor = mixHex('#101a30', accentHex, 0.26);
  for (let i = 0; i < 28; i++) {
    const nx = ((i * 47 + 19) % 108) + 10;
    const ny = ((i * 71 + 31) % 108) + 10;
    const nw = 6 + (i % 4) * 4;
    ctx.fillStyle = nebColor;
    ctx.fillRect(nx, ny, nw, 4);
    ectx.fillStyle = nebColor;
    ectx.fillRect(nx, ny, nw, 4);
  }

  // Crisp pixel stars
  for (let i = 0; i < 72; i++) {
    const sx = (i * 97 + 13) % (size - 6) + 3;
    const sy = (i * 53 + 29) % (size - 6) + 3;
    const bright = i % 9 === 0;
    const tinted = i % 5 === 0;
    const starCol = bright ? '#ffffff' : tinted ? adjustHex(accentHex, 1.0, 70) : '#9ab4d8';
    const dim = bright ? 2 : 1;

    ctx.fillStyle = starCol;
    ctx.fillRect(sx, sy, dim, dim);
    ectx.fillStyle = starCol;
    ectx.fillRect(sx, sy, dim, dim);
  }

  // Reinforced skylight mullion cross-bars (non-emissive dark steel frame)
  ctx.fillStyle = '#19202c';
  ctx.fillRect(0, 0, size, 4);
  ctx.fillRect(0, size - 4, size, 4);
  ctx.fillRect(0, 0, 4, size);
  ctx.fillRect(size - 4, 0, 4, size);
  ctx.fillRect(62, 0, 4, size);
  ctx.fillRect(0, 62, size, 4);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, 4);
  ectx.fillRect(0, size - 4, size, 4);
  ectx.fillRect(0, 0, 4, size);
  ectx.fillRect(size - 4, 0, 4, size);
  ectx.fillRect(62, 0, 4, size);
  ectx.fillRect(0, 62, size, 4);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}
