/**
 * src/models.js
 * Procedural Voxel Model & Rig Factory.
 * - Shared PBR material tiers: matte dark carbon armor, brushed gunmetal, high-emissive elemental cores.
 * - Multi-part articulated rigs (25+ voxel sub-blocks each) with named pivot groups for:
 *   first-person weapons, every enemy archetype & Sector Boss, Target Dummies, vendor terminals,
 *   the Cyber-Forge anvil, Rift Portals, loot light beams and soft ground contact rings.
 * - `animateRig(rig, state, dt)` drives walk cycles, hover bob, thrusters, telegraph postures,
 *   recoil kickback, idle motion and particle motes. `createShatterPieces(rig)` returns the
 *   rig's own blocks (world transform, size, colour) for death shatter bursts.
 * No external models or textures: everything is built from boxes and tiny canvas gradients.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MATERIAL_TIERS = Object.freeze({
  CARBON: Object.freeze({ roughness: 0.85, metalness: 0.2 }),
  GUNMETAL: Object.freeze({ roughness: 0.35, metalness: 0.85 }),
  CORE: Object.freeze({ roughness: 0.22, metalness: 0.1, emissiveIntensity: 1.85 }),
});

export const RIG_KINDS = Object.freeze({
  HOVER_DRONE: 'HOVER_DRONE',
  AEGIS_ORB: 'AEGIS_ORB',
  STALKER_HOUND: 'STALKER_HOUND',
  PHASE_BLINKER: 'PHASE_BLINKER',
  LASER_TURRET: 'LASER_TURRET',
  SLAG_BOMBARDIER: 'SLAG_BOMBARDIER',
  HEAVY_GOLEM: 'HEAVY_GOLEM',
  SHOCK_SPIDER: 'SHOCK_SPIDER',
  SECTOR_BOSS: 'SECTOR_BOSS',
  PULSE_RIFLE: 'PULSE_RIFLE',
  ARC_SCATTERGUN: 'ARC_SCATTERGUN',
  RAIL_REVOLVER: 'RAIL_REVOLVER',
  TARGET_DUMMY: 'TARGET_DUMMY',
  VENDOR_TERMINAL: 'VENDOR_TERMINAL',
  FORGE_ANVIL: 'FORGE_ANVIL',
  RIFT_PORTAL: 'RIFT_PORTAL',
  LIGHT_BEAM: 'LIGHT_BEAM',
  PLAYER_AVATAR: 'PLAYER_AVATAR',
});

const TAU = Math.PI * 2;
const damp = THREE.MathUtils.damp;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------------------
// Shared geometry & texture caches (never disposed; reused by every rig)
// ---------------------------------------------------------------------------

const _geomCache = new Map();

function boxGeom(w, h, d) {
  const key = `B${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}`;
  let g = _geomCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    g.userData.shared = true;
    _geomCache.set(key, g);
  }
  return g;
}

function cachedGeom(key, factory) {
  let g = _geomCache.get(key);
  if (!g) {
    g = factory();
    g.userData.shared = true;
    _geomCache.set(key, g);
  }
  return g;
}

const _texCache = new Map();

function cachedCanvasTexture(key, size, draw) {
  let tex = _texCache.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = size[0];
  canvas.height = size[1];
  draw(canvas.getContext('2d'), size[0], size[1]);
  tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  _texCache.set(key, tex);
  return tex;
}

function getSoftDotTexture() {
  return cachedCanvasTexture('softDot', [32, 32], (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function getRadialFadeTexture() {
  return cachedCanvasTexture('radialFade', [64, 64], (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, '#8a8a8a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function getRingFadeTexture() {
  return cachedCanvasTexture('ringFade', [64, 64], (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#000000');
    g.addColorStop(0.68, '#000000');
    g.addColorStop(0.82, '#ffffff');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function getVerticalFadeTexture() {
  return cachedCanvasTexture('verticalFade', [4, 128], (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#7a7a7a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function getSwirlTexture() {
  return cachedCanvasTexture('swirl', [128, 128], (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    for (let arm = 0; arm < 3; arm++) {
      for (let i = 0; i < 60; i++) {
        const t = i / 60;
        const ang = arm * (TAU / 3) + t * 4.2;
        const r = 6 + t * 54;
        const a = Math.sin(t * Math.PI) * 0.9;
        ctx.fillStyle = `rgba(255,255,255,${a})`;
        const s = 3 + t * 7;
        ctx.fillRect(Math.cos(ang) * r - s / 2, Math.sin(ang) * r - s / 2, s, s);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Procedural reflection environment (dark cyber room) for brushed gunmetal
// ---------------------------------------------------------------------------

let _envTexture = null;
const _envPending = new Set();

function applyEnv(mat, intensity) {
  mat.envMapIntensity = intensity;
  if (_envTexture) {
    mat.envMap = _envTexture;
  } else {
    _envPending.add(mat);
  }
}

/**
 * Builds a tiny procedural PMREM environment once (dark room, cool skylight, neon strips)
 * so gunmetal & carbon tiers get believable reflections without any texture files.
 */
export function initRigEnvironment(renderer) {
  if (_envTexture || !renderer) return _envTexture;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const trash = [];

  const add = (w, h, d, x, y, z, color, side = THREE.FrontSide) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.MeshBasicMaterial({ color, side });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    envScene.add(mesh);
    trash.push(g, m);
  };

  add(24, 12, 24, 0, 0, 0, new THREE.Color(0x0b111c), THREE.BackSide);
  add(9, 0.2, 9, 0, 5.8, 0, new THREE.Color(0xc4d8ff).multiplyScalar(2.4));
  add(23.6, 0.3, 0.3, 0, 1.6, -11.8, new THREE.Color(0x00e5ff).multiplyScalar(1.8));
  add(23.6, 0.3, 0.3, 0, 1.6, 11.8, new THREE.Color(0x3b7dff).multiplyScalar(1.4));
  add(0.3, 0.3, 23.6, -11.8, 2.4, 0, new THREE.Color(0xff8a3d).multiplyScalar(1.2));
  add(0.3, 0.3, 23.6, 11.8, 2.4, 0, new THREE.Color(0xb44dff).multiplyScalar(1.2));
  add(24, 0.2, 24, 0, -5.9, 0, new THREE.Color(0x06080d));

  _envTexture = pmrem.fromScene(envScene, 0.035).texture;
  pmrem.dispose();
  for (const t of trash) t.dispose();

  for (const mat of _envPending) {
    mat.envMap = _envTexture;
    mat.needsUpdate = true;
  }
  _envPending.clear();
  return _envTexture;
}

// ---------------------------------------------------------------------------
// Material tier factories
// ---------------------------------------------------------------------------

export function createCarbonMaterial(hex = 0x1d2431) {
  const m = new THREE.MeshStandardMaterial({ color: hex, ...MATERIAL_TIERS.CARBON });
  applyEnv(m, 0.35);
  return m;
}

export function createGunmetalMaterial(hex = 0x7a869c) {
  const m = new THREE.MeshStandardMaterial({ color: hex, ...MATERIAL_TIERS.GUNMETAL });
  applyEnv(m, 1.0);
  return m;
}

export function createCoreMaterial(hex = '#00f2ff', intensity = MATERIAL_TIERS.CORE.emissiveIntensity) {
  const c = new THREE.Color(hex);
  const m = new THREE.MeshStandardMaterial({
    color: c,
    emissive: c,
    emissiveIntensity: intensity,
    roughness: MATERIAL_TIERS.CORE.roughness,
    metalness: MATERIAL_TIERS.CORE.metalness,
  });
  m.userData.baseEmissive = intensity;
  return m;
}

export function createTrimMaterial(hex = 0xffb800, intensity = 0.85, emissiveHex = null) {
  const m = new THREE.MeshStandardMaterial({
    color: hex,
    emissive: new THREE.Color(emissiveHex ?? hex),
    emissiveIntensity: intensity,
    roughness: 0.3,
    metalness: 0.75,
  });
  applyEnv(m, 0.8);
  m.userData.baseEmissive = intensity;
  return m;
}

export function createHoloMaterial(hex = '#00f2ff', opacity = 0.5) {
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  m.userData.baseOpacity = opacity;
  return m;
}

/**
 * Standard 4-tier rig palette: { carbon, gunmetal, trim, core }.
 */
export function createRigMaterials({
  accentHex = '#00f2ff',
  carbonHex = 0x1d2431,
  gunmetalHex = 0x7a869c,
  trimHex = 0xffb800,
  trimEmissiveHex = 0xff8f00,
  coreIntensity = 1.85,
  trimIntensity = 0.85,
} = {}) {
  return {
    carbon: createCarbonMaterial(carbonHex),
    gunmetal: createGunmetalMaterial(gunmetalHex),
    trim: createTrimMaterial(trimHex, trimIntensity, trimEmissiveHex),
    core: createCoreMaterial(accentHex, coreIntensity),
  };
}

/**
 * First-person weapon palette (element-tinted core is shared across all 3 weapon rigs).
 */
export function createViewmodelMaterials() {
  const glove = new THREE.MeshStandardMaterial({ color: 0x171b24, ...MATERIAL_TIERS.CARBON });
  applyEnv(glove, 0.25);
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a17c, roughness: 0.75, metalness: 0.05 });
  return {
    carbon: createCarbonMaterial(0x1c222e),
    gunmetal: createGunmetalMaterial(0x8996ad),
    trim: createTrimMaterial(0xc9933b, 0.18, 0xc9933b),
    glove,
    skin,
    core: createCoreMaterial('#00f2ff', 0.9),
    sight: createCoreMaterial('#ffaa00', 0.92),
    holo: createHoloMaterial('#7ff6ff', 0.2),
  };
}

// ---------------------------------------------------------------------------
// Rig construction helpers
// ---------------------------------------------------------------------------

function makeRig(kind, mats = null) {
  const root = new THREE.Group();
  root.name = `rig:${kind}`;
  return {
    kind,
    root,
    pivots: {},
    parts: [],
    specs: [],
    mats,
    meta: { coreMats: [] },
    anim: {
      t: 0,
      seed: Math.random() * TAU,
      phase: Math.random() * TAU,
      walk: 0,
      kick: 0,
      jolt: 0,
      tele: 0,
      slam: 0,
      bank: 0,
      heat: 0,
      active: 0,
      spin: 0,
      extra: {},
    },
    motes: [],
    ownedGeometries: [],
    ownedMaterials: [],
    blockCount: 0,
  };
}

function piv(rig, parent, name, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  rig.pivots[name] = g;
  g.userData.restPos = g.position.clone();
  g.userData.restRot = g.rotation.clone();
  return g;
}

function setRest(p) {
  p.userData.restPos = p.position.clone();
  p.userData.restRot = p.rotation.clone();
}

/**
 * Adds one voxel sub-block. Options: weak (crit weakpoint), noHit (decor, not a hit target),
 * noFlash (skip white hit-flash), shadow (force castShadow), keep (never merged), rx/ry/rz.
 */
function part(rig, parent, w, h, d, x, y, z, mat, o = {}) {
  const mesh = new THREE.Mesh(boxGeom(w, h, d), mat);
  mesh.position.set(x, y, z);
  if (o.rx || o.ry || o.rz) mesh.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  const big = Math.max(w, h, d) >= (rig.meta.shadowMin ?? 0.12);
  mesh.castShadow = o.shadow ?? (rig.meta.noShadows ? false : big);
  mesh.receiveShadow = rig.meta.noShadows ? false : true;
  mesh.userData.rigPart = true;
  mesh.userData.isWeakpoint = Boolean(o.weak);
  mesh.userData.noHit = Boolean(o.noHit);
  mesh.userData.noFlash = Boolean(o.noFlash);
  mesh.userData.keep = Boolean(o.keep);
  mesh.userData.size = [w, h, d];
  parent.add(mesh);
  rig.parts.push(mesh);
  return mesh;
}

function meshPart(rig, parent, geom, x, y, z, mat, o = {}) {
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  if (o.rx || o.ry || o.rz) mesh.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  mesh.castShadow = o.shadow ?? !rig.meta.noShadows;
  mesh.receiveShadow = !rig.meta.noShadows;
  mesh.userData.rigPart = true;
  mesh.userData.isWeakpoint = Boolean(o.weak);
  mesh.userData.noHit = Boolean(o.noHit);
  mesh.userData.noFlash = Boolean(o.noFlash);
  mesh.userData.keep = true;
  mesh.userData.size = o.size || [0.4, 0.4, 0.4];
  parent.add(mesh);
  rig.parts.push(mesh);
  return mesh;
}

/**
 * Ring of voxel segments lying in the local XY plane (portal frames, halos).
 */
function voxelRing(rig, parent, radius, thick, depth, segs, matA, matB = null, o = {}) {
  for (let i = 0; i < segs; i++) {
    const ang = (i / segs) * TAU;
    const segLen = ((TAU * radius) / segs) * (o.fill ?? 0.9);
    const mat = matB && i % 2 === 1 ? matB : matA;
    part(rig, parent, segLen, thick, depth, Math.cos(ang) * radius, Math.sin(ang) * radius, 0, mat, {
      rz: ang + Math.PI * 0.5,
      noHit: o.noHit,
      shadow: o.shadow ?? false,
    });
  }
}

/**
 * Records shatter specs, then merges static sub-blocks that share a pivot & material
 * into a single mesh to keep draw calls low (hit-flash / weakpoints still per-merged-mesh).
 */
