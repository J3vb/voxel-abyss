/**
 * src/world.js
 * Three.js WebGLRenderer + EffectComposer + UnrealBloomPass, PerspectiveCamera,
 * stepped cyber-voxel dungeon/observatory architecture (stepped pillar capitals/bases,
 * coffered ceiling skylights, wall recesses, catwalks, colored PointLight pools),
 * `loadHub()` vs `loadDungeonRoom(depth, biomeKey)`, and leak-free resource disposal.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BIOMES, BIOME_ORDER } from './config.js';
import {
  createCyberWallTextures,
  createFloorGrateTextures,
  createEmissiveTrimTextures,
  createStarfieldSkylightTextures,
} from './textures.js';
import { buildNexusHub } from './hub.js';

export class VoxelWorld {
  constructor(canvas) {
    this.canvas = canvas;

    // Renderer with ACESFilmicToneMapping and soft shadows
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
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Scene & FPS PerspectiveCamera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / window.innerHeight,
      0.08,
      190
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Post-Processing Pipeline: HDR HalfFloat RenderTarget -> RenderPass -> Calibrated UnrealBloomPass -> OutputPass
    const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.28, // calibrated strength: only intense focal points glow
      0.35, // tight radius
      1.05  // HDR threshold: walls/bricks/trims (<1.0) stay razor-crisp; portals/holograms/muzzle flashes (1.6+) bloom
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Persistent dynamic lights: strong sculptural 3D fill on dark charcoal/slate masonry
    this.ambientLight = new THREE.AmbientLight(0x2a3548, 1.55);
    this.hemiLight = new THREE.HemisphereLight(0x2a3548, 0x0d1017, 2.1);
    this.dirLight = new THREE.DirectionalLight(0xdce8ff, 2.75);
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

    // Secondary counter-angle fill light so opposite stepped pillar faces show 3D voxel bevel depth
    this.fillDirLight = new THREE.DirectionalLight(0x6e85ad, 1.05);
    this.fillDirLight.position.set(-18, 20, -14);
    this.scene.add(this.fillDirLight);

    // Tactical camera fill light so the multi-part 3D voxel weapon & gloved hand read clearly
    this.viewmodelLight = new THREE.PointLight(0xd8e6ff, 1.35, 3.6, 1.4);
    this.viewmodelLight.position.set(0.32, 0.3, 0.18);
    this.camera.add(this.viewmodelLight);

    this.scene.add(this.ambientLight);
    this.scene.add(this.hemiLight);
    this.scene.add(this.dirLight);

    // Environment container & tracking sets for leak-free disposal
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.colliders = []; // Array<THREE.Box3> for AABB player collision
    this.raycastMeshes = []; // Array<THREE.Mesh> for wall/floor hitscan
    this.targetMeshes = []; // Array<THREE.Mesh> for Target Dummies (and future enemies)
    this.interactables = []; // Array<{ id, label, position, radius }>
    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._animatedProps = [];
    this._pointLights = [];
    this.hubController = null;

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

  /**
   * Cleanly disposes all environment meshes, geometries, materials, and CanvasTextures.
   */
  clearEnvironment() {
    while (this.envGroup.children.length > 0) {
      const child = this.envGroup.children[0];
      this.envGroup.remove(child);
    }

    for (const geom of this._disposableGeometries) {
      geom.dispose();
    }
    for (const mat of this._disposableMaterials) {
      mat.dispose();
    }
    for (const tex of this._disposableTextures) {
      tex.dispose();
    }

    this._disposableGeometries.clear();
    this._disposableMaterials.clear();
    this._disposableTextures.clear();

    this.colliders.length = 0;
    this.raycastMeshes.length = 0;
    this.targetMeshes.length = 0;
    this.interactables.length = 0;
    this._animatedProps.length = 0;
    this._pointLights.length = 0;
    this.hubController = null;
  }

  _trackTexturePair(pair) {
    if (pair.map) this._disposableTextures.add(pair.map);
    if (pair.emissiveMap) this._disposableTextures.add(pair.emissiveMap);
    return pair;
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

  /**
   * Builds a chunky stepped cyber-voxel architectural pillar with tiered plinth base,
   * fluted core column, glowing circuit ring collars, and stepped corbel capital.
   */
  _buildSteppedPillar(px, pz, totalHeight, mats) {
    // 3-tier stepped voxel base
    this._addBox({ x: px, y: 0.22, z: pz, w: 3.2, h: 0.44, d: 3.2, material: mats.slateMat });
    this._addBox({ x: px, y: 0.62, z: pz, w: 2.65, h: 0.36, d: 2.65, material: mats.platMat });

    // Main brick shaft
    this._addBox({
      x: px,
      y: totalHeight * 0.5,
      z: pz,
      w: 2.1,
      h: totalHeight,
      d: 2.1,
      material: mats.pillarMat,
    });

    // Corner vertical chamfer ribs (chunky voxel silhouette)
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

    // Glowing recessed neon energy collars + holo junction boxes
    for (const cy of [2.4, 5.4, totalHeight - 2.0]) {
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

    // 2-tier stepped voxel capital meeting ceiling beams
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
   * Builds a coffered cyber-observatory ceiling with heavy slate beams and deep-space starfield skylights.
   */
  _buildCofferedSkylightCeiling(arenaSize, ceilingY, mats) {
    // Grid of intersecting coffered ceiling girders (3x3 skylight bays)
    const beamOffsets = [-22, -7.5, 7.5, 22];
    for (const pos of beamOffsets) {
      // East-West beam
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
      // North-South beam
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

    // Recessed hollow coffer frames & unobstructed Starfield Skylight glass panels inside each bay
    const bayCenters = [-14.75, 0, 14.75];
    for (const bx of bayCenters) {
      for (const bz of bayCenters) {
        // 4 thin neon trim rails around the inner perimeter of the skylight well (hollow center!)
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

        // Unobstructed deep-space Starfield Skylight glass panel visible from floor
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
  }

  /**
   * Builds perimeter walls with recessed architectural alcoves, buttress pilasters, and upper catwalk ledges.
   */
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

      // Stepped wall pilasters every 11 units to create recessed wall bays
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

        // Subtle thin vertical accent conduit inlaid in pilaster face (non-blooming architectural trim)
        this._addBox({
          x: px + wl.nx * 0.44,
          y: wallHeight * 0.52,
          z: pz + wl.nz * 0.44,
          w: wl.nx !== 0 ? 0.06 : 0.1,
          h: wallHeight - 3.4,
          d: wl.nz !== 0 ? 0.06 : 0.1,
          material: mats.trimShortMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      // Upper perimeter catwalk ledge + industrial railing at Y = 6.2
      const catY = 6.2;
      const catDepth = 2.1;
      const cx = wl.nx !== 0 ? (wl.x + wl.nx * (wallThick * 0.5 + catDepth * 0.5)) : 0;
      const cz = wl.nz !== 0 ? (wl.z + wl.nz * (wallThick * 0.5 + catDepth * 0.5)) : 0;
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

      // Catwalk safety handrail bar + subtle trim strip
      const rx = wl.nx !== 0 ? (cx + wl.nx * (catDepth * 0.46)) : 0;
      const rz = wl.nz !== 0 ? (cz + wl.nz * (catDepth * 0.46)) : 0;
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
        h: 0.14,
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
        emissiveIntensity: 0.5,
        roughness: 0.78,
        metalness: 0.32,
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
        emissiveIntensity: 0.55,
        roughness: 0.72,
        metalness: 0.36,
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
        emissiveIntensity: 0.65,
        roughness: 0.68,
        metalness: 0.3,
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
        emissiveIntensity: 0.65,
        roughness: 0.64,
        metalness: 0.34,
      })
    );

    const slateMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#1c2230').lerp(new THREE.Color(biome.wallColor), 0.18),
        roughness: 0.66,
        metalness: 0.36,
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
        emissiveIntensity: 0.82,
        roughness: 0.4,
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
        emissiveIntensity: 0.85,
        roughness: 0.4,
        metalness: 0.3,
      })
    );

    // High-emissive focal material (1.75 > 1.05 bloom threshold) reserved for portals/beacons
    const neonPureMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.75,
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
        emissiveIntensity: 0.82,
        roughness: 0.25,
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
      neonPureMat,
      skylightMat,
    };
  }

  _applyBiomeAtmosphere(biome) {
    const fogColor = new THREE.Color(biome.fogColor).lerp(new THREE.Color('#0d1017'), 0.45);
    const lightColor = new THREE.Color(biome.lightColor);

    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, biome.fogDensity * 0.65);

    // Maintain strong 0x2a3548 sky / 0x0d1017 ground sculptural 3D fill subtly tinted by biome light
    this.ambientLight.color.setHex(0x2a3548).lerp(lightColor, 0.22);
    this.hemiLight.color.setHex(0x2a3548).lerp(lightColor, 0.25);
    this.hemiLight.groundColor.setHex(0x0d1017);
    this.dirLight.color.setHex(0xd8e4f8).lerp(lightColor, 0.28);
    this.fillDirLight.color.setHex(0x526585).lerp(lightColor, 0.18);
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
    this._applyBiomeAtmosphere(biome);
    const mats = this._createBiomeMaterials(biome);

    const arenaSize = 46;
    const wallHeight = 10.6;

    // 1. Main Slate-Grate Observatory Floor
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

    // 2. Perimeter recessed walls, pilasters, catwalks & coffered starfield skylight ceiling
    this._buildPerimeterArchitecture(arenaSize, wallHeight, mats);
    this._buildCofferedSkylightCeiling(arenaSize, wallHeight, mats);

    // 3. Four Grand Stepped Observatory Pillars
    const pillarCoords = [
      [-7.5, -7.5],
      [7.5, -7.5],
      [-7.5, 6.5],
      [7.5, 3.5],
    ];
    for (const [px, pz] of pillarCoords) {
      this._buildSteppedPillar(px, pz, wallHeight, mats);
    }

    // 4. North Rift Portal Mezzanine & Twin Stepped Staircases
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
      h: 0.28,
      d: 0.14,
      material: mats.trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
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

    // 5. Build the 4 Interactive Hub Stations (Armory, Shrine, Target Range, Rift Portal)
    this.hubController = buildNexusHub(this, mats);

    // 6. Central Observatory Ambient PointLight Pools
    const lightSpots = [
      { x: 0, y: 6.5, z: 0, color: biome.lightColor, intensity: 6.5, dist: 26 },
      { x: -10, y: 6.5, z: 10, color: biome.accentColor, intensity: 4.2, dist: 20 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(new THREE.Color(ls.color), ls.intensity, ls.dist, 1.5);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    return biome;
  }

  /**
   * Builds a procedural Combat Dungeon Room for the given depth & biome,
   * complete with stepped pillars, elevated flank decks, skylights, and a Return Rift Beacon.
   */
  loadDungeonRoom(depth = 1, biomeKey = null) {
    const combatBiomes = BIOME_ORDER.filter((k) => k !== 'NEXUS_HUB');
    const resolvedKey =
      biomeKey && BIOMES[biomeKey]
        ? biomeKey
        : combatBiomes[(Math.max(1, depth) - 1) % combatBiomes.length];

    const biome = BIOMES[resolvedKey];
    this.currentBiomeKey = biome.id;
    this.currentLayoutType = 'COMBAT';
    this.currentDepth = Math.max(1, depth);

    this.clearEnvironment();
    this._applyBiomeAtmosphere(biome);
    const mats = this._createBiomeMaterials(biome);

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

    // 2. Perimeter Architecture & Skylight Ceiling
    this._buildPerimeterArchitecture(arenaSize, wallHeight, mats);
    this._buildCofferedSkylightCeiling(arenaSize, wallHeight, mats);

    // 3. Four Stepped Dungeon Pillars
    for (const [px, pz] of [[-8.0, -7.0], [8.0, -7.0], [-8.0, 7.0], [8.0, 7.0]]) {
      this._buildSteppedPillar(px, pz, wallHeight, mats);
    }

    // 4. Elevated Tactical Decks & Ramps (North + East/West Flanks)
    const northPlatY = 2.4;
    this._addBox({
      x: 0,
      y: northPlatY * 0.5,
      z: -16.0,
      w: 16,
      h: northPlatY,
      d: 8.0,
      material: mats.platMat,
    });
    this._buildVoxelRamp({
      startX: -14.5,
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
      startX: 14.5,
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
      const px = side * 16.0;
      this._addBox({
        x: px,
        y: sidePlatY * 0.5,
        z: 2.5,
        w: 6.5,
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

    // Tactical voxel cover blocks
    const covers = [
      { x: -4.8, z: 2.5, w: 3.4, h: 1.15, d: 1.0 },
      { x: 4.8, z: 2.5, w: 3.4, h: 1.15, d: 1.0 },
      { x: 0, z: -2.5, w: 3.8, h: 1.2, d: 1.2 },
    ];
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
        y: cv.h + 0.05,
        z: cv.z,
        w: cv.w + 0.08,
        h: 0.09,
        d: cv.d + 0.08,
        material: mats.neonPureMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // Return-to-Hub Extraction Beacon on North Deck (Phase 2 loop testability before Phase 3 enemies)
    this._addBox({
      x: 0,
      y: northPlatY + 0.45,
      z: -16.5,
      w: 2.4,
      h: 0.9,
      d: 2.4,
      material: mats.slateMat,
    });
    const coreGeom = new THREE.OctahedronGeometry(0.55, 0);
    this._disposableGeometries.add(coreGeom);
    const coreMesh = new THREE.Mesh(coreGeom, mats.neonPureMat);
    coreMesh.position.set(0, northPlatY + 1.85, -16.5);
    this.envGroup.add(coreMesh);

    const ringGeom = new THREE.BoxGeometry(1.2, 0.1, 1.2);
    this._disposableGeometries.add(ringGeom);
    const ringMesh = new THREE.Mesh(ringGeom, mats.trimShortMat);
    ringMesh.position.set(0, northPlatY + 1.85, -16.5);
    this.envGroup.add(ringMesh);
    this._animatedProps.push({ coreMesh, ringMesh, baseY: northPlatY + 1.85 });

    this.interactables.push({
      id: 'EXTRACT_HUB_PORTAL',
      label: 'RETURN TO NEXUS STATION',
      position: new THREE.Vector3(0, northPlatY + 1.2, -16.0),
      radius: 3.8,
    });

    // Colored PointLight Pools
    const lightSpots = [
      { x: 0, y: 5.2, z: 0, intensity: 7.5, dist: 24 },
      { x: 0, y: northPlatY + 3.2, z: -16.0, intensity: 6.5, dist: 20 },
      { x: -15.0, y: sidePlatY + 2.8, z: 2.5, intensity: 5.2, dist: 18 },
      { x: 15.0, y: sidePlatY + 2.8, z: 2.5, intensity: 5.2, dist: 18 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(mats.accentColor, ls.intensity, ls.dist, 1.5);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    return biome;
  }

  /**
   * Backwards-compatible wrapper used by 'B' debug biome cycler.
   */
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

    for (const prop of this._animatedProps) {
      prop.coreMesh.rotation.y += dt * 1.6;
      prop.coreMesh.rotation.x = Math.sin(this.elapsed * 2.1) * 0.25;
      prop.coreMesh.position.y = prop.baseY + Math.sin(this.elapsed * 2.6) * 0.14;

      prop.ringMesh.rotation.y -= dt * 1.1;
      prop.ringMesh.rotation.z = Math.cos(this.elapsed * 1.8) * 0.22;
      prop.ringMesh.position.y = prop.coreMesh.position.y;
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
