/**
 * src/textures.js
 * Procedural HTML5 <canvas> 3-map PBR pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter, zero external binary files):
 *   - `map` (SRGBColorSpace albedo / metallic F0 reflectance)
 *   - `bumpMap` (linear structural height relief for mortar grooves, bevels, slats & rivets)
 *   - `roughnessMap` (linear micro-surface roughness for strong matte-stone vs gleaming-metal contrast)
 *   - `emissiveMap` (SRGBColorSpace isolated neon circuit conduits, trims, magma & skylights)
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

function grayStr(v) {
  const cv = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${cv},${cv},${cv})`;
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

function createCanvasPair(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d') };
}

/**
 * Draws a weathered dark charcoal/obsidian stone masonry block across paired
 * diffuse (`ctx`), height/bump (`bctx`), and PBR roughness (`rctx`) canvases.
 * Produces deep recessed mortar bevels and a matte (~0.9) pitted stone surface.
 */
function drawWeatheredStoneBrick(ctx, bctx, rctx, x, y, w, h, baseHex) {
  const mortarDeep = adjustHex(baseHex, 0.34, -3);
  const mortarSlope = adjustHex(baseHex, 0.56, -2);
  const bevelShadow = adjustHex(baseHex, 0.72, -2);
  const bevelHighlight = adjustHex(baseHex, 1.28, 8);
  const cornerChisel = adjustHex(baseHex, 1.42, 12);

  // 1. Deep recessed outer mortar channel (2px) + 1px inner mortar bevel slope
  ctx.fillStyle = mortarDeep;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(18);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(255); // dead-matte recessed mortar
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = mortarSlope;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  bctx.fillStyle = grayStr(82);
  bctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  rctx.fillStyle = grayStr(252);
  rctx.fillRect(x + 2, y + 2, w - 4, h - 4);

  // 2. Main weathered charcoal/obsidian stone face
  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  bctx.fillStyle = grayStr(164);
  bctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  rctx.fillStyle = grayStr(242); // matte stone (~0.90 effective roughness)
  rctx.fillRect(x + 3, y + 3, w - 6, h - 6);

  // 3. Chiseled stone edge bevels (top/left catch overhead skylight; bottom/right step into mortar)
  ctx.fillStyle = bevelHighlight;
  ctx.fillRect(x + 3, y + 3, w - 7, 2);
  ctx.fillRect(x + 3, y + 3, 2, h - 7);
  ctx.fillStyle = cornerChisel;
  ctx.fillRect(x + 3, y + 3, 3, 2);

  bctx.fillStyle = grayStr(204);
  bctx.fillRect(x + 3, y + 3, w - 7, 2);
  bctx.fillRect(x + 3, y + 3, 2, h - 7);

  rctx.fillStyle = grayStr(208); // slightly worn stone arris edge
  rctx.fillRect(x + 3, y + 3, w - 7, 2);
  rctx.fillRect(x + 3, y + 3, 2, h - 7);

  ctx.fillStyle = bevelShadow;
  ctx.fillRect(x + 4, y + h - 5, w - 7, 2);
  ctx.fillRect(x + w - 5, y + 4, 2, h - 7);
  bctx.fillStyle = grayStr(120);
  bctx.fillRect(x + 4, y + h - 5, w - 7, 2);
  bctx.fillRect(x + w - 5, y + 4, 2, h - 7);

  // 4. Weathered stone micro-pitting, hairline chips & obsidian mineral flecks
  for (let py = y + 6; py < y + h - 6; py += 3) {
    for (let px = x + 6; px < x + w - 6; px += 3) {
      const hsh = ((px * 73 + py * 139) ^ (px * 19 + py * 11)) & 31;
      if (hsh < 3) {
        // Tiny cleaved obsidian mineral fleck
        ctx.fillStyle = adjustHex(baseHex, 1.18, 5);
        ctx.fillRect(px, py, 2, 2);
        bctx.fillStyle = grayStr(184);
        bctx.fillRect(px, py, 2, 2);
        rctx.fillStyle = grayStr(192);
        rctx.fillRect(px, py, 2, 2);
      } else if (hsh > 25) {
        // Weathered stone pit / micro-spall
        const pw = hsh === 31 ? 3 : 2;
        ctx.fillStyle = adjustHex(baseHex, 0.74, -2);
        ctx.fillRect(px, py, pw, 2);
        bctx.fillStyle = grayStr(106);
        bctx.fillRect(px, py, pw, 2);
        rctx.fillStyle = grayStr(255);
        rctx.fillRect(px, py, pw, 2);
      }
    }
  }
}