function finalizeRig(rig, { merge = true } = {}) {
  rig.root.updateMatrixWorld(true);
  for (const m of rig.parts) {
    m.updateMatrix();
    rig.specs.push({ parent: m.parent, matrix: m.matrix.clone(), size: m.userData.size, mat: m.material });
  }
  rig.blockCount = rig.parts.length;
  if (!merge) return rig;

  const groups = new Map();
  for (const m of rig.parts) {
    if (m.userData.keep || m.geometry.type !== 'BoxGeometry') continue;
    const u = m.userData;
    const key = `${m.parent.uuid}|${m.material.uuid}|${u.isWeakpoint}|${u.noHit}|${u.noFlash}|${m.receiveShadow}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }

  const merged = new Set();
  const created = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const geoms = members.map((m) => {
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrix);
      return g;
    });
    const mergedGeom = mergeGeometries(geoms, false);
    for (const g of geoms) g.dispose();
    if (!mergedGeom) continue;
    const first = members[0];
    const mesh = new THREE.Mesh(mergedGeom, first.material);
    mesh.castShadow = members.some((m) => m.castShadow);
    mesh.receiveShadow = first.receiveShadow;
    mesh.userData = { ...first.userData, size: null, merged: members.length };
    first.parent.add(mesh);
    for (const m of members) {
      m.parent.remove(m);
      merged.add(m);
    }
    rig.ownedGeometries.push(mergedGeom);
    created.push(mesh);
  }
  rig.parts = rig.parts.filter((m) => !merged.has(m)).concat(created);
  return rig;
}

function addMotes(rig, parent, { count = 16, radius = 0.4, height = 3, colorHex = '#ffffff', size = 0.07, speed = 0.9, baseY = 0, opacity = 0.9 }) {
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const r = Math.sqrt(Math.random()) * radius;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = baseY + Math.random() * height;
    pos[i * 3 + 2] = Math.sin(a) * r;
    speeds[i] = speed * (0.55 + Math.random() * 0.9);
  }
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, baseY + height * 0.5, 0), height * 0.5 + radius);
  const mat = new THREE.PointsMaterial({
    color: new THREE.Color(colorHex),
    map: getSoftDotTexture(),
    size,
    sizeAttenuation: true,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  mat.userData.baseOpacity = opacity;
  const points = new THREE.Points(geom, mat);
  parent.add(points);
  rig.ownedGeometries.push(geom);
  rig.ownedMaterials.push(mat);
  rig.motes.push({ points, pos, speeds, count, radius, height, baseY });
  return points;
}

function updateMotes(rig, dt, speedMult = 1) {
  for (const m of rig.motes) {
    const { pos, speeds, count, radius, height, baseY } = m;
    for (let i = 0; i < count; i++) {
      pos[i * 3 + 1] += speeds[i] * dt * speedMult;
      if (pos[i * 3 + 1] > baseY + height) {
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * radius;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = baseY;
        pos[i * 3 + 2] = Math.sin(a) * r;
      }
    }
    m.points.geometry.attributes.position.needsUpdate = true;
  }
}

/**
 * Soft dark ground contact blob + thin accent ring for hovering units & bosses.
 */
export function createContactShadow(radius = 0.8, accentHex = null, opacity = 0.55) {
  const group = new THREE.Group();
  group.name = 'contactShadow';
  const plane = cachedGeom('contactPlane', () => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI * 0.5);
    return g;
  });

  const blobMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    alphaMap: getRadialFadeTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  blobMat.userData.baseOpacity = opacity;
  const blob = new THREE.Mesh(plane, blobMat);
  blob.scale.set(radius * 2.2, 1, radius * 2.2);
  blob.renderOrder = 1;
  group.add(blob);

  const materials = [blobMat];
  let ring = null;
  if (accentHex) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentHex),
      alphaMap: getRingFadeTexture(),
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    ringMat.userData.baseOpacity = 0.32;
    ring = new THREE.Mesh(plane, ringMat);
    ring.scale.set(radius * 2.5, 1, radius * 2.5);
    ring.position.y = 0.004;
    ring.renderOrder = 2;
    group.add(ring);
    materials.push(ringMat);
  }

  group.position.y = 0.025;
  group.userData.blob = blob;
  group.userData.ring = ring;
  group.userData.materials = materials;
  group.userData.radius = radius;
  return group;
}

function attachContact(rig, radius, accentHex, opacity = 0.55) {
  const c = createContactShadow(radius, accentHex, opacity);
  rig.root.add(c);
  rig.ownedMaterials.push(...c.userData.materials);
  rig.meta.contact = c;
  return c;
}

// ---------------------------------------------------------------------------
// ENEMY RIGS
// ---------------------------------------------------------------------------

function buildHoverDrone(rig, m, opts) {
  const hull = piv(rig, rig.root, 'hull', 0, 1.65, 0);
  part(rig, hull, 0.5, 0.36, 0.56, 0, 0, 0, m.carbon);
  part(rig, hull, 0.42, 0.1, 0.44, 0, 0.22, -0.02, m.gunmetal);
  part(rig, hull, 0.08, 0.12, 0.34, 0, 0.32, -0.06, m.gunmetal);
  part(rig, hull, 0.38, 0.08, 0.46, 0, -0.21, 0, m.gunmetal);
  part(rig, hull, 0.46, 0.2, 0.12, 0, 0.02, 0.31, m.carbon);
  part(rig, hull, 0.5, 0.04, 0.12, 0, 0.14, 0.3, m.gunmetal);
  part(rig, hull, 0.34, 0.07, 0.05, 0, 0.05, 0.38, m.core, { weak: true });
  part(rig, hull, 0.12, 0.12, 0.06, 0, -0.06, 0.37, m.core, { weak: true });
  part(rig, hull, 0.3, 0.2, 0.12, 0, 0, -0.33, m.gunmetal);
  part(rig, hull, 0.22, 0.12, 0.04, 0, 0, -0.4, m.core, { noHit: true });
  part(rig, hull, 0.03, 0.22, 0.03, 0.12, 0.36, -0.18, m.carbon, { noHit: true });

  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    part(rig, hull, 0.06, 0.26, 0.42, side * 0.28, 0, 0, m.gunmetal);
    part(rig, hull, 0.02, 0.05, 0.3, side * 0.315, 0, 0, m.core, { noHit: true });
    part(rig, hull, 0.08, 0.08, 0.34, side * 0.13, -0.24, 0.22, m.gunmetal);
    part(rig, hull, 0.06, 0.06, 0.05, side * 0.13, -0.24, 0.41, m.core, { noHit: true });

    const wing = piv(rig, hull, `wing${s}`, side * 0.31, 0.06, -0.02);
    part(rig, wing, 0.24, 0.06, 0.14, side * 0.12, 0, 0, m.gunmetal);
    part(rig, wing, 0.22, 0.03, 0.26, side * 0.1, 0.05, -0.04, m.carbon);

    const pod = piv(rig, wing, `pod${s}`, side * 0.27, 0.02, 0);
    part(rig, pod, 0.3, 0.14, 0.32, 0, 0, 0, m.gunmetal);
    part(rig, pod, 0.34, 0.04, 0.36, 0, 0.06, 0, m.carbon);
    part(rig, pod, 0.2, 0.04, 0.2, 0, -0.09, 0, m.core, { noHit: true });
    part(rig, pod, 0.08, 0.06, 0.08, 0, 0.11, 0, m.gunmetal);

    const rotor = piv(rig, pod, `rotor${s}`, 0, 0.15, 0);
    part(rig, rotor, 0.56, 0.03, 0.08, 0, 0, 0, m.core);
    part(rig, rotor, 0.08, 0.03, 0.56, 0, 0, 0, m.carbon);
  }

  rig.meta.coreMats.push(m.core);
  rig.meta.hoverBaseY = 1.65;
  attachContact(rig, 0.75, opts.accentHex, 0.6);
}

function buildAegisOrb(rig, m) {
  const spinner = piv(rig, rig.root, 'crystal', 0, 0, 0);
  const octa = cachedGeom('octa0.44', () => new THREE.OctahedronGeometry(0.44, 0));
  rig.meta.crystalMesh = meshPart(rig, spinner, octa, 0, 0, 0, m.core, { weak: true, size: [0.62, 0.88, 0.62] });

  for (const yOff of [-0.46, 0.46]) {
    part(rig, rig.root, 0.56, 0.12, 0.56, 0, yOff, 0, m.carbon);
    part(rig, rig.root, 0.36, 0.06, 0.36, 0, yOff + Math.sign(yOff) * 0.08, 0, m.gunmetal);
    part(rig, rig.root, 0.12, 0.1, 0.12, 0, yOff + Math.sign(yOff) * 0.15, 0, m.core, { noHit: true });
  }
  const shell = piv(rig, rig.root, 'shell', 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const px = Math.cos(a) * 0.4;
    const pz = Math.sin(a) * 0.4;
    part(rig, shell, 0.08, 0.62, 0.22, px, 0, pz, m.gunmetal, { ry: -a });
    part(rig, shell, 0.04, 0.4, 0.05, Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45, m.trim, { ry: -a, noHit: true });
    part(rig, shell, 0.1, 0.06, 0.26, px * 0.92, 0.33, pz * 0.92, m.carbon, { ry: -a });
    part(rig, shell, 0.1, 0.06, 0.26, px * 0.92, -0.33, pz * 0.92, m.carbon, { ry: -a });
  }
  const orbit = piv(rig, rig.root, 'orbit', 0, 0, 0);
  orbit.rotation.x = Math.PI * 0.5;
  setRest(orbit);
  voxelRing(rig, orbit, 0.68, 0.05, 0.05, 10, m.core, m.gunmetal, { noHit: true, fill: 0.55 });
  rig.meta.coreMats.push(m.core);
}

function buildStalkerHound(rig, m) {
  const body = piv(rig, rig.root, 'body', 0, 0.66, 0);
  part(rig, body, 0.5, 0.38, 0.9, 0, 0, 0, m.carbon);
  part(rig, body, 0.56, 0.3, 0.34, 0, 0.02, 0.3, m.gunmetal);
  part(rig, body, 0.54, 0.28, 0.3, 0, 0.02, -0.32, m.gunmetal);
  for (const z of [0.25, 0, -0.25]) {
    part(rig, body, 0.36, 0.08, 0.2, 0, 0.23, z, m.gunmetal);
    part(rig, body, 0.06, 0.14, 0.08, 0, 0.33, z, m.carbon, { noHit: true });
  }
  part(rig, body, 0.1, 0.06, 0.8, 0, 0.28, -0.02, m.core);
  part(rig, body, 0.26, 0.04, 0.4, 0, -0.2, 0, m.core, { noHit: true });
  for (const side of [-1, 1]) {
    part(rig, body, 0.04, 0.16, 0.5, side * 0.27, 0, 0, m.gunmetal);
  }

  const neck = piv(rig, body, 'neck', 0, 0.12, 0.45);
  part(rig, neck, 0.26, 0.2, 0.18, 0, -0.02, 0, m.gunmetal);
  const head = piv(rig, neck, 'head', 0, 0.04, 0.21);
  part(rig, head, 0.4, 0.32, 0.42, 0, 0, 0, m.carbon, { weak: true });
  part(rig, head, 0.3, 0.16, 0.3, 0, -0.04, 0.3, m.gunmetal, { weak: true });
  part(rig, head, 0.36, 0.07, 0.1, 0, 0.08, 0.2, m.core, { weak: true });
  for (const side of [-1, 1]) {
    part(rig, head, 0.07, 0.16, 0.1, side * 0.14, 0.22, -0.08, m.gunmetal, { noHit: true, rz: side * -0.2 });
  }
  const jaw = piv(rig, head, 'jaw', 0, -0.12, 0.1);
  part(rig, jaw, 0.28, 0.08, 0.3, 0, -0.04, 0.14, m.carbon, { weak: true });
  part(rig, jaw, 0.22, 0.03, 0.04, 0, 0.01, 0.27, m.core, { noHit: true });

  const tail = piv(rig, body, 'tail', 0, 0.12, -0.45);
  tail.rotation.x = 0.4;
  setRest(tail);
  part(rig, tail, 0.1, 0.1, 0.3, 0, 0, -0.14, m.gunmetal);
  const tailTip = piv(rig, tail, 'tailTip', 0, 0, -0.28);
  part(rig, tailTip, 0.08, 0.08, 0.26, 0, 0, -0.12, m.carbon);
  part(rig, tailTip, 0.05, 0.05, 0.06, 0, 0, -0.27, m.core, { noHit: true });

  const legDefs = [
    ['FL', -0.27, 0.36],
    ['FR', 0.27, 0.36],
    ['BL', -0.27, -0.36],
    ['BR', 0.27, -0.36],
  ];
  for (const [n, lx, lz] of legDefs) {
    const hip = piv(rig, body, `hip${n}`, lx, -0.06, lz);
    part(rig, hip, 0.16, 0.32, 0.2, 0, -0.15, 0, m.gunmetal);
    part(rig, hip, 0.2, 0.1, 0.24, Math.sign(lx) * 0.01, 0.0, 0, m.carbon);
    const knee = piv(rig, hip, `knee${n}`, 0, -0.3, 0);
    part(rig, knee, 0.12, 0.3, 0.14, 0, -0.14, 0, m.carbon);
    part(rig, knee, 0.18, 0.08, 0.24, 0, -0.29, 0.04, m.gunmetal);
  }

  rig.meta.coreMats.push(m.core);
}

function buildLaserTurret(rig, m) {
  part(rig, rig.root, 1.15, 0.2, 1.15, 0, 0.1, 0, m.carbon);
  part(rig, rig.root, 1.0, 0.06, 1.0, 0, 0.23, 0, m.gunmetal);
  for (const [cx, cz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
    part(rig, rig.root, 0.3, 0.16, 0.3, cx, 0.08, cz, m.gunmetal);
    part(rig, rig.root, 0.08, 0.04, 0.08, cx, 0.18, cz, m.core, { noHit: true });
  }
  for (const side of [-1, 1]) {
    part(rig, rig.root, 0.06, 0.04, 0.9, side * 0.58, 0.12, 0, m.core, { noHit: true });
  }
  part(rig, rig.root, 0.66, 0.7, 0.66, 0, 0.58, 0, m.carbon);
  part(rig, rig.root, 0.74, 0.08, 0.74, 0, 0.4, 0, m.gunmetal);
  part(rig, rig.root, 0.74, 0.08, 0.74, 0, 0.78, 0, m.gunmetal);
  for (const side of [-1, 1]) {
    part(rig, rig.root, 0.03, 0.2, 0.1, side * 0.34, 0.58, 0.18, m.core, { noHit: true });
    part(rig, rig.root, 0.03, 0.2, 0.1, side * 0.34, 0.58, -0.18, m.core, { noHit: true });
  }

  const yaw = piv(rig, rig.root, 'yaw', 0, 0.95, 0);
  part(rig, yaw, 0.86, 0.1, 0.86, 0, 0, 0, m.gunmetal);
  for (const side of [-1, 1]) {
    part(rig, yaw, 0.12, 0.42, 0.3, side * 0.42, 0.24, 0, m.gunmetal);
  }

  const gimbal = piv(rig, rig.root, 'gimbal', 0, 1.38, 0);
  part(rig, gimbal, 0.74, 0.56, 0.78, 0, 0, 0, m.carbon);
  for (const side of [-1, 1]) {
    part(rig, gimbal, 0.12, 0.5, 0.6, side * 0.43, 0, 0.02, m.gunmetal);
    part(rig, gimbal, 0.03, 0.08, 0.4, side * 0.5, 0.12, 0.02, m.core, { noHit: true });
  }
  part(rig, gimbal, 0.6, 0.1, 0.66, 0, 0.32, 0, m.gunmetal);
  part(rig, gimbal, 0.3, 0.3, 0.1, 0, 0.06, 0.42, m.core, { weak: true });
  part(rig, gimbal, 0.42, 0.08, 0.16, 0, 0.26, 0.42, m.gunmetal);
  part(rig, gimbal, 0.5, 0.3, 0.2, 0, 0.02, -0.46, m.gunmetal);
  part(rig, gimbal, 0.32, 0.12, 0.04, 0, 0.02, -0.57, m.core, { noHit: true });
  part(rig, gimbal, 0.03, 0.3, 0.03, 0.3, 0.42, -0.2, m.carbon, { noHit: true });

  const barrel = piv(rig, gimbal, 'barrel', 0, -0.1, 0.4);
  part(rig, barrel, 0.2, 0.2, 0.5, 0, 0, 0.2, m.gunmetal);
  for (const z of [0.1, 0.22, 0.34]) {
    part(rig, barrel, 0.28, 0.28, 0.04, 0, 0, z, m.carbon);
  }
  part(rig, barrel, 0.1, 0.1, 0.08, 0, 0, 0.48, m.core, { noHit: true });

  rig.meta.coreMats.push(m.core);
}

function buildHeavyGolem(rig, m) {
  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    const hip = piv(rig, rig.root, `hip${s}`, side * 0.42, 1.05, 0);
    part(rig, hip, 0.44, 0.5, 0.5, 0, -0.25, 0, m.gunmetal);
    part(rig, hip, 0.48, 0.08, 0.54, 0, -0.06, 0, m.trim);
    const knee = piv(rig, hip, `knee${s}`, 0, -0.5, 0);
    part(rig, knee, 0.5, 0.2, 0.56, 0, 0, 0.06, m.carbon);
    part(rig, knee, 0.4, 0.42, 0.46, 0, -0.24, 0, m.carbon);
    part(rig, knee, 0.2, 0.16, 0.06, 0, -0.18, 0.25, m.core, { noHit: true });
    part(rig, knee, 0.54, 0.18, 0.7, 0, -0.46, 0.08, m.gunmetal);
  }

  const torso = piv(rig, rig.root, 'torso', 0, 1.16, 0);
  part(rig, torso, 1.0, 0.3, 0.62, 0, 0, 0, m.gunmetal);
  part(rig, torso, 0.8, 0.25, 0.55, 0, 0.25, 0, m.carbon);
  part(rig, torso, 1.4, 0.95, 0.86, 0, 0.7, 0, m.carbon);
  for (const side of [-1, 1]) {
    part(rig, torso, 0.42, 0.5, 0.1, side * 0.46, 0.74, 0.46, m.gunmetal);
    part(rig, torso, 0.06, 0.6, 0.6, side * 0.72, 0.7, 0, m.gunmetal);
  }
  part(rig, torso, 0.52, 0.48, 0.08, 0, 0.72, 0.44, m.gunmetal);
  part(rig, torso, 0.44, 0.4, 0.12, 0, 0.72, 0.47, m.core, { weak: true });
  part(rig, torso, 0.9, 0.7, 0.4, 0, 0.8, -0.6, m.carbon);
  for (const side of [-1, 1]) {
    part(rig, torso, 0.16, 0.4, 0.16, side * 0.3, 1.32, -0.6, m.gunmetal);
    part(rig, torso, 0.12, 0.06, 0.12, side * 0.3, 1.55, -0.6, m.core, { noHit: true });
  }

  const head = piv(rig, torso, 'head', 0, 1.42, 0.04);
  part(rig, head, 0.64, 0.48, 0.58, 0, 0, 0, m.carbon, { weak: true });
  part(rig, head, 0.5, 0.12, 0.08, 0, 0.04, 0.3, m.core, { weak: true });
  part(rig, head, 0.5, 0.14, 0.2, 0, -0.2, 0.22, m.gunmetal, { weak: true });
  part(rig, head, 0.12, 0.14, 0.5, 0, 0.3, 0, m.gunmetal, { noHit: true });

  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    part(rig, torso, 0.56, 0.5, 0.76, side * 0.98, 1.0, 0, m.gunmetal);
    part(rig, torso, 0.58, 0.08, 0.8, side * 0.98, 1.29, 0, m.trim);

    const arm = piv(rig, torso, `arm${s}`, side * 0.98, 0.9, 0);
    part(rig, arm, 0.34, 0.5, 0.38, 0, -0.3, 0, m.carbon);
    const elbow = piv(rig, arm, `elbow${s}`, 0, -0.55, 0);
    if (side < 0) {
      part(rig, elbow, 0.42, 0.5, 0.46, 0, -0.15, 0.1, m.gunmetal);
      part(rig, elbow, 0.36, 0.3, 0.36, 0, -0.45, 0.12, m.carbon);
      part(rig, elbow, 0.38, 0.06, 0.06, 0, -0.06, 0.34, m.core, { noHit: true });
    } else {
      part(rig, elbow, 0.42, 0.48, 0.9, 0, -0.05, 0.38, m.gunmetal);
      part(rig, elbow, 0.2, 0.2, 0.4, 0, -0.05, 0.95, m.carbon);
      for (const z of [0.12, 0.3, 0.48]) {
        part(rig, elbow, 0.5, 0.06, 0.08, 0, 0.21, z, m.carbon);
      }
      part(rig, elbow, 0.06, 0.08, 0.6, 0.22, -0.05, 0.38, m.core, { noHit: true });
      part(rig, elbow, 0.16, 0.16, 0.06, 0, -0.05, 1.16, m.core, { noHit: true });
    }
  }

  rig.meta.coreMats.push(m.core);
}

function buildSectorBoss(rig, m, opts) {
  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    const hip = piv(rig, rig.root, `hip${s}`, side * 0.66, 1.45, 0);
    part(rig, hip, 0.62, 0.72, 0.72, 0, -0.35, 0, m.gunmetal);
    part(rig, hip, 0.7, 0.14, 0.78, 0, -0.5, 0.02, m.trim);
    const knee = piv(rig, hip, `knee${s}`, 0, -0.72, 0);
    part(rig, knee, 0.5, 0.25, 0.2, 0, 0.02, 0.4, m.trim);
    part(rig, knee, 0.58, 0.55, 0.66, 0, -0.3, 0, m.carbon);
    part(rig, knee, 0.86, 0.24, 1.0, 0, -0.6, 0.1, m.gunmetal);
    for (const tx of [-0.22, 0.22]) {
      part(rig, knee, 0.18, 0.12, 0.3, tx, -0.66, 0.66, m.carbon);
    }
    part(rig, knee, 0.24, 0.06, 0.04, 0, -0.2, 0.34, m.core, { noHit: true });
  }

  const torso = piv(rig, rig.root, 'torso', 0, 1.62, 0);
  part(rig, torso, 1.58, 0.44, 0.98, 0, 0, 0, m.gunmetal);
  part(rig, torso, 1.3, 0.4, 0.9, 0, 0.38, 0, m.carbon);
  part(rig, torso, 2.2, 1.3, 1.3, 0, 1.05, 0, m.carbon);
  part(rig, torso, 2.3, 0.16, 1.38, 0, 1.66, 0, m.trim);
  part(rig, torso, 0.74, 0.72, 0.2, 0, 1.0, 0.62, m.core, { weak: true });
  part(rig, torso, 0.94, 0.12, 0.16, 0, 1.42, 0.62, m.gunmetal);
  part(rig, torso, 0.94, 0.12, 0.16, 0, 0.58, 0.62, m.gunmetal);
  for (const side of [-1, 1]) {
    part(rig, torso, 0.12, 0.84, 0.16, side * 0.47, 1.0, 0.62, m.gunmetal);
    part(rig, torso, 0.18, 0.9, 0.12, side * 0.72, 1.0, 0.66, m.gunmetal);
    part(rig, torso, 0.18, 0.9, 0.12, side * 0.95, 1.0, 0.6, m.gunmetal);
  }
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.42;
    part(rig, torso, 0.12, 0.9, 0.6, x, 1.25, -0.88, m.carbon);
    part(rig, torso, 0.04, 0.7, 0.06, x, 1.25, -1.19, m.core, { noHit: true });
  }

  for (const side of [-1, 1]) {
    part(rig, torso, 0.85, 0.84, 1.18, side * 1.52, 1.5, 0, m.gunmetal);
    part(rig, torso, 0.92, 0.18, 1.24, side * 1.52, 1.96, 0, m.trim);
    part(rig, torso, 0.24, 0.56, 0.28, side * 1.72, 2.28, -0.1, m.core);
    part(rig, torso, 0.9, 0.1, 0.1, side * 1.52, 1.2, 0.6, m.core, { noHit: true });
  }

  const head = piv(rig, torso, 'head', 0, 2.14, 0.06);
  part(rig, head, 0.96, 0.74, 0.88, 0, 0, 0, m.carbon, { weak: true });
  part(rig, head, 0.76, 0.18, 0.1, 0, 0.04, 0.45, m.core, { weak: true });
  part(rig, head, 0.7, 0.2, 0.2, 0, -0.26, 0.4, m.gunmetal, { weak: true });
  part(rig, head, 1.06, 0.16, 0.92, 0, 0.42, 0, m.trim, { weak: true });
  if (opts.variant === 1) {
    for (const side of [-1, 1]) {
      part(rig, head, 0.14, 0.5, 0.14, side * 0.46, 0.6, -0.1, m.gunmetal, { rz: side * -0.45, noHit: true });
      part(rig, head, 0.1, 0.24, 0.1, side * 0.62, 0.9, -0.1, m.core, { rz: side * -0.7, noHit: true });
    }
  } else {
    for (const x of [-0.32, 0, 0.32]) {
      part(rig, head, 0.12, x === 0 ? 0.42 : 0.28, 0.12, x, 0.62, 0, m.core, { noHit: true });
    }
  }

  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    const arm = piv(rig, torso, `arm${s}`, side * 1.55, 1.23, 0.15);
    part(rig, arm, 0.6, 0.7, 0.6, 0, -0.2, 0, m.gunmetal);
    part(rig, arm, 0.58, 0.6, 1.2, 0, -0.45, 0.45, m.carbon);
    part(rig, arm, 0.66, 0.2, 0.9, 0, -0.1, 0.5, m.gunmetal);
    for (const bx of [-0.13, 0.13]) {
      part(rig, arm, 0.16, 0.16, 0.5, bx, -0.5, 1.2, m.gunmetal);
    }
    part(rig, arm, 0.34, 0.34, 0.1, 0, -0.45, 1.42, m.core);
    for (const z of [0.2, 0.4, 0.6]) {
      part(rig, arm, 0.7, 0.06, 0.08, 0, -0.78, z, m.carbon);
    }
    part(rig, arm, 0.06, 0.1, 0.9, side * 0.3, -0.45, 0.45, m.core, { noHit: true });

    const wing = piv(rig, torso, `wing${s}`, side * 0.72, 1.55, -0.72);
    wing.rotation.z = side * -0.35;
    setRest(wing);
    part(rig, wing, 0.14, 1.2, 0.5, side * 0.1, 0.5, 0, m.gunmetal);
    part(rig, wing, 0.1, 0.9, 0.36, side * 0.28, 0.35, -0.05, m.carbon);
    part(rig, wing, 0.04, 1.0, 0.06, side * 0.18, 0.5, 0.26, m.core, { noHit: true });
    part(rig, wing, 0.3, 0.2, 0.3, side * 0.12, -0.12, -0.05, m.gunmetal);
    part(rig, wing, 0.2, 0.06, 0.2, side * 0.12, -0.25, -0.05, m.core, { noHit: true });
  }

  rig.meta.coreMats.push(m.core);
  attachContact(rig, 2.0, opts.accentHex, 0.62);
}

function buildPhaseBlinker(rig, m) {
  const hips = piv(rig, rig.root, 'hips', 0, 1.0, 0);
  part(rig, hips, 0.36, 0.16, 0.26, 0, 0, 0, m.gunmetal);
  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    const hip = piv(rig, hips, `hip${s}`, side * 0.14, -0.04, 0);
    part(rig, hip, 0.12, 0.46, 0.14, 0, -0.22, 0, m.carbon);
    part(rig, hip, 0.14, 0.12, 0.16, 0, -0.02, 0, m.gunmetal);
    const knee = piv(rig, hip, `knee${s}`, 0, -0.46, 0);
    part(rig, knee, 0.1, 0.44, 0.12, 0, -0.22, -0.02, m.gunmetal);
    part(rig, knee, 0.06, 0.2, 0.04, 0, -0.2, 0.06, m.core, { noHit: true });
    part(rig, knee, 0.14, 0.06, 0.28, 0, -0.47, 0.06, m.carbon);
  }
  const torso = piv(rig, hips, 'torso', 0, 0.1, 0);
  part(rig, torso, 0.26, 0.3, 0.2, 0, 0.15, 0, m.carbon);
  part(rig, torso, 0.46, 0.36, 0.3, 0, 0.46, 0, m.gunmetal);
  part(rig, torso, 0.16, 0.16, 0.06, 0, 0.46, 0.16, m.core, { weak: true });
  part(rig, torso, 0.5, 0.06, 0.32, 0, 0.66, 0, m.trim);
  const fins = piv(rig, torso, 'fins', 0, 0.5, -0.2);
  for (const side of [-1, 1]) {
    part(rig, fins, 0.04, 0.55, 0.2, side * 0.12, 0.12, -0.05, m.core, { rz: side * 0.35, noHit: true });
    part(rig, fins, 0.06, 0.4, 0.12, side * 0.2, 0.0, -0.02, m.carbon, { rz: side * 0.5 });
  }
  const head = piv(rig, torso, 'head', 0, 0.84, 0.02);
  part(rig, head, 0.24, 0.26, 0.26, 0, 0, 0, m.carbon, { weak: true });
  part(rig, head, 0.2, 0.04, 0.04, 0, 0.02, 0.14, m.core, { weak: true });
  for (const side of [-1, 1]) {
    part(rig, head, 0.04, 0.18, 0.04, side * 0.09, 0.2, -0.06, m.gunmetal, { rz: side * -0.3, noHit: true });
  }
  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    const arm = piv(rig, torso, `arm${s}`, side * 0.3, 0.58, 0);
    part(rig, arm, 0.1, 0.32, 0.12, 0, -0.16, 0, m.gunmetal);
    part(rig, arm, 0.14, 0.1, 0.16, 0, 0, 0, m.carbon);
    const elbow = piv(rig, arm, `elbow${s}`, 0, -0.32, 0);
    part(rig, elbow, 0.11, 0.28, 0.13, 0, -0.14, 0, m.carbon);
    part(rig, elbow, 0.08, 0.08, 0.1, 0, -0.28, 0.04, m.gunmetal);
    part(rig, elbow, 0.03, 0.06, 0.6, 0, -0.3, 0.32, m.core);
  }
  rig.meta.coreMats.push(m.core);
}

function buildSlagBombardier(rig, m, opts) {
  const hull = piv(rig, rig.root, 'hull', 0, 1.4, 0);
  part(rig, hull, 1.1, 0.5, 1.0, 0, 0, 0, m.carbon);
  part(rig, hull, 1.2, 0.12, 1.1, 0, -0.28, 0, m.gunmetal);
  part(rig, hull, 0.9, 0.1, 0.8, 0, 0.3, 0, m.gunmetal);
  part(rig, hull, 0.7, 0.2, 0.12, 0, 0.02, 0.52, m.gunmetal);
  part(rig, hull, 0.5, 0.06, 0.04, 0, 0.04, 0.59, m.core, { weak: true });
  part(rig, hull, 0.5, 0.4, 0.5, 0, 0.45, -0.25, m.core, { weak: true });
  for (const [x, z] of [[-0.26, -0.25], [0.26, -0.25], [0, -0.51], [0, 0.01]]) {
    part(rig, hull, x === 0 ? 0.56 : 0.06, 0.44, x === 0 ? 0.06 : 0.56, x, 0.45, z, m.gunmetal);
  }
  for (let i = 0; i < 4; i++) {
    part(rig, hull, 0.08, 0.06, 0.5, -0.45 + i * 0.3, -0.38, 0.2, m.core, { noHit: true });
  }
  const mortar = piv(rig, hull, 'mortar', 0, 0.42, 0.2);
  mortar.rotation.x = -0.7;
  setRest(mortar);
  part(rig, mortar, 0.36, 0.36, 0.8, 0, 0, 0.3, m.gunmetal);
  part(rig, mortar, 0.42, 0.42, 0.1, 0, 0, 0.1, m.trim);
  part(rig, mortar, 0.42, 0.42, 0.1, 0, 0, 0.5, m.trim);
  part(rig, mortar, 0.24, 0.24, 0.06, 0, 0, 0.72, m.core, { noHit: true });
  for (const side of [-1, 1]) {
    const s = side < 0 ? 'L' : 'R';
    part(rig, hull, 0.08, 0.36, 0.86, side * 0.6, 0, 0, m.gunmetal);
    const pod = piv(rig, hull, `pod${s}`, side * 0.82, -0.05, 0);
    part(rig, pod, 0.36, 0.3, 0.5, 0, 0, 0, m.gunmetal);
    part(rig, pod, 0.4, 0.06, 0.56, 0, 0.16, 0, m.carbon);
    part(rig, pod, 0.26, 0.06, 0.36, 0, -0.18, 0, m.core, { noHit: true });
    for (const z of [-0.14, 0, 0.14]) {
      part(rig, pod, 0.42, 0.04, 0.04, 0, 0.08, z, m.carbon, { noHit: true });
    }
  }
  rig.meta.coreMats.push(m.core);
  rig.meta.hoverBaseY = 1.4;
  attachContact(rig, 1.1, opts.accentHex, 0.6);
}

function buildShockSpider(rig, m) {
  const body = piv(rig, rig.root, 'body', 0, 0.55, 0);
  part(rig, body, 0.7, 0.45, 0.75, 0, 0.05, -0.3, m.carbon);
  part(rig, body, 0.5, 0.3, 0.5, 0, 0, 0.22, m.gunmetal);
  part(rig, body, 0.62, 0.08, 0.6, 0, 0.3, -0.3, m.gunmetal);
  part(rig, body, 0.2, 0.3, 0.2, 0, 0.45, -0.3, m.core, { weak: true });
  for (const y of [0.4, 0.52]) {
    part(rig, body, 0.3, 0.04, 0.3, 0, y, -0.3, m.gunmetal);
  }
  part(rig, body, 0.06, 0.06, 0.06, 0, 0.66, -0.3, m.core, { noHit: true });
  const head = piv(rig, body, 'head', 0, 0.02, 0.5);
  part(rig, head, 0.3, 0.2, 0.24, 0, 0, 0, m.carbon, { weak: true });
  for (const [ex, ey] of [[-0.07, 0.04], [0.07, 0.04], [-0.12, -0.03], [0.12, -0.03]]) {
    part(rig, head, 0.05, 0.05, 0.03, ex, ey, 0.13, m.core, { weak: true });
  }
  for (const side of [-1, 1]) {
    const mand = piv(rig, head, side < 0 ? 'mandL' : 'mandR', side * 0.08, -0.08, 0.12);
    part(rig, mand, 0.05, 0.05, 0.16, 0, 0, 0.07, m.gunmetal, { noHit: true });
  }
  const legZ = [0.32, 0.12, -0.12, -0.34];
  let li = 0;
  for (const side of [-1, 1]) {
    for (const z of legZ) {
      const name = `leg${li}`;
      const hip = piv(rig, body, name, side * 0.26, 0, z);
      hip.rotation.z = side * 0.6;
      setRest(hip);
      part(rig, hip, 0.36, 0.08, 0.08, side * 0.18, 0, 0, m.gunmetal);
      const knee = piv(rig, hip, `${name}k`, side * 0.36, 0, 0);
      knee.rotation.z = side * -1.75;
      setRest(knee);
      part(rig, knee, 0.5, 0.06, 0.06, side * 0.25, 0, 0, m.carbon);
      part(rig, knee, 0.06, 0.04, 0.04, side * 0.5, 0, 0, m.core, { noHit: true });
      li += 1;
    }
  }
  rig.meta.coreMats.push(m.core);
}

/**
 * Builds an enemy rig for `type` (any key of RIG_KINDS enemy set).
 * opts: { accentHex, variant, merge }
 */
export function buildEnemyRig(type, mats, opts = {}) {
  const rig = makeRig(type, mats);
  const o = { accentHex: opts.accentHex || '#00f2ff', variant: opts.variant || 0 };
  switch (type) {
    case RIG_KINDS.HOVER_DRONE:
      buildHoverDrone(rig, mats, o);
      break;
    case RIG_KINDS.AEGIS_ORB:
      buildAegisOrb(rig, mats, o);
      break;
    case RIG_KINDS.STALKER_HOUND:
      buildStalkerHound(rig, mats, o);
      break;
    case RIG_KINDS.PHASE_BLINKER:
      buildPhaseBlinker(rig, mats, o);
      break;
    case RIG_KINDS.LASER_TURRET:
      buildLaserTurret(rig, mats, o);
      break;
    case RIG_KINDS.SLAG_BOMBARDIER:
      buildSlagBombardier(rig, mats, o);
      break;
    case RIG_KINDS.SHOCK_SPIDER:
      buildShockSpider(rig, mats, o);
      break;
    case RIG_KINDS.SECTOR_BOSS:
      buildSectorBoss(rig, mats, o);
      break;
    case RIG_KINDS.HEAVY_GOLEM:
    default:
      rig.kind = RIG_KINDS.HEAVY_GOLEM;
      buildHeavyGolem(rig, mats, o);
      break;
  }
  return finalizeRig(rig, { merge: opts.merge !== false });
}

// ---------------------------------------------------------------------------
// FIRST-PERSON WEAPON RIGS
// ---------------------------------------------------------------------------

function buildGloveHand(rig, m, parent) {
  const hand = piv(rig, parent, 'hand', 0, 0, 0);
  const forearm = piv(rig, hand, 'forearm', -0.115, -0.175, -0.03);
  forearm.rotation.set(0.42, 0.28, -0.32);
  setRest(forearm);
  part(rig, forearm, 0.088, 0.086, 0.16, 0, 0, 0.12, m.carbon);
  part(rig, forearm, 0.094, 0.026, 0.12, 0, 0.05, 0.1, m.gunmetal);
  part(rig, forearm, 0.02, 0.01, 0.1, 0, 0.066, 0.1, m.core);
  part(rig, forearm, 0.078, 0.076, 0.11, 0, 0, 0.0, m.skin);
  part(rig, forearm, 0.084, 0.08, 0.095, 0.01, 0.01, -0.09, m.glove);
  part(rig, forearm, 0.088, 0.02, 0.04, 0.01, 0.052, -0.12, m.gunmetal);
  part(rig, hand, 0.032, 0.058, 0.048, -0.064, -0.025, -0.19, m.skin);
  part(rig, hand, 0.075, 0.034, 0.088, -0.015, -0.058, -0.21, m.glove);
  part(rig, hand, 0.034, 0.026, 0.078, 0.032, -0.054, -0.21, m.skin);
  part(rig, hand, 0.016, 0.03, 0.08, 0.052, -0.05, -0.21, m.gunmetal);
  return hand;
}

function buildHoloSight(rig, m, parent, x, y, z, width = 0.066) {
  const sight = piv(rig, parent, 'sight', x, y, z);
  part(rig, sight, width - 0.006, 0.014, 0.07, 0, 0, 0, m.carbon);
  for (const side of [-1, 1]) {
    part(rig, sight, 0.01, 0.05, 0.012, side * (width * 0.5 - 0.005), 0.03, -0.02, m.gunmetal);
  }
  part(rig, sight, width, 0.01, 0.012, 0, 0.056, -0.02, m.gunmetal);
  part(rig, sight, width - 0.02, 0.04, 0.003, 0, 0.032, -0.02, m.holo, { keep: true });
  part(rig, sight, 0.006, 0.006, 0.004, 0, 0.032, -0.023, m.sight, { keep: true });
  part(rig, sight, 0.03, 0.02, 0.02, 0, 0.012, 0.03, m.gunmetal);
  return sight;
}

function buildPulseRifle(rig, m) {
  const body = piv(rig, rig.root, 'body', 0, 0, 0);
  part(rig, body, 0.104, 0.112, 0.26, 0, 0.012, 0.03, m.carbon);
  part(rig, body, 0.088, 0.095, 0.16, 0, -0.008, 0.2, m.carbon);
  part(rig, body, 0.07, 0.12, 0.04, 0, -0.01, 0.29, m.gunmetal);
  part(rig, body, 0.116, 0.052, 0.28, 0, -0.044, 0.02, m.gunmetal);
  part(rig, body, 0.044, 0.024, 0.22, 0, 0.068, 0.03, m.core);
  for (let i = 0; i < 5; i++) {
    part(rig, body, 0.1, 0.018, 0.022, 0, 0.074, -0.07 + i * 0.05, m.gunmetal);
  }
  for (const side of [-1, 1]) {
    for (let g = 0; g < 3; g++) {
      part(rig, body, 0.012, 0.026, 0.02, side * 0.053, 0.016, g * 0.038, m.core);
    }
    part(rig, body, 0.008, 0.04, 0.12, side * 0.057, -0.02, 0.13, m.trim);
  }
  part(rig, body, 0.02, 0.012, 0.07, 0, -0.1, 0.06, m.gunmetal);
  part(rig, body, 0.064, 0.135, 0.076, 0, -0.115, 0.12, m.glove, { rx: 0.22 });
  part(rig, body, 0.068, 0.06, 0.02, 0, -0.1, 0.16, m.gunmetal, { rx: 0.22 });

  buildHoloSight(rig, m, body, 0, 0.088, 0.1);

  const shroud = piv(rig, rig.root, 'shroud', 0, 0, 0);
  part(rig, shroud, 0.108, 0.104, 0.26, 0, 0.01, -0.22, m.gunmetal);
  part(rig, shroud, 0.092, 0.088, 0.16, 0, 0.012, -0.41, m.carbon);
  part(rig, shroud, 0.118, 0.024, 0.045, 0, 0.056, -0.13, m.trim);
  part(rig, shroud, 0.118, 0.024, 0.045, 0, -0.036, -0.28, m.trim);
  for (const side of [-1, 1]) {
    part(rig, shroud, 0.014, 0.038, 0.19, side * 0.054, 0.014, -0.21, m.core);
    for (let r = 0; r < 4; r++) {
      part(rig, shroud, 0.02, 0.052, 0.018, side * 0.055, 0.014, -0.14 - r * 0.046, m.carbon);
    }
  }
  part(rig, shroud, 0.042, 0.042, 0.13, 0, 0.024, -0.52, m.gunmetal);
  part(rig, shroud, 0.06, 0.052, 0.04, 0, 0.024, -0.585, m.carbon);
  part(rig, shroud, 0.064, 0.01, 0.012, 0, 0.024, -0.585, m.core);
  part(rig, shroud, 0.036, 0.032, 0.1, 0, -0.02, -0.5, m.carbon);
  part(rig, shroud, 0.026, 0.032, 0.03, 0, 0.072, -0.43, m.carbon);
  part(rig, shroud, 0.014, 0.018, 0.016, 0, 0.085, -0.43, m.sight);

  const mag = piv(rig, rig.root, 'mag', 0, -0.115, -0.05);
  part(rig, mag, 0.062, 0.135, 0.078, 0, 0, 0, m.carbon);
  part(rig, mag, 0.068, 0.075, 0.024, 0, -0.01, -0.01, m.core);
  part(rig, mag, 0.07, 0.02, 0.086, 0, -0.075, 0, m.gunmetal);

  buildGloveHand(rig, m, rig.root);
  rig.meta.muzzle = new THREE.Vector3(0, 0.024, -0.61);
}

function buildArcScattergun(rig, m) {
  const body = piv(rig, rig.root, 'body', 0, 0, 0);
  part(rig, body, 0.13, 0.12, 0.24, 0, 0.01, 0.04, m.carbon);
  part(rig, body, 0.03, 0.03, 0.16, 0, 0.03, 0.22, m.gunmetal);
  part(rig, body, 0.03, 0.03, 0.16, 0, -0.04, 0.22, m.gunmetal);
  part(rig, body, 0.08, 0.12, 0.04, 0, -0.005, 0.31, m.carbon);
  part(rig, body, 0.14, 0.05, 0.24, 0, -0.05, 0.03, m.gunmetal);
  for (let i = 0; i < 6; i++) {
    part(rig, body, 0.14, 0.03, 0.016, 0, 0.085, -0.05 + i * 0.03, m.gunmetal);
  }
  part(rig, body, 0.06, 0.02, 0.18, 0, 0.074, 0.03, m.core);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      part(rig, body, 0.016, 0.03, 0.02, side * 0.072, -0.012, 0.07 + i * 0.032, m.trim);
    }
    part(rig, body, 0.008, 0.05, 0.1, side * 0.068, 0.025, -0.02, m.core);
  }
  part(rig, body, 0.02, 0.012, 0.07, 0, -0.1, 0.07, m.gunmetal);
  part(rig, body, 0.07, 0.14, 0.08, 0, -0.12, 0.14, m.glove, { rx: 0.24 });
  part(rig, body, 0.074, 0.06, 0.02, 0, -0.1, 0.18, m.gunmetal, { rx: 0.24 });

  buildHoloSight(rig, m, body, 0, 0.098, 0.1, 0.086);

  const shroud = piv(rig, rig.root, 'shroud', 0, 0, 0);
  for (const bx of [-0.028, 0.028]) {
    part(rig, shroud, 0.046, 0.046, 0.3, bx, 0.02, -0.3, m.gunmetal);
    part(rig, shroud, 0.03, 0.03, 0.01, bx, 0.02, -0.482, m.core);
  }
  for (const z of [-0.2, -0.4]) {
    part(rig, shroud, 0.118, 0.066, 0.03, 0, 0.02, z, m.trim);
  }
  part(rig, shroud, 0.13, 0.07, 0.04, 0, 0.02, -0.46, m.carbon);
  for (const z of [-0.25, -0.31, -0.37]) {
    part(rig, shroud, 0.11, 0.012, 0.02, 0, 0.052, z, m.core);
    part(rig, shroud, 0.11, 0.012, 0.02, 0, -0.012, z, m.core);
    part(rig, shroud, 0.012, 0.064, 0.02, -0.058, 0.02, z, m.core);
    part(rig, shroud, 0.012, 0.064, 0.02, 0.058, 0.02, z, m.core);
  }
  part(rig, shroud, 0.03, 0.03, 0.04, 0, 0.066, -0.44, m.sight);

  const pump = piv(rig, rig.root, 'pump', 0, -0.045, -0.27);
  part(rig, pump, 0.1, 0.05, 0.14, 0, 0, 0, m.carbon);
  for (const z of [-0.04, 0, 0.04]) {
    part(rig, pump, 0.104, 0.012, 0.016, 0, -0.026, z, m.gunmetal);
  }

  const mag = piv(rig, rig.root, 'mag', 0, -0.1, -0.02);
  part(rig, mag, 0.07, 0.09, 0.09, 0, 0, 0, m.carbon);
  part(rig, mag, 0.074, 0.04, 0.05, 0, -0.005, 0, m.core);
  part(rig, mag, 0.078, 0.016, 0.098, 0, -0.05, 0, m.gunmetal);

  buildGloveHand(rig, m, rig.root);
  rig.meta.muzzle = new THREE.Vector3(0, 0.02, -0.5);
}

function buildRailRevolver(rig, m) {
  const body = piv(rig, rig.root, 'body', 0, 0, 0);
  part(rig, body, 0.07, 0.1, 0.16, 0, 0.02, 0.06, m.carbon);
  part(rig, body, 0.06, 0.02, 0.22, 0, 0.078, 0.0, m.gunmetal);
  part(rig, body, 0.064, 0.03, 0.06, 0, -0.035, -0.04, m.gunmetal);
  part(rig, body, 0.02, 0.012, 0.06, 0, -0.08, 0.07, m.gunmetal);
  part(rig, body, 0.06, 0.15, 0.07, 0, -0.1, 0.15, m.glove, { rx: 0.32 });
  for (const side of [-1, 1]) {
    part(rig, body, 0.008, 0.1, 0.05, side * 0.033, -0.095, 0.15, m.trim, { rx: 0.32 });
    part(rig, body, 0.008, 0.03, 0.1, side * 0.037, 0.03, 0.06, m.core);
  }
  part(rig, body, 0.05, 0.04, 0.02, 0, 0.0, 0.15, m.gunmetal);

  const hammer = piv(rig, body, 'hammer', 0, 0.07, 0.15);
  part(rig, hammer, 0.02, 0.04, 0.03, 0, 0.015, 0, m.gunmetal, { rx: -0.3 });

  const cylinder = piv(rig, rig.root, 'cylinder', 0, 0.02, -0.02);
  part(rig, cylinder, 0.08, 0.08, 0.09, 0, 0, 0, m.gunmetal);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    part(rig, cylinder, 0.018, 0.018, 0.092, Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0, m.core);
  }
  part(rig, cylinder, 0.03, 0.03, 0.1, 0, 0, 0, m.carbon);

  const shroud = piv(rig, rig.root, 'shroud', 0, 0, 0);
  for (const side of [-1, 1]) {
    part(rig, shroud, 0.016, 0.03, 0.44, side * 0.024, 0.03, -0.3, m.gunmetal);
  }
  part(rig, shroud, 0.012, 0.018, 0.42, 0, 0.03, -0.3, m.core);
  part(rig, shroud, 0.05, 0.04, 0.36, 0, -0.005, -0.28, m.carbon);
  for (const z of [-0.16, -0.26, -0.36, -0.46]) {
    part(rig, shroud, 0.07, 0.075, 0.014, 0, 0.02, z, m.gunmetal);
    part(rig, shroud, 0.074, 0.01, 0.016, 0, 0.06, z, m.trim);
  }
  part(rig, shroud, 0.07, 0.06, 0.04, 0, 0.02, -0.53, m.carbon);
  part(rig, shroud, 0.03, 0.03, 0.01, 0, 0.03, -0.552, m.core);
  part(rig, shroud, 0.014, 0.016, 0.016, 0, 0.072, -0.5, m.sight);

  buildHoloSight(rig, m, body, 0, 0.096, -0.02, 0.058);

  rig.pivots.mag = cylinder;
  buildGloveHand(rig, m, rig.root);
  rig.meta.muzzle = new THREE.Vector3(0, 0.03, -0.56);
}

/**
 * Builds a first-person (or holographic display) weapon rig.
 * opts: { withHand = true, merge = true, noShadows = true }
 */
export function buildWeaponRig(archetypeId = 'PULSE_RIFLE', mats = createViewmodelMaterials(), opts = {}) {
  const kind = RIG_KINDS[archetypeId] && ['PULSE_RIFLE', 'ARC_SCATTERGUN', 'RAIL_REVOLVER'].includes(archetypeId)
    ? archetypeId
    : 'PULSE_RIFLE';
  const rig = makeRig(kind, mats);
  rig.meta.noShadows = opts.noShadows !== false;
  rig.meta.isWeapon = true;
  const m = {
    carbon: mats.carbon,
    gunmetal: mats.gunmetal,
    trim: mats.trim,
    glove: mats.glove || mats.carbon,
    skin: mats.skin || mats.carbon,
    core: mats.core,
    sight: mats.sight || mats.core,
    holo: mats.holo || mats.core,
  };
  if (kind === 'ARC_SCATTERGUN') buildArcScattergun(rig, m);
  else if (kind === 'RAIL_REVOLVER') buildRailRevolver(rig, m);
  else buildPulseRifle(rig, m);

  if (opts.withHand === false && rig.pivots.hand) {
    const hand = rig.pivots.hand;
    hand.parent.remove(hand);
    const strip = new Set();
    hand.traverse((o) => strip.add(o));
    rig.parts = rig.parts.filter((p) => !strip.has(p));
    delete rig.pivots.hand;
    delete rig.pivots.forearm;
  }
  rig.meta.magRest = rig.pivots.mag ? rig.pivots.mag.position.clone() : null;
  rig.meta.coreMats.push(m.core);
  return finalizeRig(rig, { merge: opts.merge !== false });
}

// ---------------------------------------------------------------------------
// HUB & ARENA PROP RIGS
// ---------------------------------------------------------------------------

/**
 * Target Dummy rig. mats: { carbon, gunmetal, trim, core, visor }.
 */
export function buildTargetDummyRig(mats) {
  const rig = makeRig(RIG_KINDS.TARGET_DUMMY, mats);
  const m = mats;
  part(rig, rig.root, 1.3, 0.22, 1.3, 0, 0.11, 0, m.carbon, { noFlash: true });
  part(rig, rig.root, 0.95, 0.16, 0.95, 0, 0.28, 0, m.gunmetal, { noFlash: true });
  for (const [cx, cz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) {
    part(rig, rig.root, 0.12, 0.06, 0.12, cx, 0.25, cz, m.gunmetal, { noFlash: true });
  }
  part(rig, rig.root, 1.0, 0.04, 0.04, 0, 0.23, 0.66, m.trim, { noFlash: true, noHit: true });

  for (const side of [-1, 1]) {
    part(rig, rig.root, 0.34, 0.72, 0.38, side * 0.28, 0.72, 0, m.gunmetal);
    part(rig, rig.root, 0.36, 0.14, 0.12, side * 0.28, 0.76, 0.2, m.carbon);
    part(rig, rig.root, 0.4, 0.1, 0.48, side * 0.28, 0.41, 0.04, m.carbon);
  }

  const torso = piv(rig, rig.root, 'torso', 0, 1.08, 0);
  part(rig, torso, 0.76, 0.24, 0.44, 0, 0.06, 0, m.carbon);
  part(rig, torso, 1.04, 0.78, 0.62, 0, 0.54, 0, m.gunmetal);
  part(rig, torso, 0.34, 0.3, 0.66, 0, 0.56, 0, m.core);
  part(rig, torso, 0.5, 0.04, 0.02, 0, 0.74, 0.32, m.trim);
  part(rig, torso, 0.5, 0.04, 0.02, 0, 0.38, 0.32, m.trim);
  part(rig, torso, 0.04, 0.36, 0.02, -0.25, 0.56, 0.32, m.trim);
  part(rig, torso, 0.04, 0.36, 0.02, 0.25, 0.56, 0.32, m.trim);
  part(rig, torso, 0.6, 0.5, 0.2, 0, 0.6, -0.4, m.carbon);
  part(rig, torso, 0.03, 0.4, 0.03, 0.22, 1.05, -0.4, m.carbon, { noHit: true });
  part(rig, torso, 0.06, 0.06, 0.06, 0.22, 1.27, -0.4, m.visor, { noHit: true });
  for (const side of [-1, 1]) {
    part(rig, torso, 0.36, 0.38, 0.52, side * 0.72, 0.74, 0, m.gunmetal);
    part(rig, torso, 0.38, 0.06, 0.54, side * 0.72, 0.94, 0, m.trim);
    part(rig, torso, 0.26, 0.58, 0.3, side * 0.72, 0.28, 0.08, m.carbon);
    part(rig, torso, 0.22, 0.16, 0.24, side * 0.72, -0.04, 0.1, m.gunmetal);
  }

  const head = piv(rig, torso, 'head', 0, 1.18, 0);
  part(rig, head, 0.54, 0.46, 0.5, 0, 0, 0, m.gunmetal, { weak: true });
  part(rig, head, 0.42, 0.14, 0.54, 0, 0.02, 0.02, m.visor, { weak: true });
  for (const side of [-1, 1]) {
    part(rig, head, 0.08, 0.2, 0.2, side * 0.3, 0, 0, m.carbon, { weak: true });
  }
  part(rig, head, 0.2, 0.08, 0.3, 0, 0.26, -0.04, m.carbon, { weak: true });

  rig.meta.coreMats.push(m.core, m.visor);
  return finalizeRig(rig);
}

function buildNeuralIcon(rig, parent, matA, matB, coreMat) {
  const icon = piv(rig, parent, 'icon', 0, 0, 0);
  const octa = cachedGeom('octa0.45', () => new THREE.OctahedronGeometry(0.45, 0));
  meshPart(rig, icon, octa, 0, 0, 0, coreMat, { shadow: false, noHit: true });
  const helix = piv(rig, icon, 'helix', 0, 0, 0);
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    const a = t * TAU * 1.5;
    const y = (t - 0.5) * 1.3;
    for (const off of [0, Math.PI]) {
      part(rig, helix, 0.1, 0.1, 0.1, Math.cos(a + off) * 0.62, y, Math.sin(a + off) * 0.62, off ? matB : matA, {
        shadow: false,
        noHit: true,
      });
    }
  }
  const ring = piv(rig, icon, 'ring', 0, 0, 0);
  ring.rotation.x = Math.PI * 0.5;
  setRest(ring);
  voxelRing(rig, ring, 0.86, 0.06, 0.06, 16, matA, null, { noHit: true, fill: 0.6 });
  return icon;
}

/**
 * Vendor terminal dressing (screens, consoles, server cabinets, cables, holo icon).
 * kind: 'ARMORY' | 'AUGMENT'. Built facing local +Z; rotate root toward the player area.
 * mats: { carbon, gunmetal, trim, core, holo, holoAlt }
 */
export function buildVendorTerminalRig(kind, mats) {
  const rig = makeRig(RIG_KINDS.VENDOR_TERMINAL, mats);
  rig.meta.subKind = kind;
  const m = mats;
  const isArmory = kind === 'ARMORY';

  part(rig, rig.root, 1.2, 0.08, 0.36, 0, 1.24, 0.84, m.gunmetal, { rx: -0.35 });
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) {
      part(rig, rig.root, 0.14, 0.03, 0.06, -0.4 + c * 0.2, 1.29 - r * 0.05, 0.78 + r * 0.09, (r + c) % 3 === 0 ? m.core : m.carbon, {
        rx: -0.35,
        shadow: false,
      });
    }
  }
  part(rig, rig.root, 1.3, 0.5, 0.08, 0, 0.95, 0.94, m.carbon);
  part(rig, rig.root, 0.16, 0.08, 0.16, 0, 1.82, 0, m.gunmetal);
  part(rig, rig.root, 0.28, 0.04, 0.28, 0, 1.79, 0, m.core, { shadow: false });

  const screenRoot = piv(rig, rig.root, 'screen', 0, 2.45, -1.15);
  screenRoot.rotation.x = 0.12;
  setRest(screenRoot);
  part(rig, screenRoot, 1.6, 0.08, 0.08, 0, 0.5, 0, m.gunmetal);
  part(rig, screenRoot, 1.6, 0.08, 0.08, 0, -0.5, 0, m.gunmetal);
  part(rig, screenRoot, 0.08, 1.08, 0.08, -0.8, 0, 0, m.gunmetal);
  part(rig, screenRoot, 0.08, 1.08, 0.08, 0.8, 0, 0, m.gunmetal);
  part(rig, screenRoot, 1.52, 0.92, 0.02, 0, 0, 0, m.holo, { keep: true, shadow: false });
  for (let i = 0; i < 5; i++) {
    part(rig, screenRoot, 0.9 - i * 0.12, 0.04, 0.02, -0.2 + i * 0.03, 0.3 - i * 0.14, 0.02, m.holoAlt || m.holo, {
      shadow: false,
    });
  }
  part(rig, rig.root, 0.12, 2.0, 0.12, 0, 1.0, -1.22, m.carbon);

  for (const side of isArmory ? [-1, 1] : []) {
    const cab = piv(rig, rig.root, side < 0 ? 'cabinetL' : 'cabinetR', side * 1.08, 0.65, -0.62);
    part(rig, cab, 0.5, 1.4, 0.5, 0, 0.7, 0, m.carbon);
    part(rig, cab, 0.54, 0.06, 0.54, 0, 1.42, 0, m.gunmetal);
    part(rig, cab, 0.54, 0.06, 0.54, 0, 0.02, 0, m.gunmetal);
    for (let r = 0; r < 4; r++) {
      part(rig, cab, 0.36, 0.04, 0.02, 0, 0.35 + r * 0.25, 0.26, r % 2 === 0 ? m.core : m.trim, { shadow: false });
    }
    part(rig, cab, 0.04, 0.2, 0.02, side * 0.18, 1.15, 0.26, m.core, { shadow: false });
    part(rig, rig.root, 0.08, 0.06, 0.9, side * 0.75, 0.68, -0.15, m.carbon, { ry: side * 0.5 });
  }

  const iconRoot = piv(rig, rig.root, 'iconRoot', 0, isArmory ? 2.55 : 2.5, 0);
  if (isArmory) {
    const gun = buildWeaponRig('PULSE_RIFLE', {
      carbon: m.holoAlt || m.holo,
      gunmetal: m.holo,
      trim: m.core,
      core: m.core,
      sight: m.core,
      holo: m.holo,
    }, { withHand: false, merge: false });
    gun.root.scale.setScalar(2.2);
    gun.root.position.set(0, 0, 0.55);
    const icon = piv(rig, iconRoot, 'icon', 0, 0, 0);
    icon.add(gun.root);
    for (const p of gun.parts) {
      p.castShadow = false;
      rig.parts.push(p);
    }
  } else if (kind === 'COOP') {
    const icon = piv(rig, iconRoot, 'icon', 0, 0, 0);
    // Twin linked Breacher visor nodes + orbiting squad ring
    for (const side of [-1, 1]) {
      part(rig, icon, 0.28, 0.28, 0.28, side * 0.34, 0.14, 0, m.holo, { shadow: false, noHit: true });
      part(rig, icon, 0.22, 0.08, 0.31, side * 0.34, 0.16, 0.02, m.core, { shadow: false, noHit: true });
      part(rig, icon, 0.36, 0.34, 0.22, side * 0.34, -0.22, 0, m.holoAlt || m.holo, { shadow: false, noHit: true });
    }
    part(rig, icon, 0.42, 0.06, 0.06, 0, 0.14, 0, m.core, { shadow: false, noHit: true });
    const ring = piv(rig, icon, 'ring', 0, -0.04, 0);
    ring.rotation.x = Math.PI * 0.5;
    setRest(ring);
    voxelRing(rig, ring, 0.82, 0.05, 0.05, 16, m.core, m.holo, { noHit: true, fill: 0.65 });
  } else {
    buildNeuralIcon(rig, iconRoot, m.holo, m.holoAlt || m.holo, m.core);
  }

  rig.meta.coreMats.push(m.core);
  return finalizeRig(rig);
}

/**
 * Cyber-Forge anvil dressing + floating holographic blessing prism.
 * mats: { carbon, gunmetal, glow, crystal, halo }
 */
export function buildForgeAnvilRig(mats) {
  const rig = makeRig(RIG_KINDS.FORGE_ANVIL, mats);
  const m = mats;
  part(rig, rig.root, 0.46, 0.22, 0.62, -1.18, 0.96, 0, m.gunmetal);
  part(rig, rig.root, 0.3, 0.16, 0.4, -1.5, 0.98, 0, m.gunmetal);
  part(rig, rig.root, 0.16, 0.1, 0.2, -1.7, 1.0, 0, m.carbon);
  part(rig, rig.root, 0.28, 0.3, 0.8, 1.12, 0.94, 0, m.carbon);
  part(rig, rig.root, 0.32, 0.05, 0.84, 1.12, 1.1, 0, m.glow, { shadow: false });
  for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) {
    for (const z of [-0.5, 0.5]) {
      part(rig, rig.root, 0.06, 0.04, 0.06, x, 1.13, z, m.gunmetal, { shadow: false });
    }
  }
  for (const side of [-1, 1]) {
    part(rig, rig.root, 0.1, 0.1, 1.6, side * 1.0, 0.22, 0, m.carbon);
    part(rig, rig.root, 0.1, 0.5, 0.1, side * 1.0, 0.45, side * 0.75, m.carbon);
    part(rig, rig.root, 0.12, 0.04, 0.12, side * 1.0, 0.72, side * 0.75, m.glow, { shadow: false });
  }
  for (let i = 0; i < 4; i++) {
    part(rig, rig.root, 0.24, 0.06, 0.03, -0.45 + i * 0.3, 0.3, 0.77, m.glow, { shadow: false });
  }

  const holo = piv(rig, rig.root, 'holo', 0, 1.85, 0);
  const prismPivot = piv(rig, holo, 'prism', 0, 0, 0);
  const octa = cachedGeom('octa0.38', () => new THREE.OctahedronGeometry(0.38, 0));
  rig.meta.prismMesh = meshPart(rig, prismPivot, octa, 0, 0, 0, m.crystal, { shadow: false, noHit: true });
  const halo = piv(rig, holo, 'halo', 0, 0, 0);
  halo.rotation.x = Math.PI * 0.5;
  setRest(halo);
  voxelRing(rig, halo, 0.62, 0.05, 0.05, 14, m.halo, m.glow, { noHit: true, fill: 0.7 });
  const runes = piv(rig, holo, 'runes', 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    part(rig, runes, 0.12, 0.12, 0.12, Math.cos(a) * 0.9, 0.05 * i, Math.sin(a) * 0.9, m.crystal, { shadow: false });
  }
  addMotes(rig, rig.root, { count: 18, radius: 0.7, height: 1.6, colorHex: '#ffb800', size: 0.06, speed: 0.55, baseY: 1.1 });

  rig.meta.coreMats.push(m.glow, m.crystal);
  return finalizeRig(rig);
}

function buildPortalIcon(rig, parent, style, mat) {
  const icon = piv(rig, parent, 'icon', 0, 0, 0);
  const px = (x, y) => part(rig, icon, 0.12, 0.12, 0.06, x * 0.13, y * 0.13, 0, mat, { shadow: false, noHit: true });
  if (style === 'SKULL') {
    for (const [x, y] of [[-1, 2], [0, 2], [1, 2], [-2, 1], [2, 1], [-2, 0], [0, 0], [2, 0], [-1, -1], [1, -1], [-1, -2], [1, -2], [0, -2]]) px(x, y);
  } else if (style === 'BEACON') {
    for (const [x, y] of [[0, 2], [-1, 1], [1, 1], [-2, 0], [2, 0], [-1, -1], [1, -1], [0, -2], [0, 0]]) px(x, y);
  } else {
    for (const [x, y] of [[-2, 1], [-1, 0], [0, -1], [1, 0], [2, 1], [-2, 3], [-1, 2], [0, 1], [1, 2], [2, 3]]) px(x, y);
  }
  return icon;
}

/**
 * Multi-ring rotating Rift Portal with layered additive event-horizon discs,
 * rising particle motes and a floating holographic voxel icon.
 * opts: { radius, primaryHex, secondaryHex, tertiaryHex, iconStyle: 'CHEVRON'|'SKULL'|'BEACON'|null,
 *         gunmetal (optional shared frame material), standbyLevel }
 */
export function buildRiftPortalRig(opts = {}) {
  const radius = opts.radius ?? 1.25;
  const rig = makeRig(RIG_KINDS.RIFT_PORTAL, null);
  const ringA = createCoreMaterial(opts.primaryHex || '#00f2ff', opts.ringIntensity ?? 1.75);
  const ringB = createCoreMaterial(opts.secondaryHex || '#ffffff', opts.ringIntensity ?? 1.75);
  const ringC = opts.tertiaryHex ? createCoreMaterial(opts.tertiaryHex, opts.ringIntensity ?? 1.75) : null;
  const frame = opts.gunmetal || createGunmetalMaterial(0x59647a);
  rig.ownedMaterials.push(ringA, ringB);
  if (ringC) rig.ownedMaterials.push(ringC);
  if (!opts.gunmetal) rig.ownedMaterials.push(frame);

  const outer = piv(rig, rig.root, 'ringOuter', 0, 0, 0);
  voxelRing(rig, outer, radius, 0.14, 0.14, 12, ringA, null, { fill: 0.92 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26;
    part(rig, outer, 0.2, 0.22, 0.24, Math.cos(a) * (radius + 0.06), Math.sin(a) * (radius + 0.06), 0, frame, {
      rz: a,
      shadow: false,
    });
  }
  const mid = piv(rig, rig.root, 'ringMid', 0, 0, 0);
  voxelRing(rig, mid, radius * 0.72, 0.11, 0.11, 10, ringB, null, { fill: 0.85 });
  let inner = null;
  if (ringC) {
    inner = piv(rig, rig.root, 'ringInner', 0, 0, 0);
    voxelRing(rig, inner, radius * 0.47, 0.1, 0.1, 8, ringC, null, { fill: 0.8 });
  }
  const orbit = piv(rig, rig.root, 'orbit', 0, 0, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    part(rig, orbit, 0.09, 0.09, 0.09, Math.cos(a) * (radius + 0.32), Math.sin(a) * (radius + 0.32), 0, i % 2 ? ringB : ringA, {
      shadow: false,
      noHit: true,
    });
  }

  const horizon = piv(rig, rig.root, 'horizon', 0, 0, 0);
  const layers = [];
  const layerDefs = [
    { r: radius * 0.9, z: -0.05, op: 0.28, hex: opts.primaryHex },
    { r: radius * 0.68, z: 0.0, op: 0.34, hex: opts.secondaryHex || '#ffffff' },
    { r: radius * 0.42, z: 0.05, op: 0.42, hex: opts.tertiaryHex || opts.primaryHex },
  ];
  for (const def of layerDefs) {
    const g = cachedGeom(`disc${def.r.toFixed(3)}`, () => new THREE.CylinderGeometry(def.r, def.r, 0.03, 24, 1, false));
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.hex || '#00f2ff'),
      alphaMap: getRadialFadeTexture(),
      transparent: true,
      opacity: def.op,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.userData.activeOpacity = def.op;
    rig.ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.rotation.x = Math.PI * 0.5;
    mesh.position.z = def.z;
    horizon.add(mesh);
    layers.push(mesh);
  }
  const swirlGeom = cachedGeom(`swirl${radius.toFixed(3)}`, () => new THREE.PlaneGeometry(radius * 1.9, radius * 1.9));
  const swirlMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(opts.primaryHex || '#00f2ff'),
    alphaMap: getSwirlTexture(),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  swirlMat.userData.activeOpacity = 0.55;
  rig.ownedMaterials.push(swirlMat);
  const swirl = new THREE.Mesh(swirlGeom, swirlMat);
  swirl.position.z = 0.02;
  horizon.add(swirl);
  rig.pivots.swirl = swirl;

  const motesRoot = piv(rig, rig.root, 'motes', 0, -radius - 0.2, 0.25);
  addMotes(rig, motesRoot, {
    count: 26,
    radius: radius * 0.9,
    height: radius * 2.6,
    colorHex: opts.primaryHex || '#00f2ff',
    size: 0.07,
    speed: 0.7,
  });

  if (opts.iconStyle) {
    const iconMat = createHoloMaterial(opts.primaryHex || '#00f2ff', 0.75);
    rig.ownedMaterials.push(iconMat);
    const iconRoot = piv(rig, rig.root, 'iconRoot', 0, radius + 0.85, 0.1);
    buildPortalIcon(rig, iconRoot, opts.iconStyle, iconMat);
    rig.meta.iconMat = iconMat;
  }

  rig.meta.ringA = ringA;
  rig.meta.ringB = ringB;
  rig.meta.ringC = ringC;
  rig.meta.layers = layers;
  rig.meta.swirlMat = swirlMat;
  rig.meta.horizonMat = layers[0].material;
  rig.meta.standbyLevel = opts.standbyLevel ?? 0.18;
  rig.meta.coreMats.push(ringA, ringB);
  if (ringC) rig.meta.coreMats.push(ringC);
  return finalizeRig(rig);
}

/**
 * Layered additive loot / spire light beam with rising motes.
 * opts: { colorHex, height, radius, intensity, motes, ring }
 */
export function buildLightBeam(opts = {}) {
  const rig = makeRig(RIG_KINDS.LIGHT_BEAM, null);
  const height = opts.height ?? 6.2;
  const radius = opts.radius ?? 0.16;
  const intensity = opts.intensity ?? 1;
  const col = new THREE.Color(opts.colorHex || '#ffffff');
  const layerDefs = [
    { top: radius * 0.18, bottom: radius * 0.35, op: 0.9 },
    { top: radius * 0.34, bottom: radius, op: 0.42 },
    { top: radius * 0.9, bottom: radius * 2.4, op: 0.14 },
  ];
  const layers = [];
  for (const def of layerDefs) {
    const g = cachedGeom(`beam${def.top.toFixed(3)}|${def.bottom.toFixed(3)}|${height.toFixed(2)}`, () =>
      new THREE.CylinderGeometry(def.top, def.bottom, height, 12, 1, true)
    );
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      alphaMap: getVerticalFadeTexture(),
      transparent: true,
      opacity: def.op * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.userData.baseOpacity = def.op * intensity;
    rig.ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = height * 0.5;
    rig.root.add(mesh);
    layers.push(mesh);
  }
  rig.meta.layers = layers;

  if (opts.ring !== false) {
    const ringGeom = cachedGeom('beamRing', () => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.rotateX(-Math.PI * 0.5);
      return g;
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      alphaMap: getRingFadeTexture(),
      transparent: true,
      opacity: 0.75 * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    ringMat.userData.baseOpacity = 0.75 * intensity;
    rig.ownedMaterials.push(ringMat);
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.scale.set(radius * 7, 1, radius * 7);
    ring.userData.baseScale = radius * 7;
    ring.position.y = 0.02;
    rig.root.add(ring);
    rig.meta.ring = ring;
  }

  if ((opts.motes ?? 14) > 0) {
    addMotes(rig, rig.root, {
      count: opts.motes ?? 14,
      radius: radius * 2.2,
      height: height * 0.55,
      colorHex: opts.colorHex || '#ffffff',
      size: 0.075,
      speed: 1.1,
      opacity: Math.min(1, 0.9 * intensity),
    });
  }
  return rig;
}

// ---------------------------------------------------------------------------
// Death shatter pieces
// ---------------------------------------------------------------------------

const _tmpM = new THREE.Matrix4();
const _tmpS = new THREE.Vector3();

/**
 * Returns up to `maxPieces` of the rig's own voxel blocks in world space so a death
 * burst can fling the real armour plates, joints and glowing cores.
 */
export function createShatterPieces(rig, maxPieces = 18, maxSize = 0.6) {
  if (!rig || !rig.specs.length) return [];
  rig.root.updateMatrixWorld(true);
  const ranked = rig.specs
    .filter((s) => s.size && s.parent)
    .map((s) => ({ s, v: s.size[0] * s.size[1] * s.size[2] }))
    .sort((a, b) => b.v - a.v);

  const pieces = [];
  const step = Math.max(1, ranked.length / maxPieces);
  for (let i = 0; i < ranked.length && pieces.length < maxPieces; i += step) {
    const { s } = ranked[Math.floor(i)];
    _tmpM.multiplyMatrices(s.parent.matrixWorld, s.matrix);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    _tmpM.decompose(position, quaternion, _tmpS);
    const size = new THREE.Vector3(
      Math.min(maxSize, s.size[0] * _tmpS.x),
      Math.min(maxSize, s.size[1] * _tmpS.y),
      Math.min(maxSize, s.size[2] * _tmpS.z)
    );
    const mat = s.mat || {};
    pieces.push({
      position,
      quaternion,
      size,
      color: mat.color ? mat.color.clone() : new THREE.Color(0x2a3242),
      emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: mat.emissive ? mat.emissiveIntensity || 0 : 0,
      roughness: mat.roughness ?? 0.6,
      metalness: mat.metalness ?? 0.4,
    });
  }
  return pieces;
}

/**
 * Frees per-rig geometries/materials (merged meshes, motes, contact rings, portal layers).
 * Shared cached box geometries and caller-provided materials are left untouched.
 */
export function disposeRig(rig) {
  if (!rig) return;
  if (rig.root.parent) rig.root.parent.remove(rig.root);
  for (const g of rig.ownedGeometries) g.dispose();
  for (const m of rig.ownedMaterials) m.dispose();
  rig.ownedGeometries.length = 0;
  rig.ownedMaterials.length = 0;
}

// ---------------------------------------------------------------------------
// ANIMATION
// ---------------------------------------------------------------------------

function rest(p) {
  return p.userData.restRot;
}

function walkGait(rig, state, dt, freq) {
  const a = rig.anim;
  const target = clamp01(state.moveSpeed ?? 0);
  a.walk = damp(a.walk, target, 6, dt);
  a.phase += dt * freq * (state.slowMult ?? 1) * Math.max(0.15, target);
  return a.walk;
}

function pulseCores(rig, boost) {
  for (const mat of rig.meta.coreMats) {
    if (!mat || mat.userData.baseEmissive === undefined) continue;
    mat.emissiveIntensity = mat.userData.baseEmissive * boost;
  }
}

function animDrone(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const hull = p.hull;
  const baseY = rig.meta.hoverBaseY ?? 1.65;
  const bob = Math.sin(time * 4.2 + a.seed) * 0.16;
  hull.position.y = baseY + bob;
  a.bank = damp(a.bank, -(s.strafe ?? 0) * 0.16, 5, dt);
  hull.rotation.z = a.bank;
  hull.rotation.x = s.telegraph * 0.22 - a.kick * 0.22 - a.jolt;
  if (p.rotorL) {
    a.spin += dt * 26;
    p.rotorL.rotation.y = a.spin;
    p.rotorR.rotation.y = -a.spin;
  }
  if (p.podL) {
    const tilt = damp(p.podL.rotation.x, 0.32 * clamp01(s.moveSpeed ?? 1) + Math.sin(time * 6 + a.seed) * 0.05, 6, dt);
    p.podL.rotation.x = tilt;
    p.podR.rotation.x = tilt;
  }
  if (p.wingL) {
    p.wingL.rotation.z = -a.bank * 0.6 + Math.sin(time * 3 + a.seed) * 0.04;
    p.wingR.rotation.z = -a.bank * 0.6 - Math.sin(time * 3 + a.seed) * 0.04;
  }
  if (p.mortar) {
    p.mortar.rotation.x = rest(p.mortar).x - s.telegraph * 0.35 + a.kick * 0.3;
  }
  if (rig.meta.contact) {
    const lift = clamp01((bob + 0.16) / 0.32);
    const c = rig.meta.contact;
    c.scale.setScalar(1.0 - lift * 0.18);
    c.userData.blob.material.opacity = c.userData.blob.material.userData.baseOpacity * (1.0 - lift * 0.35);
    if (c.userData.ring) {
      c.userData.ring.material.opacity = c.userData.ring.material.userData.baseOpacity * (0.75 + s.telegraph * 0.8);
    }
  }
  pulseCores(rig, 1 + s.telegraph * 0.6 + a.kick * 0.5);
}

function animAegisOrb(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  a.spin += dt;
  p.crystal.rotation.y = a.spin * 2.6;
  p.crystal.rotation.x = Math.sin(time * 1.7 + a.seed) * 0.2;
  p.shell.rotation.y = -a.spin * 0.9;
  p.orbit.rotation.z = a.spin * 1.6;
  p.orbit.rotation.y = Math.sin(time * 1.2 + a.seed) * 0.35;
  rig.root.rotation.x = -a.jolt;
  pulseCores(rig, 1 + Math.sin(time * 4 + a.seed) * 0.12 + a.jolt * 2);
}

function animHound(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const w = walkGait(rig, s, dt, 14 * (s.moveSpeed > 1 ? 1.4 : 1));
  const ph = a.phase;
  const legs = [
    ['FL', 0],
    ['BR', 0],
    ['FR', Math.PI],
    ['BL', Math.PI],
  ];
  for (const [n, off] of legs) {
    const hip = p[`hip${n}`];
    const knee = p[`knee${n}`];
    hip.rotation.x = Math.sin(ph + off) * 0.55 * w;
    const lift = Math.max(0, Math.sin(ph + off + Math.PI * 0.5));
    knee.rotation.x = (n[0] === 'F' ? -1 : 1) * lift * 0.55 * w;
  }
  const crouch = s.telegraph ?? 0;
  p.body.position.y = 0.66 + Math.abs(Math.sin(ph)) * 0.04 * w - crouch * 0.08;
  p.body.rotation.x = -a.jolt + crouch * 0.12 + Math.sin(ph * 2) * 0.03 * w;
  p.body.rotation.z = Math.sin(ph) * 0.04 * w;
  p.head.rotation.x = a.kick * 0.45 - crouch * 0.1;
  p.head.rotation.y = Math.sin(time * 1.3 + a.seed) * 0.12 * (1 - w);
  p.jaw.rotation.x = a.kick * 0.7 + crouch * 0.45;
  p.tail.rotation.y = Math.sin(time * 9 + a.seed) * 0.35;
  p.tail.rotation.x = rest(p.tail).x + crouch * 0.4;
  p.tailTip.rotation.y = Math.sin(time * 9 + a.seed - 0.8) * 0.4;
  pulseCores(rig, 1 + crouch * 0.5 + a.kick * 0.4);
}

function animTurret(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const tele = s.telegraph ?? 0;
  const scan = Math.sin(time * 0.9 + a.seed) * 0.28 * (1 - clamp01(tele * 3));
  p.yaw.rotation.y = damp(p.yaw.rotation.y, scan, 5, dt);
  p.gimbal.rotation.y = p.yaw.rotation.y;
  p.gimbal.rotation.x = damp(p.gimbal.rotation.x, -(s.aimPitch ?? 0) - a.kick * 0.15, 8, dt);
  p.gimbal.position.y = 1.38 - a.jolt * 0.1;
  a.spin += dt * (2 + tele * 22);
  p.barrel.rotation.z = a.spin;
  p.barrel.position.z = 0.4 - a.kick * 0.16;
  pulseCores(rig, 1 + tele * 0.9 + a.kick * 0.8);
}

function animGolem(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const w = walkGait(rig, s, dt, 5.2);
  const ph = a.phase;
  p.hipL.rotation.x = Math.sin(ph) * 0.4 * w;
  p.hipR.rotation.x = Math.sin(ph + Math.PI) * 0.4 * w;
  p.kneeL.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 0.5)) * 0.5 * w;
  p.kneeR.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 1.5)) * 0.5 * w;
  const breathe = Math.sin(time * 1.6 + a.seed) * 0.015;
  p.torso.position.y = 1.16 + Math.abs(Math.sin(ph)) * 0.08 * w + breathe;
  p.torso.rotation.y = Math.sin(ph) * 0.07 * w;
  p.torso.rotation.x = -a.jolt - a.kick * 0.06;
  p.armL.rotation.x = Math.sin(ph + Math.PI) * 0.3 * w;
  const aim = s.telegraph ?? 0;
  p.armR.rotation.x = damp(p.armR.rotation.x, -aim * 0.18 + Math.sin(ph) * 0.12 * w * (1 - aim), 8, dt);
  p.elbowR.rotation.x = -a.kick * 0.35;
  p.head.rotation.y = Math.sin(time * 0.8 + a.seed) * 0.18 * (1 - aim);
  pulseCores(rig, 1 + aim * 0.5 + a.kick * 0.6);
}

function animBoss(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const slamTele = s.telegraph ?? 0;
  if (s.slamImpulse) a.slam = 1;
  a.slam = Math.max(0, a.slam - dt * 1.6);
  const w = walkGait(rig, slamTele > 0 ? { ...s, moveSpeed: 0 } : s, dt, 4.4);
  const ph = a.phase;
  p.hipL.rotation.x = Math.sin(ph) * 0.32 * w;
  p.hipR.rotation.x = Math.sin(ph + Math.PI) * 0.32 * w;
  p.kneeL.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 0.5)) * 0.42 * w;
  p.kneeR.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 1.5)) * 0.42 * w;

  const breathe = Math.sin(time * 1.3 + a.seed) * 0.025;
  p.torso.position.y = 1.62 + Math.abs(Math.sin(ph)) * 0.09 * w + breathe - a.slam * 0.18 + slamTele * 0.08;
  p.torso.rotation.x = -a.jolt + a.slam * 0.16 - slamTele * 0.1;
  p.torso.rotation.y = Math.sin(ph) * 0.05 * w;

  let armX;
  if (slamTele > 0) {
    armX = THREE.MathUtils.lerp(0, -1.55, slamTele);
  } else if (a.slam > 0) {
    armX = 0.42 * a.slam;
  } else {
    armX = damp(p.armL.rotation.x, -a.kick * 0.2, 7, dt);
  }
  p.armL.rotation.x = armX;
  p.armR.rotation.x = armX;
  p.armL.rotation.z = -slamTele * 0.15;
  p.armR.rotation.z = slamTele * 0.15;

  p.wingL.rotation.z = rest(p.wingL).z + slamTele * 0.5 + Math.sin(time * 2 + a.seed) * 0.05;
  p.wingR.rotation.z = rest(p.wingR).z - slamTele * 0.5 - Math.sin(time * 2 + a.seed) * 0.05;
  p.wingL.rotation.x = -w * 0.15;
  p.wingR.rotation.x = -w * 0.15;
  p.head.rotation.x = -slamTele * 0.25 + a.slam * 0.2;
  p.head.rotation.y = Math.sin(time * 0.7 + a.seed) * 0.12 * (1 - slamTele);

  if (rig.meta.contact) {
    const c = rig.meta.contact;
    c.userData.ring.material.opacity = c.userData.ring.material.userData.baseOpacity * (1 + slamTele * 1.6 + a.slam);
    c.scale.setScalar(1 + a.slam * 0.25);
  }
  pulseCores(rig, 1 + slamTele * 0.7 + a.kick * 0.4 + a.slam * 0.6);
}

function animBlinker(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const w = walkGait(rig, s, dt, 11);
  const ph = a.phase;
  p.hipL.rotation.x = Math.sin(ph) * 0.6 * w;
  p.hipR.rotation.x = Math.sin(ph + Math.PI) * 0.6 * w;
  p.kneeL.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 0.5)) * 0.8 * w;
  p.kneeR.rotation.x = Math.max(0, Math.sin(ph + Math.PI * 1.5)) * 0.8 * w;
  p.hips.position.y = 1.0 + Math.abs(Math.sin(ph)) * 0.05 * w;
  p.torso.rotation.x = -a.jolt + w * 0.12;
  const tele = s.telegraph ?? 0;
  p.armL.rotation.x = -tele * 1.4 + Math.sin(ph + Math.PI) * 0.4 * w;
  p.armR.rotation.x = -tele * 1.4 + Math.sin(ph) * 0.4 * w;
  p.elbowL.rotation.x = -tele * 0.6 - a.kick * 0.8;
  p.elbowR.rotation.x = -tele * 0.6 - a.kick * 0.8;
  p.fins.rotation.z = Math.sin(time * 3 + a.seed) * 0.15;
  p.fins.rotation.y += dt * (0.5 + (s.blink ?? 0) * 12);
  const blink = s.blink ?? 0;
  rig.root.scale.set(1 - blink * 0.7, 1 + blink * 0.25, 1 - blink * 0.7);
  pulseCores(rig, 1 + tele * 0.6 + blink * 1.5);
}

function animSpider(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const w = walkGait(rig, s, dt, 13);
  const ph = a.phase;
  for (let i = 0; i < 8; i++) {
    const hip = p[`leg${i}`];
    const knee = p[`leg${i}k`];
    const side = i < 4 ? -1 : 1;
    const group = (i + (i < 4 ? 0 : 1)) % 2 === 0 ? 0 : Math.PI;
    hip.rotation.y = Math.sin(ph + group) * 0.35 * w;
    hip.rotation.z = rest(hip).z + side * Math.max(0, Math.sin(ph + group + Math.PI * 0.5)) * 0.35 * w;
    knee.rotation.z = rest(knee).z;
  }
  const tele = s.telegraph ?? 0;
  p.body.position.y = 0.55 + Math.abs(Math.sin(ph * 2)) * 0.03 * w - tele * 0.1;
  p.body.rotation.x = -a.jolt + tele * 0.1;
  p.mandL.rotation.y = Math.sin(time * 10) * 0.3 + tele * 0.4;
  p.mandR.rotation.y = -Math.sin(time * 10) * 0.3 - tele * 0.4;
  pulseCores(rig, 1 + tele * 1.2 + Math.max(0, Math.sin(time * 17 + a.seed)) * 0.35);
}

function animWeapon(rig, s, dt) {
  const a = rig.anim;
  const p = rig.pivots;
  if (s.fireImpulse) {
    a.heat = Math.min(1, a.heat + 0.12);
    if (rig.kind === 'RAIL_REVOLVER') a.extra.cylTarget = (a.extra.cylTarget || 0) + TAU / 6;
  }
  a.heat = Math.max(0, a.heat - dt * 0.55);
  const reload = s.reload ?? -1;
  const arc = reload >= 0 ? Math.sin(clamp01(reload) * Math.PI) : 0;

  if (p.shroud) p.shroud.position.z = a.kick * 0.022;
  if (rig.meta.magRest && p.mag && rig.kind !== 'RAIL_REVOLVER') {
    p.mag.position.y = rig.meta.magRest.y - arc * 0.08;
    p.mag.rotation.x = arc * 0.25;
  }
  if (p.pump) {
    p.pump.position.z = -0.27 + Math.max(a.kick, arc) * 0.06;
  }
  if (p.cylinder) {
    a.extra.cyl = damp(a.extra.cyl || 0, a.extra.cylTarget || 0, 18, dt);
    p.cylinder.rotation.z = a.extra.cyl;
    p.cylinder.position.x = -arc * 0.07;
    p.cylinder.rotation.y = -arc * 0.6;
  }
  if (p.hammer) p.hammer.rotation.x = -a.kick * 0.9;
  if (p.hand) {
    p.hand.position.y = -arc * 0.04;
    p.hand.rotation.x = arc * 0.3;
  }
  if (p.sight) {
    const holo = rig.mats && rig.mats.holo;
    if (holo && holo.userData.baseOpacity !== undefined) {
      holo.opacity = holo.userData.baseOpacity * (0.85 + Math.random() * 0.15 * (1 - arc));
    }
  }
  pulseCores(rig, 1 + a.heat * 0.9 + a.kick * 0.6);
}

function animDummy(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  a.extra.vel = (a.extra.vel || 0) + (-(a.extra.ang || 0) * 120 - (a.extra.vel || 0) * 9) * dt;
  if (s.hitImpulse) a.extra.vel -= s.hitImpulse * 7;
  a.extra.ang = (a.extra.ang || 0) + a.extra.vel * dt;
  p.torso.rotation.x = a.extra.ang - (s.hitJolt ?? 0) * 0.5;
  p.torso.rotation.z = Math.sin(time * 0.9 + a.seed) * 0.015;
  p.head.rotation.y = Math.sin(time * 0.6 + a.seed) * 0.08;
  p.head.rotation.x = a.extra.ang * 0.6;
}

function animPortal(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const target = s.active === false ? 0 : 1;
  a.active = damp(a.active, target, 3, dt);
  const level = THREE.MathUtils.lerp(rig.meta.standbyLevel, 1, a.active);
  const spin = THREE.MathUtils.lerp(0.22, 1, a.active) * (s.speed ?? 1);
  p.ringOuter.rotation.z += dt * 0.85 * spin;
  p.ringMid.rotation.z -= dt * 1.35 * spin;
  p.ringMid.rotation.y = Math.sin(time * 1.4) * 0.26 * a.active;
  if (p.ringInner) {
    p.ringInner.rotation.z += dt * 1.95 * spin;
    p.ringInner.rotation.x = Math.cos(time * 1.7) * 0.32 * a.active;
  }
  p.orbit.rotation.z -= dt * 0.6 * spin;
  p.swirl.rotation.z -= dt * 1.6 * spin;
  const shimmer = 0.85 + Math.sin(time * 3.4) * 0.15;
  for (const layer of rig.meta.layers) {
    layer.material.opacity = layer.material.userData.activeOpacity * level * shimmer;
  }
  rig.meta.swirlMat.opacity = rig.meta.swirlMat.userData.activeOpacity * level;
  for (const mo of rig.motes) mo.points.material.opacity = mo.points.material.userData.baseOpacity * level;
  updateMotes(rig, dt, 0.4 + a.active * 0.8);
  if (p.icon) {
    p.icon.rotation.y += dt * 1.2;
    p.iconRoot.position.y = p.iconRoot.userData.restPos.y + Math.sin(time * 2.2) * 0.08;
    rig.meta.iconMat.opacity = rig.meta.iconMat.userData.baseOpacity * (0.35 + 0.65 * a.active);
  }
}

function animForge(rig, s, dt, time) {
  const p = rig.pivots;
  const active = s.active !== false;
  p.holo.visible = active;
  if (active) {
    p.prism.rotation.y += dt * 2.2;
    p.prism.rotation.x = Math.sin(time * 2.4) * 0.25;
    p.halo.rotation.z -= dt * 1.5;
    p.halo.rotation.y = Math.cos(time * 2.0) * 0.22;
    p.runes.rotation.y += dt * 1.1;
    p.holo.position.y = 1.85 + Math.sin(time * 3.4) * 0.1;
  }
  for (const mo of rig.motes) mo.points.visible = active;
  if (active) updateMotes(rig, dt);
}

function animTerminal(rig, s, dt, time) {
  const p = rig.pivots;
  if (p.icon) {
    p.icon.rotation.y += dt * 1.15;
    p.iconRoot.position.y = p.iconRoot.userData.restPos.y + Math.sin(time * 2.3) * 0.11;
  }
  if (p.helix) p.helix.rotation.y -= dt * 1.6;
  if (p.ring) {
    p.ring.rotation.z += dt * 1.4;
    p.ring.rotation.y = Math.sin(time * 1.5) * 0.3;
  }
  const holo = rig.mats && rig.mats.holo;
  if (holo && holo.userData.baseOpacity !== undefined) {
    holo.opacity = holo.userData.baseOpacity * (0.82 + Math.sin(time * 11) * 0.06 + (Math.random() < 0.02 ? -0.3 : 0));
  }
  pulseCores(rig, 1 + Math.sin(time * 2.6) * 0.12);
}

function animBeam(rig, s, dt, time) {
  const a = rig.anim;
  const layers = rig.meta.layers;
  const pulse = 0.88 + Math.sin(time * 3.2 + a.seed) * 0.12;
  for (let i = 0; i < layers.length; i++) {
    layers[i].rotation.y += dt * (0.6 + i * 0.4);
    layers[i].material.opacity = layers[i].material.userData.baseOpacity * pulse;
  }
  if (rig.meta.ring) {
    const b = rig.meta.ring.userData.baseScale;
    const sc = b * (1 + Math.sin(time * 4 + a.seed) * 0.08);
    rig.meta.ring.scale.set(sc, 1, sc);
  }
  updateMotes(rig, dt);
}

function animPlayerAvatar(rig, s, dt, time) {
  const a = rig.anim;
  const p = rig.pivots;
  const isDowned = Boolean(s.downed);
  const isDashing = Boolean(s.isDashing);
  const pitch = THREE.MathUtils.clamp(s.aimPitch ?? 0, -0.95, 0.95);

  const w = walkGait(
    rig,
    { ...s, moveSpeed: isDowned ? (s.moveSpeed ?? 0) * 0.35 : s.moveSpeed ?? 0 },
    dt,
    isDashing ? 16 : 10.5
  );
  const ph = a.phase;

  // Smooth kneel/crawl posture when DOWNED vs upright Breacher combat stance
  a.extra.downBlend = damp(a.extra.downBlend ?? 0, isDowned ? 1 : 0, 10, dt);
  const db = a.extra.downBlend;

  const bob = Math.abs(Math.sin(ph)) * 0.045 * w * (1 - db);
  p.hips.position.y = THREE.MathUtils.lerp(0.92 + bob, 0.46, db);

  if (db > 0.5) {
    p.hipL.rotation.x = damp(p.hipL.rotation.x, 1.05, 10, dt);
    p.kneeL.rotation.x = damp(p.kneeL.rotation.x, -1.35, 10, dt);
    p.hipR.rotation.x = damp(p.hipR.rotation.x, -0.35, 10, dt);
    p.kneeR.rotation.x = damp(p.kneeR.rotation.x, -1.25, 10, dt);
  } else {
    p.hipL.rotation.x = Math.sin(ph) * 0.52 * w;
    p.hipR.rotation.x = Math.sin(ph + Math.PI) * 0.52 * w;
    p.kneeL.rotation.x = -Math.max(0, Math.sin(ph + Math.PI * 0.5)) * 0.58 * w;
    p.kneeR.rotation.x = -Math.max(0, Math.sin(ph + Math.PI * 1.5)) * 0.58 * w;
  }

  const dashLean = isDashing ? -0.24 : 0;
  p.torso.rotation.x = damp(p.torso.rotation.x, dashLean - db * 0.48 + pitch * 0.18, 12, dt);
  p.torso.rotation.y = Math.sin(ph) * 0.05 * w * (1 - db);

  p.head.rotation.x = damp(p.head.rotation.x, pitch * 0.68 + db * 0.25, 14, dt);
  p.head.rotation.y = Math.sin(time * 1.2 + a.seed) * 0.04 * (1 - w);

  const armAim = isDowned ? -0.45 : pitch * 0.82 + a.kick * 0.22;
  p.gunArms.rotation.x = damp(p.gunArms.rotation.x, armAim, 16, dt);
  p.gunArms.position.z = a.kick * 0.06;

  pulseCores(rig, isDashing ? 1.65 : isDowned ? 0.55 + Math.sin(time * 7) * 0.25 : 1.0 + a.kick * 0.45);
}

const ANIMATORS = {
  HOVER_DRONE: animDrone,
  SLAG_BOMBARDIER: animDrone,
  AEGIS_ORB: animAegisOrb,
  STALKER_HOUND: animHound,
  LASER_TURRET: animTurret,
  HEAVY_GOLEM: animGolem,
  SECTOR_BOSS: animBoss,
  PHASE_BLINKER: animBlinker,
  SHOCK_SPIDER: animSpider,
  PULSE_RIFLE: animWeapon,
  ARC_SCATTERGUN: animWeapon,
  RAIL_REVOLVER: animWeapon,
  TARGET_DUMMY: animDummy,
  RIFT_PORTAL: animPortal,
  FORGE_ANVIL: animForge,
  VENDOR_TERMINAL: animTerminal,
  LIGHT_BEAM: animBeam,
  PLAYER_AVATAR: animPlayerAvatar,
};

/**
 * Drives a rig for one frame.
 * state: {
 *   time, moveSpeed (0..1+), strafe (-1..1), telegraph (0..1), fireImpulse (one-frame 0..1),
 *   slamImpulse (bool), hitJolt, aimPitch, slowMult, reload (0..1 or -1), blink (0..1),
 *   active (portals/forge), hitImpulse (dummies), isDashing, downed
 * }
 */
export function animateRig(rig, state = {}, dt = 1 / 60) {
  if (!rig) return;
  const step = Math.min(Math.max(dt, 0), 0.05);
  const a = rig.anim;
  a.t += step;
  const time = state.time ?? a.t;
  if (state.fireImpulse) a.kick = Math.min(1, a.kick + state.fireImpulse);
  a.kick *= Math.exp(-step * 9);
  if (state.hitJolt !== undefined) a.jolt = state.hitJolt;
  const s = { telegraph: 0, ...state };
  const fn = ANIMATORS[rig.kind];
  if (fn) fn(rig, s, step, time);
}

// ---------------------------------------------------------------------------
// 3RD-PERSON CO-OP BREACHER PLAYER AVATAR RIG (Phase 5)
// ---------------------------------------------------------------------------

const AVATAR_WEAPONS = ['PULSE_RIFLE', 'ARC_SCATTERGUN', 'RAIL_REVOLVER'];

/**
 * Builds a detailed 3D cyber-voxel Breacher character model for remote co-op teammates:
 * - Articulated walking legs, armored torso + dorsal dash thrusters, glowing visor helmet,
 *   and held 3D voxel weapon (`PULSE_RIFLE` | `ARC_SCATTERGUN` | `RAIL_REVOLVER`) facing `-Z`.
 * - Includes floating overhead Nameplate + Shield/HP bar sprite and 3.0m 3D Downed/Revive ring.
 */
export function createPlayerAvatarRig(accentColor = '#00f2ff', weaponId = 'PULSE_RIFLE') {
  const carbon = createCarbonMaterial(0x1b2230);
  const gunmetal = createGunmetalMaterial(0x637089);
  const trim = createTrimMaterial(accentColor, 0.9, accentColor);
  const visor = createCoreMaterial(accentColor, 2.05);
  const core = createCoreMaterial(accentColor, 1.75);
  const glove = createCarbonMaterial(0x131720);

  const mats = { carbon, gunmetal, trim, visor, core, glove };
  const rig = makeRig(RIG_KINDS.PLAYER_AVATAR, mats);
  rig.ownedMaterials.push(carbon, gunmetal, trim, visor, core, glove);

  // Pelvis & Articulated Armored Walking Legs (facing local -Z to match camera yaw)
  const hips = piv(rig, rig.root, 'hips', 0, 0.92, 0);
  part(rig, hips, 0.46, 0.18, 0.28, 0, 0, 0, carbon);
  part(rig, hips, 0.24, 0.14, 0.31, 0, -0.02, 0, gunmetal);

  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const hip = piv(rig, hips, `hip${tag}`, side * 0.16, -0.06, 0);
    part(rig, hip, 0.18, 0.42, 0.2, 0, -0.2, 0, gunmetal);
    part(rig, hip, 0.2, 0.12, 0.22, 0, -0.38, -0.02, carbon);
    part(rig, hip, 0.08, 0.08, 0.04, 0, -0.38, -0.13, trim, { shadow: false });

    const knee = piv(rig, hip, `knee${tag}`, 0, -0.42, 0);
    part(rig, knee, 0.16, 0.38, 0.18, 0, -0.19, 0, carbon);
    part(rig, knee, 0.18, 0.22, 0.2, 0, -0.24, 0.01, gunmetal);
    // Chunky Breacher Boot extending slightly toward -Z
    part(rig, knee, 0.2, 0.12, 0.3, 0, -0.4, -0.04, glove);
    part(rig, knee, 0.18, 0.04, 0.06, 0, -0.36, -0.19, trim, { shadow: false });
  }

  // Armored Breacher Torso, Chest Reactor Core, Stepped Pauldrons & Dorsal Thruster Pack
  const torso = piv(rig, hips, 'torso', 0, 0.08, 0);
  part(rig, torso, 0.44, 0.22, 0.26, 0, 0.12, 0, carbon);
  part(rig, torso, 0.56, 0.42, 0.34, 0, 0.42, 0, gunmetal);
  part(rig, torso, 0.44, 0.26, 0.06, 0, 0.44, -0.18, carbon);
  // Glowing front chest reactor cell & collar trim
  part(rig, torso, 0.18, 0.14, 0.06, 0, 0.44, -0.2, core, { shadow: false });
  part(rig, torso, 0.52, 0.06, 0.32, 0, 0.64, 0, trim);

  // Dorsal Exo-Dash Jump Pack
  part(rig, torso, 0.38, 0.38, 0.16, 0, 0.42, 0.22, carbon);
  part(rig, torso, 0.32, 0.12, 0.18, 0, 0.54, 0.23, gunmetal);
  for (const side of [-1, 1]) {
    part(rig, torso, 0.1, 0.16, 0.1, side * 0.11, 0.24, 0.26, gunmetal);
    part(rig, torso, 0.08, 0.06, 0.08, side * 0.11, 0.15, 0.26, core, { shadow: false });
    // Stepped Shoulder Pauldrons
    part(rig, torso, 0.22, 0.2, 0.32, side * 0.38, 0.54, 0, gunmetal);
    part(rig, torso, 0.24, 0.05, 0.34, side * 0.38, 0.65, 0, trim, { shadow: false });
  }

  // Tactical Breacher Helmet & Glowing Panoramic Visor (facing -Z)
  const head = piv(rig, torso, 'head', 0, 0.72, 0);
  part(rig, head, 0.18, 0.1, 0.18, 0, 0.04, 0, carbon);
  part(rig, head, 0.34, 0.32, 0.36, 0, 0.22, 0, gunmetal);
  part(rig, head, 0.36, 0.08, 0.38, 0, 0.36, 0, carbon);
  // Glowing Panoramic Visor across -Z helmet face
  part(rig, head, 0.28, 0.11, 0.05, 0, 0.22, -0.18, visor, { shadow: false });
  for (const side of [-1, 1]) {
    part(rig, head, 0.06, 0.14, 0.14, side * 0.19, 0.22, 0.02, carbon);
  }
  // Right-side comms whip antenna
  part(rig, head, 0.03, 0.24, 0.03, 0.17, 0.46, 0.1, gunmetal, { shadow: false });
  part(rig, head, 0.05, 0.05, 0.05, 0.17, 0.58, 0.1, core, { shadow: false });

  // Dual Arms & Held 3D Weapon Mount (pitches cleanly with remote player's aimPitch)
  const gunArms = piv(rig, torso, 'gunArms', 0, 0.48, 0);
  // Right firing arm
  part(rig, gunArms, 0.14, 0.28, 0.14, 0.34, -0.12, -0.04, carbon, { rx: 0.55 });
  part(rig, gunArms, 0.13, 0.13, 0.26, 0.26, -0.18, -0.24, glove, { ry: 0.18 });
  // Left support arm reaching across to barrel shroud
  part(rig, gunArms, 0.14, 0.28, 0.14, -0.34, -0.12, -0.06, carbon, { rx: 0.65 });
  part(rig, gunArms, 0.13, 0.13, 0.32, -0.14, -0.18, -0.34, glove, { ry: -0.38 });

  attachContact(rig, 0.72, accentColor, 0.52);
  rig.meta.coreMats.push(core, visor);
  finalizeRig(rig);

  // Attach swappable 3rd-person weapon rigs onto gunArms
  const weaponMats = createViewmodelMaterials();
  weaponMats.core.color.set(accentColor);
  weaponMats.core.emissive.set(accentColor);
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.18, -0.14, -0.38);
  weaponMount.scale.setScalar(1.52);
  gunArms.add(weaponMount);

  const weaponRigs = {};
  for (const arch of AVATAR_WEAPONS) {
    const wRig = buildWeaponRig(arch, weaponMats, { withHand: false });
    wRig.root.visible = false;
    weaponMount.add(wRig.root);
    weaponRigs[arch] = wRig;
  }

  const muzzleTip = new THREE.Object3D();
  muzzleTip.position.set(0, 0.025, -0.58);
  weaponMount.add(muzzleTip);

  // 3.0m Co-op Downed / Revive Floor Ring (hidden unless downed === true)
  const reviveGroup = new THREE.Group();
  reviveGroup.position.y = 0.06;
  reviveGroup.visible = false;
  rig.root.add(reviveGroup);

  const revOuterGeom = new THREE.RingGeometry(2.82, 3.0, 36);
  const revOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff5252,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const revOuterMesh = new THREE.Mesh(revOuterGeom, revOuterMat);
  revOuterMesh.rotation.x = Math.PI * 0.5;
  reviveGroup.add(revOuterMesh);

  const revFillGeom = new THREE.CircleGeometry(2.95, 36);
  const revFillMat = new THREE.MeshBasicMaterial({
    color: 0x00ff88,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const revFillMesh = new THREE.Mesh(revFillGeom, revFillMat);
  revFillMesh.rotation.x = Math.PI * 0.5;
  revFillMesh.scale.setScalar(0.01);
  reviveGroup.add(revFillMesh);

  // Floating Nameplate + Shield/HP Bar Sprite
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 288;
  hudCanvas.height = 92;
  const hudCtx = hudCanvas.getContext('2d');
  const hudTex = new THREE.CanvasTexture(hudCanvas);
  hudTex.colorSpace = THREE.SRGBColorSpace;
  hudTex.minFilter = THREE.LinearFilter;
  const hudMat = new THREE.SpriteMaterial({
    map: hudTex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const hudSprite = new THREE.Sprite(hudMat);
  hudSprite.renderOrder = 950;
  hudSprite.position.set(0, 2.34, 0);
  hudSprite.scale.set(2.15, 0.68, 1);
  rig.root.add(hudSprite);

  let currentWeaponId = '';
  let lastHudSignature = '';

  const setWeapon = (nextWeaponId = 'PULSE_RIFLE') => {
    const resolved = AVATAR_WEAPONS.includes(nextWeaponId) ? nextWeaponId : 'PULSE_RIFLE';
    if (resolved === currentWeaponId) return;
    currentWeaponId = resolved;
    for (const arch of AVATAR_WEAPONS) {
      weaponRigs[arch].root.visible = arch === resolved;
    }
  };

  const setElementTint = (hex = accentColor) => {
    if (!hex) return;
    weaponMats.core.color.set(hex);
    weaponMats.core.emissive.set(hex);
    core.color.set(hex);
    core.emissive.set(hex);
  };

  const updateHud = ({
    name = 'BREACHER',
    hp = 100,
    maxHp = 100,
    shield = 75,
    maxShield = 75,
    downed = false,
    reviveProgress = 0,
    isHost = false,
  } = {}) => {
    const cleanHp = Math.max(0, Math.ceil(hp));
    const cleanShield = Math.max(0, Math.ceil(shield));
    const revPct = Math.round(clamp01(reviveProgress) * 100);
    const sig = `${name}|${cleanHp}/${maxHp}|${cleanShield}/${maxShield}|${downed ? 1 : 0}|${revPct}|${isHost ? 1 : 0}`;
    if (sig === lastHudSignature) return;
    lastHudSignature = sig;

    const w = hudCanvas.width;
    const h = hudCanvas.height;
    hudCtx.clearRect(0, 0, w, h);

    hudCtx.fillStyle = 'rgba(7, 12, 22, 0.88)';
    hudCtx.fillRect(8, 8, w - 16, h - 16);
    hudCtx.strokeStyle = downed ? '#ff5252' : accentColor;
    hudCtx.lineWidth = 2.5;
    hudCtx.strokeRect(8, 8, w - 16, h - 16);

    hudCtx.textAlign = 'center';
    hudCtx.font = '700 17px "Chakra Petch", sans-serif';
    hudCtx.fillStyle = downed ? '#ff8a80' : '#eef6ff';
    const crown = isHost ? '★ ' : '';
    const statusTag = downed
      ? revPct > 0
        ? ` [REVIVING ${revPct}%]`
        : ' [DOWNED]'
      : '';
    hudCtx.fillText(`${crown}${String(name).slice(0, 14).toUpperCase()}${statusTag}`, w * 0.5, 29);

    const bx = 20;
    const bw = w - 40;

    // Shield bar
    const sPct = maxShield > 0 ? clamp01(cleanShield / maxShield) : 0;
    hudCtx.fillStyle = 'rgba(41, 182, 246, 0.18)';
    hudCtx.fillRect(bx, 43, bw, 11);
    hudCtx.fillStyle = '#29b6f6';
    hudCtx.fillRect(bx, 43, bw * sPct, 11);

    // HP / Revive progress bar
    const hPct = downed
      ? clamp01(reviveProgress)
      : maxHp > 0
      ? clamp01(cleanHp / maxHp)
      : 0;
    hudCtx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    hudCtx.fillRect(bx, 60, bw, 14);
    hudCtx.fillStyle = downed ? '#ffb800' : '#00ff88';
    hudCtx.fillRect(bx, 60, bw * hPct, 14);

    hudTex.needsUpdate = true;
  };

  setWeapon(weaponId);
  updateHud({ name: 'BREACHER' });

  return {
    root: rig.root,
    rig,
    muzzleTip,
    reviveGroup,
    setWeapon,
    setElementTint,
    updateHud,
    getMuzzleWorldPos(out = new THREE.Vector3()) {
      rig.root.updateMatrixWorld(true);
      return muzzleTip.getWorldPosition(out);
    },
    update(stateOrDt = {}, dtOrElapsed = 1 / 60, maybeState = null) {
      const state =
        typeof stateOrDt === 'number'
          ? { ...(maybeState || {}), time: dtOrElapsed }
          : stateOrDt || {};
      const dt = typeof stateOrDt === 'number' ? stateOrDt : dtOrElapsed;
      animateRig(rig, state, dt);
      const isDowned = Boolean(state.downed);
      reviveGroup.visible = isDowned;
      if (isDowned) {
        const prog = clamp01(state.reviveProgress ?? 0);
        const t = state.time ?? rig.anim.t;
        revOuterMat.color.setHex(prog > 0.01 ? 0x00ff88 : 0xff5252);
        revOuterMat.opacity = 0.55 + Math.sin(t * 7.5) * 0.3;
        revFillMesh.visible = prog > 0.01;
        revFillMesh.scale.setScalar(Math.max(0.02, prog));
        hudSprite.position.y = 1.78;
      } else {
        hudSprite.position.y = 2.34;
      }
    },
    dispose() {
      for (const arch of AVATAR_WEAPONS) {
        disposeRig(weaponRigs[arch]);
      }
      for (const m of Object.values(weaponMats)) {
        if (m && typeof m.dispose === 'function') m.dispose();
      }
      revOuterGeom.dispose();
      revOuterMat.dispose();
      revFillGeom.dispose();
      revFillMat.dispose();
      hudTex.dispose();
      hudMat.dispose();
      disposeRig(rig);
    },
  };
}

// ---------------------------------------------------------------------------
// InstancedMesh Environmental Scenery Geometry Library & Hazard Canister Rigs
// ---------------------------------------------------------------------------

function makeBoxPart(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  if (x || y || z) {
    g.translate(x, y, z);
  }
  return g;
}

function mergePartList(parts) {
  if (!parts || parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Returns cached `{ body, glow }` merged BufferGeometries for `THREE.InstancedMesh`
 * architectural and biome-storytelling props. Geometries are marked `userData.shared = true`
 * and cached once for the lifetime of the app so room transitions allocate zero prop geometry.
 */
export function getSceneryBatchGeometries() {
  return {
    // 1. Overhead Cable Tray (3.8m span ladder rack + dual conduit pipes + neon trace)
    cableTray: {
      body: cachedGeom('SCEN_CABLE_BODY', () =>
        mergePartList([
          makeBoxPart(3.8, 0.1, 0.12, 0, 0, -0.44),
          makeBoxPart(3.8, 0.1, 0.12, 0, 0, 0.44),
          makeBoxPart(0.12, 0.08, 0.96, -1.5, -0.02, 0),
          makeBoxPart(0.12, 0.08, 0.96, -0.5, -0.02, 0),
          makeBoxPart(0.12, 0.08, 0.96, 0.5, -0.02, 0),
          makeBoxPart(0.12, 0.08, 0.96, 1.5, -0.02, 0),
          makeBoxPart(0.1, 0.55, 0.1, -1.5, 0.28, -0.42),
          makeBoxPart(0.1, 0.55, 0.1, 1.5, 0.28, -0.42),
          makeBoxPart(0.1, 0.55, 0.1, -1.5, 0.28, 0.42),
          makeBoxPart(0.1, 0.55, 0.1, 1.5, 0.28, 0.42),
          makeBoxPart(3.76, 0.14, 0.16, 0, 0.08, -0.18),
          makeBoxPart(3.76, 0.12, 0.14, 0, 0.07, 0.16),
        ])
      ),
      glow: cachedGeom('SCEN_CABLE_GLOW', () =>
        mergePartList([
          makeBoxPart(3.72, 0.05, 0.06, 0, -0.04, 0),
          makeBoxPart(0.18, 0.07, 0.22, -1.0, 0.09, -0.18),
          makeBoxPart(0.18, 0.07, 0.22, 1.0, 0.09, -0.18),
        ])
      ),
    },

    // 2. Floor Grating Trim (3.2m ribbed deck plate + corner status pips)
    floorGratingTrim: {
      body: cachedGeom('SCEN_GRATE_BODY', () =>
        mergePartList([
          makeBoxPart(3.2, 0.05, 0.14, 0, 0.025, -0.48),
          makeBoxPart(3.2, 0.05, 0.14, 0, 0.025, 0.48),
          makeBoxPart(0.14, 0.05, 0.84, -1.53, 0.025, 0),
          makeBoxPart(0.14, 0.05, 0.84, 1.53, 0.025, 0),
          makeBoxPart(0.1, 0.04, 0.84, -0.9, 0.02, 0),
          makeBoxPart(0.1, 0.04, 0.84, -0.3, 0.02, 0),
          makeBoxPart(0.1, 0.04, 0.84, 0.3, 0.02, 0),
          makeBoxPart(0.1, 0.04, 0.84, 0.9, 0.02, 0),
        ])
      ),
      glow: cachedGeom('SCEN_GRATE_GLOW', () =>
        mergePartList([
          makeBoxPart(0.24, 0.04, 0.06, -1.25, 0.04, -0.48),
          makeBoxPart(0.24, 0.04, 0.06, 1.25, 0.04, -0.48),
          makeBoxPart(0.24, 0.04, 0.06, -1.25, 0.04, 0.48),
          makeBoxPart(0.24, 0.04, 0.06, 1.25, 0.04, 0.48),
        ])
      ),
    },

    // 3. Angled Wall Buttress (sloped heavy structural rib + glowing spine, local +Z faces into room)
    wallButtress: {
      body: cachedGeom('SCEN_BUTTRESS_BODY', () =>
        mergePartList([
          makeBoxPart(0.92, 0.65, 1.35, 0, 0.325, 0.58),
          makeBoxPart(0.74, 4.6, 0.68, 0, 2.3, 0.28),
          makeBoxPart(0.58, 2.8, 0.46, 0, 1.75, 0.72, -0.32, 0, 0),
          makeBoxPart(0.86, 0.38, 0.88, 0, 4.55, 0.36),
        ])
      ),
      glow: cachedGeom('SCEN_BUTTRESS_GLOW', () =>
        mergePartList([
          makeBoxPart(0.1, 2.55, 0.08, 0, 1.82, 0.96, -0.32, 0, 0),
          makeBoxPart(0.46, 0.09, 0.1, 0, 4.55, 0.82),
        ])
      ),
    },

    // 4. Ventilation Duct (chunky wall/ceiling HVAC duct + louvered vents)
    ventDuct: {
      body: cachedGeom('SCEN_DUCT_BODY', () =>
        mergePartList([
          makeBoxPart(3.5, 0.74, 0.78, 0, 0, 0),
          makeBoxPart(0.16, 0.88, 0.92, -1.55, 0, 0),
          makeBoxPart(0.16, 0.88, 0.92, 0, 0, 0),
          makeBoxPart(0.16, 0.88, 0.92, 1.55, 0, 0),
          makeBoxPart(0.95, 0.1, 0.08, -0.78, 0.16, 0.41),
          makeBoxPart(0.95, 0.1, 0.08, -0.78, 0.0, 0.41),
          makeBoxPart(0.95, 0.1, 0.08, -0.78, -0.16, 0.41),
          makeBoxPart(0.95, 0.1, 0.08, 0.78, 0.16, 0.41),
          makeBoxPart(0.95, 0.1, 0.08, 0.78, 0.0, 0.41),
          makeBoxPart(0.95, 0.1, 0.08, 0.78, -0.16, 0.41),
        ])
      ),
      glow: cachedGeom('SCEN_DUCT_GLOW', () =>
        mergePartList([
          makeBoxPart(0.1, 0.24, 0.06, 0, 0, 0.45),
          makeBoxPart(0.55, 0.05, 0.05, -0.78, -0.3, 0.4),
          makeBoxPart(0.55, 0.05, 0.05, 0.78, -0.3, 0.4),
        ])
      ),
    },

    // 5. Supply Crate Cluster (armored cargo crate + side lockbox, ~1.5x1.1x1.2m)
    supplyCrate: {
      body: cachedGeom('SCEN_CRATE_BODY', () =>
        mergePartList([
          makeBoxPart(1.15, 0.92, 1.05, -0.2, 0.46, 0),
          makeBoxPart(1.23, 0.12, 1.13, -0.2, 0.1, 0),
          makeBoxPart(1.23, 0.12, 1.13, -0.2, 0.86, 0),
          makeBoxPart(0.68, 0.58, 0.72, 0.62, 0.29, 0.12, 0, 0.18, 0),
          makeBoxPart(0.54, 0.36, 0.52, -0.22, 1.1, -0.06, 0, -0.12, 0),
        ])
      ),
      glow: cachedGeom('SCEN_CRATE_GLOW', () =>
        mergePartList([
          makeBoxPart(0.32, 0.08, 0.06, -0.2, 0.54, 0.54),
          makeBoxPart(0.32, 0.08, 0.06, -0.2, 0.54, -0.54),
          makeBoxPart(0.18, 0.06, 0.06, 0.62, 0.38, 0.49, 0, 0.18, 0),
        ])
      ),
    },

    // 6. Slow-Rotating Ceiling Turbine (6-vane exhaust rotor, radius ~2.1m)
    ceilingTurbine: {
      body: cachedGeom('SCEN_TURBINE_BODY', () => {
        const parts = [makeBoxPart(0.76, 0.42, 0.76, 0, 0, 0)];
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const cx = Math.cos(ang) * 1.18;
          const cz = Math.sin(ang) * 1.18;
          parts.push(makeBoxPart(1.75, 0.09, 0.38, cx, 0, cz, 0.24, -ang, 0));
        }
        return mergePartList(parts);
      }),
      glow: cachedGeom('SCEN_TURBINE_GLOW', () =>
        mergePartList([
          makeBoxPart(0.42, 0.12, 0.42, 0, -0.22, 0),
        ])
      ),
    },

    // 7. Flickering Status Beacon (armored bracket + glowing warning prism)
    statusBeacon: {
      body: cachedGeom('SCEN_BEACON_BODY', () =>
        mergePartList([
          makeBoxPart(0.34, 0.42, 0.24, 0, 0, 0),
          makeBoxPart(0.4, 0.08, 0.3, 0, 0.18, 0.02),
          makeBoxPart(0.4, 0.08, 0.3, 0, -0.18, 0.02),
        ])
      ),
      glow: cachedGeom('SCEN_BEACON_GLOW', () =>
        mergePartList([
          makeBoxPart(0.22, 0.24, 0.2, 0, 0, 0.1),
        ])
      ),
    },

    // 8. DATA_VAULT — Server Monolith (3.5m tall mainframe rack + multi-row data LEDs)
    serverMonolith: {
      body: cachedGeom('SCEN_SERVER_BODY', () =>
        mergePartList([
          makeBoxPart(1.36, 0.24, 0.96, 0, 0.12, 0),
          makeBoxPart(1.18, 3.25, 0.82, 0, 1.84, 0),
          makeBoxPart(0.12, 3.1, 0.9, -0.58, 1.8, 0),
          makeBoxPart(0.12, 3.1, 0.9, 0.58, 1.8, 0),
          makeBoxPart(1.28, 0.2, 0.9, 0, 3.52, 0),
        ])
      ),
      glow: cachedGeom('SCEN_SERVER_GLOW', () => {
        const leds = [];
        for (let r = 0; r < 6; r++) {
          const y = 0.65 + r * 0.46;
          leds.push(makeBoxPart(0.78, 0.07, 0.06, 0, y, 0.42));
          leds.push(makeBoxPart(0.78, 0.07, 0.06, 0, y, -0.42));
        }
        leds.push(makeBoxPart(0.06, 2.7, 0.08, -0.62, 1.85, 0.36));
        leds.push(makeBoxPart(0.06, 2.7, 0.08, 0.62, 1.85, 0.36));
        return mergePartList(leds);
      }),
    },

    // 9. DATA_VAULT — Data Terminal Lectern
    dataTerminal: {
      body: cachedGeom('SCEN_TERM_BODY', () =>
        mergePartList([
          makeBoxPart(0.95, 0.18, 0.76, 0, 0.09, 0),
          makeBoxPart(0.62, 0.96, 0.52, 0, 0.64, -0.05),
          makeBoxPart(0.92, 0.14, 0.64, 0, 1.15, 0.04, 0.38, 0, 0),
        ])
      ),
      glow: cachedGeom('SCEN_TERM_GLOW', () =>
        mergePartList([
          makeBoxPart(0.76, 0.05, 0.44, 0, 1.21, 0.05, 0.38, 0, 0),
          makeBoxPart(0.72, 0.42, 0.04, 0, 1.56, -0.14, 0.15, 0, 0),
        ])
      ),
    },

    // 10. ALIEN_SANCTUM — Floating Crystal Formation (carved plinth + angled crystal shards)
    crystalCluster: {
      body: cachedGeom('SCEN_CRYSTAL_BODY', () =>
        mergePartList([
          makeBoxPart(1.38, 0.26, 1.38, 0, 0.13, 0),
          makeBoxPart(0.98, 0.24, 0.98, 0, 0.36, 0, 0, 0.4, 0),
        ])
      ),
      glow: cachedGeom('SCEN_CRYSTAL_GLOW', () =>
        mergePartList([
          makeBoxPart(0.32, 1.75, 0.32, 0, 1.45, 0, 0.06, 0.35, -0.04),
          makeBoxPart(0.24, 1.25, 0.24, -0.34, 1.18, 0.18, 0.18, 0.2, 0.26),
          makeBoxPart(0.24, 1.18, 0.24, 0.36, 1.12, -0.16, -0.2, 0.5, -0.24),
          makeBoxPart(0.18, 0.88, 0.18, 0.14, 0.98, 0.34, 0.28, 0.1, -0.14),
          makeBoxPart(0.18, 0.84, 0.18, -0.22, 0.96, -0.32, -0.26, 0.4, 0.18),
        ])
      ),
    },

    // 11. ALIEN_SANCTUM — Ancient Carved Pylon
    ancientPylon: {
      body: cachedGeom('SCEN_PYLON_BODY', () =>
        mergePartList([
          makeBoxPart(1.34, 0.38, 1.34, 0, 0.19, 0),
          makeBoxPart(0.96, 3.3, 0.96, 0, 2.0, 0),
          makeBoxPart(1.16, 0.32, 1.16, 0, 3.74, 0),
          makeBoxPart(0.66, 0.58, 0.66, 0, 4.18, 0, 0, 0.78, 0),
        ])
      ),
      glow: cachedGeom('SCEN_PYLON_GLOW', () =>
        mergePartList([
          makeBoxPart(0.12, 2.6, 1.0, 0, 2.05, 0),
          makeBoxPart(1.0, 2.6, 0.12, 0, 2.05, 0),
          makeBoxPart(0.36, 0.36, 0.36, 0, 4.58, 0, 0.4, 0.5, 0.4),
        ])
      ),
    },

    // 12. SLAG_FOUNDRY — Heavy Industrial Pipe Manifold
    industrialPipe: {
      body: cachedGeom('SCEN_PIPE_BODY', () =>
        mergePartList([
          makeBoxPart(0.46, 4.2, 0.46, -0.36, 2.1, 0),
          makeBoxPart(0.36, 4.2, 0.36, 0.36, 2.1, 0),
          makeBoxPart(1.26, 0.22, 0.64, 0, 0.9, 0),
          makeBoxPart(1.26, 0.22, 0.64, 0, 2.4, 0),
          makeBoxPart(1.26, 0.22, 0.64, 0, 3.7, 0),
        ])
      ),
      glow: cachedGeom('SCEN_PIPE_GLOW', () =>
        mergePartList([
          makeBoxPart(0.5, 0.18, 0.5, -0.36, 1.65, 0),
          makeBoxPart(0.5, 0.18, 0.5, -0.36, 3.05, 0),
          makeBoxPart(0.4, 0.14, 0.4, 0.36, 1.65, 0),
        ])
      ),
    },

    // 13. SLAG_FOUNDRY — Chevron Hazard Barrier
    hazardBarrier: {
      body: cachedGeom('SCEN_BARRIER_BODY', () =>
        mergePartList([
          makeBoxPart(2.2, 0.24, 0.72, 0, 0.12, 0),
          makeBoxPart(2.05, 0.78, 0.48, 0, 0.62, 0),
          makeBoxPart(0.24, 1.08, 0.58, -0.92, 0.54, 0),
          makeBoxPart(0.24, 1.08, 0.58, 0.92, 0.54, 0),
        ])
      ),
      glow: cachedGeom('SCEN_BARRIER_GLOW', () =>
        mergePartList([
          makeBoxPart(0.16, 0.52, 0.52, -0.46, 0.64, 0, 0, 0, 0.45),
          makeBoxPart(0.16, 0.52, 0.52, 0.0, 0.64, 0, 0, 0, 0.45),
          makeBoxPart(0.16, 0.52, 0.52, 0.46, 0.64, 0, 0, 0, 0.45),
        ])
      ),
    },

    // 14. REACTOR_CORE — Vertical Plasma Conduit
    plasmaConduit: {
      body: cachedGeom('SCEN_CONDUIT_BODY', () =>
        mergePartList([
          makeBoxPart(1.16, 0.34, 1.16, 0, 0.17, 0),
          makeBoxPart(1.02, 0.24, 1.02, 0, 1.75, 0),
          makeBoxPart(1.02, 0.24, 1.02, 0, 3.35, 0),
          makeBoxPart(1.16, 0.34, 1.16, 0, 4.95, 0),
          makeBoxPart(0.14, 4.8, 0.14, -0.44, 2.55, -0.44),
          makeBoxPart(0.14, 4.8, 0.14, 0.44, 2.55, -0.44),
          makeBoxPart(0.14, 4.8, 0.14, -0.44, 2.55, 0.44),
          makeBoxPart(0.14, 4.8, 0.14, 0.44, 2.55, 0.44),
        ])
      ),
      glow: cachedGeom('SCEN_CONDUIT_GLOW', () =>
        mergePartList([
          makeBoxPart(0.42, 4.65, 0.42, 0, 2.55, 0),
        ])
      ),
    },

    // 15. REACTOR_CORE / Animated — Pulsing Energy Containment Ring (octagonal)
    turbineRing: {
      body: cachedGeom('SCEN_RING_BODY', () => {
        const parts = [];
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          parts.push(
            makeBoxPart(0.42, 0.24, 0.34, Math.cos(ang) * 1.42, 0, Math.sin(ang) * 1.42, 0, -ang, 0)
          );
        }
        return mergePartList(parts);
      }),
      glow: cachedGeom('SCEN_RING_GLOW', () => {
        const parts = [];
        for (let i = 0; i < 8; i++) {
          const ang = ((i + 0.5) / 8) * Math.PI * 2;
          parts.push(
            makeBoxPart(0.76, 0.12, 0.18, Math.cos(ang) * 1.38, 0, Math.sin(ang) * 1.38, 0, -ang, 0)
          );
        }
        return mergePartList(parts);
      }),
    },
  };
}

/**
 * Builds a procedural 3D Destructible Hazard Canister (`'PYRO'` Volatile Barrel or `'CRYO'` Coolant Cell).
 * Includes an invisible raycast hitbox mesh (`hitMesh`) sized for crisp FPS gunplay.
 */
export function buildHazardCanisterRig(kind = 'PYRO') {
  const isCryo = kind === 'CRYO';
  const primaryHex = isCryo ? '#00e5ff' : '#ff5722';
  const shellHex = isCryo ? 0x223349 : 0x3b1e1c;
  const trimHex = isCryo ? 0x7093b5 : 0x8c5a3c;

  const root = new THREE.Group();
  const bodyMat = createCarbonMaterial(shellHex);
  const metalMat = createGunmetalMaterial(trimHex);
  const coreMat = createCoreMaterial(primaryHex, 2.05);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const ownedMaterials = [bodyMat, metalMat, coreMat, hitMat];
  const ownedGeometries = [];

  const addPart = (w, h, d, x, y, z, mat) => {
    const mesh = new THREE.Mesh(boxGeom(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  // Base & top armored end-caps
  addPart(0.76, 0.16, 0.76, 0, 0.08, 0, metalMat);
  addPart(0.76, 0.16, 0.76, 0, 1.34, 0, metalMat);
  addPart(0.64, 0.28, 0.64, 0, 0.28, 0, bodyMat);
  addPart(0.64, 0.28, 0.64, 0, 1.12, 0, bodyMat);

  // Mid waist band + 4 protective vertical cage ribs
  addPart(0.72, 0.14, 0.72, 0, 0.71, 0, metalMat);
  for (const [rx, rz] of [
    [-0.31, -0.31],
    [0.31, -0.31],
    [-0.31, 0.31],
    [0.31, 0.31],
  ]) {
    addPart(0.11, 1.14, 0.11, rx, 0.71, rz, metalMat);
  }

  // Exposed glowing elemental pressure core & top valve beacon
  const coreLower = addPart(0.52, 0.32, 0.52, 0, 0.5, 0, coreMat);
  const coreUpper = addPart(0.52, 0.32, 0.52, 0, 0.92, 0, coreMat);
  addPart(0.28, 0.14, 0.28, 0, 1.48, 0, metalMat);
  const beaconMesh = addPart(0.16, 0.14, 0.16, 0, 1.59, 0, coreMat);

  // Generous invisible hitbox so fast FPS flick-shots connect cleanly
  const hitMesh = new THREE.Mesh(boxGeom(0.98, 1.66, 0.98), hitMat);
  hitMesh.position.set(0, 0.83, 0);
  root.add(hitMesh);

  return {
    root,
    hitMesh,
    coreMat,
    coreMeshes: [coreLower, coreUpper, beaconMesh],
    primaryHex,
    ownedGeometries,
    ownedMaterials,
  };
}


