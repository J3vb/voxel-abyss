/**
 * src/world.js
 * Three.js WebGLRenderer, PerspectiveCamera, dynamic biome lighting,
 * clean resource disposal, cyber-voxel arena construction, and AABB colliders.
 */

import * as THREE from 'three';
import { BIOMES } from './config.js';
import {
  createCyberWallTextures,
  createFloorGrateTextures,
  createEmissiveTrimTextures,
} from './textures.js';

export class VoxelWorld {
  constructor(canvas) {
    this.canvas = canvas;

    // Renderer with ACESFilmicToneMapping and soft shadows
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Scene & FPS PerspectiveCamera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / window.innerHeight,
      0.08,
      180
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Persistent dynamic lights (re-parameterized per biome)
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.05);
    this.hemiLight = new THREE.HemisphereLight(0x88f4ff, 0x182234, 0.95);
    this.dirLight = new THREE.DirectionalLight(0xffffff, 2.2);
    this.dirLight.position.set(16, 30, 14);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 95;
    const d = 32;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.02;

    // Subtle camera-attached tactical fill light so the 3D voxel weapon viewmodel is always crisply lit
    this.viewmodelLight = new THREE.PointLight(0xdbeeff, 1.1, 3.2, 1.5);
    this.viewmodelLight.position.set(0.35, 0.28, 0.15);
    this.camera.add(this.viewmodelLight);

    this.scene.add(this.ambientLight);
    this.scene.add(this.hemiLight);
    this.scene.add(this.dirLight);

    // Environment container & tracking arrays for leak-free disposal
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.colliders = []; // Array<THREE.Box3> for AABB player collision
    this.raycastMeshes = []; // Array<THREE.Mesh> for hitscan raycasting
    this.interactables = []; // Array<{ id, label, position, radius }>
    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._animatedProps = [];
    this._pointLights = [];

    this.currentBiomeKey = 'NEXUS_HUB';
    this.currentLayoutType = 'HUB';
    this.elapsed = 0;

    window.addEventListener('resize', () => this.onResize());
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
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
    this.interactables.length = 0;
    this._animatedProps.length = 0;
    this._pointLights.length = 0;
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

  /**
   * Builds a voxel staircase ramp with smooth step-up colliders so player movement glides effortlessly.
   */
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

      // Accent leading edge strip on every second step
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
   * Loads and builds the cyber-voxel arena for the specified biome and layout.
   * @param {string} biomeKey - Key from BIOMES
   * @param {string} layoutType - 'HUB' | 'ARENA'
   */
  loadEnvironment(biomeKey = 'NEXUS_HUB', layoutType = 'ARENA') {
    const biome = BIOMES[biomeKey] || BIOMES.NEXUS_HUB;
    this.currentBiomeKey = biome.id;
    this.currentLayoutType = layoutType;

    this.clearEnvironment();

    // Scene background, fog, and dynamic lighting
    const fogColor = new THREE.Color(biome.fogColor);
    const lightColor = new THREE.Color(biome.lightColor);
    const accentColor = new THREE.Color(biome.accentColor);

    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, biome.fogDensity);

    this.ambientLight.color.copy(lightColor).lerp(new THREE.Color(0xffffff), 0.4);
    this.hemiLight.color.copy(lightColor);
    this.hemiLight.groundColor.set(biome.floorColor);
    this.dirLight.color.copy(lightColor).lerp(new THREE.Color(0xffffff), 0.35);

    // Arena dimensions
    const arenaSize = 44;
    const half = arenaSize * 0.5;
    const wallHeight = 9.0;
    const wallThick = 2.0;

