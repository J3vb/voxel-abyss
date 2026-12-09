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

import { BIOMES } from './config.js';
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

export class VoxelWorld {
  constructor(canvas) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
      190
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
    this.dirLight.shadow.camera.far = 100;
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

    this.colliders = []; // Array<THREE.Box3>
    this.hazardZones = []; // Array<{ box: THREE.Box3, dps: number, element: string }>
    this.raycastMeshes = []; // Array<THREE.Mesh>
    this.targetMeshes = []; // Array<THREE.Mesh> (Target Dummies + Dungeon Enemies)
    this.interactables = []; // Array<{ id, label, position, radius }>
    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._animatedCallbacks = [];
    this._pointLights = [];
    this.hubController = null;
    this._roomExitSpawned = false;

    // Phase 4: Cyber-Forge Pedestal & Optional Overclock Pylon state
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = false;
    this._cyberForgeController = null;
    this._exitPortalsController = [];
    this.hasOverclockPylon = false;
    this.isOverclockActive = false;
    this._overclockController = null;

    this.currentBiomeKey = 'NEXUS_HUB';
    this.currentLayoutType = 'HUB';
    this.currentDepth = 0;
    this.elapsed = 0;

    window.addEventListener('resize', () => this.onResize());
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

    for (const geom of this._disposableGeometries) geom.dispose();
    for (const mat of this._disposableMaterials) mat.dispose();
    for (const tex of this._disposableTextures) tex.dispose();

    this._disposableGeometries.clear();
    this._disposableMaterials.clear();
    this._disposableTextures.clear();