/**
 * Draws a machined reflective metallic plate frame across paired diffuse (`ctx`),
 * bump (`bctx`), and roughness (`rctx`) canvases for industrial grates & trims.
 */
function drawMetallicFramePlate(ctx, bctx, rctx, x, y, w, h, baseHex) {
  const seam = adjustHex(baseHex, 0.42, -4);
  const bevelHi = adjustHex(baseHex, 1.38, 18);
  const bevelLo = adjustHex(baseHex, 0.68, -2);

  ctx.fillStyle = seam;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(46);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(248);
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  bctx.fillStyle = grayStr(202);
  bctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  rctx.fillStyle = grayStr(220); // brushed steel (~0.29 effective roughness at mat.roughness ~0.33)
  rctx.fillRect(x + 1, y + 1, w - 2, h - 2);

  // Polished chamfered top/left metallic rim
  ctx.fillStyle = bevelHi;
  ctx.fillRect(x + 1, y + 1, w - 3, 2);
  ctx.fillRect(x + 1, y + 1, 2, h - 3);
  bctx.fillStyle = grayStr(236);
  bctx.fillRect(x + 1, y + 1, w - 3, 2);
  bctx.fillRect(x + 1, y + 1, 2, h - 3);
  rctx.fillStyle = grayStr(168); // polished gleaming metal edge (~0.22 effective roughness)
  rctx.fillRect(x + 1, y + 1, w - 3, 2);
  rctx.fillRect(x + 1, y + 1, 2, h - 3);

  ctx.fillStyle = bevelLo;
  ctx.fillRect(x + 2, y + h - 3, w - 3, 2);
  ctx.fillRect(x + w - 3, y + 2, 2, h - 3);
  bctx.fillStyle = grayStr(148);
  bctx.fillRect(x + 2, y + h - 3, w - 3, 2);
  bctx.fillRect(x + w - 3, y + 2, 2, h - 3);

  // Fine horizontal brushed-metal striations
  for (let py = y + 3; py < y + h - 3; py += 2) {
    const streak = ((py * 37 + x * 17) & 7) < 3;
    if (streak) {
      ctx.fillStyle = adjustHex(baseHex, 1.12, 5);
      ctx.fillRect(x + 3, py, Math.max(1, w - 6), 1);
      rctx.fillStyle = grayStr(196);
      rctx.fillRect(x + 3, py, Math.max(1, w - 6), 1);
    }
  }
}

/**
 * Generates paired 3-map PBR + emissive textures (`{ map, emissiveMap, bumpMap, roughnessMap }`)
 * for weathered dark charcoal/obsidian stone walls & pillars (`roughness ~0.9`) with deep recessed
 * mortar bevels, metallic anchor bolts, and crisp vertical circuit conduit inlays.
 */
