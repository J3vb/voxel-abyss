/**
 * src/textures.js
 * Procedural HTML5 <canvas> pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter) calibrated to the sweet spot:
 * dark charcoal/slate beveled voxel masonry (#161c27 / #1f2737) with medium-density
 * crisp vertical circuit conduit traces, metallic floor grates, glowing trims,
 * molten lava hazard strips, and starfield skylights.
 * Every generator also returns a grayscale `bumpMap` (use with `bumpScale: 0.03`) derived from
 * the diffuse pixels so brick bevels, rivets and floor grate grooves catch directional light.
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
 * Builds a grayscale height map from a diffuse canvas (luminance, contrast-stretched)
 * so mortar grooves, bevels, rivets and grate slots read as relief under directional light.
 */
function createBumpFromCanvas(srcCanvas, repeatX = 1, repeatY = 1, gamma = 0.85) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const src = srcCanvas.getContext('2d').getImageData(0, 0, w, h);
  const out = ctx.createImageData(w, h);

  let lo = 255;
  let hi = 0;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = src.data[i * 4];
    const g = src.data[i * 4 + 1];
    const b = src.data[i * 4 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = l;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(255 * Math.pow((lum[i] - lo) / span, gamma));
    out.data[i * 4] = v;
    out.data[i * 4 + 1] = v;
    out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return configurePixelTexture(canvas, repeatX, repeatY, false);
}

/**
 * Draws a sculpted dark charcoal/slate voxel masonry block with crisp mortar and 3D pixel bevels.
 * Optional `rctx` paints paired roughness values (matte slate face ~214, deep mortar ~246, polished bevel edge ~168).
 */
function drawVoxelBrick(ctx, x, y, w, h, baseHex, rctx = null, faceRoughByte = 216) {
  const mortar = adjustHex(baseHex, 0.48, -3);
  const shadow = adjustHex(baseHex, 0.74, -2);
  const highlight = adjustHex(baseHex, 1.35, 11);
  const cornerSpec = adjustHex(baseHex, 1.52, 17);

  // Outer mortar groove (2px)
  ctx.fillStyle = mortar;
  ctx.fillRect(x, y, w, h);

  // Main charcoal/slate brick body
  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);

  // Top & left 2px pixel bevel highlight so skylight & directional lighting pop
  ctx.fillStyle = highlight;
  ctx.fillRect(x + 2, y + 2, w - 5, 2);
  ctx.fillRect(x + 2, y + 2, 2, h - 5);
  ctx.fillStyle = cornerSpec;
  ctx.fillRect(x + 2, y + 2, 3, 2);

  // Bottom & right bevel shadow
  ctx.fillStyle = shadow;
  ctx.fillRect(x + 3, y + h - 4, w - 5, 2);
  ctx.fillRect(x + w - 4, y + 3, 2, h - 5);

  if (rctx) {
    rctx.fillStyle = rgbStr(246, 246, 246);
    rctx.fillRect(x, y, w, h);
    rctx.fillStyle = rgbStr(faceRoughByte, faceRoughByte, faceRoughByte);
    rctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    const bevelByte = Math.max(58, faceRoughByte - 48);
    rctx.fillStyle = rgbStr(bevelByte, bevelByte, bevelByte);
    rctx.fillRect(x + 2, y + 2, w - 5, 2);
    rctx.fillRect(x + 2, y + 2, 2, h - 5);
  }

  // Subtle internal 2x2 stone/carbon grain
  for (let py = y + 5; py < y + h - 5; py += 3) {
    for (let px = x + 5; px < x + w - 5; px += 3) {
      const hsh = ((px * 73 + py * 139) ^ (px * 19)) & 31;
      if (hsh < 4) {
        ctx.fillStyle = adjustHex(baseHex, 1.15, 5);
        ctx.fillRect(px, py, 2, 2);
        if (rctx) {
          const gByte = Math.max(70, faceRoughByte - 22);
          rctx.fillStyle = rgbStr(gByte, gByte, gByte);
          rctx.fillRect(px, py, 2, 2);
        }
      } else if (hsh > 27) {
        ctx.fillStyle = adjustHex(baseHex, 0.84, -2);
        ctx.fillRect(px, py, 2, 2);
        if (rctx) {
          const gByte = Math.min(250, faceRoughByte + 18);
          rctx.fillStyle = rgbStr(gByte, gByte, gByte);
          rctx.fillRect(px, py, 2, 2);
        }
      }
    }
  }
}

