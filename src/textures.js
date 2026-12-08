/**
 * src/textures.js
 * Procedural HTML5 <canvas> pixel-art texture generator producing crisp
 * repeating CanvasTextures (NearestFilter) parameterized by biome colors.
 */

import * as THREE from 'three';

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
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
 * Generates diffuse + emissive pixel-art textures for cyber-circuit walls.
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

  // Base obsidian/cyber plate
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Subtle voxel noise blocks (2x2 pixel grid)
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const hash = ((x * 37 + y * 91) ^ (x * y)) & 15;
      if (hash < 3) {
        ctx.fillStyle = adjustHex(wallHex, 1.16, 4);
        ctx.fillRect(x, y, 2, 2);
      } else if (hash > 13) {
        ctx.fillStyle = adjustHex(wallHex, 0.82, -2);
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Armor panel seams and recessed bevels
  const seamDark = adjustHex(wallHex, 0.45, 0);
  const seamLight = adjustHex(wallHex, 1.38, 10);

  ctx.fillStyle = seamDark;
  ctx.fillRect(0, 0, size, 2);
  ctx.fillRect(0, 31, size, 2);
  ctx.fillRect(0, 0, 2, size);
  ctx.fillRect(31, 0, 2, 32);
  ctx.fillRect(15, 32, 2, 32);

  ctx.fillStyle = seamLight;
  ctx.fillRect(2, 2, 28, 1);
  ctx.fillRect(33, 2, 29, 1);
  ctx.fillRect(2, 33, 12, 1);
  ctx.fillRect(17, 33, 45, 1);

  // Corner rivets
  const rivets = [
    [4, 4], [27, 4], [35, 4], [59, 4],
    [4, 27], [27, 27], [35, 27], [59, 27],
    [4, 36], [19, 36], [59, 36], [19, 59], [59, 59],
  ];
  ctx.fillStyle = adjustHex(wallHex, 1.55, 16);
  for (const [rx, ry] of rivets) {
    ctx.fillRect(rx, ry, 2, 2);
  }

  // Cyber-circuit traces (both diffuse tint & crisp emissive mask)
  const dimAccent = adjustHex(accentHex, 0.55, 0);
  const brightAccent = adjustHex(accentHex, 1.0, 35);

  const drawTrace = (x, y, w, h, bright = false) => {
    ctx.fillStyle = bright ? accentHex : dimAccent;
    ctx.fillRect(x, y, w, h);
    ectx.fillStyle = bright ? brightAccent : accentHex;
    ectx.fillRect(x, y, w, h);
  };

  // Upper panel circuit bus
  drawTrace(8, 14, 16, 2, false);
  drawTrace(22, 10, 2, 6, false);
  drawTrace(22, 10, 8, 2, false);
  drawTrace(38, 18, 18, 2, false);
  drawTrace(46, 12, 2, 8, false);

  // Lower panel data conduit
  drawTrace(24, 46, 28, 2, false);
  drawTrace(24, 46, 2, 10, false);
  drawTrace(38, 40, 2, 8, false);
  drawTrace(38, 40, 12, 2, false);
  drawTrace(6, 48, 6, 2, false);

  // Glowing circuit nodes (junction pads)
  const nodes = [
    [8, 13], [29, 9], [46, 11], [54, 17],
    [23, 54], [49, 39], [6, 47],
  ];
  for (const [nx, ny] of nodes) {
    drawTrace(nx, ny, 3, 3, true);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for dark metal floor grates.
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

  // Sub-floor abyssal cavity
  ctx.fillStyle = adjustHex(floorHex, 0.45, 0);
  ctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Faint under-grate energy conduit
  const subGlow = adjustHex(accentHex, 0.28, 0);
  ctx.fillStyle = subGlow;
  ctx.fillRect(30, 0, 4, size);
  ctx.fillRect(0, 30, size, 4);

  ectx.fillStyle = adjustHex(accentHex, 0.42, 0);
  ectx.fillRect(31, 0, 2, size);
  ectx.fillRect(0, 31, size, 2);

  // Metal grate frame & crossbars
  const metalBase = adjustHex(floorHex, 1.35, 10);
  const metalHighlight = adjustHex(floorHex, 1.85, 22);
  const metalShadow = adjustHex(floorHex, 0.75, 2);

  // Outer tile border + center cross frame
  ctx.fillStyle = metalBase;
  ctx.fillRect(0, 0, size, 5);
  ctx.fillRect(0, size - 5, size, 5);
  ctx.fillRect(0, 0, 5, size);
  ctx.fillRect(size - 5, 0, 5, size);
  ctx.fillRect(28, 0, 8, size);
  ctx.fillRect(0, 28, size, 8);

  // Grate slats inside the 4 quadrants
  const quadrants = [
    [6, 6, 21, 21],
    [37, 6, 21, 21],
    [6, 37, 21, 21],
    [37, 37, 21, 21],
  ];

  for (const [qx, qy, qw, qh] of quadrants) {
    for (let sy = qy + 2; sy < qy + qh - 1; sy += 4) {
      ctx.fillStyle = metalBase;
      ctx.fillRect(qx, sy, qw, 2);
      ctx.fillStyle = metalHighlight;
      ctx.fillRect(qx, sy, qw, 1);
    }
    // Vertical stiffener rib
    ctx.fillStyle = metalShadow;
    ctx.fillRect(qx + 9, qy, 3, qh);
  }

  // Bevel highlight on main frame
  ctx.fillStyle = metalHighlight;
  ctx.fillRect(1, 1, size - 2, 1);
  ctx.fillRect(1, 1, 1, size - 2);
  ctx.fillRect(29, 2, 1, size - 4);
  ctx.fillRect(2, 29, size - 4, 1);

  // Corner bolts + tiny accent status LED at tile intersection
  const bolts = [
    [2, 2], [60, 2], [2, 60], [60, 60],
    [26, 2], [36, 2], [26, 60], [36, 60],
  ];
  ctx.fillStyle = adjustHex(floorHex, 2.2, 34);
  for (const [bx, by] of bolts) {
    ctx.fillRect(bx, by, 2, 2);
  }

  // Center junction LED
  ctx.fillStyle = accentHex;
  ctx.fillRect(31, 31, 2, 2);
  ectx.fillStyle = adjustHex(accentHex, 1.0, 45);
  ectx.fillRect(31, 31, 2, 2);

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}

/**
 * Generates diffuse + emissive pixel-art textures for glowing emissive trim strips.
 */
export function createEmissiveTrimTextures(accentHex, darkHex = '#090d14', repeatX = 1, repeatY = 1) {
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

  // Housing rail
  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, width, height);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Metallic lip top & bottom
  ctx.fillStyle = adjustHex(darkHex, 1.8, 22);
  ctx.fillRect(0, 0, width, 3);
  ctx.fillRect(0, height - 3, width, 3);

  //Segmented neon core bars
  const coreHot = adjustHex(accentHex, 1.0, 95);
  for (let x = 0; x < width; x += 16) {
    // Outer glow band
    ctx.fillStyle = accentHex;
    ctx.fillRect(x + 1, 4, 13, 8);

    ectx.fillStyle = accentHex;
    ectx.fillRect(x + 1, 4, 13, 8);

    // Hot white-tinted center filament
    ctx.fillStyle = coreHot;
    ctx.fillRect(x + 2, 6, 11, 4);

    ectx.fillStyle = coreHot;
    ectx.fillRect(x + 2, 6, 11, 4);

    // Dark divider bracket
    ctx.fillStyle = darkHex;
    ctx.fillRect(x + 14, 3, 2, 10);
  }

  return {
    map: configurePixelTexture(diffCanvas, repeatX, repeatY, true),
    emissiveMap: configurePixelTexture(emCanvas, repeatX, repeatY, true),
  };
}
