/**
 * src/world.js
 * Three.js WebGLRenderer + HDR EffectComposer + GTAOPass (HIGH quality) +
 * Sweet-Spot UnrealBloomPass (threshold = 0.92, strength = 0.36, radius = 0.38) +
 * Vignette & Dynamic Chromatic Aberration ShaderPass + ACESFilmicToneMapping.
 *
 * Procedural Multi-Room Connected Dungeon Sectors:
 *   - 2 to 4 distinct ~1.6x expanded chambers linked by walkable cyber-corridors,
 *     elevation ramps, and open blast-door arch frames (+ optional side Shrine / Treasure Alcove).
 *   - High-density `THREE.InstancedMesh` universal & biome-specific scenery + animated ceiling
 *     turbines, pulsing energy rings, floating crystal shards, and flickering status beacons.
 *   - Deterministic Destructible Hazard Canisters (Volatile PYRO Barrels & Sub-Zero CRYO Cells).
 *   - Paired `roughnessMap` materials, tilted translucent volumetric skylight shafts, and a
 *     pooled 250-particle GPU `THREE.Points` biome mote system.
 *   - Frozen mid-combat light pool: all lights are pre-allocated during `loadDungeonRoom()`
 *     and pre-compiled in `_prewarmRoom()` so zero lights are added or removed mid-combat.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { BIOMES, ROOM_TEMPLATES, ROOM_TEMPLATE_LABELS } from './config.js';
import {
  createCyberWallTextures,
  createObsidianStoneTextures,
  createBrushedAlloyTextures,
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
  createCoreMaterial,
  getSceneryBatchGeometries,
  buildHazardCanisterRig,
} from './models.js';

const SURFACE_BUMP_SCALE = 0.034;
const STONE_BUMP_SCALE = 0.046;
const POOLED_MOTE_COUNT = 250;

const BIOME_FOG_PALETTE = Object.freeze({
  NEXUS_HUB: { hex: '#060d14', density: 0.0122 },    // Very dark desaturated cyan
  DATA_VAULT: { hex: '#050c16', density: 0.0138 },   // Very dark desaturated cyan-blue
  ALIEN_SANCTUM: { hex: '#05110c', density: 0.0144 }, // Very dark desaturated emerald
  SLAG_FOUNDRY: { hex: '#130905', density: 0.015 },  // Very dark desaturated amber
  REACTOR_CORE: { hex: '#0d0615', density: 0.0142 }, // Very dark desaturated violet
});

const BIOME_MOTE_PROFILES = Object.freeze({
  NEXUS_HUB: {
    colorA: '#6ff7ff',
    colorB: '#b8e8ff',
    drift: [0.16, -0.28, 0.12],
    swirl: 0.34,
    jitter: 0.0,
    size: 14.5,
  },
  DATA_VAULT: {
    colorA: '#38b6ff',
    colorB: '#9be8ff',
    drift: [0.18, -0.36, 0.14],
    swirl: 0.38,
    jitter: 0.08,
    size: 15.5,
  },
  ALIEN_SANCTUM: {
    colorA: '#00ff88',
    colorB: '#a8ff78',
    drift: [0.22, 0.18, -0.18],
    swirl: 0.92,
    jitter: 0.0,
    size: 17.5,
  },
  SLAG_FOUNDRY: {
    colorA: '#ff7b00',
    colorB: '#ffd05b',
    drift: [0.34, 1.32, -0.24],
    swirl: 0.64,
    jitter: 0.14,
    size: 16.5,
  },
  REACTOR_CORE: {
    colorA: '#e100ff',
    colorB: '#8c52ff',
    drift: [-0.26, 0.46, 0.24],
    swirl: 0.32,
    jitter: 1.0,
    size: 16.0,
  },
});

const VignetteAberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignetteBase: { value: 0.24 },
    uVignetteBoost: { value: 0.0 },
    uAberration: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteBase;
    uniform float uVignetteBoost;
    uniform float uAberration;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float distSq = dot(centered, centered);
      vec4 baseSample = texture2D(tDiffuse, vUv);

      vec3 col = baseSample.rgb;
      if (uAberration > 0.00005) {
        vec2 offset = centered * (uAberration * (0.55 + distSq * 2.8));
        float r = texture2D(tDiffuse, clamp(vUv + offset, 0.001, 0.999)).r;
        float b = texture2D(tDiffuse, clamp(vUv - offset, 0.001, 0.999)).b;
        col = vec3(r, baseSample.g, b);
      }

      float vigStrength = uVignetteBase + uVignetteBoost;
      float vig = smoothstep(0.86, 0.16, distSq * (1.28 + vigStrength * 0.95));
      col *= mix(1.0 - min(0.62, vigStrength * 0.85), 1.0, vig);

      gl_FragColor = vec4(col, baseSample.a);
    }
  `,
};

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

function createVolumetricShaftAlphaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Soft top ceiling fade-in + long exponential floor fade-out so shafts never clip harshly
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)');
  grad.addColorStop(0.07, 'rgba(225, 225, 225, 0.92)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.58, 'rgba(130, 130, 130, 0.5)');
  grad.addColorStop(0.86, 'rgba(32, 32, 32, 0.14)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createSoftMoteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.24)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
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
    this._isSoftwareRenderer = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = String(
        (dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) ||
          (gl && gl.getParameter(gl.RENDERER)) ||
          ''
      );
      this._isSoftwareRenderer = /SwiftShader|llvmpipe|Software Rasterizer/i.test(rendererName);
    } catch (_) {
      this._isSoftwareRenderer = false;
    }
    this._maxPixelRatio = this._isSoftwareRenderer ? 1 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, this._maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this._envTexture = initRigEnvironment(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / window.innerHeight,
      0.08,
      340
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Post-Processing Pipeline:
    // RenderPass -> GTAOPass (HIGH quality) -> Sweet-Spot UnrealBloomPass -> OutputPass -> Final Vignette/Aberration ShaderPass
    const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.gtaoPass = null;
    try {
      const aoW = Math.max(1, Math.floor(window.innerWidth * dpr * 0.5));
      const aoH = Math.max(1, Math.floor(window.innerHeight * dpr * 0.5));
      const gtao = new GTAOPass(this.scene, this.camera, aoW, aoH);
      const rawSetSize = gtao.setSize.bind(gtao);
      gtao.setSize = (width, height) => {
        rawSetSize(
          Math.max(1, Math.floor(width * 0.5)),
          Math.max(1, Math.floor(height * 0.5))
        );
      };
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.blendIntensity = 0.68;
      gtao.pdRings = 2;
      gtao.pdSamples = 10;
      gtao.updateGtaoMaterial({
        radius: 0.45,
        distanceExponent: 1.4,
        thickness: 1.0,
        scale: 1.0,
        samples: 10,
        distanceFallOff: 1.0,
      });
      // Exclude Points, Lines, Sprites, and transparent/no-depthWrite FX meshes (volumetric skylight
      // cones, loot beams, portal horizons, 3D signboards, damage sprites) from GTAO's G-buffer
      gtao._overrideVisibility = () => {
        const cache = gtao._visibilityCache;
        this.scene.traverse((object) => {
          if (!object.visible) return;
          if (
            object.isPoints ||
            object.isLine ||
            object.isLine2 ||
            object.isSprite ||
            (object.userData && object.userData.noAO)
          ) {
            object.visible = false;
            cache.push(object);
            return;
          }
          if (object.isMesh && object.material) {
            const mat = Array.isArray(object.material) ? object.material[0] : object.material;
            if (mat && (mat.transparent || mat.depthWrite === false || mat.wireframe)) {
              object.visible = false;
              cache.push(object);
            }
          }
        });
      };
      gtao.enabled = !this._isSoftwareRenderer;
      this.gtaoPass = gtao;
      this.composer.addPass(this.gtaoPass);
    } catch (_) {
      this.gtaoPass = null;
    }

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.36, // sweet-spot strength
      0.38, // sweet-spot radius
      0.92  // sweet-spot HDR threshold
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.vignettePass = new ShaderPass(VignetteAberrationShader);
    this.screenPolishPass = this.vignettePass;
    this._aberrationPulse = 0;
    this._vignettePulse = 0;
    this.composer.addPass(this.vignettePass);

    this._biomeMotesPoints = null;
    this._biomeMotesMat = null;
    this._initPooledBiomeMotes(dpr);

    // Persistent dynamic lights: strong sculptural 3D fill on dark slate voxel masonry
    this.ambientLight = new THREE.AmbientLight(0x2d394e, 1.6);
    this.hemiLight = new THREE.HemisphereLight(0x32415a, 0x0e121a, 2.15);
    this._sunOffset = new THREE.Vector3(16, 36, 18);
    this.dirLight = new THREE.DirectionalLight(0xe0ecff, 2.65);
    this.dirLight.position.copy(this._sunOffset);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 135;
    const d = 48;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.024;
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
    this.scene.add(this.dirLight.target);

    // Environment containers & tracking sets for leak-free disposal
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.colliders = []; // Array<THREE.Box3>
    this.hazardZones = []; // Array<{ box: THREE.Box3, dps: number, element: string }>
    this.raycastMeshes = []; // Array<THREE.Mesh>
    this.targetMeshes = []; // Array<THREE.Mesh> (Target Dummies + Dungeon Enemies + Hazard Canisters)
    this.interactables = []; // Array<{ id, label, position, radius }>
    this.spawnNodes = []; // Array<{ pos: THREE.Vector3, zone: 'GROUND'|'LEDGE'|'FLANK', side: 'LEFT'|'RIGHT'|'CENTER', roomIndex?: number }>
    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._animatedCallbacks = [];
    this._pointLights = [];
    this._roomClearLights = null;
    this._roomClearSet = null;
    this.hubController = null;
    this._roomExitSpawned = false;

    // Multi-Room Connected Sector state & dynamic chamber extents
    this.arenaSize = 46;
    this.arenaHalfSize = 23;
    this.rooms = [];
    this.corridors = [];
    this.alcoveRoom = null;
    this.walkableZones = [];
    this.sectorBounds = new THREE.Box3(
      new THREE.Vector3(-23, -2, -23),
      new THREE.Vector3(23, 14, 23)
    );
    this.entrySpawnPos = new THREE.Vector3(0, 0.05, 15.5);
    this.bossArenaCenter = new THREE.Vector3(0, 0, 0);
    this.finalRoom = null;

    // Destructible Hazard Canisters & Supply Cache Shrine hooks
    this.hazardCanisters = new Map();
    this.onHazardCanisterDetonated = null; // (info) => void
    this.isSupplyCacheClaimed = false;
    this._supplyCacheController = null;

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
    this.currentRoomTemplateLabel = 'CENTRAL CORE';
    this._lastRoomTemplate = null;

    this.currentBiomeKey = 'NEXUS_HUB';
    this.currentLayoutType = 'HUB';
    this.currentDepth = 0;
    this.elapsed = 0;

    window.addEventListener('resize', () => this.onResize());
  }

  /**
   * Allocates a single persistent GPU-driven `THREE.Points` buffer of 250 drifting motes
   * (data dust, emerald spores, rising embers, or violet static) wrapping smoothly around `uCamPos`
   * across every multi-room chamber and corridor with zero CPU particle loops or mid-run allocations.
   */
  _initPooledBiomeMotes(dpr = 1) {
    const count = POOLED_MOTE_COUNT;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    const rng = createSeededRng(0x51a7e5);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = rng();
      positions[i * 3 + 1] = rng();
      positions[i * 3 + 2] = rng();

      seeds[i * 3] = 0.65 + rng() * 0.85;       // size multiplier
      seeds[i * 3 + 1] = rng() * Math.PI * 2.0; // phase offset
      seeds[i * 3 + 2] = rng();                 // color mix & speed variance
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    const spriteTex = createSoftMoteTexture();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
        uCamPos: { value: new THREE.Vector3() },
        uBoxHalfXZ: { value: 22.0 },
        uBoxHeight: { value: 10.5 },
        uDriftVelocity: { value: new THREE.Vector3(0.16, -0.28, 0.12) },
        uSwirlAmp: { value: 0.34 },
        uStaticJitter: { value: 0.0 },
        uBaseSize: { value: 14.5 },
        uColorA: { value: new THREE.Color('#6ff7ff') },
        uColorB: { value: new THREE.Color('#b8e8ff') },
        uSprite: { value: spriteTex },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uCamPos;
        uniform float uBoxHalfXZ;
        uniform float uBoxHeight;
        uniform vec3 uDriftVelocity;
        uniform float uSwirlAmp;
        uniform float uStaticJitter;
        uniform float uBaseSize;
        varying float vAlpha;
        varying float vColorMix;

        void main() {
          float phase = aSeed.y;
          float speedVar = 0.72 + aSeed.z * 0.62;
          float t = uTime * speedVar;

          vec3 span = vec3(uBoxHalfXZ * 2.0, uBoxHeight, uBoxHalfXZ * 2.0);
          vec3 seedWorld = (position - 0.5) * span + vec3(0.0, uBoxHeight * 0.5 - 1.2, 0.0);
          vec3 rel = fract((seedWorld + uDriftVelocity * t - uCamPos) / span + 0.5) - 0.5;
          vec3 worldPos = uCamPos + rel * span;

          worldPos.x += sin(t * 1.15 + phase) * uSwirlAmp;
          worldPos.z += cos(t * 0.95 + phase * 1.37) * uSwirlAmp;
          worldPos.y += sin(t * 1.45 + phase * 0.73) * (uSwirlAmp * 0.35);

          if (uStaticJitter > 0.01) {
            float snap = floor(uTime * 14.0 + phase * 3.0);
            worldPos.x += sin(snap * 12.9898) * 0.22 * uStaticJitter;
            worldPos.z += cos(snap * 78.233) * 0.22 * uStaticJitter;
          }

          vec3 normBox = rel + 0.5;
          float edgeY = smoothstep(0.0, 0.14, normBox.y) * smoothstep(1.0, 0.84, normBox.y);
          float edgeXZ =
            smoothstep(0.0, 0.09, normBox.x) * smoothstep(1.0, 0.91, normBox.x) *
            smoothstep(0.0, 0.09, normBox.z) * smoothstep(1.0, 0.91, normBox.z);

          vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
          float dist = max(0.5, -mvPosition.z);
          float twinkle = 0.62 + 0.38 * sin(uTime * (2.4 + uStaticJitter * 7.5) + phase * 2.3);
          float distFade = smoothstep(0.9, 2.8, dist) * smoothstep(54.0, 16.0, dist);

          vAlpha = edgeY * edgeXZ * distFade * twinkle * 0.76;
          vColorMix = aSeed.z;

          gl_PointSize = clamp((uBaseSize * aSeed.x * uPixelRatio) / dist, 1.5, 22.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform sampler2D uSprite;
        varying float vAlpha;
        varying float vColorMix;

        void main() {
          vec4 mask = texture2D(uSprite, gl_PointCoord);
          float alpha = mask.a * vAlpha;
          if (alpha < 0.01) discard;
          vec3 col = mix(uColorA, uColorB, vColorMix);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geom, mat);
    points.frustumCulled = false;
    points.renderOrder = 3;
    this.scene.add(points);

    this._biomeMotesPoints = points;
    this._biomeMotesMat = mat;
  }

  _configureBiomeMotes(biome, isDungeon = false) {
    if (!this._biomeMotesMat) return;
    const profile = BIOME_MOTE_PROFILES[biome.id] || BIOME_MOTE_PROFILES.DATA_VAULT;
    const u = this._biomeMotesMat.uniforms;
    u.uBoxHalfXZ.value = isDungeon ? 30.0 : 21.0;
    u.uBoxHeight.value = isDungeon ? 13.5 : 9.8;
    u.uDriftVelocity.value.set(profile.drift[0], profile.drift[1], profile.drift[2]);
    u.uSwirlAmp.value = profile.swirl;
    u.uStaticJitter.value = profile.jitter;
    u.uBaseSize.value = profile.size;
    u.uColorA.value.set(profile.colorA);
    u.uColorB.value.set(profile.colorB);
  }

  /**
   * Triggers a brief radial chromatic aberration + edge vignette pulse (e.g., on Shift Dash,
   * heavy shield/hull damage, or hazard canister detonation).
   */
  triggerPostPulse({ aberration = 0.0058, vignette = 0.16 } = {}) {
    const abScale = this.graphicsQuality === 'LOW' ? 0.8 : 1.0;
    this._aberrationPulse = Math.min(0.014, Math.max(this._aberrationPulse, aberration * abScale));
    this._vignettePulse = Math.min(0.42, Math.max(this._vignettePulse, vignette));
  }

  triggerChromaticPulse(strength = 0.85) {
    const clamped = Math.max(0, Math.min(1.4, Number(strength) || 0));
    this.triggerPostPulse({ aberration: clamped * 0.0085, vignette: clamped * 0.18 });
  }

  /**
   * 'HIGH': GTAO ambient occlusion (on hardware GPUs), calibrated bloom, 2048 sun shadows, up to 2x pixel ratio.
   * 'LOW': GTAO off, bloom off, sun shadows off, 1x pixel ratio (for weak GPUs / iframes).
   * Light count never changes.
   */
  setGraphicsQuality(quality = 'HIGH') {
    const q = quality === 'LOW' ? 'LOW' : 'HIGH';
    const changed = q !== this.graphicsQuality;
    this.graphicsQuality = q;
    const isHigh = q === 'HIGH';

    if (this.gtaoPass) {
      this.gtaoPass.enabled = isHigh && !this._isSoftwareRenderer;
    }
    this.bloomPass.enabled = isHigh;
    this._maxPixelRatio = isHigh && !this._isSoftwareRenderer ? 2 : 1;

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
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this._maxPixelRatio || 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    if (this._biomeMotesMat) {
      this._biomeMotesMat.uniforms.uPixelRatio.value = dpr;
    }
  }

  clearEnvironment() {
    while (this.envGroup.children.length > 0) {
      const child = this.envGroup.children[0];
      this.envGroup.remove(child);
    }

    for (const geom of this._disposableGeometries) {
      if (geom && !geom.userData?.shared) geom.dispose();
    }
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
    this.spawnNodes.length = 0;
    this._animatedCallbacks.length = 0;
    this._pointLights.length = 0;
    this.rooms = [];
    this.corridors = [];
    this.alcoveRoom = null;
    this.walkableZones = [];
    this.finalRoom = null;
    this.hazardCanisters.clear();
    this.isSupplyCacheClaimed = false;
    this._supplyCacheController = null;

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
    if (pair.roughnessMap) this._disposableTextures.add(pair.roughnessMap);
    return pair;
  }

  _trackRig(rig) {
    for (const g of rig.ownedGeometries) {
      if (g && !g.userData?.shared) this._disposableGeometries.add(g);
    }
    for (const m of rig.ownedMaterials) this._disposableMaterials.add(m);
    return rig;
  }

  _trackMaterial(mat) {
    this._disposableMaterials.add(mat);
    return mat;
  }

  /**
   * Checks whether `(x, z)` lies within any walkable room, corridor, or alcove interior
   * (with inward margin `pad`), used by multi-room enemy AI and loot drop physics.
   */
  isPointInsideSector(x, z, pad = 0) {
    if (!this.walkableZones || this.walkableZones.length === 0) {
      const b = this.sectorBounds;
      return x >= b.min.x + pad && x <= b.max.x - pad && z >= b.min.z + pad && z <= b.max.z - pad;
    }
    for (let i = 0; i < this.walkableZones.length; i++) {
      const zBox = this.walkableZones[i];
      if (
        x >= zBox.min.x + pad &&
        x <= zBox.max.x - pad &&
        z >= zBox.min.z + pad &&
        z <= zBox.max.z - pad
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Clamps `(x, z)` into the nearest walkable room/corridor zone so entities or loot drops
   * can never escape the multi-room sector footprint.
   */
  clampToSectorBounds(x, z, pad = 0.5) {
    if (this.isPointInsideSector(x, z, pad)) {
      return { x, z };
    }
    if (!this.walkableZones || this.walkableZones.length === 0) {
      const b = this.sectorBounds;
      return {
        x: THREE.MathUtils.clamp(x, b.min.x + pad, b.max.x - pad),
        z: THREE.MathUtils.clamp(z, b.min.z + pad, b.max.z - pad),
      };
    }

    let bestX = x;
    let bestZ = z;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.walkableZones.length; i++) {
      const zb = this.walkableZones[i];
      const minX = zb.min.x + pad;
      const maxX = zb.max.x - pad;
      const minZ = zb.min.z + pad;
      const maxZ = zb.max.z - pad;
      if (minX > maxX || minZ > maxZ) continue;
      const cx = THREE.MathUtils.clamp(x, minX, maxX);
      const cz = THREE.MathUtils.clamp(z, minZ, maxZ);
      const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = cx;
        bestZ = cz;
      }
    }
    return { x: bestX, z: bestZ };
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
  }) {
    const stepLen = length / steps;
    const stepHeight = height / steps;

    for (let i = 0; i < steps; i++) {
      const topY = baseY + stepHeight * (i + 1);
      const slabH = Math.max(0.4, topY - Math.min(0, baseY));
      const centerY = topY - slabH * 0.5;
      const dist = stepLen * (i + 0.5);
      const cx = startX + dirX * dist;
      const cz = startZ + dirZ * dist;
      const w = dirX !== 0 ? stepLen : width;
      const d = dirZ !== 0 ? stepLen : width;

      this._addBox({
        x: cx,
        y: centerY,
        z: cz,
        w,
        h: slabH,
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
          y: topY - 0.06,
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

  _buildSteppedPillar(px, pz, totalHeight, mats, baseY = 0) {
    this._addBox({ x: px, y: baseY + 0.22, z: pz, w: 3.2, h: 0.44, d: 3.2, material: mats.slateMat });
    this._addBox({ x: px, y: baseY + 0.62, z: pz, w: 2.65, h: 0.36, d: 2.65, material: mats.platMat });

    this._addBox({
      x: px,
      y: baseY + totalHeight * 0.5,
      z: pz,
      w: 2.1,
      h: totalHeight,
      d: 2.1,
      material: mats.pillarMat,
    });

    for (const [cx, cz] of [[-1.02, -1.02], [1.02, -1.02], [-1.02, 1.02], [1.02, 1.02]]) {
      this._addBox({
        x: px + cx,
        y: baseY + totalHeight * 0.5,
        z: pz + cz,
        w: 0.32,
        h: totalHeight - 1.2,
        d: 0.32,
        material: mats.slateMat,
        collide: false,
      });
    }

    for (const [fx, fz, fw, fd] of [
      [0, 1.06, 0.09, 0.05],
      [0, -1.06, 0.09, 0.05],
      [1.06, 0, 0.05, 0.09],
      [-1.06, 0, 0.05, 0.09],
    ]) {
      this._addBox({
        x: px + fx,
        y: baseY + totalHeight * 0.5,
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

    for (const cy of [2.5, 5.5, totalHeight - 2.0]) {
      this._addBox({
        x: px,
        y: baseY + cy,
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
      y: baseY + totalHeight - 0.65,
      z: pz,
      w: 2.75,
      h: 0.45,
      d: 2.75,
      material: mats.slateMat,
      collide: false,
    });
    this._addBox({
      x: px,
      y: baseY + totalHeight - 0.22,
      z: pz,
      w: 3.35,
      h: 0.44,
      d: 3.35,
      material: mats.slateMat,
      collide: false,
    });
  }

  /**
   * Coffered skylight ceiling + tilted translucent volumetric light shafts under skylights.
   * Supports both the symmetric Nexus Hub and offset multi-room dungeon chambers.
   */
  _buildCofferedSkylightCeiling(
    roomW,
    ceilingHeight,
    mats,
    biome,
    { cx = 0, baseY = 0, cz = 0, roomD = null, addSpotlight = true } = {}
  ) {
    const dSpan = roomD || roomW;
    const ceilingY = baseY + ceilingHeight;

    const xBeams = [-0.46, -0.155, 0.155, 0.46].map((f) => cx + f * roomW);
    const zBeams = [-0.46, -0.155, 0.155, 0.46].map((f) => cz + f * dSpan);

    for (const bz of zBeams) {
      this._addBox({
        x: cx,
        y: ceilingY,
        z: bz,
        w: roomW + 2,
        h: 1.3,
        d: 2.4,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
    }
    for (const bx of xBeams) {
      this._addBox({
        x: bx,
        y: ceilingY,
        z: cz,
        w: 2.4,
        h: 1.3,
        d: dSpan + 2,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
    }

    const bayX = [-0.31, 0, 0.31].map((f) => cx + f * roomW);
    const bayZ = [-0.31, 0, 0.31].map((f) => cz + f * dSpan);
    const panelW = Math.max(10.5, roomW * 0.24);
    const panelD = Math.max(10.5, dSpan * 0.24);

    for (const bx of bayX) {
      for (const bz of bayZ) {
        for (const side of [-1, 1]) {
          this._addBox({
            x: bx,
            y: ceilingY - 0.35,
            z: bz + side * (panelD * 0.49),
            w: panelW,
            h: 0.14,
            d: 0.16,
            material: mats.trimShortMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
          this._addBox({
            x: bx + side * (panelW * 0.49),
            y: ceilingY - 0.35,
            z: bz,
            w: 0.16,
            h: 0.14,
            d: panelD,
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
          w: panelW + 0.2,
          h: 0.18,
          d: panelD + 0.2,
          material: mats.skylightMat,
          collide: false,
          raycast: false,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // Tilted translucent volumetric light shafts angling down from the skylight bays
    const skylightColor = new THREE.Color(biome.lightColor).lerp(new THREE.Color(0xffffff), 0.38);
    const shaftPositions = [
      [cx, cz],
      [bayX[0], bayZ[0]],
      [bayX[2], bayZ[0]],
      [bayX[0], bayZ[2]],
      [bayX[2], bayZ[2]],
    ];

    const shaftLen = ceilingHeight - 0.5;
    const shaftConeGeom = new THREE.CylinderGeometry(3.4, 7.6, shaftLen, 16, 1, true);
    this._disposableGeometries.add(shaftConeGeom);
    const shaftConeMat = this._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: skylightColor,
        alphaMap: mats.shaftAlphaTex,
        transparent: true,
        opacity: 0.038,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      })
    );

    if (addSpotlight) {
      const centerSpot = new THREE.SpotLight(skylightColor, 18.0, 38.0, Math.PI * 0.38, 0.75, 1.3);
      centerSpot.position.set(cx, ceilingY - 0.2, cz);
      centerSpot.target.position.set(cx - 1.2, baseY, cz - 1.0);
      this.envGroup.add(centerSpot);
      this.envGroup.add(centerSpot.target);
    }

    for (const [sx, sz] of shaftPositions) {
      const shaftMesh = new THREE.Mesh(shaftConeGeom, shaftConeMat);
      // Tilt volumetric shafts subtly along the directional sun angle
      shaftMesh.position.set(sx - 0.95, baseY + shaftLen * 0.5, sz - 0.85);
      shaftMesh.rotation.z = -0.11;
      shaftMesh.rotation.x = 0.095;
      shaftMesh.frustumCulled = false;
      shaftMesh.userData.noAO = true;
      shaftMesh.renderOrder = 2;
      this.envGroup.add(shaftMesh);
    }
  }

  /**
   * Builds a chamber's 4 perimeter walls with optional open doorway cutouts (`NORTH`, `SOUTH`, `EAST`, `WEST`)
   * and framed Open Blast-Door Archways so connected multi-room sectors walk seamlessly!
   */
  _buildPerimeterArchitecture(
    arenaW,
    wallHeight,
    mats,
    { cx = 0, baseY = 0, cz = 0, arenaD = null, openings = {} } = {}
  ) {
    const dSpan = arenaD || arenaW;
    const halfW = arenaW * 0.5;
    const halfD = dSpan * 0.5;
    const wallThick = 2.0;

    const wallDefs = [
      {
        side: 'NORTH',
        axis: 'X',
        fixedZ: cz - halfD - wallThick * 0.5,
        span: arenaW + wallThick * 2,
        centerAlong: cx,
        nx: 0,
        nz: 1,
        open: openings.NORTH || null,
      },
      {
        side: 'SOUTH',
        axis: 'X',
        fixedZ: cz + halfD + wallThick * 0.5,
        span: arenaW + wallThick * 2,
        centerAlong: cx,
        nx: 0,
        nz: -1,
        open: openings.SOUTH || null,
      },
      {
        side: 'WEST',
        axis: 'Z',
        fixedX: cx - halfW - wallThick * 0.5,
        span: dSpan,
        centerAlong: cz,
        nx: 1,
        nz: 0,
        open: openings.WEST || null,
      },
      {
        side: 'EAST',
        axis: 'Z',
        fixedX: cx + halfW + wallThick * 0.5,
        span: dSpan,
        centerAlong: cz,
        nx: -1,
        nz: 0,
        open: openings.EAST || null,
      },
    ];

    const addWallSpanSegment = (wd, segStart, segEnd, segBottomY, segTopY) => {
      const segLen = segEnd - segStart;
      const segH = segTopY - segBottomY;
      if (segLen <= 0.15 || segH <= 0.15) return;
      const segMid = (segStart + segEnd) * 0.5;
      const segY = segBottomY + segH * 0.5;
      const wx = wd.axis === 'X' ? segMid : wd.fixedX;
      const wz = wd.axis === 'X' ? wd.fixedZ : segMid;
      const ww = wd.axis === 'X' ? segLen : wallThick;
      const wdDepth = wd.axis === 'X' ? wallThick : segLen;

      this._addBox({
        x: wx,
        y: segY,
        z: wz,
        w: ww,
        h: segH,
        d: wdDepth,
        material: mats.perimeterWallMat,
      });

      // Lower glowing trim band on full-height wall sections
      if (segBottomY <= baseY + 0.1 && segLen > 2.2) {
        const bandX = wd.nx !== 0 ? wx + wd.nx * (wallThick * 0.5 + 0.06) : wx;
        const bandZ = wd.nz !== 0 ? wz + wd.nz * (wallThick * 0.5 + 0.06) : wz;
        this._addBox({
          x: bandX,
          y: baseY + 2.6,
          z: bandZ,
          w: wd.nx !== 0 ? 0.12 : Math.max(0.5, segLen - 0.4),
          h: 0.2,
          d: wd.nz !== 0 ? 0.12 : Math.max(0.5, segLen - 0.4),
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    };

    for (const wd of wallDefs) {
      const minA = wd.centerAlong - wd.span * 0.5;
      const maxA = wd.centerAlong + wd.span * 0.5;

      if (!wd.open) {
        addWallSpanSegment(wd, minA, maxA, baseY, baseY + wallHeight);
      } else {
        const doorCenter = wd.open.center;
        const doorHalf = wd.open.width * 0.5;
        const doorHeight = wd.open.height || 7.4;
        const doorBottom = wd.open.baseY !== undefined ? wd.open.baseY : baseY;
        const doorTop = Math.min(baseY + wallHeight - 0.8, doorBottom + doorHeight);

        addWallSpanSegment(wd, minA, doorCenter - doorHalf, baseY, baseY + wallHeight);
        addWallSpanSegment(wd, doorCenter + doorHalf, maxA, baseY, baseY + wallHeight);
        addWallSpanSegment(wd, doorCenter - doorHalf, doorCenter + doorHalf, doorTop, baseY + wallHeight);

        // Open Blast-Door Frame (retracted armored blast doors + glowing chevron frame)
        this._buildBlastDoorFrame({
          axis: wd.axis,
          x: wd.axis === 'X' ? doorCenter : wd.fixedX,
          y: doorBottom,
          z: wd.axis === 'X' ? wd.fixedZ : doorCenter,
          width: wd.open.width,
          height: doorTop - doorBottom,
          thickness: wallThick + 0.55,
          mats,
        });
      }

      // Stepped wall pilasters spaced evenly, skipping any doorway opening
      const innerSpan = wd.axis === 'X' ? arenaW : dSpan;
      const pilasterStep = 14.5;
      const count = Math.max(2, Math.floor((innerSpan - 8) / pilasterStep));
      for (let i = 0; i <= count; i++) {
        const offset = -innerSpan * 0.38 + (count > 0 ? (i / count) * (innerSpan * 0.76) : 0);
        const along = wd.centerAlong + offset;
        if (wd.open && Math.abs(along - wd.open.center) < wd.open.width * 0.5 + 2.4) {
          continue;
        }
        const px = wd.nx !== 0 ? wd.fixedX + wd.nx * 1.25 : along;
        const pz = wd.nz !== 0 ? wd.fixedZ + wd.nz * 1.25 : along;
        const pw = wd.nx !== 0 ? 0.85 : 1.7;
        const pd = wd.nz !== 0 ? 0.85 : 1.7;

        this._addBox({
          x: px,
          y: baseY + wallHeight * 0.5,
          z: pz,
          w: pw,
          h: wallHeight,
          d: pd,
          material: mats.slateMat,
        });

        this._addBox({
          x: px + wd.nx * 0.44,
          y: baseY + wallHeight * 0.52,
          z: pz + wd.nz * 0.44,
          w: wd.nx !== 0 ? 0.06 : 0.11,
          h: wallHeight - 2.6,
          d: wd.nz !== 0 ? 0.06 : 0.11,
          material: mats.conduitMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      // Upper decorative catwalk gallery at Y = baseY + 7.8 (above 7.4m blast-door lintels)
      const catY = baseY + Math.min(wallHeight - 2.6, 7.85);
      const catDepth = 2.1;
      const catX = wd.nx !== 0 ? wd.fixedX + wd.nx * (wallThick * 0.5 + catDepth * 0.5) : cx;
      const catZ = wd.nz !== 0 ? wd.fixedZ + wd.nz * (wallThick * 0.5 + catDepth * 0.5) : cz;
      const cw = wd.nx !== 0 ? catDepth : arenaW - 1.0;
      const cd = wd.nz !== 0 ? catDepth : dSpan - 1.0;

      this._addBox({
        x: catX,
        y: catY,
        z: catZ,
        w: cw,
        h: 0.36,
        d: cd,
        material: mats.platMat,
        collide: false,
        raycast: false,
      });

      const rx = wd.nx !== 0 ? catX + wd.nx * (catDepth * 0.46) : cx;
      const rz = wd.nz !== 0 ? catZ + wd.nz * (catDepth * 0.46) : cz;
      const rw = wd.nx !== 0 ? 0.12 : arenaW - 3.6;
      const rd = wd.nz !== 0 ? 0.12 : dSpan - 3.6;

      this._addBox({
        x: rx,
        y: catY + 0.88,
        z: rz,
        w: rw,
        h: 0.12,
        d: rd,
        material: mats.railingMat,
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

  /**
   * Chunky Open Blast-Door Frame with partially retracted heavy armored door leaves
   * and glowing status light strips framing inter-room corridor thresholds.
   */
  _buildBlastDoorFrame({ axis, x, y, z, width, height, thickness, mats }) {
    const halfSpan = width * 0.5;
    const jambW = 0.95;

    for (const side of [-1, 1]) {
      const jx = axis === 'X' ? x + side * (halfSpan - jambW * 0.5) : x;
      const jz = axis === 'X' ? z : z + side * (halfSpan - jambW * 0.5);
      const ww = axis === 'X' ? jambW : thickness;
      const wd = axis === 'X' ? thickness : jambW;

      // Armored door jamb + retracted blast-door leaf pocket
      this._addBox({
        x: jx,
        y: y + height * 0.5,
        z: jz,
        w: ww,
        h: height,
        d: wd,
        material: mats.slateMat,
      });

      // Glowing vertical clearance bar inside doorway
      const lx = axis === 'X' ? x + side * (halfSpan - jambW - 0.06) : x;
      const lz = axis === 'X' ? z : z + side * (halfSpan - jambW - 0.06);
      this._addBox({
        x: lx,
        y: y + height * 0.5,
        z: lz,
        w: axis === 'X' ? 0.1 : thickness * 0.72,
        h: height - 0.7,
        d: axis === 'X' ? thickness * 0.72 : 0.1,
        material: mats.conduitMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // Top blast-door header beam + neon status lintel
    this._addBox({
      x,
      y: y + height - 0.35,
      z,
      w: axis === 'X' ? width : thickness + 0.2,
      h: 0.7,
      d: axis === 'X' ? thickness + 0.2 : width,
      material: mats.slateMat,
      collide: false,
    });
    this._addBox({
      x,
      y: y + height - 0.74,
      z,
      w: axis === 'X' ? width - 1.6 : thickness * 0.84,
      h: 0.14,
      d: axis === 'X' ? thickness * 0.84 : width - 1.6,
      material: mats.trimShortMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }

  /**
   * Builds a walkable enclosed Cyber-Corridor linking two rooms (either North-South or East-West),
   * optionally bridging an elevation change (`startY -> endY`) via a smooth voxel ramp!
   */
  _buildCyberCorridor(cor, mats) {
    const { axis, x, z, w, d, startY, endY } = cor;
    const baseMinY = Math.min(startY, endY);
    const baseMaxY = Math.max(startY, endY);
    const ceilH = 7.5;
    const wallT = 1.4;

    // Solid corridor floor deck
    this._addBox({
      x,
      y: baseMinY - 0.5,
      z,
      w,
      h: 1.0,
      d,
      material: mats.floorMat,
      castShadow: false,
      receiveShadow: true,
    });

    // Optional inter-chamber elevation ramp inside the corridor
    const deltaY = endY - startY;
    if (Math.abs(deltaY) > 0.08 && axis === 'Z') {
      const rampLen = Math.min(d - 3.6, 8.4);
      const rampDirZ = deltaY > 0 ? -1 : 1; // startY is South (+Z), endY is North (-Z)
      const rampStartZ = deltaY > 0 ? z + rampLen * 0.5 : z - rampLen * 0.5;
      this._buildVoxelRamp({
        startX: x,
        startZ: rampStartZ,
        baseY: baseMinY,
        dirX: 0,
        dirZ: rampDirZ,
        width: w - 0.4,
        length: rampLen,
        height: Math.abs(deltaY),
        steps: 6,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
      });

      // Elevated landing slab from top of ramp to higher doorway
      const highHalfEnd = deltaY > 0 ? z - d * 0.5 : z + d * 0.5;
      const highRampEdge = deltaY > 0 ? z - rampLen * 0.5 : z + rampLen * 0.5;
      const landingD = Math.abs(highHalfEnd - highRampEdge);
      if (landingD > 0.15) {
        this._addBox({
          x,
          y: baseMinY + Math.abs(deltaY) * 0.5,
          z: (highHalfEnd + highRampEdge) * 0.5,
          w,
          h: Math.abs(deltaY),
          d: landingD,
          material: mats.platMat,
        });
      }
    }

    // Corridor side walls, glowing circuit rails & ribbed ceiling ribs
    const totalWallH = ceilH + (baseMaxY - baseMinY) + 1.0;
    if (axis === 'Z') {
      for (const side of [-1, 1]) {
        const wx = x + side * (w * 0.5 + wallT * 0.5);
        this._addBox({
          x: wx,
          y: baseMinY + totalWallH * 0.5 - 0.3,
          z,
          w: wallT,
          h: totalWallH,
          d: d + 0.4,
          material: mats.perimeterWallMat,
        });
        this._addBox({
          x: x + side * (w * 0.5 - 0.08),
          y: baseMaxY + 1.6,
          z,
          w: 0.12,
          h: 0.18,
          d: Math.max(1.0, d - 1.2),
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
      // Corridor ceiling slab + structural arch ribs
      this._addBox({
        x,
        y: baseMaxY + ceilH + 0.4,
        z,
        w: w + wallT * 2,
        h: 0.8,
        d,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
      const ribCount = Math.max(2, Math.floor(d / 5.2));
      for (let i = 1; i < ribCount; i++) {
        const rz = z - d * 0.5 + (i / ribCount) * d;
        this._addBox({
          x,
          y: baseMaxY + ceilH - 0.15,
          z: rz,
          w: w - 0.2,
          h: 0.45,
          d: 0.65,
          material: mats.slateMat,
          collide: false,
          raycast: false,
        });
      }
    } else {
      for (const side of [-1, 1]) {
        const wz = z + side * (d * 0.5 + wallT * 0.5);
        this._addBox({
          x,
          y: baseMinY + totalWallH * 0.5 - 0.3,
          z: wz,
          w: w + 0.4,
          h: totalWallH,
          d: wallT,
          material: mats.perimeterWallMat,
        });
        this._addBox({
          x,
          y: baseMaxY + 1.6,
          z: z + side * (d * 0.5 - 0.08),
          w: Math.max(1.0, w - 1.2),
          h: 0.18,
          d: 0.12,
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
      this._addBox({
        x,
        y: baseMaxY + ceilH + 0.4,
        z,
        w,
        h: 0.8,
        d: d + wallT * 2,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
    }
  }

  _createBiomeMaterials(biome) {
    const accentColor = new THREE.Color(biome.accentColor);
    const envMap = this._envTexture || null;

    // 1. Reflective metallic floor grates & catwalk grates (roughness ~0.3, metalness ~0.85)
    const floorTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 26, 26)
    );
    const floorMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: floorTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: floorTex.emissiveMap,
        bumpMap: floorTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: floorTex.roughnessMap,
        roughness: 0.32,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        envMap,
        envMapIntensity: 1.08,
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
        roughnessMap: platTex.roughnessMap,
        roughness: 0.29,
        emissiveIntensity: 0.72,
        metalness: 0.86,
        envMap,
        envMapIntensity: 1.18,
      })
    );

    // 2. Matte weathered dark charcoal/obsidian stone walls & pillars (roughness ~0.9, recessed mortar bevels)
    const perimeterWallTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 14, 3)
    );
    const perimeterWallMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: perimeterWallTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: perimeterWallTex.emissiveMap,
        bumpMap: perimeterWallTex.bumpMap,
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: perimeterWallTex.roughnessMap,
        roughness: 0.91,
        emissiveIntensity: 1.05, // sweet-spot wall emissiveIntensity
        metalness: 0.14,
        envMap,
        envMapIntensity: 0.28,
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
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: pillarTex.roughnessMap,
        roughness: 0.9,
        emissiveIntensity: 1.05, // sweet-spot pillar emissiveIntensity
        metalness: 0.15,
        envMap,
        envMapIntensity: 0.3,
      })
    );

    const obsidianTex = this._trackTexturePair(
      createObsidianStoneTextures(biome.wallColor, 2, 2)
    );
    const slateMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: obsidianTex.map,
        bumpMap: obsidianTex.bumpMap,
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: obsidianTex.roughnessMap,
        roughness: 0.9,
        metalness: 0.15,
        envMap,
        envMapIntensity: 0.28,
      })
    );

    // 3. Reflective metallic railings & floor/catwalk trims (roughness ~0.28, metalness ~0.85)
    const railingHex = `#${new THREE.Color('#42526d').lerp(new THREE.Color(biome.wallColor), 0.14).getHexString()}`;
    const railingTex = this._trackTexturePair(createBrushedAlloyTextures(railingHex, 1, 1));
    const railingMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: railingTex.map,
        bumpMap: railingTex.bumpMap,
        bumpScale: 0.026,
        roughnessMap: railingTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.86,
        envMap,
        envMapIntensity: 1.22,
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
        roughnessMap: trimLongTex.roughnessMap,
        roughness: 0.28,
        emissiveIntensity: 1.15,
        metalness: 0.85,
        envMap,
        envMapIntensity: 1.16,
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
        roughnessMap: trimShortTex.roughnessMap,
        roughness: 0.28,
        emissiveIntensity: 1.18,
        metalness: 0.85,
        envMap,
        envMapIntensity: 1.16,
      })
    );

    const conduitMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 1.25,
        roughness: 0.26,
        metalness: 0.18,
      })
    );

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
        bumpMap: skylightTex.bumpMap,
        bumpScale: 0.02,
        roughnessMap: skylightTex.roughnessMap,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.5,
      })
    );

    const shaftAlphaTex = createVolumetricShaftAlphaTexture();
    this._disposableTextures.add(shaftAlphaTex);

    return {
      accentColor,
      floorMat,
      platMat,
      perimeterWallMat,
      pillarMat,
      slateMat,
      railingMat,
      alloyMat: railingMat,
      trimLongMat,
      trimShortMat,
      conduitMat,
      neonPureMat,
      skylightMat,
      shaftAlphaTex,
    };
  }

  _applyBiomeAtmosphere(biome, isDungeon = false) {
    const fogPreset = BIOME_FOG_PALETTE[biome.id] || BIOME_FOG_PALETTE.DATA_VAULT;
    const fogColor = new THREE.Color(fogPreset.hex);
    const lightColor = new THREE.Color(biome.lightColor);

    this.scene.background = fogColor;
    // Dark desaturated biome-tinted FogExp2 separating foreground enemies from distant multi-room walls
    this.scene.fog = new THREE.FogExp2(fogColor, fogPreset.density);

    this.ambientLight.color.setHex(0x2f3c52).lerp(lightColor, 0.26);
    this.hemiLight.color.setHex(0x3a4c68).lerp(lightColor, 0.3);
    this.hemiLight.groundColor.setHex(0x0f131c);
    this.dirLight.color.setHex(0xdce8fa).lerp(lightColor, 0.3);
    this.fillDirLight.color.setHex(0x5a6e91).lerp(lightColor, 0.22);
    this.rimLight.color.setHex(0x8fc4ff).lerp(lightColor, 0.35);
    this.rimLight.intensity = isDungeon ? 1.05 : 0.8;

    this._configureBiomeMotes(biome, isDungeon);
  }

  /**
   * Updates the persistent pooled 250-particle GPU `THREE.Points` biome mote system for `biome`
   * (zero mid-run allocations or CPU particle loops).
   */
  _buildBiomeMotesSystem(biome) {
    this._configureBiomeMotes(biome, this.currentLayoutType === 'COMBAT');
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
    this.sectorBounds.set(
      new THREE.Vector3(-23, -2, -23),
      new THREE.Vector3(23, wallHeight + 2, 23)
    );
    this.walkableZones = [
      new THREE.Box3(new THREE.Vector3(-22.2, -2, -22.2), new THREE.Vector3(22.2, 12, 22.2)),
    ];
    this.entrySpawnPos.set(0, 0.05, 13.5);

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
    this._buildBiomeMotesSystem(biome, 180);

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

    this.dirLight.target.position.set(0, 0, 0);
    this.dirLight.position.copy(this._sunOffset);
    this._prewarmRoom();

    return biome;
  }

  /**
   * Builds a Multi-Room Connected Dungeon Sector for `depth` across our 4 biomes:
   *   - 2 to 4 interconnected ~1.6x expanded chambers linked by walkable cyber-corridors,
   *     elevation ramps, and open blast-door arch frames.
   *   - Optional side Shrine / Treasure Alcove housing the Overclock Pylon & Supply Cache.
   *   - High-density `THREE.InstancedMesh` architectural & biome scenery + animated ceiling turbines,
   *     pulsing containment rings, and destructible PYRO/CRYO hazard canisters.
   *   - Deterministic seeded layout (`getRoomDescriptor()`) so Host & Co-op Clients match 100%.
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

    const rawOptSeed =
      roomOptions && Number.isFinite(roomOptions.seed)
        ? roomOptions.seed
        : roomOptions && Number.isFinite(roomOptions.roomSeed)
          ? roomOptions.roomSeed
          : null;
    const resolvedSeed =
      rawOptSeed !== null ? rawOptSeed >>> 0 : ((Math.random() * 0x7fffffff) | 1) >>> 0;
    this.currentRoomSeed = resolvedSeed;
    const rng = createSeededRng(resolvedSeed);

    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlTemplate = params ? params.get('template') : null;
    const urlRooms = params ? parseInt(params.get('rooms') || '0', 10) : 0;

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
    this._lastRoomTemplate = chosenTemplate;

    this.clearEnvironment();
    this.arenaSize = 68;
    this.arenaHalfSize = 34;
    this._applyBiomeAtmosphere(biome, true);
    const mats = this._createBiomeMaterials(biome);
    this._activeMats = mats;

    const isBossRoom = cleanDepth % 5 === 0;
    const wallHeight = 12.0;

    // 1. Determine connected room count (2 to 4 chambers) deterministically from seed
    let roomCount;
    if (isBossRoom) {
      roomCount = 2; // Breach Vestibule -> Grand 74x74 Boss Citadel
    } else if (roomOptions && Number.isFinite(roomOptions.roomCount) && roomOptions.roomCount >= 2) {
      roomCount = Math.min(4, Math.max(2, roomOptions.roomCount));
    } else if (urlRooms >= 2 && urlRooms <= 4) {
      roomCount = urlRooms;
    } else if (cleanDepth === 1) {
      roomCount = rng() < 0.55 ? 2 : 3;
    } else if (cleanDepth <= 3) {
      roomCount = rng() < 0.4 ? 2 : 3;
    } else {
      const roll = rng();
      roomCount = roll < 0.2 ? 2 : roll < 0.68 ? 3 : 4;
    }

    this.currentRoomTemplateLabel = `${ROOM_TEMPLATE_LABELS[chosenTemplate] || chosenTemplate.replace('_', ' ')} · ${roomCount} CHAMBERS`;

    // 2. Plan connected room graph (Room 0 centered at X=0, Z=0; subsequent rooms chain northward -Z with dogleg X shifts)
    const rooms = [];
    const corridors = [];
    let prevTemplate = chosenTemplate;

    for (let i = 0; i < roomCount; i++) {
      const isFinal = i === roomCount - 1;
      let rw;
      let rd;
      if (isBossRoom) {
        rw = i === 0 ? 56 : 74;
        rd = i === 0 ? 48 : 74;
      } else {
        // ~1.6x expanded arena footprint (64-74m wide x 58-68m deep vs old 46x46)
        rw = Math.round(64 + rng() * 10);
        rd = Math.round(58 + rng() * 10);
      }

      let tpl = chosenTemplate;
      if (i > 0) {
        const pool = ROOM_TEMPLATES.filter((t) => t !== prevTemplate);
        tpl = pool[Math.floor(rng() * pool.length)] || chosenTemplate;
        prevTemplate = tpl;
      }

      let rx = 0;
      let ry = 0;
      let rz = 0;

      if (i > 0) {
        const prev = rooms[i - 1];
        const corLen = isBossRoom ? 16 : Math.round(14 + rng() * 4);
        const corW = isBossRoom ? 14 : 12.5;
        // Lateral dogleg offset while keeping corridor aligned inside both room faces
        const maxShift = Math.min(18, Math.min(prev.w, rw) * 0.5 - corW * 0.5 - 6);
        const shift = isBossRoom ? 0 : Math.round((rng() - 0.5) * 2 * maxShift);
        rx = THREE.MathUtils.clamp(prev.x + shift, -34, 34);
        const stepUp = !isBossRoom && rng() < 0.45 ? 1.2 : 0;
        ry = prev.y + stepUp;
        rz = prev.z - prev.d * 0.5 - corLen - rd * 0.5;

        // Shared doorway X lies within the overlap of prev room and current room
        const overlapMinX = Math.max(prev.x - prev.w * 0.5 + corW * 0.5 + 4, rx - rw * 0.5 + corW * 0.5 + 4);
        const overlapMaxX = Math.min(prev.x + prev.w * 0.5 - corW * 0.5 - 4, rx + rw * 0.5 - corW * 0.5 - 4);
        const doorX = Number(((overlapMinX + overlapMaxX) * 0.5).toFixed(2));
        const corZ = (prev.z - prev.d * 0.5 + (rz + rd * 0.5)) * 0.5;

        const corridor = {
          index: i - 1,
          axis: 'Z',
          x: doorX,
          z: corZ,
          w: corW,
          d: corLen + 0.4,
          startY: prev.y,
          endY: ry,
          fromRoom: i - 1,
          toRoom: i,
        };
        corridors.push(corridor);
        prev.openings.NORTH = { center: doorX, width: corW, height: 7.4, baseY: prev.y };
      }

      const room = {
        index: i,
        id: `ROOM_${i}`,
        template: tpl,
        templateLabel: ROOM_TEMPLATE_LABELS[tpl] || tpl,
        x: rx,
        y: ry,
        z: rz,
        w: rw,
        d: rd,
        wallHeight,
        isFinal,
        isBossChamber: isBossRoom && isFinal,
        openings: {},
        spawnNodes: [],
        bounds: null,
        triggerBox: null,
      };

      if (i > 0) {
        const inCor = corridors[corridors.length - 1];
        room.openings.SOUTH = { center: inCor.x, width: inCor.w, height: 7.4, baseY: ry };
      }
      rooms.push(room);
    }

    // 3. Optional Side Shrine / Treasure Alcove branching East or West off Room 0 or Room 1
    const forceOverclock = Boolean(params && params.get('overclock') === '1');
    const spawnOverclock =
      roomOptions && typeof roomOptions.hasOverclockPylon === 'boolean'
        ? roomOptions.hasOverclockPylon
        : !isBossRoom && (forceOverclock || rng() < 0.55);

    const spawnSideAlcove = !isBossRoom && (spawnOverclock || rng() < 0.78);
    let alcove = null;
    if (spawnSideAlcove) {
      const hostIdx = roomCount >= 3 && !forceOverclock && rng() < 0.5 ? 1 : 0;
      const hostRoom = rooms[hostIdx];
      const dirSide = rng() < 0.5 ? -1 : 1; // -1 = WEST, +1 = EAST
      const sideKey = dirSide < 0 ? 'WEST' : 'EAST';
      const oppKey = dirSide < 0 ? 'EAST' : 'WEST';
      const corLen = 10;
      const corD = 9.0;
      const aw = 24;
      const ad = 22;
      const doorZ = hostRoom.z + 2.5;
      const ax = hostRoom.x + dirSide * (hostRoom.w * 0.5 + corLen + aw * 0.5);
      const ay = hostRoom.y;

      hostRoom.openings[sideKey] = { center: doorZ, width: corD, height: 6.8, baseY: ay };

      const sideCor = {
        index: corridors.length,
        axis: 'X',
        x: hostRoom.x + dirSide * (hostRoom.w * 0.5 + corLen * 0.5),
        z: doorZ,
        w: corLen + 0.4,
        d: corD,
        startY: ay,
        endY: ay,
        fromRoom: hostIdx,
        toRoom: -1,
      };
      corridors.push(sideCor);

      alcove = {
        hostRoomIndex: hostIdx,
        side: sideKey,
        x: ax,
        y: ay,
        z: doorZ,
        w: aw,
        d: ad,
        wallHeight: 9.6,
        openings: {
          [oppKey]: { center: doorZ, width: corD, height: 6.8, baseY: ay },
        },
      };
    }

    this.rooms = rooms;
    this.corridors = corridors;
    this.alcoveRoom = alcove;
    this.finalRoom = rooms[rooms.length - 1];
    this.bossArenaCenter.set(this.finalRoom.x, this.finalRoom.y, this.finalRoom.z);

    // Entry player spawn near South entrance of Room 0
    const room0 = rooms[0];
    this.entrySpawnPos.set(room0.x, room0.y + 0.05, room0.z + room0.d * 0.5 - 8.5);

    // 4. Build Walkable Zones & Overall Sector Bounds
    this.walkableZones = [];
    const sectorBox = new THREE.Box3();
    let boxInit = false;
    const registerZone = (cx, cy, cz, zw, zd, zh = 14) => {
      const b = new THREE.Box3(
        new THREE.Vector3(cx - zw * 0.5, cy - 2, cz - zd * 0.5),
        new THREE.Vector3(cx + zw * 0.5, cy + zh, cz + zd * 0.5)
      );
      this.walkableZones.push(b);
      if (!boxInit) {
        sectorBox.copy(b);
        boxInit = true;
      } else {
        sectorBox.union(b);
      }
      return b;
    };

    // 5. Build Each Connected Chamber + Architectural Templates + Spawn Nodes
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      rm.bounds = registerZone(rm.x, rm.y, rm.z, rm.w - 1.2, rm.d - 1.2, rm.wallHeight + 3);

      // Room breach trigger volume starts inside the incoming south corridor threshold!
      const incomingCor = i > 0 ? corridors.find((c) => c.toRoom === i) : null;
      const triggerSouthZ = incomingCor ? incomingCor.z + 2.2 : rm.z + rm.d * 0.5;
      rm.triggerBox = new THREE.Box3(
        new THREE.Vector3(rm.x - rm.w * 0.5 - 2, rm.y - 2, rm.z - rm.d * 0.5 - 2),
        new THREE.Vector3(rm.x + rm.w * 0.5 + 2, rm.y + rm.wallHeight + 4, triggerSouthZ)
      );

      // Main floor deck
      this._addBox({
        x: rm.x,
        y: rm.y - 0.5,
        z: rm.z,
        w: rm.w,
        h: 1.0,
        d: rm.d,
        material: mats.floorMat,
        castShadow: false,
        receiveShadow: true,
      });

      this._buildPerimeterArchitecture(rm.w, rm.wallHeight, mats, {
        cx: rm.x,
        baseY: rm.y,
        cz: rm.z,
        arenaD: rm.d,
        openings: rm.openings,
      });

      this._buildCofferedSkylightCeiling(rm.w, rm.wallHeight, mats, biome, {
        cx: rm.x,
        baseY: rm.y,
        cz: rm.z,
        roomD: rm.d,
        addSpotlight: rm.isFinal,
      });

      // Final chamber houses the elevated North Citadel Mezzanine (for Cyber-Forge & Exit Rift Portals)
      if (rm.isFinal) {
        const northPlatH = 2.4;
        const mezZ = rm.z - rm.d * 0.5 + 6.8;
        this._addBox({
          x: rm.x,
          y: rm.y + northPlatH * 0.5,
          z: mezZ,
          w: 22.0,
          h: northPlatH,
          d: 10.6,
          material: mats.platMat,
        });
        this._addBox({
          x: rm.x,
          y: rm.y + northPlatH - 0.16,
          z: mezZ + 5.34,
          w: 22.2,
          h: 0.24,
          d: 0.14,
          material: mats.trimShortMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      const templateCandidates = this._buildExpandedRoomTemplate(rm, mats, biome, rng);

      if (biome.id === 'SLAG_FOUNDRY') {
        this._buildSlagFoundryLavaStrips(rm, mats);
      } else if (biome.id === 'REACTOR_CORE' && rm.isFinal) {
        const suspendReactor = rm.isBossChamber || rm.template !== 'CENTRAL_CORE';
        this._buildCentralReactorPillar(rm, mats, suspendReactor);
      }

      this._populateRoomSpawnNodes(rm, templateCandidates);
    }

    // 6. Build Cyber-Corridors & Optional Side Shrine / Treasure Alcove
    for (const cor of corridors) {
      registerZone(cor.x, Math.min(cor.startY, cor.endY), cor.z, cor.w - 0.4, cor.d + 1.6, 10);
      this._buildCyberCorridor(cor, mats);
    }

    if (alcove) {
      registerZone(alcove.x, alcove.y, alcove.z, alcove.w - 1.0, alcove.d - 1.0, 11);
      this._addBox({
        x: alcove.x,
        y: alcove.y - 0.5,
        z: alcove.z,
        w: alcove.w,
        h: 1.0,
        d: alcove.d,
        material: mats.floorMat,
        castShadow: false,
        receiveShadow: true,
      });
      this._buildPerimeterArchitecture(alcove.w, alcove.wallHeight, mats, {
        cx: alcove.x,
        baseY: alcove.y,
        cz: alcove.z,
        arenaD: alcove.d,
        openings: alcove.openings,
      });
      this._buildCofferedSkylightCeiling(alcove.w, alcove.wallHeight, mats, biome, {
        cx: alcove.x,
        baseY: alcove.y,
        cz: alcove.z,
        roomD: alcove.d,
        addSpotlight: false,
      });

      // Shrine / Treasure Alcove contents: Optional Overclock Pylon + Breacher Supply Cache Pedestal
      const backDir = alcove.side === 'WEST' ? -1 : 1;
      if (spawnOverclock) {
        const ox = forceOverclock ? room0.x + 5.2 : alcove.x + backDir * 3.8;
        const oy = forceOverclock ? room0.y : alcove.y;
        const oz = forceOverclock ? room0.z + room0.d * 0.5 - 14.5 : alcove.z - 3.2;
        this._buildOverclockPylon(mats, ox, oy, oz);
      }
      this._buildSupplyCacheShrine(
        mats,
        alcove.x + backDir * 4.4,
        alcove.y,
        spawnOverclock ? alcove.z + 4.2 : alcove.z
      );
    } else if (!isBossRoom && spawnOverclock) {
      this._buildOverclockPylon(
        mats,
        room0.x + 5.2,
        room0.y,
        room0.z + room0.d * 0.5 - 14.5
      );
    }

    this.sectorBounds.copy(sectorBox);

    // 7. High-Density `THREE.InstancedMesh` Scenery, Animated Props & Destructible Hazard Canisters
    this._populateSectorInstancedScenery(biome, mats, rng);
    this._populateDestructibleHazardCanisters(cleanDepth, rng);
    this._buildBiomeMotesSystem(biome, 260);

    // 8. Pre-Allocated Colored PointLight Pools across Connected Rooms (frozen mid-combat light count!)
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      const plCenter = new THREE.PointLight(mats.accentColor, 7.6, 36, 1.4);
      plCenter.position.set(rm.x, rm.y + 6.4, rm.z);
      this.envGroup.add(plCenter);
      this._pointLights.push({ light: plCenter, baseIntensity: 7.6 });

      if (rm.isFinal) {
        const mezZ = rm.z - rm.d * 0.5 + 6.8;
        const plMez = new THREE.PointLight(mats.accentColor, 6.6, 26, 1.45);
        plMez.position.set(rm.x, rm.y + 5.8, mezZ);
        this.envGroup.add(plMez);
        this._pointLights.push({ light: plMez, baseIntensity: 6.6 });
      }
    }
    if (alcove) {
      const plAlc = new THREE.PointLight(new THREE.Color('#ffb800'), 5.8, 22, 1.45);
      plAlc.position.set(alcove.x, alcove.y + 4.8, alcove.z);
      this.envGroup.add(plAlc);
      this._pointLights.push({ light: plAlc, baseIntensity: 5.8 });
    }

    // 9. Pre-allocated Room-Clear Lights + Hidden Forge/Exit Portals in the FINAL Chamber
    this._allocateRoomClearLights();
    this._prepareRoomClearSet(cleanDepth);

    this.dirLight.target.position.set(this.entrySpawnPos.x, this.entrySpawnPos.y, this.entrySpawnPos.z - 12);
    this.dirLight.position.copy(this.dirLight.target.position).add(this._sunOffset);

    this._prewarmRoom();

    return biome;
  }

  _allocateRoomClearLights() {
    const make = () => {
      const pl = new THREE.PointLight(0xffffff, 0, 15, 1.45);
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
   * Returns a deterministic descriptor of the active multi-room dungeon sector so a Co-op Host
   * can broadcast `LAUNCH_RUN` and all peers generate identical rooms, corridors, props & canisters.
   */
  getRoomDescriptor() {
    const resolvedSeed = this.currentRoomSeed || 1337;
    return {
      depth: this.currentDepth,
      biomeKey: this.currentBiomeKey,
      template: this.currentRoomTemplate,
      roomCount: this.rooms.length || 1,
      seed: resolvedSeed,
      roomSeed: resolvedSeed,
      hasOverclockPylon: Boolean(this.hasOverclockPylon),
      difficulty: this.difficultyTier || 'STANDARD',
    };
  }

  _addCoverBlock(x, baseY, z, w, h, d, mats) {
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
   * Builds ~1.6x expanded procedural chamber interiors for any of the 5 architectural templates,
   * adding multi-tier catwalks (`Y+2.4m`), elevated sniper overwatch ledges (`Y+3.8m`),
   * flanking lanes, and ramps while keeping doorway approaches clear.
   */
  _buildExpandedRoomTemplate(rm, mats, biome, rng = Math.random) {
    const candidates = [];
    const { x: cx, y: by, z: cz, w: rw, d: rd, wallHeight, template, isFinal, isBossChamber } = rm;
    const scaleX = rw / 46;
    const scaleZ = rd / 46;
    const catH = 2.4;
    const sniperH = 3.8;
    const jit = (amt = 0.8) => (rng() - 0.5) * 2 * amt;

    const hasNorthDoor = Boolean(rm.openings.NORTH);
    const mezZ = cz - rd * 0.5 + 6.8;

    // North Citadel Mezzanine staircases (only in final chamber; intermediate chambers keep north blast-door clear!)
    if (isFinal) {
      candidates.push(
        { x: cx - 7.2, y: by + catH, z: mezZ + 1.5, zone: 'LEDGE' },
        { x: cx + 7.2, y: by + catH, z: mezZ + 1.5, zone: 'LEDGE' },
        { x: cx, y: by + catH, z: mezZ - 1.8, zone: 'LEDGE' }
      );
      if (template !== 'PILLAR_LABYRINTH' && template !== 'TIERED_FORTRESS') {
        this._buildVoxelRamp({
          startX: cx,
          startZ: mezZ + 5.3 + 5.8,
          baseY: by,
          dirX: 0,
          dirZ: -1,
          width: 5.0,
          length: 5.8,
          height: catH,
          steps: 8,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });
      }
    }

    // Elevated Sniper Overwatch Ledges (Y + 3.8m) in outer corners with connecting ramps from Y+2.4 or floor
    if (!isBossChamber && rw >= 60) {
      for (const side of [-1, 1]) {
        const blockedBySideDoor =
          (side < 0 && rm.openings.WEST) || (side > 0 && rm.openings.EAST);
        if (blockedBySideDoor) continue;

        const sx = cx + side * (rw * 0.5 - 5.2);
        const sz = cz - rd * 0.22;
        this._addBox({
          x: sx,
          y: by + sniperH * 0.5,
          z: sz,
          w: 7.4,
          h: sniperH,
          d: 9.6,
          material: mats.platMat,
        });
        this._addBox({
          x: sx - side * 3.72,
          y: by + sniperH - 0.14,
          z: sz,
          w: 0.14,
          h: 0.22,
          d: 9.6,
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        // Sniper parapet cover with firing embrasure
        this._addCoverBlock(sx - side * 3.1, by + sniperH, sz - 2.4, 0.7, 0.95, 2.4, mats);
        this._addCoverBlock(sx - side * 3.1, by + sniperH, sz + 2.4, 0.7, 0.95, 2.4, mats);

        this._buildVoxelRamp({
          startX: sx,
          startZ: sz + 4.8 + 8.4,
          baseY: by,
          dirX: 0,
          dirZ: -1,
          width: 3.6,
          length: 8.4,
          height: sniperH,
          steps: 11,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });

        candidates.push(
          { x: sx, y: by + sniperH, z: sz, zone: 'LEDGE' },
          { x: sx, y: by + sniperH, z: sz - 2.6, zone: 'LEDGE' }
        );
      }
    }

    if (template === 'TWIN_CATWALKS') {
      for (const side of [-1, 1]) {
        const catX = cx + side * (12.8 * scaleX);
        const catLen = rd * 0.52;
        const catZ = cz - 1.5;
        this._addBox({
          x: catX,
          y: by + catH * 0.5,
          z: catZ,
          w: 5.6,
          h: catH,
          d: catLen,
          material: mats.platMat,
        });
        this._addBox({
          x: catX - side * 2.82,
          y: by + catH - 0.14,
          z: catZ,
          w: 0.14,
          h: 0.22,
          d: catLen,
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });

        this._buildVoxelRamp({
          startX: catX,
          startZ: catZ + catLen * 0.5 + 5.8,
          baseY: by,
          dirX: 0,
          dirZ: -1,
          width: 4.0,
          length: 5.8,
          height: catH,
          steps: 8,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });
        if (!isFinal) {
          this._buildVoxelRamp({
            startX: catX,
            startZ: catZ - catLen * 0.5 - 5.8,
            baseY: by,
            dirX: 0,
            dirZ: 1,
            width: 4.0,
            length: 5.8,
            height: catH,
            steps: 8,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
        }

        this._buildSteppedPillar(catX, cz - 9.5 * scaleZ, wallHeight, mats, by);
        this._buildSteppedPillar(catX, cz + 5.0 * scaleZ, wallHeight, mats, by);
        this._addCoverBlock(catX - side * 2.0, by + catH, cz + jit(2.5), 0.75, 1.0, 2.8, mats);

        candidates.push(
          { x: catX, y: by + catH, z: cz - 6.5 * scaleZ, zone: 'LEDGE' },
          { x: catX, y: by + catH, z: cz + 1.5 * scaleZ, zone: 'LEDGE' },
          { x: cx + side * (rw * 0.38), y: by, z: cz - 10.5 * scaleZ, zone: 'FLANK' },
          { x: cx + side * (rw * 0.38), y: by, z: cz + 2.5 * scaleZ, zone: 'FLANK' }
        );
      }

      if (!isBossChamber) {
        for (const cv of [
          { x: cx - 5.2, z: cz + 4.5, w: 3.4, h: 1.2, d: 1.1 },
          { x: cx + 5.2, z: cz - 2.4, w: 3.4, h: 1.2, d: 1.1 },
          { x: cx - 4.8, z: cz - 9.2, w: 3.2, h: 1.2, d: 1.1 },
          { x: cx + 4.8, z: cz + 10.2, w: 3.2, h: 1.2, d: 1.1 },
        ]) {
          this._addCoverBlock(cv.x + jit(0.6), by, cv.z + jit(0.6), cv.w, cv.h, cv.d, mats);
        }
      }

      candidates.push(
        { x: cx - 5.5, y: by, z: cz - 11.0, zone: 'GROUND' },
        { x: cx + 5.5, y: by, z: cz - 11.0, zone: 'GROUND' },
        { x: cx - 5.2, y: by, z: cz, zone: 'GROUND' },
        { x: cx + 5.2, y: by, z: cz, zone: 'GROUND' },
        { x: cx, y: by, z: cz + 5.5, zone: 'GROUND' }
      );
      return candidates;
    }

    if (template === 'PILLAR_LABYRINTH') {
      if (isFinal) {
        for (const side of [-1, 1]) {
          this._buildVoxelRamp({
            startX: cx + side * 6.5,
            startZ: mezZ + 5.3 + 5.6,
            baseY: by,
            dirX: 0,
            dirZ: -1,
            width: 3.8,
            length: 5.6,
            height: catH,
            steps: 8,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
        }
      }

      const innerX = (isBossChamber ? 11.5 : 8.2) * scaleX;
      const outerX = 17.5 * scaleX;
      const pillarSlots = [
        { x: cx - innerX, z: cz - 9.5 * scaleZ },
        { x: cx + innerX, z: cz - 9.5 * scaleZ },
        { x: cx - innerX, z: cz + 4.2 * scaleZ },
        { x: cx + innerX, z: cz + 4.2 * scaleZ },
        { x: cx - outerX, z: cz - 3.5 * scaleZ },
        { x: cx + outerX, z: cz - 3.5 * scaleZ },
        { x: cx - outerX, z: cz + 9.2 * scaleZ },
        { x: cx + outerX, z: cz + 9.2 * scaleZ },
      ];
      const omitIdx = Math.floor(rng() * 4) + 4;
      pillarSlots.forEach((slot, idx) => {
        if (idx === omitIdx) return;
        this._buildSteppedPillar(slot.x + jit(0.5), slot.z + jit(0.5), wallHeight, mats, by);
      });

      if (!isBossChamber) {
        const towerH = 1.65;
        this._addBox({
          x: cx,
          y: by + towerH * 0.5,
          z: cz - 1.5,
          w: 7.4,
          h: towerH,
          d: 6.8,
          material: mats.platMat,
        });
        for (const side of [-1, 1]) {
          this._buildVoxelRamp({
            startX: cx + side * 7.9,
            startZ: cz - 1.5,
            baseY: by,
            dirX: -side,
            dirZ: 0,
            width: 3.4,
            length: 4.2,
            height: towerH,
            steps: 6,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
        }
        candidates.push(
          { x: cx - 1.8, y: by + towerH, z: cz - 1.5, zone: 'LEDGE' },
          { x: cx + 1.8, y: by + towerH, z: cz - 1.5, zone: 'LEDGE' }
        );
      }

      for (const bk of [
        { x: cx - 12.6 * scaleX, z: cz - 1.5 },
        { x: cx + 12.6 * scaleX, z: cz - 1.5 },
        { x: cx - 11.8 * scaleX, z: cz + 9.5 * scaleZ },
        { x: cx + 11.8 * scaleX, z: cz + 9.5 * scaleZ },
      ]) {
        this._addCoverBlock(bk.x + jit(0.6), by, bk.z + jit(0.6), 3.2, 1.2, 1.0, mats);
      }

      candidates.push(
        { x: cx, y: by, z: cz - 11.5 * scaleZ, zone: 'GROUND' },
        { x: cx - 12.5 * scaleX, y: by, z: cz - 9.5 * scaleZ, zone: 'FLANK' },
        { x: cx + 12.5 * scaleX, y: by, z: cz - 9.5 * scaleZ, zone: 'FLANK' },
        { x: cx - 18.0 * scaleX, y: by, z: cz + 2.0, zone: 'FLANK' },
        { x: cx + 18.0 * scaleX, y: by, z: cz + 2.0, zone: 'FLANK' },
        { x: cx - 5.5, y: by, z: cz + 6.5 * scaleZ, zone: 'GROUND' },
        { x: cx + 5.5, y: by, z: cz + 6.5 * scaleZ, zone: 'GROUND' }
      );
      return candidates;
    }

    if (template === 'SUNKEN_ARENA') {
      for (const side of [-1, 1]) {
        if ((side < 0 && rm.openings.WEST) || (side > 0 && rm.openings.EAST)) continue;
        const gx = cx + side * (rw * 0.5 - 5.4);
        const gLen = rd * 0.56;
        this._addBox({
          x: gx,
          y: by + catH * 0.5,
          z: cz - 1.0,
          w: 7.4,
          h: catH,
          d: gLen,
          material: mats.platMat,
        });
        this._addBox({
          x: gx - side * 3.72,
          y: by + catH - 0.14,
          z: cz - 1.0,
          w: 0.14,
          h: 0.22,
          d: gLen,
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        this._buildVoxelRamp({
          startX: gx,
          startZ: cz - 1.0 + gLen * 0.5 + 5.6,
          baseY: by,
          dirX: 0,
          dirZ: -1,
          width: 4.2,
          length: 5.6,
          height: catH,
          steps: 8,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });
        this._buildVoxelRamp({
          startX: gx - side * (3.7 + 4.8),
          startZ: cz - 7.5,
          baseY: by,
          dirX: side,
          dirZ: 0,
          width: 3.6,
          length: 4.8,
          height: catH,
          steps: 8,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });

        this._addCoverBlock(gx - side * 2.8, by + catH, cz + jit(3.0), 0.75, 1.0, 3.0, mats);

        candidates.push(
          { x: gx, y: by + catH, z: cz - 8.5, zone: 'LEDGE' },
          { x: gx, y: by + catH, z: cz + 3.5, zone: 'LEDGE' }
        );
      }

      for (const [px, pz] of [
        [cx - 11.2 * scaleX, cz - 6.0 * scaleZ],
        [cx + 11.2 * scaleX, cz - 6.0 * scaleZ],
        [cx - 11.2 * scaleX, cz + 6.8 * scaleZ],
        [cx + 11.2 * scaleX, cz + 6.8 * scaleZ],
      ]) {
        this._buildSteppedPillar(px, pz, wallHeight, mats, by);
      }

      if (!isBossChamber) {
        this._addCoverBlock(cx - 5.6 + jit(0.6), by, cz + 2.4, 3.4, 1.2, 1.1, mats);
        this._addCoverBlock(cx + 5.6 + jit(0.6), by, cz + 2.4, 3.4, 1.2, 1.1, mats);
        this._addCoverBlock(cx + jit(2.0), by, cz - 5.5, 3.4, 1.2, 1.1, mats);
      }

      candidates.push(
        { x: cx - 6.5, y: by, z: cz - 10.5, zone: 'GROUND' },
        { x: cx + 6.5, y: by, z: cz - 10.5, zone: 'GROUND' },
        { x: cx - 7.2, y: by, z: cz, zone: 'GROUND' },
        { x: cx + 7.2, y: by, z: cz, zone: 'GROUND' },
        { x: cx, y: by, z: cz + 6.5, zone: 'GROUND' }
      );
      return candidates;
    }

    if (template === 'TIERED_FORTRESS') {
      const midH = 1.3;
      if (!isBossChamber && !hasNorthDoor) {
        const fortZ = cz - 3.5 * scaleZ;
        const fortW = 28.0 * scaleX;
        const fortD = 10.5 * scaleZ;
        this._addBox({
          x: cx,
          y: by + midH * 0.5,
          z: fortZ,
          w: fortW,
          h: midH,
          d: fortD,
          material: mats.platMat,
        });
        this._addBox({
          x: cx,
          y: by + midH - 0.12,
          z: fortZ + fortD * 0.5 + 0.04,
          w: fortW,
          h: 0.18,
          d: 0.12,
          material: mats.trimLongMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });

        for (const rx of [cx - 9.2 * scaleX, cx, cx + 9.2 * scaleX]) {
          this._buildVoxelRamp({
            startX: rx,
            startZ: fortZ + fortD * 0.5 + 3.8,
            baseY: by,
            dirX: 0,
            dirZ: -1,
            width: 3.8,
            length: 3.8,
            height: midH,
            steps: 5,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
        }

        if (isFinal) {
          for (const side of [-1, 1]) {
            const topGap = Math.max(3.6, fortZ - fortD * 0.5 - (mezZ + 5.3));
            this._buildVoxelRamp({
              startX: cx + side * 6.2,
              startZ: fortZ - fortD * 0.5,
              baseY: by + midH,
              dirX: 0,
              dirZ: -1,
              width: 3.8,
              length: topGap,
              height: catH - midH,
              steps: 5,
              stepMaterial: mats.platMat,
              trimMaterial: mats.trimShortMat,
            });
          }
        }

        this._addCoverBlock(cx - 5.2, by + midH, fortZ + 2.2, 3.0, 1.1, 0.95, mats);
        this._addCoverBlock(cx + 5.2, by + midH, fortZ + 2.2, 3.0, 1.1, 0.95, mats);
        candidates.push(
          { x: cx - 9.5 * scaleX, y: by + midH, z: fortZ, zone: 'LEDGE' },
          { x: cx, y: by + midH, z: fortZ, zone: 'LEDGE' },
          { x: cx + 9.5 * scaleX, y: by + midH, z: fortZ, zone: 'LEDGE' }
        );
      } else {
        for (const side of [-1, 1]) {
          const bx = cx + side * (14.5 * scaleX);
          this._addBox({
            x: bx,
            y: by + midH * 0.5,
            z: cz - 3.5,
            w: 9.2,
            h: midH,
            d: 11.6,
            material: mats.platMat,
          });
          this._buildVoxelRamp({
            startX: bx,
            startZ: cz - 3.5 + 5.8 + 4.0,
            baseY: by,
            dirX: 0,
            dirZ: -1,
            width: 3.8,
            length: 4.0,
            height: midH,
            steps: 5,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
          candidates.push({ x: bx, y: by + midH, z: cz - 3.5, zone: 'LEDGE' });
        }
        if (isFinal) {
          this._buildVoxelRamp({
            startX: cx,
            startZ: mezZ + 5.3 + 5.6,
            baseY: by,
            dirX: 0,
            dirZ: -1,
            width: 4.8,
            length: 5.6,
            height: catH,
            steps: 8,
            stepMaterial: mats.platMat,
            trimMaterial: mats.trimShortMat,
          });
        }
      }

      for (const [px, pz] of [
        [cx - 15.2 * scaleX, cz - 11.5 * scaleZ],
        [cx + 15.2 * scaleX, cz - 11.5 * scaleZ],
        [cx - 15.2 * scaleX, cz + 6.5 * scaleZ],
        [cx + 15.2 * scaleX, cz + 6.5 * scaleZ],
      ]) {
        this._buildSteppedPillar(px, pz, wallHeight, mats, by);
      }

      this._addCoverBlock(cx - 6.8, by, cz + 9.2 * scaleZ, 3.2, 1.2, 1.0, mats);
      this._addCoverBlock(cx + 6.8, by, cz + 9.2 * scaleZ, 3.2, 1.2, 1.0, mats);

      candidates.push(
        { x: cx - 18.5 * scaleX, y: by, z: cz - 10.5, zone: 'FLANK' },
        { x: cx + 18.5 * scaleX, y: by, z: cz - 10.5, zone: 'FLANK' },
        { x: cx - 18.5 * scaleX, y: by, z: cz + 4.5, zone: 'FLANK' },
        { x: cx + 18.5 * scaleX, y: by, z: cz + 4.5, zone: 'FLANK' },
        { x: cx, y: by, z: cz + 6.5, zone: 'GROUND' }
      );
      return candidates;
    }

    // Default Template: CENTRAL_CORE (expanded ~1.6x)
    for (const [px, pz] of [
      [cx - 11.8 * scaleX, cz - 9.2 * scaleZ],
      [cx + 11.8 * scaleX, cz - 9.2 * scaleZ],
      [cx - 11.8 * scaleX, cz + 8.8 * scaleZ],
      [cx + 11.8 * scaleX, cz + 8.8 * scaleZ],
    ]) {
      this._buildSteppedPillar(px + jit(0.4), pz + jit(0.4), wallHeight, mats, by);
    }

    const sidePlatH = 1.9;
    for (const side of [-1, 1]) {
      if ((side < 0 && rm.openings.WEST) || (side > 0 && rm.openings.EAST)) continue;
      const px = cx + side * (rw * 0.5 - 6.4);
      const pz = cz + 4.5 * scaleZ;
      this._addBox({
        x: px,
        y: by + sidePlatH * 0.5,
        z: pz,
        w: 7.4,
        h: sidePlatH,
        d: 14.0,
        material: mats.platMat,
      });
      this._buildVoxelRamp({
        startX: px,
        startZ: pz + 7.0 + 5.4,
        baseY: by,
        dirX: 0,
        dirZ: -1,
        width: 3.8,
        length: 5.4,
        height: sidePlatH,
        steps: 7,
        stepMaterial: mats.platMat,
        trimMaterial: mats.trimShortMat,
      });
      candidates.push(
        { x: px, y: by + sidePlatH, z: pz - 3.0, zone: 'LEDGE' },
        { x: px, y: by + sidePlatH, z: pz + 3.0, zone: 'LEDGE' }
      );
    }

    if (!isBossChamber && !(biome.id === 'REACTOR_CORE' && isFinal)) {
      const daisH = 0.8;
      this._addBox({
        x: cx,
        y: by + daisH * 0.5,
        z: cz - 1.0,
        w: 8.6,
        h: daisH,
        d: 8.6,
        material: mats.platMat,
      });
      for (const [dx, dz] of [
        [0, 1],
        [0, -1],
        [-1, 0],
        [1, 0],
      ]) {
        this._buildVoxelRamp({
          startX: cx + dx * 6.3,
          startZ: cz - 1.0 + dz * 6.3,
          baseY: by,
          dirX: -dx,
          dirZ: -dz,
          width: 3.2,
          length: 2.0,
          height: daisH,
          steps: 3,
          stepMaterial: mats.platMat,
          trimMaterial: mats.trimShortMat,
        });
      }
      candidates.push(
        { x: cx - 2.0, y: by + daisH, z: cz - 1.0, zone: 'LEDGE' },
        { x: cx + 2.0, y: by + daisH, z: cz - 1.0, zone: 'LEDGE' }
      );
    }

    if (!isBossChamber) {
      for (const cv of [
        { x: cx - 6.8 * scaleX, z: cz + 6.2 * scaleZ, w: 3.6, h: 1.2, d: 1.1 },
        { x: cx + 6.8 * scaleX, z: cz + 6.2 * scaleZ, w: 3.6, h: 1.2, d: 1.1 },
        { x: cx - 6.8 * scaleX, z: cz - 6.2 * scaleZ, w: 3.2, h: 1.2, d: 1.05 },
        { x: cx + 6.8 * scaleX, z: cz - 6.2 * scaleZ, w: 3.2, h: 1.2, d: 1.05 },
      ]) {
        this._addCoverBlock(cv.x + jit(0.5), by, cv.z + jit(0.5), cv.w, cv.h, cv.d, mats);
      }
    }

    candidates.push(
      { x: cx - 6.5, y: by, z: cz - 12.0 * scaleZ, zone: 'GROUND' },
      { x: cx + 6.5, y: by, z: cz - 12.0 * scaleZ, zone: 'GROUND' },
      { x: cx - 12.0 * scaleX, y: by, z: cz, zone: 'GROUND' },
      { x: cx + 12.0 * scaleX, y: by, z: cz, zone: 'GROUND' },
      { x: cx - 15.5 * scaleX, y: by, z: cz + 11.5 * scaleZ, zone: 'FLANK' },
      { x: cx + 15.5 * scaleX, y: by, z: cz + 11.5 * scaleZ, zone: 'FLANK' },
      { x: cx, y: by, z: cz + 8.0 * scaleZ, zone: 'GROUND' }
    );
    return candidates;
  }

  /**
   * Validates 18–26 dynamic `spawnNodes` per chamber against `this.colliders` and `this.hazardZones`,
   * tagging each node with `roomIndex` and registering into `this.spawnNodes`.
   */
  _populateRoomSpawnNodes(rm, templateCandidates = []) {
    rm.spawnNodes = [];
    const { x: cx, y: by, z: cz, w: rw, d: rd } = rm;
    const halfW = rw * 0.5 - 4.5;
    const halfD = rd * 0.5 - 4.5;

    const supplementGrid = [];
    for (const fx of [-0.74, -0.48, -0.22, 0, 0.22, 0.48, 0.74]) {
      for (const fz of [-0.68, -0.4, -0.12, 0.16, 0.44, 0.68]) {
        const gx = cx + fx * halfW;
        const gz = cz + fz * halfD;
        const zone = Math.abs(fx) >= 0.46 ? 'FLANK' : 'GROUND';
        supplementGrid.push({ x: gx, y: by, z: gz, zone });
      }
    }

    const allCandidates = [...templateCandidates, ...supplementGrid];
    const probeBox = new THREE.Box3();
    const pad = 0.92;
    const hCheck = 2.35;

    for (const cand of allCandidates) {
      if (rm.spawnNodes.length >= 26) break;
      if (Math.abs(cand.x - cx) > halfW || Math.abs(cand.z - cz) > halfD) continue;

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

      if (cand.y > by + 0.08) {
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

      for (let i = 0; i < this.hazardZones.length; i++) {
        if (probeBox.intersectsBox(this.hazardZones[i].box)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      let tooClose = false;
      for (let i = 0; i < rm.spawnNodes.length; i++) {
        const prev = rm.spawnNodes[i].pos;
        const dx = cand.x - prev.x;
        const dz = cand.z - prev.z;
        if (dx * dx + dz * dz < 2.9 * 2.9 && Math.abs(cand.y - prev.y) < 0.9) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const relX = cand.x - cx;
      const side = relX < -4.0 ? 'LEFT' : relX > 4.0 ? 'RIGHT' : 'CENTER';
      const zone =
        cand.y > by + 0.4
          ? 'LEDGE'
          : cand.zone || (Math.abs(relX) > rw * 0.26 ? 'FLANK' : 'GROUND');

      const node = {
        pos: new THREE.Vector3(cand.x, cand.y, cand.z),
        zone,
        side,
        roomIndex: rm.index,
      };
      rm.spawnNodes.push(node);
      this.spawnNodes.push(node);
    }
  }

  /**
   * Populates high-density static & animated environmental storytelling scenery across all
   * chambers, corridors, and side alcoves via batched `THREE.InstancedMesh` draw calls!
   */
  _populateSectorInstancedScenery(biome, mats, rng) {
    const geoms = getSceneryBatchGeometries();
    const batches = {};
    for (const key of Object.keys(geoms)) {
      batches[key] = [];
    }

    const dummy = new THREE.Object3D();
    const makeMatrix = (x, y, z, ry = 0, scale = 1, rx = 0, rz = 0) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, ry, rz);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    };

    const isClearAt = (x, minY, z, halfW, halfD, height = 2.4) => {
      const box = new THREE.Box3(
        new THREE.Vector3(x - halfW, minY + 0.06, z - halfD),
        new THREE.Vector3(x + halfW, minY + height, z + halfD)
      );
      for (let i = 0; i < this.colliders.length; i++) {
        if (box.intersectsBox(this.colliders[i])) return false;
      }
      for (let i = 0; i < this.hazardZones.length; i++) {
        if (box.intersectsBox(this.hazardZones[i].box)) return false;
      }
      return true;
    };

    const animatedTurbines = [];
    const animatedRings = [];
    const animatedCrystals = [];
    const animatedBeacons = [];

    // 1. Per-Room Universal + Biome-Specific Props
    for (const rm of this.rooms) {
      const { x: cx, y: by, z: cz, w: rw, d: rd, wallHeight } = rm;
      const halfW = rw * 0.5;
      const halfD = rd * 0.5;

      // Angled Wall Buttresses & Upper Ventilation Ducts along East & West walls
      for (const side of [-1, 1]) {
        const wallX = cx + side * (halfW - 0.15);
        const faceYaw = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        const sideDoor = side < 0 ? rm.openings.WEST : rm.openings.EAST;

        for (let zOff = -halfD + 8; zOff <= halfD - 8; zOff += 11.5) {
          const pz = cz + zOff;
          if (sideDoor && Math.abs(pz - sideDoor.center) < sideDoor.width * 0.5 + 3.2) continue;
          if (isClearAt(wallX - side * 0.8, by, pz, 0.9, 1.0, 4.2)) {
            batches.wallButtress.push(makeMatrix(wallX, by, pz, faceYaw));
          }
          batches.ventDuct.push(
            makeMatrix(cx + side * (halfW - 0.65), by + 6.45, pz, faceYaw)
          );
        }
      }

      // Overhead Cable Trays running along chamber ceiling bays
      for (const side of [-1, 1]) {
        const trayX = cx + side * (rw * 0.24);
        for (let zOff = -halfD + 6; zOff <= halfD - 6; zOff += 8.2) {
          batches.cableTray.push(makeMatrix(trayX, by + wallHeight - 1.35, cz + zOff, Math.PI * 0.5));
        }
      }

      // Floor Grating Trims along center walkways & doorway thresholds
      for (let zOff = -halfD + 7; zOff <= halfD - 7; zOff += 9.5) {
        if (isClearAt(cx, by, cz + zOff, 1.7, 0.65, 0.5)) {
          batches.floorGratingTrim.push(makeMatrix(cx, by + 0.01, cz + zOff, 0));
        }
      }

      // Slow-Rotating Ceiling Turbines (4 per chamber under corner ceiling bays)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = cx + sx * (rw * 0.28);
          const tz = cz + sz * (rd * 0.28);
          const ty = by + wallHeight - 0.92;
          const phase = rng() * Math.PI * 2;
          const speed = (sx * sz > 0 ? 1 : -1) * (1.15 + rng() * 0.55);
          animatedTurbines.push({ x: tx, y: ty, z: tz, angle: phase, speed });
        }
      }

      // Flickering Status Beacons on Blast-Door Frames & corners
      for (const [oSide, op] of Object.entries(rm.openings)) {
        if (!op) continue;
        for (const s of [-1, 1]) {
          const bx =
            oSide === 'NORTH' || oSide === 'SOUTH'
              ? op.center + s * (op.width * 0.5 - 0.6)
              : oSide === 'WEST'
              ? cx - halfW + 0.3
              : cx + halfW - 0.3;
          const bz =
            oSide === 'NORTH'
              ? cz - halfD + 0.3
              : oSide === 'SOUTH'
              ? cz + halfD - 0.3
              : op.center + s * (op.width * 0.5 - 0.6);
          const byPos = (op.baseY ?? by) + (op.height || 7.4) - 0.55;
          const yaw =
            oSide === 'NORTH'
              ? 0
              : oSide === 'SOUTH'
              ? Math.PI
              : oSide === 'WEST'
              ? Math.PI * 0.5
              : -Math.PI * 0.5;
          animatedBeacons.push({ x: bx, y: byPos, z: bz, yaw, phase: rng() * 10 });
        }
      }

      // Supply Crate Clusters tucked safely near chamber walls (with solid AABB colliders)
      const crateSpots = [
        [cx - halfW + 3.2, cz + halfD - 4.2, 0.25],
        [cx + halfW - 3.2, cz + halfD - 4.2, -0.35],
        [cx - halfW + 3.4, cz - halfD + 4.8, 0.8],
        [cx + halfW - 3.4, cz - halfD + 4.8, -0.75],
      ];
      for (const [sx, sz, syaw] of crateSpots) {
        if (rng() < 0.72 && isClearAt(sx, by, sz, 1.25, 1.25, 1.6)) {
          batches.supplyCrate.push(makeMatrix(sx, by, sz, syaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(sx - 0.9, by, sz - 0.75),
              new THREE.Vector3(sx + 0.9, by + 1.22, sz + 0.75)
            )
          );
        }
      }

      // Biome-Specific Environmental Storytelling Scenery!
      const propSpots = [
        [cx - halfW + 2.6, cz - rd * 0.16, Math.PI * 0.5],
        [cx - halfW + 2.6, cz + rd * 0.18, Math.PI * 0.5],
        [cx + halfW - 2.6, cz - rd * 0.16, -Math.PI * 0.5],
        [cx + halfW - 2.6, cz + rd * 0.18, -Math.PI * 0.5],
        [cx - rw * 0.22, cz - halfD + 3.0, 0],
        [cx + rw * 0.22, cz - halfD + 3.0, 0],
      ];

      for (const [px, pz, pyaw] of propSpots) {
        if (!isClearAt(px, by, pz, 1.15, 1.15, 3.8)) continue;

        if (biome.id === 'DATA_VAULT') {
          batches.serverMonolith.push(makeMatrix(px, by, pz, pyaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(px - 0.75, by, pz - 0.65),
              new THREE.Vector3(px + 0.75, by + 3.6, pz + 0.65)
            )
          );
          const tx = px + Math.sin(pyaw) * 1.65;
          const tz = pz + Math.cos(pyaw) * 1.65;
          if (rng() < 0.6 && isClearAt(tx, by, tz, 0.7, 0.7, 1.6)) {
            batches.dataTerminal.push(makeMatrix(tx, by, tz, pyaw));
          }
        } else if (biome.id === 'ALIEN_SANCTUM') {
          if (rng() < 0.55) {
            animatedCrystals.push({ x: px, y: by, z: pz, yaw: pyaw, phase: rng() * Math.PI * 2 });
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 0.75, by, pz - 0.75),
                new THREE.Vector3(px + 0.75, by + 2.3, pz + 0.75)
              )
            );
          } else {
            batches.ancientPylon.push(makeMatrix(px, by, pz, pyaw));
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 0.72, by, pz - 0.72),
                new THREE.Vector3(px + 0.72, by + 4.4, pz + 0.72)
              )
            );
          }
        } else if (biome.id === 'SLAG_FOUNDRY') {
          batches.industrialPipe.push(makeMatrix(px, by, pz, pyaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(px - 0.72, by, pz - 0.55),
              new THREE.Vector3(px + 0.72, by + 4.2, pz + 0.55)
            )
          );
          const bx = px + Math.sin(pyaw) * 2.4;
          const bz = pz + Math.cos(pyaw) * 2.4;
          if (rng() < 0.5 && isClearAt(bx, by, bz, 1.2, 0.6, 1.2)) {
            batches.hazardBarrier.push(makeMatrix(bx, by, bz, pyaw));
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(bx - 0.95, by, bz - 0.55),
                new THREE.Vector3(bx + 0.95, by + 1.08, bz + 0.55)
              )
            );
          }
        } else if (biome.id === 'REACTOR_CORE') {
          batches.plasmaConduit.push(makeMatrix(px, by, pz, pyaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(px - 0.65, by, pz - 0.65),
              new THREE.Vector3(px + 0.65, by + 5.1, pz + 0.65)
            )
          );
          animatedRings.push({
            x: px,
            y: by + 2.65,
            z: pz,
            phase: rng() * Math.PI * 2,
            speed: (rng() < 0.5 ? 1 : -1) * 1.4,
          });
        }
      }

      // Universal pulsing overhead containment halo in the center of non-boss chambers
      animatedRings.push({
        x: cx,
        y: by + wallHeight - 2.1,
        z: cz,
        phase: rm.index * 1.3,
        speed: rm.index % 2 === 0 ? 0.95 : -0.95,
        scale: 1.55,
      });
    }

    // 2. Corridor Props (Overhead Cable Trays, Floor Gratings & Rotating Exhaust Fans)
    for (const cor of this.corridors) {
      const topY = Math.max(cor.startY, cor.endY);
      if (cor.axis === 'Z') {
        batches.cableTray.push(makeMatrix(cor.x - 2.4, topY + 6.7, cor.z, Math.PI * 0.5));
        batches.cableTray.push(makeMatrix(cor.x + 2.4, topY + 6.7, cor.z, Math.PI * 0.5));
        if (Math.abs(cor.endY - cor.startY) < 0.05) {
          batches.floorGratingTrim.push(makeMatrix(cor.x, topY + 0.01, cor.z, 0));
        }
        animatedTurbines.push({
          x: cor.x,
          y: topY + 7.05,
          z: cor.z,
          angle: 0,
          speed: 1.6,
        });
      } else {
        batches.cableTray.push(makeMatrix(cor.x, topY + 6.7, cor.z, 0));
        batches.floorGratingTrim.push(makeMatrix(cor.x, topY + 0.01, cor.z, Math.PI * 0.5));
      }
    }

    // 3. Side Shrine / Treasure Alcove Supply Crates
    if (this.alcoveRoom) {
      const alc = this.alcoveRoom;
      for (const [ox, oz, ry] of [
        [-7.5, -7.2, 0.3],
        [7.5, -7.2, -0.4],
        [-7.5, 7.2, 0.9],
        [7.5, 7.2, -0.8],
      ]) {
        const sx = alc.x + ox;
        const sz = alc.z + oz;
        if (isClearAt(sx, alc.y, sz, 1.2, 1.2, 1.5)) {
          batches.supplyCrate.push(makeMatrix(sx, alc.y, sz, ry));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(sx - 0.88, alc.y, sz - 0.75),
              new THREE.Vector3(sx + 0.88, alc.y + 1.2, sz + 0.75)
            )
          );
        }
      }
    }

    // 4. Shared InstancedMesh Materials (cleanly tracked for room disposal)
    const propMetalMat = this._trackMaterial(
      createGunmetalMaterial(
        new THREE.Color('#4a566d').lerp(new THREE.Color(biome.wallColor), 0.25).getHex()
      )
    );
    const propCarbonMat = this._trackMaterial(
      createCarbonMaterial(
        new THREE.Color('#1a2230').lerp(new THREE.Color(biome.wallColor), 0.22).getHex()
      )
    );
    const propGlowMat = this._trackMaterial(createCoreMaterial(biome.accentColor, 1.55));
    const pulseRingGlowMat = this._trackMaterial(createCoreMaterial(biome.accentColor, 1.75));
    const beaconGlowMat = this._trackMaterial(
      createCoreMaterial(biome.id === 'SLAG_FOUNDRY' ? '#ffb300' : '#ff3d57', 1.85)
    );

    const buildStaticBatch = (key, bodyMat, glowMat, castShadow = true) => {
      const list = batches[key];
      const gPair = geoms[key];
      if (!list || list.length === 0 || !gPair) return;

      if (gPair.body) {
        const instBody = new THREE.InstancedMesh(gPair.body, bodyMat, list.length);
        instBody.castShadow = castShadow;
        instBody.receiveShadow = true;
        for (let i = 0; i < list.length; i++) instBody.setMatrixAt(i, list[i]);
        instBody.instanceMatrix.needsUpdate = true;
        instBody.computeBoundingSphere();
        this.envGroup.add(instBody);
      }
      if (gPair.glow) {
        const instGlow = new THREE.InstancedMesh(gPair.glow, glowMat, list.length);
        instGlow.castShadow = false;
        instGlow.receiveShadow = false;
        for (let i = 0; i < list.length; i++) instGlow.setMatrixAt(i, list[i]);
        instGlow.instanceMatrix.needsUpdate = true;
        instGlow.computeBoundingSphere();
        this.envGroup.add(instGlow);
      }
    };

    buildStaticBatch('cableTray', propMetalMat, propGlowMat, false);
    buildStaticBatch('floorGratingTrim', propMetalMat, propGlowMat, false);
    buildStaticBatch('wallButtress', propCarbonMat, propGlowMat, true);
    buildStaticBatch('ventDuct', propMetalMat, propGlowMat, false);
    buildStaticBatch('supplyCrate', propCarbonMat, propGlowMat, true);
    buildStaticBatch('serverMonolith', propCarbonMat, propGlowMat, true);
    buildStaticBatch('dataTerminal', propMetalMat, propGlowMat, true);
    buildStaticBatch('ancientPylon', propCarbonMat, propGlowMat, true);
    buildStaticBatch('industrialPipe', propMetalMat, propGlowMat, true);
    buildStaticBatch('hazardBarrier', propCarbonMat, propGlowMat, true);
    buildStaticBatch('plasmaConduit', propMetalMat, propGlowMat, true);

    // 5. Animated InstancedMesh Props (Ceiling Turbines, Pulsing Energy Rings, Floating Crystals, Flickering Beacons)
    if (animatedTurbines.length > 0) {
      const n = animatedTurbines.length;
      const turbBody = new THREE.InstancedMesh(geoms.ceilingTurbine.body, propMetalMat, n);
      const turbGlow = new THREE.InstancedMesh(geoms.ceilingTurbine.glow, propGlowMat, n);
      turbBody.frustumCulled = false;
      turbGlow.frustumCulled = false;
      this.envGroup.add(turbBody);
      this.envGroup.add(turbGlow);

      const updateTurbines = (dt) => {
        for (let i = 0; i < n; i++) {
          const t = animatedTurbines[i];
          t.angle += dt * t.speed;
          dummy.position.set(t.x, t.y, t.z);
          dummy.rotation.set(0, t.angle, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          turbBody.setMatrixAt(i, dummy.matrix);
          turbGlow.setMatrixAt(i, dummy.matrix);
        }
        turbBody.instanceMatrix.needsUpdate = true;
        turbGlow.instanceMatrix.needsUpdate = true;
      };
      updateTurbines(0);
      this._animatedCallbacks.push(updateTurbines);
    }

    if (animatedRings.length > 0) {
      const n = animatedRings.length;
      const ringBody = new THREE.InstancedMesh(geoms.turbineRing.body, propMetalMat, n);
      const ringGlow = new THREE.InstancedMesh(geoms.turbineRing.glow, pulseRingGlowMat, n);
      ringBody.frustumCulled = false;
      ringGlow.frustumCulled = false;
      this.envGroup.add(ringBody);
      this.envGroup.add(ringGlow);

      const updateRings = (dt, elapsed) => {
        pulseRingGlowMat.emissiveIntensity = 1.45 + Math.sin(elapsed * 3.4) * 0.5;
        for (let i = 0; i < n; i++) {
          const r = animatedRings[i];
          const baseScale = r.scale || 1.0;
          const pulse = baseScale * (1 + Math.sin(elapsed * 2.8 + r.phase) * 0.045);
          dummy.position.set(r.x, r.y, r.z);
          dummy.rotation.set(
            Math.sin(elapsed * 1.4 + r.phase) * 0.12,
            elapsed * r.speed + r.phase,
            0
          );
          dummy.scale.setScalar(pulse);
          dummy.updateMatrix();
          ringBody.setMatrixAt(i, dummy.matrix);
          ringGlow.setMatrixAt(i, dummy.matrix);
        }
        ringBody.instanceMatrix.needsUpdate = true;
        ringGlow.instanceMatrix.needsUpdate = true;
      };
      updateRings(0, 0);
      this._animatedCallbacks.push(updateRings);
    }

    if (animatedCrystals.length > 0) {
      const n = animatedCrystals.length;
      const cryBody = new THREE.InstancedMesh(geoms.crystalCluster.body, propCarbonMat, n);
      const cryGlow = new THREE.InstancedMesh(geoms.crystalCluster.glow, propGlowMat, n);
      cryBody.castShadow = true;
      cryBody.receiveShadow = true;
      cryBody.frustumCulled = false;
      cryGlow.frustumCulled = false;
      for (let i = 0; i < n; i++) {
        const c = animatedCrystals[i];
        cryBody.setMatrixAt(i, makeMatrix(c.x, c.y, c.z, c.yaw));
      }
      cryBody.instanceMatrix.needsUpdate = true;
      this.envGroup.add(cryBody);
      this.envGroup.add(cryGlow);

      const updateCrystals = (_dt, elapsed) => {
        for (let i = 0; i < n; i++) {
          const c = animatedCrystals[i];
          const bob = Math.sin(elapsed * 2.1 + c.phase) * 0.14;
          dummy.position.set(c.x, c.y + bob, c.z);
          dummy.rotation.set(0, c.yaw + elapsed * 0.25, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          cryGlow.setMatrixAt(i, dummy.matrix);
        }
        cryGlow.instanceMatrix.needsUpdate = true;
      };
      updateCrystals(0, 0);
      this._animatedCallbacks.push(updateCrystals);
    }

    if (animatedBeacons.length > 0) {
      const n = animatedBeacons.length;
      const bcnBody = new THREE.InstancedMesh(geoms.statusBeacon.body, propCarbonMat, n);
      const bcnGlow = new THREE.InstancedMesh(geoms.statusBeacon.glow, beaconGlowMat, n);
      bcnBody.frustumCulled = false;
      bcnGlow.frustumCulled = false;
      for (let i = 0; i < n; i++) {
        const b = animatedBeacons[i];
        const m = makeMatrix(b.x, b.y, b.z, b.yaw);
        bcnBody.setMatrixAt(i, m);
        bcnGlow.setMatrixAt(i, m);
      }
      bcnBody.instanceMatrix.needsUpdate = true;
      bcnGlow.instanceMatrix.needsUpdate = true;
      this.envGroup.add(bcnBody);
      this.envGroup.add(bcnGlow);

      this._animatedCallbacks.push((_dt, elapsed) => {
        const wave = Math.sin(elapsed * 5.2);
        const flicker = Math.sin(elapsed * 23.0) > 0.92 ? 0.35 : 1.0;
        beaconGlowMat.emissiveIntensity = (1.35 + Math.max(0, wave) * 0.95) * flicker;
      });
    }
  }

  /**
   * Spawns deterministic Destructible Hazard Canisters (`PYRO` Volatile Barrels & `CRYO` Coolant Cells)
   * across all combat chambers so players can shoot them for tactical elemental AoE blasts!
   */
  _populateDestructibleHazardCanisters(depth, rng) {
    this.hazardCanisters.clear();
    let nextIndex = 1;

    for (const rm of this.rooms) {
      const targetCount = rm.isBossChamber ? 4 : 3 + (rng() < 0.55 ? 1 : 0);
      const candidates = [
        [rm.x - 8.2, rm.y, rm.z - 5.2],
        [rm.x + 8.2, rm.y, rm.z - 5.2],
        [rm.x - 9.0, rm.y, rm.z + 5.8],
        [rm.x + 9.0, rm.y, rm.z + 5.8],
        [rm.x - 3.6, rm.y, rm.z - 10.2],
        [rm.x + 3.6, rm.y, rm.z + 2.2],
        [rm.x - 14.2, rm.y, rm.z - 1.0],
        [rm.x + 14.2, rm.y, rm.z - 1.0],
      ];

      // Deterministic shuffle
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = candidates[i];
        candidates[i] = candidates[j];
        candidates[j] = tmp;
      }

      let placed = 0;
      for (const [cx, cy, cz] of candidates) {
        if (placed >= targetCount) break;
        // Keep safe clearance from Room 0 player spawn
        if (
          rm.index === 0 &&
          Math.hypot(cx - this.entrySpawnPos.x, cz - this.entrySpawnPos.z) < 7.5
        ) {
          continue;
        }

        const testBox = new THREE.Box3(
          new THREE.Vector3(cx - 0.72, cy + 0.06, cz - 0.72),
          new THREE.Vector3(cx + 0.72, cy + 1.8, cz + 0.72)
        );
        let blocked = false;
        for (let i = 0; i < this.colliders.length; i++) {
          if (testBox.intersectsBox(this.colliders[i])) {
            blocked = true;
            break;
          }
        }
        for (let i = 0; i < this.hazardZones.length; i++) {
          if (testBox.intersectsBox(this.hazardZones[i].box)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const kind = (nextIndex + rm.index) % 2 === 1 ? 'PYRO' : 'CRYO';
        const id = `CAN_${nextIndex++}`;
        const rig = this._trackRig(buildHazardCanisterRig(kind));
        rig.root.position.set(cx, cy, cz);
        rig.root.rotation.y = rng() * Math.PI * 2;
        this.envGroup.add(rig.root);

        const colliderBox = new THREE.Box3(
          new THREE.Vector3(cx - 0.42, cy, cz - 0.42),
          new THREE.Vector3(cx + 0.42, cy + 1.48, cz + 0.42)
        );
        this.colliders.push(colliderBox);

        const maxHp = Math.round(28 * Math.pow(1.12, Math.max(0, depth - 1)));
        const canister = {
          id,
          kind,
          element: kind === 'CRYO' ? 'CRYO' : 'BURN',
          color: rig.primaryHex,
          roomIndex: rm.index,
          position: new THREE.Vector3(cx, cy, cz),
          hp: maxHp,
          maxHp,
          depth,
          exploded: false,
          rig,
          colliderBox,
          phase: rng() * Math.PI * 2,
        };

        rig.hitMesh.userData.hazardCanister = canister;
        this.targetMeshes.push(rig.hitMesh);
        this.hazardCanisters.set(id, canister);
        placed += 1;
      }
    }

    if (this.hazardCanisters.size > 0) {
      this._animatedCallbacks.push((_dt, elapsed) => {
        for (const can of this.hazardCanisters.values()) {
          if (can.exploded) continue;
          const hurtBoost = can.hp < can.maxHp ? 0.75 : 0;
          const speed = can.hp < can.maxHp ? 14.0 : 3.8;
          can.rig.coreMat.emissiveIntensity =
            1.75 + hurtBoost + Math.sin(elapsed * speed + can.phase) * (0.32 + hurtBoost * 0.4);
        }
      });
    }
  }

  /**
   * Applies damage to a Destructible Hazard Canister; detonates when HP <= 0.
   */
  damageHazardCanister(canisterOrId, amount = 35, isRemote = false) {
    const can =
      typeof canisterOrId === 'string'
        ? this.hazardCanisters.get(canisterOrId)
        : canisterOrId;
    if (!can || can.exploded) return null;

    can.hp -= Math.max(1, amount);
    if (can.hp > 0) {
      return { detonated: false, canister: can };
    }
    return this.detonateHazardCanister(can.id, isRemote);
  }

  /**
   * Detonates a PYRO or CRYO Hazard Canister: removes its mesh & collider cleanly,
   * triggers a post-processing pulse, and invokes `onHazardCanisterDetonated` for AoE damage & FX.
   */
  detonateHazardCanister(canisterId, isRemote = false) {
    const can = this.hazardCanisters.get(canisterId);
    if (!can || can.exploded) return null;
    can.exploded = true;

    can.rig.root.visible = false;
    const hitIdx = this.targetMeshes.indexOf(can.rig.hitMesh);
    if (hitIdx !== -1) this.targetMeshes.splice(hitIdx, 1);
    const colIdx = this.colliders.indexOf(can.colliderBox);
    if (colIdx !== -1) this.colliders.splice(colIdx, 1);

    const blastRadius = can.kind === 'CRYO' ? 6.2 : 5.8;
    const baseDmg = can.kind === 'CRYO' ? 76 : 95;
    const blastDamage = Math.round(baseDmg * Math.pow(1.22, Math.max(0, can.depth - 1)));

    const distToCam = this.camera.position.distanceTo(can.position);
    if (distToCam < 22) {
      const falloff = Math.max(0.25, 1 - distToCam / 22);
      this.triggerPostPulse({
        aberration: 0.0075 * falloff,
        vignette: 0.2 * falloff,
      });
    }

    const payload = {
      id: can.id,
      kind: can.kind,
      element: can.element,
      color: can.color,
      origin: can.position.clone().add(new THREE.Vector3(0, 0.75, 0)),
      radius: blastRadius,
      damage: blastDamage,
      isRemote,
    };

    if (this.onHazardCanisterDetonated) {
      this.onHazardCanisterDetonated(payload);
    }

    // Sympathetic chain-reaction with any adjacent canisters within 4.6m!
    for (const other of this.hazardCanisters.values()) {
      if (!other.exploded && other.id !== can.id) {
        if (other.position.distanceTo(can.position) <= 4.6) {
          this.detonateHazardCanister(other.id, isRemote);
        }
      }
    }

    return { detonated: true, ...payload };
  }

  /**
   * Builds an interactive Breacher Supply Cache Pedestal inside the side Shrine / Treasure Alcove.
   */
  _buildSupplyCacheShrine(mats, px, py, pz) {
    this.isSupplyCacheClaimed = false;
    const goldCol = new THREE.Color('#ffb800');
    const cacheGlowMat = this._trackMaterial(createCoreMaterial('#ffb800', 1.9));
    const cacheMetalMat = this._trackMaterial(createGunmetalMaterial(0x526079));

    this._addBox({ x: px, y: py + 0.2, z: pz, w: 2.2, h: 0.4, d: 1.7, material: mats.slateMat });
    this._addBox({ x: px, y: py + 0.68, z: pz, w: 1.55, h: 0.56, d: 1.15, material: cacheMetalMat });
    const lidMesh = this._addBox({
      x: px,
      y: py + 1.06,
      z: pz,
      w: 1.66,
      h: 0.2,
      d: 1.24,
      material: cacheMetalMat,
      collide: false,
    });
    this._addBox({
      x: px,
      y: py + 0.92,
      z: pz,
      w: 1.62,
      h: 0.08,
      d: 1.2,
      material: cacheGlowMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    const holoGemGeom = new THREE.OctahedronGeometry(0.32, 0);
    this._disposableGeometries.add(holoGemGeom);
    const holoGem = new THREE.Mesh(holoGemGeom, cacheGlowMat);
    holoGem.position.set(px, py + 1.72, pz);
    this.envGroup.add(holoGem);

    const sign = createPortalSignSprite(
      ['ENCRYPTED SUPPLY CACHE', '[E] BREACH VAULT // BONUS LOOT'],
      '#ffb800'
    );
    sign.sprite.position.set(px, py + 2.75, pz);
    this._disposableTextures.add(sign.tex);
    this._disposableMaterials.add(sign.mat);
    this.envGroup.add(sign.sprite);

    const interactEntry = {
      id: 'SUPPLY_CACHE_SHRINE',
      label: 'BREACH SUPPLY CACHE (BONUS SCRAP & ENCRYPTED LOOT)',
      position: new THREE.Vector3(px, py + 1.0, pz),
      radius: 3.4,
    };
    this.interactables.push(interactEntry);

    this._supplyCacheController = {
      position: new THREE.Vector3(px, py + 1.15, pz),
      cacheGlowMat,
      lidMesh,
      holoGem,
      sign,
      goldCol,
      interactEntry,
    };

    this._animatedCallbacks.push((dt, elapsed) => {
      if (!this.isSupplyCacheClaimed) {
        holoGem.rotation.y += dt * 2.1;
        holoGem.position.y = py + 1.72 + Math.sin(elapsed * 3.2) * 0.1;
      }
    });
  }

  claimSupplyCacheShrine() {
    if (this.isSupplyCacheClaimed || !this._supplyCacheController) return null;
    this.isSupplyCacheClaimed = true;
    const ctrl = this._supplyCacheController;
    const idx = this.interactables.indexOf(ctrl.interactEntry);
    if (idx !== -1) this.interactables.splice(idx, 1);

    ctrl.holoGem.visible = false;
    ctrl.lidMesh.position.z -= 0.35;
    ctrl.lidMesh.rotation.x = -0.55;
    ctrl.cacheGlowMat.emissiveIntensity = 0.3;
    ctrl.sign.updateLines(['SUPPLY CACHE BREACHED', 'BONUS RESOURCES EXTRACTED'], '#00ff88');
    return ctrl.position.clone();
  }

  /**
   * Optional Overclock Pylon (Risk/Reward Shrine):
   * Pulsing crimson voxel obelisk; activating (`E`) grants enemies +35% speed & damage
   * while doubling Scrap & Gear Core drop rates for the sector.
   */
  _buildOverclockPylon(mats, px = 3.8, py = 0, pz = 12.0) {
    this.hasOverclockPylon = true;
    this.isOverclockActive = false;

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
      y: py + 1.25,
      z: pz,
      w: 1.35,
      h: 2.5,
      d: 1.35,
      material: darkShrineMat,
    });
    this._addBox({
      x: px,
      y: py + 0.16,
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
        y: py + 1.35,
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
    holoRoot.position.set(px, py + 3.05, pz);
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
    overdriveBeam.position.set(px, py + 6.2, pz);
    overdriveBeam.visible = false;
    this.envGroup.add(overdriveBeam);

    const sign = createPortalSignSprite(
      ['OVERCLOCK PYLON [OPTIONAL]', '[E] +35% FOE SPD/DMG // 2X LOOT'],
      '#ff2a55'
    );
    sign.sprite.position.set(px, py + 4.35, pz);
    this._disposableTextures.add(sign.tex);
    this._disposableMaterials.add(sign.mat);
    this.envGroup.add(sign.sprite);

    const pylonLight = new THREE.PointLight(crimsonCol, 5.2, 12, 1.5);
    pylonLight.position.set(px, py + 2.8, pz);
    this.envGroup.add(pylonLight);

    const interactEntry = {
      id: 'OVERCLOCK_PYLON',
      label: 'ACTIVATE OVERCLOCK (+35% HOSTILE SPD & DMG // 2X LOOT DROPS)',
      position: new THREE.Vector3(px, py + 1.25, pz),
      radius: 3.6,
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
   * SLAG_FOUNDRY (Depth 7-9): Glowing molten lava floor hazard channels per chamber,
   * filtered against `this.colliders` (and zero extra PointLights to keep shader light count lean).
   */
  _buildSlagFoundryLavaStrips(rm, mats) {
    const lavaTex = this._trackTexturePair(createMoltenLavaTextures(7, 1));
    const lavaMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: lavaTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: lavaTex.emissiveMap,
        bumpMap: lavaTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: lavaTex.roughnessMap,
        roughness: 0.88,
        emissiveIntensity: 1.65,
      })
    );

    const { x: cx, y: by, z: cz, w: rw, d: rd } = rm;
    const sx = rw / 46;
    const sz = rd / 46;
    const candidateStrips = [
      { x: cx - 13.5 * sx, z: cz - 4.5 * sz, w: 2.6, d: 12.0 },
      { x: cx + 13.5 * sx, z: cz - 4.5 * sz, w: 2.6, d: 12.0 },
      { x: cx - 8.2 * sx, z: cz + 7.5 * sz, w: 2.4, d: 8.5 },
      { x: cx + 8.2 * sx, z: cz + 7.5 * sz, w: 2.4, d: 8.5 },
      { x: cx - 18.0 * sx, z: cz - 2.0 * sz, w: 2.2, d: 10.5 },
      { x: cx + 18.0 * sx, z: cz - 2.0 * sz, w: 2.2, d: 10.5 },
    ];

    const placedStrips = [];
    const testBox = new THREE.Box3();
    for (const st of candidateStrips) {
      if (placedStrips.length >= 3) break;
      testBox.min.set(st.x - st.w * 0.65, by + 0.12, st.z - st.d * 0.65);
      testBox.max.set(st.x + st.w * 0.65, by + 1.6, st.z + st.d * 0.65);
      let overlapsStructure = false;
      for (const col of this.colliders) {
        if (col.max.y > by + 0.12 && testBox.intersectsBox(col)) {
          overlapsStructure = true;
          break;
        }
      }
      if (!overlapsStructure) {
        placedStrips.push(st);
      }
    }

    for (const st of placedStrips) {
      this._addBox({
        x: st.x,
        y: by + 0.03,
        z: st.z,
        w: st.w + 0.35,
        h: 0.06,
        d: st.d + 0.35,
        material: mats.slateMat,
        collide: false,
      });
      this._addBox({
        x: st.x,
        y: by + 0.07,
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
        new THREE.Vector3(st.x - st.w * 0.48, by - 0.2, st.z - st.d * 0.48),
        new THREE.Vector3(st.x + st.w * 0.48, by + 0.45, st.z + st.d * 0.48)
      );
      this.hazardZones.push({ box: hazBox, dps: 22, element: 'BURN' });
    }

    this._animatedCallbacks.push((dt) => {
      lavaTex.map.offset.x += dt * 0.14;
      lavaTex.emissiveMap.offset.x += dt * 0.14;
      lavaTex.bumpMap.offset.x += dt * 0.14;
      if (lavaTex.roughnessMap) lavaTex.roughnessMap.offset.x += dt * 0.14;
    });
  }

  /**
   * REACTOR_CORE (Depth 10+): Central quantum reactor column in the final chamber
   * with counter-rotating voxel containment rings.
   */
  _buildCentralReactorPillar(rm, mats, suspendedForBoss = false) {
    const { x: cx, y: by, z: cz, wallHeight } = rm;
    const rz = cz - 1.0;

    if (!suspendedForBoss) {
      this._addBox({ x: cx, y: by + 0.35, z: rz, w: 4.8, h: 0.7, d: 4.8, material: mats.slateMat });
      this._addBox({ x: cx, y: by + 0.9, z: rz, w: 3.4, h: 0.5, d: 3.4, material: mats.pillarMat });
    }
    this._addBox({
      x: cx,
      y: by + wallHeight - 0.8,
      z: rz,
      w: 4.6,
      h: 1.2,
      d: 4.6,
      material: mats.slateMat,
      collide: false,
    });

    const coreMinH = suspendedForBoss ? 6.0 : 0.8;
    const coreH = wallHeight - 0.8 - coreMinH;

    this._addBox({
      x: cx,
      y: by + coreMinH + coreH * 0.5,
      z: rz,
      w: 1.35,
      h: coreH,
      d: 1.35,
      material: mats.neonPureMat,
      collide: !suspendedForBoss,
    });

    const rings = [];
    const ringHeights = suspendedForBoss ? [6.5, 8.0, 9.5] : [3.2, 5.8, 8.4];
    ringHeights.forEach((rh, idx) => {
      const grp = new THREE.Group();
      grp.position.set(cx, by + rh, rz);
      const segs = 12;
      const radius = 2.25 + (idx === 1 ? 0.35 : 0);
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
      rings.push({
        grp,
        speed: (idx % 2 === 0 ? 1 : -1) * (0.85 + idx * 0.25),
        tilt: idx === 1 ? 0.18 : -0.12,
      });
    });

    this._animatedCallbacks.push((dt, elapsed) => {
      for (const r of rings) {
        r.grp.rotation.y += dt * r.speed;
        r.grp.rotation.z = Math.sin(elapsed * 1.4) * r.tilt;
      }
    });
  }

  /**
   * Reveals the pre-built Cyber-Forge Anvil + Exit Rift Portal(s) in the FINAL Chamber
   * once all threats across all connected rooms in the sector are defeated.
   */
  spawnRoomClearPortals(depth) {
    if (this._roomExitSpawned) return;
    this._roomExitSpawned = true;

    this.disableOverclockPylonIfUnused();

    if (!this._roomClearSet) this._prepareRoomClearSet(depth);
    const set = this._roomClearSet;
    const mats = this._activeMats;

    this._buildCyberForgePedestal(set.forge, mats);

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
   * intensity 0) on the North Citadel Mezzanine of the FINAL chamber.
   */
  _prepareRoomClearSet(depth) {
    const mats = this._activeMats;
    const finalRm = this.finalRoom || { x: 0, y: 0, z: 0, d: 46 };
    const mezX = finalRm.x;
    const northY = finalRm.y + 2.4;
    const mezZ = finalRm.z - finalRm.d * 0.5 + 6.8;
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

    const fx = mezX + (hasExtractOption ? 0.0 : -3.4);
    const fz = mezZ + (hasExtractOption ? 1.8 : 0.8);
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

    const forgeLight = this._takeRoomClearLight('forge', forgeGold, 0, 14, 1.45);
    forgeLight.position.set(fx, northY + 2.1, fz + 0.4);

    const forgeSign = makeSign(
      ['CYBER-FORGE ANVIL // READY', '[E] DRAFT 1 OF 3 BLESSINGS'],
      '#ffb800',
      fx,
      northY + 3.15,
      fz
    );

    const nextDepth = depth + 1;
    const nextBiome = BIOMES[getBiomeKeyForDepth(nextDepth)];
    const isNextBoss = nextDepth % 5 === 0;
    const nextTitle = isNextBoss
      ? `SECTOR BOSS // DEPTH ${nextDepth}`
      : `EXIT RIFT // DEPTH ${nextDepth}`;

    const specs = [
      {
        x: mezX + (hasExtractOption ? -5.0 : 2.6),
        y: northY,
        z: mezZ - 1.6,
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
        x: mezX + 5.0,
        y: northY,
        z: mezZ - 1.6,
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
      portalRig.meta.ringA.emissiveIntensity = 0.35;
      portalRig.meta.ringB.emissiveIntensity = 0.3;
      addHidden(portalRig.root);

      const sign = makeSign(spec.standbySignLines, '#6e85ad', x, y + 4.1, z + 0.2);

      const pl = this._takeRoomClearLight('portal', new THREE.Color(spec.primaryHex), 0, 15, 1.5);
      pl.position.set(x, y + 2.1, z + 0.6);

      return { spec, portalRig, sign, pl };
    });

    this._roomClearSet = {
      depth,
      forge: {
        x: fx,
        y: northY,
        z: fz,
        rig: forgeRig,
        sign: forgeSign,
        light: forgeLight,
        anvilDarkMat,
        forgeGlowMat,
      },
      portals,
    };
  }

  _prewarmRoom() {
    const set = this._roomClearSet;
    if (set) {
      this.renderer.initTexture(set.forge.sign.tex);
      for (const u of set.portals) this.renderer.initTexture(u.sign.tex);
    }
    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.readBuffer);
    this.renderer.compile(this.scene, this.camera);

    if (
      this.gtaoPass &&
      this.gtaoPass.enabled &&
      this.gtaoPass.normalMaterial &&
      this.gtaoPass.normalRenderTarget
    ) {
      const prevOverride = this.scene.overrideMaterial;
      this.gtaoPass._overrideVisibility();
      this.scene.overrideMaterial = this.gtaoPass.normalMaterial;
      this.renderer.setRenderTarget(this.gtaoPass.normalRenderTarget);
      this.renderer.compile(this.scene, this.camera);
      this.scene.overrideMaterial = prevOverride;
      this.gtaoPass._restoreVisibility();
    }

    this.renderer.setRenderTarget(prevTarget);
  }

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

  _buildCyberForgePedestal(forge, mats) {
    this.isCyberForgeActive = true;
    this.isCyberForgeClaimed = false;

    const { x, y, z, anvilDarkMat, forgeGlowMat } = forge;

    this._addBox({ x, y: y + 0.18, z, w: 2.1, h: 0.36, d: 1.5, material: mats.slateMat });
    this._addBox({ x, y: y + 0.56, z, w: 1.35, h: 0.44, d: 0.95, material: anvilDarkMat });
    this._addBox({ x, y: y + 0.94, z, w: 1.95, h: 0.34, d: 1.15, material: anvilDarkMat });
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

    if (this._biomeMotesMat) {
      this._biomeMotesMat.uniforms.uTime.value = this.elapsed;
      this._biomeMotesMat.uniforms.uCamPos.value.copy(this.camera.position);
    }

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

    // Decay dynamic chromatic aberration & edge vignette boost smoothly
    if (this._aberrationPulse > 0.00002 || this._vignettePulse > 0.0005) {
      const decay = Math.exp(-dt * 8.5);
      this._aberrationPulse *= decay;
      this._vignettePulse *= decay;
      if (this._aberrationPulse < 0.00003) this._aberrationPulse = 0;
      if (this._vignettePulse < 0.0006) this._vignettePulse = 0;
    }
    if (this.vignettePass) {
      this.vignettePass.uniforms.uAberration.value = this._aberrationPulse;
      this.vignettePass.uniforms.uVignetteBoost.value = this._vignettePulse;
    }

    // Texel-snapped player-following directional shadow frustum across multi-room sectors
    if (this.currentLayoutType === 'COMBAT' && this.dirLight.castShadow) {
      const snap = 2.0;
      const tx = Math.round(this.camera.position.x / snap) * snap;
      const ty = Math.round((this.camera.position.y - 1.5) / snap) * snap;
      const tz = Math.round((this.camera.position.z - 8.0) / snap) * snap;
      if (
        this.dirLight.target.position.x !== tx ||
        this.dirLight.target.position.y !== ty ||
        this.dirLight.target.position.z !== tz
      ) {
        this.dirLight.target.position.set(tx, ty, tz);
        this.dirLight.position.set(
          tx + this._sunOffset.x,
          ty + this._sunOffset.y,
          tz + this._sunOffset.z
        );
      }
    }
  }

  render() {
    if (this.gtaoPass && this.gtaoPass.enabled) {
      this.gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(
        this.camera.projectionMatrix
      );
      this.gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(
        this.camera.projectionMatrixInverse
      );
      this.gtaoPass.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(
        this.camera.projectionMatrixInverse
      );
    }
    this.composer.render();
  }
}