/**
 * Generates diffuse + emissive + bump + roughness pixel-art textures for dark charcoal/slate
 * cyber-voxel walls & pillars with medium-density crisp vertical circuit conduit lines.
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

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  // Rich readable dark slate/charcoal palette (#171d29 .. #273145) tinted by biome
  const charcoalDark = mixHex('#171d29', wallHex, 0.25);
  const slateMid = mixHex('#202838', wallHex, 0.25);
  const slateLight = mixHex('#293347', wallHex, 0.22);

  ctx.fillStyle = adjustHex(charcoalDark, 0.5, 0);
  ctx.fillRect(0, 0, size, size);

  // Pure black emissive base so slate bricks catch 3D lights without glowing
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Matte rough mortar default (~0.96)
  rctx.fillStyle = rgbStr(246, 246, 246);
  rctx.fillRect(0, 0, size, size);

  // 4 staggered masonry courses across 128x128 (matte dark slate ~0.82-0.88 roughness)
  const rows = [
    { y: 0, h: 32, bricks: [[0, 64, slateMid, 214], [64, 64, charcoalDark, 224]] },
    { y: 32, h: 32, bricks: [[0, 32, charcoalDark, 224], [32, 64, slateLight, 198], [96, 32, charcoalDark, 222]] },
    { y: 64, h: 32, bricks: [[0, 64, charcoalDark, 224], [64, 64, slateMid, 212]] },
    { y: 96, h: 32, bricks: [[0, 40, slateMid, 212], [40, 56, charcoalDark, 224], [96, 32, slateLight, 196]] },
  ];

  for (const row of rows) {
    for (const [bx, bw, col, rByte] of row.bricks) {
      drawVoxelBrick(ctx, bx, row.y, bw, row.h, col, rctx, rByte);
    }
  }

  // Recessed polished metallic bolts on select masonry blocks (low roughness ~0.26)
  const boltColor = adjustHex(slateLight, 1.35, 14);
  const boltShadow = adjustHex(charcoalDark, 0.45, 0);
  const bolts = [
    [7, 7], [56, 7], [71, 7], [120, 7],
    [38, 39], [89, 39],
    [7, 71], [56, 71], [71, 71], [120, 71],
  ];
  for (const [rx, ry] of bolts) {
    ctx.fillStyle = boltShadow;
    ctx.fillRect(rx, ry, 3, 3);
    ctx.fillStyle = boltColor;
    ctx.fillRect(rx, ry, 2, 2);
    rctx.fillStyle = rgbStr(66, 66, 66);
    rctx.fillRect(rx, ry, 2, 2);
  }

  // Medium-density vertical circuit conduit traces (glossy glass/metal conduit channels ~0.24 roughness)
  const veinGroove = adjustHex(charcoalDark, 0.4, 0);
  const diffuseVein = mixHex(slateMid, accentHex, 0.72);
  const emissiveVein = adjustHex(accentHex, 0.92, 0);
  const emissiveNode = adjustHex(accentHex, 1.0, 40);

  const drawConduit = (x, y, w, h, isNode = false) => {
    ctx.fillStyle = veinGroove;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

    ctx.fillStyle = isNode ? emissiveNode : diffuseVein;
    ctx.fillRect(x, y, w, h);

    ectx.fillStyle = isNode ? emissiveNode : emissiveVein;
    ctx.fillRect(x, y, w, h);

    rctx.fillStyle = rgbStr(92, 92, 92);
    rctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    rctx.fillStyle = rgbStr(isNode ? 48 : 62, isNode ? 48 : 62, isNode ? 48 : 62);
    rctx.fillRect(x, y, w, h);
  };

  // Primary central vertical conduit spine (aligns vertically down pillar/wall centers!)
  drawConduit(63, 0, 2, 42, false);
  drawConduit(53, 40, 12, 2, false);
  drawConduit(53, 40, 2, 34, false);
  drawConduit(53, 72, 12, 2, false);
  drawConduit(63, 72, 2, 56, false);

  // Balanced secondary vertical circuit branches flanking the spine
  drawConduit(46, 12, 17, 1, false);
  drawConduit(46, 12, 1, 16, false);

  drawConduit(65, 22, 18, 1, false);
  drawConduit(82, 22, 1, 20, false);

  drawConduit(22, 64, 18, 1, false);
  drawConduit(22, 64, 1, 26, false);
  drawConduit(22, 89, 12, 1, false);

  drawConduit(65, 96, 22, 1, false);
  drawConduit(86, 80, 1, 17, false);
  drawConduit(86, 80, 14, 1, false);

  // Crisp glowing circuit junction nodes
  const nodes = [
    [62, 18], [45, 27], [81, 41],
    [52, 55], [62, 86],
    [33, 88], [99, 79],
  ];
  for (const [nx, ny] of nodes) {
    drawConduit(nx, ny, 3, 3, true);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: createBumpFromCanvas(diffCanvas, repeatX, repeatY),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates diffuse + emissive + bump + roughness pixel-art textures for dark metallic floor grates
 * with high specular contrast between reflective brushed steel ribs/frames (~0.27-0.36) and matte sub-cavities (~0.92).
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

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  const plateBase = mixHex('#181f2c', floorHex, 0.25);
  const plateFrame = mixHex('#232c3e', floorHex, 0.22);
  const cavityDark = adjustHex(plateBase, 0.42, -2);

  ctx.fillStyle = cavityDark;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Deep matte sub-grate shadow cavity (~0.93 roughness)
  rctx.fillStyle = rgbStr(238, 238, 238);
  rctx.fillRect(0, 0, size, size);

  // Faint thin under-grate conduit ticks so floor reads with depth without washing out
  ectx.fillStyle = adjustHex(accentHex, 0.34, 0);
  ectx.fillRect(63, 18, 2, 24);
  ectx.fillRect(63, 86, 2, 24);

  // Heavy beveled metallic outer border & central cross-frame (reflective brushed metal ~0.35 roughness)
  drawVoxelBrick(ctx, 0, 0, size, 10, plateFrame, rctx, 94);
  drawVoxelBrick(ctx, 0, size - 10, size, 10, plateFrame, rctx, 94);
  drawVoxelBrick(ctx, 0, 10, 10, size - 20, plateFrame, rctx, 94);
  drawVoxelBrick(ctx, size - 10, 10, 10, size - 20, plateFrame, rctx, 94);
  drawVoxelBrick(ctx, 58, 10, 12, size - 20, plateFrame, rctx, 88);
  drawVoxelBrick(ctx, 10, 58, size - 20, 12, plateFrame, rctx, 88);

  // Industrial metallic grate slats inside the 4 quadrants (polished top rib ~0.28, matte recessed slot ~0.92)
  const ribTop = adjustHex(plateFrame, 1.3, 11);
  const ribBase = adjustHex(plateBase, 1.08, 5);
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

      rctx.fillStyle = rgbStr(108, 108, 108);
      rctx.fillRect(qx, sy, qw, 3);
      rctx.fillStyle = rgbStr(70, 70, 70);
      rctx.fillRect(qx, sy, qw, 1);
    }
    ctx.fillStyle = ribShadow;
    ctx.fillRect(qx + 13, qy, 3, qh);
    ctx.fillRect(qx + 28, qy, 3, qh);

    rctx.fillStyle = rgbStr(118, 118, 118);
    rctx.fillRect(qx + 13, qy, 3, qh);
    rctx.fillRect(qx + 28, qy, 3, qh);
  }

  // Polished specular rivets (~0.22 roughness)
  const boltHi = adjustHex(plateFrame, 1.42, 18);
  const bolts = [
    [4, 4], [122, 4], [4, 122], [122, 122],
    [63, 4], [63, 122], [4, 63], [122, 63],
  ];
  ctx.fillStyle = boltHi;
  rctx.fillStyle = rgbStr(56, 56, 56);
  for (const [bx, by] of bolts) {
    ctx.fillRect(bx, by, 2, 2);
    rctx.fillRect(bx, by, 2, 2);
  }

  // Subtle 3x3 intersection status node
  ctx.fillStyle = mixHex(plateFrame, accentHex, 0.78);
  ctx.fillRect(63, 63, 3, 3);
  ectx.fillStyle = adjustHex(accentHex, 0.75, 0);
  ectx.fillRect(63, 63, 3, 3);
  rctx.fillStyle = rgbStr(52, 52, 52);
  rctx.fillRect(63, 63, 3, 3);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: createBumpFromCanvas(diffCanvas, repeatX, repeatY),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates diffuse + emissive + bump + roughness pixel-art textures for glowing architectural trim bands:
 * brushed metallic housing rails with a glossy 4px segmented neon core bar.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#171d29', repeatX = 1, repeatY = 1) {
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

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rctx = roughCanvas.getContext('2d');

  const railColor = mixHex('#18202e', darkHex, 0.3);

  ctx.fillStyle = railColor;
  ctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  rctx.fillStyle = rgbStr(156, 156, 156);
  rctx.fillRect(0, 0, width, height);

  // Beveled metallic top & bottom housing rails
  ctx.fillStyle = adjustHex(railColor, 1.42, 16);
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height - 4, width, 4);
  ctx.fillStyle = adjustHex(railColor, 0.58, 0);
  ctx.fillRect(0, 3, width, 1);
  ctx.fillRect(0, height - 4, width, 1);

  rctx.fillStyle = rgbStr(78, 78, 78);
  rctx.fillRect(0, 0, width, 3);
  rctx.fillRect(0, height - 3, width, 3);

  // Crisp 4px segmented neon filament (glossy glass ~0.18 roughness)
  const filamentHot = adjustHex(accentHex, 1.0, 45);
  for (let x = 0; x < width; x += 16) {
    ctx.fillStyle = accentHex;
    ctx.fillRect(x + 2, 6, 11, 4);
    ctx.fillStyle = filamentHot;
    ctx.fillRect(x + 3, 7, 9, 2);

    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 2, 6, 11, 4);
    ectx.fillStyle = filamentHot;
    ectx.fillRect(x + 3, 7, 9, 2);

    rctx.fillStyle = rgbStr(46, 46, 46);
    rctx.fillRect(x + 2, 6, 11, 4);

    ctx.fillStyle = adjustHex(railColor, 1.18, 8);
    ctx.fillRect(x + 13, 4, 3, 8);
    rctx.fillStyle = rgbStr(86, 86, 86);
    rctx.fillRect(x + 13, 4, 3, 8);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: createBumpFromCanvas(diffCanvas, repeatX, repeatY),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates molten slag / lava crust pixel-art hazard textures for SLAG_FOUNDRY floor channels
 * with glossy molten veins and rough cooled basalt crust islands.
 */
