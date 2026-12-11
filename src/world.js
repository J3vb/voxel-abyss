/**
 * src/world.js
 * Three.js WebGLRenderer + HDR EffectComposer + Sweet-Spot UnrealBloomPass
 * (threshold = 0.92, strength = 0.36, radius = 0.38), downward volumetric-style
 * skylight SpotLights/PointLights, 4-Biome Depth progression:
 *   - Depth 1-3:  DATA_VAULT (Electric Blue)
 *   - Depth 4-6:  ALIEN_SANCTUM (Emerald Green)
 *   - Depth 7-9:  SLAG_FOUNDRY (Molten Orange + glowing lava floor hazard strips)
 *   - Depth 10+:  REACTOR_CORE (Electric Violet/Magenta + central rotating reactor pillar)
 * and dynamic Room Clear Exit Rift / Extract to Hub Portals.
 * Visual pass: soft PCF shadows (r187's PCFShadowMap is the soft Vogel-disk filter; the old
 * PCFSoftShadowMap constant was removed and only logs a warning), procedural bump maps on all
 * voxel surfaces, cool rim fill light, deeper FogExp2 haze in dungeon arenas, and multi-ring
 * additive Rift Portals / Cyber-Forge rigs from `src/models.js`.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BIOMES, ROOM_TEMPLATES, ROOM_TEMPLATE_LABELS } from './config.js';
import {
  createCyberWallTextures,
  createFloorGrateTextures,
  createEmissiveTrimTextures,
  createMoltenLavaTextures,
  createStarfieldSkylightTextures,
} from './textures.js';
import { buildNexusHub } from './hub.js';
import {
  initRigEnvironment,
  buildRiftPortalRig,
  buildForgeAnvilRig,
  animateRig,
  createCarbonMaterial,
  createGunmetalMaterial,
} from './models.js';

const SURFACE_BUMP_SCALE = 0.03;

export function createSeededRng(seedInt = 1337) {
  let a = (Number(seedInt) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getBiomeKeyForDepth(depth = 1) {
  if (depth <= 3) return 'DATA_VAULT';
  if (depth <= 6) return 'ALIEN_SANCTUM';
  if (depth <= 9) return 'SLAG_FOUNDRY';
  return 'REACTOR_CORE';
}

function createPortalSignSprite(lines, borderColor = '#00f2ff') {
  const canvas = document.createElement('canvas');
  canvas.width = 460;
  canvas.height = 108;
  const ctx = canvas.getContext('2d');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const draw = (nextLines, nextColor) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 13, 22, 0.88)';
    ctx.fillRect(6, 6, 448, 96);
    ctx.strokeStyle = nextColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, 448, 96);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#eef6ff';
    ctx.fillText(nextLines[0] || '', 230, 36);

    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillStyle = nextColor;
    ctx.fillText(nextLines[1] || '', 230, 74);
    tex.needsUpdate = true;
  };

  draw(lines, borderColor);

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.75, 0.88, 1);
  return { sprite, tex, mat, updateLines: draw };
}

/**
 * Batches high-density repeating procedural voxel architecture & scenery
 * (railings, stepped pillar bases/capitals, wall buttresses, ceiling ribs/louvers,
 * hanging cable bundles, supply crates, pipes, server blades) into minimal
 * `THREE.InstancedMesh` draw calls while registering exact AABB colliders and
 * leak-free GPU disposal.
 */
class InstancedBatchBuilder {
  constructor(world) {
    this.world = world;
    this.buckets = new Map();
    this.geoms = {};
    this._tmpPos = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpEuler = new THREE.Euler();
    this._tmpScale = new THREE.Vector3();
    this._tmpCenter = new THREE.Vector3();
    this._tmpCorner = new THREE.Vector3();
  }

  _getGeometry(shape) {
    if (this.geoms[shape]) return this.geoms[shape];
    let g;
    if (shape === 'cyl') {
      g = new THREE.CylinderGeometry(0.5, 0.5, 1.0, 10);
    } else if (shape === 'oct') {
      g = new THREE.OctahedronGeometry(0.5, 0);
    } else {
      g = new THREE.BoxGeometry(1.0, 1.0, 1.0);
    }
    this.world._disposableGeometries.add(g);
    this.geoms[shape] = g;
    return g;
  }