    this.colliders.length = 0;
    this.hazardZones.length = 0;
    this.raycastMeshes.length = 0;
    this.targetMeshes.length = 0;
    this.interactables.length = 0;
    this._animatedCallbacks.length = 0;
    this._pointLights.length = 0;
    this.hubController = null;
    this._roomExitSpawned = false;
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = false;
    this._cyberForgeController = null;
    this._exitPortalsController = [];
    this.hasOverclockPylon = false;
    this.isOverclockActive = false;
    this._overclockController = null;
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
    dirX,
    dirZ,
    width,
    length,
    height,
    steps,
    stepMaterial,
    trimMaterial,
  }) {
    const stepLen = length / steps;
    const stepHeight = height / steps;

    for (let i = 0; i < steps; i++) {
      const currentH = stepHeight * (i + 1);
      const dist = stepLen * (i + 0.5);
      const cx = startX + dirX * dist;
      const cz = startZ + dirZ * dist;
      const w = dirX !== 0 ? stepLen : width;
      const d = dirZ !== 0 ? stepLen : width;

      this._addBox({
        x: cx,
        y: currentH * 0.5,
        z: cz,
        w,
        h: currentH,
        d,
        material: stepMaterial,
      });

      if (i % 2 === 1 || i === steps - 1) {
        const edgeThickness = 0.08;
        const ew = dirX !== 0 ? edgeThickness : width + 0.04;
        const ed = dirZ !== 0 ? edgeThickness : width + 0.04;
        const ex = cx - dirX * (stepLen * 0.5 - edgeThickness * 0.4);
        const ez = cz - dirZ * (stepLen * 0.5 - edgeThickness * 0.4);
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

    return {
      accentColor,
      floorMat,
      platMat,
      perimeterWallMat,
      pillarMat,
      slateMat,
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

    // Dungeon arenas get a slightly deeper depth haze so dark enemy silhouettes separate from the far walls
    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, biome.fogDensity * (isDungeon ? 0.8 : 0.64));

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
   * Builds a procedural Combat Dungeon Room for `depth` across our 4 biomes:
   * - Depth 1-3:  DATA_VAULT
   * - Depth 4-6:  ALIEN_SANCTUM
   * - Depth 7-9:  SLAG_FOUNDRY (+ glowing molten lava floor hazard channels)
   * - Depth 10+:  REACTOR_CORE (+ central rotating quantum reactor pillar)
   */
  loadDungeonRoom(depth = 1, biomeKeyOverride = null) {
    const cleanDepth = Math.max(1, Math.round(depth));
    const resolvedKey =
      biomeKeyOverride && BIOMES[biomeKeyOverride]
        ? biomeKeyOverride
        : getBiomeKeyForDepth(cleanDepth);

    const biome = BIOMES[resolvedKey];
    this.currentBiomeKey = biome.id;
    this.currentLayoutType = 'COMBAT';
    this.currentDepth = cleanDepth;

    this.clearEnvironment();
    this._applyBiomeAtmosphere(biome, true);
    const mats = this._createBiomeMaterials(biome);
    this._activeMats = mats;

    const arenaSize = 46;
    const wallHeight = 10.6;

    // 1. Main Dungeon Floor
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

    // 2. Perimeter Architecture & Volumetric Skylight Ceiling
    this._buildPerimeterArchitecture(arenaSize, wallHeight, mats);
    this._buildCofferedSkylightCeiling(arenaSize, wallHeight, mats, biome);

    // 3. Four Stepped Dungeon Pillars
    for (const [px, pz] of [[-8.5, -7.0], [8.5, -7.0], [-8.5, 7.0], [8.5, 7.0]]) {
      this._buildSteppedPillar(px, pz, wallHeight, mats);
    }

    // 4. Elevated Tactical Decks & Ramps (Central + Side Stairs)
    const northPlatY = 2.4;
    this._addBox({
      x: 0,
      y: northPlatY * 0.5,
      z: -16.2,
      w: 16.5,
      h: northPlatY,
      d: 8.2,
      material: mats.platMat,
    });
    this._addBox({
      x: 0,
      y: northPlatY - 0.16,
      z: -12.06,
      w: 16.6,
      h: 0.24,
      d: 0.14,
      material: mats.trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
    this._buildVoxelRamp({
      startX: 0,
      startZ: -6.7,
      dirX: 0,
      dirZ: -1,
      width: 4.6,
      length: 5.4,
      height: northPlatY,
      steps: 8,
      stepMaterial: mats.platMat,
      trimMaterial: mats.trimShortMat,
    });
    this._buildVoxelRamp({
      startX: -14.8,
      startZ: -16.0,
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
      startZ: -16.0,
      dirX: -1,
      dirZ: 0,
      width: 3.6,
      length: 6.5,
      height: northPlatY,
      steps: 8,
      stepMaterial: mats.platMat,
      trimMaterial: mats.trimShortMat,
    });

    const sidePlatY = 1.8;
    for (const side of [-1, 1]) {
      const px = side * 16.2;
      this._addBox({
        x: px,
        y: sidePlatY * 0.5,
        z: 2.5,
        w: 6.2,
        h: sidePlatY,
        d: 11.0,
        material: mats.platMat,
      });
      this._buildVoxelRamp({
        startX: px,
        startZ: 13.4,
        dirX: 0,
        dirZ: -1,
        width: 3.6,
        length: 5.4,
        height: sidePlatY,
        steps: 6,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
      });
    }

    const isBossRoom = cleanDepth % 5 === 0;

    // Tactical voxel cover barricades (central lane kept wide open in Boss Chambers!)
    const covers = [
      { x: -4.8, z: 3.2, w: 3.4, h: 1.15, d: 1.0 },
      { x: 4.8, z: 3.2, w: 3.4, h: 1.15, d: 1.0 },
    ];
    if (biome.id !== 'REACTOR_CORE' && !isBossRoom) {
      covers.push({ x: 0, z: -2.2, w: 3.6, h: 1.2, d: 1.1 });
    }
    for (const cv of covers) {
      this._addBox({
        x: cv.x,
        y: cv.h * 0.5,
        z: cv.z,
        w: cv.w,
        h: cv.h,
        d: cv.d,
        material: mats.slateMat,
      });
      this._addBox({
        x: cv.x,
        y: cv.h + 0.04,
        z: cv.z,
        w: cv.w + 0.06,
        h: 0.08,
        d: cv.d + 0.06,
        material: mats.trimShortMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // --- Biome-Specific Architectural Setpieces ---
    if (biome.id === 'SLAG_FOUNDRY') {
      this._buildSlagFoundryLavaStrips(mats);
    } else if (biome.id === 'REACTOR_CORE') {
      this._buildCentralReactorPillar(wallHeight, mats, isBossRoom);
    }

    // --- Phase 4: Optional Overclock Pylon (50% of non-boss rooms, near player entrance) ---
    const forceOverclock =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overclock') === '1';
    if (!isBossRoom && (forceOverclock || Math.random() < 0.5)) {
      this._buildOverclockPylon(mats);
    }

    // Colored PointLight Pools
    const lightSpots = [
      { x: 0, y: 5.8, z: 0, intensity: 7.2, dist: 26 },
      { x: 0, y: northPlatY + 3.4, z: -16.0, intensity: 6.5, dist: 22 },
      { x: -15.0, y: sidePlatY + 3.0, z: 2.5, intensity: 5.5, dist: 19 },
      { x: 15.0, y: sidePlatY + 3.0, z: 2.5, intensity: 5.5, dist: 19 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(mats.accentColor, ls.intensity, ls.dist, 1.45);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    return biome;
  }

  /**
   * Optional Overclock Pylon (Risk/Reward Shrine near the entrance):
   * Pulsing crimson voxel obelisk; activating (`E`) before or during combat grants
   * enemies +35% speed & damage while doubling Scrap & Gear Core drop rates for the room.
   */
  _buildOverclockPylon(mats) {
    this.hasOverclockPylon = true;
    this.isOverclockActive = false;

    const px = 3.8;
    const pz = 12.0;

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

    // Stepped voxel shrine plinth + solid obelisk collider so player/enemies route cleanly around it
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

    // Glowing vertical crimson hazard ribs on all 4 obelisk faces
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

    // Hovering crimson crystal core & twin rotating hazard rings above the obelisk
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

    // Tall overdrive energy spire (hidden until player activates Overclock!)
    const beamGeom = new THREE.CylinderGeometry(0.12, 0.36, 7.2, 8, 1, true);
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
    overdriveBeam.position.set(px, 6.2, pz);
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

    const pylonLight = new THREE.PointLight(crimsonCol, 5.2, 11, 1.5);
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
   * SLAG_FOUNDRY (Depth 7-9): Glowing molten lava floor hazard channels that burn players stepping in them.
   */
  _buildSlagFoundryLavaStrips(mats) {
    const lavaTex = this._trackTexturePair(createMoltenLavaTextures(6, 1));
    const lavaMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: lavaTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: lavaTex.emissiveMap,
        bumpMap: lavaTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        emissiveIntensity: 1.75,
        roughness: 0.35,
      })
    );

    const strips = [
      { x: -12.0, z: -4.5, w: 2.6, d: 12.0 },
      { x: 12.0, z: -4.5, w: 2.6, d: 12.0 },
      { x: 0, z: 7.5, w: 9.0, d: 2.2 },
    ];

    for (const st of strips) {
      // Dark curb border + glowing molten magma surface
      this._addBox({
        x: st.x,
        y: 0.03,
        z: st.z,
        w: st.w + 0.35,
        h: 0.06,
        d: st.d + 0.35,
        material: mats.slateMat,
        collide: false,
      });
      this._addBox({
        x: st.x,
        y: 0.07,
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

      const lavaLight = new THREE.PointLight(0xff5500, 4.5, 10, 1.6);
      lavaLight.position.set(st.x, 1.2, st.z);
      this.envGroup.add(lavaLight);
    }

    this._animatedCallbacks.push((dt) => {
      lavaTex.map.offset.x += dt * 0.14;
      lavaTex.emissiveMap.offset.x += dt * 0.14;
      lavaTex.bumpMap.offset.x += dt * 0.14;
    });
  }

  /**
   * REACTOR_CORE (Depth 10+): Central quantum reactor column with counter-rotating voxel containment rings!
   * In Sector Boss chambers (Depth 10, 20...), the reactor core suspends overhead from the ceiling skylight
   * so the Boss & rotating Shield Crystal Pylons command a grand unobstructed central arena.
   */
  _buildCentralReactorPillar(wallHeight, mats, suspendedForBoss = false) {
    if (!suspendedForBoss) {
      this._addBox({ x: 0, y: 0.35, z: -1.0, w: 4.8, h: 0.7, d: 4.8, material: mats.slateMat });
      this._addBox({ x: 0, y: 0.9, z: -1.0, w: 3.4, h: 0.5, d: 3.4, material: mats.pillarMat });
    }
    this._addBox({
      x: 0,
      y: wallHeight - 0.8,
      z: -1.0,
      w: 4.6,
      h: 1.2,
      d: 4.6,
      material: mats.slateMat,
      collide: false,
    });

    const coreMinY = suspendedForBoss ? 5.6 : 0.8;
    const coreH = wallHeight - 0.8 - coreMinY;

    // Glowing plasma energy column core
    this._addBox({
      x: 0,
      y: coreMinY + coreH * 0.5,
      z: -1.0,
      w: 1.35,
      h: coreH,
      d: 1.35,
      material: mats.neonPureMat,
      collide: !suspendedForBoss,
    });

    // 3 Counter-Rotating Segmented Voxel Containment Rings
    const rings = [];
    const ringHeights = suspendedForBoss ? [6.0, 7.3, 8.6] : [3.0, 5.2, 7.4];
    ringHeights.forEach((ry, idx) => {
      const grp = new THREE.Group();
      grp.position.set(0, ry, -1.0);
      const segs = 12;
      const radius = 2.15 + (idx === 1 ? 0.3 : 0);
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const g = new THREE.BoxGeometry(0.85, 0.32, 0.36);
        this._disposableGeometries.add(g);
        const m = new THREE.Mesh(g, i % 2 === 0 ? mats.slateMat : mats.neonPureMat);
        m.position.set(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
        m.rotation.y = -ang;
        grp.add(m);
      }
      this.envGroup.add(grp);
      rings.push({ grp, speed: (idx % 2 === 0 ? 1 : -1) * (0.85 + idx * 0.25), tilt: idx === 1 ? 0.18 : -0.12 });
    });

    const coreLight = new THREE.PointLight(0xe100ff, 10.0, 24, 1.4);
    coreLight.position.set(0, suspendedForBoss ? 6.5 : 4.5, -1.0);
    this.envGroup.add(coreLight);

    this._animatedCallbacks.push((dt, elapsed) => {
      for (const r of rings) {
        r.grp.rotation.y += dt * r.speed;
        r.grp.rotation.z = Math.sin(elapsed * 1.4) * r.tilt;
      }
    });
  }

  /**
   * Phase 4 Room Clear Sequence:
   * 1) Disables any unused Overclock Pylon.
   * 2) Spawns the glowing End-of-Room **Cyber-Forge Anvil/Pedestal** right beside the Exit Rift Portal!
   * 3) Spawns the Exit Rift Portal (plus Safe Extraction Beacon every 3rd room or Boss room) in STANDBY mode.
   * 4) Once the player interacts (`E`) with the Cyber-Forge and picks 1 of 3 Blessings,
   *    `powerDownCyberForgeAndActivatePortals()` powers down the Forge and activates the Exit Portal!
   */
  spawnRoomClearPortals(depth) {
    if (this._roomExitSpawned) return;
    this._roomExitSpawned = true;

    this.disableOverclockPylonIfUnused();

    const mats = this._activeMats;
    const northY = 2.4;
    const hasExtractOption = depth % 3 === 0 || depth % 5 === 0;

    // 1. Build Glowing Cyber-Forge Anvil / Pedestal right beside the Exit Rift Portal
    const forgeX = hasExtractOption ? 0.0 : -3.1;
    const forgeZ = hasExtractOption ? -14.1 : -15.2;
    this._buildCyberForgePedestal(forgeX, northY, forgeZ, mats);

    // 2. Build Exit Rift Portal(s) initially in STANDBY until the Forge Blessing is imprinted
    this._exitPortalsController = [];

    const buildPortalUnit = ({
      x,
      y,
      z,
      primaryHex,
      secondaryHex,
      id,
      promptLabel,
      activeSignLines,
      standbySignLines,
      iconStyle = 'CHEVRON',
    }) => {
      const colA = new THREE.Color(primaryHex);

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

      // Multi-ring rotating Rift Portal rig with layered additive event horizon & rising motes
      const portalRig = this._trackRig(
        buildRiftPortalRig({
          radius: 1.25,
          primaryHex,
          secondaryHex,
          iconStyle,
          standbyLevel: 0.2,
          gunmetal: mats.slateMat,
        })
      );
      portalRig.root.position.set(x, y + 2.05, z);
      this.envGroup.add(portalRig.root);

      const matA = portalRig.meta.ringA;
      const matB = portalRig.meta.ringB;
      matA.emissiveIntensity = 0.35; // Standby until Cyber-Forge blessing is picked
      matB.emissiveIntensity = 0.3;
      const discMat = portalRig.meta.horizonMat;

      const sign = createPortalSignSprite(standbySignLines, '#6e85ad');
      sign.sprite.position.set(x, y + 4.1, z + 0.2);
      this._disposableTextures.add(sign.tex);
      this._disposableMaterials.add(sign.mat);
      this.envGroup.add(sign.sprite);

      const pl = new THREE.PointLight(colA, 1.4, 14, 1.5);
      pl.position.set(x, y + 2.1, z + 0.6);
      this.envGroup.add(pl);

      const portalCtrl = {
        active: false,
        matA,
        matB,
        discMat,
        sign,
        pl,
        primaryHex,
        activeSignLines,
        interactEntry: {
          id,
          label: promptLabel,
          position: new THREE.Vector3(x, y + 1.3, z + 0.9),
          radius: 3.5,
        },
      };
      this._exitPortalsController.push(portalCtrl);

      this._animatedCallbacks.push((dt, elapsed) => {
        animateRig(portalRig, { active: portalCtrl.active, time: elapsed }, dt);
      });
    };

    const nextDepth = depth + 1;
    const nextBiome = BIOMES[getBiomeKeyForDepth(nextDepth)];
    const isNextBoss = nextDepth % 5 === 0;
    const nextTitle = isNextBoss
      ? `SECTOR BOSS // DEPTH ${nextDepth}`
      : `EXIT RIFT // DEPTH ${nextDepth}`;

    buildPortalUnit({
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
    });

    if (hasExtractOption) {
      buildPortalUnit({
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
  }

  /**
   * Builds the 3D Voxel Cyber-Forge Anvil/Pedestal with floating holographic crystal prism & golden/cyan glow.
   */
  _buildCyberForgePedestal(x, y, z, mats) {
    this.isCyberForgeActive = true;
    this.isCyberForgeClaimed = false;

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

    // Stepped Voxel Cyber-Anvil Base + Horned Anvil Top Table
    this._addBox({ x, y: y + 0.18, z, w: 2.1, h: 0.36, d: 1.5, material: mats.slateMat });
    this._addBox({ x, y: y + 0.56, z, w: 1.35, h: 0.44, d: 0.95, material: anvilDarkMat });
    this._addBox({ x, y: y + 0.94, z, w: 1.95, h: 0.34, d: 1.15, material: anvilDarkMat });
    // Glowing molten-gold rune channel inlaid across the anvil waist & top face
    this._addBox({
      x,
      y: y + 0.78,
      z,
      w: 1.46,
      h: 0.09,
      d: 1.04,
      material: forgeGlowMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
    this._addBox({
      x,
      y: y + 1.12,
      z,
      w: 1.45,
      h: 0.05,
      d: 0.42,
      material: forgeGlowMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    // Anvil horn, heel, rivets, coolant pipes, ember vents + floating holographic Blessing prism rig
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
    forgeRig.root.position.set(x, y, z);
    this.envGroup.add(forgeRig.root);
    const holoGroup = forgeRig.pivots.holo;
    const prismMesh = forgeRig.meta.prismMesh;
    const haloMesh = forgeRig.pivots.halo;

    const forgeLight = new THREE.PointLight(forgeGold, 7.5, 13, 1.45);
    forgeLight.position.set(x, y + 2.1, z + 0.4);
    this.envGroup.add(forgeLight);

    const sign = createPortalSignSprite(
      ['CYBER-FORGE ANVIL // READY', '[E] DRAFT 1 OF 3 BLESSINGS'],
      '#ffb800'
    );
    sign.sprite.position.set(x, y + 3.15, z);
    this._disposableTextures.add(sign.tex);
    this._disposableMaterials.add(sign.mat);
    this.envGroup.add(sign.sprite);

    const interactEntry = {
      id: 'CYBER_FORGE_PEDESTAL',
      label: 'OPEN CYBER-FORGE // DRAFT BLESSING [1 OF 3]',
      position: new THREE.Vector3(x, y + 1.1, z + 0.65),
      radius: 3.6,
    };
    this.interactables.push(interactEntry);

    this._cyberForgeController = {
      forgeGlowMat,
      holoGroup,
      prismMesh,
      haloMesh,
      forgeLight,
      sign,
      interactEntry,
    };

    this._animatedCallbacks.push((dt, elapsed) => {
      animateRig(forgeRig, { active: this.isCyberForgeActive, time: elapsed }, dt);
    });
  }

  /**
   * Powers down the End-of-Room Cyber-Forge once a Blessing card is selected
   * and activates the Exit Rift Portal (plus Safe Extraction Beacon if present).
   */
  powerDownCyberForgeAndActivatePortals() {
    if (this.isCyberForgeClaimed) return;
    this.isCyberForgeActive = false;
    this.isCyberForgeClaimed = true;

    if (this._cyberForgeController) {
      const fc = this._cyberForgeController;
      const idx = this.interactables.indexOf(fc.interactEntry);
      if (idx !== -1) this.interactables.splice(idx, 1);

      fc.holoGroup.visible = false;
      fc.forgeGlowMat.emissiveIntensity = 0.28;
      fc.forgeLight.intensity = 1.1;
      fc.sign.updateLines(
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
      this.interactables.push(pc.interactEntry);
    }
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