export function createCyberWallTextures(wallHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  // Weathered dark charcoal/obsidian palette (#121722 .. #212a3b) tinted subtly by biome
  const obsidianDark = mixHex('#131822', wallHex, 0.24);
  const charcoalMid = mixHex('#1a212f', wallHex, 0.24);
  const slateWeathered = mixHex('#222b3d', wallHex, 0.2);

  ctx.fillStyle = adjustHex(obsidianDark, 0.36, 0);
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(16);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(255);
  rctx.fillRect(0, 0, size, size);

  // Pure black emissive base so matte stone blocks never self-glow or wash out
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // 4 staggered obsidian masonry courses across 128x128
  const rows = [
    { y: 0, h: 32, bricks: [[0, 64, charcoalMid], [64, 64, obsidianDark]] },
    { y: 32, h: 32, bricks: [[0, 32, obsidianDark], [32, 64, slateWeathered], [96, 32, obsidianDark]] },
    { y: 64, h: 32, bricks: [[0, 64, obsidianDark], [64, 64, charcoalMid]] },
    { y: 96, h: 32, bricks: [[0, 40, charcoalMid], [40, 56, obsidianDark], [96, 32, slateWeathered]] },
  ];

  for (const row of rows) {
    for (const [bx, bw, col] of row.bricks) {
      drawWeatheredStoneBrick(ctx, bctx, rctx, bx, row.y, bw, row.h, col);
    }
  }

  // Recessed metallic anchor bolts set into stone pockets (gleaming low-roughness metal accents)
  const boltColor = adjustHex('#526480', 1.15, 10);
  const boltSocket = adjustHex(obsidianDark, 0.38, 0);
  const bolts = [
    [7, 7], [55, 7], [71, 7], [119, 7],
    [39, 39], [88, 39],
    [7, 71], [55, 71], [71, 71], [119, 71],
  ];
  for (const [rx, ry] of bolts) {
    ctx.fillStyle = boltSocket;
    ctx.fillRect(rx - 1, ry - 1, 4, 4);
    bctx.fillStyle = grayStr(42);
    bctx.fillRect(rx - 1, ry - 1, 4, 4);

    ctx.fillStyle = boltColor;
    ctx.fillRect(rx, ry, 2, 2);
    bctx.fillStyle = grayStr(232);
    bctx.fillRect(rx, ry, 2, 2);
    rctx.fillStyle = grayStr(78); // glossy metallic bolt head
    rctx.fillRect(rx, ry, 2, 2);
  }

  // Crisp inlaid vertical circuit conduit channels (recessed groove + glossy glass emitter)
  const veinGroove = adjustHex(obsidianDark, 0.35, 0);
  const diffuseVein = mixHex(charcoalMid, accentHex, 0.74);
  const emissiveVein = adjustHex(accentHex, 0.92, 0);
  const emissiveNode = adjustHex(accentHex, 1.0, 42);

  const drawConduit = (x, y, w, h, isNode = false) => {
    ctx.fillStyle = veinGroove;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    bctx.fillStyle = grayStr(48);
    bctx.fillRect(x - 1, y - 1, w + 2, h + 2);

    ctx.fillStyle = isNode ? emissiveNode : diffuseVein;
    ctx.fillRect(x, y, w, h);
    bctx.fillStyle = grayStr(isNode ? 146 : 108);
    bctx.fillRect(x, y, w, h);
    rctx.fillStyle = grayStr(72); // smooth glass conduit inlay gleams against matte stone
    rctx.fillRect(x, y, w, h);

    ectx.fillStyle = isNode ? emissiveNode : emissiveVein;
    ctx.fillStyle = isNode ? emissiveNode : diffuseVein;
    ectx.fillRect(x, y, w, h);
  };

  // Primary central vertical conduit spine
  drawConduit(63, 0, 2, 42, false);
  drawConduit(53, 40, 12, 2, false);
  drawConduit(53, 40, 2, 34, false);
  drawConduit(53, 72, 12, 2, false);
  drawConduit(63, 72, 2, 56, false);

  // Secondary vertical circuit branches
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
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates scale-flexible weathered dark charcoal/obsidian stone PBR textures
 * (`{ map, bumpMap, roughnessMap }`) with chiseled mortar seams and pitted micro-relief
 * for stepped wall buttresses, pilasters, cover blocks, and pillar plinths (`roughness ~0.9`).
 */
export function createObsidianStoneTextures(wallHex = '#141a24', repeatX = 1, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const stoneDark = mixHex('#151b26', wallHex, 0.25);
  const stoneMid = mixHex('#1d2534', wallHex, 0.22);

  drawWeatheredStoneBrick(ctx, bctx, rctx, 0, 0, 64, 32, stoneMid);
  drawWeatheredStoneBrick(ctx, bctx, rctx, 0, 32, 32, 32, stoneDark);
  drawWeatheredStoneBrick(ctx, bctx, rctx, 32, 32, 32, 32, stoneMid);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates brushed industrial alloy PBR textures (`{ map, bumpMap, roughnessMap }`)
 * for metallic catwalk railings, stanchions, girder flanges, and louver mullions
 * (`roughness ~0.28-0.32`, `metalness ~0.85`).
 */
export function createBrushedAlloyTextures(metalHex = '#3e4c63', repeatX = 1, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  drawMetallicFramePlate(ctx, bctx, rctx, 0, 0, size, size, metalHex);

  // Subtle machined seam & corner rivets
  ctx.fillStyle = adjustHex(metalHex, 0.52, -4);
  ctx.fillRect(0, 31, size, 2);
  bctx.fillStyle = grayStr(72);
  bctx.fillRect(0, 31, size, 2);
  rctx.fillStyle = grayStr(244);
  rctx.fillRect(0, 31, size, 2);

  const rivetHi = adjustHex(metalHex, 1.38, 18);
  for (const [rx, ry] of [[5, 5], [57, 5], [5, 57], [57, 57], [5, 26], [57, 36]]) {
    ctx.fillStyle = rivetHi;
    ctx.fillRect(rx, ry, 2, 2);
    bctx.fillStyle = grayStr(248);
    bctx.fillRect(rx, ry, 2, 2);
    rctx.fillStyle = grayStr(156);
    rctx.fillRect(rx, ry, 2, 2);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates paired 3-map PBR + emissive textures (`{ map, emissiveMap, bumpMap, roughnessMap }`)
 * for reflective metallic catwalk grates & arena floor grates (`roughness ~0.3`, `metalness ~0.85`)
 * so overhead skylights and neon accents gleam crisply off beveled slats, frames, and rivets.
 */
export function createFloorGrateTextures(floorHex, accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  // Metallic F0 reflectance palette: gunmetal steel frame + bright polished rib edges over dark pit slots
  const steelBase = mixHex('#2c374b', floorHex, 0.18);
  const steelFrame = mixHex('#3c4a63', floorHex, 0.15);
  const cavityDark = mixHex('#080b12', floorHex, 0.25);

  ctx.fillStyle = cavityDark;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(14);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(255); // deep grate openings stay matte
  rctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Faint under-grate conduit ticks for sub-floor depth
  ectx.fillStyle = adjustHex(accentHex, 0.34, 0);
  ectx.fillRect(63, 18, 2, 24);
  ectx.fillRect(63, 86, 2, 24);

  // Beveled brushed-steel outer border & central structural cross-frame
  drawMetallicFramePlate(ctx, bctx, rctx, 0, 0, size, 10, steelFrame);
  drawMetallicFramePlate(ctx, bctx, rctx, 0, size - 10, size, 10, steelFrame);
  drawMetallicFramePlate(ctx, bctx, rctx, 0, 10, 10, size - 20, steelFrame);
  drawMetallicFramePlate(ctx, bctx, rctx, size - 10, 10, 10, size - 20, steelFrame);
  drawMetallicFramePlate(ctx, bctx, rctx, 58, 10, 12, size - 20, steelFrame);
  drawMetallicFramePlate(ctx, bctx, rctx, 10, 58, size - 20, 12, steelFrame);

  // Industrial metallic grate slats inside the 4 quadrants with gleaming top bevels
  const ribTop = adjustHex(steelFrame, 1.38, 22);
  const ribBase = adjustHex(steelBase, 1.14, 8);
  const ribCross = adjustHex(steelBase, 0.72, 0);

  const quadrants = [
    [12, 12, 44, 44],
    [72, 12, 44, 44],
    [12, 72, 44, 44],
    [72, 72, 44, 44],
  ];

  for (const [qx, qy, qw, qh] of quadrants) {
    // Lower perpendicular support stringers
    ctx.fillStyle = ribCross;
    ctx.fillRect(qx + 13, qy, 3, qh);
    ctx.fillRect(qx + 28, qy, 3, qh);
    bctx.fillStyle = grayStr(118);
    bctx.fillRect(qx + 13, qy, 3, qh);
    bctx.fillRect(qx + 28, qy, 3, qh);
    rctx.fillStyle = grayStr(228);
    rctx.fillRect(qx + 13, qy, 3, qh);
    rctx.fillRect(qx + 28, qy, 3, qh);

    // Upper machined grate louvers
    for (let sy = qy + 2; sy < qy + qh - 2; sy += 7) {
      ctx.fillStyle = ribBase;
      ctx.fillRect(qx, sy, qw, 3);
      ctx.fillStyle = ribTop;
      ctx.fillRect(qx, sy, qw, 1);

      bctx.fillStyle = grayStr(176);
      bctx.fillRect(qx, sy, qw, 3);
      bctx.fillStyle = grayStr(228);
      bctx.fillRect(qx, sy, qw, 1);

      rctx.fillStyle = grayStr(210);
      rctx.fillRect(qx, sy, qw, 3);
      rctx.fillStyle = grayStr(156); // polished slat top ridge gleams brightly
      rctx.fillRect(qx, sy, qw, 1);
    }
  }

  // Polished steel corner & cross-frame rivets
  const boltHi = adjustHex(steelFrame, 1.46, 26);
  const bolts = [
    [4, 4], [122, 4], [4, 122], [122, 122],
    [63, 4], [63, 122], [4, 63], [122, 63],
  ];
  for (const [bx, by] of bolts) {
    ctx.fillStyle = boltHi;
    ctx.fillRect(bx, by, 2, 2);
    bctx.fillStyle = grayStr(250);
    bctx.fillRect(bx, by, 2, 2);
    rctx.fillStyle = grayStr(148);
    rctx.fillRect(bx, by, 2, 2);
  }

  // Central 3x3 status node
  ctx.fillStyle = mixHex(steelFrame, accentHex, 0.78);
  ctx.fillRect(63, 63, 3, 3);
  bctx.fillStyle = grayStr(192);
  bctx.fillRect(63, 63, 3, 3);
  rctx.fillStyle = grayStr(120);
  rctx.fillRect(63, 63, 3, 3);
  ectx.fillStyle = adjustHex(accentHex, 0.75, 0);
  ectx.fillRect(63, 63, 3, 3);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates paired 3-map PBR + emissive textures (`{ map, emissiveMap, bumpMap, roughnessMap }`)
 * for reflective metallic floor/catwalk/wall trim bands (`roughness ~0.28`, `metalness ~0.85`):
 * polished gunmetal housing rails framing a crisp 4px segmented neon core bar.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#171d29', repeatX = 1, repeatY = 1) {
  const width = 64;
  const height = 16;

  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const railMetal = mixHex('#38465e', darkHex, 0.22);
  const channelDark = adjustHex(railMetal, 0.45, -2);

  ctx.fillStyle = channelDark;
  ctx.fillRect(0, 0, width, height);
  bctx.fillStyle = grayStr(64);
  bctx.fillRect(0, 0, width, height);
  rctx.fillStyle = grayStr(228);
  rctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Polished beveled metallic top & bottom housing rails
  const railHi = adjustHex(railMetal, 1.44, 24);
  ctx.fillStyle = railMetal;
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height - 4, width, 4);
  ctx.fillStyle = railHi;
  ctx.fillRect(0, 1, width, 2);
  ctx.fillRect(0, height - 3, width, 2);

  bctx.fillStyle = grayStr(228);
  bctx.fillRect(0, 0, width, 4);
  bctx.fillRect(0, height - 4, width, 4);
  rctx.fillStyle = grayStr(164); // gleaming polished metal edge
  rctx.fillRect(0, 0, width, 4);
  rctx.fillRect(0, height - 4, width, 4);

  // Recessed groove lips
  ctx.fillStyle = adjustHex(railMetal, 0.48, 0);
  ctx.fillRect(0, 4, width, 1);
  ctx.fillRect(0, height - 5, width, 1);
  bctx.fillStyle = grayStr(38);
  bctx.fillRect(0, 4, width, 1);
  bctx.fillRect(0, height - 5, width, 1);

  // Crisp 4px segmented neon filament + raised metallic retaining clasps
  const filamentHot = adjustHex(accentHex, 1.0, 45);
  const claspMetal = adjustHex(railMetal, 1.25, 14);
  for (let x = 0; x < width; x += 16) {
    ctx.fillStyle = accentHex;
    ctx.fillRect(x + 2, 6, 11, 4);
    ctx.fillStyle = filamentHot;
    ctx.fillRect(x + 3, 7, 9, 2);

    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 2, 6, 11, 4);
    ectx.fillStyle = filamentHot;
    ectx.fillRect(x + 3, 7, 9, 2);

    bctx.fillStyle = grayStr(152);
    bctx.fillRect(x + 2, 6, 11, 4);
    rctx.fillStyle = grayStr(132);
    rctx.fillRect(x + 2, 6, 11, 4);

    // Metallic retaining clasp
    ctx.fillStyle = claspMetal;
    ctx.fillRect(x + 13, 4, 3, 8);
    bctx.fillStyle = grayStr(242);
    bctx.fillRect(x + 13, 4, 3, 8);
    rctx.fillStyle = grayStr(158);
    rctx.fillRect(x + 13, 4, 3, 8);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates molten slag / lava crust 3-map PBR + emissive hazard textures for SLAG_FOUNDRY channels:
 * matte raised cooled basalt crust islands floating over smooth, intensely glowing magma veins.
 */
export function createMoltenLavaTextures(repeatX = 4, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  ctx.fillStyle = '#eb4400';
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#eb4400';
  ectx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(72);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(88);
  rctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const h = ((x * 53 + y * 97) ^ (x * 13 + y * 7)) & 31;
      if (h < 8) {
        // White-hot amber magma core vein (smooth & sunken)
        ctx.fillStyle = '#ffaa00';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#ffaa00';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(46);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(64);
        rctx.fillRect(x, y, 4, 4);
      } else if (h > 22) {
        // Cooled dark basalt slag crust island (raised & craggy matte)
        ctx.fillStyle = '#20110c';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#120502';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(226);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(248);
        rctx.fillRect(x, y, 4, 4);
      } else if (h < 13) {
        ctx.fillStyle = '#ff6f00';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#ff6f00';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(58);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(76);
        rctx.fillRect(x, y, 4, 4);
      }
    }
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates deep-space observatory starfield + metallic cross-mullion skylight 3-map PBR textures.
 */
export function createStarfieldSkylightTextures(accentHex = '#00f2ff', repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 86);
  grad.addColorStop(0, mixHex('#0e172a', accentHex, 0.16));
  grad.addColorStop(0.6, '#080e1a');
  grad.addColorStop(1, '#040810');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  // Smooth armoured observatory glass pane
  bctx.fillStyle = grayStr(80);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(48);
  rctx.fillRect(0, 0, size, size);

  const nebColor = mixHex('#101c33', accentHex, 0.24);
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

  // Raised metallic skylight cross-mullions
  const mullionRects = [
    [0, 0, size, 5],
    [0, size - 5, size, 5],
    [0, 0, 5, size],
    [size - 5, 0, 5, size],
    [62, 0, 4, size],
    [0, 62, size, 4],
  ];
  for (const [mx, my, mw, mh] of mullionRects) {
    ctx.fillStyle = '#252f42';
    ctx.fillRect(mx, my, mw, mh);
    ectx.fillStyle = '#000000';
    ectx.fillRect(mx, my, mw, mh);
    bctx.fillStyle = grayStr(228);
    bctx.fillRect(mx, my, mw, mh);
    rctx.fillStyle = grayStr(180);
    rctx.fillRect(mx, my, mw, mh);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}
