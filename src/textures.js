/**
 * src/textures.js
 * Procedural HTML5 <canvas> 3-map PBR pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter, zero external binary files):
 *   - `map` (SRGBColorSpace dark charcoal/obsidian concrete & brushed gunmetal albedo)
 *   - `bumpMap` (linear structural height relief for ashlar block seams, rivets, panels & louvers)
 *   - `roughnessMap` (linear micro-surface roughness enforcing 0.78–0.92 matte stone and
 *      0.38–0.50 brushed metal grates — never mirror-like 0.1 floor glare)
 *   - `emissiveMap` (SRGBColorSpace; 100% non-emissive #000000 on standard walls, pillars,
 *      ceilings & floors so glow comes ONLY from physical 3D recessed veins/channels/shrines)
 */

import * as THREE from 'three';

function hexToRgb(hex) {
  const clean = String(hex || '#181e28').replace('#', '');
  const num = parseInt(clean, 16) || 0x181e28;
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

function hash2D(x, y, seed = 17) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) & 255;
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
 * Draws a monumental weathered dark charcoal/obsidian concrete ashlar block
 * (#141820 .. #232a36) across paired diffuse (`ctx`), height/bump (`bctx`),
 * and PBR roughness (`rctx`) canvases.
 * Effective roughness stays strictly in 0.78–0.92 (matte architectural mass).
 */
function drawWeatheredConcreteBlock(ctx, bctx, rctx, x, y, w, h, baseHex, seed = 1) {
  const jointDeep = adjustHex(baseHex, 0.42, -3);
  const jointSlope = adjustHex(baseHex, 0.68, -1);
  const arrisHi = adjustHex(baseHex, 1.16, 4);
  const arrisLo = adjustHex(baseHex, 0.78, -2);

  // 1. Recessed shadow expansion seam (2px) + chamfered concrete lip (1px)
  ctx.fillStyle = jointDeep;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(22);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(255);
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = jointSlope;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  bctx.fillStyle = grayStr(88);
  bctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  rctx.fillStyle = grayStr(250);
  rctx.fillRect(x + 2, y + 2, w - 4, h - 4);

  // 2. Main dark charcoal concrete / obsidian slab face
  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  bctx.fillStyle = grayStr(166);
  bctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  rctx.fillStyle = grayStr(236); // ~0.85-0.90 effective roughness
  bctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  rctx.fillRect(x + 3, y + 3, w - 6, h - 6);

  // 3. Subtle top/left chiseled arris highlight & bottom/right shadow bevel
  ctx.fillStyle = arrisHi;
  ctx.fillRect(x + 3, y + 3, w - 7, 1);
  ctx.fillRect(x + 3, y + 3, 1, h - 7);
  bctx.fillStyle = grayStr(196);
  bctx.fillRect(x + 3, y + 3, w - 7, 1);
  bctx.fillRect(x + 3, y + 3, 1, h - 7);
  rctx.fillStyle = grayStr(222);
  rctx.fillRect(x + 3, y + 3, w - 7, 1);
  rctx.fillRect(x + 3, y + 3, 1, h - 7);

  ctx.fillStyle = arrisLo;
  ctx.fillRect(x + 4, y + h - 4, w - 7, 1);
  ctx.fillRect(x + w - 4, y + 4, 1, h - 7);
  bctx.fillStyle = grayStr(124);
  bctx.fillRect(x + 4, y + h - 4, w - 7, 1);
  bctx.fillRect(x + w - 4, y + 4, 1, h - 7);

  // 4. Vertical water-grime streaks descending from upper mortar seam
  for (let gx = x + 5; gx < x + w - 5; gx += 4) {
    const streakHash = hash2D(gx, y, seed + 11);
    if (streakHash < 86) {
      const streakLen = Math.min(h - 8, 5 + (streakHash % 14));
      ctx.fillStyle = adjustHex(baseHex, 0.84, -2);
      ctx.fillRect(gx, y + 4, 2, streakLen);
      rctx.fillStyle = grayStr(248);
      rctx.fillRect(gx, y + 4, 2, streakLen);
    }
  }

  // 5. Subtle pitted stone grain, aggregate variation & weathered spalls
  for (let py = y + 5; py < y + h - 5; py += 2) {
    for (let px = x + 5; px < x + w - 5; px += 2) {
      const hsh = hash2D(px, py, seed);
      if (hsh < 18) {
        ctx.fillStyle = adjustHex(baseHex, 1.09, 2);
        ctx.fillRect(px, py, 2, 2);
        bctx.fillStyle = grayStr(178);
        bctx.fillRect(px, py, 2, 2);
        rctx.fillStyle = grayStr(220);
        rctx.fillRect(px, py, 2, 2);
      } else if (hsh > 234) {
        const pw = hsh > 248 ? 3 : 2;
        ctx.fillStyle = adjustHex(baseHex, 0.79, -2);
        ctx.fillRect(px, py, pw, 2);
        bctx.fillStyle = grayStr(116);
        bctx.fillRect(px, py, pw, 2);
        rctx.fillStyle = grayStr(252);
        rctx.fillRect(px, py, pw, 2);
      }
    }
  }
}

/**
 * Draws a heavy brushed dark gunmetal structural plate (#191f29 .. #28303e)
 * across diffuse (`ctx`), bump (`bctx`), and roughness (`rctx`) canvases.
 * Roughness values stay high enough (gray 214..248) so metal grates & trusses stay in
 * the soft 0.38–0.50 brushed-alloy range without blinding mirror hotspots.
 */
function drawBrushedGunmetalPlate(ctx, bctx, rctx, x, y, w, h, baseHex, seed = 7) {
  const seam = adjustHex(baseHex, 0.48, -3);
  const bevelHi = adjustHex(baseHex, 1.22, 7);
  const bevelLo = adjustHex(baseHex, 0.74, -2);

  ctx.fillStyle = seam;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(44);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(250);
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  bctx.fillStyle = grayStr(192);
  bctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  rctx.fillStyle = grayStr(228); // paired with mat.roughness ~0.44-0.48 -> ~0.40-0.44 effective
  rctx.fillRect(x + 1, y + 1, w - 2, h - 2);

  // Subtle chamfered gunmetal edge
  ctx.fillStyle = bevelHi;
  ctx.fillRect(x + 1, y + 1, Math.max(1, w - 3), 1);
  ctx.fillRect(x + 1, y + 1, 1, Math.max(1, h - 3));
  bctx.fillStyle = grayStr(222);
  bctx.fillRect(x + 1, y + 1, Math.max(1, w - 3), 1);
  bctx.fillRect(x + 1, y + 1, 1, Math.max(1, h - 3));
  rctx.fillStyle = grayStr(210);
  rctx.fillRect(x + 1, y + 1, Math.max(1, w - 3), 1);
  rctx.fillRect(x + 1, y + 1, 1, Math.max(1, h - 3));

  ctx.fillStyle = bevelLo;
  ctx.fillRect(x + 2, y + h - 2, Math.max(1, w - 3), 1);
  ctx.fillRect(x + w - 2, y + 2, 1, Math.max(1, h - 3));
  bctx.fillStyle = grayStr(142);
  bctx.fillRect(x + 2, y + h - 2, Math.max(1, w - 3), 1);
  bctx.fillRect(x + w - 2, y + 2, 1, Math.max(1, h - 3));

  // Directional brushed-gunmetal micro-grain + subtle seam grime
  for (let py = y + 2; py < y + h - 2; py += 2) {
    const hsh = hash2D(x, py, seed);
    if (hsh < 78 && w > 6) {
      ctx.fillStyle = adjustHex(baseHex, 1.08, 2);
      ctx.fillRect(x + 3, py, w - 6, 1);
      rctx.fillStyle = grayStr(218);
      rctx.fillRect(x + 3, py, w - 6, 1);
    } else if (hsh > 210 && w > 6) {
      ctx.fillStyle = adjustHex(baseHex, 0.88, -1);
      ctx.fillRect(x + 2, py, w - 4, 1);
      rctx.fillStyle = grayStr(240);
      rctx.fillRect(x + 2, py, w - 4, 1);
    }
  }
}

/**
 * Generates paired 3-map PBR + zero-emissive textures (`{ map, emissiveMap, bumpMap, roughnessMap }`)
 * for monumental dark charcoal/obsidian concrete & armored gunmetal-bolted walls and pillars.
 *
 * NOTE: `emissiveMap` is 100% pure black (#000000) — NO busy TRON circuit wallpaper!
 * Emissive glow in the world comes exclusively from physical 3D recessed channels, pillar veins,
 * and recessed wall shrines.
 */
export function createCyberWallTextures(wallHex, _accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  // Monumental dark charcoal / obsidian concrete palette (calibrated for sRGB->linear PBR shading)
  const charcoalDeep = mixHex('#232936', wallHex || '#1a202c', 0.18);
  const charcoalMid = mixHex('#2b3342', wallHex || '#202836', 0.18);
  const slateUpper = mixHex('#323c4d', wallHex || '#263040', 0.16);
  const gunmetalBand = mixHex('#354052', wallHex || '#283244', 0.14);

  ctx.fillStyle = adjustHex(charcoalDeep, 0.44, 0);
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(18);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(255);
  rctx.fillRect(0, 0, size, size);

  // 100% non-emissive wall mass: zero circuit wallpaper
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Monumental cyclopean concrete courses + horizontal brushed gunmetal structural stringcourse
  const courses = [
    { y: 0, h: 40, blocks: [[0, 64, charcoalMid, 1], [64, 64, charcoalDeep, 2]] },
    { y: 40, h: 24, blocks: [[0, 32, charcoalDeep, 3], [32, 64, slateUpper, 4], [96, 32, charcoalDeep, 5]] },
    { y: 76, h: 52, blocks: [[0, 76, charcoalDeep, 6], [76, 52, charcoalMid, 7]] },
  ];

  for (const row of courses) {
    for (const [bx, bw, col, s] of row.blocks) {
      drawWeatheredConcreteBlock(ctx, bctx, rctx, bx, row.y, bw, row.h, col, s);
    }
  }

  // Horizontal heavy brushed gunmetal structural tie-beam band at y = 64..76 (non-emissive)
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, 64, 64, 12, gunmetalBand, 31);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 64, 64, 64, 12, gunmetalBand, 32);

  // Recessed form-tie pockets & dark steel anchor rivets
  const pocketDark = adjustHex(charcoalDeep, 0.46, -2);
  const rivetSteel = adjustHex(gunmetalBand, 1.24, 6);
  const tiePockets = [
    [10, 10], [54, 10], [74, 10], [118, 10],
    [40, 50], [88, 50],
    [8, 69], [56, 69], [72, 69], [120, 69],
    [12, 90], [64, 90], [88, 90], [116, 90],
  ];
  for (const [rx, ry] of tiePockets) {
    ctx.fillStyle = pocketDark;
    ctx.fillRect(rx - 1, ry - 1, 4, 4);
    bctx.fillStyle = grayStr(46);
    bctx.fillRect(rx - 1, ry - 1, 4, 4);
    rctx.fillStyle = grayStr(252);
    rctx.fillRect(rx - 1, ry - 1, 4, 4);

    ctx.fillStyle = rivetSteel;
    ctx.fillRect(rx, ry, 2, 2);
    bctx.fillStyle = grayStr(214);
    bctx.fillRect(rx, ry, 2, 2);
    rctx.fillStyle = grayStr(196);
    rctx.fillRect(rx, ry, 2, 2);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates weathered dark charcoal/obsidian stone PBR textures (`{ map, bumpMap, roughnessMap }`)
 * for 3D buttress columns, recessed alcove arches, vaults, and plinths (`roughness: 0.80–0.92`).
 */
export function createObsidianStoneTextures(wallHex = '#151922', repeatX = 1, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const stoneDark = mixHex('#232936', wallHex, 0.18);
  const stoneMid = mixHex('#2c3444', wallHex, 0.16);
  const stoneWeathered = mixHex('#333d4f', wallHex, 0.15);

  drawWeatheredConcreteBlock(ctx, bctx, rctx, 0, 0, 64, 32, stoneMid, 41);
  drawWeatheredConcreteBlock(ctx, bctx, rctx, 0, 32, 32, 32, stoneDark, 42);
  drawWeatheredConcreteBlock(ctx, bctx, rctx, 32, 32, 32, 32, stoneWeathered, 43);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates dark brushed gunmetal alloy PBR textures (`{ map, bumpMap, roughnessMap }`)
 * for 3D catwalk railings, 1.2m under-trusses, bridge girders, and recessed shrine frames
 * (`roughness: 0.38–0.48`, `metalness ~0.78–0.84`).
 */
export function createBrushedAlloyTextures(metalHex = '#323c4e', repeatX = 1, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const baseGunmetal = mixHex('#333d4f', metalHex || '#323c4e', 0.35);
  const lowerGunmetal = mixHex('#2a3342', metalHex || '#2a3342', 0.3);

  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, 0, size, 32, baseGunmetal, 51);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, 32, size, 32, lowerGunmetal, 52);

  const rivetHi = adjustHex(baseGunmetal, 1.26, 8);
  const rivetShadow = adjustHex(baseGunmetal, 0.52, -3);
  for (const [rx, ry] of [
    [5, 5], [57, 5], [5, 25], [57, 25],
    [5, 37], [57, 37], [5, 57], [57, 57],
  ]) {
    ctx.fillStyle = rivetShadow;
    ctx.fillRect(rx - 1, ry - 1, 3, 3);
    ctx.fillStyle = rivetHi;
    ctx.fillRect(rx, ry, 2, 2);
    bctx.fillStyle = grayStr(232);
    bctx.fillRect(rx, ry, 2, 2);
    rctx.fillStyle = grayStr(198);
    rctx.fillRect(rx, ry, 2, 2);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates paired 3-map PBR + non-emissive textures (`{ map, emissiveMap, bumpMap, roughnessMap }`)
 * for industrial dark gunmetal floor plating, catwalk grating & bridge decks.
 *
 * Enforces `roughness >= 0.42` (no mirror-like highlights or white floor glare)
 * and 100% black `#000000` `emissiveMap` (no busy neon floor dots).
 */
export function createFloorGrateTextures(floorHex, _accentHex, repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const plateSteel = mixHex('#1d232e', floorHex || '#161b24', 0.16);
  const frameGunmetal = mixHex('#232a36', floorHex || '#1a202b', 0.14);
  const cavityDark = mixHex('#0c0f15', floorHex || '#0a0d12', 0.18);

  ctx.fillStyle = cavityDark;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(20);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(255);
  rctx.fillRect(0, 0, size, size);

  // Zero floor self-emission so floors read as heavy dark steel & stone
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Heavy outer gunmetal deck framing & central structural cross-members
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, 0, size, 12, frameGunmetal, 61);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, size - 12, size, 12, frameGunmetal, 62);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 0, 12, 12, size - 24, frameGunmetal, 63);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, size - 12, 12, 12, size - 24, frameGunmetal, 64);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 57, 12, 14, size - 24, frameGunmetal, 65);
  drawBrushedGunmetalPlate(ctx, bctx, rctx, 12, 57, size - 24, 14, frameGunmetal, 66);

  // Serrated industrial grate louvers inside the 4 recessed bays (roughness gray >= 218)
  const ribTop = adjustHex(frameGunmetal, 1.18, 5);
  const ribBase = adjustHex(plateSteel, 1.04, 2);
  const ribCross = adjustHex(plateSteel, 0.72, -1);

  const quadrants = [
    [14, 14, 41, 41],
    [73, 14, 41, 41],
    [14, 73, 41, 41],
    [73, 73, 41, 41],
  ];

  for (const [qx, qy, qw, qh] of quadrants) {
    ctx.fillStyle = ribCross;
    ctx.fillRect(qx + 12, qy, 3, qh);
    ctx.fillRect(qx + 26, qy, 3, qh);
    bctx.fillStyle = grayStr(112);
    bctx.fillRect(qx + 12, qy, 3, qh);
    bctx.fillRect(qx + 26, qy, 3, qh);
    rctx.fillStyle = grayStr(242);
    rctx.fillRect(qx + 12, qy, 3, qh);
    rctx.fillRect(qx + 26, qy, 3, qh);

    for (let sy = qy + 2; sy < qy + qh - 2; sy += 6) {
      ctx.fillStyle = ribBase;
      ctx.fillRect(qx, sy, qw, 3);
      ctx.fillStyle = ribTop;
      ctx.fillRect(qx, sy, qw, 1);

      bctx.fillStyle = grayStr(168);
      bctx.fillRect(qx, sy, qw, 3);
      bctx.fillStyle = grayStr(204);
      bctx.fillRect(qx, sy, qw, 1);

      rctx.fillStyle = grayStr(232);
      rctx.fillRect(qx, sy, qw, 3);
      rctx.fillStyle = grayStr(218); // never mirror-like; soft satin steel ridge
      rctx.fillRect(qx, sy, qw, 1);
    }
  }

  // Heavy hex-head deck rivets along perimeter & cross-frame
  const boltHi = adjustHex(frameGunmetal, 1.24, 7);
  const bolts = [
    [5, 5], [121, 5], [5, 121], [121, 121],
    [63, 5], [63, 121], [5, 63], [121, 63],
    [63, 63],
  ];
  for (const [bx, by] of bolts) {
    ctx.fillStyle = boltHi;
    ctx.fillRect(bx, by, 2, 2);
    bctx.fillStyle = grayStr(228);
    bctx.fillRect(bx, by, 2, 2);
    rctx.fillStyle = grayStr(216);
    rctx.fillRect(bx, by, 2, 2);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates paired 3-map PBR + intentional recessed-channel emissive textures
 * (`{ map, emissiveMap, bumpMap, roughnessMap }`) used ONLY on dedicated 3D recessed
 * conduit housings, sunken trench rims, and shrine accents.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#161b24', repeatX = 1, repeatY = 1) {
  const width = 64;
  const height = 16;

  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const railMetal = mixHex('#202733', darkHex, 0.24);
  const channelDark = adjustHex(railMetal, 0.46, -2);

  ctx.fillStyle = channelDark;
  ctx.fillRect(0, 0, width, height);
  bctx.fillStyle = grayStr(54);
  bctx.fillRect(0, 0, width, height);
  rctx.fillStyle = grayStr(236);
  rctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Dark brushed gunmetal housing lips framing a narrow recessed 2px-4px emitter slit
  const railHi = adjustHex(railMetal, 1.24, 8);
  ctx.fillStyle = railMetal;
  ctx.fillRect(0, 0, width, 5);
  ctx.fillRect(0, height - 5, width, 5);
  ctx.fillStyle = railHi;
  ctx.fillRect(0, 1, width, 1);
  ctx.fillRect(0, height - 2, width, 1);

  bctx.fillStyle = grayStr(216);
  bctx.fillRect(0, 0, width, 5);
  bctx.fillRect(0, height - 5, width, 5);
  rctx.fillStyle = grayStr(214);
  rctx.fillRect(0, 0, width, 5);
  rctx.fillRect(0, height - 5, width, 5);

  // Narrow recessed energy vein with heavy gunmetal retaining clamps
  const filamentHot = adjustHex(accentHex, 1.0, 32);
  const clampMetal = adjustHex(railMetal, 1.15, 4);
  for (let x = 0; x < width; x += 32) {
    ctx.fillStyle = accentHex;
    ctx.fillRect(x + 3, 6, 24, 4);
    ctx.fillStyle = filamentHot;
    ctx.fillRect(x + 4, 7, 22, 2);

    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 3, 6, 24, 4);
    ectx.fillStyle = filamentHot;
    ectx.fillRect(x + 4, 7, 22, 2);

    bctx.fillStyle = grayStr(132);
    bctx.fillRect(x + 3, 6, 24, 4);
    rctx.fillStyle = grayStr(168);
    rctx.fillRect(x + 3, 6, 24, 4);

    // Heavy gunmetal bridge clamp across the recessed channel
    ctx.fillStyle = clampMetal;
    ctx.fillRect(x + 27, 4, 5, 8);
    bctx.fillStyle = grayStr(234);
    bctx.fillRect(x + 27, 4, 5, 8);
    rctx.fillStyle = grayStr(216);
    rctx.fillRect(x + 27, 4, 5, 8);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates molten slag / magma 3-map PBR + emissive textures for sunken SLAG_FOUNDRY floor trenches:
 * dark craggy cooled basalt slag plates floating over deep glowing amber/crimson magma fissures.
 */
export function createMoltenLavaTextures(repeatX = 4, repeatY = 1) {
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  ctx.fillStyle = '#cf3b00';
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#cf3b00';
  ectx.fillRect(0, 0, size, size);
  bctx.fillStyle = grayStr(68);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(140);
  rctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const h = ((x * 53 + y * 97) ^ (x * 13 + y * 7)) & 31;
      if (h < 7) {
        ctx.fillStyle = '#ff9e1b';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#ff9e1b';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(44);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(118);
        rctx.fillRect(x, y, 4, 4);
      } else if (h > 18) {
        // Dark cooled obsidian slag crust (matte craggy islands)
        ctx.fillStyle = '#1b110d';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#090301';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(228);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(250);
        rctx.fillRect(x, y, 4, 4);
      } else if (h < 12) {
        ctx.fillStyle = '#f05e00';
        ctx.fillRect(x, y, 4, 4);
        ectx.fillStyle = '#f05e00';
        ectx.fillRect(x, y, 4, 4);
        bctx.fillStyle = grayStr(56);
        bctx.fillRect(x, y, 4, 4);
        rctx.fillStyle = grayStr(128);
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
 * Generates high-altitude vaulted skylight oculus 3-map PBR + soft atmospheric glow textures:
 * heavy dark gunmetal mullion grid framing misty biome-tinted skylight glass at Y = +26.
 */
export function createStarfieldSkylightTextures(accentHex = '#00f2ff', repeatX = 1, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const skyCenter = mixHex('#233246', accentHex, 0.34);
  const skyMid = mixHex('#121a26', accentHex, 0.2);
  const skyEdge = '#090d14';

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 82);
  grad.addColorStop(0, skyCenter);
  grad.addColorStop(0.55, skyMid);
  grad.addColorStop(1, skyEdge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  bctx.fillStyle = grayStr(92);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(180);
  rctx.fillRect(0, 0, size, size);

  // Subtle high-altitude cloud/dust wisps + faint distant stars
  const wispCol = mixHex('#24344a', accentHex, 0.28);
  for (let i = 0; i < 16; i++) {
    const nx = ((i * 47 + 19) % 100) + 12;
    const ny = ((i * 71 + 31) % 100) + 12;
    const nw = 8 + (i % 4) * 4;
    ctx.fillStyle = wispCol;
    ctx.fillRect(nx, ny, nw, 3);
    ectx.fillStyle = wispCol;
    ectx.fillRect(nx, ny, nw, 3);
  }

  for (let i = 0; i < 28; i++) {
    const sx = ((i * 97 + 13) % (size - 16)) + 8;
    const sy = ((i * 53 + 29) % (size - 16)) + 8;
    const starCol = i % 6 === 0 ? '#cddff5' : mixHex('#7c93b2', accentHex, 0.35);
    ctx.fillStyle = starCol;
    ctx.fillRect(sx, sy, 1, 1);
    ectx.fillStyle = starCol;
    ectx.fillRect(sx, sy, 1, 1);
  }

  // Heavy dark gunmetal structural oculus mullions (100% non-emissive)
  const mullionRects = [
    [0, 0, size, 8],
    [0, size - 8, size, 8],
    [0, 0, 8, size],
    [size - 8, 0, 8, size],
    [60, 0, 8, size],
    [0, 60, size, 8],
    [30, 0, 4, size],
    [94, 0, 4, size],
    [0, 30, size, 4],
    [0, 94, size, 4],
  ];
  for (const [mx, my, mw, mh] of mullionRects) {
    ctx.fillStyle = '#181e28';
    ctx.fillRect(mx, my, mw, mh);
    ectx.fillStyle = '#000000';
    ectx.fillRect(mx, my, mw, mh);
    bctx.fillStyle = grayStr(234);
    bctx.fillRect(mx, my, mw, mh);
    rctx.fillStyle = grayStr(222);
    rctx.fillRect(mx, my, mw, mh);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}