export function createMoltenLavaTextures(repeatX = 4, repeatY = 1) {
  const size = 64;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  ctx.fillStyle = '#ff4d00';
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#ff4d00';
  ectx.fillRect(0, 0, size, size);
  rctx.fillStyle = rgbStr(72, 72, 72);
  rctx.fillRect(0, 0, size, size);

  // Hot yellow-orange magma veins (glossy ~0.2) + dark cooled basalt crust islands (rough ~0.92)
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const h = ((x * 53 + y * 97) ^ (x * 13 + y * 7)) & 31;
      if (h < 8) {
        ctx.fillStyle = '#ffb300';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#ffb300';
        ectx.fillRect(x, y, 4, 4);
        rctx.fillStyle = rgbStr(48, 48, 48);
        rctx.fillRect(x, y, 4, 4);
      } else if (h > 22) {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#180804';
        ectx.fillRect(x, y, 4, 4);
        rctx.fillStyle = rgbStr(236, 236, 236);
        rctx.fillRect(x, y, 4, 4);
      } else if (h < 13) {
        ctx.fillStyle = '#ff7700';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#ff7700';
        ectx.fillRect(x, y, 4, 4);
        rctx.fillStyle = rgbStr(60, 60, 60);
        rctx.fillRect(x, y, 4, 4);
      }
    }
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: createBumpFromCanvas(diffCanvas, repeatX, repeatY),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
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

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 86);
  grad.addColorStop(0, mixHex('#0e172a', accentHex, 0.14));
  grad.addColorStop(0.6, '#080e1a');
  grad.addColorStop(1, '#040810');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  const nebColor = mixHex('#101c33', accentHex, 0.22);
  for (let i = 0; i < 22; i++) {
    const nx = ((i * 47 + 19) % 108) + 10;
    const ny = ((i * 71 + 31) % 108) + 10;
    const nw = 5 + (i % 4) * 3;
    ctx.fillStyle = nebColor;
    ctx.fillRect(nx, ny, nw, 3);
    ectx.fillStyle = nebColor;
    ectx.fillRect(nx, ny, nw, 3);
  }

  for (let i = 0; i < 68; i++) {
    const sx = ((i * 97 + 13) % (size - 8)) + 4;
    const sy = ((i * 53 + 29) % (size - 8)) + 4;
    const bright = i % 10 === 0;
    const tinted = i % 5 === 0;
    const starCol = bright ? '#e6f2ff' : tinted ? mixHex('#8fb0d8', accentHex, 0.55) : '#7b95ba';
    const dim = bright ? 2 : 1;

    ctx.fillStyle = starCol;
    ctx.fillRect(sx, sy, dim, dim);
    ectx.fillStyle = starCol;
    ectx.fillRect(sx, sy, dim, dim);
  }

  // Skylight frame cross-mullions
  ctx.fillStyle = '#171d29';
  ctx.fillRect(0, 0, size, 5);
  ctx.fillRect(0, size - 5, size, 5);
  ctx.fillRect(0, 0, 5, size);
  ctx.fillRect(size - 5, 0, 5, size);
  ctx.fillRect(62, 0, 4, size);
  ctx.fillRect(0, 62, size, 4);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, 5);
  ectx.fillRect(0, size - 5, size, 5);
  ectx.fillRect(0, 0, 5, size);
  ectx.fillRect(size - 5, 0, 5, size);
  ectx.fillRect(62, 0, 4, size);
  ectx.fillRect(0, 62, size, 4);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: createBumpFromCanvas(diffCanvas, repeatX, repeatY),
  };
}