    // Shared procedural materials for this biome
    const floorTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 22, 22)
    );
    const floorMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: floorTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: floorTex.emissiveMap,
        emissiveIntensity: 0.72,
        roughness: 0.82,
        metalness: 0.28,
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
        emissiveIntensity: 0.85,
        roughness: 0.74,
        metalness: 0.34,
      })
    );

    const perimeterWallTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 14, 3)
    );
    const perimeterWallMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: perimeterWallTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: perimeterWallTex.emissiveMap,
        emissiveIntensity: 0.95,
        roughness: 0.68,
        metalness: 0.35,
      })
    );

    const pillarTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 1, 3)
    );
    const pillarMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: pillarTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pillarTex.emissiveMap,
        emissiveIntensity: 1.05,
        roughness: 0.62,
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
        emissiveIntensity: 1.45,
        roughness: 0.35,
        metalness: 0.25,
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
        emissiveIntensity: 1.55,
        roughness: 0.35,
        metalness: 0.25,
      })
    );

    const neonPureMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.75,
        roughness: 0.25,
        metalness: 0.1,
      })
    );

    // 1. Main Arena Floor
    this._addBox({
      x: 0,
      y: -0.5,
      z: 0,
      w: arenaSize,
      h: 1.0,
      d: arenaSize,
      material: floorMat,
      castShadow: false,
      receiveShadow: true,
    });

    // 2. Perimeter Cyber-Circuit Walls + Glowing Base & Upper Trim Strips
    const walls = [
      { x: 0, z: -half - wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, trimZ: -half + 0.08, trimW: arenaSize, trimD: 0.16 },
      { x: 0, z: half + wallThick * 0.5, w: arenaSize + wallThick * 2, d: wallThick, trimZ: half - 0.08, trimW: arenaSize, trimD: 0.16 },
      { x: -half - wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, trimX: -half + 0.08, trimW: 0.16, trimD: arenaSize },
      { x: half + wallThick * 0.5, z: 0, w: wallThick, d: arenaSize, trimX: half - 0.08, trimW: 0.16, trimD: arenaSize },
    ];

    for (const wl of walls) {
      this._addBox({
        x: wl.x,
        y: wallHeight * 0.5,
        z: wl.z,
        w: wl.w,
        h: wallHeight,
        d: wl.d,
        material: perimeterWallMat,
      });

      // Lower & upper glowing trim bands
      const tx = wl.trimX !== undefined ? wl.trimX : 0;
      const tz = wl.trimZ !== undefined ? wl.trimZ : 0;
      for (const ty of [0.35, 4.2, 8.1]) {
        this._addBox({
          x: tx,
          y: ty,
          z: tz,
          w: wl.trimW,
          h: 0.28,
          d: wl.trimD,
          material: trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // Overhead cybernetic ceiling beams for vertical depth & silhouette
    for (const bz of [-12, 0, 12]) {
      this._addBox({
        x: 0,
        y: wallHeight + 0.6,
        z: bz,
        w: arenaSize,
        h: 1.1,
        d: 1.4,
        material: pillarMat,
        collide: false,
        raycast: true,
      });
      this._addBox({
        x: 0,
        y: wallHeight + 0.02,
        z: bz,
        w: arenaSize - 2,
        h: 0.1,
        d: 0.35,
        material: neonPureMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // 3. Elevated Platforms & Smooth Voxel Stair Ramps
    // North Overlook Mezzanine (Z = -14.5)
    const northPlatY = 2.4;
    this._addBox({
      x: 0,
      y: northPlatY * 0.5,
      z: -15.5,
      w: 16,
      h: northPlatY,
      d: 7.5,
      material: platMat,
    });
    // Glowing trim belt around North Mezzanine
    this._addBox({
      x: 0,
      y: northPlatY - 0.16,
      z: -11.72,
      w: 16.08,
      h: 0.28,
      d: 0.12,
      material: trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    // Twin side ramps ascending onto North Mezzanine
    this._buildVoxelRamp({
      startX: -14.4,
      startZ: -15.5,
      dirX: 1,
      dirZ: 0,
      width: 3.6,
      length: 6.4,
      height: northPlatY,
      steps: 8,
      stepMaterial: platMat,
      trimMaterial: trimShortMat,
    });
    this._buildVoxelRamp({
      startX: 14.4,
      startZ: -15.5,
      dirX: -1,
      dirZ: 0,
      width: 3.6,
      length: 6.4,
      height: northPlatY,
      steps: 8,
      stepMaterial: platMat,
      trimMaterial: trimShortMat,
    });

    // East & West Tactical Flanking Decks
    const sidePlatY = 1.8;
    for (const side of [-1, 1]) {
      const px = side * 15.5;
      this._addBox({
        x: px,
        y: sidePlatY * 0.5,
        z: 3.5,
        w: 6.5,
        h: sidePlatY,
        d: 11.0,
        material: platMat,
      });
      this._addBox({
        x: px - side * 3.28,
        y: sidePlatY - 0.15,
        z: 3.5,
        w: 0.12,
        h: 0.26,
        d: 11.06,
        material: trimShortMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });

      // South-to-North ramp up to each flank deck
      this._buildVoxelRamp({
        startX: px,
        startZ: 14.4,
        dirX: 0,
        dirZ: -1,
        width: 3.6,
        length: 5.4,
        height: sidePlatY,
        steps: 6,
        stepMaterial: platMat,
        trimMaterial: trimShortMat,
      });
    }

    // 4. Cyber Pillars with Glowing Ring Collars
    const pillarCoords = [
      [-7.5, -5.0],
      [7.5, -5.0],
      [-7.5, 8.5],
      [7.5, 8.5],
    ];
    for (const [px, pz] of pillarCoords) {
      // Plinth base
      this._addBox({
        x: px,
        y: 0.3,
        z: pz,
        w: 2.6,
        h: 0.6,
        d: 2.6,
        material: platMat,
      });
      // Main column
      this._addBox({
        x: px,
        y: wallHeight * 0.5,
        z: pz,
        w: 2.0,
        h: wallHeight,
        d: 2.0,
        material: pillarMat,
      });
      // Glowing neon energy collars
      for (const cy of [1.8, 4.8, 7.6]) {
        this._addBox({
          x: px,
          y: cy,
          z: pz,
          w: 2.16,
          h: 0.24,
          d: 2.16,
          material: trimShortMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    }

    // Low tactical voxel cover barricades
    const coverCoords = [
      { x: -5.2, z: 6.2, w: 3.6, h: 1.1, d: 0.9 },
      { x: 5.2, z: 6.2, w: 3.6, h: 1.1, d: 0.9 },
      { x: -4.6, z: -0.5, w: 0.9, h: 1.1, d: 3.4 },
      { x: 4.6, z: -0.5, w: 0.9, h: 1.1, d: 3.4 },
    ];
    for (const cv of coverCoords) {
      this._addBox({
        x: cv.x,
        y: cv.h * 0.5,
        z: cv.z,
        w: cv.w,
        h: cv.h,
        d: cv.d,
        material: pillarMat,
      });
      this._addBox({
        x: cv.x,
        y: cv.h + 0.04,
        z: cv.z,
        w: cv.w + 0.06,
        h: 0.08,
        d: cv.d + 0.06,
        material: neonPureMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // 5. Central Nexus Core Terminal / Interactive Beacon
    // Pedestal
    this._addBox({
      x: 0,
      y: 0.45,
      z: -1.5,
      w: 2.8,
      h: 0.9,
      d: 2.8,
      material: platMat,
    });
    this._addBox({
      x: 0,
      y: 1.15,
      z: -1.5,
      w: 1.4,
      h: 0.6,
      d: 1.4,
      material: pillarMat,
    });

    // Floating rotating holo-voxel core above pedestal (drives [E] Interact prompt)
    const coreGeom = new THREE.OctahedronGeometry(0.55, 0);
    this._disposableGeometries.add(coreGeom);
    const coreMesh = new THREE.Mesh(coreGeom, neonPureMat);
    coreMesh.position.set(0, 2.25, -1.5);
    this.envGroup.add(coreMesh);

    const ringGeom = new THREE.BoxGeometry(1.15, 0.08, 1.15);
    this._disposableGeometries.add(ringGeom);
    const ringMesh = new THREE.Mesh(ringGeom, trimShortMat);
    ringMesh.position.set(0, 2.25, -1.5);
    this.envGroup.add(ringMesh);

    this._animatedProps.push({ coreMesh, ringMesh, baseY: 2.25 });

    // Register interactive terminal zones (Central Core + North Overlook Conduit)
    this.interactables.push({
      id: 'NEXUS_CORE_TERMINAL',
      label: 'SYNC ABYSS BEACON',
      position: new THREE.Vector3(0, 1.5, -1.5),
      radius: 3.6,
    });

    // North Overlook Data Console
    this._addBox({
      x: 0,
      y: northPlatY + 0.55,
      z: -17.8,
      w: 2.2,
      h: 1.1,
      d: 0.9,
      material: pillarMat,
    });
    this._addBox({
      x: 0,
      y: northPlatY + 1.14,
      z: -17.65,
      w: 1.8,
      h: 0.12,
      d: 0.55,
      material: neonPureMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
    this.interactables.push({
      id: 'OVERLOOK_CONSOLE',
      label: 'CYCLE BIOME TELEMETRY',
      position: new THREE.Vector3(0, northPlatY + 1.0, -17.5),
      radius: 3.2,
    });

    // 6. Dynamic Biome Accent PointLights
    const lightSpots = [
      { x: 0, y: 3.4, z: -1.5, intensity: 6.5, dist: 18 },
      { x: 0, y: northPlatY + 2.8, z: -15.0, intensity: 5.5, dist: 20 },
      { x: -14.5, y: sidePlatY + 2.6, z: 3.5, intensity: 4.5, dist: 16 },
      { x: 14.5, y: sidePlatY + 2.6, z: 3.5, intensity: 4.5, dist: 16 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(accentColor, ls.intensity, ls.dist, 1.6);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    return biome;
  }

  /**
   * Returns the nearest interactable within range of a world position, or null.
   */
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
    this.renderer.render(this.scene, this.camera);
  }
}
