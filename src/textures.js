/**
 * src/textures.js
 * Procedural HTML5 <canvas> 3-map PBR + selective emissive pixel-art texture generator
 * producing crisp repeating CanvasTextures (NearestFilter, zero external binary files)
 * tailored specifically to each of Voxel Abyss's 5 biomes:
 *   - `DATA_VAULT`:    Cool steel-blue & brushed slate-gray server panels (#2c3b4e),
 *                      clean raised-access metallic grid floors, and bright ice-cyan data conduits.
 *   - `ALIEN_SANCTUM`: Carved weathered jade/moss-stone masonry (#283d35), stepped temple reliefs,
 *                      interlocking jade/bronze flagstones, and glowing emerald circuit-veins.
 *   - `SLAG_FOUNDRY`:  Oxidized rust-brown & weathered bronze iron plating (#422e25), bolted steel
 *                      girders, dark riveted iron bands with soot gradients, sparing black-and-yellow
 *                      hazard stripes (low barricades & pit bumpers only), and Voronoi "cooling crust +
 *                      glowing crack" magma (70% dark basalt crust, 30% red-orange/yellow-orange cracks).
 *   - `REACTOR_CORE`:  Sleek gunmetal-silver & deep royal-violet titanium plating (#352d47),
 *                      ribbed containment walls, and intense magenta-violet plasma slits.
 *   - `NEXUS_HUB`:     Crisp obsidian-and-gold/cyan command deck plating (#2a3544) with warm gold
 *                      & cyan architectural inlays.
 * Sunken conduits use "dark housing + thin crisp emissive veins" (`createConduitVeinTextures`) and wall
 * fixtures use louvered light panels (`createLightPanelTextures`) so nothing glows as a solid sheet.
 */

import * as THREE from 'three';