  _pushInstance(shape, material, matrix, castShadow, receiveShadow, raycast) {
    if (!material) return;
    const matId = material.uuid;
    const key = `${shape}|${matId}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${raycast ? 1 : 0}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        shape,
        material,
        castShadow: Boolean(castShadow),
        receiveShadow: Boolean(receiveShadow),
        raycast: Boolean(raycast),
        matrices: [],
      };
      this.buckets.set(key, bucket);
    }
    bucket.matrices.push(matrix);
  }

  _pushCollider(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    if (rx === 0 && ry === 0 && rz === 0) {
      this.world.colliders.push(
        new THREE.Box3(
          new THREE.Vector3(x - sx * 0.5, y - sy * 0.5, z - sz * 0.5),
          new THREE.Vector3(x + sx * 0.5, y + sy * 0.5, z + sz * 0.5)
        )
      );
      return;
    }
    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpCenter.set(x, y, z);
    const box = new THREE.Box3();
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    for (const dx of [-hx, hx]) {
      for (const dy of [-hy, hy]) {
        for (const dz of [-hz, hz]) {
          this._tmpCorner.set(dx, dy, dz).applyQuaternion(this._tmpQuat).add(this._tmpCenter);
          box.expandByPoint(this._tmpCorner);
        }
      }
    }
    this.world.colliders.push(box);
  }

  addBox({
    x,
    y,
    z,
    w,
    h,
    d,
    rx = 0,
    ry = 0,
    rz = 0,
    material,
    collide = false,
    raycast = false,
    castShadow = true,
    receiveShadow = true,
  }) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(w, h, d);
    const m = new THREE.Matrix4().compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._pushInstance('box', material, m, castShadow, receiveShadow, raycast);
    if (collide) {
      this._pushCollider(x, y, z, w, h, d, rx, ry, rz);
    }
  }

  addCylinder({
    x,
    y,
    z,
    radius,
    length,
    rx = 0,
    ry = 0,
    rz = 0,
    material,
    collide = false,
    raycast = false,
    castShadow = true,
    receiveShadow = true,
  }) {
    const diam = radius * 2;
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(diam, length, diam);
    const m = new THREE.Matrix4().compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._pushInstance('cyl', material, m, castShadow, receiveShadow, raycast);
    if (collide) {
      this._pushCollider(x, y, z, diam, length, diam, rx, ry, rz);
    }
  }

  addOctahedron({
    x,
    y,
    z,
    sx,
    sy,
    sz,
    rx = 0,
    ry = 0,
    rz = 0,
    material,
    castShadow = false,
    receiveShadow = false,
  }) {
    this._tmpPos.set(x, y, z);
    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpQuat.setFromEuler(this._tmpEuler);
    this._tmpScale.set(sx * 2, sy * 2, sz * 2);
    const m = new THREE.Matrix4().compose(this._tmpPos, this._tmpQuat, this._tmpScale);
    this._pushInstance('oct', material, m, castShadow, receiveShadow, false);
  }

  flush() {
    for (const bucket of this.buckets.values()) {
      const count = bucket.matrices.length;
      if (count === 0) continue;
      const geom = this._getGeometry(bucket.shape);
      const im = new THREE.InstancedMesh(geom, bucket.material, count);
      im.castShadow = bucket.castShadow;
      im.receiveShadow = bucket.receiveShadow;
      for (let i = 0; i < count; i++) {
        im.setMatrixAt(i, bucket.matrices[i]);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();
      this.world.envGroup.add(im);
      this.world._disposableInstancedMeshes.push(im);
      if (bucket.raycast) {
        this.world.raycastMeshes.push(im);
      }
    }
    this.buckets.clear();
  }
}

export class VoxelWorld {
  constructor(canvas) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.graphicsQuality = 'HIGH';
    this._maxPixelRatio = 2;
    const dpr = Math.min(window.devicePixelRatio || 1, this._maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    initRigEnvironment(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / window.innerHeight,
      0.08,
      230
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Post-Processing Pipeline: HDR HalfFloat RenderTarget + Sweet-Spot UnrealBloomPass
    const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.36, // sweet-spot strength
      0.38, // sweet-spot radius
      0.92  // sweet-spot HDR threshold
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Persistent dynamic lights: strong sculptural 3D fill on dark slate voxel masonry
    this.ambientLight = new THREE.AmbientLight(0x2d394e, 1.6);
    this.hemiLight = new THREE.HemisphereLight(0x32415a, 0x0e121a, 2.15);
    this.dirLight = new THREE.DirectionalLight(0xe0ecff, 2.65);
    this.dirLight.position.set(14, 32, 16);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 120;
    const d = 34;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.02;
    this.dirLight.shadow.radius = 3.0;

    this.fillDirLight = new THREE.DirectionalLight(0x6e85ad, 1.05);
    this.fillDirLight.position.set(-18, 20, -14);
    this.scene.add(this.fillDirLight);

    // Cool low rim light from the far (north) end so dark enemy silhouettes get a bright edge
    this.rimLight = new THREE.DirectionalLight(0x8fc4ff, 0.95);
    this.rimLight.position.set(-6, 9, -30);
    this.scene.add(this.rimLight);

    this.viewmodelLight = new THREE.PointLight(0xd8e6ff, 1.35, 3.6, 1.4);
    this.viewmodelLight.position.set(0.32, 0.3, 0.18);
    this.camera.add(this.viewmodelLight);

    this.scene.add(this.ambientLight);
    this.scene.add(this.hemiLight);
    this.scene.add(this.dirLight);

    // Environment containers & tracking sets for leak-free disposal
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.arenaSize = 46;
    this.arenaHalfSize = 23;

    this.colliders = []; // Array<THREE.Box3>
    this.hazardZones = []; // Array<{ box: THREE.Box3, dps: number, element: string }>
    this.raycastMeshes = []; // Array<THREE.Mesh>
    this.targetMeshes = []; // Array<THREE.Mesh> (Target Dummies + Dungeon Enemies)
    this.interactables = []; // Array<{ id, label, position, radius }>
    this.spawnNodes = []; // Array<{ pos: THREE.Vector3, zone: 'GROUND'|'LEDGE'|'FLANK', side: 'LEFT'|'RIGHT'|'CENTER' }>
    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._disposableInstancedMeshes = [];
    this._animatedCallbacks = [];
    this._pointLights = [];
    this._roomClearLights = null;
    this._roomClearSet = null;
    this.hubController = null;
    this._roomExitSpawned = false;

    // Phase 4 / 4.5: Cyber-Forge Pedestal, Overclock Pylon & Procedural Room Template state
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = false;
    this.areExitPortalsActive = false;
    this._cyberForgeController = null;
    this._exitPortalsController = [];
    this.hasOverclockPylon = false;
    this.difficultyTier = 'STANDARD'; // Rift Launch tier for the current run (set by main.js, sent in getRoomDescriptor)
    this.isOverclockActive = false;
    this._overclockController = null;
    this.currentRoomTemplate = 'CENTRAL_CORE';
    this._lastRoomTemplate = null;

    this.currentBiomeKey = 'NEXUS_HUB';
    this.currentLayoutType = 'HUB';
    this.currentDepth = 0;
    this.elapsed = 0;

    window.addEventListener('resize', () => this.onResize());
  }

  _updateShadowBounds(halfExtent = 34, lightY = 32) {
    this.dirLight.position.set(halfExtent * 0.42, lightY, halfExtent * 0.48);
    this.dirLight.shadow.camera.left = -halfExtent;
    this.dirLight.shadow.camera.right = halfExtent;
    this.dirLight.shadow.camera.top = halfExtent;
    this.dirLight.shadow.camera.bottom = -halfExtent;
    this.dirLight.shadow.camera.far = Math.max(115, halfExtent * 3.1);
    this.dirLight.shadow.camera.updateProjectionMatrix();
  }

  /**
   * 'HIGH': calibrated bloom, 2048 sun shadows, up to 2x pixel ratio.
   * 'LOW': bloom pass off, sun shadows off, 1x pixel ratio (for weak GPUs / itch.io iframes).
   * Light count never changes. Toggling castShadow does change the shader variant, so this
   * re-runs _prewarmRoom() to compile the new variants right away (call it from a menu, not mid-fight).
   */
  setGraphicsQuality(quality = 'HIGH') {
    const q = quality === 'LOW' ? 'LOW' : 'HIGH';
    const changed = q !== this.graphicsQuality;
    this.graphicsQuality = q;
    const isHigh = q === 'HIGH';

    this.bloomPass.enabled = isHigh;
    this._maxPixelRatio = isHigh ? 2 : 1;

    const wantShadows = isHigh;
    if (this.dirLight.castShadow !== wantShadows) {
      this.dirLight.castShadow = wantShadows;
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
    }

    this.onResize();
    if (changed) this._prewarmRoom();
    return q;
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this._maxPixelRatio || 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  clearEnvironment() {
    while (this.envGroup.children.length > 0) {
      const child = this.envGroup.children[0];
      this.envGroup.remove(child);
    }

    for (const im of this._disposableInstancedMeshes) im.dispose();
    for (const geom of this._disposableGeometries) geom.dispose();
    for (const mat of this._disposableMaterials) mat.dispose();
    for (const tex of this._disposableTextures) tex.dispose();

    this._disposableInstancedMeshes.length = 0;
    this._disposableGeometries.clear();
    this._disposableMaterials.clear();
    this._disposableTextures.clear();

    this.colliders.length = 0;
    this.hazardZones.length = 0;
    this.raycastMeshes.length = 0;
    this.targetMeshes.length = 0;
    this.interactables.length = 0;
    this.spawnNodes.length = 0;
    this._animatedCallbacks.length = 0;
    this._pointLights.length = 0;
    this.hubController = null;
    this._roomExitSpawned = false;
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = false;
    this.areExitPortalsActive = false;
    this._cyberForgeController = null;
    this._exitPortalsController = [];
    this.hasOverclockPylon = false;
    this.isOverclockActive = false;
    this._overclockController = null;
    this._roomClearLights = null;
    this._roomClearSet = null;
  }

  _trackTexturePair(pair) {
    if (pair.map) this._disposableTextures.add(pair.map);
    if (pair.emissiveMap) this._disposableTextures.add(pair.emissiveMap);
    if (pair.bumpMap) this._disposableTextures.add(pair.bumpMap);
    return pair;
  }

  /**
   * Registers a `src/models.js` rig's own geometries/materials for disposal on room change.
   */
  _trackRig(rig) {
    for (const g of rig.ownedGeometries) this._disposableGeometries.add(g);
    for (const m of rig.ownedMaterials) this._disposableMaterials.add(m);
    return rig;
  }

  _trackMaterial(mat) {
    this._disposableMaterials.add(mat);
    return mat;
  }

  _addBox({
    x,
    y,
    z,
    w,
    h,
    d,
    material,
    collide = true,
    raycast = true,
    castShadow = true,
    receiveShadow = true,
  }) {
    const geom = new THREE.BoxGeometry(w, h, d);
    this._disposableGeometries.add(geom);

    const mesh = new THREE.Mesh(geom, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    this.envGroup.add(mesh);

    if (collide) {
      const box = new THREE.Box3(
        new THREE.Vector3(x - w * 0.5, y - h * 0.5, z - d * 0.5),
        new THREE.Vector3(x + w * 0.5, y + h * 0.5, z + d * 0.5)
      );
      this.colliders.push(box);
    }

    if (raycast) {
      this.raycastMeshes.push(mesh);
    }

    return mesh;
  }

  _buildVoxelRamp({
    startX,
    startZ,
    baseY = 0,
    dirX,
    dirZ,
    width,
    length,
    height,
    steps,
    stepMaterial,
    trimMaterial,
    batcher = null,
  }) {
    const stepLen = length / steps;
    const stepHeight = height / steps;

    for (let i = 0; i < steps; i++) {
      const currentH = baseY + stepHeight * (i + 1);
      const dist = stepLen * (i + 0.5);
      const cx = startX + dirX * dist;
      const cz = startZ + dirZ * dist;
      // Slight 0.02m overlap along travel axis eliminates micro-seam gaps at high dash speeds
      const w = dirX !== 0 ? stepLen + (i < steps - 1 ? 0.02 : 0) : width;
      const d = dirZ !== 0 ? stepLen + (i < steps - 1 ? 0.02 : 0) : width;

      if (batcher) {
        batcher.addBox({
          x: cx,
          y: currentH * 0.5,
          z: cz,
          w,
          h: currentH,
          d,
          material: stepMaterial,
          collide: true,
          raycast: true,
          castShadow: true,
          receiveShadow: true,
        });
      } else {
        this._addBox({
          x: cx,
          y: currentH * 0.5,
          z: cz,
          w,
          h: currentH,
          d,
          material: stepMaterial,
        });
      }

      if (i % 2 === 1 || i === steps - 1) {
        const edgeThickness = 0.08;
        const ew = dirX !== 0 ? edgeThickness : width + 0.04;
        const ed = dirZ !== 0 ? edgeThickness : width + 0.04;
        const ex = cx - dirX * (stepLen * 0.5 - edgeThickness * 0.4);
        const ez = cz - dirZ * (stepLen * 0.5 - edgeThickness * 0.4);
        if (batcher) {
          batcher.addBox({
            x: ex,
            y: currentH - 0.06,
            z: ez,
            w: ew,
            h: 0.1,
            d: ed,
            material: trimMaterial,
            collide: false,
            raycast: false,
            castShadow: false,
            receiveShadow: false,
          });
        } else {
          this._addBox({
            x: ex,
            y: currentH - 0.06,
            z: ez,
            w: ew,
            h: 0.1,
            d: ed,
            material: trimMaterial,
            collide: false,
            raycast: false,
            castShadow: false,
            receiveShadow: false,
          });
        }
      }
    }
  }

  _buildSteppedPillar(px, pz, totalHeight, mats) {
    this._addBox({ x: px, y: 0.22, z: pz, w: 3.2, h: 0.44, d: 3.2, material: mats.slateMat });
    this._addBox({ x: px, y: 0.62, z: pz, w: 2.65, h: 0.36, d: 2.65, material: mats.platMat });

    this._addBox({
      x: px,
      y: totalHeight * 0.5,
      z: pz,
      w: 2.1,
      h: totalHeight,
      d: 2.1,
      material: mats.pillarMat,
    });

    // Corner vertical chamfer ribs
    for (const [cx, cz] of [[-1.02, -1.02], [1.02, -1.02], [-1.02, 1.02], [1.02, 1.02]]) {
      this._addBox({
        x: px + cx,
        y: totalHeight * 0.5,
        z: pz + cz,
        w: 0.32,
        h: totalHeight - 1.2,
        d: 0.32,
        material: mats.slateMat,
        collide: false,
      });
    }

    // Crisp vertical glowing circuit conduit traces inlaid up all 4 pillar center faces
    for (const [fx, fz, fw, fd] of [
      [0, 1.06, 0.09, 0.05],
      [0, -1.06, 0.09, 0.05],
      [1.06, 0, 0.05, 0.09],
      [-1.06, 0, 0.05, 0.09],
    ]) {
      this._addBox({
        x: px + fx,
        y: totalHeight * 0.5,
        z: pz + fz,
        w: fw,
        h: totalHeight - 2.2,
        d: fd,
        material: mats.conduitMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // Glowing recessed neon energy collars
    for (const cy of [2.5, 5.5, totalHeight - 2.0]) {
      this._addBox({
        x: px,
        y: cy,
        z: pz,
        w: 2.28,
        h: 0.22,
        d: 2.28,
        material: mats.trimShortMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    this._addBox({
      x: px,
      y: totalHeight - 0.65,
      z: pz,
      w: 2.75,
      h: 0.45,
      d: 2.75,
      material: mats.slateMat,
      collide: false,
    });
    this._addBox({
      x: px,
      y: totalHeight - 0.22,
      z: pz,
      w: 3.35,
      h: 0.44,
      d: 3.35,
      material: mats.slateMat,
      collide: false,
    });
  }

  /**
   * Coffered skylight ceiling + soft volumetric-style downward SpotLights & PointLights
   * under the ceiling skylights so dark slate voxel blocks and floor grates catch rich 3D lighting.
   */
  _buildCofferedSkylightCeiling(arenaSize, ceilingY, mats, biome) {
    const beamOffsets = [-22, -7.5, 7.5, 22];
    for (const pos of beamOffsets) {
      this._addBox({
        x: 0,
        y: ceilingY,
        z: pos,
        w: arenaSize + 2,
        h: 1.3,
        d: 2.4,
        material: mats.slateMat,
        collide: false,
      });
      this._addBox({
        x: pos,
        y: ceilingY,
        z: 0,
        w: 2.4,
        h: 1.3,
        d: arenaSize + 2,
        material: mats.slateMat,
        collide: false,
      });
    }

    const bayCenters = [-14.75, 0, 14.75];
    for (const bx of bayCenters) {
      for (const bz of bayCenters) {
        const halfSpan = 5.75;
        for (const side of [-1, 1]) {
          this._addBox({
            x: bx,
            y: ceilingY - 0.35,
            z: bz + side * halfSpan,
            w: 11.6,
            h: 0.14,
            d: 0.16,
            material: mats.trimShortMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
          this._addBox({
            x: bx + side * halfSpan,
            y: ceilingY - 0.35,
            z: bz,
            w: 0.16,
            h: 0.14,
            d: 11.6,
            material: mats.trimShortMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }

        this._addBox({
          x: bx,
          y: ceilingY + 0.48,
          z: bz,
          w: 11.8,
          h: 0.18,
          d: 11.8,
          material: mats.skylightMat,
          collide: false,
          raycast: false,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // Soft downward volumetric-style central SpotLight + skylight PointLights + translucent skylight shafts
    const skylightColor = new THREE.Color(biome.lightColor).lerp(new THREE.Color(0xffffff), 0.35);
    const skylightShafts = [
      [0, 0],
      [-14.75, -14.75],
      [14.75, -14.75],
      [-14.75, 14.75],
      [14.75, 14.75],
    ];

    const shaftConeGeom = new THREE.CylinderGeometry(3.2, 6.4, ceilingY - 0.6, 12, 1, true);
    this._disposableGeometries.add(shaftConeGeom);
    const shaftConeMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: skylightColor,
        transparent: true,
        opacity: 0.016,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );

    // Central downward skylight SpotLight illuminating the main observatory/arena floor grates
    const centerSpot = new THREE.SpotLight(skylightColor, 18.0, 32.0, Math.PI * 0.36, 0.75, 1.3);
    centerSpot.position.set(0, ceilingY - 0.2, 0);
    centerSpot.target.position.set(0, 0, 0);
    this.envGroup.add(centerSpot);
    this.envGroup.add(centerSpot.target);

    for (const [sx, sz] of skylightShafts) {
      const shaftMesh = new THREE.Mesh(shaftConeGeom, shaftConeMat);
      shaftMesh.position.set(sx, (ceilingY - 0.6) * 0.5, sz);
      this.envGroup.add(shaftMesh);
    }
  }

  _buildPerimeterArchitecture(arenaSize, wallHeight, mats) {
    const half = arenaSize * 0.5;
    const wallThick = 2.0;

    const walls = [
      { x: 0, z: -half - wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, nx: 0, nz: 1 },
      { x: 0, z: half + wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, nx: 0, nz: -1 },
      { x: -half - wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, nx: 1, nz: 0 },
      { x: half + wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, nx: -1, nz: 0 },
    ];

    for (const wl of walls) {
      this._addBox({
        x: wl.x,
        y: wallHeight * 0.5,
        z: wl.z,
        w: wl.w,
        h: wallHeight,
        d: wl.d,
        material: mats.perimeterWallMat,
      });

      // Lower wall glowing trim band running cleanly along base at Y = 2.6
      const bandX = wl.nx !== 0 ? wl.x + wl.nx * (wallThick * 0.5 + 0.06) : 0;
      const bandZ = wl.nz !== 0 ? wl.z + wl.nz * (wallThick * 0.5 + 0.06) : 0;
      this._addBox({
        x: bandX,
        y: 2.6,
        z: bandZ,
        w: wl.nx !== 0 ? 0.12 : arenaSize - 0.4,
        h: 0.2,
        d: wl.nz !== 0 ? 0.12 : arenaSize - 0.4,
        material: mats.trimLongMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });

      // Stepped wall pilasters every 11 units with crisp vertical circuit conduits
      for (const offset of [-16.5, -5.5, 5.5, 16.5]) {
        const px = wl.nx !== 0 ? wl.x + wl.nx * 1.25 : offset;
        const pz = wl.nz !== 0 ? wl.z + wl.nz * 1.25 : offset;
        const pw = wl.nx !== 0 ? 0.85 : 1.7;
        const pd = wl.nz !== 0 ? 0.85 : 1.7;

        this._addBox({
          x: px,
          y: wallHeight * 0.5,
          z: pz,
          w: pw,
          h: wallHeight,
          d: pd,
          material: mats.slateMat,
        });

        this._addBox({
          x: px + wl.nx * 0.44,
          y: wallHeight * 0.52,
          z: pz + wl.nz * 0.44,
          w: wl.nx !== 0 ? 0.06 : 0.11,
          h: wallHeight - 2.6,
          d: wl.nz !== 0 ? 0.06 : 0.11,
          material: mats.conduitMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      // Upper perimeter catwalk ledge + industrial railing at Y = 6.2
      const catY = 6.2;
      const catDepth = 2.1;
      const cx = wl.nx !== 0 ? wl.x + wl.nx * (wallThick * 0.5 + catDepth * 0.5) : 0;
      const cz = wl.nz !== 0 ? wl.z + wl.nz * (wallThick * 0.5 + catDepth * 0.5) : 0;
      const cw = wl.nx !== 0 ? catDepth : arenaSize - 1.0;
      const cd = wl.nz !== 0 ? catDepth : arenaSize - 1.0;

      this._addBox({
        x: cx,
        y: catY,
        z: cz,
        w: cw,
        h: 0.36,
        d: cd,
        material: mats.slateMat,
        collide: false,
      });

      const rx = wl.nx !== 0 ? cx + wl.nx * (catDepth * 0.46) : 0;
      const rz = wl.nz !== 0 ? cz + wl.nz * (catDepth * 0.46) : 0;
      const rw = wl.nx !== 0 ? 0.12 : arenaSize - 3.6;
      const rd = wl.nz !== 0 ? 0.12 : arenaSize - 3.6;

      this._addBox({
        x: rx,
        y: catY + 0.88,
        z: rz,
        w: rw,
        h: 0.12,
        d: rd,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
      this._addBox({
        x: rx,
        y: catY + 0.05,
        z: rz,
        w: rw,
        h: 0.16,
        d: rd,
        material: mats.trimLongMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }
  }

  _createBiomeMaterials(biome) {
    const accentColor = new THREE.Color(biome.accentColor);

    const floorTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 22, 22)
    );
    const floorMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: floorTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: floorTex.emissiveMap,
        bumpMap: floorTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 0.65,
        roughness: 0.74,
        metalness: 0.34,
      })
    );

    const platTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 6, 4)
    );
    const platMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: platTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: platTex.emissiveMap,
        bumpMap: platTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 0.72,
        roughness: 0.68,
        metalness: 0.38,
      })
    );

    const perimeterWallTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 12, 3)
    );
    const perimeterWallMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: perimeterWallTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: perimeterWallTex.emissiveMap,
        bumpMap: perimeterWallTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.05, // sweet-spot wall emissiveIntensity
        roughness: 0.65,
        metalness: 0.32,
      })
    );

    const pillarTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 2, 4)
    );
    const pillarMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: pillarTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pillarTex.emissiveMap,
        bumpMap: pillarTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.05, // sweet-spot pillar emissiveIntensity
        roughness: 0.62,
        metalness: 0.36,
      })
    );

    const slateMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#1f2636').lerp(new THREE.Color(biome.wallColor), 0.2),
        roughness: 0.64,
        metalness: 0.38,
      })
    );

    const trimLongTex = this._trackTexturePair(
      createEmissiveTrimTextures(biome.accentColor, biome.wallColor, 18, 1)
    );
    const trimLongMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: trimLongTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: trimLongTex.emissiveMap,
        bumpMap: trimLongTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.15,
        roughness: 0.36,
        metalness: 0.3,
      })
    );

    const trimShortTex = this._trackTexturePair(
      createEmissiveTrimTextures(biome.accentColor, biome.wallColor, 4, 1)
    );
    const trimShortMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: trimShortTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: trimShortTex.emissiveMap,
        bumpMap: trimShortTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.18,
        roughness: 0.36,
        metalness: 0.3,
      })
    );

    // Medium-glow vertical pillar/pilaster circuit conduit material (~1.25 just kisses the 0.92 bloom threshold)
    const conduitMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.25,
        roughness: 0.28,
        metalness: 0.15,
      })
    );

    // High-emissive focal material (1.85) for portals, beacons, reactor cores
    const neonPureMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.85,
        roughness: 0.22,
        metalness: 0.1,
      })
    );

    const skylightTex = this._trackTexturePair(
      createStarfieldSkylightTextures(biome.accentColor, 1, 1)
    );
    const skylightMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: skylightTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: skylightTex.emissiveMap,
        emissiveIntensity: 0.9,
        roughness: 0.24,
        metalness: 0.1,
      })
    );

    const darkIronMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#121823').lerp(new THREE.Color(biome.wallColor), 0.22),
        roughness: 0.56,
        metalness: 0.58,
      })
    );

    const alloyMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#2f3a4f').lerp(new THREE.Color(biome.wallColor), 0.16),
        roughness: 0.46,
        metalness: 0.54,
      })
    );

    const hazardColor = new THREE.Color('#ff8f00').lerp(accentColor, biome.id === 'SLAG_FOUNDRY' ? 0.15 : 0.45);
    const hazardGlowMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: hazardColor,
        emissive: hazardColor,
        emissiveIntensity: 1.42,
        roughness: 0.28,
        metalness: 0.18,
      })
    );

    return {
      accentColor,
      floorMat,
      platMat,
      perimeterWallMat,
      pillarMat,
      slateMat,
      darkIronMat,
      alloyMat,
      hazardGlowMat,
      trimLongMat,
      trimShortMat,
      conduitMat,
      neonPureMat,
      skylightMat,
    };
  }

  _applyBiomeAtmosphere(biome, isDungeon = false) {
    const fogColor = new THREE.Color(biome.fogColor).lerp(new THREE.Color('#0f141e'), 0.38);
    const lightColor = new THREE.Color(biome.lightColor);

    // Calibrated depth haze for 68m two-tier dungeon arenas so far catwalk monoliths & skylights read clearly
    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, biome.fogDensity * (isDungeon ? 0.62 : 0.64));

    this.ambientLight.color.setHex(0x2f3c52).lerp(lightColor, 0.26);
    this.hemiLight.color.setHex(0x3a4c68).lerp(lightColor, 0.3);
    this.hemiLight.groundColor.setHex(0x0f131c);
    this.dirLight.color.setHex(0xdce8fa).lerp(lightColor, 0.3);
    this.fillDirLight.color.setHex(0x5a6e91).lerp(lightColor, 0.22);
    this.rimLight.color.setHex(0x8fc4ff).lerp(lightColor, 0.35);
    this.rimLight.intensity = isDungeon ? 1.05 : 0.8;
  }

  /**
   * Builds the persistent Nexus Station interactive 3D observatory hub.
   */
  loadHub(biomeOverrideKey = 'NEXUS_HUB') {
    const biome = BIOMES[biomeOverrideKey] || BIOMES.NEXUS_HUB;
    this.currentBiomeKey = biome.id;
    this.currentLayoutType = 'HUB';
    this.currentDepth = 0;

    this.clearEnvironment();
    this._applyBiomeAtmosphere(biome, false);
    const mats = this._createBiomeMaterials(biome);
    this._activeMats = mats;

    const arenaSize = 46;
    const wallHeight = 10.6;
    this.arenaSize = arenaSize;
    this.arenaHalfSize = arenaSize * 0.5;
    this._updateShadowBounds(34, 32);

    this._addBox({
      x: 0,
      y: -0.5,
      z: 0,
      w: arenaSize,
      h: 1.0,
      d: arenaSize,
      material: mats.floorMat,
      castShadow: false,
      receiveShadow: true,
    });

    this._buildPerimeterArchitecture(arenaSize, wallHeight, mats);
    this._buildCofferedSkylightCeiling(arenaSize, wallHeight, mats, biome);

    const pillarCoords = [
      [-7.5, -7.5],
      [7.5, -7.5],
      [-7.5, 6.5],
      [7.5, 3.5],
    ];
    for (const [px, pz] of pillarCoords) {
      this._buildSteppedPillar(px, pz, wallHeight, mats);
    }

    const northPlatY = 2.4;
    this._addBox({
      x: 0,
      y: northPlatY * 0.5,
      z: -16.2,
      w: 16.5,
      h: northPlatY,
      d: 8.5,
      material: mats.platMat,
    });
    this._addBox({
      x: 0,
      y: northPlatY - 0.16,
      z: -11.92,
      w: 16.6,
      h: 0.26,
      d: 0.14,
      material: mats.trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    // Grand central front staircase + twin side staircases leading up to the Rift Portal Mezzanine
    this._buildVoxelRamp({
      startX: 0,
      startZ: -6.55,
      dirX: 0,
      dirZ: -1,
      width: 4.8,
      length: 5.4,
      height: northPlatY,
      steps: 8,
      stepMaterial: mats.platMat,
      trimMaterial: mats.trimShortMat,
    });
    this._buildVoxelRamp({
      startX: -14.8,
      startZ: -15.8,
      dirX: 1,
      dirZ: 0,
      width: 3.6,
      length: 6.5,
      height: northPlatY,
      steps: 8,
      stepMaterial: mats.platMat,
      trimMaterial: mats.trimShortMat,
    });
    this._buildVoxelRamp({
      startX: 14.8,
      startZ: -15.8,
      dirX: -1,
      dirZ: 0,
      width: 3.6,
      length: 6.5,
      height: northPlatY,
      steps: 8,
      stepMaterial: mats.platMat,
      trimMaterial: mats.trimShortMat,
    });

    this.hubController = buildNexusHub(this, mats);

    const lightSpots = [
      { x: 0, y: 6.2, z: 1.0, color: biome.lightColor, intensity: 6.8, dist: 28 },
      { x: -10, y: 6.2, z: 9.0, color: biome.accentColor, intensity: 4.5, dist: 22 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(new THREE.Color(ls.color), ls.intensity, ls.dist, 1.45);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    return biome;
  }

  /**
   * Builds an expanded ~1.5x wider (`68m x 68m`, `14.4m` ceiling) Two-Tier Vertical Combat Dungeon Room
   * across our 4 biomes and 5 deterministic room templates (`CENTRAL_CORE`, `TWIN_CATWALKS`,
   * `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, `TIERED_FORTRESS`):
   * - Lower central combat floor (`Y = 0.0`) with recessed sub-floor channels / deep energy pit,
   *   bordered by `360°` elevated perimeter catwalks (`Y = 2.40m`), hollow-underneath overhead
   *   skybridges (`Y = 2.52m`, `2.18m` underpass headroom), and 6+ wide 12-step stair ramps (`0.20m`/step).
   * - Recessed coffered skylight ceiling wells, exposed structural box-girder ribs, and hanging cable bundles.
   * - High-density repeating details (safety railings, stepped pillar bases/capitals, wall buttresses,
   *   supply crate clusters) batched into minimal draw calls via `THREE.InstancedMesh`.
   * - Signature biome centerpieces: `DATA_VAULT` server monoliths, `ALIEN_SANCTUM` floating emerald
   *   crystal alcove shrines, `SLAG_FOUNDRY` sunken molten channels + heavy industrial pipes & hazard
   *   barriers, and `REACTOR_CORE` deep singularity energy pit + towering rotating plasma reactor column.
   */
  loadDungeonRoom(depth = 1, biomeKeyOverride = null, templateOverride = null, roomOptions = null) {
    const cleanDepth = Math.max(1, Math.round(depth));
    const resolvedKey =
      biomeKeyOverride && BIOMES[biomeKeyOverride]
        ? biomeKeyOverride
        : getBiomeKeyForDepth(cleanDepth);

    const biome = BIOMES[resolvedKey];
    this.currentBiomeKey = biome.id;
    this.currentLayoutType = 'COMBAT';
    this.currentDepth = cleanDepth;

    const rawSeed = roomOptions ? (roomOptions.seed ?? roomOptions.roomSeed) : undefined;
    const resolvedSeed = Number.isFinite(rawSeed)
      ? rawSeed >>> 0
      : ((Math.random() * 0x7fffffff) | 1) >>> 0;
    this.currentRoomSeed = resolvedSeed;
    const rng = createSeededRng(resolvedSeed);

    // Pick procedural room template (supports roomOptions.template, ?template=NAME override & avoids repeats)
    const urlTemplate =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('template')
        : null;
    let chosenTemplate = null;
    if (roomOptions && roomOptions.template && ROOM_TEMPLATES.includes(roomOptions.template)) {
      chosenTemplate = roomOptions.template;
    } else if (templateOverride && ROOM_TEMPLATES.includes(templateOverride)) {
      chosenTemplate = templateOverride;
    } else if (urlTemplate && ROOM_TEMPLATES.includes(urlTemplate.toUpperCase())) {
      chosenTemplate = urlTemplate.toUpperCase();
    } else {
      const pool = ROOM_TEMPLATES.filter((t) => t !== this._lastRoomTemplate);
      chosenTemplate = pool[Math.floor(rng() * pool.length)] || ROOM_TEMPLATES[0];
    }

    this.currentRoomTemplate = chosenTemplate;
    this.currentRoomTemplateLabel =
      ROOM_TEMPLATE_LABELS[chosenTemplate] || chosenTemplate.replace('_', ' ');
    this._lastRoomTemplate = chosenTemplate;

    this.clearEnvironment();
    this._applyBiomeAtmosphere(biome, true);
    const mats = this._createBiomeMaterials(biome);
    this._activeMats = mats;

    // ~1.5x wider footprint (68m x 68m vs 46m x 46m) + soaring 14.4m vaulted ceiling
    const arenaSize = 68;
    const wallHeight = 14.4;
    const catY = 2.4;
    const isBossRoom = cleanDepth % 5 === 0;
    this.arenaSize = arenaSize;
    this.arenaHalfSize = arenaSize * 0.5;
    this._updateShadowBounds(45, 42);

    const batcher = new InstancedBatchBuilder(this);

    // 1. Continuous Ground Safety Collider at Y = 0.0 + Recessed Sub-Floor Channels / Deep Pit Framing
    this._buildSubFloorFoundation(arenaSize, biome, mats, batcher, isBossRoom);

    // 2. Build Selected Two-Tier Room Template Geometry + Collect Railing Gate Ranges & Spawn Candidates
    const templateResult = this._buildRoomTemplateGeometry(
      chosenTemplate,
      wallHeight,
      catY,
      mats,
      isBossRoom,
      biome,
      rng,
      batcher
    );

    // 3. Outer Walls, 360-Degree Elevated Perimeter Catwalks (Y = 2.4), North Citadel Overlook,
    //    Instanced Wall Buttresses, Segmented Safety Railings, and Shared 12-Step Walkable Ramps
    const perimeterSpawnCandidates = this._buildDungeonPerimeterAndCatwalks(
      arenaSize,
      wallHeight,
      catY,
      mats,
      batcher,
      templateResult.railingGaps
    );

    // 4. Recessed Coffered Skylight Ceiling Wells, Exposed Structural Ribs & Hanging Cable Bundles
    this._buildDungeonCofferedCeiling(arenaSize, wallHeight, mats, biome, batcher, rng);

    // 5. Biome-Specific Architectural Centerpieces & Environmental Hazards
    if (biome.id === 'DATA_VAULT') {
      this._buildDataVaultCenterpieces(wallHeight, catY, mats, batcher, rng, isBossRoom);
    } else if (biome.id === 'ALIEN_SANCTUM') {
      this._buildAlienSanctumCenterpieces(wallHeight, catY, mats, batcher, rng);
    } else if (biome.id === 'SLAG_FOUNDRY') {
      this._buildSlagFoundryCenterpieces(wallHeight, catY, mats, batcher, rng, isBossRoom);
    } else if (biome.id === 'REACTOR_CORE') {
      const suspendReactor = isBossRoom || (chosenTemplate !== 'CENTRAL_CORE' && chosenTemplate !== 'SUNKEN_ARENA');
      this._buildReactorCoreCenterpieces(wallHeight, catY, mats, batcher, suspendReactor);
    }

    // 6. Phase 4 / 5: Optional Overclock Pylon (deterministic across Co-op squad!)
    const forceOverclock =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overclock') === '1';
    const spawnOverclock =
      roomOptions && typeof roomOptions.hasOverclockPylon === 'boolean'
        ? roomOptions.hasOverclockPylon
        : !isBossRoom && (forceOverclock || rng() < 0.5);
    if (!isBossRoom && spawnOverclock) {
      this._buildOverclockPylon(mats);
    }

    // 7. Seeded Instanced Supply Crate Clusters along catwalks & flank alcoves
    this._buildInstancedSupplyCrates(catY, mats, batcher, rng, isBossRoom);

    // 8. Flush all InstancedMesh buckets before shader pre-warm & spawn validation
    batcher.flush();

    // 9. Generate 24-32 Collider-Validated Dynamic Spawn Nodes across Lower Arena & Upper Catwalks
    this._populateDynamicSpawnNodes([...templateResult.candidates, ...perimeterSpawnCandidates]);

    // 10. Pre-allocated Biome PointLight Pools (covering wider 68m two-tier footprint without extra lights)
    const lightSpots = [
      { x: 0, y: 7.4, z: 0.5, intensity: 8.4, dist: 38 },
      { x: 0, y: catY + 4.2, z: -18.5, intensity: 7.2, dist: 30 },
      { x: -22.5, y: catY + 4.4, z: 2.0, intensity: 6.6, dist: 32 },
      { x: 22.5, y: catY + 4.4, z: 2.0, intensity: 6.6, dist: 32 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(mats.accentColor, ls.intensity, ls.dist, 1.4);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    // 11. Room-clear light pool: added now at intensity 0 so spawning the Forge/Portals later
    // never changes the scene's light count (which would force every shader to recompile).
    this._allocateRoomClearLights();
    this._prepareRoomClearSet(cleanDepth);
    this._prewarmRoom();

    return biome;
  }

  _allocateRoomClearLights() {
    const make = () => {
      const pl = new THREE.PointLight(0xffffff, 0, 14, 1.45);
      this.envGroup.add(pl);
      return pl;
    };
    this._roomClearLights = { forge: make(), portals: [make(), make()] };
  }

  _takeRoomClearLight(kind, color, intensity, distance, decay) {
    const pool = this._roomClearLights;
    let pl = null;
    if (pool) pl = kind === 'forge' ? pool.forge : pool.portals.shift() || null;
    if (!pl) {
      pl = new THREE.PointLight();
      this.envGroup.add(pl);
    }
    pl.color.set(color);
    pl.intensity = intensity;
    pl.distance = distance;
    pl.decay = decay;
    return pl;
  }

  /**
   * Returns a deterministic descriptor of the active dungeon room so a Co-op Host
   * can broadcast `LAUNCH_RUN` and all peers generate identical 3D geometry & colliders.
   */
  getRoomDescriptor() {
    const seedVal = this.currentRoomSeed || 1337;
    return {
      depth: this.currentDepth,
      biomeKey: this.currentBiomeKey,
      template: this.currentRoomTemplate,
      seed: seedVal,
      roomSeed: seedVal,
      hasOverclockPylon: Boolean(this.hasOverclockPylon),
      difficulty: this.difficultyTier || 'STANDARD',
    };
  }

  /**
   * Lays down the rock-solid master `Y = 0.0` floor collision plane across the 68m x 68m room
   * while carving recessed sub-floor architectural trenches / deep energy pit windows bridged by
   * heavy instanced industrial steel floor grates.
   */
  _buildSubFloorFoundation(arenaSize, biome, mats, batcher) {
    const half = arenaSize * 0.5;
    // Continuous zero-seam ground collision slab so players, enemies & loot can never fall out of world
    this.colliders.push(
      new THREE.Box3(new THREE.Vector3(-half - 2, -1.6, -half - 2), new THREE.Vector3(half + 2, 0.0, half + 2))
    );

    if (biome.id === 'REACTOR_CORE') {
      // Carve a deep 12.8m x 12.8m central singularity energy pit (x in [-6.4, 6.4], z in [-7.4, 5.4])
      // descending to Y = -3.2m, surrounded by solid lower arena floor plates at Y = 0.0
      const pitMinX = -6.4;
      const pitMaxX = 6.4;
      const pitMinZ = -7.4;
      const pitMaxZ = 5.4;
      const pitDepth = 3.2;

      // Surrounding Y = 0 floor deck plates (North, South, West, East of pit)
      const addFloorSlab = (x1, x2, z1, z2) => {
        const w = x2 - x1;
        const d = z2 - z1;
        if (w <= 0.05 || d <= 0.05) return;
        this._addBox({
          x: (x1 + x2) * 0.5,
          y: -0.25,
          z: (z1 + z2) * 0.5,
          w,
          h: 0.5,
          d,
          material: mats.floorMat,
          collide: false,
          raycast: true,
          castShadow: false,
          receiveShadow: true,
        });
      };
      addFloorSlab(-half, half, -half, pitMinZ);
      addFloorSlab(-half, half, pitMaxZ, half);
      addFloorSlab(-half, pitMinX, pitMinZ, pitMaxZ);
      addFloorSlab(pitMaxX, half, pitMinZ, pitMaxZ);

      // Deep pit bottom floor & stepped containment walls down to Y = -3.2m
      this._addBox({
        x: 0,
        y: -pitDepth - 0.15,
        z: -1.0,
        w: 13.6,
        h: 0.3,
        d: 13.6,
        material: mats.darkIronMat,
        collide: false,
        raycast: true,
        castShadow: false,
        receiveShadow: false,
      });

      for (const [wx, wz, ww, wd] of [
        [0, pitMinZ - 0.25, 13.4, 0.5],
        [0, pitMaxZ + 0.25, 13.4, 0.5],
        [pitMinX - 0.25, -1.0, 0.5, 13.0],
        [pitMaxX + 0.25, -1.0, 0.5, 13.0],
      ]) {
        batcher.addBox({
          x: wx,
          y: -pitDepth * 0.5,
          z: wz,
          w: ww,
          h: pitDepth,
          d: wd,
          material: mats.slateMat,
          castShadow: false,
          receiveShadow: false,
        });
      }

      // Sub-floor glowing violet magnetic containment coils & radial feeder beams inside the pit
      for (const ringY of [-0.95, -2.15]) {
        for (const [rx, rz, rw, rd] of [
          [0, pitMinZ + 0.12, 12.4, 0.16],
          [0, pitMaxZ - 0.12, 12.4, 0.16],
          [pitMinX + 0.12, -1.0, 0.16, 12.4],
          [pitMaxX - 0.12, -1.0, 0.16, 12.4],
        ]) {
          batcher.addBox({
            x: rx,
            y: ringY,
            z: rz,
            w: rw,
            h: 0.18,
            d: rd,
            material: mats.neonPureMat,
            castShadow: false,
            receiveShadow: false,
          });
        }
      }

      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI;
        batcher.addBox({
          x: 0,
          y: -pitDepth + 0.2,
          z: -1.0,
          w: 12.4,
          h: 0.22,
          d: 0.34,
          ry: ang,
          material: mats.neonPureMat,
          castShadow: false,
          receiveShadow: false,
        });
      }

      // Open-lattice industrial steel containment grates at Y = -0.04m over the deep energy pit
      for (let gx = pitMinX + 0.8; gx <= pitMaxX - 0.7; gx += 1.6) {
        batcher.addBox({
          x: gx,
          y: -0.04,
          z: -1.0,
          w: 0.22,
          h: 0.08,
          d: 12.8,
          material: mats.alloyMat,
          raycast: true,
          castShadow: false,
          receiveShadow: true,
        });
      }
      for (let gz = pitMinZ + 0.8; gz <= pitMaxZ - 0.7; gz += 1.6) {
        batcher.addBox({
          x: 0,
          y: -0.05,
          z: gz,
          w: 12.8,
          h: 0.08,
          d: 0.22,
          material: mats.darkIronMat,
          raycast: true,
          castShadow: false,
          receiveShadow: true,
        });
      }
      // Pit rim curb with hazard trim
      for (const [cx, cz, cw, cd] of [
        [0, pitMinZ - 0.18, 13.3, 0.36],
        [0, pitMaxZ + 0.18, 13.3, 0.36],
        [pitMinX - 0.18, -1.0, 0.36, 13.2],
        [pitMaxX + 0.18, -1.0, 0.36, 13.2],
      ]) {
        batcher.addBox({
          x: cx,
          y: 0.03,
          z: cz,
          w: cw,
          h: 0.06,
          d: cd,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
      return;
    }

    // Standard full floor mesh + twin recessed sub-floor glowing conduits/trenches for depth
    const trenchX = 7.4;
    const trenchW = 2.2;
    const trenchZ1 = -8.6;
    const trenchZ2 = 10.6;
    const trenchDepth = 1.05;

    const addSlab = (x1, x2, z1, z2) => {
      const w = x2 - x1;
      const d = z2 - z1;
      if (w <= 0.05 || d <= 0.05) return;
      this._addBox({
        x: (x1 + x2) * 0.5,
        y: -0.25,
        z: (z1 + z2) * 0.5,
        w,
        h: 0.5,
        d,
        material: mats.floorMat,
        collide: false,
        raycast: true,
        castShadow: false,
        receiveShadow: true,
      });
    };

    // Carve twin longitudinal sub-floor trenches at x = -7.4 and x = +7.4
    addSlab(-half, half, -half, trenchZ1);
    addSlab(-half, half, trenchZ2, half);
    addSlab(-half, -trenchX - trenchW * 0.5, trenchZ1, trenchZ2);
    addSlab(-trenchX + trenchW * 0.5, trenchX - trenchW * 0.5, trenchZ1, trenchZ2);
    addSlab(trenchX + trenchW * 0.5, half, trenchZ1, trenchZ2);

    const trenchLen = trenchZ2 - trenchZ1;
    const trenchCenterZ = (trenchZ1 + trenchZ2) * 0.5;
    for (const side of [-1, 1]) {
      const tx = side * trenchX;
      // Trench dark iron trough + glowing sub-floor energy/leyline/slag conduit
      batcher.addBox({
        x: tx,
        y: -trenchDepth,
        z: trenchCenterZ,
        w: trenchW + 0.5,
        h: 0.2,
        d: trenchLen + 0.4,
        material: mats.darkIronMat,
        castShadow: false,
        receiveShadow: false,
      });
      for (const wallSide of [-1, 1]) {
        batcher.addBox({
          x: tx + wallSide * (trenchW * 0.5 + 0.12),
          y: -trenchDepth * 0.5,
          z: trenchCenterZ,
          w: 0.24,
          h: trenchDepth,
          d: trenchLen,
          material: mats.slateMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
      batcher.addBox({
        x: tx,
        y: -trenchDepth + 0.22,
        z: trenchCenterZ,
        w: 0.58,
        h: 0.16,
        d: trenchLen - 0.6,
        material: mats.neonPureMat,
        castShadow: false,
        receiveShadow: false,
      });
      // Ribbed industrial grate crossbars spanning across the recessed sub-floor trench at Y = -0.03
      for (let gz = trenchZ1 + 0.55; gz <= trenchZ2 - 0.45; gz += 0.95) {
        batcher.addBox({
          x: tx,
          y: -0.03,
          z: gz,
          w: trenchW + 0.1,
          h: 0.06,
          d: 0.24,
          material: mats.alloyMat,
          raycast: true,
          castShadow: false,
          receiveShadow: true,
        });
      }
      batcher.addBox({
        x: tx,
        y: -0.04,
        z: trenchCenterZ,
        w: 0.2,
        h: 0.06,
        d: trenchLen,
        material: mats.darkIronMat,
        castShadow: false,
        receiveShadow: true,
      });
    }
  }

  _addCoverBlock(x, baseY, z, w, h, d, mats, batcher = null) {
    if (batcher) {
      batcher.addBox({
        x,
        y: baseY + h * 0.5,
        z,
        w,
        h,
        d,
        material: mats.slateMat,
        collide: true,
        raycast: true,
        castShadow: true,
        receiveShadow: true,
      });
      batcher.addBox({
        x,
        y: baseY + h + 0.04,
        z,
        w: w + 0.08,
        h: 0.08,
        d: d + 0.08,
        material: mats.trimShortMat,
        collide: false,
        raycast: false,
        castShadow: false,
        receiveShadow: false,
      });
      return;
    }
    this._addBox({
      x,
      y: baseY + h * 0.5,
      z,
      w,
      h,
      d,
      material: mats.slateMat,
    });
    this._addBox({
      x,
      y: baseY + h + 0.04,
      z,
      w: w + 0.06,
      h: 0.08,
      d: d + 0.06,
      material: mats.trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }

  /**
   * Instanced monumental stepped dungeon column:
   * Core textured shaft (`pillarMat`) + instanced multi-tier plinth base, corner armor ribs,
   * glowing energy collars, inlaid vertical circuit conduits, and flared ceiling capital.
   */
  _buildDungeonSteppedPillar(px, pz, baseY, totalHeight, mats, batcher) {
    const shaftH = totalHeight - baseY;
    if (shaftH <= 1.5) return;

    // Stepped plinth base tiers (instanced)
    batcher.addBox({
      x: px,
      y: baseY + 0.24,
      z: pz,
      w: 3.5,
      h: 0.48,
      d: 3.5,
      material: mats.slateMat,
      collide: true,
      raycast: true,
    });
    batcher.addBox({
      x: px,
      y: baseY + 0.68,
      z: pz,
      w: 2.9,
      h: 0.4,
      d: 2.9,
      material: mats.alloyMat,
      collide: true,
      raycast: true,
    });

    // Main pillar shaft
    batcher.addBox({
      x: px,
      y: baseY + shaftH * 0.5,
      z: pz,
      w: 2.24,
      h: shaftH,
      d: 2.24,
      material: mats.pillarMat,
      collide: true,
      raycast: true,
    });

    // 4 Corner chamfer armor ribs
    for (const [cx, cz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
      batcher.addBox({
        x: px + cx,
        y: baseY + shaftH * 0.5,
        z: pz + cz,
        w: 0.36,
        h: shaftH - 1.4,
        d: 0.36,
        material: mats.darkIronMat,
        castShadow: false,
      });
    }

    // 4 Vertical glowing conduit inlays
    for (const [fx, fz, fw, fd] of [
      [0, 1.15, 0.1, 0.06],
      [0, -1.15, 0.1, 0.06],
      [1.15, 0, 0.06, 0.1],
      [-1.15, 0, 0.06, 0.1],
    ]) {
      batcher.addBox({
        x: px + fx,
        y: baseY + shaftH * 0.5,
        z: pz + fz,
        w: fw,
        h: shaftH - 2.4,
        d: fd,
        material: mats.conduitMat,
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Recessed glowing energy collars along shaft
    for (const cy of [baseY + 2.6, baseY + 6.4, totalHeight - 3.0]) {
      if (cy < totalHeight - 1.4) {
        batcher.addBox({
          x: px,
          y: cy,
          z: pz,
          w: 2.44,
          h: 0.24,
          d: 2.44,
          material: mats.trimShortMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // Flared stepped structural capital tying into ceiling girders
    batcher.addBox({
      x: px,
      y: totalHeight - 0.85,
      z: pz,
      w: 3.0,
      h: 0.52,
      d: 3.0,
      material: mats.alloyMat,
      castShadow: false,
    });
    batcher.addBox({
      x: px,
      y: totalHeight - 0.3,
      z: pz,
      w: 3.75,
      h: 0.58,
      d: 3.75,
      material: mats.slateMat,
      castShadow: false,
    });
  }

  /**
   * Builds segmented instanced industrial safety railings along an axis-aligned catwalk or bridge edge
   * (`x1 === x2` or `z1 === z2`), leaving open gates for every `gapRanges` entry (`[minCoord, maxCoord]`)
   * and illuminating tactical breach openings with hazard chevron deck strips.
   */
  _buildSegmentedSafetyRailing({
    axis, // 'X' (runs along X at fixed z) or 'Z' (runs along Z at fixed x)
    fixedCoord,
    start,
    end,
    deckY,
    mats,
    batcher,
    gapRanges = [],
  }) {
    const minC = Math.min(start, end);
    const maxC = Math.max(start, end);

    // Sort and merge gap intervals
    const sortedGaps = gapRanges
      .map(([a, b]) => [Math.max(minC, Math.min(a, b)), Math.min(maxC, Math.max(a, b))])
      .filter(([a, b]) => b - a > 0.05)
      .sort((a, b) => a[0] - b[0]);

    const mergedGaps = [];
    for (const g of sortedGaps) {
      if (mergedGaps.length === 0 || g[0] > mergedGaps[mergedGaps.length - 1][1] + 0.05) {
        mergedGaps.push([g[0], g[1]]);
      } else {
        mergedGaps[mergedGaps.length - 1][1] = Math.max(mergedGaps[mergedGaps.length - 1][1], g[1]);
      }
    }

    // Highlight gap thresholds with flush glowing hazard strips (no collision, visual cue for ramps/drop-bays)
    for (const [ga, gb] of mergedGaps) {
      const span = gb - ga;
      const mid = (ga + gb) * 0.5;
      batcher.addBox({
        x: axis === 'X' ? mid : fixedCoord,
        y: deckY + 0.02,
        z: axis === 'Z' ? mid : fixedCoord,
        w: axis === 'X' ? Math.max(0.4, span - 0.2) : 0.24,
        h: 0.04,
        d: axis === 'Z' ? Math.max(0.4, span - 0.2) : 0.24,
        material: mats.hazardGlowMat,
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Complement gap intervals to build solid railing segments
    const segments = [];
    let cursor = minC;
    for (const [ga, gb] of mergedGaps) {
      if (ga - cursor >= 1.1) {
        segments.push([cursor, ga]);
      }
      cursor = Math.max(cursor, gb);
    }
    if (maxC - cursor >= 1.1) {
      segments.push([cursor, maxC]);
    }

    const railH = 0.9;
    const railThick = 0.16;

    for (const [sa, sb] of segments) {
      const segLen = sb - sa;
      const segMid = (sa + sb) * 0.5;
      const rx = axis === 'X' ? segMid : fixedCoord;
      const rz = axis === 'Z' ? segMid : fixedCoord;
      const rw = axis === 'X' ? segLen : railThick;
      const rd = axis === 'Z' ? segLen : railThick;

      // Single clean waist-high collider per segment (jumpable at 0.90m < 1.93m jump apex; > 0.42m step-up)
      this.colliders.push(
        new THREE.Box3(
          new THREE.Vector3(rx - rw * 0.5, deckY, rz - rd * 0.5),
          new THREE.Vector3(rx + rw * 0.5, deckY + railH, rz + rd * 0.5)
        )
      );

      // Top safety handrail, mid crossbar & armored toe kickplate (all instanced!)
      batcher.addBox({
        x: rx,
        y: deckY + railH - 0.05,
        z: rz,
        w: rw,
        h: 0.1,
        d: rd,
        material: mats.alloyMat,
        raycast: true,
        castShadow: true,
        receiveShadow: true,
      });
      batcher.addBox({
        x: rx,
        y: deckY + 0.48,
        z: rz,
        w: axis === 'X' ? segLen : 0.09,
        h: 0.07,
        d: axis === 'Z' ? segLen : 0.09,
        material: mats.darkIronMat,
        castShadow: false,
        receiveShadow: false,
      });
      batcher.addBox({
        x: rx,
        y: deckY + 0.09,
        z: rz,
        w: axis === 'X' ? segLen : 0.18,
        h: 0.18,
        d: axis === 'Z' ? segLen : 0.18,
        material: mats.slateMat,
        castShadow: false,
        receiveShadow: true,
      });

      // Stanchion vertical posts every ~2.8m
      const postCount = Math.max(2, Math.round(segLen / 2.8) + 1);
      for (let p = 0; p < postCount; p++) {
        const t = postCount === 1 ? 0.5 : p / (postCount - 1);
        const pos = sa + 0.14 + t * Math.max(0, segLen - 0.28);
        const px = axis === 'X' ? pos : fixedCoord;
        const pz = axis === 'Z' ? pos : fixedCoord;
        batcher.addBox({
          x: px,
          y: deckY + railH * 0.5,
          z: pz,
          w: 0.2,
          h: railH + 0.06,
          d: 0.2,
          material: mats.alloyMat,
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
  }

  /**
   * Builds a hollow-underneath walkable Overhead Skybridge (`min.y = 2.18m`, `max.y = 2.52m`):
   * - Players (`1.78m`) and Hounds/Spiders/Blinkers pass smoothly underneath (`0.40m` headroom!).
   * - Players and enemies on `Y = 2.40m` catwalks step smoothly onto the `Y = 2.52m` deck (`0.12m` step!).
   * - Includes side girder trusses, under-deck neon conduit strips, and instanced safety railings.
   */
  _buildOverheadBridge({
    x,
    z,
    w,
    d,
    axis, // 'X' (spans East-West) or 'Z' (spans North-South)
    mats,
    batcher,
    sideRailingGaps = [],
  }) {
    const topY = 2.52;
    const slabH = 0.34; // min.y = 2.18m -> 40cm clear above 1.78m player head!
    const centerY = topY - slabH * 0.5;

    // Walkable overhead bridge deck slab
    this._addBox({
      x,
      y: centerY,
      z,
      w,
      h: slabH,
      d,
      material: mats.platMat,
      collide: true,
      raycast: true,
      castShadow: true,
      receiveShadow: true,
    });

    // Side structural I-beam fascia girders & glowing neon under-trim along both bridge flanks
    for (const side of [-1, 1]) {
      if (axis === 'X') {
        const fz = z + side * (d * 0.5 + 0.06);
        batcher.addBox({
          x,
          y: centerY + 0.02,
          z: fz,
          w,
          h: slabH + 0.08,
          d: 0.14,
          material: mats.darkIronMat,
          castShadow: false,
        });
        batcher.addBox({
          x,
          y: topY - 0.08,
          z: fz + side * 0.05,
          w,
          h: 0.1,
          d: 0.06,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });
        this._buildSegmentedSafetyRailing({
          axis: 'X',
          fixedCoord: z + side * (d * 0.5 - 0.12),
          start: x - w * 0.5 + 0.25,
          end: x + w * 0.5 - 0.25,
          deckY: topY,
          mats,
          batcher,
          gapRanges: sideRailingGaps,
        });
      } else {
        const fx = x + side * (w * 0.5 + 0.06);
        batcher.addBox({
          x: fx,
          y: centerY + 0.02,
          z,
          w: 0.14,
          h: slabH + 0.08,
          d,
          material: mats.darkIronMat,
          castShadow: false,
        });
        batcher.addBox({
          x: fx + side * 0.05,
          y: topY - 0.08,
          z,
          w: 0.06,
          h: 0.1,
          d,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });
        this._buildSegmentedSafetyRailing({
          axis: 'Z',
          fixedCoord: x + side * (w * 0.5 - 0.12),
          start: z - d * 0.5 + 0.25,
          end: z + d * 0.5 - 0.25,
          deckY: topY,
          mats,
          batcher,
          gapRanges: sideRailingGaps,
        });
      }
    }
  }

  /**
   * Builds the `68m x 68m` outer perimeter walls, `24` instanced stepped wall buttresses framing
   * recessed biome alcoves, `360°` elevated `Y = 2.40m` perimeter catwalks & North Citadel Overlook,
   * 6 wide 12-step walkable stair ramps (`0.20m`/step), and segmented catwalk safety railings.
   */
  _buildDungeonPerimeterAndCatwalks(arenaSize, wallHeight, catY, mats, batcher, extraGaps = {}) {
    const half = arenaSize * 0.5; // 34.0
    const wallThick = 2.2;
    const innerX = 18.8;
    const northEdgeZ = -11.2;
    const southEdgeZ = 20.8;

    // 1. 4 Outer Perimeter Masonry Walls
    const walls = [
      { x: 0, z: -half - wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, nx: 0, nz: 1 },
      { x: 0, z: half + wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, nx: 0, nz: -1 },
      { x: -half - wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, nx: 1, nz: 0 },
      { x: half + wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, nx: -1, nz: 0 },
    ];

    for (const wl of walls) {
      this._addBox({
        x: wl.x,
        y: wallHeight * 0.5,
        z: wl.z,
        w: wl.w,
        h: wallHeight + 2.0,
        d: wl.d,
        material: mats.perimeterWallMat,
      });

      // Lower & upper glowing architectural datum bands around all 4 perimeter walls
      for (const bandY of [catY + 1.15, 8.6]) {
        const bx = wl.nx !== 0 ? wl.x + wl.nx * (wallThick * 0.5 + 0.07) : 0;
        const bz = wl.nz !== 0 ? wl.z + wl.nz * (wallThick * 0.5 + 0.07) : 0;
        batcher.addBox({
          x: bx,
          y: bandY,
          z: bz,
          w: wl.nx !== 0 ? 0.14 : arenaSize - 0.4,
          h: 0.22,
          d: wl.nz !== 0 ? 0.14 : arenaSize - 0.4,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });
      }

      // 6 Monumental Stepped Wall Buttresses per wall (24 total, framing 5 recessed 8.6m alcoves per side!)
      for (const offset of [-27.0, -16.2, -5.4, 5.4, 16.2, 27.0]) {
        const bx = wl.nx !== 0 ? wl.x + wl.nx * (wallThick * 0.5 + 1.15) : offset;
        const bz = wl.nz !== 0 ? wl.z + wl.nz * (wallThick * 0.5 + 1.15) : offset;
        const bw = wl.nx !== 0 ? 2.3 : 2.1;
        const bd = wl.nz !== 0 ? 2.3 : 2.1;

        // Main buttress pier
        batcher.addBox({
          x: bx,
          y: catY + (wallHeight - catY) * 0.5,
          z: bz,
          w: bw,
          h: wallHeight - catY,
          d: bd,
          material: mats.slateMat,
          collide: true,
          raycast: true,
        });
        // Stepped lower buttress plinth
        batcher.addBox({
          x: bx + wl.nx * 0.45,
          y: catY + 0.9,
          z: bz + wl.nz * 0.45,
          w: wl.nx !== 0 ? 3.2 : 2.6,
          h: 1.8,
          d: wl.nz !== 0 ? 3.2 : 2.6,
          material: mats.alloyMat,
          collide: true,
          raycast: true,
        });
        // Angled flying-buttress upper strut tying into ceiling box-girder
        const tilt = 0.52;
        batcher.addBox({
          x: bx + wl.nx * 1.45,
          y: wallHeight - 2.1,
          z: bz + wl.nz * 1.45,
          w: wl.nx !== 0 ? 3.6 : 1.1,
          h: 0.85,
          d: wl.nz !== 0 ? 3.6 : 1.1,
          rx: wl.nz !== 0 ? -wl.nz * tilt : 0,
          rz: wl.nx !== 0 ? wl.nx * tilt : 0,
          material: mats.darkIronMat,
          castShadow: true,
          receiveShadow: false,
        });
        // Glowing vertical conduit spine up the inner face of every buttress
        batcher.addBox({
          x: bx + wl.nx * (bw * 0.5 + 0.06),
          y: catY + (wallHeight - catY) * 0.48,
          z: bz + wl.nz * (bd * 0.5 + 0.06),
          w: wl.nx !== 0 ? 0.08 : 0.14,
          h: wallHeight - catY - 3.2,
          d: wl.nz !== 0 ? 0.08 : 0.14,
          material: mats.conduitMat,
          castShadow: false,
          receiveShadow: false,
        });
      }

      // High Upper Structural Observation Gallery Ledge at Y = 9.4m
      const highY = 9.4;
      const highDepth = 2.2;
      const hx = wl.nx !== 0 ? wl.x + wl.nx * (wallThick * 0.5 + highDepth * 0.5) : 0;
      const hz = wl.nz !== 0 ? wl.z + wl.nz * (wallThick * 0.5 + highDepth * 0.5) : 0;
      batcher.addBox({
        x: hx,
        y: highY,
        z: hz,
        w: wl.nx !== 0 ? highDepth : arenaSize - 1.2,
        h: 0.42,
        d: wl.nz !== 0 ? highDepth : arenaSize - 1.2,
        material: mats.darkIronMat,
        castShadow: false,
      });
    }

    // 2. Shared 6 Walkable Stair Ramps (inserted BEFORE catwalk platforms for ultra-clean step-up ordering;
    //    12 steps => 0.20m rise per step, so even 2 steps in a 28m/s dash = 0.40m <= 0.42m STEP_HEIGHT!)
    //    2a. Twin North Citadel Grand Staircases (x = -6.4 and +6.4, climbing z: -4.0 -> -11.2)
    for (const side of [-1, 1]) {
      this._buildVoxelRamp({
        startX: side * 6.4,
        startZ: -4.0,
        baseY: 0,
        dirX: 0,
        dirZ: -1,
        width: 4.4,
        length: 7.2,
        height: catY,
        steps: 12,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
        batcher,
      });

      // 2b. South-West & South-East Breach Ramps flanking player spawn (x = +-6.4, climbing z: 13.6 -> 20.8)
      this._buildVoxelRamp({
        startX: side * 6.4,
        startZ: 13.6,
        baseY: 0,
        dirX: 0,
        dirZ: 1,
        width: 4.4,
        length: 7.2,
        height: catY,
        steps: 12,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
        batcher,
      });

      // 2c. West & East Side-Hugging Flank Ramps (x = +-16.6, climbing z: 8.8 -> 1.6 onto +-16.6 balcony landing)
      this._buildVoxelRamp({
        startX: side * 16.6,
        startZ: 8.8,
        baseY: 0,
        dirX: 0,
        dirZ: -1,
        width: 4.4,
        length: 7.2,
        height: catY,
        steps: 12,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
        batcher,
      });
      // Balcony landing connecting side-hugging ramp top (z = 1.6..-2.8) seamlessly into +-18.8 catwalk
      this._addBox({
        x: side * 16.6,
        y: catY * 0.5,
        z: -0.6,
        w: 4.4,
        h: catY,
        d: 4.4,
        material: mats.platMat,
      });
    }

    // 3. 360-Degree Elevated Tier-2 Perimeter Catwalks & North Citadel Overlook (Y = 2.40m)
    // West Catwalk Gallery (x in [-34.0, -18.8], z in [-34.0, +34.0])
    const sideCatW = half - innerX; // 15.2m
    for (const side of [-1, 1]) {
      this._addBox({
        x: side * (innerX + sideCatW * 0.5),
        y: catY * 0.5,
        z: 0,
        w: sideCatW,
        h: catY,
        d: arenaSize,
        material: mats.platMat,
      });
      // Glowing neon fascia trim along inner drop-off wall
      batcher.addBox({
        x: side * (innerX - 0.07),
        y: catY - 0.16,
        z: 4.8,
        w: 0.14,
        h: 0.24,
        d: southEdgeZ - northEdgeZ,
        material: mats.trimLongMat,
        castShadow: false,
        receiveShadow: false,
      });
    }

    // North Citadel Overlook (x in [-18.8, +18.8], z in [-34.0, -11.2] — houses Cyber-Forge & Exit Portals)
    const northD = half + northEdgeZ; // 34.0 - 11.2 = 22.8m
    this._addBox({
      x: 0,
      y: catY * 0.5,
      z: -half + northD * 0.5,
      w: innerX * 2,
      h: catY,
      d: northD,
      material: mats.platMat,
    });
    batcher.addBox({
      x: 0,
      y: catY - 0.16,
      z: northEdgeZ + 0.07,
      w: innerX * 2,
      h: 0.24,
      d: 0.14,
      material: mats.trimLongMat,
      castShadow: false,
      receiveShadow: false,
    });

    // South Breach Overlook Catwalk (x in [-18.8, +18.8], z in [+20.8, +34.0])
    const southD = half - southEdgeZ; // 34.0 - 20.8 = 13.2m
    this._addBox({
      x: 0,
      y: catY * 0.5,
      z: southEdgeZ + southD * 0.5,
      w: innerX * 2,
      h: catY,
      d: southD,
      material: mats.platMat,
    });
    batcher.addBox({
      x: 0,
      y: catY - 0.16,
      z: southEdgeZ - 0.07,
      w: innerX * 2,
      h: 0.24,
      d: 0.14,
      material: mats.trimLongMat,
      castShadow: false,
      receiveShadow: false,
    });

    // 4. Segmented Instanced Catwalk Safety Railings (with generous gates for all 6 ramps, template bridges & breach drop-bays)
    const northGaps = [
      [-9.2, -3.6],  // NW Grand Stair mouth
      [3.6, 9.2],    // NE Grand Stair mouth
      [-2.8, 2.8],   // Central Citadel breach drop-bay / central stair
      ...(extraGaps.north || []),
    ];
    this._buildSegmentedSafetyRailing({
      axis: 'X',
      fixedCoord: northEdgeZ + 0.14,
      start: -innerX + 0.2,
      end: innerX - 0.2,
      deckY: catY,
      mats,
      batcher,
      gapRanges: northGaps,
    });

    const southGaps = [
      [-9.2, -3.6],  // SW Breach Ramp mouth
      [3.6, 9.2],    // SE Breach Ramp mouth
      [-2.8, 2.8],   // Central South breach drop-bay
      ...(extraGaps.south || []),
    ];
    this._buildSegmentedSafetyRailing({
      axis: 'X',
      fixedCoord: southEdgeZ - 0.14,
      start: -innerX + 0.2,
      end: innerX - 0.2,
      deckY: catY,
      mats,
      batcher,
      gapRanges: southGaps,
    });

    const baseSideGaps = [
      [-3.4, 2.2],   // Flank balcony landing entrance
      [-9.6, -6.2],  // North-flank tactical drop-bay
      [11.4, 15.2],  // South-flank tactical drop-bay
    ];
    this._buildSegmentedSafetyRailing({
      axis: 'Z',
      fixedCoord: -innerX - 0.14,
      start: northEdgeZ + 0.2,
      end: southEdgeZ - 0.2,
      deckY: catY,
      mats,
      batcher,
      gapRanges: [...baseSideGaps, ...(extraGaps.west || [])],
    });
    this._buildSegmentedSafetyRailing({
      axis: 'Z',
      fixedCoord: innerX + 0.14,
      start: northEdgeZ + 0.2,
      end: southEdgeZ - 0.2,
      deckY: catY,
      mats,
      batcher,
      gapRanges: [...baseSideGaps, ...(extraGaps.east || [])],
    });
    // Balcony outer lip railings (north & inner west/east edge of the +-16.6 balcony landings)
    for (const side of [-1, 1]) {
      this._buildSegmentedSafetyRailing({
        axis: 'Z',
        fixedCoord: side * 14.52,
        start: -2.7,
        end: 1.5,
        deckY: catY,
        mats,
        batcher,
      });
      this._buildSegmentedSafetyRailing({
        axis: 'X',
        fixedCoord: -2.68,
        start: side < 0 ? -18.6 : 14.6,
        end: side < 0 ? -14.6 : 18.6,
        deckY: catY,
        mats,
        batcher,
      });
    }

    // 5. Elevated Perimeter Catwalk Spawn Candidates (West, East, North & South Galleries)
    return [
      { x: -23.2, y: catY, z: -16.5, zone: 'LEDGE' },
      { x: -23.2, y: catY, z: -5.5, zone: 'LEDGE' },
      { x: -23.2, y: catY, z: 5.5, zone: 'LEDGE' },
      { x: -23.2, y: catY, z: 16.5, zone: 'LEDGE' },
      { x: 23.2, y: catY, z: -16.5, zone: 'LEDGE' },
      { x: 23.2, y: catY, z: -5.5, zone: 'LEDGE' },
      { x: 23.2, y: catY, z: 5.5, zone: 'LEDGE' },
      { x: 23.2, y: catY, z: 16.5, zone: 'LEDGE' },
      { x: -11.5, y: catY, z: -22.5, zone: 'LEDGE' },
      { x: 11.5, y: catY, z: -22.5, zone: 'LEDGE' },
      { x: -7.5, y: catY, z: 24.4, zone: 'LEDGE' },
      { x: 7.5, y: catY, z: 24.4, zone: 'LEDGE' },
    ];
  }

  /**
   * Monumental Coffered Skylight Ceiling (`ceilingY = 14.4m`, wells recessed up to `16.3m`):
   * - Exposed primary & secondary box-girder ceiling ribs with chamfered flanges & neon traces
   * - `3 x 3` deep stepped coffered skylight wells with cross-mullion louver bars & starfield/flux skylights
   * - Volumetric downward skylight shafts + central SpotLight
   * - Seeded instanced hanging overhead catenary cable bundles & junction clamps
   */
  _buildDungeonCofferedCeiling(arenaSize, ceilingY, mats, biome, batcher, rng) {
    // 1. Primary Structural Box-Girder Ceiling Ribs (4 transverse + 4 longitudinal aligned with buttress grid)
    const girderOffsets = [-32.4, -10.8, 10.8, 32.4];
    for (const pos of girderOffsets) {
      // Transverse East-West box girder
      batcher.addBox({
        x: 0,
        y: ceilingY - 0.1,
        z: pos,
        w: arenaSize + 2.4,
        h: 1.55,
        d: 2.8,
        material: mats.slateMat,
        castShadow: false,
      });
      batcher.addBox({
        x: 0,
        y: ceilingY - 0.92,
        z: pos,
        w: arenaSize + 1.6,
        h: 0.24,
        d: 3.3,
        material: mats.darkIronMat,
        castShadow: false,
      });
      // Longitudinal North-South box girder
      batcher.addBox({
        x: pos,
        y: ceilingY - 0.1,
        z: 0,
        w: 2.8,
        h: 1.55,
        d: arenaSize + 2.4,
        material: mats.slateMat,
        castShadow: false,
      });
      batcher.addBox({
        x: pos,
        y: ceilingY - 0.92,
        z: 0,
        w: 3.3,
        h: 0.24,
        d: arenaSize + 1.6,
        material: mats.darkIronMat,
        castShadow: false,
      });
    }

    // 2. 3 x 3 Deep Recessed Coffered Skylight Wells (stepped up 1.9m above girder soffits!)
    const bayCenters = [-21.6, 0, 21.6];
    const outerSpan = 18.6;
    const midSpan = 15.2;
    const wellSpan = 12.6;

    for (const bx of bayCenters) {
      for (const bz of bayCenters) {
        // Tier 1 Coffer Apron Frame (Y = ceilingY + 0.55)
        const apronW = (outerSpan - midSpan) * 0.5;
        for (const s of [-1, 1]) {
          batcher.addBox({
            x: bx,
            y: ceilingY + 0.45,
            z: bz + s * (midSpan * 0.5 + apronW * 0.5),
            w: outerSpan,
            h: 0.7,
            d: apronW + 0.2,
            material: mats.slateMat,
            castShadow: false,
          });
          batcher.addBox({
            x: bx + s * (midSpan * 0.5 + apronW * 0.5),
            y: ceilingY + 0.45,
            z: bz,
            w: apronW + 0.2,
            h: 0.7,
            d: midSpan,
            material: mats.slateMat,
            castShadow: false,
          });
        }

        // Tier 2 Recessed Coffer Drum Walls (rising to Y = ceilingY + 1.75)
        const drumW = (midSpan - wellSpan) * 0.5;
        for (const s of [-1, 1]) {
          batcher.addBox({
            x: bx,
            y: ceilingY + 1.25,
            z: bz + s * (wellSpan * 0.5 + drumW * 0.5),
            w: midSpan,
            h: 1.05,
            d: drumW + 0.16,
            material: mats.darkIronMat,
            castShadow: false,
          });
          batcher.addBox({
            x: bx + s * (wellSpan * 0.5 + drumW * 0.5),
            y: ceilingY + 1.25,
            z: bz,
            w: drumW + 0.16,
            h: 1.05,
            d: wellSpan,
            material: mats.darkIronMat,
            castShadow: false,
          });
          // Glowing neon coffer perimeter trim inside each skylight well
          batcher.addBox({
            x: bx,
            y: ceilingY + 0.82,
            z: bz + s * (wellSpan * 0.5 + 0.06),
            w: wellSpan + 0.2,
            h: 0.14,
            d: 0.14,
            material: mats.trimShortMat,
            castShadow: false,
            receiveShadow: false,
          });
          batcher.addBox({
            x: bx + s * (wellSpan * 0.5 + 0.06),
            y: ceilingY + 0.82,
            z: bz,
            w: 0.14,
            h: 0.14,
            d: wellSpan + 0.2,
            material: mats.trimShortMat,
            castShadow: false,
            receiveShadow: false,
          });
        }

        // Exposed Cross-Mullion Structural Louver Ribs crossing each skylight well
        for (const mOff of [-3.1, 3.1]) {
          batcher.addBox({
            x: bx,
            y: ceilingY + 1.32,
            z: bz + mOff,
            w: wellSpan,
            h: 0.36,
            d: 0.38,
            material: mats.alloyMat,
            castShadow: false,
          });
          batcher.addBox({
            x: bx + mOff,
            y: ceilingY + 1.32,
            z: bz,
            w: 0.38,
            h: 0.36,
            d: wellSpan,
            material: mats.alloyMat,
            castShadow: false,
          });
        }

        // Glowing Recessed Skylight Vault Panel at top of coffer well (Y = ceilingY + 1.85)
        batcher.addBox({
          x: bx,
          y: ceilingY + 1.85,
          z: bz,
          w: wellSpan + 0.4,
          h: 0.2,
          d: wellSpan + 0.4,
          material: mats.skylightMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // 3. Hanging Overhead Catenary Cable Bundles draped between ceiling girders (instanced!)
    const addCableBundle = (x1, z1, x2, z2, yAnchor, sag, strands = 2) => {
      const segs = 8;
      const dx = x2 - x1;
      const dz = z2 - z1;
      const horizLen = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const perpX = -dz / Math.max(0.01, horizLen);
      const perpZ = dx / Math.max(0.01, horizLen);

      // Anchor hanger clamps at both ends
      for (const [ax, az] of [[x1, z1], [x2, z2]]) {
        batcher.addBox({
          x: ax,
          y: yAnchor + 0.35,
          z: az,
          w: 0.42,
          h: 0.7,
          d: 0.42,
          material: mats.alloyMat,
          castShadow: false,
        });
      }

      for (let st = 0; st < strands; st++) {
        const lat = (st - (strands - 1) * 0.5) * 0.24;
        const strandSag = sag + st * 0.22;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const y0 = yAnchor - strandSag * 4 * t0 * (1 - t0);
          const y1 = yAnchor - strandSag * 4 * t1 * (1 - t1);
          const mx = x1 + dx * ((t0 + t1) * 0.5) + perpX * lat;
          const mz = z1 + dz * ((t0 + t1) * 0.5) + perpZ * lat;
          const my = (y0 + y1) * 0.5;
          const ds = horizLen / segs;
          const dy = y1 - y0;
          const segLen3d = Math.hypot(ds, dy) + 0.06;
          const pitch = -Math.atan2(dy, ds);

          batcher.addBox({
            x: mx,
            y: my,
            z: mz,
            w: 0.13,
            h: 0.13,
            d: segLen3d,
            rx: pitch,
            ry: yaw,
            material: i === Math.floor(segs * 0.5) && st === 0 ? mats.conduitMat : mats.darkIronMat,
            castShadow: false,
            receiveShadow: false,
          });
        }
      }
    };

    const cableSpans = [
      [-32.4, -10.8, -10.8, -10.8],
      [10.8, -10.8, 32.4, -10.8],
      [-32.4, 10.8, -10.8, 10.8],
      [10.8, 10.8, 32.4, 10.8],
      [-10.8, -32.4, -10.8, -10.8],
      [10.8, -32.4, 10.8, -10.8],
      [-10.8, 10.8, -10.8, 32.4],
      [10.8, 10.8, 10.8, 32.4],
      [-10.8, -10.8, 10.8, -10.8],
      [-10.8, 10.8, 10.8, 10.8],
      [-21.6, -10.8, -21.6, 10.8],
      [21.6, -10.8, 21.6, 10.8],
    ];
    for (const [x1, z1, x2, z2] of cableSpans) {
      const sag = 1.15 + rng() * 0.95;
      addCableBundle(x1, z1, x2, z2, ceilingY - 1.05, sag, 2);
    }

    // 4. Downward Volumetric Skylight Shafts + Wide Central SpotLight
    const skylightColor = new THREE.Color(biome.lightColor).lerp(new THREE.Color(0xffffff), 0.35);
    const skylightShafts = [
      [0, 0],
      [-21.6, -21.6],
      [21.6, -21.6],
      [-21.6, 21.6],
      [21.6, 21.6],
    ];

    const shaftConeGeom = new THREE.CylinderGeometry(4.4, 8.8, ceilingY + 1.1, 12, 1, true);
    this._disposableGeometries.add(shaftConeGeom);
    const shaftConeMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: skylightColor,
        transparent: true,
        opacity: 0.015,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );

    const centerSpot = new THREE.SpotLight(skylightColor, 22.0, 48.0, Math.PI * 0.38, 0.75, 1.25);
    centerSpot.position.set(0, ceilingY + 1.2, 0);
    centerSpot.target.position.set(0, 0, 0);
    this.envGroup.add(centerSpot);
    this.envGroup.add(centerSpot.target);

    for (const [sx, sz] of skylightShafts) {
      const shaftMesh = new THREE.Mesh(shaftConeGeom, shaftConeMat);
      shaftMesh.position.set(sx, (ceilingY + 1.1) * 0.5, sz);
      this.envGroup.add(shaftMesh);
    }
  }

  /**
   * Places seeded tactical Supply Crate Clusters (1-3 reinforced armored cyber-crates with corner straps
   * & glowing manifest LEDs) via `InstancedBatchBuilder`, strictly collider-checked so they never block
   * ramps, breach spawns, portals, or Boss arenas.
   */
  _buildInstancedSupplyCrates(catY, mats, batcher, rng, isBossRoom) {
    const candidateClusters = [
      // Elevated catwalk promenade corners & alcove flanks
      { x: -25.8, y: catY, z: -24.5 },
      { x: 25.8, y: catY, z: -24.5 },
      { x: -26.2, y: catY, z: -11.5 },
      { x: 26.2, y: catY, z: -11.5 },
      { x: -26.2, y: catY, z: 9.5 },
      { x: 26.2, y: catY, z: 9.5 },
      { x: -25.5, y: catY, z: 25.0 },
      { x: 25.5, y: catY, z: 25.0 },
      { x: -15.5, y: catY, z: 26.8 },
      { x: 15.5, y: catY, z: 26.8 },
      { x: -14.8, y: catY, z: -26.5 },
      { x: 14.8, y: catY, z: -26.5 },
      // Lower arena flank pockets (kept clear of ramps & spawn)
      { x: -16.2, y: 0, z: -8.6 },
      { x: 16.2, y: 0, z: -8.6 },
      { x: -16.2, y: 0, z: 16.8 },
      { x: 16.2, y: 0, z: 16.8 },
    ];

    const addSingleCrate = (cx, baseY, cz, size) => {
      batcher.addBox({
        x: cx,
        y: baseY + size * 0.5,
        z: cz,
        w: size,
        h: size,
        d: size,
        material: mats.alloyMat,
        collide: true,
        raycast: true,
      });
      // Dark reinforced frame band + glowing manifest LED strip
      batcher.addBox({
        x: cx,
        y: baseY + size * 0.5,
        z: cz,
        w: size + 0.06,
        h: 0.16,
        d: size + 0.06,
        material: mats.darkIronMat,
        castShadow: false,
      });
      batcher.addBox({
        x: cx,
        y: baseY + size * 0.72,
        z: cz + (cz < 0 ? 1 : -1) * (size * 0.5 + 0.03),
        w: size * 0.46,
        h: 0.08,
        d: 0.05,
        material: mats.hazardGlowMat,
        castShadow: false,
        receiveShadow: false,
      });
    };

    const probe = new THREE.Box3();
    for (const spot of candidateClusters) {
      if (rng() > 0.78) continue;
      if (isBossRoom && spot.y < 0.5 && Math.hypot(spot.x, spot.z + 1.0) < 13.5) continue;

      const jx = spot.x + (rng() - 0.5) * 0.8;
      const jz = spot.z + (rng() - 0.5) * 0.8;
      probe.min.set(jx - 1.65, spot.y + 0.08, jz - 1.65);
      probe.max.set(jx + 1.65, spot.y + 2.4, jz + 1.65);

      let blocked = false;
      for (const col of this.colliders) {
        if (col.max.y > spot.y + 0.08 && probe.intersectsBox(col)) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (const hz of this.hazardZones) {
          if (probe.intersectsBox(hz.box)) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) continue;

      const mainSize = 1.08;
      addSingleCrate(jx - 0.42, spot.y, jz, mainSize);
      addSingleCrate(jx + 0.62, spot.y, jz + 0.18, 0.88);
      if (rng() < 0.65) {
        addSingleCrate(jx - 0.18, spot.y + mainSize, jz + 0.06, 0.76);
      }
    }
  }

  /**
   * Builds one of 5 distinct procedural Two-Tier Room Geometry Templates inside the `68m x 68m` arena,
   * returning `{ candidates, railingGaps }` so perimeter catwalk railings automatically leave open gates
   * wherever overhead skybridges or template stairs dock!
   */
  _buildRoomTemplateGeometry(template, wallHeight, catY, mats, isBossRoom, biome, rng, batcher) {
    const candidates = [];
    const railingGaps = { north: [], south: [], west: [], east: [] };
    const jit = (amt = 0.7) => (rng() - 0.5) * 2 * amt;

    // North Citadel Overlook front vantage nodes
    candidates.push(
      { x: -6.2, y: catY, z: -14.8, zone: 'LEDGE' },
      { x: 6.2, y: catY, z: -14.8, zone: 'LEDGE' },
      { x: 0.0, y: catY, z: -20.5, zone: 'LEDGE' }
    );

    if (template === 'TWIN_CATWALKS') {
      // Twin inner North-South Overhead Assault Skybridges (Y = 2.52m, hollow 2.18m underpass!)
      // spanning the full 32.0m arena from North Citadel (z = -11.2) to South Breach Catwalk (z = +20.8)
      // at x = -11.6 and x = +11.6 (completely clear of x = +-6.4 stairs and x = +-16.6 flank ramps!)
      for (const side of [-1, 1]) {
        const bx = side * 11.6;
        railingGaps.north.push([bx - 2.3, bx + 2.3]);
        railingGaps.south.push([bx - 2.3, bx + 2.3]);
        this._buildOverheadBridge({
          x: bx,
          z: 4.8,
          w: 3.8,
          d: 32.0,
          axis: 'Z',
          mats,
          batcher,
          sideRailingGaps: isBossRoom ? [] : [[-2.0, 2.8]],
        });

        this._buildDungeonSteppedPillar(side * 15.6, -7.2, 0, wallHeight, mats, batcher);
        this._buildDungeonSteppedPillar(side * 15.6, 12.8, 0, wallHeight, mats, batcher);

        candidates.push(
          { x: bx, y: 2.52, z: -6.2, zone: 'LEDGE' },
          { x: bx, y: 2.52, z: 0.4, zone: 'LEDGE' },
          { x: bx, y: 2.52, z: 8.4, zone: 'LEDGE' },
          { x: side * 15.2, y: 0, z: -2.0, zone: 'FLANK' }
        );
      }

      // Central East-West Overhead Cross-Bridge linking the Twin Skybridges at z = +0.4 (omitted in Boss rooms)
      if (!isBossRoom && biome.id !== 'REACTOR_CORE') {
        this._buildOverheadBridge({
          x: 0,
          z: 0.4,
          w: 19.4,
          d: 3.8,
          axis: 'X',
          mats,
          batcher,
        });
        candidates.push({ x: 0, y: 2.52, z: 0.4, zone: 'LEDGE' });
      }

      const canyonCovers = isBossRoom
        ? [
            { x: -15.2, z: 4.5, w: 3.0, h: 1.15, d: 1.1 },
            { x: 15.2, z: 4.5, w: 3.0, h: 1.15, d: 1.1 },
          ]
        : [
            { x: -4.2 + jit(0.4), z: 5.8 + jit(0.4), w: 3.0, h: 1.15, d: 1.05 },
            { x: 4.2 + jit(0.4), z: -2.6 + jit(0.4), w: 3.0, h: 1.15, d: 1.05 },
          ];
      for (const cv of canyonCovers) {
        this._addCoverBlock(cv.x, 0, cv.z, cv.w, cv.h, cv.d, mats, batcher);
      }

      candidates.push(
        { x: -4.8, y: 0, z: -8.2, zone: 'GROUND' },
        { x: 4.8, y: 0, z: -8.2, zone: 'GROUND' },
        { x: -4.6, y: 0, z: 1.5, zone: 'GROUND' },
        { x: 4.6, y: 0, z: 1.5, zone: 'GROUND' },
        { x: 0.0, y: 0, z: 6.2, zone: 'GROUND' },
        { x: 0.0, y: 0, z: -5.2, zone: 'GROUND' }
      );
      return { candidates, railingGaps };
    }

    if (template === 'PILLAR_LABYRINTH') {
      const innerColX = isBossRoom ? 10.6 : 8.2;
      const pillarSlots = [
        { x: -innerColX, z: -6.8 },
        { x: innerColX, z: -6.8 },
        { x: -innerColX, z: 5.2 },
        { x: innerColX, z: 5.2 },
        { x: -14.6, z: -7.8 },
        { x: 14.6, z: -7.8 },
        { x: -14.6, z: 10.8 },
        { x: 14.6, z: 10.8 },
      ];
      const omitIdx = Math.floor(rng() * 4) + 4;
      pillarSlots.forEach((slot, idx) => {
        if (idx === omitIdx) return;
        this._buildDungeonSteppedPillar(slot.x + jit(0.4), slot.z + jit(0.4), 0, wallHeight, mats, batcher);
      });

      // East & West Cantilevered Overhead Sky-Spurs projecting out from the perimeter catwalks at z = -6.8
      for (const side of [-1, 1]) {
        railingGaps[side < 0 ? 'west' : 'east'].push([-9.4, -4.2]);
        this._buildOverheadBridge({
          x: side * 14.8,
          z: -6.8,
          w: 8.0,
          d: 4.0,
          axis: 'X',
          mats,
          batcher,
        });
        candidates.push({ x: side * 13.8, y: 2.52, z: -6.8, zone: 'LEDGE' });
      }

      // Central Mid-Tier Bastion (omitted in Boss & Reactor Core rooms)
      if (!isBossRoom && biome.id !== 'REACTOR_CORE') {
        const towerY = 1.4;
        this._addBox({
          x: 0,
          y: towerY * 0.5,
          z: -0.6,
          w: 7.2,
          h: towerY,
          d: 6.4,
          material: mats.platMat,
        });
        for (const side of [-1, 1]) {
          this._buildVoxelRamp({
            startX: side * 8.1,
            startZ: -0.6,
            baseY: 0,
            dirX: -side,
            dirZ: 0,
            width: 3.4,
            length: 4.5,
            height: towerY,
            steps: 7,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
            batcher,
          });
        }
        candidates.push(
          { x: -1.8, y: towerY, z: -0.6, zone: 'LEDGE' },
          { x: 1.8, y: towerY, z: -0.6, zone: 'LEDGE' }
        );
      }

      const bunkers = [
        { x: -11.4 + jit(0.5), z: -0.6 + jit(0.5) },
        { x: 11.4 + jit(0.5), z: -0.6 + jit(0.5) },
        { x: -5.4 + jit(0.5), z: 9.4 + jit(0.5) },
        { x: 5.4 + jit(0.5), z: 9.4 + jit(0.5) },
      ];
      bunkers.forEach((bk, idx) => {
        if (rng() < 0.85 || idx < 2) {
          this._addCoverBlock(bk.x, 0, bk.z, 3.0, 1.15, 1.0, mats, batcher);
        }
      });

      candidates.push(
        { x: 0.0, y: 0, z: -8.6, zone: 'GROUND' },
        { x: -11.8, y: 0, z: -4.2, zone: 'FLANK' },
        { x: 11.8, y: 0, z: -4.2, zone: 'FLANK' },
        { x: -12.0, y: 0, z: 6.5, zone: 'GROUND' },
        { x: 12.0, y: 0, z: 6.5, zone: 'GROUND' },
        { x: -4.2, y: 0, z: 5.6, zone: 'GROUND' },
        { x: 4.2, y: 0, z: 5.6, zone: 'GROUND' },
        { x: 0.0, y: 0, z: 7.8, zone: 'GROUND' }
      );
      return { candidates, railingGaps };
    }

    if (template === 'SUNKEN_ARENA') {
      // Amphitheater intermediate terrace ring (Y = 1.20m) stepping down into the central Y = 0 combat pit!
      const midY = 1.2;
      for (const side of [-1, 1]) {
        const tx = side * 14.8;
        this._addBox({
          x: tx,
          y: midY * 0.5,
          z: 10.6,
          w: 7.8,
          h: midY,
          d: 9.2,
          material: mats.platMat,
        });
        batcher.addBox({
          x: tx - side * 3.94,
          y: midY - 0.12,
          z: 10.6,
          w: 0.12,
          h: 0.2,
          d: 9.2,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });
        this._buildVoxelRamp({
          startX: side * 7.3,
          startZ: 10.6,
          baseY: 0,
          dirX: side,
          dirZ: 0,
          width: 3.8,
          length: 3.6,
          height: midY,
          steps: 6,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
          batcher,
        });
        candidates.push({ x: tx, y: midY, z: 10.6, zone: 'LEDGE' });
      }

      // Twin North-West & North-East Diagonal/Flank Overhead Skybridges spanning from West/East Catwalks
      // across the corners to the North Citadel Overlook!
      for (const side of [-1, 1]) {
        railingGaps[side < 0 ? 'west' : 'east'].push([-9.8, -5.0]);
        this._buildOverheadBridge({
          x: side * 14.8,
          z: -7.4,
          w: 8.0,
          d: 4.0,
          axis: 'X',
          mats,
          batcher,
        });
        candidates.push({ x: side * 14.0, y: 2.52, z: -7.4, zone: 'LEDGE' });
      }

      for (const [px, pz] of [[-11.2, -4.4], [11.2, -4.4], [-11.2, 5.4], [11.2, 5.4]]) {
        this._buildDungeonSteppedPillar(px, pz, 0, wallHeight, mats, batcher);
      }

      if (!isBossRoom) {
        for (const cv of [
          { x: -5.2 + jit(0.6), z: 2.2 + jit(0.5), w: 3.2, h: 1.15, d: 1.05 },
          { x: 5.2 + jit(0.6), z: 2.2 + jit(0.5), w: 3.2, h: 1.15, d: 1.05 },
          { x: rng() < 0.5 ? -3.8 : 3.8, z: -4.2, w: 3.0, h: 1.15, d: 1.05 },
        ]) {
          this._addCoverBlock(cv.x, 0, cv.z, cv.w, cv.h, cv.d, mats, batcher);
        }
      }

      candidates.push(
        { x: -5.8, y: 0, z: -8.2, zone: 'GROUND' },
        { x: 5.8, y: 0, z: -8.2, zone: 'GROUND' },
        { x: -6.4, y: 0, z: -0.4, zone: 'GROUND' },
        { x: 6.4, y: 0, z: -0.4, zone: 'GROUND' },
        { x: 0.0, y: 0, z: -3.6, zone: 'GROUND' },
        { x: 0.0, y: 0, z: 4.8, zone: 'GROUND' },
        { x: -5.6, y: 0, z: 7.8, zone: 'FLANK' },
        { x: 5.6, y: 0, z: 7.8, zone: 'FLANK' }
      );
      return { candidates, railingGaps };
    }

    if (template === 'TIERED_FORTRESS') {
      const midY = 1.2;

      if (!isBossRoom && biome.id !== 'REACTOR_CORE') {
        // Grand Mid-Tier Fortress Bastion (Y = 1.20m) + Twin Overhead Flank Skybridges (Y = 2.52m)
        this._addBox({
          x: 0,
          y: midY * 0.5,
          z: -4.2,
          w: 23.6,
          h: midY,
          d: 8.4,
          material: mats.platMat,
        });
        batcher.addBox({
          x: 0,
          y: midY - 0.12,
          z: 0.04,
          w: 23.6,
          h: 0.18,
          d: 0.12,
          material: mats.trimLongMat,
          castShadow: false,
          receiveShadow: false,
        });

        // 3 Wide Frontal Ramps (0 -> 1.20m, 6 steps = 0.20m/step)
        for (const rx of [-8.4, 0.0, 8.4]) {
          this._buildVoxelRamp({
            startX: rx,
            startZ: 3.6,
            baseY: 0,
            dirX: 0,
            dirZ: -1,
            width: 3.8,
            length: 3.6,
            height: midY,
            steps: 6,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
            batcher,
          });
        }
        // Twin Upper Ramps from Mid-Fortress (1.20m) up to North Citadel (2.40m, 6 steps = 0.20m/step)
        for (const side of [-1, 1]) {
          this._buildVoxelRamp({
            startX: side * 6.4,
            startZ: -7.6,
            baseY: midY,
            dirX: 0,
            dirZ: -1,
            width: 4.4,
            length: 3.6,
            height: catY - midY,
            steps: 6,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
            batcher,
          });
        }

        for (const bx of [-4.4, 4.4]) {
          if (rng() < 0.85) {
            this._addCoverBlock(bx + jit(0.4), midY, -0.8, 2.8, 1.05, 0.9, mats, batcher);
          }
        }
        this._addCoverBlock(-6.4 + jit(0.5), 0, 8.2, 3.0, 1.15, 1.0, mats, batcher);
        this._addCoverBlock(6.4 + jit(0.5), 0, 8.2, 3.0, 1.15, 1.0, mats, batcher);

        candidates.push(
          { x: -8.6, y: midY, z: -4.4, zone: 'LEDGE' },
          { x: -2.8, y: midY, z: -4.4, zone: 'LEDGE' },
          { x: 2.8, y: midY, z: -4.4, zone: 'LEDGE' },
          { x: 8.6, y: midY, z: -4.4, zone: 'LEDGE' },
          { x: 0.0, y: midY, z: -2.2, zone: 'LEDGE' }
        );
      } else {
        // Split Twin Fortress Wings leaving central Boss / Reactor Court wide open
        for (const side of [-1, 1]) {
          const bx = side * 12.2;
          this._addBox({
            x: bx,
            y: midY * 0.5,
            z: 5.2,
            w: 4.4,
            h: midY,
            d: 7.2,
            material: mats.platMat,
          });
          this._buildVoxelRamp({
            startX: bx,
            startZ: 12.4,
            baseY: 0,
            dirX: 0,
            dirZ: -1,
            width: 3.8,
            length: 3.6,
            height: midY,
            steps: 6,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
            batcher,
          });
          candidates.push({ x: bx, y: midY, z: 5.2, zone: 'LEDGE' });
        }
      }

      // Twin High Flank Skybridges linking West & East Catwalks to North Citadel corners
      for (const side of [-1, 1]) {
        railingGaps[side < 0 ? 'west' : 'east'].push([-10.2, -5.4]);
        this._buildOverheadBridge({
          x: side * 15.2,
          z: -7.8,
          w: 7.2,
          d: 3.8,
          axis: 'X',
          mats,
          batcher,
        });
      }

      for (const [px, pz] of [[-13.8, -8.8], [13.8, -8.8], [-13.8, 10.6], [13.8, 10.6]]) {
        this._buildDungeonSteppedPillar(px, pz, 0, wallHeight, mats, batcher);
      }

      candidates.push(
        { x: -12.2, y: 0, z: 9.2, zone: 'GROUND' },
        { x: 12.2, y: 0, z: 9.2, zone: 'GROUND' },
        { x: -4.4, y: 0, z: 6.4, zone: 'GROUND' },
        { x: 4.4, y: 0, z: 6.4, zone: 'GROUND' },
        { x: 0.0, y: 0, z: 6.8, zone: 'GROUND' }
      );
      return { candidates, railingGaps };
    }

    // Default Template: CENTRAL_CORE
    for (const [px, pz] of [[-12.4, -6.6], [12.4, -6.6], [-12.4, 8.6], [12.4, 8.6]]) {
      this._buildDungeonSteppedPillar(px + jit(0.3), pz + jit(0.3), 0, wallHeight, mats, batcher);
    }

    // Central North Citadel Staircase (when center is not occupied by solid non-boss Reactor Pillar)
    if (biome.id !== 'REACTOR_CORE' || isBossRoom) {
      this._buildVoxelRamp({
        startX: 0,
        startZ: -4.0,
        baseY: 0,
        dirX: 0,
        dirZ: -1,
        width: 5.0,
        length: 7.2,
        height: catY,
        steps: 12,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
        batcher,
      });
    }

    // Twin Flanking Overhead Skybridges connecting West/East Perimeter Catwalks to the Central Columns!
    for (const side of [-1, 1]) {
      railingGaps[side < 0 ? 'west' : 'east'].push([6.2, 11.0]);
      this._buildOverheadBridge({
        x: side * 15.6,
        z: 8.6,
        w: 6.4,
        d: 3.8,
        axis: 'X',
        mats,
        batcher,
      });
      candidates.push({ x: side * 15.6, y: 2.52, z: 8.6, zone: 'LEDGE' });
    }

    if (!isBossRoom && biome.id !== 'REACTOR_CORE') {
      const daisY = 0.8;
      this._addBox({
        x: 0,
        y: daisY * 0.5,
        z: 1.0,
        w: 7.4,
        h: daisY,
        d: 7.4,
        material: mats.platMat,
      });
      for (const [dx, dz] of [[0, 1], [-1, 0], [1, 0]]) {
        this._buildVoxelRamp({
          startX: dx * 5.7,
          startZ: 1.0 + dz * 5.7,
          baseY: 0,
          dirX: -dx,
          dirZ: -dz,
          width: 3.2,
          length: 2.0,
          height: daisY,
          steps: 4,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
          batcher,
        });
      }
      candidates.push(
        { x: -1.8, y: daisY, z: 1.0, zone: 'LEDGE' },
        { x: 1.8, y: daisY, z: 1.0, zone: 'LEDGE' }
      );
    }

    const coreCovers = [
      { x: -6.2 + jit(0.5), z: 6.8 + jit(0.4), w: 3.4, h: 1.15, d: 1.05 },
      { x: 6.2 + jit(0.5), z: 6.8 + jit(0.4), w: 3.4, h: 1.15, d: 1.05 },
      { x: -6.0 + jit(0.5), z: -3.2 + jit(0.4), w: 3.0, h: 1.15, d: 1.0 },
      { x: 6.0 + jit(0.5), z: -3.2 + jit(0.4), w: 3.0, h: 1.15, d: 1.0 },
    ];
    coreCovers.forEach((cv, idx) => {
      if (!isBossRoom && (idx < 2 || rng() < 0.75)) {
        this._addCoverBlock(cv.x, 0, cv.z, cv.w, cv.h, cv.d, mats, batcher);
      }
    });

    candidates.push(
      { x: -4.8, y: 0, z: -8.6, zone: 'GROUND' },
      { x: 4.8, y: 0, z: -8.6, zone: 'GROUND' },
      { x: -9.8, y: 0, z: 1.2, zone: 'GROUND' },
      { x: 9.8, y: 0, z: 1.2, zone: 'GROUND' },
      { x: -5.4, y: 0, z: 1.2, zone: 'GROUND' },
      { x: 5.4, y: 0, z: 1.2, zone: 'GROUND' },
      { x: -12.4, y: 0, z: 14.2, zone: 'FLANK' },
      { x: 12.4, y: 0, z: 14.2, zone: 'FLANK' },
      { x: 0.0, y: 0, z: 7.4, zone: 'GROUND' }
    );
    return { candidates, railingGaps };
  }

  /**
   * DATA_VAULT (Depth 1-3) Centerpieces:
   * Towering Mainframe Server Monoliths in the recessed perimeter wall alcoves & North Sanctuary,
   * packed with instanced horizontal blade-server racks, high-density electric-blue LED telemetry
   * strips, and overhead cryo-busbar conduits rising into the coffered ceiling girders.
   */
  _buildDataVaultCenterpieces(wallHeight, catY, mats, batcher, rng) {
    const cyanLedMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#00f2ff'),
        emissive: new THREE.Color('#00f2ff'),
        emissiveIntensity: 1.65,
        roughness: 0.2,
      })
    );

    const buildServerMonolith = (mx, baseY, mz, faceDirX, faceDirZ, height = 8.8) => {
      const w = faceDirX !== 0 ? 2.4 : 3.6;
      const d = faceDirZ !== 0 ? 2.4 : 3.6;

      // Stepped armored monolith cabinet + collider
      batcher.addBox({
        x: mx,
        y: baseY + 0.25,
        z: mz,
        w: w + 0.5,
        h: 0.5,
        d: d + 0.5,
        material: mats.slateMat,
        collide: true,
        raycast: true,
      });
      batcher.addBox({
        x: mx,
        y: baseY + height * 0.5,
        z: mz,
        w,
        h: height,
        d,
        material: mats.darkIronMat,
        collide: true,
        raycast: true,
      });
      // Crown cooling shroud + overhead cryo-busbar riser into ceiling
      batcher.addBox({
        x: mx,
        y: baseY + height + 0.3,
        z: mz,
        w: w + 0.36,
        h: 0.6,
        d: d + 0.36,
        material: mats.alloyMat,
        castShadow: false,
      });
      const riserH = Math.max(0.8, wallHeight - (baseY + height + 0.5));
      batcher.addBox({
        x: mx,
        y: baseY + height + 0.5 + riserH * 0.5,
        z: mz,
        w: 0.55,
        h: riserH,
        d: 0.55,
        material: mats.slateMat,
        castShadow: false,
      });
      batcher.addBox({
        x: mx + faceDirX * 0.3,
        y: baseY + height + 0.5 + riserH * 0.5,
        z: mz + faceDirZ * 0.3,
        w: 0.12,
        h: riserH,
        d: 0.12,
        material: mats.conduitMat,
        castShadow: false,
        receiveShadow: false,
      });

      // 11 Stacked Blade-Server Rack Bays & LED Telemetry Arrays across front face
      const fx = mx + faceDirX * (w * 0.5 + 0.05);
      const fz = mz + faceDirZ * (d * 0.5 + 0.05);
      for (let r = 0; r < 11; r++) {
        const ry = baseY + 0.95 + r * ((height - 1.5) / 11);
        batcher.addBox({
          x: fx,
          y: ry,
          z: fz,
          w: faceDirX !== 0 ? 0.12 : w - 0.5,
          h: 0.32,
          d: faceDirZ !== 0 ? 0.12 : d - 0.5,
          material: mats.alloyMat,
          castShadow: false,
        });
        for (const colOff of [-0.95, -0.32, 0.32, 0.95]) {
          if (rng() < 0.22) continue;
          const ledMat = (r + Math.round(colOff * 3)) % 3 === 0 ? cyanLedMat : mats.neonPureMat;
          batcher.addBox({
            x: fx + (faceDirZ !== 0 ? colOff : faceDirX * 0.06),
            y: ry,
            z: fz + (faceDirX !== 0 ? colOff : faceDirZ * 0.06),
            w: faceDirX !== 0 ? 0.05 : 0.36,
            h: 0.09,
            d: faceDirZ !== 0 ? 0.05 : 0.36,
            material: ledMat,
            castShadow: false,
            receiveShadow: false,
          });
        }
      }
    };

    // Populate West, East & North Sanctuary alcoves with towering Server Monoliths
    for (const side of [-1, 1]) {
      for (const az of [-21.6, -10.8, 0.0, 10.8, 21.6]) {
        buildServerMonolith(side * 31.0, catY, az, -side, 0, 8.6 + (Math.abs(az) < 1 ? 1.2 : 0));
      }
      buildServerMonolith(side * 10.8, catY, -31.0, 0, 1, 9.4);
    }
    buildServerMonolith(0.0, catY, -31.2, 0, 1, 10.2);
  }

  /**
   * ALIEN_SANCTUM (Depth 4-6) Centerpieces:
   * Recessed Obsidian Alcove Shrines housing levitating multi-faceted Emerald Xeno-Crystal clusters
   * & rotating containment glyph rings along all 4 perimeter galleries.
   */
  _buildAlienSanctumCenterpieces(wallHeight, catY, mats, batcher, rng) {
    const emeraldCoreMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#00ff88'),
        emissive: new THREE.Color('#00ff88'),
        emissiveIntensity: 1.95,
        roughness: 0.16,
        metalness: 0.12,
      })
    );
    const glyphWireMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0x55ffc0,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      })
    );

    const crystalGeom = new THREE.OctahedronGeometry(0.68, 0);
    const shardGeom = new THREE.OctahedronGeometry(0.32, 0);
    const ringGeom = new THREE.TorusGeometry(1.18, 0.06, 6, 16);
    this._disposableGeometries.add(crystalGeom);
    this._disposableGeometries.add(shardGeom);
    this._disposableGeometries.add(ringGeom);

    const floatingClusters = [];

    const buildCrystalAlcoveShrine = (sx, baseY, sz, nx, nz) => {
      // Stepped obsidian ritual altar plinth + twin tapered monolith arch jambs (instanced!)
      batcher.addBox({
        x: sx,
        y: baseY + 0.35,
        z: sz,
        w: 3.2,
        h: 0.7,
        d: 3.2,
        material: mats.slateMat,
        collide: true,
        raycast: true,
      });
      batcher.addBox({
        x: sx,
        y: baseY + 0.9,
        z: sz,
        w: 2.2,
        h: 0.45,
        d: 2.2,
        material: mats.darkIronMat,
        collide: true,
        raycast: true,
      });
      batcher.addBox({
        x: sx,
        y: baseY + 1.16,
        z: sz,
        w: 1.6,
        h: 0.08,
        d: 1.6,
        material: emeraldCoreMat,
        castShadow: false,
        receiveShadow: false,
      });

      // Twin arch obelisk jambs & corbeled lintel framing the alcove shrine
      const latX = nz !== 0 ? 1 : 0;
      const latZ = nx !== 0 ? 1 : 0;
      for (const s of [-1, 1]) {
        const jx = sx + latX * s * 1.65;
        const jz = sz + latZ * s * 1.65;
        batcher.addBox({
          x: jx,
          y: baseY + 3.6,
          z: jz,
          w: 0.72,
          h: 7.2,
          d: 0.72,
          material: mats.pillarMat,
          collide: true,
          raycast: true,
        });
        batcher.addBox({
          x: jx + nx * 0.38,
          y: baseY + 3.6,
          z: jz + nz * 0.38,
          w: 0.12,
          h: 6.2,
          d: 0.12,
          material: mats.conduitMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
      batcher.addBox({
        x: sx,
        y: baseY + 7.45,
        z: sz,
        w: latX ? 4.3 : 1.3,
        h: 0.75,
        d: latZ ? 4.3 : 1.3,
        material: mats.slateMat,
        castShadow: false,
      });

      // Animated Levitating Emerald Crystal Cluster + Orbiting Shards + Glyph Ring
      const cluster = new THREE.Group();
      const baseFloatY = baseY + 2.85;
      cluster.position.set(sx, baseFloatY, sz);
      this.envGroup.add(cluster);

      const mainCrystal = new THREE.Mesh(crystalGeom, emeraldCoreMat);
      mainCrystal.scale.set(0.85, 1.95, 0.85);
      cluster.add(mainCrystal);

      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2;
        const shard = new THREE.Mesh(shardGeom, emeraldCoreMat);
        shard.position.set(Math.cos(ang) * 0.92, (k - 1) * 0.34, Math.sin(ang) * 0.92);
        shard.scale.set(0.65, 1.45, 0.65);
        shard.rotation.z = 0.24 * (k % 2 === 0 ? 1 : -1);
        cluster.add(shard);
      }

      const glyphRing = new THREE.Mesh(ringGeom, glyphWireMat);
      glyphRing.rotation.x = Math.PI * 0.38;
      cluster.add(glyphRing);

      floatingClusters.push({
        cluster,
        glyphRing,
        baseFloatY,
        phase: rng() * Math.PI * 2,
        speed: 0.65 + rng() * 0.35,
      });
    };

    for (const side of [-1, 1]) {
      for (const az of [-21.6, 0.0, 21.6]) {
        buildCrystalAlcoveShrine(side * 30.8, catY, az, -side, 0);
      }
      buildCrystalAlcoveShrine(side * 10.8, catY, -30.8, 0, 1);
    }

    this._animatedCallbacks.push((dt, elapsed) => {
      for (const fc of floatingClusters) {
        fc.cluster.rotation.y += dt * fc.speed;
        fc.cluster.position.y = fc.baseFloatY + Math.sin(elapsed * 2.1 + fc.phase) * 0.24;
        fc.glyphRing.rotation.z -= dt * 1.1;
      }
    });
  }

  /**
   * SLAG_FOUNDRY (Depth 7-9) Centerpieces:
   * - Sunken Glowing Molten Slag Channels (`22 DPS`, `BURN`) filtered cleanly against active colliders
   * - Heavy Industrial Flanged Smelt-Pipes descending from ceiling girders into wall smelting crucibles
   * - Instanced Industrial Amber-Chevron Hazard Barriers along crucible bays & slag channels
   */
  _buildSlagFoundryCenterpieces(wallHeight, catY, mats, batcher, rng, isBossRoom) {
    const lavaTex = this._trackTexturePair(createMoltenLavaTextures(7, 1));
    const lavaMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: lavaTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: lavaTex.emissiveMap,
        bumpMap: lavaTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.8,
        roughness: 0.32,
      })
    );

    // 1. Sunken Molten Slag Hazard Channels (strictly validated clear of ramps, spawn (0,0,15.5) & Boss court)
    const candidateStrips = [
      { x: 0.0, z: 11.4, w: 6.6, d: 2.0 },
      { x: -11.6, z: -1.4, w: 2.2, d: 8.2 },
      { x: 11.6, z: -1.4, w: 2.2, d: 8.2 },
      { x: -7.4, z: 4.2, w: 2.1, d: 7.4 },
      { x: 7.4, z: 4.2, w: 2.1, d: 7.4 },
      { x: -4.2, z: 6.8, w: 2.0, d: 4.6 },
      { x: 4.2, z: 6.8, w: 2.0, d: 4.6 },
      { x: 0.0, z: -1.8, w: 6.2, d: 2.0 },
      { x: -12.2, z: 14.2, w: 2.1, d: 5.4 },
      { x: 12.2, z: 14.2, w: 2.1, d: 5.4 },
      { x: -2.4, z: -8.2, w: 1.9, d: 4.4 },
      { x: 2.4, z: -8.2, w: 1.9, d: 4.4 },
    ];

    const placedStrips = [];
    const testBox = new THREE.Box3();
    for (const st of candidateStrips) {
      if (placedStrips.length >= 3) break;
      if (isBossRoom && Math.hypot(st.x, st.z + 1.0) < 9.5) continue;
      testBox.min.set(st.x - st.w * 0.56, 0.08, st.z - st.d * 0.56);
      testBox.max.set(st.x + st.w * 0.56, 1.8, st.z + st.d * 0.56);
      let overlapsStructure = false;
      for (const col of this.colliders) {
        if (col.max.y > 0.08 && testBox.intersectsBox(col)) {
          overlapsStructure = true;
          break;
        }
      }
      if (!overlapsStructure) {
        placedStrips.push(st);
      }
    }

    for (const st of placedStrips) {
      // Recessed smelting trough curb + glowing scrolling magma river
      batcher.addBox({
        x: st.x,
        y: 0.04,
        z: st.z,
        w: st.w + 0.46,
        h: 0.08,
        d: st.d + 0.46,
        material: mats.darkIronMat,
        castShadow: false,
      });
      this._addBox({
        x: st.x,
        y: 0.08,
        z: st.z,
        w: st.w,
        h: 0.06,
        d: st.d,
        material: lavaMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });

      const hazBox = new THREE.Box3(
        new THREE.Vector3(st.x - st.w * 0.48, -0.2, st.z - st.d * 0.48),
        new THREE.Vector3(st.x + st.w * 0.48, 0.45, st.z + st.d * 0.48)
      );
      this.hazardZones.push({ box: hazBox, dps: 22, element: 'BURN' });

      const lavaLight = new THREE.PointLight(0xff5500, 5.2, 13, 1.55);
      lavaLight.position.set(st.x, 1.4, st.z);
      this.envGroup.add(lavaLight);
    }

    // 2. Heavy Industrial Smelt-Pipes, Flanged Manifolds & Wall Crucible Vats (all instanced!)
    const addHazardBarrier = (bx, by, bz, ry = 0) => {
      batcher.addBox({
        x: bx,
        y: by + 0.52,
        z: bz,
        w: 2.5,
        h: 1.04,
        d: 0.56,
        ry,
        material: mats.darkIronMat,
        collide: true,
        raycast: true,
      });
      for (const sx of [-0.78, 0, 0.78]) {
        const cos = Math.cos(ry);
        const sin = Math.sin(ry);
        batcher.addBox({
          x: bx + sx * cos,
          y: by + 0.72,
          z: bz - sx * sin,
          w: 0.34,
          h: 0.24,
          d: 0.62,
          ry,
          material: mats.hazardGlowMat,
          castShadow: false,
          receiveShadow: false,
        });
      }
    };

    for (const side of [-1, 1]) {
      // Long horizontal overhead arterial smelt-pipe running North-South along upper gallery
      batcher.addCylinder({
        x: side * 29.8,
        y: wallHeight - 3.0,
        z: 0,
        radius: 0.58,
        length: 62.0,
        rx: Math.PI * 0.5,
        material: mats.darkIronMat,
      });

      for (const az of [-21.6, -10.8, 0.0, 10.8, 21.6]) {
        const vx = side * 31.2;
        // Crucible vat basin + glowing molten slag pool in recessed wall alcove
        batcher.addBox({
          x: vx,
          y: catY + 0.9,
          z: az,
          w: 3.0,
          h: 1.8,
          d: 3.6,
          material: mats.slateMat,
          collide: true,
          raycast: true,
        });
        batcher.addBox({
          x: vx,
          y: catY + 1.84,
          z: az,
          w: 2.2,
          h: 0.12,
          d: 2.8,
          material: mats.neonPureMat,
          castShadow: false,
          receiveShadow: false,
        });

        // Twin vertical heavy industrial downcomer pipes with bolt flanges & glowing sight-glasses
        for (const pzOff of [-0.85, 0.85]) {
          const pipeH = wallHeight - catY - 1.6;
          batcher.addCylinder({
            x: vx - side * 0.2,
            y: catY + 1.6 + pipeH * 0.5,
            z: az + pzOff,
            radius: 0.44,
            length: pipeH,
            material: mats.alloyMat,
            raycast: true,
          });
          for (const fy of [catY + 3.0, catY + 6.2, catY + 9.4]) {
            batcher.addCylinder({
              x: vx - side * 0.2,
              y: fy,
              z: az + pzOff,
              radius: 0.58,
              length: 0.28,
              material: mats.darkIronMat,
              castShadow: false,
            });
          }
          batcher.addCylinder({
            x: vx - side * 0.2,
            y: catY + 4.6,
            z: az + pzOff,
            radius: 0.47,
            length: 0.65,
            material: mats.hazardGlowMat,
            castShadow: false,
            receiveShadow: false,
          });
        }

        // Industrial Hazard Barrier guarding each crucible bay
        if (Math.abs(az) > 2.0 || rng() < 0.7) {
          addHazardBarrier(side * 28.4, catY, az, Math.PI * 0.5);
        }
      }
    }

    this._animatedCallbacks.push((dt) => {
      lavaTex.map.offset.x += dt * 0.14;
      lavaTex.emissiveMap.offset.x += dt * 0.14;
      lavaTex.bumpMap.offset.x += dt * 0.14;
    });
  }

  /**
   * REACTOR_CORE (Depth 10+) Centerpieces:
   * Towering Central Rotating Plasma Reactor Column rising out of the `-3.2m` Deep Singularity Energy Pit
   * up into the `16.2m` ceiling skylight well, flanked by 4 vertical energy conduit pylons with animated
   * plasma pulse rings, radial overhead busbars, and 6 perimeter Capacitor Monolith Towers.
   * (In Sector Boss rooms, the mid-arena section `Y = 0..6.4m` suspends open so the Boss & Shield Pylons
   * command an unobstructed central court!)
   */
  _buildReactorCoreCenterpieces(wallHeight, catY, mats, batcher, suspendedForBoss = false) {
    const cz = -1.0;

    // Lower pit emitter core (-3.2m -> 0.0m, always visible through the open containment floor grates!)
    this._addBox({
      x: 0,
      y: -1.6,
      z: cz,
      w: 1.8,
      h: 3.1,
      d: 1.8,
      material: mats.neonPureMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    if (!suspendedForBoss) {
      this._addBox({ x: 0, y: 0.36, z: cz, w: 5.2, h: 0.72, d: 5.2, material: mats.slateMat });
      this._addBox({ x: 0, y: 0.96, z: cz, w: 3.7, h: 0.52, d: 3.7, material: mats.pillarMat });
    }

    // Upper ceiling reactor crown inside the central coffered skylight well
    batcher.addBox({
      x: 0,
      y: wallHeight - 0.55,
      z: cz,
      w: 5.4,
      h: 1.3,
      d: 5.4,
      material: mats.slateMat,
      castShadow: false,
    });

    const coreMinY = suspendedForBoss ? 6.4 : 0.9;
    const coreH = wallHeight - 0.6 - coreMinY;

    // Towering Central Plasma Reactor Shaft
    this._addBox({
      x: 0,
      y: coreMinY + coreH * 0.5,
      z: cz,
      w: 1.65,
      h: coreH,
      d: 1.65,
      material: mats.neonPureMat,
      collide: !suspendedForBoss,
    });

    // 4 Vertical Energy Conduits flanking the central plasma shaft + Radial Ceiling Energy Busbars
    const conduitOffset = 1.45;
    for (const [dx, dz] of [
      [-conduitOffset, -conduitOffset],
      [conduitOffset, -conduitOffset],
      [-conduitOffset, conduitOffset],
      [conduitOffset, conduitOffset],
    ]) {
      batcher.addBox({
        x: dx,
        y: coreMinY + coreH * 0.5,
        z: cz + dz,
        w: 0.34,
        h: coreH,
        d: 0.34,
        material: mats.darkIronMat,
        collide: !suspendedForBoss,
        raycast: true,
      });
      batcher.addBox({
        x: dx * 0.92,
        y: coreMinY + coreH * 0.5,
        z: cz + dz * 0.92,
        w: 0.14,
        h: coreH - 0.4,
        d: 0.14,
        material: mats.conduitMat,
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Radial Overhead Plasma Busbars connecting Central Reactor Crown to Perimeter Capacitor Towers
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI + Math.PI * 0.25;
      batcher.addBox({
        x: 0,
        y: wallHeight - 1.35,
        z: cz,
        w: 58.0,
        h: 0.32,
        d: 0.48,
        ry: ang,
        material: mats.darkIronMat,
        castShadow: false,
      });
      batcher.addBox({
        x: 0,
        y: wallHeight - 1.54,
        z: cz,
        w: 56.0,
        h: 0.1,
        d: 0.18,
        ry: ang,
        material: mats.conduitMat,
        castShadow: false,
        receiveShadow: false,
      });
    }

    // 6 Perimeter Capacitor Monolith Towers in East/West/North Alcoves
    for (const side of [-1, 1]) {
      for (const az of [-18.0, 0.0, 18.0]) {
        const cx = side * 30.8;
        batcher.addBox({
          x: cx,
          y: catY + 4.4,
          z: az,
          w: 2.6,
          h: 8.8,
          d: 2.6,
          material: mats.darkIronMat,
          collide: true,
          raycast: true,
        });
        for (const ringY of [catY + 2.0, catY + 4.4, catY + 6.8]) {
          batcher.addBox({
            x: cx,
            y: ringY,
            z: az,
            w: 2.9,
            h: 0.28,
            d: 2.9,
            material: mats.neonPureMat,
            castShadow: false,
            receiveShadow: false,
          });
        }
      }
    }

    // 4 Counter-Rotating Segmented Magnetic Containment Rings + Travelling Vertical Pulse Collar
    const rings = [];
    const ringHeights = suspendedForBoss
      ? [7.0, 8.8, 10.6, 12.4]
      : [2.8, 5.4, 8.2, 11.0];
    const segGeom = new THREE.BoxGeometry(0.96, 0.34, 0.4);
    this._disposableGeometries.add(segGeom);

    ringHeights.forEach((ry, idx) => {
      const grp = new THREE.Group();
      grp.position.set(0, ry, cz);
      const segs = 12;
      const radius = 2.55 + (idx % 2 === 1 ? 0.35 : 0);
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const m = new THREE.Mesh(segGeom, i % 2 === 0 ? mats.alloyMat : mats.neonPureMat);
        m.position.set(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
        m.rotation.y = -ang;
        grp.add(m);
      }
      this.envGroup.add(grp);
      rings.push({
        grp,
        speed: (idx % 2 === 0 ? 1 : -1) * (0.85 + idx * 0.22),
        tilt: idx % 2 === 1 ? 0.16 : -0.12,
      });
    });

    const pulseGeom = new THREE.TorusGeometry(1.95, 0.1, 6, 20);
    this._disposableGeometries.add(pulseGeom);
    const pulseMesh = new THREE.Mesh(pulseGeom, mats.neonPureMat);
    pulseMesh.rotation.x = Math.PI * 0.5;
    pulseMesh.position.set(0, coreMinY + 1.0, cz);
    this.envGroup.add(pulseMesh);

    const coreLight = new THREE.PointLight(0xe100ff, 11.5, 34, 1.35);
    coreLight.position.set(0, suspendedForBoss ? 7.6 : 5.4, cz);
    this.envGroup.add(coreLight);

    this._animatedCallbacks.push((dt, elapsed) => {
      for (const r of rings) {
        r.grp.rotation.y += dt * r.speed;
        r.grp.rotation.z = Math.sin(elapsed * 1.4) * r.tilt;
      }
      const span = Math.max(2.0, coreH - 1.2);
      const t = (elapsed * 0.55) % 1;
      pulseMesh.position.y = coreMinY + 0.6 + t * span;
      const s = 0.92 + Math.sin(t * Math.PI) * 0.25;
      pulseMesh.scale.set(s, s, 1);
    });
  }

  /**
   * Validates candidate anchors + supplemental lower-floor & upper-catwalk grid points against
   * active `colliders` and `hazardZones` to guarantee 24-32 unobstructed dynamic `spawnNodes`.
   */
  _populateDynamicSpawnNodes(templateCandidates = []) {
    this.spawnNodes.length = 0;

    const supplementGrid = [];
    // Lower central arena floor grid
    for (const gx of [-15.2, -10.2, -5.0, 0.0, 5.0, 10.2, 15.2]) {
      for (const gz of [-9.4, -4.6, 0.4, 5.4, 10.2]) {
        const zone = Math.abs(gx) >= 12.0 ? 'FLANK' : 'GROUND';
        supplementGrid.push({ x: gx, y: 0, z: gz, zone });
      }
    }
    // Elevated perimeter catwalk supplement grid (Y = 2.40m)
    for (const side of [-1, 1]) {
      for (const gz of [-21.0, -10.5, 0.0, 10.5, 20.5]) {
        supplementGrid.push({ x: side * 22.8, y: 2.4, z: gz, zone: 'LEDGE' });
      }
    }

    const allCandidates = [...templateCandidates, ...supplementGrid];
    const probeBox = new THREE.Box3();
    const pad = 0.88;
    const hCheck = 2.3;
    const maxCoord = (this.arenaHalfSize || 34) - 6.2; // 27.8m in 68m dungeon rooms

    for (const cand of allCandidates) {
      if (this.spawnNodes.length >= 32) break;
      if (Math.abs(cand.x) > maxCoord || Math.abs(cand.z) > maxCoord) continue;

      const minY = cand.y + 0.08;
      const maxY = cand.y + hCheck;
      probeBox.min.set(cand.x - pad, minY, cand.z - pad);
      probeBox.max.set(cand.x + pad, maxY, cand.z + pad);

      let blocked = false;
      for (let i = 0; i < this.colliders.length; i++) {
        const col = this.colliders[i];
        if (col.max.y > minY && col.min.y < maxY && probeBox.intersectsBox(col)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Elevated nodes must rest on a solid supporting catwalk, terrace, or skybridge collider
      if (cand.y > 0.08) {
        let supported = false;
        for (let i = 0; i < this.colliders.length; i++) {
          const col = this.colliders[i];
          if (
            Math.abs(col.max.y - cand.y) <= 0.09 &&
            cand.x - 0.55 >= col.min.x &&
            cand.x + 0.55 <= col.max.x &&
            cand.z - 0.55 >= col.min.z &&
            cand.z + 0.55 <= col.max.z
          ) {
            supported = true;
            break;
          }
        }
        if (!supported) continue;
      }

      // Avoid molten lava hazard channels
      for (let i = 0; i < this.hazardZones.length; i++) {
        if (probeBox.intersectsBox(this.hazardZones[i].box)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Deduplicate against already registered spawnNodes (min 3.0m spacing)
      let tooClose = false;
      for (let i = 0; i < this.spawnNodes.length; i++) {
        const prev = this.spawnNodes[i].pos;
        const dx = cand.x - prev.x;
        const dz = cand.z - prev.z;
        if (dx * dx + dz * dz < 3.0 * 3.0 && Math.abs(cand.y - prev.y) < 0.9) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const side = cand.x < -3.6 ? 'LEFT' : cand.x > 3.6 ? 'RIGHT' : 'CENTER';
      const zone =
        cand.y > 0.4 ? 'LEDGE' : cand.zone || (Math.abs(cand.x) > 12.0 ? 'FLANK' : 'GROUND');
      this.spawnNodes.push({
        pos: new THREE.Vector3(cand.x, cand.y, cand.z),
        zone,
        side,
      });
    }
  }

  /**
   * Optional Overclock Pylon (Risk/Reward Shrine near the South Breach Arrival Pad):
   * Pulsing crimson voxel obelisk; activating (`E`) before or during combat grants
   * enemies +35% speed & damage while doubling Scrap & Gear Core drop rates for the room.
   */
  _buildOverclockPylon(mats) {
    this.hasOverclockPylon = true;
    this.isOverclockActive = false;

    const px = 11.4;
    const pz = 15.2;

    const crimsonCol = new THREE.Color('#ff1744');
    const amberCol = new THREE.Color('#ff6d00');

    const crimsonMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: crimsonCol,
        emissive: crimsonCol,
        emissiveIntensity: 1.55,
        roughness: 0.22,
      })
    );
    const darkShrineMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x1a131c,
        roughness: 0.55,
        metalness: 0.52,
      })
    );

    this._addBox({
      x: px,
      y: 1.25,
      z: pz,
      w: 1.35,
      h: 2.5,
      d: 1.35,
      material: darkShrineMat,
    });
    this._addBox({
      x: px,
      y: 0.16,
      z: pz,
      w: 1.9,
      h: 0.32,
      d: 1.9,
      material: mats.slateMat,
      collide: false,
    });

    for (const [ox, oz, ow, od] of [
      [0, 0.7, 0.24, 0.08],
      [0, -0.7, 0.24, 0.08],
      [0.7, 0, 0.08, 0.24],
      [-0.7, 0, 0.08, 0.24],
    ]) {
      this._addBox({
        x: px + ox,
        y: 1.35,
        z: pz + oz,
        w: ow,
        h: 1.95,
        d: od,
        material: crimsonMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    const holoRoot = new THREE.Group();
    holoRoot.position.set(px, 3.05, pz);
    this.envGroup.add(holoRoot);

    const coreGeom = new THREE.OctahedronGeometry(0.42, 0);
    this._disposableGeometries.add(coreGeom);
    const coreMesh = new THREE.Mesh(coreGeom, crimsonMat);
    holoRoot.add(coreMesh);

    const ringGeom = new THREE.BoxGeometry(1.15, 0.1, 1.15);
    this._disposableGeometries.add(ringGeom);
    const ringMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: crimsonCol,
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      })
    );
    const ringA = new THREE.Mesh(ringGeom, ringMat);
    const ringB = new THREE.Mesh(ringGeom, ringMat);
    ringB.rotation.y = Math.PI * 0.25;
    holoRoot.add(ringA);
    holoRoot.add(ringB);

    const beamGeom = new THREE.CylinderGeometry(0.12, 0.36, 9.6, 8, 1, true);
    this._disposableGeometries.add(beamGeom);
    const beamMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: crimsonCol,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const overdriveBeam = new THREE.Mesh(beamGeom, beamMat);
    overdriveBeam.position.set(px, 7.4, pz);
    overdriveBeam.visible = false;
    this.envGroup.add(overdriveBeam);

    const sign = createPortalSignSprite(
      ['OVERCLOCK PYLON [OPTIONAL]', '[E] +35% FOE SPD/DMG // 2X LOOT'],
      '#ff2a55'
    );
    sign.sprite.position.set(px, 4.35, pz);
    this._disposableTextures.add(sign.tex);
    this._disposableMaterials.add(sign.mat);
    this.envGroup.add(sign.sprite);

    const pylonLight = new THREE.PointLight(crimsonCol, 5.2, 12, 1.5);
    pylonLight.position.set(px, 2.8, pz);
    this.envGroup.add(pylonLight);

    const interactEntry = {
      id: 'OVERCLOCK_PYLON',
      label: 'ACTIVATE OVERCLOCK (+35% HOSTILE SPD & DMG // 2X LOOT DROPS)',
      position: new THREE.Vector3(px, 1.25, pz),
      radius: 3.4,
    };
    this.interactables.push(interactEntry);

    this._overclockController = {
      crimsonMat,
      amberCol,
      crimsonCol,
      coreMesh,
      ringA,
      ringB,
      overdriveBeam,
      sign,
      pylonLight,
      interactEntry,
    };

    this._animatedCallbacks.push((dt, elapsed) => {
      const fast = this.isOverclockActive ? 3.4 : 1.0;
      coreMesh.rotation.y += dt * 1.9 * fast;
      coreMesh.position.y = Math.sin(elapsed * 3.5) * 0.1;
      ringA.rotation.y -= dt * 1.4 * fast;
      ringA.rotation.x = Math.sin(elapsed * 2.2) * 0.25;
      ringB.rotation.y += dt * 1.8 * fast;
      ringB.rotation.z = Math.cos(elapsed * 2.2) * 0.25;

      const pulse = this.isOverclockActive
        ? 8.5 + Math.sin(elapsed * 10.0) * 2.2
        : 4.5 + Math.sin(elapsed * 4.2) * 1.4;
      pylonLight.intensity = pulse;
    });
  }

  /**
   * Engages the room's Overclock Pylon (`+35%` enemy speed/damage, `2x` Scrap & Gear Core drops).
   */
  activateOverclockPylon() {
    if (!this.hasOverclockPylon || this.isOverclockActive || !this._overclockController) {
      return false;
    }
    this.isOverclockActive = true;
    const ctrl = this._overclockController;

    const idx = this.interactables.indexOf(ctrl.interactEntry);
    if (idx !== -1) this.interactables.splice(idx, 1);

    ctrl.crimsonMat.emissiveIntensity = 2.45;
    ctrl.overdriveBeam.visible = true;
    ctrl.sign.updateLines(
      ['OVERCLOCK PROTOCOL ENGAGED', '+35% HOSTILES // 2X LOOT ACTIVE'],
      '#ff6d00'
    );
    return true;
  }

  /**
   * Removes unused Overclock Pylon prompt once all enemies in the room are already defeated.
   */
  disableOverclockPylonIfUnused() {
    if (!this.hasOverclockPylon || this.isOverclockActive || !this._overclockController) {
      return;
    }
    const ctrl = this._overclockController;
    const idx = this.interactables.indexOf(ctrl.interactEntry);
    if (idx !== -1) this.interactables.splice(idx, 1);
    ctrl.crimsonMat.emissiveIntensity = 0.4;
    ctrl.pylonLight.intensity = 1.2;
    ctrl.sign.updateLines(['OVERCLOCK PYLON [BYPASSED]', 'SECTOR ALREADY CLEARED'], '#849ab8');
  }

  /**
   * Phase 4 Room Clear Sequence:
   * 1) Disables any unused Overclock Pylon.
   * 2) Reveals the glowing End-of-Room **Cyber-Forge Anvil/Pedestal** right beside the Exit Rift Portal!
   * 3) Reveals the Exit Rift Portal (plus Safe Extraction Beacon every 3rd room or Boss room) in STANDBY mode.
   * 4) Once the player interacts (`E`) with the Cyber-Forge and picks 1 of 3 Blessings,
   *    `powerDownCyberForgeAndActivatePortals()` powers down the Forge and activates the Exit Portal!
   *
   * The Forge/Portal rigs, signs and lights are pre-built hidden in `loadDungeonRoom()` and their
   * shaders compiled there (`_prepareRoomClearSet`), so this only adds colliders and flips visibility.
   */
  spawnRoomClearPortals(depth) {
    if (this._roomExitSpawned) return;
    this._roomExitSpawned = true;

    this.disableOverclockPylonIfUnused();

    if (!this._roomClearSet) this._prepareRoomClearSet(depth);
    const set = this._roomClearSet;
    const mats = this._activeMats;

    // 1. Cyber-Forge Anvil / Pedestal right beside the Exit Rift Portal
    this._buildCyberForgePedestal(set.forge, mats);

    // 2. Exit Rift Portal(s) initially in STANDBY until the Forge Blessing is imprinted
    this._exitPortalsController = [];
    for (const unit of set.portals) {
      const { x, y, z } = unit.spec;

      this._addBox({ x, y: y + 0.2, z, w: 3.4, h: 0.4, d: 2.2, material: mats.slateMat });
      for (const side of [-1, 1]) {
        this._addBox({
          x: x + side * 1.45,
          y: y + 0.46,
          z,
          w: 0.3,
          h: 0.12,
          d: 1.9,
          material: mats.trimShortMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      unit.portalRig.root.visible = true;
      unit.sign.sprite.visible = true;
      unit.pl.intensity = 1.4;

      const portalCtrl = {
        active: false,
        matA: unit.portalRig.meta.ringA,
        matB: unit.portalRig.meta.ringB,
        discMat: unit.portalRig.meta.horizonMat,
        sign: unit.sign,
        pl: unit.pl,
        primaryHex: unit.spec.primaryHex,
        activeSignLines: unit.spec.activeSignLines,
        interactEntry: {
          id: unit.spec.id,
          label: unit.spec.promptLabel,
          position: new THREE.Vector3(x, y + 1.3, z + 0.9),
          radius: 3.5,
        },
      };
      this._exitPortalsController.push(portalCtrl);

      const portalRig = unit.portalRig;
      this._animatedCallbacks.push((dt, elapsed) => {
        animateRig(portalRig, { active: portalCtrl.active, time: elapsed }, dt);
      });
    }

    this._popIn([
      set.forge.rig.root,
      set.forge.sign.sprite,
      ...set.portals.flatMap((u) => [u.portalRig.root, u.sign.sprite]),
    ]);
  }

  /**
   * Pre-builds the room-clear Forge + Exit Portal rigs, signs and lights hidden (lights at
   * intensity 0), so revealing them later allocates no materials and compiles no shaders.
   */
  _prepareRoomClearSet(depth) {
    const mats = this._activeMats;
    const northY = 2.4;
    const hasExtractOption = depth % 3 === 0 || depth % 5 === 0;

    const addHidden = (obj) => {
      obj.visible = false;
      this.envGroup.add(obj);
      return obj;
    };
    const makeSign = (lines, color, x, y, z) => {
      const sign = createPortalSignSprite(lines, color);
      sign.sprite.position.set(x, y, z);
      this._disposableTextures.add(sign.tex);
      this._disposableMaterials.add(sign.mat);
      addHidden(sign.sprite);
      return sign;
    };

    // Cyber-Forge Anvil
    const fx = hasExtractOption ? 0.0 : -3.1;
    const fz = hasExtractOption ? -14.1 : -15.2;
    const forgeGold = new THREE.Color('#ffb800');
    const forgeCyan = new THREE.Color('#00f2ff');

    const anvilDarkMat = this._trackMaterial(createGunmetalMaterial(0x4a5568));
    const anvilCarbonMat = this._trackMaterial(createCarbonMaterial(0x1b2230));
    const forgeGlowMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: forgeGold,
        emissive: forgeGold,
        emissiveIntensity: 1.95,
        roughness: 0.2,
      })
    );
    const holoCrystalMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: forgeCyan,
        emissive: forgeCyan,
        emissiveIntensity: 2.1,
        roughness: 0.15,
      })
    );
    const haloMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: forgeGold,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const forgeRig = this._trackRig(
      buildForgeAnvilRig({
        carbon: anvilCarbonMat,
        gunmetal: anvilDarkMat,
        glow: forgeGlowMat,
        crystal: holoCrystalMat,
        halo: haloMat,
      })
    );
    forgeRig.root.position.set(fx, northY, fz);
    addHidden(forgeRig.root);

    const forgeLight = this._takeRoomClearLight('forge', forgeGold, 0, 13, 1.45);
    forgeLight.position.set(fx, northY + 2.1, fz + 0.4);

    const forgeSign = makeSign(
      ['CYBER-FORGE ANVIL // READY', '[E] DRAFT 1 OF 3 BLESSINGS'],
      '#ffb800',
      fx,
      northY + 3.15,
      fz
    );

    // Exit Rift Portal(s)
    const nextDepth = depth + 1;
    const nextBiome = BIOMES[getBiomeKeyForDepth(nextDepth)];
    const isNextBoss = nextDepth % 5 === 0;
    const nextTitle = isNextBoss
      ? `SECTOR BOSS // DEPTH ${nextDepth}`
      : `EXIT RIFT // DEPTH ${nextDepth}`;

    const specs = [
      {
        x: hasExtractOption ? -4.4 : 2.2,
        y: northY,
        z: hasExtractOption ? -17.1 : -16.6,
        primaryHex: isNextBoss ? '#ff3d57' : nextBiome.accentColor,
        secondaryHex: '#ffffff',
        id: 'NEXT_DEPTH_PORTAL',
        promptLabel: isNextBoss
          ? `CONFRONT SECTOR BOSS AT DEPTH ${nextDepth} // ${nextBiome.id}`
          : `DESCEND TO DEPTH ${nextDepth} // ${nextBiome.id}`,
        activeSignLines: [nextTitle, `[E] ${nextBiome.name}`],
        iconStyle: isNextBoss ? 'SKULL' : 'CHEVRON',
        standbySignLines: [`${nextTitle} [LOCKED]`, 'IMPRINT CYBER-FORGE BLESSING FIRST'],
      },
    ];
    if (hasExtractOption) {
      specs.push({
        x: 4.4,
        y: northY,
        z: -17.1,
        primaryHex: '#ffb800',
        secondaryHex: '#00f2ff',
        id: 'EXTRACT_HUB_PORTAL',
        promptLabel: 'EXTRACT & BANK LOOT TO NEXUS STATION',
        activeSignLines: ['SAFE EXTRACTION BEACON', '[E] BANK LOOT & RETURN TO HUB'],
        iconStyle: 'BEACON',
        standbySignLines: ['EXTRACTION BEACON [STANDBY]', 'IMPRINT CYBER-FORGE BLESSING FIRST'],
      });
    }

    const portals = specs.map((spec) => {
      const { x, y, z } = spec;
      // Multi-ring rotating Rift Portal rig with layered additive event horizon & rising motes
      const portalRig = this._trackRig(
        buildRiftPortalRig({
          radius: 1.25,
          primaryHex: spec.primaryHex,
          secondaryHex: spec.secondaryHex,
          iconStyle: spec.iconStyle,
          standbyLevel: 0.2,
          gunmetal: mats.slateMat,
        })
      );
      portalRig.root.position.set(x, y + 2.05, z);
      portalRig.meta.ringA.emissiveIntensity = 0.35; // Standby until Cyber-Forge blessing is picked
      portalRig.meta.ringB.emissiveIntensity = 0.3;
      addHidden(portalRig.root);

      const sign = makeSign(spec.standbySignLines, '#6e85ad', x, y + 4.1, z + 0.2);

      const pl = this._takeRoomClearLight('portal', new THREE.Color(spec.primaryHex), 0, 14, 1.5);
      pl.position.set(x, y + 2.1, z + 0.6);

      return { spec, portalRig, sign, pl };
    });

    const forgeBaseGroup = new THREE.Group();
    const forgeBaseSpecs = [
      { dy: 0.18, w: 2.1, h: 0.36, d: 1.5, mat: mats.slateMat, solid: true },
      { dy: 0.56, w: 1.35, h: 0.44, d: 0.95, mat: anvilDarkMat, solid: true },
      { dy: 0.94, w: 1.95, h: 0.34, d: 1.15, mat: anvilDarkMat, solid: true },
      { dy: 0.78, w: 1.46, h: 0.09, d: 1.04, mat: forgeGlowMat, solid: false },
      { dy: 1.12, w: 1.45, h: 0.05, d: 0.42, mat: forgeGlowMat, solid: false },
    ];
    const forgeSolidMeshes = [];
    for (const bs of forgeBaseSpecs) {
      const geom = new THREE.BoxGeometry(bs.w, bs.h, bs.d);
      this._disposableGeometries.add(geom);
      const mesh = new THREE.Mesh(geom, bs.mat);
      mesh.position.set(fx, northY + bs.dy, fz);
      mesh.castShadow = bs.solid;
      mesh.receiveShadow = bs.solid;
      forgeBaseGroup.add(mesh);
      if (bs.solid) forgeSolidMeshes.push({ mesh, bs });
    }
    addHidden(forgeBaseGroup);

    this._roomClearSet = {
      depth,
      forge: {
        x: fx,
        y: northY,
        z: fz,
        rig: forgeRig,
        baseGroup: forgeBaseGroup,
        solidMeshes: forgeSolidMeshes,
        sign: forgeSign,
        light: forgeLight,
        anvilDarkMat,
        forgeGlowMat,
      },
      portals,
    };
  }

  /**
   * Compiles every shader the current room can need (including the hidden room-clear set)
   * and uploads its sign textures, so nothing compiles mid-combat.
   */
  _prewarmRoom() {
    const set = this._roomClearSet;
    if (set) {
      this.renderer.initTexture(set.forge.sign.tex);
      for (const u of set.portals) this.renderer.initTexture(u.sign.tex);
    }
    // Compile against the composer's render target: the scene is drawn into it (linear, no tone
    // mapping), so compiling straight to the canvas would build the wrong shader variants.
    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.readBuffer);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(prevTarget);
  }

  /**
   * Fast ease-out scale-up for freshly revealed objects (visual only).
   */
  _popIn(objects, duration = 0.35) {
    const entries = objects.map((obj) => ({ obj, base: obj.scale.clone() }));
    for (const e of entries) e.obj.scale.multiplyScalar(0.01);
    let t = 0;
    const cb = (dt) => {
      if (t >= duration) return;
      t = Math.min(duration, t + dt);
      const k = 1 - Math.pow(1 - t / duration, 3);
      const s = 0.01 + 0.99 * k;
      for (const e of entries) e.obj.scale.copy(e.base).multiplyScalar(s);
      if (t >= duration) {
        const idx = this._animatedCallbacks.indexOf(cb);
        if (idx !== -1) this._animatedCallbacks.splice(idx, 1);
      }
    };
    this._animatedCallbacks.push(cb);
  }

  /**
   * Reveals the pre-built 3D Voxel Cyber-Forge Anvil/Pedestal (floating holographic crystal prism
   * & golden/cyan glow) and adds its colliding base boxes and interact prompt.
   */
  _buildCyberForgePedestal(forge) {
    this.isCyberForgeActive = true;
    this.isCyberForgeClaimed = false;

    const { x, y, z, baseGroup, solidMeshes, forgeGlowMat } = forge;
    baseGroup.visible = true;
    for (const { mesh, bs } of solidMeshes) {
      this.colliders.push(
        new THREE.Box3(
          new THREE.Vector3(x - bs.w * 0.5, y + bs.dy - bs.h * 0.5, z - bs.d * 0.5),
          new THREE.Vector3(x + bs.w * 0.5, y + bs.dy + bs.h * 0.5, z + bs.d * 0.5)
        )
      );
      this.targetMeshes.push(mesh);
    }

    const forgeRig = forge.rig;
    forgeRig.root.visible = true;
    forge.sign.sprite.visible = true;
    forge.light.intensity = 7.5;

    const interactEntry = {
      id: 'CYBER_FORGE_PEDESTAL',
      label: 'OPEN CYBER-FORGE // DRAFT BLESSING [1 OF 3]',
      position: new THREE.Vector3(x, y + 1.1, z + 0.65),
      radius: 3.6,
    };
    this.interactables.push(interactEntry);

    this._cyberForgeController = {
      forgeGlowMat,
      holoGroup: forgeRig.pivots.holo,
      prismMesh: forgeRig.meta.prismMesh,
      haloMesh: forgeRig.pivots.halo,
      forgeLight: forge.light,
      sign: forge.sign,
      interactEntry,
    };

    this._animatedCallbacks.push((dt, elapsed) => {
      animateRig(forgeRig, { active: this.isCyberForgeActive, time: elapsed }, dt);
    });
  }

  /**
   * Powers down the local Cyber-Forge pedestal after the local player selects their Blessing,
   * optionally placing the Exit Rift Portal in a "Waiting for Squad (X/Y Ready)..." state until
   * all squadmates finish their draft.
   */
  claimLocalCyberForge(readyCount = 1, totalCount = 1) {
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = true;

    if (this._cyberForgeController) {
      const fc = this._cyberForgeController;
      const idx = this.interactables.indexOf(fc.interactEntry);
      if (idx !== -1) this.interactables.splice(idx, 1);

      fc.holoGroup.visible = false;
      fc.forgeGlowMat.emissiveIntensity = 0.28;
      fc.forgeLight.intensity = 1.1;
    }

    if (readyCount >= totalCount) {
      this.activateExitPortalsOnly();
    } else {
      this.updateCyberForgeSquadWait(readyCount, totalCount);
    }
  }

  /**
   * Updates 3D Cyber-Forge and Standby Rift Portal signs with live squad draft readiness.
   */
  updateCyberForgeSquadWait(readyCount = 1, totalCount = 2) {
    if (this.areExitPortalsActive) return;
    if (readyCount >= totalCount && this.isCyberForgeClaimed) {
      this.activateExitPortalsOnly();
      return;
    }

    const waitLine = `WAITING FOR SQUAD (${readyCount}/${totalCount} READY)...`;
    if (this._cyberForgeController) {
      const fc = this._cyberForgeController;
      if (this.isCyberForgeClaimed) {
        fc.sign.updateLines(['BLESSING IMPRINTED', waitLine], '#00f2ff');
      } else {
        fc.sign.updateLines(
          [`CYBER-FORGE // SQUAD ${readyCount}/${totalCount} READY`, '[E] DRAFT 1 OF 3 BLESSINGS'],
          '#ffb800'
        );
      }
    }

    for (const pc of this._exitPortalsController) {
      if (!pc.active) {
        pc.sign.updateLines(['RIFT PORTAL // STANDBY', waitLine], '#8fa6c9');
      }
    }
  }

  /**
   * Unlocks and illuminates the Exit Rift Portal (and Safe Extraction Beacon if present).
   */
  activateExitPortalsOnly() {
    if (this.areExitPortalsActive) return;
    this.areExitPortalsActive = true;

    if (this._cyberForgeController && this.isCyberForgeClaimed) {
      this._cyberForgeController.sign.updateLines(
        ['CYBER-FORGE DEPLETED', 'BLESSING IMPRINTED — EXIT RIFT ACTIVE'],
        '#00ff88'
      );
    }

    for (const pc of this._exitPortalsController) {
      pc.active = true;
      pc.matA.emissiveIntensity = 1.95;
      pc.matB.emissiveIntensity = 1.88;
      pc.discMat.opacity = 0.34;
      pc.pl.intensity = 7.2;
      pc.sign.updateLines(pc.activeSignLines, pc.primaryHex);
      if (!this.interactables.includes(pc.interactEntry)) {
        this.interactables.push(pc.interactEntry);
      }
    }
  }

  /**
   * Powers down the End-of-Room Cyber-Forge once a Blessing card is selected
   * and activates the Exit Rift Portal (plus Safe Extraction Beacon if present).
   */
  powerDownCyberForgeAndActivatePortals() {
    this.claimLocalCyberForge(1, 1);
  }

  loadEnvironment(biomeKey = 'NEXUS_HUB', layoutType = 'HUB') {
    if (layoutType === 'HUB') {
      return this.loadHub(biomeKey);
    }
    return this.loadDungeonRoom(Math.max(1, this.currentDepth || 1), biomeKey);
  }

  getNearestInteractable(position) {
    let best = null;
    let bestDistSq = Infinity;
    for (const item of this.interactables) {
      const dSq = position.distanceToSquared(item.position);
      if (dSq <= item.radius * item.radius && dSq < bestDistSq) {
        best = item;
        bestDistSq = dSq;
      }
    }
    return best;
  }

  update(dt) {
    this.elapsed += dt;

    if (this.hubController) {
      this.hubController.update(dt, this.elapsed);
    }

    for (const cb of this._animatedCallbacks) {
      cb(dt, this.elapsed);
    }

    for (let i = 0; i < this._pointLights.length; i++) {
      const entry = this._pointLights[i];
      entry.light.intensity =
        entry.baseIntensity * (0.94 + 0.06 * Math.sin(this.elapsed * 3.2 + i * 1.4));
    }
  }

  render() {
    this.composer.render();
  }
}