function hexToRgb(hex) {
  const clean = String(hex || '#2c3b4e').replace('#', '');
  const num = parseInt(clean, 16) || 0x2c3b4e;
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

/**
 * Tileable smooth value noise in [0, 1] with integer `period` lattice cells across `size` pixels.
 */
function tileableValueNoise(x, y, size, period, seed = 31) {
  const fx = (x / size) * period;
  const fy = (y / size) * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const wrap = (v) => ((v % period) + period) % period;
  const v00 = hash2D(wrap(x0), wrap(y0), seed) / 255;
  const v10 = hash2D(wrap(x0 + 1), wrap(y0), seed) / 255;
  const v01 = hash2D(wrap(x0), wrap(y0 + 1), seed) / 255;
  const v11 = hash2D(wrap(x0 + 1), wrap(y0 + 1), seed) / 255;
  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

/**
 * Computes a seamlessly tiling Voronoi (cellular) field over a `width x height` pixel grid with
 * `cellsX x cellsY` jittered feature points. Returns per-pixel nearest distance (`f1`), second
 * nearest distance (`f2`), and owning cell id (`id`) so callers can carve crisp crack networks
 * where `f2 - f1` is small (cell borders) while shading each plate interior independently.
 */
function computeTileableVoronoi(width, height, cellsX, cellsY, seed = 97) {
  const csx = width / cellsX;
  const csy = height / cellsY;
  const jx = new Float32Array(cellsX * cellsY);
  const jy = new Float32Array(cellsX * cellsY);
  for (let j = 0; j < cellsY; j++) {
    for (let i = 0; i < cellsX; i++) {
      jx[j * cellsX + i] = 0.12 + (hash2D(i, j, seed) / 255) * 0.76;
      jy[j * cellsX + i] = 0.12 + (hash2D(i, j, seed + 7) / 255) * 0.76;
    }
  }

  const count = width * height;
  const f1 = new Float32Array(count);
  const f2 = new Float32Array(count);
  const id = new Int32Array(count);

  for (let y = 0; y < height; y++) {
    const cy = Math.floor((y + 0.5) / csy);
    for (let x = 0; x < width; x++) {
      const cx = Math.floor((x + 0.5) / csx);
      let d1 = Infinity;
      let d2 = Infinity;
      let best = 0;
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const vi = cx + di;
          const vj = cy + dj;
          const ni = ((vi % cellsX) + cellsX) % cellsX;
          const nj = ((vj % cellsY) + cellsY) % cellsY;
          const k = nj * cellsX + ni;
          const px = (vi + jx[k]) * csx;
          const py = (vj + jy[k]) * csy;
          const dx = x + 0.5 - px;
          const dy = y + 0.5 - py;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            best = k;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
      const idx = y * width + x;
      f1[idx] = d1;
      f2[idx] = d2;
      id[idx] = best;
    }
  }
  return { f1, f2, id };
}

/**
 * Writes Float RGB(A) pixel buffers into canvases via ImageData (fast per-pixel procedural fills).
 */
function putPixelBuffer(ctx, width, height, rgbBuffer) {
  const img = ctx.createImageData(width, height);
  const data = img.data;
  for (let i = 0, p = 0; i < width * height; i++, p += 3) {
    data[i * 4] = Math.max(0, Math.min(255, Math.round(rgbBuffer[p])));
    data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(rgbBuffer[p + 1])));
    data[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(rgbBuffer[p + 2])));
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function lerpRgb(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function inferBiomeId(biomeId, hexHint = '', accentHint = '') {
  if (biomeId) return biomeId;
  const a = String(accentHint || '').toLowerCase();
  if (a.includes('ff88') || a.includes('f592')) return 'ALIEN_SANCTUM';
  if (a.includes('6a00') || a.includes('7b1c')) return 'SLAG_FOUNDRY';
  if (a.includes('00ff') || a.includes('e100')) return 'REACTOR_CORE';
  if (a === '#00f2ff') return 'NEXUS_HUB';
  const w = hexToRgb(hexHint || '#2c3b4e');
  if (w.r > w.b + 12 && w.r > w.g + 6) return 'SLAG_FOUNDRY';
  if (w.g > w.r + 8 && w.g >= w.b) return 'ALIEN_SANCTUM';
  if (w.b > w.g + 10 && w.r > w.g + 3) return 'REACTOR_CORE';
  return 'DATA_VAULT';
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
 * Draws a beveled structural metal or armor panel across diffuse (`ctx`),
 * bump (`bctx`), and roughness (`rctx`) canvases.
 */
function drawBeveledMetalPanel(
  ctx,
  bctx,
  rctx,
  x,
  y,
  w,
  h,
  baseHex,
  { roughGray = 205, seed = 7, brushAxis = 'H', rivets = true } = {}
) {
  const seam = adjustHex(baseHex, 0.52, -4);
  const bevelHi = adjustHex(baseHex, 1.24, 9);
  const bevelLo = adjustHex(baseHex, 0.72, -3);

  ctx.fillStyle = seam;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(36);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(248);
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
  bctx.fillStyle = grayStr(186);
  bctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
  rctx.fillStyle = grayStr(roughGray);
  rctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));

  if (w > 4 && h > 4) {
    ctx.fillStyle = bevelHi;
    ctx.fillRect(x + 1, y + 1, w - 3, 1);
    ctx.fillRect(x + 1, y + 1, 1, h - 3);
    bctx.fillStyle = grayStr(226);
    bctx.fillRect(x + 1, y + 1, w - 3, 1);
    bctx.fillRect(x + 1, y + 1, 1, h - 3);
    rctx.fillStyle = grayStr(Math.max(150, roughGray - 20));
    rctx.fillRect(x + 1, y + 1, w - 3, 1);
    rctx.fillRect(x + 1, y + 1, 1, h - 3);

    ctx.fillStyle = bevelLo;
    ctx.fillRect(x + 2, y + h - 2, w - 3, 1);
    ctx.fillRect(x + w - 2, y + 2, 1, h - 3);
    bctx.fillStyle = grayStr(124);
    bctx.fillRect(x + 2, y + h - 2, w - 3, 1);
    bctx.fillRect(x + w - 2, y + 2, 1, h - 3);
  }

  // Directional brushed grain
  if (brushAxis === 'H' && w > 8) {
    for (let py = y + 3; py < y + h - 3; py += 2) {
      const hsh = hash2D(x, py, seed);
      if (hsh < 78) {
        ctx.fillStyle = adjustHex(baseHex, 1.1, 3);
        ctx.fillRect(x + 3, py, w - 6, 1);
      } else if (hsh > 205) {
        ctx.fillStyle = adjustHex(baseHex, 0.89, -2);
        ctx.fillRect(x + 2, py, w - 4, 1);
      }
    }
  } else if (brushAxis === 'V' && h > 8) {
    for (let px = x + 3; px < x + w - 3; px += 2) {
      const hsh = hash2D(px, y, seed);
      if (hsh < 78) {
        ctx.fillStyle = adjustHex(baseHex, 1.1, 3);
        ctx.fillRect(px, y + 3, 1, h - 6);
      } else if (hsh > 205) {
        ctx.fillStyle = adjustHex(baseHex, 0.89, -2);
        ctx.fillRect(px, y + 2, 1, h - 4);
      }
    }
  }

  if (rivets && w >= 14 && h >= 12) {
    const rHi = adjustHex(baseHex, 1.3, 10);
    const rLo = adjustHex(baseHex, 0.52, -4);
    const pts = [
      [x + 3, y + 3],
      [x + w - 5, y + 3],
      [x + 3, y + h - 5],
      [x + w - 5, y + h - 5],
    ];
    for (const [rx, ry] of pts) {
      ctx.fillStyle = rLo;
      ctx.fillRect(rx - 1, ry - 1, 3, 3);
      ctx.fillStyle = rHi;
      ctx.fillRect(rx, ry, 2, 2);
      bctx.fillStyle = grayStr(236);
      bctx.fillRect(rx, ry, 2, 2);
      rctx.fillStyle = grayStr(Math.max(145, roughGray - 26));
      rctx.fillRect(rx, ry, 2, 2);
    }
  }
}

/**
 * Draws a carved weathered masonry / stone block (used primarily by ALIEN_SANCTUM jade-stone
 * and NEXUS_HUB / foundry stonework) with optional stepped temple relief & moss patina.
 */
function drawCarvedMasonryBlock(
  ctx,
  bctx,
  rctx,
  x,
  y,
  w,
  h,
  baseHex,
  { seed = 1, mossHex = null, steppedRelief = false } = {}
) {
  const mortarDeep = adjustHex(baseHex, 0.48, -4);
  const chamferSlope = adjustHex(baseHex, 0.74, -2);
  const arrisHi = adjustHex(baseHex, 1.22, 7);
  const arrisLo = adjustHex(baseHex, 0.78, -2);

  ctx.fillStyle = mortarDeep;
  ctx.fillRect(x, y, w, h);
  bctx.fillStyle = grayStr(20);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(255);
  rctx.fillRect(x, y, w, h);

  ctx.fillStyle = chamferSlope;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  bctx.fillStyle = grayStr(90);
  bctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  rctx.fillStyle = grayStr(246);
  rctx.fillRect(x + 2, y + 2, w - 4, h - 4);

  ctx.fillStyle = baseHex;
  ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  bctx.fillStyle = grayStr(168);
  bctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  rctx.fillStyle = grayStr(228);
  rctx.fillRect(x + 3, y + 3, w - 6, h - 6);

  ctx.fillStyle = arrisHi;
  ctx.fillRect(x + 3, y + 3, w - 7, 1);
  ctx.fillRect(x + 3, y + 3, 1, h - 7);
  bctx.fillStyle = grayStr(206);
  bctx.fillRect(x + 3, y + 3, w - 7, 1);
  bctx.fillRect(x + 3, y + 3, 1, h - 7);

  ctx.fillStyle = arrisLo;
  ctx.fillRect(x + 4, y + h - 4, w - 7, 1);
  ctx.fillRect(x + w - 4, y + 4, 1, h - 7);
  bctx.fillStyle = grayStr(118);
  bctx.fillRect(x + 4, y + h - 4, w - 7, 1);
  bctx.fillRect(x + w - 4, y + 4, 1, h - 7);

  // Stepped cyber-temple concentric sunken relief tablet
  if (steppedRelief && w >= 24 && h >= 20) {
    const insetCol = adjustHex(baseHex, 0.86, -2);
    const innerRaise = adjustHex(baseHex, 1.12, 4);
    ctx.fillStyle = insetCol;
    ctx.fillRect(x + 7, y + 6, w - 14, h - 12);
    bctx.fillStyle = grayStr(126);
    bctx.fillRect(x + 7, y + 6, w - 14, h - 12);

    if (w >= 32 && h >= 24) {
      ctx.fillStyle = innerRaise;
      ctx.fillRect(x + 11, y + 9, w - 22, h - 18);
      bctx.fillStyle = grayStr(192);
      bctx.fillRect(x + 11, y + 9, w - 22, h - 18);
    }
  }

  // Moss / oxidation weathering streaks along upper mortar lip
  if (mossHex) {
    for (let gx = x + 4; gx < x + w - 5; gx += 3) {
      const mh = hash2D(gx, y, seed + 19);
      if (mh < 105) {
        const len = Math.min(h - 7, 4 + (mh % 11));
        ctx.fillStyle = mh < 48 ? adjustHex(mossHex, 1.14, 4) : mossHex;
        ctx.fillRect(gx, y + 3, 2, len);
        rctx.fillStyle = grayStr(248);
        rctx.fillRect(gx, y + 3, 2, len);
      }
    }
  }

  // Stone aggregate & chiseled pits
  for (let py = y + 5; py < y + h - 5; py += 2) {
    for (let px = x + 5; px < x + w - 5; px += 2) {
      const hsh = hash2D(px, py, seed);
      if (hsh < 20) {
        ctx.fillStyle = adjustHex(baseHex, 1.15, 4);
        ctx.fillRect(px, py, 2, 2);
        bctx.fillStyle = grayStr(188);
        bctx.fillRect(px, py, 2, 2);
      } else if (hsh > 234) {
        ctx.fillStyle = adjustHex(baseHex, 0.78, -2);
        ctx.fillRect(px, py, 2, 2);
        bctx.fillStyle = grayStr(110);
        bctx.fillRect(px, py, 2, 2);
      }
    }
  }
}

/**
 * Helper to paint diagonal black-and-yellow industrial hazard stripes onto diffuse/bump/roughness.
 */
function paintHazardStripeBand(ctx, bctx, rctx, x, y, w, h) {
  const yellow = '#eab308';
  const yellowHi = '#fde047';
  const black = '#1c1917';

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = black;
  ctx.fillRect(x, y, w, h);

  const period = 16;
  const stripeW = 8;
  ctx.fillStyle = yellow;
  for (let sx = x - h - period; sx < x + w + h + period; sx += period) {
    ctx.beginPath();
    ctx.moveTo(sx, y + h);
    ctx.lineTo(sx + stripeW, y + h);
    ctx.lineTo(sx + stripeW + h, y);
    ctx.lineTo(sx + h, y);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = yellowHi;
  ctx.fillRect(x, y, w, 1);
  ctx.restore();

  bctx.fillStyle = grayStr(198);
  bctx.fillRect(x, y, w, h);
  rctx.fillStyle = grayStr(204);
  rctx.fillRect(x, y, w, h);
}

// ============================================================================
// 1. WALL & PILLAR PRIMARY TEXTURES (5 DISTINCT BIOME ARCHITECTURAL MATERIALS)
// ============================================================================

export function createCyberWallTextures(
  wallHex,
  accentHex,
  repeatX = 1,
  repeatY = 1,
  biomeId = null
) {
  const resolvedBiome = inferBiomeId(biomeId, wallHex, accentHex);
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  if (resolvedBiome === 'DATA_VAULT') {
    // Clean High-Tech Archive: cool steel-blue & brushed slate-gray server panels (#2c3b4e .. #465b75)
    // + micro-louver vents + bright ice-cyan optical data conduits
    const panelBase = mixHex('#2c3b4e', wallHex || '#2c3b4e', 0.5);
    const panelLight = adjustHex(panelBase, 1.24, 6);
    const panelSlate = mixHex(panelBase, '#4a607a', 0.48);
    const trimSilver = '#586f8a';
    const cyanHot = mixHex(accentHex || '#24c8ff', '#bff4ff', 0.42);
    const cyanBus = accentHex || '#24c8ff';

    ctx.fillStyle = adjustHex(panelBase, 0.55, -2);
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(28);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(236);
    rctx.fillRect(0, 0, size, size);

    // 4 clean vertical modular mainframe server rack columns
    const cols = [
      [0, 32, panelBase, 11],
      [32, 32, panelSlate, 12],
      [64, 32, panelBase, 13],
      [96, 32, panelLight, 14],
    ];
    for (const [cx, cw, colHex, sd] of cols) {
      drawBeveledMetalPanel(ctx, bctx, rctx, cx, 0, cw, 58, colHex, {
        roughGray: 186,
        seed: sd,
        brushAxis: 'V',
      });
      drawBeveledMetalPanel(ctx, bctx, rctx, cx, 70, cw, 58, colHex, {
        roughGray: 188,
        seed: sd + 20,
        brushAxis: 'V',
      });

      // Micro-louver server airflow slots on alternate panels
      if (sd % 2 === 1) {
        for (let ly = 14; ly <= 42; ly += 5) {
          ctx.fillStyle = adjustHex(colHex, 0.52, -3);
          ctx.fillRect(cx + 7, ly, cw - 14, 2);
          ctx.fillStyle = adjustHex(colHex, 1.28, 8);
          ctx.fillRect(cx + 7, ly + 2, cw - 14, 1);
          bctx.fillStyle = grayStr(84);
          bctx.fillRect(cx + 7, ly, cw - 14, 2);
        }
      } else {
        // Ice-cyan optical status bus micro-LED pips (crisp archive telemetry)
        for (let py = 82; py <= 112; py += 10) {
          ctx.fillStyle = cyanBus;
          ctx.fillRect(cx + 8, py, cw - 16, 2);
          ectx.fillStyle = py === 92 ? cyanHot : cyanBus;
          ectx.fillRect(cx + 9, py, cw - 18, 2);
          rctx.fillStyle = grayStr(140);
          rctx.fillRect(cx + 8, py, cw - 16, 2);
        }
      }
    }

    // Horizontal brushed silver-blue data bus raceway at y = 58..70 with ice-cyan fiber trace
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 58, size, 12, trimSilver, {
      roughGray: 170,
      seed: 91,
      brushAxis: 'H',
      rivets: false,
    });
    ctx.fillStyle = '#162536';
    ctx.fillRect(0, 62, size, 4);
    ctx.fillStyle = cyanBus;
    ctx.fillRect(4, 63, 52, 2);
    ctx.fillRect(68, 63, 52, 2);
    ectx.fillStyle = cyanHot;
    ectx.fillRect(4, 63, 52, 2);
    ectx.fillRect(68, 63, 52, 2);
  } else if (resolvedBiome === 'ALIEN_SANCTUM') {
    // Ancient Cyber-Temple: carved weathered jade/moss-stone masonry (#283d35 .. #3d5c4e),
    // stepped temple reliefs, and glowing emerald circuit-veins embedded in carved stone channels
    const jadeDeep = mixHex('#283d35', wallHex || '#283d35', 0.55);
    const jadeMid = adjustHex(jadeDeep, 1.22, 6);
    const jadeLight = mixHex(jadeMid, '#456958', 0.45);
    const mossOlive = '#3a5738';
    const templeBronze = '#595037';
    const emeraldVein = accentHex || '#00ff88';
    const emeraldHot = '#9effd1';

    ctx.fillStyle = adjustHex(jadeDeep, 0.45, -3);
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(18);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(255);
    rctx.fillRect(0, 0, size, size);

    const courses = [
      { y: 0, h: 42, blocks: [[0, 64, jadeMid, 1, true], [64, 64, jadeDeep, 2, false]] },
      { y: 42, h: 24, blocks: [[0, 32, jadeLight, 3, false], [32, 64, jadeMid, 4, true], [96, 32, jadeDeep, 5, false]] },
      { y: 78, h: 50, blocks: [[0, 72, jadeDeep, 6, true], [72, 56, jadeLight, 7, true]] },
    ];

    for (const row of courses) {
      for (const [bx, bw, col, sd, relief] of row.blocks) {
        drawCarvedMasonryBlock(ctx, bctx, rctx, bx, row.y, bw, row.h, col, {
          seed: sd + 30,
          mossHex: mossOlive,
          steppedRelief: relief,
        });
      }
    }

    // Carved ancient bronze & jade temple frieze band at y = 66..78 with stepped emerald rune circuit-vein
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 66, size, 12, templeBronze, {
      roughGray: 204,
      seed: 77,
      brushAxis: 'H',
      rivets: false,
    });
    for (let rx = 6; rx < size - 8; rx += 32) {
      // Stepped cyber-rune meander channel
      ctx.fillStyle = '#11241c';
      ctx.fillRect(rx, 69, 22, 6);
      ctx.fillStyle = emeraldVein;
      ctx.fillRect(rx + 2, 71, 8, 2);
      ctx.fillRect(rx + 8, 69, 2, 5);
      ctx.fillRect(rx + 10, 72, 10, 2);

      ectx.fillStyle = emeraldVein;
      ectx.fillRect(rx + 2, 71, 8, 2);
      ectx.fillRect(rx + 8, 69, 2, 5);
      ectx.fillRect(rx + 10, 72, 10, 2);
      ectx.fillStyle = emeraldHot;
      ectx.fillRect(rx + 9, 71, 2, 2);
    }

    // Embedded vertical emerald circuit-glyph inside central temple relief block
    ctx.fillStyle = emeraldVein;
    ctx.fillRect(63, 50, 2, 8);
    ctx.fillRect(59, 53, 10, 2);
    ectx.fillStyle = emeraldVein;
    ectx.fillRect(63, 50, 2, 8);
    ectx.fillRect(59, 53, 10, 2);
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    // Heavy Molten Industry: oxidized rust-brown & weathered bronze iron plating (#422e25 .. #634536),
    // bolted steel I-beam girders, heat-soot gradients, and dark riveted iron baseboards with soot gradients
    const rustBase = mixHex('#422e25', wallHex || '#422e25', 0.55);
    const bronzePlate = mixHex('#5c4132', rustBase, 0.35);
    const ironDark = '#3a322e';
    const girderSteel = '#4f4640';

    ctx.fillStyle = '#1f1612';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(24);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(252);
    rctx.fillRect(0, 0, size, size);

    // Heavy riveted oxidized iron & bronze plates
    const plates = [
      [0, 0, 64, 54, bronzePlate, 41],
      [64, 0, 64, 54, rustBase, 42],
      [0, 68, 44, 48, rustBase, 43],
      [44, 68, 84, 48, bronzePlate, 44],
    ];
    for (const [px, py, pw, ph, col, sd] of plates) {
      drawBeveledMetalPanel(ctx, bctx, rctx, px, py, pw, ph, col, {
        roughGray: 214,
        seed: sd,
        brushAxis: 'H',
        rivets: true,
      });

      // Oxidized rust patina & soot mottling
      for (let sy = py + 5; sy < py + ph - 5; sy += 3) {
        for (let sx = px + 5; sx < px + pw - 5; sx += 3) {
          const h = hash2D(sx, sy, sd + 5);
          if (h < 32) {
            ctx.fillStyle = '#6e4730';
            ctx.fillRect(sx, sy, 3, 2);
            rctx.fillStyle = grayStr(242);
            rctx.fillRect(sx, sy, 3, 2);
          } else if (h > 228) {
            ctx.fillStyle = ironDark;
            ctx.fillRect(sx, sy, 2, 3);
          }
        }
      }
    }

    // Heavy bolted steel I-beam cross-girder at y = 54..68
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 54, size, 14, girderSteel, {
      roughGray: 188,
      seed: 88,
      brushAxis: 'H',
      rivets: false,
    });
    for (let bx = 8; bx < size; bx += 16) {
      ctx.fillStyle = '#73675f';
      ctx.fillRect(bx, 59, 3, 3);
      bctx.fillStyle = grayStr(240);
      bctx.fillRect(bx, 59, 3, 3);
    }

    // Dark riveted iron baseboard band at y = 116..128 with weathered heat-soot gradient creeping up the
    // plates (hazard stripes are reserved for low cover barricades & pit-edge bumpers only)
    const sootGrad = ctx.createLinearGradient(0, 84, 0, 116);
    sootGrad.addColorStop(0, 'rgba(12, 8, 6, 0)');
    sootGrad.addColorStop(1, 'rgba(12, 8, 6, 0.55)');
    ctx.fillStyle = sootGrad;
    ctx.fillRect(0, 84, size, 32);
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 116, size, 12, '#2c231f', {
      roughGray: 222,
      seed: 97,
      brushAxis: 'H',
      rivets: false,
    });
    for (let bx = 6; bx < size; bx += 12) {
      ctx.fillStyle = '#5a4c43';
      ctx.fillRect(bx, 121, 2, 2);
      bctx.fillStyle = grayStr(236);
      bctx.fillRect(bx, 121, 2, 2);
    }
  } else if (resolvedBiome === 'REACTOR_CORE') {
    // High-Energy Containment: sleek gunmetal-silver (#50566b) & deep royal-violet titanium plating (#352d47 .. #4c3f68),
    // horizontal/vertical ribbed containment walls, and intense magenta-violet plasma glow slits
    const violetTi = mixHex('#352d47', wallHex || '#352d47', 0.5);
    const violetMid = adjustHex(violetTi, 1.24, 6);
    const silverGunmetal = '#52586e';
    const silverBright = '#69708a';
    const plasmaMagenta = accentHex || '#e100ff';
    const plasmaHot = '#ff94ff';

    ctx.fillStyle = '#1b1626';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(26);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(236);
    rctx.fillRect(0, 0, size, size);

    // Upper & lower royal-violet titanium containment bays framed by sleek gunmetal-silver vertical mullions
    for (let col = 0; col < 2; col++) {
      const cx = col * 64;
      drawBeveledMetalPanel(ctx, bctx, rctx, cx + 6, 0, 52, 58, col === 0 ? violetMid : violetTi, {
        roughGray: 178,
        seed: 61 + col,
        brushAxis: 'H',
      });
      drawBeveledMetalPanel(ctx, bctx, rctx, cx + 6, 70, 52, 58, col === 0 ? violetTi : violetMid, {
        roughGray: 178,
        seed: 65 + col,
        brushAxis: 'H',
      });

      // Sleek vertical gunmetal-silver containment ribs flanking each bay
      drawBeveledMetalPanel(ctx, bctx, rctx, cx, 0, 6, size, silverGunmetal, {
        roughGray: 158,
        seed: 71 + col,
        brushAxis: 'V',
        rivets: false,
      });
      drawBeveledMetalPanel(ctx, bctx, rctx, cx + 58, 0, 6, size, silverGunmetal, {
        roughGray: 158,
        seed: 73 + col,
        brushAxis: 'V',
        rivets: false,
      });

      // Horizontal ribbed containment cooling fins inside each titanium bay (strong bump relief!)
      for (const baseY of [8, 78]) {
        for (let ry = baseY; ry < baseY + 42; ry += 6) {
          ctx.fillStyle = silverBright;
          ctx.fillRect(cx + 10, ry, 44, 2);
          ctx.fillStyle = adjustHex(violetTi, 0.68, -2);
          ctx.fillRect(cx + 10, ry + 2, 44, 2);
          bctx.fillStyle = grayStr(232);
          bctx.fillRect(cx + 10, ry, 44, 2);
          bctx.fillStyle = grayStr(72);
          bctx.fillRect(cx + 10, ry + 2, 44, 2);
          rctx.fillStyle = grayStr(152);
          rctx.fillRect(cx + 10, ry, 44, 2);
        }
      }
    }

    // Central horizontal silver-titanium containment manifold (y = 58..70) with intense magenta plasma slit
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 58, size, 12, silverGunmetal, {
      roughGray: 154,
      seed: 95,
      brushAxis: 'H',
      rivets: false,
    });
    for (const sx of [10, 74]) {
      ctx.fillStyle = '#190c26';
      ctx.fillRect(sx, 62, 44, 4);
      ctx.fillStyle = plasmaMagenta;
      ctx.fillRect(sx + 2, 63, 40, 2);
      ectx.fillStyle = plasmaMagenta;
      ectx.fillRect(sx + 2, 63, 40, 2);
      ectx.fillStyle = plasmaHot;
      ectx.fillRect(sx + 8, 63, 28, 1);
    }
  } else {
    // NEXUS_HUB (Observatory Sanctuary): crisp honed obsidian-slate (#2a3544 .. #3a495e)
    // with brushed champagne-gold (#c99e44) & cyan command trims
    const obsBase = mixHex('#2a3544', wallHex || '#2a3544', 0.5);
    const obsLight = adjustHex(obsBase, 1.22, 6);
    const steelTrim = '#46566e';
    const goldInlay = '#c89d46';
    const cyanPip = accentHex || '#00f2ff';

    ctx.fillStyle = '#18202b';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(24);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(234);
    rctx.fillRect(0, 0, size, size);

    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, 64, 60, obsLight, { roughGray: 196, seed: 101 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 64, 0, 64, 60, obsBase, { roughGray: 196, seed: 102 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 72, 64, 56, obsBase, { roughGray: 196, seed: 103 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 64, 72, 64, 56, obsLight, { roughGray: 196, seed: 104 });

    // Champagne-gold & brushed titanium observatory dado molding at y = 60..72
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 60, size, 12, steelTrim, {
      roughGray: 168,
      seed: 105,
      rivets: false,
    });
    ctx.fillStyle = goldInlay;
    ctx.fillRect(0, 62, size, 2);
    ctx.fillRect(0, 68, size, 2);
    bctx.fillStyle = grayStr(228);
    bctx.fillRect(0, 62, size, 2);
    bctx.fillRect(0, 68, size, 2);
    rctx.fillStyle = grayStr(142);
    rctx.fillRect(0, 62, size, 2);
    rctx.fillRect(0, 68, size, 2);

    for (const px of [16, 48, 80, 112]) {
      ctx.fillStyle = cyanPip;
      ctx.fillRect(px - 3, 65, 6, 2);
      ectx.fillStyle = cyanPip;
      ectx.fillRect(px - 3, 65, 6, 2);
    }
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

// ============================================================================
// 2. SECONDARY STRUCTURAL STONE / BUTTRESS / PILLAR CASING TEXTURES
// ============================================================================

export function createObsidianStoneTextures(
  wallHex = '#2a3544',
  repeatX = 1,
  repeatY = 1,
  biomeId = null,
  accentHex = null
) {
  const resolvedBiome = inferBiomeId(biomeId, wallHex, accentHex);
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  if (resolvedBiome === 'DATA_VAULT') {
    const steelA = mixHex('#314358', wallHex, 0.45);
    const steelB = adjustHex(steelA, 1.18, 5);
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, 64, 32, steelB, { roughGray: 184, seed: 201 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 32, 32, 32, steelA, { roughGray: 188, seed: 202 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 32, 32, 32, 32, steelB, { roughGray: 184, seed: 203 });
  } else if (resolvedBiome === 'ALIEN_SANCTUM') {
    const jadeA = mixHex('#2b4239', wallHex, 0.5);
    const jadeB = adjustHex(jadeA, 1.2, 5);
    const moss = '#3b5939';
    const emerald = accentHex || '#00ff88';
    drawCarvedMasonryBlock(ctx, bctx, rctx, 0, 0, 64, 32, jadeB, {
      seed: 211,
      mossHex: moss,
      steppedRelief: true,
    });
    drawCarvedMasonryBlock(ctx, bctx, rctx, 0, 32, 32, 32, jadeA, {
      seed: 212,
      mossHex: moss,
      steppedRelief: false,
    });
    drawCarvedMasonryBlock(ctx, bctx, rctx, 32, 32, 32, 32, jadeB, {
      seed: 213,
      mossHex: moss,
      steppedRelief: true,
    });
    // Carved glowing emerald circuit-vein glyphs embedded in temple pillar masonry
    ctx.fillStyle = emerald;
    ctx.fillRect(22, 15, 20, 2);
    ctx.fillRect(31, 11, 2, 10);
    ectx.fillStyle = emerald;
    ectx.fillRect(22, 15, 20, 2);
    ectx.fillRect(31, 11, 2, 10);
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    const ironA = mixHex('#473228', wallHex, 0.5);
    const bronzeB = mixHex('#5c4132', ironA, 0.35);
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, 64, 32, bronzeB, { roughGray: 210, seed: 221 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 32, 32, 32, ironA, { roughGray: 218, seed: 222 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 32, 32, 32, 32, bronzeB, { roughGray: 210, seed: 223 });
  } else if (resolvedBiome === 'REACTOR_CORE') {
    const violetA = mixHex('#3c3352', wallHex, 0.45);
    const silverB = '#545a70';
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, 64, 24, violetA, { roughGray: 172, seed: 231 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 24, 64, 16, silverB, {
      roughGray: 152,
      seed: 232,
      rivets: false,
    });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 40, 64, 24, adjustHex(violetA, 1.15, 4), {
      roughGray: 172,
      seed: 233,
    });
  } else {
    const obsA = mixHex('#2d394a', wallHex, 0.45);
    const obsB = adjustHex(obsA, 1.18, 5);
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, 64, 32, obsB, { roughGray: 192, seed: 241 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 32, 32, 32, obsA, { roughGray: 196, seed: 242 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 32, 32, 32, 32, obsB, { roughGray: 192, seed: 243 });
    ctx.fillStyle = '#c89d46';
    ctx.fillRect(2, 31, 60, 1);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

// ============================================================================
// 3. BRUSHED STRUCTURAL ALLOY & HAZARD STRIPE TRIM TEXTURES
// ============================================================================

export function createBrushedAlloyTextures(
  metalHex = '#485970',
  repeatX = 1,
  repeatY = 1,
  biomeId = null
) {
  const resolvedBiome = inferBiomeId(biomeId, metalHex, '');
  const size = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  let topCol = mixHex('#4b5d75', metalHex || '#485970', 0.45);
  let botCol = adjustHex(topCol, 0.88, -2);

  if (resolvedBiome === 'ALIEN_SANCTUM') {
    topCol = mixHex('#4b5c4d', '#6b5f41', 0.45); // patinated temple bronze-jade
    botCol = adjustHex(topCol, 0.88, -2);
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    topCol = '#5c4638'; // weathered bronze-iron girder steel
    botCol = '#4a382d';
  } else if (resolvedBiome === 'REACTOR_CORE') {
    topCol = '#60667d'; // sleek silver-titanium containment alloy
    botCol = '#4d5266';
  } else if (resolvedBiome === 'NEXUS_HUB') {
    topCol = '#4d5d75';
    botCol = '#3f4d63';
  }

  drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, size, 32, topCol, {
    roughGray: 184,
    seed: 51,
    brushAxis: 'H',
    rivets: true,
  });
  drawBeveledMetalPanel(ctx, bctx, rctx, 0, 32, size, 32, botCol, {
    roughGray: 188,
    seed: 52,
    brushAxis: 'H',
    rivets: true,
  });

  if (resolvedBiome === 'NEXUS_HUB') {
    ctx.fillStyle = '#cfa349';
    ctx.fillRect(0, 30, size, 2);
    rctx.fillStyle = grayStr(144);
    rctx.fillRect(0, 30, size, 2);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates crisp diagonal black-and-yellow industrial hazard stripe 3-map PBR textures
 * for SLAG_FOUNDRY barriers, molten trench curbs, and piston collars.
 */
export function createHazardStripeTextures(repeatX = 1, repeatY = 1) {
  const width = 64;
  const height = 32;
  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, width, 6, '#4d4139', {
    roughGray: 194,
    seed: 301,
    rivets: false,
  });
  drawBeveledMetalPanel(ctx, bctx, rctx, 0, height - 6, width, 6, '#4d4139', {
    roughGray: 194,
    seed: 302,
    rivets: false,
  });
  paintHazardStripeBand(ctx, bctx, rctx, 0, 6, width, height - 12);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

// ============================================================================
// 4. FLOOR & CATWALK DECK TEXTURES (5 DISTINCT BIOME FLOOR DESIGNS)
// ============================================================================

export function createFloorGrateTextures(
  floorHex,
  accentHex,
  repeatX = 1,
  repeatY = 1,
  biomeId = null
) {
  const resolvedBiome = inferBiomeId(biomeId, floorHex, accentHex);
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  if (resolvedBiome === 'DATA_VAULT') {
    // Clean Metallic Raised-Access Server Grid Floor (#2b3b4e tiles + #475e78 brushed steel borders)
    const tileBlue = mixHex('#2d3e52', floorHex || '#273648', 0.45);
    const borderSilver = '#49607a';
    const ventDark = '#182433';

    ctx.fillStyle = ventDark;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(30);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(240);
    rctx.fillRect(0, 0, size, size);

    // 2x2 precision raised-access cleanroom server floor tiles
    for (const [tx, ty, sd] of [
      [0, 0, 1],
      [64, 0, 2],
      [0, 64, 3],
      [64, 64, 4],
    ]) {
      drawBeveledMetalPanel(ctx, bctx, rctx, tx, ty, 64, 64, borderSilver, {
        roughGray: 186,
        seed: sd + 310,
        rivets: false,
      });
      drawBeveledMetalPanel(ctx, bctx, rctx, tx + 6, ty + 6, 52, 52, tileBlue, {
        roughGray: 204,
        seed: sd + 320,
        rivets: true,
      });

      // Clean perforated server airflow micro-grid inside each tile
      for (let gy = ty + 15; gy <= ty + 45; gy += 6) {
        for (let gx = tx + 15; gx <= tx + 45; gx += 6) {
          ctx.fillStyle = ventDark;
          ctx.fillRect(gx, gy, 3, 3);
          ctx.fillStyle = '#5c7694';
          ctx.fillRect(gx, gy + 3, 3, 1);
          bctx.fillStyle = grayStr(80);
          bctx.fillRect(gx, gy, 3, 3);
        }
      }
    }
  } else if (resolvedBiome === 'ALIEN_SANCTUM') {
    // Interlocking Carved Jade Flagstones & Weathered Temple Bronze Inlays
    const jadeTileA = mixHex('#283e35', floorHex || '#23372f', 0.45);
    const jadeTileB = adjustHex(jadeTileA, 1.18, 5);
    const mossSeam = '#2e4a31';
    const bronzeMedallion = '#665a3c';

    ctx.fillStyle = '#15241e';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(24);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(252);
    rctx.fillRect(0, 0, size, size);

    const slabs = [
      [0, 0, 64, 64, jadeTileB, 401],
      [64, 0, 64, 64, jadeTileA, 402],
      [0, 64, 64, 64, jadeTileA, 403],
      [64, 64, 64, 64, jadeTileB, 404],
    ];
    for (const [sx, sy, sw, sh, col, sd] of slabs) {
      drawCarvedMasonryBlock(ctx, bctx, rctx, sx, sy, sw, sh, col, {
        seed: sd,
        mossHex: mossSeam,
        steppedRelief: true,
      });
    }

    // Central carved temple bronze intersection medallion
    drawBeveledMetalPanel(ctx, bctx, rctx, 52, 52, 24, 24, bronzeMedallion, {
      roughGray: 198,
      seed: 410,
      rivets: false,
    });
    ctx.fillStyle = '#00ff88';
    ctx.fillRect(62, 62, 4, 4);
    ectx.fillStyle = '#00dca0';
    ectx.fillRect(63, 63, 2, 2);
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    // Heavy Oxidized Foundry Iron Grate & Diamond-Tread Bronze Decking + Warm Under-Grate Glow
    const ironFrame = mixHex('#4b352a', floorHex || '#3a2921', 0.45);
    const bronzeRib = '#614637';
    const grateCavity = '#24140d';

    ctx.fillStyle = grateCavity;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(28);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(244);
    rctx.fillRect(0, 0, size, size);

    // Heavy bolted cast-iron outer frame & cross-girders
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, size, 14, ironFrame, { roughGray: 206, seed: 501 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, size - 14, size, 14, ironFrame, { roughGray: 206, seed: 502 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 14, 14, size - 28, ironFrame, { roughGray: 206, seed: 503 });
    drawBeveledMetalPanel(ctx, bctx, rctx, size - 14, 14, 14, size - 28, ironFrame, { roughGray: 206, seed: 504 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 56, 14, 16, size - 28, bronzeRib, { roughGray: 198, seed: 505 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 14, 56, size - 28, 16, bronzeRib, { roughGray: 198, seed: 506 });

    // Serrated heavy foundry grate bars in 4 quadrants
    for (const [qx, qy, qw, qh] of [
      [16, 16, 38, 38],
      [74, 16, 38, 38],
      [16, 74, 38, 38],
      [74, 74, 38, 38],
    ]) {
      for (let sy = qy + 2; sy < qy + qh - 2; sy += 6) {
        ctx.fillStyle = bronzeRib;
        ctx.fillRect(qx, sy, qw, 3);
        ctx.fillStyle = adjustHex(bronzeRib, 1.25, 8);
        ctx.fillRect(qx, sy, qw, 1);
        bctx.fillStyle = grayStr(202);
        bctx.fillRect(qx, sy, qw, 3);
        rctx.fillStyle = grayStr(208);
        rctx.fillRect(qx, sy, qw, 3);
      }
      ctx.fillStyle = ironFrame;
      ctx.fillRect(qx + 17, qy, 4, qh);
    }
  } else if (resolvedBiome === 'REACTOR_CORE') {
    // Sleek Gunmetal-Silver & Deep Royal-Violet Ribbed Containment Deck
    const violetDeck = mixHex('#38304d', floorHex || '#2d263e', 0.45);
    const silverFrame = '#565c73';
    const silverRib = '#6a718c';

    ctx.fillStyle = '#1b1529';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(28);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(236);
    rctx.fillRect(0, 0, size, size);

    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 0, size, 12, silverFrame, { roughGray: 176, seed: 601 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, size - 12, size, 12, silverFrame, { roughGray: 176, seed: 602 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 0, 12, 12, size - 24, silverFrame, { roughGray: 176, seed: 603 });
    drawBeveledMetalPanel(ctx, bctx, rctx, size - 12, 12, 12, size - 24, silverFrame, { roughGray: 176, seed: 604 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 58, 12, 12, size - 24, silverFrame, { roughGray: 176, seed: 605 });
    drawBeveledMetalPanel(ctx, bctx, rctx, 12, 58, size - 24, 12, silverFrame, { roughGray: 176, seed: 606 });

    for (const [qx, qy] of [
      [14, 14],
      [72, 14],
      [14, 72],
      [72, 72],
    ]) {
      drawBeveledMetalPanel(ctx, bctx, rctx, qx, qy, 42, 42, violetDeck, {
        roughGray: 196,
        seed: 610 + qx,
      });
      for (let ry = qy + 8; ry <= qy + 32; ry += 8) {
        ctx.fillStyle = silverRib;
        ctx.fillRect(qx + 6, ry, 30, 2);
        bctx.fillStyle = grayStr(220);
        bctx.fillRect(qx + 6, ry, 30, 2);
        rctx.fillStyle = grayStr(178);
        rctx.fillRect(qx + 6, ry, 30, 2);
      }
    }
  } else {
    // NEXUS_HUB: Crisp Obsidian-Slate & Brushed Champagne-Gold / Cyan Command Deck Plating
    const deckSlate = mixHex('#2c3748', floorHex || '#253040', 0.45);
    const frameSteel = '#415066';
    const goldLine = '#bd9442';

    ctx.fillStyle = '#171f2b';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = grayStr(26);
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = grayStr(236);
    rctx.fillRect(0, 0, size, size);

    for (const [tx, ty, sd] of [
      [0, 0, 701],
      [64, 0, 702],
      [0, 64, 703],
      [64, 64, 704],
    ]) {
      drawBeveledMetalPanel(ctx, bctx, rctx, tx, ty, 64, 64, frameSteel, {
        roughGray: 192,
        seed: sd,
        rivets: false,
      });
      drawBeveledMetalPanel(ctx, bctx, rctx, tx + 6, ty + 6, 52, 52, deckSlate, {
        roughGray: 206,
        seed: sd + 10,
        rivets: true,
      });
      // Subtle warm gold inner command border
      ctx.fillStyle = goldLine;
      ctx.strokeStyle = goldLine;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 9.5, ty + 9.5, 45, 45);
    }
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

// ============================================================================
// 5. RECESSED EMISSIVE TRIM, BLAZING MAGMA & BIOME SKYLIGHT TEXTURES
// ============================================================================

export function createEmissiveTrimTextures(
  accentHex,
  darkHex = '#2a3544',
  repeatX = 1,
  repeatY = 1,
  biomeId = null
) {
  const resolvedBiome = inferBiomeId(biomeId, darkHex, accentHex);
  const width = 64;
  const height = 16;

  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const railMetal =
    resolvedBiome === 'SLAG_FOUNDRY'
      ? '#543e32'
      : resolvedBiome === 'REACTOR_CORE'
        ? '#555a70'
        : mixHex('#384659', darkHex, 0.45);
  const channelDark = adjustHex(railMetal, 0.46, -2);

  ctx.fillStyle = channelDark;
  ctx.fillRect(0, 0, width, height);
  bctx.fillStyle = grayStr(54);
  bctx.fillRect(0, 0, width, height);
  rctx.fillStyle = grayStr(228);
  rctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  const railHi = adjustHex(railMetal, 1.26, 8);
  ctx.fillStyle = railMetal;
  ctx.fillRect(0, 0, width, 5);
  ctx.fillRect(0, height - 5, width, 5);
  ctx.fillStyle = railHi;
  ctx.fillRect(0, 1, width, 1);
  ctx.fillRect(0, height - 2, width, 1);

  bctx.fillStyle = grayStr(216);
  bctx.fillRect(0, 0, width, 5);
  bctx.fillRect(0, height - 5, width, 5);
  rctx.fillStyle = grayStr(196);
  rctx.fillRect(0, 0, width, 5);
  rctx.fillRect(0, height - 5, width, 5);

  const filamentHot = adjustHex(accentHex, 1.0, 48);
  const accentRgb = hexToRgb(accentHex);
  const diffuserDim = rgbStr(accentRgb.r * 0.3, accentRgb.g * 0.3, accentRgb.b * 0.3);
  const diffuserEm = rgbStr(accentRgb.r * 0.36, accentRgb.g * 0.36, accentRgb.b * 0.36);
  const clampMetal = resolvedBiome === 'NEXUS_HUB' ? '#cfa349' : adjustHex(railMetal, 1.18, 6);
  for (let x = 0; x < width; x += 32) {
    // Dark recessed fixture housing with a dim frosted diffuser and a thin 1-2px hot filament,
    // crossed by louver bars so the light reads as a textured industrial fixture.
    ctx.fillStyle = diffuserDim;
    ctx.fillRect(x + 3, 6, 24, 4);
    ectx.fillStyle = diffuserEm;
    ectx.fillRect(x + 3, 6, 24, 4);
    ctx.fillStyle = filamentHot;
    ctx.fillRect(x + 4, 7, 22, 1);
    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 4, 7, 22, 2);
    ectx.fillStyle = filamentHot;
    ectx.fillRect(x + 6, 7, 18, 1);
    for (let lx = x + 5; lx < x + 27; lx += 4) {
      ctx.fillStyle = channelDark;
      ctx.fillRect(lx, 6, 1, 4);
      ectx.fillStyle = '#000000';
      ectx.fillRect(lx, 6, 1, 4);
    }

    bctx.fillStyle = grayStr(132);
    bctx.fillRect(x + 3, 5, 24, 6);
    rctx.fillStyle = grayStr(156);
    rctx.fillRect(x + 3, 5, 24, 6);

    ctx.fillStyle = clampMetal;
    ctx.fillRect(x + 27, 3, 5, 10);
    bctx.fillStyle = grayStr(236);
    bctx.fillRect(x + 27, 3, 5, 10);
    rctx.fillStyle = grayStr(192);
    rctx.fillRect(x + 27, 3, 5, 10);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates "Cooling Crust + Glowing Cracks" SLAG_FOUNDRY magma 3-map PBR + emissive textures
 * from a seamlessly tiling Voronoi plate field:
 *   - ~70% dark charcoal/basalt cooling rock crust plates (`#1a110e`, 100% NON-emissive black
 *     emissive texels, high bump domes, rough `~0.9`)
 *   - ~30% jagged, width-varying molten crack rivers fading from deep red-orange (`#d93800`) at the
 *     crack walls to bright yellow-orange (`#ff9922`) in the center, with tiny incandescent cores
 *     only inside the widest rivers, plus faint red hairline fractures inside a few plates.
 * Designed for `emissiveIntensity ~1.1` and slow UV scrolling so lava reads as crusted, moving magma
 * instead of a uniform white-hot sheet.
 */
export function createMoltenLavaTextures(repeatX = 4, repeatY = 1) {
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  const major = computeTileableVoronoi(size, size, 5, 5, 509);
  const minor = computeTileableVoronoi(size, size, 11, 11, 733);

  const crust = hexToRgb('#1a110e');
  const crustWarm = hexToRgb('#2b1711'); // heat-tinted albedo near cracks (still non-emissive)
  const magmaDeep = hexToRgb('#d93800');
  const magmaHot = hexToRgb('#ff9922');
  const magmaCore = hexToRgb('#ffc266');

  const count = size * size;
  const diff = new Float32Array(count * 3);
  const em = new Float32Array(count * 3);
  const bump = new Float32Array(count * 3);
  const rough = new Float32Array(count * 3);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const p = idx * 3;
      const edge = major.f2[idx] - major.f1[idx];
      const n = tileableValueNoise(x, y, size, 4, 611);
      const n2 = tileableValueNoise(x, y, size, 8, 977);
      const halfW = 1.15 + n * 3.7 + n2 * 0.8; // jagged, width-varying crack rivers

      let heat = 0;
      if (edge < halfW) {
        heat = 1 - edge / halfW;
      } else if (n2 > 0.62) {
        const medge = minor.f2[idx] - minor.f1[idx];
        if (medge < 1.15) heat = 0.32 * (1 - medge / 1.15); // faint red hairline fractures
      }

      const grain = (hash2D(x, y, 59) / 255 - 0.5) * 0.14;

      if (heat > 0) {
        let c;
        if (heat < 0.62) {
          c = lerpRgb(magmaDeep, magmaHot, heat / 0.62);
        } else {
          const coreT = ((heat - 0.62) / 0.38) * (halfW > 4.2 ? 0.85 : 0.3);
          c = lerpRgb(magmaHot, magmaCore, coreT);
        }
        // Dim hairlines & crack walls toward deep red so only river centers carry real heat
        const lum = 0.45 + heat * 0.55;
        em[p] = c.r * lum;
        em[p + 1] = c.g * lum;
        em[p + 2] = c.b * lum;
        diff[p] = c.r * 0.5 * lum;
        diff[p + 1] = c.g * 0.5 * lum;
        diff[p + 2] = c.b * 0.5 * lum;
        const b = 26 + (1 - heat) * 46;
        bump[p] = bump[p + 1] = bump[p + 2] = b;
        const r = 112 + (1 - heat) * 40;
        rough[p] = rough[p + 1] = rough[p + 2] = r;
      } else {
        const plateVar = (hash2D(major.id[idx], 3, 41) / 255 - 0.5) * 0.2;
        const prox = Math.max(0, Math.min(1, 1 - (edge - halfW) / 5.5));
        const base = lerpRgb(crust, crustWarm, prox * 0.75);
        const k = 1 + plateVar + grain;
        diff[p] = base.r * k;
        diff[p + 1] = base.g * k;
        diff[p + 2] = base.b * k;
        em[p] = em[p + 1] = em[p + 2] = 0;
        const dome = Math.max(0, Math.min(1, 1 - major.f1[idx] / 17));
        const b = 150 + dome * 72 + grain * 160 - prox * 38;
        bump[p] = bump[p + 1] = bump[p + 2] = b;
        const r = 226 + grain * 60;
        rough[p] = rough[p + 1] = rough[p + 2] = r;
      }
    }
  }

  putPixelBuffer(ctx, size, size, diff);
  putPixelBuffer(ectx, size, size, em);
  putPixelBuffer(bctx, size, size, bump);
  putPixelBuffer(rctx, size, size, rough);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates "dark housing + thin crisp emissive veins" sunken conduit / channel textures
 * (32 x 128 px, V axis runs along the channel length) for non-foundry sunken trenches:
 *   - `DATA_VAULT`:    Dark steel cable trough with twin 1px ice-cyan data lines + dashed data packets
 *   - `ALIEN_SANCTUM`: Dark jade riverbed stone with branching thin emerald Voronoi vein networks
 *   - `REACTOR_CORE`:  Gunmetal coil housing with a weaving 2px magenta plasma filament + rung coils
 *   - other:           Dark trough with a single thin accent filament
 * Emissive texels cover only ~8–14% of the surface so channels read as lit conduits, never solid sheets.
 */
export function createConduitVeinTextures(accentHex = '#24c8ff', repeatX = 1, repeatY = 1, biomeId = null) {
  const resolvedBiome = inferBiomeId(biomeId, '', accentHex);
  const width = 32;
  const height = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const accent = hexToRgb(accentHex);
  const hot = lerpRgb(accent, { r: 255, g: 255, b: 255 }, 0.45);
  const dimAccent = lerpRgb({ r: 0, g: 0, b: 0 }, accent, 0.32);

  const housingHex =
    resolvedBiome === 'ALIEN_SANCTUM'
      ? '#13221c'
      : resolvedBiome === 'REACTOR_CORE'
        ? '#1c1828'
        : resolvedBiome === 'SLAG_FOUNDRY'
          ? '#1f1511'
          : '#141d28';
  const housing = hexToRgb(housingHex);

  const count = width * height;
  const diff = new Float32Array(count * 3);
  const em = new Float32Array(count * 3);
  const bump = new Float32Array(count * 3);
  const rough = new Float32Array(count * 3);

  const setPx = (x, y, dc, ec, b, r) => {
    const xx = ((x % width) + width) % width;
    const yy = ((y % height) + height) % height;
    const p = (yy * width + xx) * 3;
    diff[p] = dc.r;
    diff[p + 1] = dc.g;
    diff[p + 2] = dc.b;
    em[p] = ec ? ec.r : 0;
    em[p + 1] = ec ? ec.g : 0;
    em[p + 2] = ec ? ec.b : 0;
    bump[p] = bump[p + 1] = bump[p + 2] = b;
    rough[p] = rough[p + 1] = rough[p + 2] = r;
  };

  // Base dark housing with grain, beveled side rails & periodic clamp ribs
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grain = (hash2D(x, y, 211) / 255 - 0.5) * 0.18;
      const isRail = x < 3 || x > width - 4;
      const isRib = y % 32 < 3;
      const k = (isRail ? 1.45 : isRib ? 1.3 : 1.0) + grain;
      setPx(
        x,
        y,
        { r: housing.r * k, g: housing.g * k, b: housing.b * k },
        null,
        isRail ? 214 : isRib ? 196 : 92 + grain * 80,
        isRail ? 150 : 224 + grain * 40
      );
    }
  }

  if (resolvedBiome === 'ALIEN_SANCTUM') {
    // Branching thin emerald vein network carved through dark jade riverbed stone
    const vor = computeTileableVoronoi(width, height, 3, 10, 877);
    for (let y = 0; y < height; y++) {
      for (let x = 3; x < width - 3; x++) {
        const idx = y * width + x;
        const edge = vor.f2[idx] - vor.f1[idx];
        if (edge < 1.25) {
          const t = 1 - edge / 1.25;
          const c = lerpRgb(dimAccent, t > 0.6 ? hot : accent, Math.min(1, t * 1.4));
          setPx(x, y, { r: c.r * 0.45, g: c.g * 0.45, b: c.b * 0.45 }, c, 40, 120);
        }
      }
    }
  } else if (resolvedBiome === 'REACTOR_CORE') {
    // Coil rungs + weaving twin plasma filaments
    for (let y = 0; y < height; y += 16) {
      for (let x = 3; x < width - 3; x++) {
        for (let dy = 0; dy < 2; dy++) {
          setPx(x, y + 8 + dy, { r: 92, g: 96, b: 116 }, null, 228, 140);
        }
      }
    }
    for (let y = 0; y < height; y++) {
      const fx = width * 0.5 + Math.sin((y / height) * Math.PI * 2 * 2) * 6.5;
      const fx2 = width * 0.5 + Math.sin((y / height) * Math.PI * 2 * 2 + Math.PI) * 6.5;
      const x1 = Math.round(fx);
      const x2 = Math.round(fx2);
      setPx(x1, y, { r: hot.r * 0.5, g: hot.g * 0.5, b: hot.b * 0.5 }, hot, 40, 110);
      setPx(x1 + 1, y, { r: accent.r * 0.4, g: accent.g * 0.4, b: accent.b * 0.4 }, accent, 46, 116);
      setPx(x2, y, { r: dimAccent.r, g: dimAccent.g, b: dimAccent.b }, lerpRgb(dimAccent, accent, 0.55), 52, 120);
    }
  } else if (resolvedBiome === 'DATA_VAULT') {
    // Twin 1px data lines + dashed bright data packets
    for (let y = 0; y < height; y++) {
      for (const lx of [10, 21]) {
        setPx(lx, y, { r: dimAccent.r, g: dimAccent.g, b: dimAccent.b }, lerpRgb(dimAccent, accent, 0.55), 60, 130);
      }
      const packetA = (y + 5) % 24 < 3;
      const packetB = (y + 17) % 24 < 3;
      if (packetA) setPx(10, y, { r: hot.r * 0.5, g: hot.g * 0.5, b: hot.b * 0.5 }, hot, 52, 118);
      if (packetB) setPx(21, y, { r: hot.r * 0.5, g: hot.g * 0.5, b: hot.b * 0.5 }, hot, 52, 118);
    }
  } else {
    for (let y = 0; y < height; y++) {
      setPx(15, y, { r: accent.r * 0.4, g: accent.g * 0.4, b: accent.b * 0.4 }, accent, 50, 120);
      setPx(16, y, { r: hot.r * 0.4, g: hot.g * 0.4, b: hot.b * 0.4 }, hot, 44, 116);
    }
  }

  putPixelBuffer(ctx, width, height, diff);
  putPixelBuffer(ectx, width, height, em);
  putPixelBuffer(bctx, width, height, bump);
  putPixelBuffer(rctx, width, height, rough);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates textured industrial light-fixture / holo-server panel textures (32 x 64 px):
 * a dark framed housing with horizontal louver blades, dim diffuser slots between blades and
 * short 1px LED status strips, so wall lights and server bays read as detailed fixtures
 * instead of solid glowing rectangles (`emissiveIntensity ~0.6–0.9`).
 */
export function createLightPanelTextures(accentHex = '#24c8ff', repeatX = 1, repeatY = 1, biomeId = null) {
  const resolvedBiome = inferBiomeId(biomeId, '', accentHex);
  const width = 32;
  const height = 64;
  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const accent = hexToRgb(accentHex);
  const frameHex = resolvedBiome === 'SLAG_FOUNDRY' ? '#2a1f1a' : resolvedBiome === 'REACTOR_CORE' ? '#262236' : '#1c2633';

  ctx.fillStyle = frameHex;
  ctx.fillRect(0, 0, width, height);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);
  bctx.fillStyle = grayStr(210);
  bctx.fillRect(0, 0, width, height);
  rctx.fillStyle = grayStr(180);
  rctx.fillRect(0, 0, width, height);

  const diffuser = rgbStr(accent.r * 0.28, accent.g * 0.28, accent.b * 0.28);
  const diffuserEm = rgbStr(accent.r * 0.42, accent.g * 0.42, accent.b * 0.42);
  const led = rgbStr(
    accent.r + (255 - accent.r) * 0.35,
    accent.g + (255 - accent.g) * 0.35,
    accent.b + (255 - accent.b) * 0.35
  );

  for (let y = 2; y < height - 2; y += 8) {
    // Diffuser slot (dim glow) between louver blades
    ctx.fillStyle = diffuser;
    ctx.fillRect(3, y + 2, width - 6, 3);
    ectx.fillStyle = diffuserEm;
    ectx.fillRect(3, y + 2, width - 6, 3);
    bctx.fillStyle = grayStr(70);
    bctx.fillRect(3, y + 2, width - 6, 3);
    rctx.fillStyle = grayStr(120);
    rctx.fillRect(3, y + 2, width - 6, 3);

    // Louver blade shadow lines crossing the slot
    for (let lx = 5; lx < width - 4; lx += 4) {
      ctx.fillStyle = frameHex;
      ctx.fillRect(lx, y + 2, 1, 3);
      ectx.fillStyle = '#000000';
      ectx.fillRect(lx, y + 2, 1, 3);
    }

    // Short bright LED status strip (varying lengths per row)
    const ledLen = 4 + (hash2D(y, 3, 151) % 10);
    const ledX = 4 + (hash2D(y, 9, 157) % Math.max(1, width - 8 - ledLen));
    ctx.fillStyle = led;
    ctx.fillRect(ledX, y + 6, ledLen, 1);
    ectx.fillStyle = led;
    ectx.fillRect(ledX, y + 6, ledLen, 1);
  }

  // Outer beveled frame
  ctx.fillStyle = adjustHex(frameHex, 1.5, 6);
  ctx.fillRect(0, 0, width, 1);
  ctx.fillRect(0, 0, 1, height);
  ctx.fillStyle = adjustHex(frameHex, 0.6, -2);
  ctx.fillRect(0, height - 1, width, 1);
  ctx.fillRect(width - 1, 0, 1, height);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates dark riveted iron band 3-map PBR textures with weathered soot gradients and rust
 * streaks (64 x 32 px) for SLAG_FOUNDRY pillar rings, piston collars, crane blocks and upper
 * walls, replacing repetitive hazard stripes outside low cover barricades & pit edge bumpers.
 */
export function createRivetedIronBandTextures(baseHex = '#2e2420', repeatX = 1, repeatY = 1) {
  const width = 64;
  const height = 32;
  const { canvas: diffCanvas, ctx } = createCanvasPair(width, height);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(width, height);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(width, height);

  const base = hexToRgb(baseHex);
  const rust = hexToRgb('#5a3320');
  const count = width * height;
  const diff = new Float32Array(count * 3);
  const bump = new Float32Array(count * 3);
  const rough = new Float32Array(count * 3);

  for (let y = 0; y < height; y++) {
    // Soot gradient: darker toward the top edge (smoke rising), slightly warmer at the bottom
    const soot = 0.62 + (y / (height - 1)) * 0.46;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 3;
      const grain = (hash2D(x, y, 271) / 255 - 0.5) * 0.2;
      const streakN = tileableValueNoise(x, y * 0.25, width, 8, 283);
      const rustT = streakN > 0.68 ? (streakN - 0.68) * 1.6 : 0;
      const isBevelTop = y < 2;
      const isBevelBot = y > height - 3;
      const k = (isBevelTop ? 1.35 : isBevelBot ? 0.62 : 1.0) * soot + grain;
      const c = lerpRgb(base, rust, Math.min(0.55, rustT));
      diff[p] = c.r * k;
      diff[p + 1] = c.g * k;
      diff[p + 2] = c.b * k;
      const b = isBevelTop ? 230 : isBevelBot ? 60 : 168 + grain * 90;
      bump[p] = bump[p + 1] = bump[p + 2] = b;
      const r = 212 + grain * 60 + rustT * 30;
      rough[p] = rough[p + 1] = rough[p + 2] = r;
    }
  }

  // Row of domed rivets
  for (let rx = 4; rx < width; rx += 10) {
    for (const ry of [6, height - 8]) {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const p = ((ry + dy) * width + rx + dx) * 3;
          const hi = dx === 0 && dy === 0 ? 1.9 : 1.35;
          diff[p] = base.r * hi;
          diff[p + 1] = base.g * hi;
          diff[p + 2] = base.b * hi;
          bump[p] = bump[p + 1] = bump[p + 2] = 250;
          rough[p] = rough[p + 1] = rough[p + 2] = 150;
        }
      }
    }
  }

  putPixelBuffer(ctx, width, height, diff);
  putPixelBuffer(bctx, width, height, bump);
  putPixelBuffer(rctx, width, height, rough);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}

/**
 * Generates biome-specific high-altitude vaulted skylight oculus 3-map PBR + luminous sky textures:
 *   - DATA_VAULT:    Cool ice-blue cleanroom geometric skylight grid
 *   - ALIEN_SANCTUM: Open sunlit misty jade/daylight canopy oculus
 *   - SLAG_FOUNDRY:  Warm furnace-lit smoky industrial louver skylight
 *   - REACTOR_CORE:  Intense magenta-violet plasma containment dome grid
 *   - NEXUS_HUB:     Crisp cyan-and-gold astral starfield observatory dome
 */
export function createStarfieldSkylightTextures(
  accentHex = '#00f2ff',
  repeatX = 1,
  repeatY = 1,
  biomeId = null
) {
  const resolvedBiome = inferBiomeId(biomeId, '', accentHex);
  const size = 128;
  const { canvas: diffCanvas, ctx } = createCanvasPair(size, size);
  const { canvas: emCanvas, ctx: ectx } = createCanvasPair(size, size);
  const { canvas: bumpCanvas, ctx: bctx } = createCanvasPair(size, size);
  const { canvas: roughCanvas, ctx: rctx } = createCanvasPair(size, size);

  let skyCore = '#9eeeff';
  let skyMid = '#3b82b8';
  let skyEdge = '#1b3652';
  let mullionCol = '#314257';

  if (resolvedBiome === 'DATA_VAULT') {
    skyCore = '#ccf4ff';
    skyMid = '#58b8f0';
    skyEdge = '#275780';
    mullionCol = '#394d66';
  } else if (resolvedBiome === 'ALIEN_SANCTUM') {
    skyCore = '#dcfff0';
    skyMid = '#5ce6b0';
    skyEdge = '#1e5c47';
    mullionCol = '#2d473d';
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    skyCore = '#ffe1a8';
    skyMid = '#eb8134';
    skyEdge = '#4f2412';
    mullionCol = '#473329';
  } else if (resolvedBiome === 'REACTOR_CORE') {
    skyCore = '#fbd4ff';
    skyMid = '#c84dff';
    skyEdge = '#3f1b63';
    mullionCol = '#4c5166';
  } else {
    skyCore = '#bdf8ff';
    skyMid = '#368ab2';
    skyEdge = '#16273b';
    mullionCol = '#354459';
  }

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 88);
  grad.addColorStop(0, skyCore);
  grad.addColorStop(0.55, skyMid);
  grad.addColorStop(1, skyEdge);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = grad;
  ectx.fillRect(0, 0, size, size);

  bctx.fillStyle = grayStr(92);
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = grayStr(164);
  rctx.fillRect(0, 0, size, size);

  // Biome-specific skylight detail
  if (resolvedBiome === 'DATA_VAULT') {
    // Clean orthogonal sub-zero skylight diffuser grid
    for (let g = 16; g < size; g += 16) {
      ctx.fillStyle = '#31455c';
      ctx.fillRect(g - 1, 0, 2, size);
      ctx.fillRect(0, g - 1, size, 2);
      ectx.fillStyle = '#0a1624';
      ectx.fillRect(g - 1, 0, 2, size);
      ectx.fillRect(0, g - 1, size, 2);
    }
  } else if (resolvedBiome === 'ALIEN_SANCTUM') {
    // Bright misty sunlit canopy clouds & drifting emerald light dapples
    for (let i = 0; i < 20; i++) {
      const nx = ((i * 43 + 11) % 98) + 10;
      const ny = ((i * 67 + 23) % 98) + 10;
      const nw = 10 + (i % 4) * 5;
      const wisp = i % 2 === 0 ? '#eafff5' : '#8affcf';
      ctx.fillStyle = wisp;
      ctx.fillRect(nx, ny, nw, 4);
      ectx.fillStyle = wisp;
      ectx.fillRect(nx, ny, nw, 4);
    }
  } else if (resolvedBiome === 'SLAG_FOUNDRY') {
    // Industrial exhaust louver slats across warm furnace sky
    for (let ly = 12; ly < size - 8; ly += 14) {
      ctx.fillStyle = '#3b2a22';
      ctx.fillRect(0, ly, size, 5);
      ectx.fillStyle = '#000000';
      ectx.fillRect(0, ly, size, 5);
      bctx.fillStyle = grayStr(228);
      bctx.fillRect(0, ly, size, 5);
    }
  } else {
    // Astral stars & nebula wisps for NEXUS_HUB and REACTOR_CORE
    for (let i = 0; i < 32; i++) {
      const sx = ((i * 97 + 13) % (size - 16)) + 8;
      const sy = ((i * 53 + 29) % (size - 16)) + 8;
      const starCol = i % 4 === 0 ? '#ffffff' : skyCore;
      ctx.fillStyle = starCol;
      ctx.fillRect(sx, sy, 2, 2);
      ectx.fillStyle = starCol;
      ectx.fillRect(sx, sy, 2, 2);
    }
  }

  // Structural perimeter & cross mullions (non-emissive)
  const mullionRects =
    resolvedBiome === 'ALIEN_SANCTUM'
      ? [
          [0, 0, size, 6],
          [0, size - 6, size, 6],
          [0, 0, 6, size],
          [size - 6, 0, 6, size],
        ]
      : [
          [0, 0, size, 7],
          [0, size - 7, size, 7],
          [0, 0, 7, size],
          [size - 7, 0, 7, size],
          [61, 0, 6, size],
          [0, 61, size, 6],
        ];

  for (const [mx, my, mw, mh] of mullionRects) {
    ctx.fillStyle = mullionCol;
    ctx.fillRect(mx, my, mw, mh);
    ectx.fillStyle = '#000000';
    ectx.fillRect(mx, my, mw, mh);
    bctx.fillStyle = grayStr(234);
    bctx.fillRect(mx, my, mw, mh);
    rctx.fillStyle = grayStr(204);
    rctx.fillRect(mx, my, mw, mh);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
    bumpMap: configurePixelTexture(bumpCanvas, repeatX, repeatY, false),
    roughnessMap: configurePixelTexture(roughCanvas, repeatX, repeatY, false),
  };
}
