/**
 * src/world.js
 * Monumental Vertical Atrium Architecture, Dark Stone/Gunmetal PBR Massing,
 * Contrast-Calibrated ACES Exposure (1.0), RoomEnvironment PMREM IBL (scene.environmentIntensity = 0.55),
 * Tamed Bloom (threshold 0.94 / strength 0.32 / radius 0.35), Dark Smoky Biome FogExp2, Soft Fresnel
 * Volumetric God-Ray ShaderMaterial, and Pre-Warmed Frozen-Light Dungeon Sectors.
 *
 * Architectural Enforcements:
 *   - Tighter monumental chamber courtyards (38m x 38m standard, 42m x 42m Boss Citadel)
 *     soaring to 24m–26m vaulted skylight ceilings (never flat low-ceiling warehouses).
 *   - Multi-Story 3D Walkable Geometry in Every Major Chamber:
 *       1) Sunken Floor Pits / Channels (Y = -3.5 to 0.0) with biome-specific magma,
 *          plasma, data, or crystal conduits, bridged by thick Y = 0 gunmetal walkways
 *          and walkable stepped trench escape stairs.
 *       2) Second-Story Walkable Perimeter Catwalks & Central Bridge (Y = +5.5, 4.5m wide),
 *          supported by thick 1.2m under-trusses, batched InstancedMesh 3D safety railings,
 *          and wide walkable 30-degree staircases (16 steps, 9.6m run) from Y = 0 to Y = +5.5.
 *       3) Upper Decorative Gallery Level (Y = +12.0), thick stepped Gothic/industrial arch
 *          ribs curving inward from Y = +13.5 to Y = +25.2, and a recessed skylight oculus
 *          at Y = +26.0 pouring Fresnel-faded volumetric light shafts into the atrium.
 *   - 3D Recessed Wall Bays (2.5m deep alcoves framed by thick 3D buttress piers) with 95%
 *     non-emissive dark weathered charcoal stone & brushed gunmetal, and 10% intentional
 *     physical 3D recessed veins and alcove shrines.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { BIOMES, ROOM_TEMPLATES, ROOM_TEMPLATE_LABELS } from './config.js';
import {
  createCyberWallTextures,
  createObsidianStoneTextures,
  createBrushedAlloyTextures,
  createHazardStripeTextures,
  createFloorGrateTextures,
  createEmissiveTrimTextures,
  createMoltenLavaTextures,
  createConduitVeinTextures,
  createLightPanelTextures,
  createRivetedIronBandTextures,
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
const STONE_BUMP_SCALE = 0.052;
const POOLED_MOTE_COUNT = 250;

// Contrast calibration (Lighting Calibration, Bloom Taming & Surface Crust Pass):
// ACES exposure 1.0 keeps dark gunmetal & weathered walls rich instead of washing out to pale gray,
// and the tamed bloom only catches true white-hot cores & thin energy cracks (never floors, fog or the gun).
const SCENE_TONE_EXPOSURE = 1.0;
const SCENE_ENV_INTENSITY = 0.55;
const BLOOM_CALIBRATION = Object.freeze({ strength: 0.32, radius: 0.35, threshold: 0.94 });

// Contrast-calibrated biome atmosphere: dark smoky FogExp2 (moody depth, never milky glowing haze),
// moderate HemisphereLight sky/floor-bounce (0.75–0.90), and a 1.15–1.35 main skylight DirectionalLight
// so weathered walls and dark gunmetal weapons keep deep, rich shadows at toneMappingExposure 1.0.
const BIOME_ATMOS_PALETTE = Object.freeze({
  NEXUS_HUB: Object.freeze({
    fogHex: '#0c1219',
    fogDensity: 0.0115,
    hemiSky: '#8fc6dc',
    hemiGround: '#3a3426',
    hemiIntensity: 0.86,
    dirColor: '#eef6ff',
    dirIntensity: 1.3,
    fillColor: '#4f6f90',
    beamHex: '#9ee8ff',
    beamOpacity: 0.12,
  }),
  DATA_VAULT: Object.freeze({
    fogHex: '#0c131d',
    fogDensity: 0.0122,
    hemiSky: '#86bedc',
    hemiGround: '#22405e',
    hemiIntensity: 0.87,
    dirColor: '#dceefc',
    dirIntensity: 1.28,
    fillColor: '#46709a',
    beamHex: '#80dcff',
    beamOpacity: 0.13,
  }),
  ALIEN_SANCTUM: Object.freeze({
    fogHex: '#0a1511',
    fogDensity: 0.0124,
    hemiSky: '#8ad6bc',
    hemiGround: '#1f4a38',
    hemiIntensity: 0.88,
    dirColor: '#dcf5e8',
    dirIntensity: 1.35,
    fillColor: '#3d8068',
    beamHex: '#7dffca',
    beamOpacity: 0.16,
  }),
  SLAG_FOUNDRY: Object.freeze({
    fogHex: '#160d09',
    fogDensity: 0.0128,
    hemiSky: '#d6a27a',
    hemiGround: '#7a3412', // smoky molten-orange bounce under catwalks & girders (no longer blown out)
    hemiIntensity: 0.88,
    dirColor: '#ffe2c0',
    dirIntensity: 1.3,
    fillColor: '#8a4f2c',
    beamHex: '#ffb978',
    beamOpacity: 0.12,
  }),
  REACTOR_CORE: Object.freeze({
    fogHex: '#120b1c',
    fogDensity: 0.0124,
    hemiSky: '#c3a2dc',
    hemiGround: '#4c2070',
    hemiIntensity: 0.86,
    dirColor: '#f1e2fc',
    dirIntensity: 1.25,
    fillColor: '#6d4a94',
    beamHex: '#e39eff',
    beamOpacity: 0.13,
  }),
});

const BIOME_MOTE_PROFILES = Object.freeze({
  NEXUS_HUB: {
    colorA: '#78f8ff',
    colorB: '#ffe299',
    drift: [0.16, -0.24, 0.12],
    swirl: 0.34,
    jitter: 0.0,
    size: 14.5,
  },
  DATA_VAULT: {
    colorA: '#4fd2ff',
    colorB: '#b8f2ff',
    drift: [0.18, -0.34, 0.14],
    swirl: 0.38,
    jitter: 0.08,
    size: 15.0,
  },
  ALIEN_SANCTUM: {
    colorA: '#2effa1',
    colorB: '#c8ff9e',
    drift: [0.22, 0.2, -0.18],
    swirl: 0.92,
    jitter: 0.0,
    size: 17.0,
  },
  SLAG_FOUNDRY: {
    colorA: '#ff8a1f',
    colorB: '#fff099',
    drift: [0.34, 1.48, -0.24],
    swirl: 0.74,
    jitter: 0.16,
    size: 18.5,
  },
  REACTOR_CORE: {
    colorA: '#ec5cff',
    colorB: '#9e75ff',
    drift: [-0.24, 0.46, 0.22],
    swirl: 0.36,
    jitter: 0.88,
    size: 16.0,
  },
});

const VignetteAberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignetteBase: { value: 0.15 },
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

// Cached shared geometries for batched InstancedMesh 3D safety railings & 1.2m under-truss web struts
let _sharedArchBatchGeoms = null;

function getSharedArchBatchGeometries() {
  if (_sharedArchBatchGeoms) return _sharedArchBatchGeoms;

  const pushPart = (arr, w, h, d, x, y, z, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz !== 0) g.rotateZ(rz);
    g.translate(x, y, z);
    arr.push(g);
  };

  // 1. Unit 2.0m 3D Safety Railing Segment (stanchion posts, chamfered top handrail, knee rail, toe kickplate)
  const railParts = [];
  pushPart(railParts, 0.11, 0.96, 0.11, -0.92, 0.48, 0);
  pushPart(railParts, 0.11, 0.96, 0.11, 0.92, 0.48, 0);
  pushPart(railParts, 0.07, 0.9, 0.07, 0.0, 0.45, 0);
  pushPart(railParts, 2.02, 0.09, 0.13, 0.0, 0.94, 0); // top handrail
  pushPart(railParts, 2.0, 0.06, 0.08, 0.0, 0.54, 0);  // mid knee rail
  pushPart(railParts, 2.0, 0.14, 0.09, 0.0, 0.08, 0);  // bottom toe kickplate
  const railingSegGeom = mergeGeometries(railParts, false);
  for (const p of railParts) p.dispose();
  railingSegGeom.userData.shared = true;

  // 2. Unit 3.2m x 1.2m Under-Truss Web Bay (vertical stanchions + diagonal Warren truss braces)
  const trussParts = [];
  pushPart(trussParts, 0.22, 1.16, 0.24, -1.5, 0, 0);
  pushPart(trussParts, 0.22, 1.16, 0.24, 0.0, 0, 0);
  pushPart(trussParts, 0.22, 1.16, 0.24, 1.5, 0, 0);
  pushPart(trussParts, 1.72, 0.14, 0.18, -0.75, 0, 0, 0.62);
  pushPart(trussParts, 1.72, 0.14, 0.18, 0.75, 0, 0, -0.62);
  const trussBayGeom = mergeGeometries(trussParts, false);
  for (const p of trussParts) p.dispose();
  trussBayGeom.userData.shared = true;

  _sharedArchBatchGeoms = { railingSegGeom, trussBayGeom };
  return _sharedArchBatchGeoms;
}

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

/**
 * Custom THREE.ShaderMaterial volumetric skylight / god-ray beam:
 * Multiplies vertical smoothstep fade (top -> bottom) with Fresnel view-angle edge fade
 * (`pow(abs(dot(normal, viewDir)), 2.5)`), soft radial falloff, and camera near-plane safety
 * so light shafts have zero visible hard triangle edges and blend like dusty sunbeams.
 */
function createVolumetricGodRayMaterial(beamColor, opacity = 0.16) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: beamColor.clone() },
      uOpacity: { value: opacity },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Fresnel view-angle edge fade (pow(abs(dot(normal, viewDir)), 2.5)) + soft radial core
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(ndotv, 2.5);
        float radialCore = 0.68 + 0.32 * smoothstep(0.35, 0.98, ndotv);

        // Vertical smoothstep fade: soft entry below skylight oculus -> dusty lower-atrium dissolve
        float topFade = smoothstep(1.0, 0.82, vUv.y);
        float bottomFade = smoothstep(0.0, 0.28, vUv.y);
        float heightFalloff = mix(0.22, 1.0, pow(clamp(vUv.y, 0.0, 1.0), 0.65));
        float verticalFade = topFade * bottomFade * heightFalloff;

        // Smooth camera proximity fade so walking directly through a beam never pops
        float camDist = length(cameraPosition - vWorldPos);
        float camFade = smoothstep(0.9, 4.2, camDist);

        // Subtle atmospheric dust modulation
        float dust = 0.92 + 0.08 * sin(vUv.y * 9.0 - uTime * 0.38 + (vWorldPos.x + vWorldPos.z) * 0.22);

        float alpha = uOpacity * verticalFade * fresnel * radialCore * camFade * dust;
        if (alpha < 0.0005) discard;

        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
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
    this.renderer.toneMappingExposure = SCENE_TONE_EXPOSURE;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // Initialize shared rig environment + balanced RoomEnvironment PMREM for scene.environment
    initRigEnvironment(this.renderer);

    this.scene = new THREE.Scene();
    this._envTexture = this._buildDarkRoomEnvironment();
    this.scene.environment = this._envTexture;
    this.scene.environmentIntensity = SCENE_ENV_INTENSITY;

    this.camera = new THREE.PerspectiveCamera(
      76,
      window.innerWidth / window.innerHeight,
      0.08,
      360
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
      gtao.blendIntensity = 0.72;
      gtao.pdRings = 2;
      gtao.pdSamples = 10;
      gtao.updateGtaoMaterial({
        radius: 0.52,
        distanceExponent: 1.4,
        thickness: 1.0,
        scale: 1.0,
        samples: 10,
        distanceFallOff: 1.0,
      });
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

    // Tamed HDR bloom: high threshold so only true white-hot cores & thin energy cracks bloom
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      BLOOM_CALIBRATION.strength,
      BLOOM_CALIBRATION.radius,
      BLOOM_CALIBRATION.threshold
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

    // Persistent dynamic lights calibrated for readable, high-contrast vertical atriums with rich shadows:
    // - Moderate biome HemisphereLight (0.75–0.90) simulating skylight downlight & floor/lava bounce
    // - Main skylight DirectionalLight (1.15–1.35) angled steeply down through the ceiling skylight wells
    this.ambientLight = new THREE.AmbientLight(0x3a495e, 0.36);
    this.hemiLight = new THREE.HemisphereLight(0x86bedc, 0x22405e, 0.84);
    this._sunOffset = new THREE.Vector3(9, 44, 11);
    this.dirLight = new THREE.DirectionalLight(0xe6f4ff, 1.28);
    this.dirLight.position.copy(this._sunOffset);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 165;
    const d = 46;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.026;
    this.dirLight.shadow.radius = 2.8;

    this.fillDirLight = new THREE.DirectionalLight(0x6d98c4, 0.48);
    this.fillDirLight.position.set(-16, 22, -14);
    this.scene.add(this.fillDirLight);

    this.rimLight = new THREE.DirectionalLight(0x94c8fa, 0.5);
    this.rimLight.position.set(-6, 12, -30);
    this.scene.add(this.rimLight);

    // Short-cutoff viewmodel key light (distance 1.05m < 1.62m eye height so it NEVER hits floors or cover blocks!)
    this.viewmodelLight = new THREE.PointLight(0xdceaff, 0.16, 1.05, 2.0);
    this.viewmodelLight.position.set(0.26, -0.14, -0.36);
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
    this.targetMeshes = []; // Array<THREE.Mesh>
    this.interactables = []; // Array<{ id, label, position, radius }>
    this.spawnNodes = []; // Array<{ pos: THREE.Vector3, zone, side, roomIndex? }>
    this.stairLinks = []; // Array<{ roomIndex, bottomPos: THREE.Vector3, topPos: THREE.Vector3, minY, maxY, width }>
    this._railingBatchList = [];
    this._trussBatchList = [];

    this._disposableGeometries = new Set();
    this._disposableMaterials = new Set();
    this._disposableTextures = new Set();
    this._animatedCallbacks = [];
    this._pointLights = [];
    this._roomClearLights = null;
    this._roomClearSet = null;
    this.hubController = null;
    this._roomExitSpawned = false;

    // Multi-Room Connected Sector state & chamber extents
    this.arenaSize = 38;
    this.arenaHalfSize = 19;
    this.rooms = [];
    this.corridors = [];
    this.alcoveRoom = null;
    this.walkableZones = [];
    this.sectorBounds = new THREE.Box3(
      new THREE.Vector3(-23, -5, -23),
      new THREE.Vector3(23, 28, 23)
    );
    this.entrySpawnPos = new THREE.Vector3(0, 0.05, 13.5);
    this.bossArenaCenter = new THREE.Vector3(0, 0, 0);
    this.finalRoom = null;

    // Destructible Hazard Canisters & Supply Cache Shrine hooks
    this.hazardCanisters = new Map();
    this.onHazardCanisterDetonated = null;
    this.isSupplyCacheClaimed = false;
    this._supplyCacheController = null;

    // Cyber-Forge Pedestal, Overclock Pylon & Procedural Room Template state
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
   * Generates a balanced studio-atrium RoomEnvironment via THREE.PMREMGenerator for `scene.environment`
   * (`scene.environmentIntensity = 0.55`) so brushed steel, jade masonry, bronze girders, titanium ribs,
   * and weapon rigs catch crisp 3D ambient reflections everywhere without floor glare.
   */
  _buildDarkRoomEnvironment() {
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();

    const roomEnv = new RoomEnvironment();
    let panelIdx = 0;
    const panelTints = [0x9ec8f5, 0x7ea6d4, 0xd4a97d, 0x8bb8de, 0x7aa899, 0xb4cef0];

    roomEnv.traverse((obj) => {
      if (obj.isLight) {
        obj.color.setHex(0xd4e6fa);
        obj.intensity = 420;
      } else if (obj.isInstancedMesh && obj.material) {
        obj.material.color.setHex(0x364459);
        obj.material.roughness = 0.68;
        obj.material.metalness = 0.28;
      } else if (obj.isMesh && obj.material) {
        if (obj.material.side === THREE.BackSide) {
          obj.material.color.setHex(0x263244);
          obj.material.roughness = 0.85;
        } else if (obj.material.emissive) {
          const tint = panelTints[panelIdx % panelTints.length];
          panelIdx += 1;
          obj.material.color.setHex(tint);
          obj.material.emissive.setHex(tint);
          if (typeof obj.material.emissiveIntensity === 'number') {
            obj.material.emissiveIntensity = Math.min(obj.material.emissiveIntensity, 1.6);
          }
        }
      }
    });

    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    if (typeof roomEnv.dispose === 'function') {
      roomEnv.dispose();
    }
    pmremGenerator.dispose();
    return envRT.texture;
  }

  _initPooledBiomeMotes(dpr = 1) {
    const count = POOLED_MOTE_COUNT;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    const rng = createSeededRng(0x51a7e5);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = rng();
      positions[i * 3 + 1] = rng();
      positions[i * 3 + 2] = rng();

      seeds[i * 3] = 0.65 + rng() * 0.85;
      seeds[i * 3 + 1] = rng() * Math.PI * 2.0;
      seeds[i * 3 + 2] = rng();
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
        uBoxHalfXZ: { value: 20.0 },
        uBoxHeight: { value: 22.0 },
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
          vec3 seedWorld = (position - 0.5) * span + vec3(0.0, uBoxHeight * 0.5 - 2.0, 0.0);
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
          float distFade = smoothstep(0.9, 2.8, dist) * smoothstep(52.0, 15.0, dist);

          vAlpha = edgeY * edgeXZ * distFade * twinkle * 0.72;
          vColorMix = aSeed.z;

          gl_PointSize = clamp((uBaseSize * aSeed.x * uPixelRatio) / dist, 1.5, 20.0);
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
    u.uBoxHalfXZ.value = isDungeon ? 21.0 : 22.0;
    u.uBoxHeight.value = 22.0;
    u.uDriftVelocity.value.set(profile.drift[0], profile.drift[1], profile.drift[2]);
    u.uSwirlAmp.value = profile.swirl;
    u.uStaticJitter.value = profile.jitter;
    u.uBaseSize.value = profile.size;
    u.uColorA.value.set(profile.colorA);
    u.uColorB.value.set(profile.colorB);
  }

  triggerPostPulse({ aberration = 0.0058, vignette = 0.16 } = {}) {
    const abScale = this.graphicsQuality === 'LOW' ? 0.8 : 1.0;
    this._aberrationPulse = Math.min(0.014, Math.max(this._aberrationPulse, aberration * abScale));
    this._vignettePulse = Math.min(0.42, Math.max(this._vignettePulse, vignette));
  }

  triggerChromaticPulse(strength = 0.85) {
    const clamped = Math.max(0, Math.min(1.4, Number(strength) || 0));
    this.triggerPostPulse({ aberration: clamped * 0.0085, vignette: clamped * 0.18 });
  }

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
    this.stairLinks.length = 0;
    this._railingBatchList.length = 0;
    this._trussBatchList.length = 0;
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

  /**
   * Queues a 3D safety railing span along axis 'X' or 'Z' (broken into ~2m InstancedMesh bays)
   * with optional vaultable low AABB collider (`0.94m` high so Spacebar jump cleanly vaults over).
   */
  _queueRailingSpan({
    axis = 'X',
    start,
    end,
    fixed,
    y,
    collide = true,
    gaps = [],
  }) {
    const minC = Math.min(start, end);
    const maxC = Math.max(start, end);
    if (maxC - minC < 0.75) return;

    // Split span around any open threshold gaps (stair landings, bridge junctions, drop notches)
    let intervals = [[minC, maxC]];
    for (const [gMin, gMax] of gaps) {
      const next = [];
      for (const [a, b] of intervals) {
        if (gMax <= a || gMin >= b) {
          next.push([a, b]);
        } else {
          if (gMin - a >= 0.75) next.push([a, gMin]);
          if (b - gMax >= 0.75) next.push([gMax, b]);
        }
      }
      intervals = next;
    }

    const dummy = new THREE.Object3D();
    for (const [a, b] of intervals) {
      const len = b - a;
      const segCount = Math.max(1, Math.round(len / 2.0));
      const segLen = len / segCount;
      const scaleAlong = segLen / 2.0;

      for (let i = 0; i < segCount; i++) {
        const mid = a + segLen * (i + 0.5);
        if (axis === 'X') {
          dummy.position.set(mid, y, fixed);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(scaleAlong, 1, 1);
        } else {
          dummy.position.set(fixed, y, mid);
          dummy.rotation.set(0, Math.PI * 0.5, 0);
          dummy.scale.set(scaleAlong, 1, 1);
        }
        dummy.updateMatrix();
        this._railingBatchList.push(dummy.matrix.clone());
      }

      if (collide) {
        const mid = (a + b) * 0.5;
        const box =
          axis === 'X'
            ? new THREE.Box3(
                new THREE.Vector3(mid - len * 0.5, y, fixed - 0.1),
                new THREE.Vector3(mid + len * 0.5, y + 0.94, fixed + 0.1)
              )
            : new THREE.Box3(
                new THREE.Vector3(fixed - 0.1, y, mid - len * 0.5),
                new THREE.Vector3(fixed + 0.1, y + 0.94, mid + len * 0.5)
              );
        this.colliders.push(box);
      }
    }
  }

  /**
   * Builds a thick 1.2m deep industrial under-truss girder assembly beneath elevated catwalks/bridges
   * (non-colliding below deck slab so tall 3.1m Heavy Golems pass freely underneath at Y = 0).
   */
  _buildUnderTrussSpan({ axis = 'X', start, end, fixed, topY, mats }) {
    const minC = Math.min(start, end);
    const maxC = Math.max(start, end);
    const len = maxC - minC;
    if (len < 1.6) return;
    const mid = (minC + maxC) * 0.5;

    // Lower structural steel chord at topY - 1.12 (total truss depth = 1.22m)
    this._addBox({
      x: axis === 'X' ? mid : fixed,
      y: topY - 1.12,
      z: axis === 'X' ? fixed : mid,
      w: axis === 'X' ? len : 0.28,
      h: 0.2,
      d: axis === 'X' ? 0.28 : len,
      material: mats.alloyMat,
      collide: false,
      raycast: true,
      castShadow: false,
    });

    // Queue batched diagonal/vertical Warren truss web bays
    const dummy = new THREE.Object3D();
    const bayCount = Math.max(1, Math.round(len / 3.2));
    const bayLen = len / bayCount;
    const scaleAlong = bayLen / 3.2;

    for (let i = 0; i < bayCount; i++) {
      const bMid = minC + bayLen * (i + 0.5);
      if (axis === 'X') {
        dummy.position.set(bMid, topY - 0.62, fixed);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(scaleAlong, 0.88, 1);
      } else {
        dummy.position.set(fixed, topY - 0.62, bMid);
        dummy.rotation.set(0, Math.PI * 0.5, 0);
        dummy.scale.set(scaleAlong, 0.88, 1);
      }
      dummy.updateMatrix();
      this._trussBatchList.push(dummy.matrix.clone());
    }
  }

  _flushArchitecturalInstancedBatches(mats) {
    const shared = getSharedArchBatchGeometries();

    if (this._railingBatchList.length > 0) {
      const n = this._railingBatchList.length;
      const instRail = new THREE.InstancedMesh(shared.railingSegGeom, mats.railingMat, n);
      instRail.castShadow = true;
      instRail.receiveShadow = true;
      for (let i = 0; i < n; i++) {
        instRail.setMatrixAt(i, this._railingBatchList[i]);
      }
      instRail.instanceMatrix.needsUpdate = true;
      instRail.computeBoundingSphere();
      this.envGroup.add(instRail);
    }

    if (this._trussBatchList.length > 0) {
      const n = this._trussBatchList.length;
      const instTruss = new THREE.InstancedMesh(shared.trussBayGeom, mats.alloyMat, n);
      instTruss.castShadow = false;
      instTruss.receiveShadow = true;
      for (let i = 0; i < n; i++) {
        instTruss.setMatrixAt(i, this._trussBatchList[i]);
      }
      instTruss.instanceMatrix.needsUpdate = true;
      instTruss.computeBoundingSphere();
      this.envGroup.add(instTruss);
    }
  }

  /**
   * Builds a walkable voxel staircase / ramp. Supports open-underneath stringer stairs
   * (`openUnder = true`, overlap-sealed 0.56m risers with diagonal gunmetal stringers)
   * as well as solid plinth stairs, and optionally registers a navigation link in `this.stairLinks`.
   */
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
    trimMaterial = null,
    openUnder = false,
    stringerMaterial = null,
    roomIndex = -1,
    registerLink = false,
  }) {
    const stepLen = length / steps;
    const stepHeight = height / steps;

    for (let i = 0; i < steps; i++) {
      const topY = baseY + stepHeight * (i + 1);
      const slabH = openUnder
        ? Math.min(Math.max(0.56, stepHeight * 1.75), topY - baseY)
        : Math.max(0.4, topY - baseY);
      const centerY = topY - slabH * 0.5;
      const dist = stepLen * (i + 0.5);
      const cx = startX + dirX * dist;
      const cz = startZ + dirZ * dist;
      const w = dirX !== 0 ? stepLen + 0.03 : width;
      const d = dirZ !== 0 ? stepLen + 0.03 : width;

      this._addBox({
        x: cx,
        y: centerY,
        z: cz,
        w,
        h: slabH,
        d,
        material: stepMaterial,
      });

      // Subtle brushed-gunmetal step nosing strip (only occasional trim if provided)
      if (trimMaterial && i === steps - 1) {
        const edgeThickness = 0.08;
        const ew = dirX !== 0 ? edgeThickness : width - 0.1;
        const ed = dirZ !== 0 ? edgeThickness : width - 0.1;
        const ex = cx - dirX * (stepLen * 0.5 - edgeThickness * 0.4);
        const ez = cz - dirZ * (stepLen * 0.5 - edgeThickness * 0.4);
        this._addBox({
          x: ex,
          y: topY - 0.05,
          z: ez,
          w: ew,
          h: 0.08,
          d: ed,
          material: trimMaterial,
          collide: false,
          raycast: false,
          castShadow: false,
          receiveShadow: false,
        });
      }
    }

    // Diagonal structural gunmetal side stringer beams & mid-span support stanchions on open 30° stairs
    if (openUnder && stringerMaterial) {
      const diagLen = Math.hypot(length, height);
      const pitchAngle = Math.atan2(height, length);
      const midX = startX + dirX * (length * 0.5);
      const midZ = startZ + dirZ * (length * 0.5);
      const midY = baseY + height * 0.5 - 0.36;

      for (const side of [-1, 1]) {
        const geom = new THREE.BoxGeometry(
          dirX !== 0 ? diagLen : 0.24,
          0.34,
          dirZ !== 0 ? diagLen : 0.24
        );
        this._disposableGeometries.add(geom);
        const beam = new THREE.Mesh(geom, stringerMaterial);
        beam.position.set(
          midX + (dirZ !== 0 ? side * (width * 0.5 + 0.1) : 0),
          midY,
          midZ + (dirX !== 0 ? side * (width * 0.5 + 0.1) : 0)
        );
        if (dirZ !== 0) {
          beam.rotation.x = dirZ < 0 ? pitchAngle : -pitchAngle;
        } else if (dirX !== 0) {
          beam.rotation.z = dirX > 0 ? pitchAngle : -pitchAngle;
        }
        beam.castShadow = true;
        beam.receiveShadow = true;
        this.envGroup.add(beam);
      }

      // Mid-span under-stair support pier
      const colH = Math.max(0.8, height * 0.52 - 0.35);
      this._addBox({
        x: midX,
        y: baseY + colH * 0.5,
        z: midZ,
        w: dirZ !== 0 ? width - 0.4 : 0.45,
        h: colH,
        d: dirX !== 0 ? width - 0.4 : 0.45,
        material: stringerMaterial,
        collide: false,
        raycast: true,
      });
    }

    if (registerLink) {
      this.stairLinks.push({
        roomIndex,
        bottomPos: new THREE.Vector3(
          startX - dirX * 0.75,
          baseY,
          startZ - dirZ * 0.75
        ),
        topPos: new THREE.Vector3(
          startX + dirX * (length + 0.85),
          baseY + height,
          startZ + dirZ * (length + 0.85)
        ),
        minY: baseY,
        maxY: baseY + height,
        width,
      });
    }
  }

  /**
   * Builds biome-distinct 24m+ structural pillars so every sector has an unmistakable vertical silhouette:
   *   - `DATA_VAULT`:    Towering illuminated glass/holo server monolith column
   *   - `ALIEN_SANCTUM`: Carved weathered jade temple obelisk with stepped reliefs & emerald circuit-veins
   *   - `SLAG_FOUNDRY`:  Heavy industrial hydraulic piston pillar with reciprocating ram & hazard-stripe base
   *   - `REACTOR_CORE`:  Sleek ribbed royal-violet & silver-titanium plasma containment column
   *   - `NEXUS_HUB`:     Polished obsidian & champagne-gold observatory column
   */
  _buildSteppedPillar(
    px,
    pz,
    totalHeight,
    mats,
    baseY = 0,
    { hasRecessedVein = true, biomeId = null } = {}
  ) {
    const bId = biomeId || mats.biomeId || 'DATA_VAULT';

    if (bId === 'DATA_VAULT') {
      // Towering Illuminated Glass/Holo Server Monolith Column
      this._addBox({ x: px, y: baseY + 0.3, z: pz, w: 3.1, h: 0.6, d: 3.1, material: mats.alloyMat });
      // Central solid collider core
      this._addBox({
        x: px,
        y: baseY + totalHeight * 0.5,
        z: pz,
        w: 2.1,
        h: totalHeight,
        d: 2.1,
        material: mats.pillarMat,
      });
      // 4 sleek steel-blue corner rack rails
      for (const [cx, cz] of [
        [-1.02, -1.02],
        [1.02, -1.02],
        [-1.02, 1.02],
        [1.02, 1.02],
      ]) {
        this._addBox({
          x: px + cx,
          y: baseY + totalHeight * 0.5,
          z: pz + cz,
          w: 0.38,
          h: totalHeight - 0.8,
          d: 0.38,
          material: mats.alloyMat,
          collide: false,
        });
      }
      // Illuminated translucent ice-cyan holo-glass data blades on all 4 faces
      const glassH = Math.min(15.5, totalHeight - 3.6);
      const glassY = baseY + 1.4 + glassH * 0.5;
      for (const [fx, fz, fw, fd] of [
        [0, 1.12, 1.32, 0.08],
        [0, -1.12, 1.32, 0.08],
        [1.12, 0, 0.08, 1.32],
        [-1.12, 0, 0.08, 1.32],
      ]) {
        this._addBox({
          x: px + fx,
          y: glassY,
          z: pz + fz,
          w: fw,
          h: glassH,
          d: fd,
          material: mats.holoGlassMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
      if (hasRecessedVein) {
        for (let ry = 2.6; ry < totalHeight - 3.0; ry += 3.2) {
          this._addBox({
            x: px,
            y: baseY + ry,
            z: pz,
            w: 2.34,
            h: 0.14,
            d: 2.34,
            material: mats.conduitMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }
      }
      this._addBox({
        x: px,
        y: baseY + totalHeight - 0.45,
        z: pz,
        w: 3.3,
        h: 0.9,
        d: 3.3,
        material: mats.alloyMat,
        collide: false,
      });
      return;
    }

    if (bId === 'SLAG_FOUNDRY') {
      // Heavy Industrial Hydraulic Piston Pillar with dark riveted iron base band & reciprocating ram
      this._addBox({ x: px, y: baseY + 0.32, z: pz, w: 3.4, h: 0.64, d: 3.4, material: mats.slateMat });
      this._addBox({
        x: px,
        y: baseY + 0.86,
        z: pz,
        w: 2.95,
        h: 0.46,
        d: 2.95,
        material: mats.ironBandMat,
      });
      // Solid collider core (heavy lower cylinder + upper housing + cage collider)
      this._addBox({
        x: px,
        y: baseY + totalHeight * 0.5,
        z: pz,
        w: 2.15,
        h: totalHeight,
        d: 2.15,
        material: mats.alloyMat,
      });
      // Lower & upper heavy oxidized bronze-iron press housings framing the mid-height piston chamber
      this._addBox({
        x: px,
        y: baseY + 2.5,
        z: pz,
        w: 2.65,
        h: 3.1,
        d: 2.65,
        material: mats.pillarMat,
        collide: false,
      });
      const upperH = Math.max(4.0, totalHeight - 10.6);
      this._addBox({
        x: px,
        y: baseY + 10.6 + upperH * 0.5,
        z: pz,
        w: 2.55,
        h: upperH,
        d: 2.55,
        material: mats.pillarMat,
        collide: false,
      });
      // 4 outer bolted I-beam guide struts spanning the open piston stroke window
      for (const [cx, cz] of [
        [-1.12, -1.12],
        [1.12, -1.12],
        [-1.12, 1.12],
        [1.12, 1.12],
      ]) {
        this._addBox({
          x: px + cx,
          y: baseY + totalHeight * 0.5,
          z: pz + cz,
          w: 0.42,
          h: totalHeight - 1.2,
          d: 0.42,
          material: mats.slateMat,
          collide: false,
        });
      }
      // Animated reciprocating hydraulic piston collar & glowing molten pressure vent (Y = +4.8 .. +9.4)
      const pistonGroup = new THREE.Group();
      pistonGroup.position.set(px, baseY + 7.1, pz);
      const colGeom = new THREE.BoxGeometry(2.72, 1.35, 2.72);
      const glowGeom = new THREE.BoxGeometry(2.42, 0.34, 2.42);
      this._disposableGeometries.add(colGeom);
      this._disposableGeometries.add(glowGeom);
      const colMesh = new THREE.Mesh(colGeom, mats.ironBandMat);
      const glowMesh = new THREE.Mesh(glowGeom, mats.neonPureMat);
      glowMesh.position.y = -0.78;
      pistonGroup.add(colMesh);
      pistonGroup.add(glowMesh);
      this.envGroup.add(pistonGroup);

      const phase = (px * 0.37 + pz * 0.53) % (Math.PI * 2);
      this._animatedCallbacks.push((_dt, elapsed) => {
        // Heavy industrial asymmetric press stroke
        const s = Math.sin(elapsed * 1.65 + phase);
        pistonGroup.position.y = baseY + 7.1 + s * 1.65;
      });
      return;
    }

    if (bId === 'ALIEN_SANCTUM') {
      // Carved Jade Temple Obelisk Pillar with Stepped Temple Capitals & Glowing Emerald Circuit-Veins
      this._addBox({ x: px, y: baseY + 0.3, z: pz, w: 3.6, h: 0.6, d: 3.6, material: mats.slateMat });
      this._addBox({ x: px, y: baseY + 0.88, z: pz, w: 3.0, h: 0.56, d: 3.0, material: mats.slateMat });
      this._addBox({
        x: px,
        y: baseY + totalHeight * 0.5,
        z: pz,
        w: 2.28,
        h: totalHeight,
        d: 2.28,
        material: mats.pillarMat,
      });
      // Stepped carved temple frieze rings along the jade shaft
      for (const cy of [4.8, 10.6, 16.4, totalHeight - 1.6]) {
        if (cy >= totalHeight - 0.6) continue;
        this._addBox({
          x: px,
          y: baseY + cy,
          z: pz,
          w: 2.95,
          h: 0.62,
          d: 2.95,
          material: mats.slateMat,
          collide: false,
        });
        this._addBox({
          x: px,
          y: baseY + cy,
          z: pz,
          w: 3.08,
          h: 0.14,
          d: 3.08,
          material: mats.conduitMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
      // Embedded glowing emerald circuit-veins & temple cross-glyphs on all 4 faces
      const veinH = Math.min(15.0, totalHeight - 3.5);
      const veinY = baseY + 1.6 + veinH * 0.5;
      for (const [fx, fz, fw, fd] of [
        [0, 1.16, 0.14, 0.05],
        [0, -1.16, 0.14, 0.05],
        [1.16, 0, 0.05, 0.14],
        [-1.16, 0, 0.05, 0.14],
      ]) {
        this._addBox({
          x: px + fx,
          y: veinY,
          z: pz + fz,
          w: fw,
          h: veinH,
          d: fd,
          material: mats.neonPureMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
      this._addBox({
        x: px,
        y: baseY + totalHeight - 0.42,
        z: pz,
        w: 3.8,
        h: 0.84,
        d: 3.8,
        material: mats.slateMat,
        collide: false,
      });
      return;
    }

    if (bId === 'REACTOR_CORE') {
      // Sleek Ribbed Royal-Violet & Gunmetal-Silver Plasma Containment Column
      this._addBox({ x: px, y: baseY + 0.3, z: pz, w: 3.2, h: 0.6, d: 3.2, material: mats.alloyMat });
      this._addBox({
        x: px,
        y: baseY + totalHeight * 0.5,
        z: pz,
        w: 2.15,
        h: totalHeight,
        d: 2.15,
        material: mats.pillarMat,
      });
      // Stacked horizontal silver containment cooling-fin collars every 2.2m
      for (let ry = 2.0; ry < totalHeight - 1.5; ry += 2.2) {
        this._addBox({
          x: px,
          y: baseY + ry,
          z: pz,
          w: 2.66,
          h: 0.28,
          d: 2.66,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
        });
      }
      // Blazing magenta-violet plasma core channels on all 4 faces
      if (hasRecessedVein) {
        const veinH = Math.min(16.0, totalHeight - 3.0);
        const veinY = baseY + 1.4 + veinH * 0.5;
        for (const [fx, fz, fw, fd] of [
          [0, 1.12, 0.22, 0.08],
          [0, -1.12, 0.22, 0.08],
          [1.12, 0, 0.08, 0.22],
          [-1.12, 0, 0.08, 0.22],
        ]) {
          this._addBox({
            x: px + fx,
            y: veinY,
            z: pz + fz,
            w: fw,
            h: veinH,
            d: fd,
            material: mats.neonPureMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }
      }
      this._addBox({
        x: px,
        y: baseY + totalHeight - 0.4,
        z: pz,
        w: 3.4,
        h: 0.8,
        d: 3.4,
        material: mats.alloyMat,
        collide: false,
      });
      return;
    }

    // NEXUS_HUB: Honed Obsidian-Slate & Champagne-Gold Sanctuary Column
    this._addBox({ x: px, y: baseY + 0.28, z: pz, w: 3.3, h: 0.56, d: 3.3, material: mats.slateMat });
    this._addBox({ x: px, y: baseY + 0.8, z: pz, w: 2.75, h: 0.48, d: 2.75, material: mats.goldTrimMat });
    this._addBox({
      x: px,
      y: baseY + totalHeight * 0.5,
      z: pz,
      w: 2.25,
      h: totalHeight,
      d: 2.25,
      material: mats.pillarMat,
    });
    for (const [cx, cz] of [
      [-1.02, -1.02],
      [1.02, -1.02],
      [-1.02, 1.02],
      [1.02, 1.02],
    ]) {
      this._addBox({
        x: px + cx,
        y: baseY + totalHeight * 0.5,
        z: pz + cz,
        w: 0.44,
        h: totalHeight - 1.4,
        d: 0.44,
        material: mats.slateMat,
        collide: false,
      });
    }
    if (hasRecessedVein) {
      const veinH = Math.min(11.5, totalHeight * 0.5);
      const veinY = baseY + 1.8 + veinH * 0.5;
      for (const [fx, fz, fw, fd] of [
        [0, 1.13, 0.08, 0.04],
        [0, -1.13, 0.08, 0.04],
        [1.13, 0, 0.04, 0.08],
        [-1.13, 0, 0.04, 0.08],
      ]) {
        this._addBox({
          x: px + fx,
          y: veinY,
          z: pz + fz,
          w: fw,
          h: veinH,
          d: fd,
          material: mats.conduitMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    }
    for (const cy of [5.5, 12.0, totalHeight - 2.2]) {
      if (cy >= totalHeight - 0.8) continue;
      this._addBox({
        x: px,
        y: baseY + cy,
        z: pz,
        w: 2.6,
        h: 0.32,
        d: 2.6,
        material: mats.goldTrimMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }
    this._addBox({
      x: px,
      y: baseY + totalHeight - 0.45,
      z: pz,
      w: 3.5,
      h: 0.9,
      d: 3.5,
      material: mats.slateMat,
      collide: false,
    });
  }

  /**
   * Builds biome-distinct ceiling silhouettes, overhead structures, skylight wells (Y = +26.0),
   * and Fresnel-faded volumetric god-rays:
   *   - `DATA_VAULT`:    Wide cool-blue cleanroom skylight grid + suspended cryonic cooling ducts
   *   - `ALIEN_SANCTUM`: Open sunlit jade skylight well + stepped Gothic stone arch ribs + bright emerald god-rays
   *   - `SLAG_FOUNDRY`:  Industrial foundry trusses + overhead molten-slag pipes & gantry crane beam
   *   - `REACTOR_CORE`:  Sleek ribbed silver-violet containment dome ribs & plasma collector collar
   *   - `NEXUS_HUB`:     Obsidian & champagne-gold coffered observatory skylight dome
   */
  _buildVaultedAtriumCeiling(
    roomW,
    wallHeight,
    mats,
    biome,
    { cx = 0, baseY = 0, cz = 0, roomD = null } = {}
  ) {
    const bId = biome.id;
    const dSpan = roomD || roomW;
    const halfW = roomW * 0.5;
    const halfD = dSpan * 0.5;
    const corniceY = baseY + wallHeight; // Y = +24.0
    const skylightY = corniceY + 2.0;    // Y = +26.0
    const isFullAtrium = wallHeight >= 20.0 && roomW >= 30.0;

    // Biome-tailored skylight well footprint (wider cleanroom grid in DATA_VAULT & open sunlit well in ALIEN_SANCTUM)
    const wellFrac = bId === 'DATA_VAULT' || bId === 'ALIEN_SANCTUM' ? 0.52 : 0.44;
    const maxWell = bId === 'DATA_VAULT' || bId === 'ALIEN_SANCTUM' ? 19.6 : 16.5;
    const wellW = Math.min(roomW * wellFrac, maxWell);
    const wellD = Math.min(dSpan * wellFrac, maxWell);
    const outerSpanW = roomW + 6.0;
    const outerSpanD = dSpan + 6.0;

    // 1. Vaulted Perimeter Roof Slabs framing the central Y = +26 skylight well
    const sideDeckW = (outerSpanW - wellW) * 0.5;
    const fbDeckD = (outerSpanD - wellD) * 0.5;

    for (const s of [-1, 1]) {
      this._addBox({
        x: cx,
        y: corniceY + 0.6,
        z: cz + s * (wellD * 0.5 + fbDeckD * 0.5),
        w: outerSpanW,
        h: 1.2,
        d: fbDeckD,
        material: mats.slateMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x: cx + s * (wellW * 0.5 + sideDeckW * 0.5),
        y: corniceY + 0.6,
        z: cz,
        w: sideDeckW,
        h: 1.2,
        d: wellD,
        material: mats.slateMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });

      this._addBox({
        x: cx,
        y: corniceY + 1.1,
        z: cz + s * (wellD * 0.5 + 0.45),
        w: wellW + 1.8,
        h: 2.2,
        d: 0.9,
        material: mats.slateMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x: cx + s * (wellW * 0.5 + 0.45),
        y: corniceY + 1.1,
        z: cz,
        w: 0.9,
        h: 2.2,
        d: wellD,
        material: mats.slateMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // Skylight Oculus Canopy & Biome Mullions
    if (bId === 'DATA_VAULT') {
      // Cool blue 3x3 orthogonal overhead skylight grid
      for (const frac of [-0.17, 0.17]) {
        this._addBox({
          x: cx + frac * wellW,
          y: skylightY - 0.16,
          z: cz,
          w: 0.55,
          h: 0.42,
          d: wellD,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        this._addBox({
          x: cx,
          y: skylightY - 0.16,
          z: cz + frac * wellD,
          w: wellW,
          h: 0.42,
          d: 0.55,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    } else if (bId !== 'ALIEN_SANCTUM') {
      // ALIEN_SANCTUM keeps an open sunlit sky well without metal cross-bars; other biomes get structural cross-mullions
      const mullionMat = bId === 'NEXUS_HUB' ? mats.goldTrimMat : mats.alloyMat;
      this._addBox({
        x: cx,
        y: skylightY - 0.18,
        z: cz,
        w: wellW,
        h: 0.45,
        d: 0.85,
        material: mullionMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x: cx,
        y: skylightY - 0.18,
        z: cz,
        w: 0.85,
        h: 0.45,
        d: wellD,
        material: mullionMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    this._addBox({
      x: cx,
      y: skylightY + 0.18,
      z: cz,
      w: wellW + 0.4,
      h: 0.24,
      d: wellD + 0.4,
      material: mats.skylightMat,
      collide: false,
      raycast: false,
      castShadow: false,
      receiveShadow: false,
    });

    // 2. Biome-Distinct Upper Vault Silhouettes & Suspended Overhead Structures
    if (bId === 'DATA_VAULT' && isFullAtrium) {
      // Clean horizontal steel-blue box-truss rafters + Suspended Overhead Cryonic Cooling Ducts
      for (const zOff of [-0.28 * dSpan, 0.28 * dSpan]) {
        this._addBox({
          x: cx,
          y: baseY + 21.8,
          z: cz + zOff,
          w: roomW - 1.2,
          h: 1.15,
          d: 0.95,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        // Suspended Cryonic Cooling Duct slung at Y = +14.6 on vertical hanger rods
        this._addBox({
          x: cx,
          y: baseY + 14.6,
          z: cz + zOff,
          w: roomW - 5.2,
          h: 1.35,
          d: 1.45,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        this._addBox({
          x: cx,
          y: baseY + 13.88,
          z: cz + zOff,
          w: roomW - 6.4,
          h: 0.14,
          d: 0.42,
          material: mats.conduitMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        for (const hx of [-11.5, -4.0, 4.0, 11.5]) {
          this._addBox({
            x: cx + hx,
            y: baseY + 18.2,
            z: cz + zOff,
            w: 0.22,
            h: 6.2,
            d: 0.22,
            material: mats.alloyMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
          // Frosted holo-glass coolant band around duct
          this._addBox({
            x: cx + hx,
            y: baseY + 14.6,
            z: cz + zOff,
            w: 0.65,
            h: 1.52,
            d: 1.62,
            material: mats.holoGlassMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }
      }
    } else if (bId === 'SLAG_FOUNDRY' && isFullAtrium) {
      // Heavy Overhead Molten-Slag Transfer Pipes (Y = +13.6 & +17.4) + Industrial Gantry Crane I-Beam (Y = +20.6)
      for (const zOff of [-9.4, 9.4]) {
        // Thick horizontal slag transfer pipe spanning East-West
        this._addBox({
          x: cx,
          y: baseY + 13.8,
          z: cz + zOff,
          w: roomW - 1.0,
          h: 1.45,
          d: 1.45,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        for (let fx = -13.5; fx <= 13.5; fx += 4.5) {
          const isGlowJoint = Math.abs(fx) < 5.0;
          this._addBox({
            x: cx + fx,
            y: baseY + 13.8,
            z: cz + zOff,
            w: isGlowJoint ? 0.36 : 0.48,
            h: isGlowJoint ? 1.56 : 1.82,
            d: isGlowJoint ? 1.56 : 1.82,
            material: isGlowJoint ? mats.neonPureMat : mats.slateMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }
      }
      // North-South Upper Gantry Crane Girder & Hazard-Striped Hoist Trolley
      this._addBox({
        x: cx,
        y: baseY + 20.4,
        z: cz,
        w: 1.5,
        h: 1.1,
        d: dSpan - 1.2,
        material: mats.alloyMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x: cx,
        y: baseY + 19.35,
        z: cz - 2.5,
        w: 2.6,
        h: 0.95,
        d: 3.2,
        material: mats.ironBandMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    } else {
      // Stepped Gothic Stone Pointed Arch Ribs (ALIEN_SANCTUM), Ribbed Titanium Dome Arches (REACTOR_CORE),
      // or Coffered Observatory Vault Ribs (NEXUS_HUB)
      const buildSteppedArchPair = (axis, fixedCoord, spanHalf, wellHalf) => {
        const isSanctum = bId === 'ALIEN_SANCTUM';
        const steps = isSanctum
          ? [
              { yOff: 13.6, h: 3.1, reach: 2.2, thick: 1.75 },
              { yOff: 16.5, h: 2.9, reach: 4.5, thick: 1.58 },
              { yOff: 19.2, h: 2.6, reach: 7.0, thick: 1.42 },
              { yOff: 21.6, h: 2.2, reach: 9.6, thick: 1.26 },
              { yOff: 23.4, h: 1.5, reach: Math.max(10.5, spanHalf - wellHalf + 1.4), thick: 1.12 },
            ]
          : [
              { yOff: 14.4, h: 2.8, reach: 1.8, thick: 1.55 },
              { yOff: 17.0, h: 2.6, reach: 3.6, thick: 1.42 },
              { yOff: 19.4, h: 2.3, reach: 5.8, thick: 1.3 },
              { yOff: 21.5, h: 2.0, reach: 8.3, thick: 1.18 },
              { yOff: 23.2, h: 1.5, reach: Math.max(9.5, spanHalf - wellHalf + 0.8), thick: 1.08 },
            ];

        for (const side of [-1, 1]) {
          for (let idx = 0; idx < steps.length; idx++) {
            const st = steps[idx];
            const centerOffset = side * (spanHalf - st.reach * 0.5);
            const ax = axis === 'X' ? cx + centerOffset : fixedCoord;
            const az = axis === 'Z' ? cz + centerOffset : fixedCoord;
            const aw = axis === 'X' ? st.reach : st.thick;
            const ad = axis === 'Z' ? st.reach : st.thick;

            this._addBox({
              x: ax,
              y: baseY + st.yOff,
              z: az,
              w: aw,
              h: st.h,
              d: ad,
              material:
                bId === 'REACTOR_CORE'
                  ? mats.alloyMat
                  : idx === steps.length - 1 && !isSanctum
                    ? mats.alloyMat
                    : mats.slateMat,
              collide: false,
              raycast: false,
              castShadow: false,
            });

            // Glowing emerald circuit-vein or plasma rib underside inlay on Gothic/Reactor arch steps
            if ((isSanctum || bId === 'REACTOR_CORE') && idx % 2 === 1) {
              const tipOffset = side * (spanHalf - st.reach + 0.14);
              this._addBox({
                x: axis === 'X' ? cx + tipOffset : fixedCoord,
                y: baseY + st.yOff,
                z: axis === 'Z' ? cz + tipOffset : fixedCoord,
                w: axis === 'X' ? 0.18 : st.thick + 0.1,
                h: st.h * 0.82,
                d: axis === 'Z' ? 0.18 : st.thick + 0.1,
                material: mats.conduitMat,
                collide: false,
                raycast: false,
                castShadow: false,
              });
            }
          }
        }
      };

      for (const zFrac of [-0.26, 0.26]) {
        buildSteppedArchPair('X', cz + zFrac * dSpan, halfW, wellW * 0.5);
      }
      for (const xFrac of [-0.26, 0.26]) {
        buildSteppedArchPair('Z', cx + xFrac * roomW, halfD, wellD * 0.5);
      }
    }

    // 3. Soft Fresnel-Faded Volumetric God-Ray ShaderMaterial Beams descending from Y = +26.0
    const atmos = BIOME_ATMOS_PALETTE[biome.id] || BIOME_ATMOS_PALETTE.DATA_VAULT;
    const beamCol = new THREE.Color(atmos.beamHex).lerp(new THREE.Color(0xffffff), 0.3);
    const baseOpacity = atmos.beamOpacity || 0.18;

    const shaftLen = Math.max(18.0, skylightY - baseY - 1.2);
    const topR = bId === 'ALIEN_SANCTUM' ? 4.2 : 3.4;
    const botR = bId === 'ALIEN_SANCTUM' ? 9.2 : 7.6;
    const outerBeamGeom = new THREE.CylinderGeometry(topR, botR, shaftLen, 36, 10, true);
    const innerBeamGeom = new THREE.CylinderGeometry(topR * 0.52, botR * 0.55, shaftLen * 0.94, 32, 8, true);
    this._disposableGeometries.add(outerBeamGeom);
    this._disposableGeometries.add(innerBeamGeom);

    const outerBeamMat = this._trackMaterial(createVolumetricGodRayMaterial(beamCol, baseOpacity));
    const innerBeamMat = this._trackMaterial(createVolumetricGodRayMaterial(beamCol, baseOpacity * 0.78));

    const beamOffsets = [
      [0, 0, 1.0],
      [-wellW * 0.25, -wellD * 0.24, 0.84],
      [wellW * 0.25, 0.22 * wellD, 0.84],
    ];

    const tiltZ = -0.11;
    const tiltX = 0.09;
    for (const [ox, oz, scaleR] of beamOffsets) {
      const byCenter = baseY + 1.2 + shaftLen * 0.5;
      const bx = cx + ox - 1.15;
      const bz = cz + oz - 0.95;

      const outerMesh = new THREE.Mesh(outerBeamGeom, outerBeamMat);
      outerMesh.position.set(bx, byCenter, bz);
      outerMesh.rotation.set(tiltX, 0, tiltZ);
      outerMesh.scale.set(scaleR, 1, scaleR);
      outerMesh.frustumCulled = false;
      outerMesh.userData.noAO = true;
      outerMesh.renderOrder = 2;
      this.envGroup.add(outerMesh);

      const innerMesh = new THREE.Mesh(innerBeamGeom, innerBeamMat);
      innerMesh.position.set(bx, byCenter + 0.5, bz);
      innerMesh.rotation.set(tiltX, 0, tiltZ);
      innerMesh.scale.set(scaleR, 1, scaleR);
      innerMesh.frustumCulled = false;
      innerMesh.userData.noAO = true;
      innerMesh.renderOrder = 2;
      this.envGroup.add(innerMesh);
    }

    this._animatedCallbacks.push((_dt, elapsed) => {
      outerBeamMat.uniforms.uTime.value = elapsed;
      innerBeamMat.uniforms.uTime.value = elapsed;
    });
  }

  /**
   * Builds physical 3D recessed biome shrines tucked inside the 2.5m-deep wall alcoves:
   *   - `ALIEN_SANCTUM`: Floating rotating emerald crystal shrine + orbiting rune halo ring
   *   - `DATA_VAULT`:    Towering illuminated glass/holo server monolith bay
   *   - `SLAG_FOUNDRY`:  Blazing molten furnace flue with heavy iron louvers & hazard-stripe curb
   *   - `REACTOR_CORE`:  Ribbed silver-titanium containment clamps around an intense plasma core
   *   - `NEXUS_HUB`:     Obsidian & champagne-gold command archive reliquary
   */
  _buildRecessedWallShrine({ x, y, z, nx, nz, biomeId, mats }) {
    const isXWall = nx !== 0;

    // Stepped shrine plinth
    this._addBox({
      x,
      y: y + 0.24,
      z,
      w: isXWall ? 1.25 : 2.9,
      h: 0.48,
      d: isXWall ? 2.9 : 1.25,
      material: biomeId === 'SLAG_FOUNDRY' ? mats.ironBandMat : mats.slateMat,
      collide: true,
    });

    if (biomeId === 'ALIEN_SANCTUM') {
      // Stepped jade temple altar + Floating Rotating Emerald Crystal Shrine
      this._addBox({
        x,
        y: y + 0.65,
        z,
        w: isXWall ? 0.92 : 1.85,
        h: 0.34,
        d: isXWall ? 1.85 : 0.92,
        material: mats.slateMat,
        collide: false,
      });

      const shrineGroup = new THREE.Group();
      const basePosY = y + 2.15;
      shrineGroup.position.set(x + nx * 0.14, basePosY, z + nz * 0.14);
      this.envGroup.add(shrineGroup);

      // Central faceted emerald spire + 3 floating orbiting emerald crystal shards
      const mainGeom = new THREE.OctahedronGeometry(0.42, 0);
      const shardGeom = new THREE.OctahedronGeometry(0.2, 0);
      const ringGeom = new THREE.BoxGeometry(1.26, 0.08, 1.26);
      this._disposableGeometries.add(mainGeom);
      this._disposableGeometries.add(shardGeom);
      this._disposableGeometries.add(ringGeom);

      const mainCrystal = new THREE.Mesh(mainGeom, mats.hotCoreMat);
      mainCrystal.scale.set(1, 2.35, 1);
      shrineGroup.add(mainCrystal);

      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const sat = new THREE.Mesh(shardGeom, mats.neonPureMat);
        sat.position.set(Math.cos(ang) * 0.72, (i - 1) * 0.18, Math.sin(ang) * 0.72);
        sat.scale.set(1, 1.95, 1);
        sat.rotation.z = 0.22;
        shrineGroup.add(sat);
      }

      const haloRing = new THREE.Mesh(ringGeom, mats.conduitMat);
      haloRing.rotation.x = 0.35;
      haloRing.rotation.z = 0.25;
      shrineGroup.add(haloRing);

      const phase = (x * 0.31 + z * 0.47) % (Math.PI * 2);
      this._animatedCallbacks.push((dt, elapsed) => {
        shrineGroup.rotation.y += dt * 1.15;
        shrineGroup.position.y = basePosY + Math.sin(elapsed * 2.3 + phase) * 0.18;
        haloRing.rotation.y -= dt * 1.9;
      });
      return;
    }

    if (biomeId === 'DATA_VAULT') {
      // Towering Illuminated Glass/Holo Server Monolith Bay
      for (const s of [-0.72, 0.72]) {
        this._addBox({
          x: x + (isXWall ? 0 : s),
          y: y + 2.35,
          z: z + (isXWall ? s : 0),
          w: isXWall ? 0.86 : 0.72,
          h: 3.85,
          d: isXWall ? 0.72 : 0.86,
          material: mats.alloyMat,
          collide: false,
        });
      }
      // Illuminated translucent ice-cyan holo-glass server core
      this._addBox({
        x: x + nx * 0.12,
        y: y + 2.35,
        z: z + nz * 0.12,
        w: isXWall ? 0.62 : 1.05,
        h: 3.55,
        d: isXWall ? 1.05 : 0.62,
        material: mats.holoGlassMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x: x + nx * 0.18,
        y: y + 2.35,
        z: z + nz * 0.18,
        w: isXWall ? 0.12 : 0.24,
        h: 3.25,
        d: isXWall ? 0.24 : 0.12,
        material: mats.hotCoreMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      return;
    }

    if (biomeId === 'REACTOR_CORE') {
      // Ribbed Silver-Titanium Plasma Containment Tube + Translucent Violet Sheath
      this._addBox({
        x,
        y: y + 2.3,
        z,
        w: 0.32,
        h: 3.6,
        d: 0.32,
        material: mats.hotCoreMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      this._addBox({
        x,
        y: y + 2.3,
        z,
        w: 0.66,
        h: 3.45,
        d: 0.66,
        material: mats.holoGlassMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      for (const cy of [0.85, 1.58, 2.3, 3.02, 3.74]) {
        this._addBox({
          x,
          y: y + cy,
          z,
          w: isXWall ? 0.86 : 1.15,
          h: 0.2,
          d: isXWall ? 1.15 : 0.86,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
        });
      }
      return;
    }

    if (biomeId === 'SLAG_FOUNDRY') {
      // Cooling-Crust Magma Furnace Mouth (glowing cracks, no solid white sheet) + Iron Louvers & Hazard Curb
      this._addBox({
        x: x - nx * 0.16,
        y: y + 2.2,
        z: z - nz * 0.16,
        w: isXWall ? 0.18 : 1.75,
        h: 3.3,
        d: isXWall ? 1.75 : 0.18,
        material: mats.furnaceMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
      for (let ly = 0.85; ly <= 3.55; ly += 0.45) {
        this._addBox({
          x: x + nx * 0.12,
          y: y + ly,
          z: z + nz * 0.12,
          w: isXWall ? 0.22 : 1.95,
          h: 0.18,
          d: isXWall ? 1.95 : 0.22,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
        });
      }
      return;
    }

    // NEXUS_HUB: Obsidian & Champagne-Gold Command Reliquary
    this._addBox({
      x,
      y: y + 2.25,
      z,
      w: isXWall ? 0.76 : 1.75,
      h: 3.5,
      d: isXWall ? 1.75 : 0.76,
      material: mats.alloyMat,
      collide: false,
    });
    this._addBox({
      x: x + nx * 0.36,
      y: y + 2.25,
      z: z + nz * 0.36,
      w: isXWall ? 0.08 : 1.88,
      h: 0.16,
      d: isXWall ? 1.88 : 0.08,
      material: mats.goldTrimMat,
      collide: false,
      raycast: false,
    });
    this._addBox({
      x: x + nx * 0.39,
      y: y + 2.25,
      z: z + nz * 0.39,
      w: isXWall ? 0.06 : 0.2,
      h: 2.85,
      d: isXWall ? 0.2 : 0.06,
      material: mats.conduitMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }

  /**
   * Builds monumental 3D Recessed Wall Architecture (`wallHeight = 24m`):
   *   - Outer dark stone masonry wall recessed 2.5m behind the courtyard line.
   *   - Thick 3D buttress columns (2.4m wide x 2.6m deep) protruding into the courtyard to frame
   *     real 2.5m-deep 3D architectural alcove bays with stepped stone lintels.
   *   - Intentional physical 3D recessed biome shrines inside non-door bays.
   *   - Upper Decorative Gallery Level wrapping all 4 walls at Y = +12.0 with 3D balustrades.
   */
  _buildPerimeterArchitecture(
    arenaW,
    wallHeight,
    mats,
    {
      cx = 0,
      baseY = 0,
      cz = 0,
      arenaD = null,
      openings = {},
      biomeId = 'DATA_VAULT',
      recessDepth = 2.5,
      buildUpperGallery = true,
    } = {}
  ) {
    const dSpan = arenaD || arenaW;
    const halfW = arenaW * 0.5;
    const halfD = dSpan * 0.5;
    const wallThick = 1.8;
    const subDepth = 3.8; // extends down below Y = -3.5 sunken floor

    const wallDefs = [
      {
        side: 'NORTH',
        axis: 'X',
        innerFixed: cz - halfD,
        outerFixed: cz - halfD - recessDepth - wallThick * 0.5,
        span: arenaW + (recessDepth + wallThick) * 2,
        innerSpan: arenaW,
        centerAlong: cx,
        nx: 0,
        nz: 1,
        open: openings.NORTH || null,
      },
      {
        side: 'SOUTH',
        axis: 'X',
        innerFixed: cz + halfD,
        outerFixed: cz + halfD + recessDepth + wallThick * 0.5,
        span: arenaW + (recessDepth + wallThick) * 2,
        innerSpan: arenaW,
        centerAlong: cx,
        nx: 0,
        nz: -1,
        open: openings.SOUTH || null,
      },
      {
        side: 'WEST',
        axis: 'Z',
        innerFixed: cx - halfW,
        outerFixed: cx - halfW - recessDepth - wallThick * 0.5,
        span: dSpan + recessDepth * 2,
        innerSpan: dSpan,
        centerAlong: cz,
        nx: 1,
        nz: 0,
        open: openings.WEST || null,
      },
      {
        side: 'EAST',
        axis: 'Z',
        innerFixed: cx + halfW,
        outerFixed: cx + halfW + recessDepth + wallThick * 0.5,
        span: dSpan + recessDepth * 2,
        innerSpan: dSpan,
        centerAlong: cz,
        nx: -1,
        nz: 0,
        open: openings.EAST || null,
      },
    ];

    const addOuterWallSegment = (wd, segStart, segEnd, segBottomY, segTopY) => {
      const segLen = segEnd - segStart;
      const segH = segTopY - segBottomY;
      if (segLen <= 0.15 || segH <= 0.15) return;
      const segMid = (segStart + segEnd) * 0.5;
      const segY = segBottomY + segH * 0.5;

      this._addBox({
        x: wd.axis === 'X' ? segMid : wd.outerFixed,
        y: segY,
        z: wd.axis === 'X' ? wd.outerFixed : segMid,
        w: wd.axis === 'X' ? segLen : wallThick,
        h: segH,
        d: wd.axis === 'X' ? wallThick : segLen,
        material: mats.perimeterWallMat,
      });
    };

    for (const wd of wallDefs) {
      const minA = wd.centerAlong - wd.span * 0.5;
      const maxA = wd.centerAlong + wd.span * 0.5;
      const wallBottom = baseY - subDepth;
      const wallTop = baseY + wallHeight + 0.8;

      if (!wd.open) {
        addOuterWallSegment(wd, minA, maxA, wallBottom, wallTop);
      } else {
        const doorCenter = wd.open.center;
        const doorHalf = wd.open.width * 0.5;
        const doorHeight = wd.open.height || 4.85;
        const doorBottom = wd.open.baseY !== undefined ? wd.open.baseY : baseY;
        const doorTop = Math.min(baseY + wallHeight - 1.0, doorBottom + doorHeight);

        addOuterWallSegment(wd, minA, doorCenter - doorHalf, wallBottom, wallTop);
        addOuterWallSegment(wd, doorCenter + doorHalf, maxA, wallBottom, wallTop);
        addOuterWallSegment(wd, doorCenter - doorHalf, doorCenter + doorHalf, doorTop, wallTop);

        // Tunnel cheek walls bridging the 2.5m recess depth from inner courtyard line to outer wall
        if (recessDepth > 0.2) {
          const tunnelMid = wd.innerFixed - (wd.nx !== 0 ? wd.nx : wd.nz) * (recessDepth * 0.5);
          for (const s of [-1, 1]) {
            const cheekAlong = doorCenter + s * (doorHalf + 0.9);
            this._addBox({
              x: wd.axis === 'X' ? cheekAlong : tunnelMid,
              y: doorBottom + (wallHeight * 0.5),
              z: wd.axis === 'X' ? tunnelMid : cheekAlong,
              w: wd.axis === 'X' ? 1.8 : recessDepth + 0.3,
              h: wallHeight,
              d: wd.axis === 'X' ? recessDepth + 0.3 : 1.8,
              material: mats.slateMat,
            });
          }
          // Tunnel floor slab across the 2.5m recess threshold
          this._addBox({
            x: wd.axis === 'X' ? doorCenter : tunnelMid,
            y: doorBottom - 0.5,
            z: wd.axis === 'X' ? tunnelMid : doorCenter,
            w: wd.axis === 'X' ? wd.open.width + 0.4 : recessDepth + wallThick + 0.6,
            h: 1.0,
            d: wd.axis === 'X' ? recessDepth + wallThick + 0.6 : wd.open.width + 0.4,
            material: mats.floorMat,
            castShadow: false,
          });
        }

        // Blast-door arch frame flush with inner courtyard wall face (tucked under Y = +5.5 catwalk)
        this._buildBlastDoorFrame({
          axis: wd.axis,
          x: wd.axis === 'X' ? doorCenter : wd.innerFixed - wd.nx * 0.35,
          y: doorBottom,
          z: wd.axis === 'X' ? wd.innerFixed - wd.nz * 0.35 : doorCenter,
          width: wd.open.width,
          height: doorTop - doorBottom,
          thickness: 1.35,
          mats,
        });
      }

      // 3D Recessed Alcove Floor Plinths + Thick 3D Buttress Columns dividing each wall into 3 bays
      const bayCount = 3;
      const innerStart = wd.centerAlong - wd.innerSpan * 0.5;
      const bayWidth = wd.innerSpan / bayCount;
      const buttressW = 2.35;
      const buttressD = recessDepth + 0.45;
      const buttressFixed =
        wd.innerFixed - (wd.nx !== 0 ? wd.nx : wd.nz) * (recessDepth * 0.5 - 0.15);

      for (let b = 0; b <= bayCount; b++) {
        const pierAlong = innerStart + b * bayWidth;
        const hitsDoor =
          wd.open && Math.abs(pierAlong - wd.open.center) < wd.open.width * 0.5 + 1.35;
        if (!hitsDoor) {
          this._addBox({
            x: wd.axis === 'X' ? pierAlong : buttressFixed,
            y: baseY + (wallHeight + subDepth) * 0.5 - subDepth,
            z: wd.axis === 'X' ? buttressFixed : pierAlong,
            w: wd.axis === 'X' ? buttressW : buttressD,
            h: wallHeight + subDepth,
            d: wd.axis === 'X' ? buttressD : buttressW,
            material: mats.slateMat,
          });

          // Brushed gunmetal structural tie collars on buttresses at Y = +5.5 & Y = +12.0
          for (const collarY of [5.35, 11.95]) {
            if (collarY >= wallHeight - 2.0) continue;
            this._addBox({
              x: wd.axis === 'X' ? pierAlong : wd.innerFixed + wd.nx * 0.12,
              y: baseY + collarY,
              z: wd.axis === 'X' ? wd.innerFixed + wd.nz * 0.12 : pierAlong,
              w: wd.axis === 'X' ? buttressW + 0.24 : 0.45,
              h: 0.38,
              d: wd.axis === 'X' ? 0.45 : buttressW + 0.24,
              material: mats.alloyMat,
              collide: false,
              raycast: false,
            });
          }
        }
      }

      // Populate each 2.5m-deep 3D Recessed Wall Bay (alcove floor, stepped arch lintels & recessed shrines)
      for (let b = 0; b < bayCount; b++) {
        const bayMid = innerStart + (b + 0.5) * bayWidth;
        const bayBlockedByDoor =
          wd.open && Math.abs(bayMid - wd.open.center) < wd.open.width * 0.5 + bayWidth * 0.36;
        if (bayBlockedByDoor) continue;

        const recessMidFixed =
          wd.innerFixed - (wd.nx !== 0 ? wd.nx : wd.nz) * (recessDepth * 0.5);
        const clearBaySpan = Math.max(2.4, bayWidth - buttressW + 0.2);

        // Solid alcove floor deck extending back 2.5m into the recessed bay
        this._addBox({
          x: wd.axis === 'X' ? bayMid : recessMidFixed,
          y: baseY - 0.5,
          z: wd.axis === 'X' ? recessMidFixed : bayMid,
          w: wd.axis === 'X' ? clearBaySpan : recessDepth + 0.4,
          h: 1.0,
          d: wd.axis === 'X' ? recessDepth + 0.4 : clearBaySpan,
          material: mats.floorMat,
          castShadow: false,
        });

        // Stepped Gothic/industrial alcove arch lintels at Y = +4.85, Y = +11.4, and Y = +19.2
        for (const lintelY of [4.85, 11.45, 19.2]) {
          if (lintelY >= wallHeight - 1.5) continue;
          this._addBox({
            x: wd.axis === 'X' ? bayMid : recessMidFixed,
            y: baseY + lintelY,
            z: wd.axis === 'X' ? recessMidFixed : bayMid,
            w: wd.axis === 'X' ? clearBaySpan : recessDepth * 0.88,
            h: 0.68,
            d: wd.axis === 'X' ? recessDepth * 0.88 : clearBaySpan,
            material: mats.slateMat,
            collide: false,
            raycast: false,
          });
        }

        // Place intentional physical 3D recessed biome shrines inside outer/center bays
        if (b === 1 || (wd.open && b !== 1)) {
          const shrineFixed =
            wd.innerFixed - (wd.nx !== 0 ? wd.nx : wd.nz) * (recessDepth - 0.72);
          this._buildRecessedWallShrine({
            x: wd.axis === 'X' ? bayMid : shrineFixed,
            y: baseY,
            z: wd.axis === 'X' ? shrineFixed : bayMid,
            nx: wd.nx,
            nz: wd.nz,
            biomeId,
            mats,
          });
        }
      }

      // Upper Decorative Gallery Level at Y = baseY + 12.0 (cantilevered balcony + 3D railings)
      if (buildUpperGallery && wallHeight >= 18.0) {
        const galY = baseY + 12.0;
        const galDepth = 2.2;
        const galFixed =
          wd.innerFixed + (wd.nx !== 0 ? wd.nx : wd.nz) * (galDepth * 0.5 - 0.2);

        this._addBox({
          x: wd.axis === 'X' ? wd.centerAlong : galFixed,
          y: galY - 0.22,
          z: wd.axis === 'X' ? galFixed : wd.centerAlong,
          w: wd.axis === 'X' ? arenaW : galDepth,
          h: 0.44,
          d: wd.axis === 'X' ? galDepth : dSpan,
          material: mats.platMat,
          collide: false,
          raycast: false,
        });

        const railFixed =
          wd.innerFixed + (wd.nx !== 0 ? wd.nx : wd.nz) * (galDepth - 0.32);
        const railHalfSpan = (wd.axis === 'X' ? arenaW : dSpan) * 0.5 - galDepth + 0.2;
        this._queueRailingSpan({
          axis: wd.axis,
          start: wd.centerAlong - railHalfSpan,
          end: wd.centerAlong + railHalfSpan,
          fixed: railFixed,
          y: galY,
          collide: false,
        });
      }
    }
  }

  _buildBlastDoorFrame({ axis, x, y, z, width, height, thickness, mats }) {
    const halfSpan = width * 0.5;
    const jambW = 1.05;

    for (const side of [-1, 1]) {
      const jx = axis === 'X' ? x + side * (halfSpan - jambW * 0.5) : x;
      const jz = axis === 'X' ? z : z + side * (halfSpan - jambW * 0.5);

      this._addBox({
        x: jx,
        y: y + height * 0.5,
        z: jz,
        w: axis === 'X' ? jambW : thickness,
        h: height,
        d: axis === 'X' ? thickness : jambW,
        material: mats.alloyMat,
      });

      // Narrow recessed vertical clearance indicator slit inside doorway jamb
      const lx = axis === 'X' ? x + side * (halfSpan - jambW - 0.05) : x;
      const lz = axis === 'X' ? z : z + side * (halfSpan - jambW - 0.05);
      this._addBox({
        x: lx,
        y: y + height * 0.5,
        z: lz,
        w: axis === 'X' ? 0.07 : thickness * 0.55,
        h: height - 0.9,
        d: axis === 'X' ? thickness * 0.55 : 0.07,
        material: mats.conduitMat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    // Heavy armored blast-door lintel
    this._addBox({
      x,
      y: y + height - 0.36,
      z,
      w: axis === 'X' ? width : thickness + 0.24,
      h: 0.72,
      d: axis === 'X' ? thickness + 0.24 : width,
      material: mats.alloyMat,
      collide: false,
    });
  }

  /**
   * Builds a vaulted dark-stone & gunmetal inter-chamber corridor (with optional elevation ramp),
   * sized to dock cleanly beneath the Y = +5.5 perimeter catwalks (`doorHeight = 4.85m`).
   */
  _buildCyberCorridor(cor, mats) {
    const { axis, x, z, w, d, startY, endY } = cor;
    const baseMinY = Math.min(startY, endY);
    const baseMaxY = Math.max(startY, endY);
    const ceilH = 5.4;
    const wallT = 1.5;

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

    const deltaY = endY - startY;
    if (Math.abs(deltaY) > 0.08 && axis === 'Z') {
      const rampLen = Math.min(d - 3.2, 7.6);
      const rampDirZ = deltaY > 0 ? -1 : 1;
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
        trimMaterial: mats.alloyMat,
        registerLink: true,
      });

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
          d: d + 0.8,
          material: mats.perimeterWallMat,
        });
        // Recessed low baseboard channel strip (subtle guide line, non-blinding)
        this._addBox({
          x: x + side * (w * 0.5 - 0.06),
          y: baseMaxY + 0.35,
          z,
          w: 0.08,
          h: 0.1,
          d: Math.max(1.0, d - 1.6),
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
        w: w + wallT * 2,
        h: 0.8,
        d: d + 0.8,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
      const ribCount = Math.max(2, Math.floor(d / 3.8));
      for (let i = 1; i < ribCount; i++) {
        const rz = z - d * 0.5 + (i / ribCount) * d;
        this._addBox({
          x,
          y: baseMaxY + ceilH - 0.22,
          z: rz,
          w: w - 0.1,
          h: 0.55,
          d: 0.72,
          material: mats.alloyMat,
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
          w: w + 0.8,
          h: totalWallH,
          d: wallT,
          material: mats.perimeterWallMat,
        });
      }
      this._addBox({
        x,
        y: baseMaxY + ceilH + 0.4,
        z,
        w: w + 0.8,
        h: 0.8,
        d: d + wallT * 2,
        material: mats.slateMat,
        collide: false,
        raycast: false,
      });
    }
  }

  /**
   * Builds mandatory Sunken Floor Pits / Channels (`Y = -3.5` to `0.0`) carved into the chamber floor
   * and bridged by thick heavy gunmetal walkways at `Y = 0` + walkable stepped trench escape stairs:
   *   - SLAG_FOUNDRY: Glowing animated molten magma rivers in the Y = -3.5 trench (22 DPS BURN hazard)
   *   - REACTOR_CORE: Deep violet plasma pit conduits & containment ribs
   *   - DATA_VAULT: Sunken cryonic data bus channels
   *   - ALIEN_SANCTUM: Sunken bioluminescent emerald crystal channels
   */
  _buildSunkenPitAndGroundWalkways(rm, mats, biome) {
    const { x: cx, y: by, z: cz, w: rw, d: rd, isFinal, isBossChamber, index: roomIndex } = rm;
    const halfW = rw * 0.5;
    const halfD = rd * 0.5;
    const isFoundry = biome.id === 'SLAG_FOUNDRY';
    const pitDepth = isFoundry ? 1.45 : 3.5;
    const pitFloorY = by - pitDepth;
    const curbMat = isFoundry ? mats.hazardMat : mats.alloyMat;

    // 1. Continuous Sunken Sub-Floor Slab at Y = by - 3.5 under the entire chamber
    this._addBox({
      x: cx,
      y: pitFloorY - 0.5,
      z: cz,
      w: rw + 6.0,
      h: 1.0,
      d: rd + 6.0,
      material: mats.slateMat,
      castShadow: false,
      receiveShadow: true,
    });

    // Pit outer boundary in XZ: leaves wide solid Y = 0 aprons around North/South doors & West/East 30° staircases
    const pitHalfX = isBossChamber ? 14.2 : 9.0;
    const pitHalfZ = isBossChamber ? 11.2 : 8.2;

    // 2. Solid Y = 0 Perimeter Courtyard Floor Decks framing the central pit rectangle
    const southApronD = halfD - pitHalfZ;
    const northApronD = halfD - pitHalfZ;
    const sideApronW = halfW - pitHalfX;

    this._addBox({
      x: cx,
      y: by - pitDepth * 0.5,
      z: cz + pitHalfZ + southApronD * 0.5,
      w: rw,
      h: pitDepth,
      d: southApronD,
      material: mats.floorMat,
      castShadow: false,
      receiveShadow: true,
    });
    this._addBox({
      x: cx,
      y: by - pitDepth * 0.5,
      z: cz - pitHalfZ - northApronD * 0.5,
      w: rw,
      h: pitDepth,
      d: northApronD,
      material: mats.floorMat,
      castShadow: false,
      receiveShadow: true,
    });

    // North & South pit retaining curbs (black-and-yellow hazard stripes in SLAG_FOUNDRY)
    for (const s of [-1, 1]) {
      this._addBox({
        x: cx,
        y: by + 0.08,
        z: cz + s * (pitHalfZ + 0.18),
        w: pitHalfX * 2 + 0.4,
        h: 0.16,
        d: 0.36,
        material: curbMat,
        collide: false,
        raycast: false,
      });
    }

    // West & East solid Y = 0 side decks (supporting the 30-degree staircases to Y = +5.5)
    for (const side of [-1, 1]) {
      this._addBox({
        x: cx + side * (pitHalfX + sideApronW * 0.5),
        y: by - pitDepth * 0.5,
        z: cz,
        w: sideApronW,
        h: pitDepth,
        d: pitHalfZ * 2,
        material: mats.floorMat,
        castShadow: false,
        receiveShadow: true,
      });

      this._addBox({
        x: cx + side * (pitHalfX + 0.18),
        y: by + 0.08,
        z: cz,
        w: 0.36,
        h: 0.16,
        d: pitHalfZ * 2 + 0.4,
        material: curbMat,
        collide: false,
        raycast: false,
      });
    }

    // 3. Thick Y = 0 Metal Bridge Walkways spanning across the Y = -3.5 Sunken Pit
    if (isBossChamber) {
      const daisW = 18.4;
      const daisD = 15.6;
      this._addBox({
        x: cx,
        y: by - pitDepth * 0.5,
        z: cz,
        w: daisW,
        h: pitDepth,
        d: daisD,
        material: mats.platMat,
      });
      const bridgeThick = 0.85;
      for (const s of [-1, 1]) {
        const nsSpan = pitHalfZ - daisD * 0.5;
        if (nsSpan > 0.2) {
          this._addBox({
            x: cx,
            y: by - bridgeThick * 0.5,
            z: cz + s * (daisD * 0.5 + nsSpan * 0.5),
            w: 6.8,
            h: bridgeThick,
            d: nsSpan + 0.3,
            material: mats.platMat,
          });
        }
        const ewSpan = pitHalfX - daisW * 0.5;
        if (ewSpan > 0.2) {
          this._addBox({
            x: cx + s * (daisW * 0.5 + ewSpan * 0.5),
            y: by - bridgeThick * 0.5,
            z: cz,
            w: ewSpan + 0.3,
            h: bridgeThick,
            d: 6.4,
            material: mats.platMat,
          });
        }
      }
    } else {
      const bridgeThick = 0.88;
      const nsBridgeW = 5.8;
      const ewBridgeD = 3.2;

      // North-South Primary Metal Bridge Causeway at Y = 0
      this._addBox({
        x: cx,
        y: by - bridgeThick * 0.5,
        z: cz,
        w: nsBridgeW,
        h: bridgeThick,
        d: pitHalfZ * 2 + 0.4,
        material: mats.platMat,
      });
      if (isFoundry) {
        for (const s of [-1, 1]) {
          this._addBox({
            x: cx + s * (nsBridgeW * 0.5 - 0.14),
            y: by + 0.06,
            z: cz,
            w: 0.28,
            h: 0.12,
            d: pitHalfZ * 2,
            material: mats.ironBandMat,
            collide: false,
            raycast: false,
          });
        }
      }

      this._buildUnderTrussSpan({
        axis: 'Z',
        start: cz - pitHalfZ + 0.6,
        end: cz + pitHalfZ - 0.6,
        fixed: cx - nsBridgeW * 0.46,
        topY: by - bridgeThick + 0.1,
        mats,
      });
      this._buildUnderTrussSpan({
        axis: 'Z',
        start: cz - pitHalfZ + 0.6,
        end: cz + pitHalfZ - 0.6,
        fixed: cx + nsBridgeW * 0.46,
        topY: by - bridgeThick + 0.1,
        mats,
      });

      // East-West Cross Metal Bridge Walkway at Y = 0
      this._addBox({
        x: cx,
        y: by - bridgeThick * 0.5,
        z: cz,
        w: pitHalfX * 2 + 0.4,
        h: bridgeThick,
        d: ewBridgeD,
        material: mats.platMat,
      });

      // REACTOR_CORE: Widened 7.4m x 7.4m central walkable ring-plaza around the floor-to-ceiling plasma column
      if (biome.id === 'REACTOR_CORE') {
        const coreZ = isFinal ? cz + 2.4 : cz;
        this._addBox({
          x: cx,
          y: by - bridgeThick * 0.5,
          z: coreZ,
          w: 7.4,
          h: bridgeThick,
          d: 7.4,
          material: mats.platMat,
        });
      }

      // Central structural pier rising from Y = -3.5 pit floor under the Y = 0 bridge intersection
      this._addBox({
        x: cx,
        y: pitFloorY + (pitDepth - bridgeThick) * 0.5,
        z: cz,
        w: 3.0,
        h: pitDepth - bridgeThick,
        d: 3.0,
        material: mats.slateMat,
      });

      // Walkable Stepped Trench Service Stairs climbing from Y = -3.5 back to Y = 0.0 (West & East trenches)
      for (const side of [-1, 1]) {
        const stairX = cx + side * (pitHalfX - 1.15);
        // Solid raised iron footpad at base of escape stairs in lava trenches
        this._addBox({
          x: stairX,
          y: pitFloorY + 0.12,
          z: cz + 2.2,
          w: 2.2,
          h: 0.24,
          d: 2.2,
          material: mats.platMat,
        });
        this._buildVoxelRamp({
          startX: stairX,
          startZ: isFoundry ? cz + 5.2 : cz + 3.2,
          baseY: pitFloorY,
          dirX: 0,
          dirZ: 1,
          width: 1.9,
          length: isFoundry ? 2.8 : 5.0,
          height: pitDepth,
          steps: isFoundry ? 5 : 10,
          stepMaterial: mats.platMat,
          roomIndex,
          registerLink: true,
        });
      }
    }

    // 4. Biome-Specific Glowing Sunken Rivers / Plasma Channels / Cryo Buses / Crystal Trenches at Y = -3.5
    if (isFoundry) {
      // Wide sunken magma rivers: ~70% dark basalt cooling crust (non-emissive) laced with ~30%
      // jagged red-orange → yellow-orange glowing cracks (emissiveIntensity 1.1, never a solid white sheet).
      // River top-face UVs: U across the river (X), V along its length (Z) → repeat (1, 3) keeps cells square.
      const makeLavaMat = (tex) =>
        this._trackMaterial(
          new THREE.MeshStandardMaterial({
            map: tex.map,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: tex.emissiveMap,
            bumpMap: tex.bumpMap,
            bumpScale: 0.04,
            roughnessMap: tex.roughnessMap,
            roughness: 0.85,
            metalness: 0.0,
            emissiveIntensity: 1.1,
          })
        );
      const lavaTex = this._trackTexturePair(createMoltenLavaTextures(1, 3));
      const lavaMat = makeLavaMat(lavaTex);
      const feederTex = this._trackTexturePair(createMoltenLavaTextures(6, 1));
      const feederMat = makeLavaMat(feederTex);

      const riverCentersX = isBossChamber
        ? [cx - (pitHalfX - 2.5), cx + (pitHalfX - 2.5)]
        : [cx - 5.4, cx + 5.4];
      const riverW = isBossChamber ? 4.8 : 5.4;
      const riverLen = pitHalfZ * 2 - 0.3;

      for (const tx of riverCentersX) {
        this._addBox({
          x: tx,
          y: pitFloorY + 0.12,
          z: cz,
          w: riverW,
          h: 0.22,
          d: riverLen,
          material: lavaMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        // Keep hazard AABB clear of the outer escape stair lanes (stairX = cx ± 7.85)
        const hazHalfW = Math.min(riverW * 0.38, 1.75);
        const hazBox = new THREE.Box3(
          new THREE.Vector3(tx - hazHalfW, pitFloorY - 0.1, cz - riverLen * 0.48),
          new THREE.Vector3(tx + hazHalfW, pitFloorY + 0.65, cz + riverLen * 0.48)
        );
        this.hazardZones.push({ box: hazBox, dps: 22, element: 'BURN' });
      }

      // Cross-connecting molten magma feeder channel under the North bridge span
      if (!isBossChamber) {
        this._addBox({
          x: cx,
          y: pitFloorY + 0.09,
          z: cz - 4.4,
          w: pitHalfX * 2 - 1.2,
          h: 0.16,
          d: 3.4,
          material: feederMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      // Slow viscous UV-scroll: rivers creep along their length (V), the feeder flows across (U)
      const scrollPair = (tex, axis, amount) => {
        for (const t of [tex.map, tex.emissiveMap, tex.bumpMap, tex.roughnessMap]) {
          if (t) t.offset[axis] = (t.offset[axis] + amount) % 1;
        }
      };
      this._animatedCallbacks.push((dt) => {
        scrollPair(lavaTex, 'y', dt * 0.035);
        scrollPair(feederTex, 'x', dt * 0.05);
      });
    } else {
      // Gentle flow along the conduit veins (guarded so multiple pits never double-speed the scroll)
      const veinTex = mats.channelVeinTex;
      if (veinTex && veinTex.emissiveMap && !veinTex.emissiveMap.userData.flowAnimated) {
        veinTex.emissiveMap.userData.flowAnimated = true;
        this._animatedCallbacks.push((dt) => {
          for (const t of [veinTex.map, veinTex.emissiveMap, veinTex.bumpMap, veinTex.roughnessMap]) {
            if (t) t.offset.y = (t.offset.y + dt * 0.06) % 1;
          }
        });
      }
      const trenchCentersX = isBossChamber
        ? [cx - (pitHalfX - 2.3), cx + (pitHalfX - 2.3)]
        : [cx - 6.0, cx + 6.0];
      const channelW = isBossChamber ? 2.8 : 2.6;
      const channelLen = pitHalfZ * 2 - 0.8;

      for (const tx of trenchCentersX) {
        this._addBox({
          x: tx,
          y: pitFloorY + 0.1,
          z: cz,
          w: channelW + 0.6,
          h: 0.2,
          d: channelLen,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
        });
        this._addBox({
          x: tx,
          y: pitFloorY + 0.17,
          z: cz,
          w: biome.id === 'REACTOR_CORE' ? 1.55 : 1.05,
          h: 0.16,
          d: channelLen - 0.5,
          // Dark housing + thin crisp emissive veins (data lines / jade veins / plasma filaments)
          material: mats.channelVeinMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });

        // DATA_VAULT: Translucent ice-cyan holo-glass cooling bus cover over sunken data trunk
        if (biome.id === 'DATA_VAULT') {
          this._addBox({
            x: tx,
            y: pitFloorY + 0.28,
            z: cz,
            w: 1.75,
            h: 0.08,
            d: channelLen - 0.5,
            material: mats.holoGlassMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }

        // Clamping ribs or ALIEN_SANCTUM sprouting bioluminescent emerald crystal formations
        for (let rz = cz - channelLen * 0.4; rz <= cz + channelLen * 0.4; rz += 3.4) {
          this._addBox({
            x: tx,
            y: pitFloorY + 0.25,
            z: rz,
            w: channelW + 0.72,
            h: 0.18,
            d: 0.42,
            material: mats.alloyMat,
            collide: false,
            raycast: false,
          });

          if (biome.id === 'ALIEN_SANCTUM') {
            const cg = new THREE.OctahedronGeometry(0.28, 0);
            this._disposableGeometries.add(cg);
            const cm = new THREE.Mesh(cg, mats.neonPureMat);
            cm.position.set(tx, pitFloorY + 0.72, rz + 1.1);
            cm.scale.set(1, 2.2, 1);
            cm.rotation.z = tx < cx ? 0.22 : -0.22;
            this.envGroup.add(cm);
          }
        }
      }
    }
  }

  /**
   * Builds Mandatory Second-Story Walkable Geometry (`Y = +5.5`) in Every Major Chamber:
   *   - 4.5m-wide walkable Perimeter Catwalks wrapping all 4 walls at Y = by + 5.5
   *   - 4.5m-wide walkable Central Bridge spanning across the open courtyard at Y = by + 5.5
   *   - Thick 1.2m Under-Trusses (girders + InstancedMesh Warren truss webs)
   *   - Batched InstancedMesh 3D Safety Railings along open drop edges
   *   - Twin wide walkable 30-degree staircases (rise 5.5m, run 9.6m, 16 steps) from Y = 0 to Y = +5.5
   * Returns elevated `LEDGE` spawn candidates on the second-story catwalks & central bridge.
   */
  _buildSecondStoryCatwalksAndBridge(rm, mats) {
    const candidates = [];
    const { x: cx, y: by, z: cz, w: rw, d: rd, template, isFinal, isBossChamber, index: roomIndex } = rm;
    const halfW = rw * 0.5;
    const halfD = rd * 0.5;
    const catW = 4.5;
    const catTopY = by + 5.5;
    const slabH = 0.42; // deck collider occupies [by + 5.08 .. by + 5.50] -> 5.08m headroom below!
    const slabCenterY = catTopY - slabH * 0.5;
    const innerW = halfW - catW; // e.g. 19.0 - 4.5 = 14.5m
    const innerD = halfD - catW;

    // 1. 4.5m-Wide Second-Story Perimeter Catwalks wrapping North, South, West & East walls
    // North & South full-width catwalk decks
    this._addBox({
      x: cx,
      y: slabCenterY,
      z: cz - halfD + catW * 0.5,
      w: rw,
      h: slabH,
      d: catW,
      material: mats.platMat,
    });
    this._addBox({
      x: cx,
      y: slabCenterY,
      z: cz + halfD - catW * 0.5,
      w: rw,
      h: slabH,
      d: catW,
      material: mats.platMat,
    });

    // West & East perimeter catwalk decks between North & South catwalks
    const sideCatLen = rd - catW * 2;
    for (const side of [-1, 1]) {
      this._addBox({
        x: cx + side * (halfW - catW * 0.5),
        y: slabCenterY,
        z: cz,
        w: catW,
        h: slabH,
        d: sideCatLen,
        material: mats.platMat,
      });
    }

    // Thick 1.2m Under-Trusses supporting all 4 perimeter catwalk inner edges
    this._buildUnderTrussSpan({
      axis: 'X',
      start: cx - innerW,
      end: cx + innerW,
      fixed: cz - innerD,
      topY: catTopY,
      mats,
    });
    this._buildUnderTrussSpan({
      axis: 'X',
      start: cx - innerW,
      end: cx + innerW,
      fixed: cz + innerD,
      topY: catTopY,
      mats,
    });
    this._buildUnderTrussSpan({
      axis: 'Z',
      start: cz - innerD,
      end: cz + innerD,
      fixed: cx - innerW,
      topY: catTopY,
      mats,
    });
    this._buildUnderTrussSpan({
      axis: 'Z',
      start: cz - innerD,
      end: cz + innerD,
      fixed: cx + innerW,
      topY: catTopY,
      mats,
    });

    // 2. Central 4.5m-Wide Walkable Bridge spanning across the open courtyard at Y = +5.5
    const bridgeW = 4.5;
    const bridgeAxis =
      !isFinal && !isBossChamber && (template === 'TWIN_CATWALKS' || template === 'PILLAR_LABYRINTH')
        ? 'Z'
        : 'X';
    // In Final Chambers (Cyber-Forge North Mezzanine) or Boss Citadels, offset the E-W bridge cleanly
    const bridgeOffset = isBossChamber ? -9.6 : isFinal ? 2.4 : 0.0;

    if (bridgeAxis === 'X') {
      const bz = cz + bridgeOffset;
      this._addBox({
        x: cx,
        y: slabCenterY,
        z: bz,
        w: innerW * 2 + 0.2,
        h: slabH,
        d: bridgeW,
        material: mats.platMat,
      });

      // Central widened tactical overlook bay on non-boss East-West bridges
      if (!isBossChamber) {
        this._addBox({
          x: cx,
          y: slabCenterY,
          z: bz,
          w: 6.8,
          h: slabH,
          d: 6.8,
          material: mats.platMat,
        });
      }

      for (const s of [-1, 1]) {
        this._buildUnderTrussSpan({
          axis: 'X',
          start: cx - innerW + 0.4,
          end: cx + innerW - 0.4,
          fixed: bz + s * (bridgeW * 0.46),
          topY: catTopY,
          mats,
        });
      }
    } else {
      const bx = cx;
      this._addBox({
        x: bx,
        y: slabCenterY,
        z: cz,
        w: bridgeW,
        h: slabH,
        d: innerD * 2 + 0.2,
        material: mats.platMat,
      });
      this._addBox({
        x: bx,
        y: slabCenterY,
        z: cz,
        w: 6.8,
        h: slabH,
        d: 6.8,
        material: mats.platMat,
      });

      for (const s of [-1, 1]) {
        this._buildUnderTrussSpan({
          axis: 'Z',
          start: cz - innerD + 0.4,
          end: cz + innerD - 0.4,
          fixed: bx + s * (bridgeW * 0.46),
          topY: catTopY,
          mats,
        });
      }
    }

    // 3. Twin Wide Walkable 30-Degree Staircases connecting Y = 0.0 to Y = +5.5 (16 steps, 9.6m run)
    const stairW = 3.5;
    const stairLen = 9.6; // atan(5.5 / 9.6) = 29.8 deg (~30 deg)
    const landingTopZ = bridgeAxis === 'X' && !isBossChamber ? cz + bridgeOffset + bridgeW * 0.5 : cz + 2.25;
    const landingBotZ = landingTopZ - bridgeW;
    const stairStartZ = Math.min(cz + innerD - 0.6, landingTopZ + stairLen);
    const actualStairTopZ = stairStartZ - stairLen;

    const westEastGaps = [];
    for (const side of [-1, 1]) {
      const stairCenterX = cx + side * (innerW - stairW * 0.5 - 0.08);
      const landingD = Math.max(3.6, actualStairTopZ - landingBotZ + 1.2);
      const landingCenterZ = actualStairTopZ - landingD * 0.5 + 0.4;

      // Y = +5.5 Top Landing Platform joining staircase smoothly into West/East Perimeter Catwalk & Bridge
      this._addBox({
        x: stairCenterX,
        y: slabCenterY,
        z: landingCenterZ,
        w: stairW + 0.24,
        h: slabH,
        d: landingD,
        material: mats.platMat,
      });

      this._buildVoxelRamp({
        startX: stairCenterX,
        startZ: stairStartZ,
        baseY: by,
        dirX: 0,
        dirZ: -1,
        width: stairW,
        length: stairLen,
        height: 5.5,
        steps: 16,
        stepMaterial: mats.platMat,
        trimMaterial: mats.alloyMat,
        openUnder: true,
        stringerMaterial: mats.alloyMat,
        roomIndex,
        registerLink: true,
      });

      const gapMinZ = landingCenterZ - landingD * 0.5 - 0.15;
      const gapMaxZ = landingCenterZ + landingD * 0.5 + 0.15;
      westEastGaps.push([gapMinZ, gapMaxZ]);

      // Railing on inner atrium-facing edge of the top landing (leaving bridge junction open)
      const landInnerX = stairCenterX - side * (stairW * 0.5 + 0.05);
      const landBridgeGap =
        bridgeAxis === 'X' && !isBossChamber
          ? [[cz + bridgeOffset - bridgeW * 0.55, cz + bridgeOffset + bridgeW * 0.55]]
          : [];
      this._queueRailingSpan({
        axis: 'Z',
        start: landingCenterZ - landingD * 0.5,
        end: landingCenterZ + landingD * 0.5,
        fixed: landInnerX,
        y: catTopY,
        collide: true,
        gaps: landBridgeGap,
      });
    }

    if (bridgeAxis === 'X') {
      const bz = cz + bridgeOffset;
      westEastGaps.push([bz - bridgeW * 0.55, bz + bridgeW * 0.55]);
    }

    // 4. Batched InstancedMesh 3D Safety Railings along all open Y = +5.5 Catwalk & Central Bridge edges
    const northSouthGaps =
      bridgeAxis === 'Z'
        ? [[cx - bridgeW * 0.55, cx + bridgeW * 0.55]]
        : [[-1.3 + cx, 1.3 + cx]]; // 2.6m tactical drop-down notch on North/South catwalks

    this._queueRailingSpan({
      axis: 'X',
      start: cx - innerW,
      end: cx + innerW,
      fixed: cz - innerD + 0.12,
      y: catTopY,
      collide: true,
      gaps: northSouthGaps,
    });
    this._queueRailingSpan({
      axis: 'X',
      start: cx - innerW,
      end: cx + innerW,
      fixed: cz + innerD - 0.12,
      y: catTopY,
      collide: true,
      gaps: northSouthGaps,
    });
    this._queueRailingSpan({
      axis: 'Z',
      start: cz - innerD,
      end: cz + innerD,
      fixed: cx - innerW + 0.12,
      y: catTopY,
      collide: true,
      gaps: westEastGaps,
    });
    this._queueRailingSpan({
      axis: 'Z',
      start: cz - innerD,
      end: cz + innerD,
      fixed: cx + innerW - 0.12,
      y: catTopY,
      collide: true,
      gaps: westEastGaps,
    });

    // Central Bridge side safety railings
    if (bridgeAxis === 'X') {
      const bz = cz + bridgeOffset;
      const bridgeRailGaps = !isBossChamber
        ? [
            [cx - innerW - 0.5, cx - innerW + stairW + 0.35],
            [cx + innerW - stairW - 0.35, cx + innerW + 0.5],
          ]
        : [];
      for (const s of [-1, 1]) {
        this._queueRailingSpan({
          axis: 'X',
          start: cx - innerW + 0.2,
          end: cx + innerW - 0.2,
          fixed: bz + s * (bridgeW * 0.5 - 0.12),
          y: catTopY,
          collide: true,
          gaps: [
            ...bridgeRailGaps,
            ...(!isBossChamber ? [[cx - 3.45, cx + 3.45]] : []),
          ],
        });
        if (!isBossChamber) {
          this._queueRailingSpan({
            axis: 'X',
            start: cx - 3.4,
            end: cx + 3.4,
            fixed: bz + s * (3.4 - 0.12),
            y: catTopY,
            collide: true,
            gaps: [[cx - 1.1, cx + 1.1]], // central bridge tactical drop notch
          });
        }
      }
    } else {
      for (const s of [-1, 1]) {
        this._queueRailingSpan({
          axis: 'Z',
          start: cz - innerD + 0.2,
          end: cz + innerD - 0.2,
          fixed: cx + s * (bridgeW * 0.5 - 0.12),
          y: catTopY,
          collide: true,
          gaps: [[cz - 3.45, cz + 3.45]],
        });
        this._queueRailingSpan({
          axis: 'Z',
          start: cz - 3.4,
          end: cz + 3.4,
          fixed: cx + s * (3.4 - 0.12),
          y: catTopY,
          collide: true,
          gaps: [[cz - 1.1, cz + 1.1]],
        });
      }
    }

    // 5. Register Second-Story Y = +5.5 Spawn Node Candidates (Perimeter Catwalks & Central Bridge)
    candidates.push(
      { x: cx - halfW + 2.25, y: catTopY, z: cz - 6.5, zone: 'LEDGE' },
      { x: cx + halfW - 2.25, y: catTopY, z: cz - 6.5, zone: 'LEDGE' },
      { x: cx - halfW + 2.25, y: catTopY, z: cz + 6.5, zone: 'LEDGE' },
      { x: cx + halfW - 2.25, y: catTopY, z: cz + 6.5, zone: 'LEDGE' },
      { x: cx - 6.2, y: catTopY, z: cz - halfD + 2.25, zone: 'LEDGE' },
      { x: cx + 6.2, y: catTopY, z: cz - halfD + 2.25, zone: 'LEDGE' }
    );
    if (bridgeAxis === 'X') {
      candidates.push(
        { x: cx - 5.5, y: catTopY, z: cz + bridgeOffset, zone: 'LEDGE' },
        { x: cx + 5.5, y: catTopY, z: cz + bridgeOffset, zone: 'LEDGE' },
        { x: cx, y: catTopY, z: cz + bridgeOffset, zone: 'LEDGE' }
      );
    } else {
      candidates.push(
        { x: cx, y: catTopY, z: cz - 5.5, zone: 'LEDGE' },
        { x: cx, y: catTopY, z: cz + 5.5, zone: 'LEDGE' },
        { x: cx, y: catTopY, z: cz, zone: 'LEDGE' }
      );
    }

    return candidates;
  }

  /**
   * Creates biome-distinct 3-map PBR + selective emissive materials so each sector
   * (`DATA_VAULT`, `ALIEN_SANCTUM`, `SLAG_FOUNDRY`, `REACTOR_CORE`, `NEXUS_HUB`) has its own
   * unmistakable surface color, metallic/stone response, hazard trims, and skylight glow.
   */
  _createBiomeMaterials(biome) {
    const bId = biome.id;
    const accentColor = new THREE.Color(biome.accentColor);
    const isStoneBiome = bId === 'ALIEN_SANCTUM';
    const isHighMetalBiome = bId === 'DATA_VAULT' || bId === 'REACTOR_CORE';

    // 1. Biome-distinct floor & elevated catwalk deck materials (satin roughness avoids white specular floor glare)
    const floorTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 14, 14, bId)
    );
    const floorMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: floorTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: floorTex.emissiveMap,
        emissiveIntensity: isStoneBiome ? 0.45 : 0.0,
        bumpMap: floorTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: floorTex.roughnessMap,
        roughness: isStoneBiome ? 0.82 : 0.68,
        metalness: isStoneBiome ? 0.18 : 0.38,
      })
    );

    const platTex = this._trackTexturePair(
      createFloorGrateTextures(biome.floorColor, biome.accentColor, 4, 4, bId)
    );
    const platMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: platTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: platTex.emissiveMap,
        emissiveIntensity: isStoneBiome ? 0.42 : 0.0,
        bumpMap: platTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: platTex.roughnessMap,
        roughness: isStoneBiome ? 0.74 : 0.58,
        metalness: isStoneBiome ? 0.24 : 0.48,
      })
    );

    // 2. Biome-specific perimeter walls, pillars & structural masonry/titanium blocks
    //    (emissiveIntensity <= 0.6 so walls/stone never bloom, while embedded micro-veins stay thin & crisp)
    const wallRough = isStoneBiome ? 0.86 : isHighMetalBiome ? 0.52 : 0.66;
    const wallMetal = isStoneBiome ? 0.14 : bId === 'REACTOR_CORE' ? 0.62 : bId === 'SLAG_FOUNDRY' ? 0.52 : 0.48;

    const perimeterWallTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 8, 5, bId)
    );
    const perimeterWallMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: perimeterWallTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: perimeterWallTex.emissiveMap,
        emissiveIntensity: 0.55,
        bumpMap: perimeterWallTex.bumpMap,
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: perimeterWallTex.roughnessMap,
        roughness: wallRough,
        metalness: wallMetal,
      })
    );

    const pillarTex = this._trackTexturePair(
      createCyberWallTextures(biome.wallColor, biome.accentColor, 2, 5, bId)
    );
    const pillarMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: pillarTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: pillarTex.emissiveMap,
        emissiveIntensity: 0.58,
        bumpMap: pillarTex.bumpMap,
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: pillarTex.roughnessMap,
        roughness: Math.max(0.46, wallRough - 0.04),
        metalness: Math.min(0.7, wallMetal + 0.05),
      })
    );

    const obsidianTex = this._trackTexturePair(
      createObsidianStoneTextures(biome.wallColor, 2, 2, bId, biome.accentColor)
    );
    const slateMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: obsidianTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: obsidianTex.emissiveMap,
        emissiveIntensity: isStoneBiome ? 0.6 : 0.0,
        bumpMap: obsidianTex.bumpMap,
        bumpScale: STONE_BUMP_SCALE,
        roughnessMap: obsidianTex.roughnessMap,
        roughness: wallRough,
        metalness: wallMetal,
      })
    );

    // 3. Brushed Structural Alloy (Railings, 1.2m Under-Trusses, Collars & Overhead Girders)
    const railingHex = `#${new THREE.Color('#475870').lerp(new THREE.Color(biome.wallColor), 0.35).getHexString()}`;
    const railingTex = this._trackTexturePair(createBrushedAlloyTextures(railingHex, 1, 1, bId));
    const railingMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: railingTex.map,
        bumpMap: railingTex.bumpMap,
        bumpScale: 0.028,
        roughnessMap: railingTex.roughnessMap,
        roughness: 0.4,
        metalness: 0.8,
      })
    );

    // Industrial Black & Yellow Hazard Stripe Material — reserved ONLY for low cover barricades
    // and pit-edge curb bumpers (pillar rings, collars & upper walls use `ironBandMat` instead).
    const hazardTex = this._trackTexturePair(createHazardStripeTextures(4, 1));
    const hazardMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: hazardTex.map,
        bumpMap: hazardTex.bumpMap,
        bumpScale: 0.026,
        roughnessMap: hazardTex.roughnessMap,
        roughness: 0.48,
        metalness: 0.38,
      })
    );

    // Dark Riveted Iron Band Material (soot-gradient banding for pillar rings, piston collars,
    // crane blocks & bridge edges — non-emissive so it never adds glare)
    const ironBaseHex = `#${new THREE.Color('#2e2420').lerp(new THREE.Color(biome.wallColor), 0.3).getHexString()}`;
    const ironBandTex = this._trackTexturePair(createRivetedIronBandTextures(ironBaseHex, 4, 1));
    const ironBandMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: ironBandTex.map,
        bumpMap: ironBandTex.bumpMap,
        bumpScale: 0.03,
        roughnessMap: ironBandTex.roughnessMap,
        roughness: 0.78,
        metalness: 0.55,
      })
    );

    // Translucent Louvered Light-Panel Glass (signature DATA_VAULT server monoliths & REACTOR sheaths):
    // a dim diffuser with thin LED strips so panels read as textured fixtures, not white rectangles.
    const lightPanelTex = this._trackTexturePair(createLightPanelTextures(biome.accentColor, 1, 4, bId));
    const holoGlassMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: lightPanelTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: lightPanelTex.emissiveMap,
        emissiveIntensity: 0.75,
        roughnessMap: lightPanelTex.roughnessMap,
        roughness: 0.28,
        metalness: 0.2,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
      })
    );

    // Warm Champagne-Gold Observatory Trim (signature NEXUS_HUB command deck inlay)
    const goldTrimMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#d9ab4a'),
        emissive: new THREE.Color('#ffb800'),
        emissiveIntensity: 0.3,
        roughness: 0.34,
        metalness: 0.84,
      })
    );

    // 4. Intentional Physical 3D Recessed Channel Trims, Conduits & Skylight Wells
    const trimLongTex = this._trackTexturePair(
      createEmissiveTrimTextures(biome.accentColor, biome.wallColor, 10, 1, bId)
    );
    const trimLongMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: trimLongTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: trimLongTex.emissiveMap,
        bumpMap: trimLongTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: trimLongTex.roughnessMap,
        roughness: 0.42,
        emissiveIntensity: 0.75,
        metalness: 0.76,
      })
    );

    const trimShortTex = this._trackTexturePair(
      createEmissiveTrimTextures(biome.accentColor, biome.wallColor, 3, 1, bId)
    );
    const trimShortMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: trimShortTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: trimShortTex.emissiveMap,
        bumpMap: trimShortTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: trimShortTex.roughnessMap,
        roughness: 0.42,
        emissiveIntensity: 0.75,
        metalness: 0.76,
      })
    );

    const conduitMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.78,
        roughness: 0.3,
        metalness: 0.16,
      })
    );

    const neonPureMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.92,
        roughness: 0.24,
        metalness: 0.1,
      })
    );

    const hotCoreColor = new THREE.Color(biome.accentColor).lerp(new THREE.Color('#ffffff'), 0.45);
    const hotCoreMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: hotCoreColor,
        emissive: hotCoreColor,
        emissiveIntensity: 1.5,
        roughness: 0.18,
        metalness: 0.05,
      })
    );

    const skylightRepeat = bId === 'DATA_VAULT' ? 3 : 2;
    const skylightTex = this._trackTexturePair(
      createStarfieldSkylightTextures(biome.accentColor, skylightRepeat, skylightRepeat, bId)
    );
    const skylightMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: skylightTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: skylightTex.emissiveMap,
        bumpMap: skylightTex.bumpMap,
        bumpScale: 0.024,
        roughnessMap: skylightTex.roughnessMap,
        emissiveIntensity: bId === 'ALIEN_SANCTUM' ? 0.8 : 0.7,
        roughness: 0.4,
        metalness: 0.45,
      })
    );

    // Sunken conduit "dark housing + thin crisp veins" (V runs along the channel length)
    const channelVeinTex = this._trackTexturePair(createConduitVeinTextures(biome.accentColor, 1, 4, bId));
    const channelVeinMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: channelVeinTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: channelVeinTex.emissiveMap,
        emissiveIntensity: 1.1,
        bumpMap: channelVeinTex.bumpMap,
        bumpScale: SURFACE_BUMP_SCALE,
        roughnessMap: channelVeinTex.roughnessMap,
        roughness: 0.6,
        metalness: 0.42,
      })
    );

    // Furnace-mouth / small magma inserts: cooling crust + glowing cracks (never a solid hot sheet)
    const furnaceTex = this._trackTexturePair(createMoltenLavaTextures(1, 2));
    const furnaceMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        map: furnaceTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: furnaceTex.emissiveMap,
        emissiveIntensity: 1.1,
        bumpMap: furnaceTex.bumpMap,
        bumpScale: 0.04,
        roughnessMap: furnaceTex.roughnessMap,
        roughness: 0.85,
        metalness: 0.0,
      })
    );

    return {
      biomeId: bId,
      accentColor,
      floorMat,
      platMat,
      perimeterWallMat,
      pillarMat,
      slateMat,
      railingMat,
      alloyMat: railingMat,
      hazardMat,
      ironBandMat,
      holoGlassMat,
      goldTrimMat,
      trimLongMat,
      trimShortMat,
      conduitMat,
      neonPureMat,
      hotCoreMat,
      skylightMat,
      channelVeinMat,
      furnaceMat,
      channelVeinTex,
    };
  }

  _applyBiomeAtmosphere(biome, isDungeon = false) {
    const atmos = BIOME_ATMOS_PALETTE[biome.id] || BIOME_ATMOS_PALETTE.DATA_VAULT;
    // Calibrated palette is the source of truth for the dark smoky fog & bounce tints;
    // config.js BIOMES values are only a fallback for biomes without a palette entry.
    const fogColor = new THREE.Color(atmos.fogHex || biome.fogColor);
    const lightColor = new THREE.Color(biome.lightColor);
    const skyCol = new THREE.Color(atmos.hemiSky || biome.skyColor);
    const groundBounceCol = new THREE.Color(atmos.hemiGround || biome.groundBounceColor);

    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, atmos.fogDensity);
    this.scene.environmentIntensity = SCENE_ENV_INTENSITY;

    this.ambientLight.color.copy(groundBounceCol).lerp(new THREE.Color(0x3c4658), 0.55);
    this.ambientLight.intensity = 0.36;

    this.hemiLight.color.copy(skyCol);
    this.hemiLight.groundColor.copy(groundBounceCol);
    this.hemiLight.intensity = atmos.hemiIntensity || 0.84;

    this.dirLight.color.set(atmos.dirColor || '#e8f5ff').lerp(lightColor, 0.25);
    this.dirLight.intensity = atmos.dirIntensity || 1.28;

    this.fillDirLight.color.set(atmos.fillColor || atmos.hemiSky).lerp(groundBounceCol, 0.28);
    this.fillDirLight.intensity = 0.48;

    this.rimLight.color.setHex(0xa2ceff).lerp(lightColor, 0.45);
    this.rimLight.intensity = isDungeon ? 0.52 : 0.46;

    this._configureBiomeMotes(biome, isDungeon);
  }

  _buildBiomeMotesSystem(biome) {
    this._configureBiomeMotes(biome, this.currentLayoutType === 'COMBAT');
  }

  /**
   * Builds the persistent Nexus Station interactive 3D observatory hub as a monumental,
   * brightly illuminated 24m–26m tall obsidian, gold & cyan sanctuary command deck.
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

    const arenaSize = 44;
    const wallHeight = 24.0;
    this.arenaSize = arenaSize;
    this.arenaHalfSize = arenaSize * 0.5;
    this.sectorBounds.set(
      new THREE.Vector3(-24, -4, -24),
      new THREE.Vector3(24, wallHeight + 4, 24)
    );
    this.walkableZones = [
      new THREE.Box3(new THREE.Vector3(-23.5, -4, -23.5), new THREE.Vector3(23.5, 16, 23.5)),
    ];
    this.entrySpawnPos.set(0, 0.05, 13.5);

    // Hub Observatory Command Deck Floor + Crisp Gold & Cyan Astrolabe Compass Inlay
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

    // Recessed Obsidian & Gold Command Deck Astrolabe Inlay (flush at Y = 0.02, non-colliding)
    for (const [rw, rd, mat] of [
      [8.6, 8.6, mats.goldTrimMat],
      [8.1, 8.1, mats.slateMat],
      [5.0, 5.0, mats.conduitMat],
      [4.6, 4.6, mats.platMat],
    ]) {
      this._addBox({
        x: 0,
        y: 0.015,
        z: -1.5,
        w: rw,
        h: 0.03,
        d: rd,
        material: mat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }
    // Gold & cyan floor guide lines leading from spawn to Armory, Shrine, and North Rift Mezzanine
    for (const [gx, gz, gw, gd, gmat] of [
      [0, -6.6, 0.22, 6.2, mats.goldTrimMat],
      [-6.2, -1.8, 7.6, 0.18, mats.goldTrimMat],
      [6.2, -1.8, 7.6, 0.18, mats.goldTrimMat],
    ]) {
      this._addBox({
        x: gx,
        y: 0.02,
        z: gz,
        w: gw,
        h: 0.03,
        d: gd,
        material: gmat,
        collide: false,
        raycast: false,
        castShadow: false,
      });
    }

    this._buildPerimeterArchitecture(arenaSize, wallHeight, mats, {
      biomeId: biome.id,
      recessDepth: 2.5,
      buildUpperGallery: true,
    });

    // Second-story Y = +6.2 Perimeter Balcony Catwalks in Hub (kept outside r = 17.5 so Title camera orbits unobstructed)
    const hubCatY = 6.2;
    const hubCatW = 3.6;
    const halfH = arenaSize * 0.5;
    for (const s of [-1, 1]) {
      this._addBox({
        x: 0,
        y: hubCatY - 0.2,
        z: s * (halfH - hubCatW * 0.5),
        w: arenaSize,
        h: 0.4,
        d: hubCatW,
        material: mats.platMat,
      });
      this._addBox({
        x: s * (halfH - hubCatW * 0.5),
        y: hubCatY - 0.2,
        z: 0,
        w: hubCatW,
        h: 0.4,
        d: arenaSize - hubCatW * 2,
        material: mats.platMat,
      });
      this._buildUnderTrussSpan({
        axis: 'X',
        start: -(halfH - hubCatW),
        end: halfH - hubCatW,
        fixed: s * (halfH - hubCatW),
        topY: hubCatY,
        mats,
      });
      this._buildUnderTrussSpan({
        axis: 'Z',
        start: -(halfH - hubCatW),
        end: halfH - hubCatW,
        fixed: s * (halfH - hubCatW),
        topY: hubCatY,
        mats,
      });
      this._queueRailingSpan({
        axis: 'X',
        start: -(halfH - hubCatW),
        end: halfH - hubCatW,
        fixed: s * (halfH - hubCatW - 0.12),
        y: hubCatY,
        collide: false,
      });
      this._queueRailingSpan({
        axis: 'Z',
        start: -(halfH - hubCatW),
        end: halfH - hubCatW,
        fixed: s * (halfH - hubCatW - 0.12),
        y: hubCatY,
        collide: false,
      });
    }

    this._buildVaultedAtriumCeiling(arenaSize, wallHeight, mats, biome);

    const pillarCoords = [
      [-8.2, -7.8],
      [8.2, -7.8],
      [-8.2, 6.8],
      [8.2, 3.6],
    ];
    for (const [px, pz] of pillarCoords) {
      this._buildSteppedPillar(px, pz, wallHeight, mats, 0, { biomeId: biome.id });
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
      y: northPlatY - 0.12,
      z: -11.92,
      w: 16.6,
      h: 0.22,
      d: 0.16,
      material: biome.id === 'NEXUS_HUB' ? mats.goldTrimMat : mats.alloyMat,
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
      trimMaterial: biome.id === 'NEXUS_HUB' ? mats.goldTrimMat : mats.alloyMat,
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
      trimMaterial: biome.id === 'NEXUS_HUB' ? mats.goldTrimMat : mats.alloyMat,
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
      trimMaterial: biome.id === 'NEXUS_HUB' ? mats.goldTrimMat : mats.alloyMat,
    });

    this._flushArchitecturalInstancedBatches(mats);
    this.hubController = buildNexusHub(this, mats);
    this._buildBiomeMotesSystem(biome);

    // Clear Observatory skylight & command-deck workstation fill lights
    const lightSpots = [
      { x: 0, y: 18.0, z: -1.5, color: biome.lightColor, intensity: 3.3, dist: 54 },
      { x: -10.5, y: 8.5, z: 4.5, color: '#ffd278', intensity: 2.0, dist: 32 },
      { x: 10.5, y: 8.5, z: 4.5, color: biome.accentColor, intensity: 2.0, dist: 32 },
    ];
    for (const ls of lightSpots) {
      const pl = new THREE.PointLight(new THREE.Color(ls.color), ls.intensity, ls.dist, 1.35);
      pl.position.set(ls.x, ls.y, ls.z);
      this.envGroup.add(pl);
      this._pointLights.push({ light: pl, baseIntensity: ls.intensity });
    }

    this.dirLight.target.position.set(0, 0, -2);
    this.dirLight.position.copy(this.dirLight.target.position).add(this._sunOffset);
    this._prewarmRoom();

    return biome;
  }

  /**
   * Builds a Multi-Room Connected Vertical Atrium Dungeon Sector for `depth`:
   *   - 2 to 3 (or up to 4) interconnected 38m x 38m monumental vertical chambers
   *     soaring 24m–26m high (42m x 42m for the Boss Citadel).
   *   - Mandatory sunken Y = -3.5 floor channels/pits + Y = 0 thick metal bridges,
   *     walkable Y = +5.5 perimeter catwalks + central bridge + 30° staircases + 1.2m trusses +
   *     InstancedMesh 3D railings, Y = +12.0 upper gallery, and Y = +26.0 vaulted skylight + Fresnel god-rays.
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
    this.arenaSize = 38;
    this.arenaHalfSize = 19;
    this._applyBiomeAtmosphere(biome, true);
    const mats = this._createBiomeMaterials(biome);
    this._activeMats = mats;

    const isBossRoom = cleanDepth % 5 === 0;
    const wallHeight = 24.0; // 24m walls -> 26m vaulted skylight ceiling!

    // 1. Determine connected room count deterministically from seed
    let roomCount;
    if (isBossRoom) {
      roomCount = 2; // Entry Atrium -> Monumental 42x42x26m Boss Citadel
    } else if (roomOptions && Number.isFinite(roomOptions.roomCount) && roomOptions.roomCount >= 2) {
      roomCount = Math.min(4, Math.max(2, roomOptions.roomCount));
    } else if (urlRooms >= 2 && urlRooms <= 4) {
      roomCount = urlRooms;
    } else if (cleanDepth <= 3) {
      roomCount = rng() < 0.6 ? 2 : 3;
    } else {
      const roll = rng();
      roomCount = roll < 0.35 ? 2 : roll < 0.82 ? 3 : 4;
    }

    this.currentRoomTemplateLabel = `${ROOM_TEMPLATE_LABELS[chosenTemplate] || chosenTemplate.replace('_', ' ')} · ${roomCount} CHAMBERS`;

    // 2. Plan connected vertical atrium chambers (tight 38m x 38m footprint per major chamber)
    const rooms = [];
    const corridors = [];
    let prevTemplate = chosenTemplate;

    for (let i = 0; i < roomCount; i++) {
      const isFinal = i === roomCount - 1;
      let rw;
      let rd;
      if (isBossRoom) {
        rw = i === 0 ? 38 : 42;
        rd = i === 0 ? 38 : 42;
      } else {
        rw = 38 + Math.round(rng()) * 2; // 38m to 40m tight courtyard footprint
        rd = 38 + Math.round(rng()) * 2;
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
        const corLen = isBossRoom ? 15 : 13 + Math.round(rng() * 2);
        const corW = 9.4;
        const maxShift = Math.min(8, Math.min(prev.w, rw) * 0.5 - corW * 0.5 - 5.5);
        const shift = isBossRoom ? 0 : Math.round((rng() - 0.5) * 2 * maxShift);
        rx = THREE.MathUtils.clamp(prev.x + shift, -20, 20);
        const stepUp = !isBossRoom && rng() < 0.45 ? 1.2 : 0;
        ry = prev.y + stepUp;
        rz = prev.z - prev.d * 0.5 - corLen - rd * 0.5;

        const overlapMinX = Math.max(
          prev.x - prev.w * 0.5 + corW * 0.5 + 4.8,
          rx - rw * 0.5 + corW * 0.5 + 4.8
        );
        const overlapMaxX = Math.min(
          prev.x + prev.w * 0.5 - corW * 0.5 - 4.8,
          rx + rw * 0.5 - corW * 0.5 - 4.8
        );
        const doorX = Number(((overlapMinX + overlapMaxX) * 0.5).toFixed(2));
        const corZ = (prev.z - prev.d * 0.5 + (rz + rd * 0.5)) * 0.5;

        const corridor = {
          index: i - 1,
          axis: 'Z',
          x: doorX,
          z: corZ,
          w: corW,
          d: corLen + 0.6,
          startY: prev.y,
          endY: ry,
          fromRoom: i - 1,
          toRoom: i,
        };
        corridors.push(corridor);
        prev.openings.NORTH = { center: doorX, width: corW, height: 4.85, baseY: prev.y };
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
        room.openings.SOUTH = { center: inCor.x, width: inCor.w, height: 4.85, baseY: ry };
      }
      rooms.push(room);
    }

    // 3. Optional Side Shrine / Treasure Alcove branching East or West under the Y = +5.5 catwalk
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
      const corLen = 11;
      const corD = 7.6;
      const aw = 20;
      const ad = 20;
      // Place side doorway along North-West / North-East lane (Z = hostRoom.z - 8.2), completely clear of 30° stairs
      const doorZ = hostRoom.z - 8.2;
      const ax = hostRoom.x + dirSide * (hostRoom.w * 0.5 + corLen + aw * 0.5);
      const ay = hostRoom.y;

      hostRoom.openings[sideKey] = { center: doorZ, width: corD, height: 4.85, baseY: ay };

      const sideCor = {
        index: corridors.length,
        axis: 'X',
        x: hostRoom.x + dirSide * (hostRoom.w * 0.5 + corLen * 0.5),
        z: doorZ,
        w: corLen + 0.6,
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
        wallHeight: 16.0,
        openings: {
          [oppKey]: { center: doorZ, width: corD, height: 4.85, baseY: ay },
        },
      };
    }

    this.rooms = rooms;
    this.corridors = corridors;
    this.alcoveRoom = alcove;
    this.finalRoom = rooms[rooms.length - 1];
    this.bossArenaCenter.set(this.finalRoom.x, this.finalRoom.y, this.finalRoom.z);

    // Entry player spawn on solid South courtyard deck of Room 0
    const room0 = rooms[0];
    this.entrySpawnPos.set(room0.x, room0.y + 0.05, room0.z + room0.d * 0.5 - 5.2);

    // 4. Register Walkable Zones & Overall Sector Bounds (covering Y = -4.5 up to Y = +28.0)
    this.walkableZones = [];
    const sectorBox = new THREE.Box3();
    let boxInit = false;
    const registerZone = (cx, cy, cz, zw, zd, zh = 28) => {
      const b = new THREE.Box3(
        new THREE.Vector3(cx - zw * 0.5, cy - 4.5, cz - zd * 0.5),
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

    // 5. Build Each Monumental Vertical Atrium Chamber
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      rm.bounds = registerZone(rm.x, rm.y, rm.z, rm.w + 3.4, rm.d + 3.4, rm.wallHeight + 4);

      const incomingCor = i > 0 ? corridors.find((c) => c.toRoom === i) : null;
      const triggerSouthZ = incomingCor ? incomingCor.z + 2.0 : rm.z + rm.d * 0.5;
      rm.triggerBox = new THREE.Box3(
        new THREE.Vector3(rm.x - rm.w * 0.5 - 3, rm.y - 4.5, rm.z - rm.d * 0.5 - 3),
        new THREE.Vector3(rm.x + rm.w * 0.5 + 3, rm.y + rm.wallHeight + 4, triggerSouthZ)
      );

      // A) Sunken Pit / Trench (Y = -3.5 .. 0.0) + Thick Y = 0 Gunmetal Bridge Walkways + Trench Escape Stairs
      this._buildSunkenPitAndGroundWalkways(rm, mats, biome);

      // B) 24m Tall 3D Recessed Wall Bays (2.5m deep alcoves + thick buttress piers + Y = +12.0 upper gallery)
      this._buildPerimeterArchitecture(rm.w, rm.wallHeight, mats, {
        cx: rm.x,
        baseY: rm.y,
        cz: rm.z,
        arenaD: rm.d,
        openings: rm.openings,
        biomeId: biome.id,
        recessDepth: 2.5,
        buildUpperGallery: true,
      });

      // C) Vaulted Upper Tier Stepped Arch Ribs (Y = +13.5 .. +25.2) + Recessed Skylight Oculus (Y = +26) + Fresnel God-Rays
      this._buildVaultedAtriumCeiling(rm.w, rm.wallHeight, mats, biome, {
        cx: rm.x,
        baseY: rm.y,
        cz: rm.z,
        roomD: rm.d,
      });

      // D) Second-Story Walkable Perimeter Catwalks & Central Bridge (Y = +5.5) + 1.2m Under-Trusses + 30° Staircases
      const catwalkCandidates = this._buildSecondStoryCatwalksAndBridge(rm, mats);

      // E) Final Chamber North Citadel Mezzanine (Y = +2.4, positioned forward of Y = +5.5 North Catwalk)
      if (rm.isFinal) {
        const northPlatH = 2.4;
        const mezZ = rm.z - rm.d * 0.5 + 8.6;
        this._addBox({
          x: rm.x,
          y: rm.y + northPlatH * 0.5,
          z: mezZ,
          w: 17.6,
          h: northPlatH,
          d: 7.8,
          material: mats.platMat,
        });
        this._buildVoxelRamp({
          startX: rm.x,
          startZ: mezZ + 3.9 + 4.4,
          baseY: rm.y,
          dirX: 0,
          dirZ: -1,
          width: 4.4,
          length: 4.4,
          height: northPlatH,
          steps: 7,
          stepMaterial: mats.platMat,
          trimMaterial: mats.alloyMat,
          roomIndex: rm.index,
          registerLink: true,
        });
      }

      // F) Interior Monumental Pillars, Biome Centerpieces & Tactical Cover Blocks per Template
      const templateCandidates = this._buildAtriumInteriorTemplate(rm, mats, biome, rng);

      if (biome.id === 'REACTOR_CORE') {
        this._buildCentralReactorPillar(rm, mats, rm.isBossChamber);
      }

      this._populateRoomSpawnNodes(rm, [...catwalkCandidates, ...templateCandidates]);
    }

    // 6. Build Inter-Chamber Corridors & Optional Side Shrine / Treasure Alcove
    for (const cor of corridors) {
      registerZone(cor.x, Math.min(cor.startY, cor.endY), cor.z, cor.w + 2.4, cor.d + 3.2, 12);
      this._buildCyberCorridor(cor, mats);
    }

    if (alcove) {
      registerZone(alcove.x, alcove.y, alcove.z, alcove.w + 2.0, alcove.d + 2.0, 18);
      this._addBox({
        x: alcove.x,
        y: alcove.y - 0.5,
        z: alcove.z,
        w: alcove.w + 4.0,
        h: 1.0,
        d: alcove.d + 4.0,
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
        biomeId: biome.id,
        recessDepth: 1.8,
        buildUpperGallery: false,
      });
      this._buildVaultedAtriumCeiling(alcove.w, alcove.wallHeight, mats, biome, {
        cx: alcove.x,
        baseY: alcove.y,
        cz: alcove.z,
        roomD: alcove.d,
      });

      const backDir = alcove.side === 'WEST' ? -1 : 1;
      if (spawnOverclock) {
        const ox = forceOverclock ? room0.x + 5.2 : alcove.x + backDir * 3.4;
        const oy = forceOverclock ? room0.y : alcove.y;
        const oz = forceOverclock ? room0.z + room0.d * 0.5 - 8.2 : alcove.z - 3.0;
        this._buildOverclockPylon(mats, ox, oy, oz);
      }
      this._buildSupplyCacheShrine(
        mats,
        alcove.x + backDir * 3.8,
        alcove.y,
        spawnOverclock ? alcove.z + 3.6 : alcove.z
      );
    } else if (!isBossRoom && spawnOverclock) {
      this._buildOverclockPylon(
        mats,
        room0.x + 5.2,
        room0.y,
        room0.z + room0.d * 0.5 - 8.2
      );
    }

    this.sectorBounds.copy(sectorBox);

    // 7. Flush batched 3D safety railings & 1.2m under-trusses + populate scenery & hazard canisters
    this._flushArchitecturalInstancedBatches(mats);
    this._populateSectorInstancedScenery(biome, mats, rng);
    this._populateDestructibleHazardCanisters(cleanDepth, rng);
    this._buildBiomeMotesSystem(biome);

    // 8. Pre-Allocated Biome-Tailored Focal PointLight Pools (frozen light count during combat!)
    const atmos = BIOME_ATMOS_PALETTE[biome.id] || BIOME_ATMOS_PALETTE.DATA_VAULT;
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];

      if (biome.id === 'SLAG_FOUNDRY') {
        // Blazing molten-orange lava river under-glow illuminating bridges, trusses & iron pillars from below
        const plLava = new THREE.PointLight(new THREE.Color('#ff7718'), 4.6, 40, 1.3);
        plLava.position.set(rm.x - 4.5, rm.y - 0.7, rm.z);
        this.envGroup.add(plLava);
        this._pointLights.push({ light: plLava, baseIntensity: 4.6 });

        const plSky = new THREE.PointLight(new THREE.Color(atmos.beamHex), 2.8, 48, 1.32);
        plSky.position.set(rm.x, rm.y + 17.5, rm.z);
        this.envGroup.add(plSky);
        this._pointLights.push({ light: plSky, baseIntensity: 2.8 });
      } else if (biome.id === 'REACTOR_CORE') {
        // Central floor-to-ceiling plasma column acting as the primary room light source!
        const coreZ = !rm.isBossChamber && rm.isFinal ? rm.z + 2.4 : rm.z;
        const plCoreLow = new THREE.PointLight(new THREE.Color('#f066ff'), 4.6, 46, 1.3);
        plCoreLow.position.set(rm.x, rm.y + (rm.isBossChamber ? 9.5 : 4.2), coreZ);
        this.envGroup.add(plCoreLow);
        this._pointLights.push({ light: plCoreLow, baseIntensity: 4.6 });

        const plCoreHigh = new THREE.PointLight(new THREE.Color('#d875ff'), 3.5, 50, 1.32);
        plCoreHigh.position.set(rm.x, rm.y + 15.8, coreZ);
        this.envGroup.add(plCoreHigh);
        this._pointLights.push({ light: plCoreHigh, baseIntensity: 3.5 });
      } else if (biome.id === 'ALIEN_SANCTUM') {
        // Open sunlit jade skylight pouring bright misty daylight-emerald down into the temple
        const plSunWell = new THREE.PointLight(new THREE.Color('#96ffe0'), 3.9, 54, 1.28);
        plSunWell.position.set(rm.x, rm.y + 17.0, rm.z);
        this.envGroup.add(plSunWell);
        this._pointLights.push({ light: plSunWell, baseIntensity: 3.9 });

        const plCrystal = new THREE.PointLight(new THREE.Color('#1aff9c'), 2.5, 28, 1.4);
        plCrystal.position.set(rm.x, rm.y - 1.5, rm.z);
        this.envGroup.add(plCrystal);
        this._pointLights.push({ light: plCrystal, baseIntensity: 2.5 });
      } else {
        // DATA_VAULT: Cool ice-blue overhead skylight grid + illuminated holo-server monolith fill
        const plGrid = new THREE.PointLight(new THREE.Color('#92e4ff'), 3.4, 52, 1.3);
        plGrid.position.set(rm.x, rm.y + 17.5, rm.z);
        this.envGroup.add(plGrid);
        this._pointLights.push({ light: plGrid, baseIntensity: 3.4 });

        const plHolo = new THREE.PointLight(new THREE.Color('#28ccff'), 2.5, 28, 1.4);
        plHolo.position.set(rm.x, rm.y + 2.4, rm.z);
        this.envGroup.add(plHolo);
        this._pointLights.push({ light: plHolo, baseIntensity: 2.5 });
      }

      if (rm.isFinal) {
        const mezZ = rm.z - rm.d * 0.5 + 8.6;
        const plMez = new THREE.PointLight(mats.accentColor, 2.3, 24, 1.4);
        plMez.position.set(rm.x, rm.y + 6.4, mezZ);
        this.envGroup.add(plMez);
        this._pointLights.push({ light: plMez, baseIntensity: 2.3 });
      }
    }
    if (alcove) {
      const plAlc = new THREE.PointLight(new THREE.Color('#ffc436'), 2.5, 24, 1.4);
      plAlc.position.set(alcove.x, alcove.y + 6.2, alcove.z);
      this.envGroup.add(plAlc);
      this._pointLights.push({ light: plAlc, baseIntensity: 2.5 });
    }

    // 9. Pre-allocated Room-Clear Lights + Hidden Forge/Exit Portals in the FINAL Chamber
    this._allocateRoomClearLights();
    this._prepareRoomClearSet(cleanDepth);

    this.dirLight.target.position.set(
      this.entrySpawnPos.x,
      this.entrySpawnPos.y,
      this.entrySpawnPos.z - 10
    );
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
    const isFoundry = mats.biomeId === 'SLAG_FOUNDRY';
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
      y: baseY + h + 0.05,
      z,
      w: w + 0.08,
      h: 0.1,
      d: d + 0.08,
      material: isFoundry ? mats.hazardMat : mats.alloyMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }

  /**
   * Adds monumental 24m biome-distinct interior pillars, freestanding biome focal structures,
   * and ground-level tactical cover blocks coordinated around the trenches, bridges & 30° stairs.
   */
  _buildAtriumInteriorTemplate(rm, mats, biome, rng = Math.random) {
    const candidates = [];
    const { x: cx, y: by, z: cz, wallHeight, template, isBossChamber } = rm;
    const jit = (amt = 0.25) => (rng() - 0.5) * 2 * amt;

    // 4 Monumental 24m Corner Atrium Columns planted on the solid bridge abutments clear of 30° stairs
    const pierX = isBossChamber ? 10.2 : 9.3;
    const pierZ = isBossChamber ? 8.8 : 9.4;
    const pillarCoords = [
      [cx - pierX, cz - pierZ],
      [cx + pierX, cz - pierZ],
      [cx - pierX * 0.56, cz + pierZ],
      [cx + pierX * 0.56, cz + pierZ],
    ];

    pillarCoords.forEach(([px, pz], idx) => {
      this._buildSteppedPillar(px, pz, wallHeight, mats, by, {
        hasRecessedVein: idx < 2 || template === 'PILLAR_LABYRINTH',
        biomeId: biome.id,
      });
    });

    if (template === 'PILLAR_LABYRINTH' && !isBossChamber) {
      this._buildSteppedPillar(cx - 4.2, cz - 9.4, wallHeight, mats, by, {
        hasRecessedVein: false,
        biomeId: biome.id,
      });
      this._buildSteppedPillar(cx + 4.2, cz + 9.4, wallHeight, mats, by, {
        hasRecessedVein: false,
        biomeId: biome.id,
      });
    }

    // DATA_VAULT: Freestanding 4.8m Illuminated Glass/Holo Server Monolith Spires flanking North/South plazas
    if (biome.id === 'DATA_VAULT' && !isBossChamber) {
      for (const side of [-1, 1]) {
        const mx = cx + side * 12.6;
        const mz = cz - 12.2;
        this._addBox({ x: mx, y: by + 0.22, z: mz, w: 1.9, h: 0.44, d: 1.3, material: mats.alloyMat });
        this._addBox({ x: mx, y: by + 2.45, z: mz, w: 1.5, h: 4.3, d: 0.85, material: mats.pillarMat });
        this._addBox({
          x: mx,
          y: by + 2.55,
          z: mz,
          w: 1.62,
          h: 3.75,
          d: 0.98,
          material: mats.holoGlassMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        this._addBox({
          x: mx,
          y: by + 2.55,
          z: mz,
          w: 0.26,
          h: 3.9,
          d: 1.04,
          material: mats.hotCoreMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    }

    if (!isBossChamber) {
      const coverSpots = [
        { x: cx - 1.8, z: cz + 5.2, w: 2.2, h: 1.15, d: 0.9 },
        { x: cx + 1.8, z: cz - 5.2, w: 2.2, h: 1.15, d: 0.9 },
        { x: cx - 5.2, z: cz + 11.4, w: 2.6, h: 1.15, d: 0.95 },
        { x: cx + 5.2, z: cz + 11.4, w: 2.6, h: 1.15, d: 0.95 },
      ];
      for (const cv of coverSpots) {
        this._addCoverBlock(cv.x + jit(0.2), by, cv.z + jit(0.2), cv.w, cv.h, cv.d, mats);
      }
    }

    // Ground & Bridge Y = 0 Spawn Node Candidates
    candidates.push(
      { x: cx, y: by, z: cz, zone: 'GROUND' },
      { x: cx, y: by, z: cz - 5.5, zone: 'GROUND' },
      { x: cx, y: by, z: cz + 5.5, zone: 'GROUND' },
      { x: cx - 6.0, y: by, z: cz, zone: 'GROUND' },
      { x: cx + 6.0, y: by, z: cz, zone: 'GROUND' },
      { x: cx - 5.5, y: by, z: cz - 11.5, zone: 'GROUND' },
      { x: cx + 5.5, y: by, z: cz - 11.5, zone: 'GROUND' },
      { x: cx - 16.0, y: by, z: cz - 6.0, zone: 'FLANK' },
      { x: cx + 16.0, y: by, z: cz - 6.0, zone: 'FLANK' },
      { x: cx - 16.0, y: by, z: cz + 6.0, zone: 'FLANK' },
      { x: cx + 16.0, y: by, z: cz + 6.0, zone: 'FLANK' }
    );

    return candidates;
  }

  /**
   * Validates 18–26 dynamic `spawnNodes` per chamber across BOTH `Y = 0` ground/bridges
   * AND `Y = +5.5` second-story catwalks/central bridge, ensuring solid deck support below!
   */
  _populateRoomSpawnNodes(rm, templateCandidates = []) {
    rm.spawnNodes = [];
    const { x: cx, y: by, z: cz, w: rw, d: rd } = rm;
    const halfW = rw * 0.5 - 1.8;
    const halfD = rd * 0.5 - 1.8;

    const supplementGrid = [];
    for (const fx of [-0.78, -0.45, -0.16, 0, 0.16, 0.45, 0.78]) {
      for (const fz of [-0.74, -0.46, -0.14, 0.14, 0.48, 0.74]) {
        const gx = cx + fx * (halfW - 1.2);
        const gz = cz + fz * (halfD - 1.2);
        const zone = Math.abs(fx) >= 0.44 ? 'FLANK' : 'GROUND';
        supplementGrid.push({ x: gx, y: by, z: gz, zone });
      }
    }

    const allCandidates = [...templateCandidates, ...supplementGrid];
    const probeBox = new THREE.Box3();
    const pad = 0.86;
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

      // Require a solid deck/bridge/catwalk collider directly under `cand.y` (never spawn over open sunken pits!)
      let supported = false;
      for (let i = 0; i < this.colliders.length; i++) {
        const col = this.colliders[i];
        if (
          Math.abs(col.max.y - cand.y) <= 0.11 &&
          cand.x - 0.52 >= col.min.x &&
          cand.x + 0.52 <= col.max.x &&
          cand.z - 0.52 >= col.min.z &&
          cand.z + 0.52 <= col.max.z
        ) {
          supported = true;
          break;
        }
      }
      if (!supported) continue;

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
        if (dx * dx + dz * dz < 2.7 * 2.7 && Math.abs(cand.y - prev.y) < 1.2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const relX = cand.x - cx;
      const side = relX < -3.5 ? 'LEFT' : relX > 3.5 ? 'RIGHT' : 'CENTER';
      const zone =
        cand.y > by + 1.5
          ? 'LEDGE'
          : cand.zone || (Math.abs(relX) > rw * 0.28 ? 'FLANK' : 'GROUND');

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
   * Populates batched `THREE.InstancedMesh` architectural & biome storytelling props
   * tuned for the 24m–26m tall vertical atrium footprint.
   */
  _populateSectorInstancedScenery(biome, _mats, rng) {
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

    const hasFloorSupportAt = (x, y, z, pad = 0.6) => {
      for (let i = 0; i < this.colliders.length; i++) {
        const c = this.colliders[i];
        if (
          Math.abs(c.max.y - y) <= 0.1 &&
          x - pad >= c.min.x &&
          x + pad <= c.max.x &&
          z - pad >= c.min.z &&
          z + pad <= c.max.z
        ) {
          return true;
        }
      }
      return false;
    };

    const isClearAt = (x, minY, z, halfW, halfD, height = 2.4) => {
      if (!hasFloorSupportAt(x, minY, z, Math.min(halfW, halfD) * 0.7)) return false;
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

    for (const rm of this.rooms) {
      const { x: cx, y: by, z: cz, w: rw, d: rd, wallHeight } = rm;
      const halfW = rw * 0.5;
      const halfD = rd * 0.5;

      // Upper ventilation ducts & cable trays along the Y = +10.2 & Y = +22.5 tiers
      for (const side of [-1, 1]) {
        const faceYaw = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        for (const zOff of [-10.5, 0, 10.5]) {
          batches.ventDuct.push(
            makeMatrix(cx + side * (halfW - 0.55), by + 9.4, cz + zOff, faceYaw)
          );
        }
        const trayX = cx + side * (rw * 0.24);
        for (let zOff = -halfD + 5; zOff <= halfD - 5; zOff += 8.5) {
          batches.cableTray.push(makeMatrix(trayX, by + wallHeight - 1.2, cz + zOff, Math.PI * 0.5));
        }
      }

      // Slow-Rotating High Vault Ceiling Turbines under the Y = +24 perimeter vault decks
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = cx + sx * (rw * 0.34);
          const tz = cz + sz * (rd * 0.34);
          const ty = by + wallHeight - 0.75;
          const phase = rng() * Math.PI * 2;
          const speed = (sx * sz > 0 ? 1 : -1) * (1.05 + rng() * 0.5);
          animatedTurbines.push({ x: tx, y: ty, z: tz, angle: phase, speed });
        }
      }

      // Blast-Door Status Beacons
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
          const byPos = (op.baseY ?? by) + (op.height || 4.85) - 0.55;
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

      // Supply Crates tucked neatly under the Y = +5.5 corner catwalks on solid Y = 0 floor
      const crateSpots = [
        [cx - halfW + 2.4, cz + halfD - 2.6, 0.25],
        [cx + halfW - 2.4, cz + halfD - 2.6, -0.35],
        [cx - halfW + 2.4, cz - halfD + 2.8, 0.75],
        [cx + halfW - 2.4, cz - halfD + 2.8, -0.7],
      ];
      for (const [sx, sz, syaw] of crateSpots) {
        if (rng() < 0.7 && isClearAt(sx, by, sz, 1.15, 1.15, 1.5)) {
          batches.supplyCrate.push(makeMatrix(sx, by, sz, syaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(sx - 0.88, by, sz - 0.75),
              new THREE.Vector3(sx + 0.88, by + 1.22, sz + 0.75)
            )
          );
        }
      }

      // Biome-specific props placed on solid Y = 0 perimeter bays & catwalks
      const propSpots = [
        [cx - halfW + 2.2, cz - 3.6, Math.PI * 0.5],
        [cx + halfW - 2.2, cz - 3.6, -Math.PI * 0.5],
        [cx - halfW + 2.2, cz + 4.2, Math.PI * 0.5],
        [cx + halfW - 2.2, cz + 4.2, -Math.PI * 0.5],
        [cx - 12.2, cz + halfD - 2.8, Math.PI],
        [cx + 12.2, cz + halfD - 2.8, Math.PI],
      ];

      for (const [px, pz, pyaw] of propSpots) {
        if (!isClearAt(px, by, pz, 1.05, 1.05, 4.4)) continue;

        if (biome.id === 'DATA_VAULT') {
          batches.serverMonolith.push(makeMatrix(px, by, pz, pyaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(px - 0.72, by, pz - 0.62),
              new THREE.Vector3(px + 0.72, by + 3.6, pz + 0.62)
            )
          );
        } else if (biome.id === 'ALIEN_SANCTUM') {
          if (Math.abs(px - cx) < 14.0) {
            batches.ancientPylon.push(makeMatrix(px, by, pz, pyaw));
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 0.68, by, pz - 0.68),
                new THREE.Vector3(px + 0.68, by + 4.4, pz + 0.68)
              )
            );
          } else {
            animatedCrystals.push({ x: px, y: by, z: pz, yaw: pyaw, phase: rng() * Math.PI * 2 });
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 0.72, by, pz - 0.72),
                new THREE.Vector3(px + 0.72, by + 2.3, pz + 0.72)
              )
            );
          }
        } else if (biome.id === 'SLAG_FOUNDRY') {
          if (Math.abs(px - cx) < 14.0) {
            batches.hazardBarrier.push(makeMatrix(px, by, pz, pyaw));
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 1.05, by, pz - 0.42),
                new THREE.Vector3(px + 1.05, by + 1.12, pz + 0.42)
              )
            );
          } else {
            batches.industrialPipe.push(makeMatrix(px, by, pz, pyaw));
            this.colliders.push(
              new THREE.Box3(
                new THREE.Vector3(px - 0.7, by, pz - 0.55),
                new THREE.Vector3(px + 0.7, by + 4.2, pz + 0.55)
              )
            );
          }
        } else if (biome.id === 'REACTOR_CORE') {
          batches.plasmaConduit.push(makeMatrix(px, by, pz, pyaw));
          this.colliders.push(
            new THREE.Box3(
              new THREE.Vector3(px - 0.62, by, pz - 0.62),
              new THREE.Vector3(px + 0.62, by + 4.8, pz + 0.62)
            )
          );
        }
      }

      // DATA_VAULT: Holo Data Terminal Lecterns on the Y = +5.5 North/South Catwalk Overlooks
      if (biome.id === 'DATA_VAULT') {
        for (const tx of [cx - 8.5, cx + 8.5]) {
          const tz = cz - halfD + 2.1;
          if (isClearAt(tx, by + 5.5, tz, 0.75, 0.75, 1.8)) {
            batches.dataTerminal.push(makeMatrix(tx, by + 5.5, tz, 0));
          }
        }
      }

      // High Vault Containment Ring suspended below the Y = +26 skylight oculus (at Y = +20.5)
      if (biome.id !== 'ALIEN_SANCTUM') {
        animatedRings.push({
          x: cx,
          y: by + 20.5,
          z: cz,
          phase: rm.index * 1.3,
          speed: rm.index % 2 === 0 ? 0.75 : -0.75,
          scale: 1.75,
        });
      }
    }

    // Corridor overhead cable trays & exhaust fans
    for (const cor of this.corridors) {
      const topY = Math.max(cor.startY, cor.endY);
      if (cor.axis === 'Z') {
        batches.cableTray.push(makeMatrix(cor.x - 2.1, topY + 4.85, cor.z, Math.PI * 0.5));
        batches.cableTray.push(makeMatrix(cor.x + 2.1, topY + 4.85, cor.z, Math.PI * 0.5));
        animatedTurbines.push({
          x: cor.x,
          y: topY + 5.05,
          z: cor.z,
          angle: 0,
          speed: 1.4,
        });
      } else {
        batches.cableTray.push(makeMatrix(cor.x, topY + 4.85, cor.z, 0));
      }
    }

    const propMetalMat = this._trackMaterial(
      createGunmetalMaterial(
        new THREE.Color('#47576e').lerp(new THREE.Color(biome.wallColor), 0.36).getHex()
      )
    );
    const propCarbonMat = this._trackMaterial(
      createCarbonMaterial(
        new THREE.Color('#2c3645').lerp(new THREE.Color(biome.wallColor), 0.42).getHex()
      )
    );
    const propGlowMat = this._trackMaterial(createCoreMaterial(biome.accentColor, 1.0));
    const pulseRingGlowMat = this._trackMaterial(createCoreMaterial(biome.accentColor, 1.1));
    const beaconGlowMat = this._trackMaterial(
      createCoreMaterial(biome.id === 'SLAG_FOUNDRY' ? '#ffb300' : '#ff3d57', 1.2)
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

      const updateRings = (_dt, elapsed) => {
        pulseRingGlowMat.emissiveIntensity = 0.95 + Math.sin(elapsed * 3.0) * 0.28;
        for (let i = 0; i < n; i++) {
          const r = animatedRings[i];
          const baseScale = r.scale || 1.0;
          const pulse = baseScale * (1 + Math.sin(elapsed * 2.4 + r.phase) * 0.04);
          dummy.position.set(r.x, r.y, r.z);
          dummy.rotation.set(
            Math.sin(elapsed * 1.2 + r.phase) * 0.1,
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
        beaconGlowMat.emissiveIntensity = (0.85 + Math.max(0, wave) * 0.55) * flicker;
      });
    }
  }

  /**
   * Spawns deterministic Destructible Hazard Canisters (`PYRO` & `CRYO`) across both
   * `Y = 0` bridges/courtyards and `Y = +5.5` second-story catwalks!
   */
  _populateDestructibleHazardCanisters(depth, rng) {
    this.hazardCanisters.clear();
    let nextIndex = 1;

    for (const rm of this.rooms) {
      const targetCount = rm.isBossChamber ? 4 : 3 + (rng() < 0.55 ? 1 : 0);
      const catTopY = rm.y + 5.5;
      const halfW = rm.w * 0.5;
      const candidates = [
        [rm.x - 1.9, rm.y, rm.z - 3.6],
        [rm.x + 1.9, rm.y, rm.z + 3.6],
        [rm.x - 5.2, rm.y, rm.z - 10.6],
        [rm.x + 5.2, rm.y, rm.z - 10.6],
        [rm.x - halfW + 2.2, catTopY, rm.z - 4.2],
        [rm.x + halfW - 2.2, catTopY, rm.z - 4.2],
        [rm.x - 15.6, rm.y, rm.z + 1.2],
        [rm.x + 15.6, rm.y, rm.z + 1.2],
      ];

      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = candidates[i];
        candidates[i] = candidates[j];
        candidates[j] = tmp;
      }

      let placed = 0;
      for (const [cx, cy, cz] of candidates) {
        if (placed >= targetCount) break;
        if (
          rm.index === 0 &&
          Math.hypot(cx - this.entrySpawnPos.x, cz - this.entrySpawnPos.z) < 6.8
        ) {
          continue;
        }

        // Verify solid deck support directly under canister
        let hasDeck = false;
        for (let i = 0; i < this.colliders.length; i++) {
          const c = this.colliders[i];
          if (
            Math.abs(c.max.y - cy) <= 0.09 &&
            cx - 0.45 >= c.min.x &&
            cx + 0.45 <= c.max.x &&
            cz - 0.45 >= c.min.z &&
            cz + 0.45 <= c.max.z
          ) {
            hasDeck = true;
            break;
          }
        }
        if (!hasDeck) continue;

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
            1.65 + hurtBoost + Math.sin(elapsed * speed + can.phase) * (0.3 + hurtBoost * 0.4);
        }
      });
    }
  }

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

    for (const other of this.hazardCanisters.values()) {
      if (!other.exploded && other.id !== can.id) {
        if (other.position.distanceTo(can.position) <= 4.6) {
          this.detonateHazardCanister(other.id, isRemote);
        }
      }
    }

    return { detonated: true, ...payload };
  }

  _buildSupplyCacheShrine(mats, px, py, pz) {
    this.isSupplyCacheClaimed = false;
    const goldCol = new THREE.Color('#ffb800');
    const cacheGlowMat = this._trackMaterial(createCoreMaterial('#ffb800', 1.85));
    const cacheMetalMat = this._trackMaterial(createGunmetalMaterial(0x3a4659));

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
        roughness: 0.26,
      })
    );
    const darkShrineMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x18131a,
        roughness: 0.62,
        metalness: 0.48,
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
      [0, 0.7, 0.2, 0.07],
      [0, -0.7, 0.2, 0.07],
      [0.7, 0, 0.07, 0.2],
      [-0.7, 0, 0.07, 0.2],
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

    const beamGeom = new THREE.CylinderGeometry(0.14, 0.42, 14.0, 16, 4, true);
    this._disposableGeometries.add(beamGeom);
    const beamMat = this._trackMaterial(createVolumetricGodRayMaterial(crimsonCol, 0.22));
    const overdriveBeam = new THREE.Mesh(beamGeom, beamMat);
    overdriveBeam.position.set(px, py + 9.5, pz);
    overdriveBeam.visible = false;
    overdriveBeam.userData.noAO = true;
    this.envGroup.add(overdriveBeam);

    const sign = createPortalSignSprite(
      ['OVERCLOCK PYLON [OPTIONAL]', '[E] +35% FOE SPD/DMG // 2X LOOT'],
      '#ff2a55'
    );
    sign.sprite.position.set(px, py + 4.35, pz);
    this._disposableTextures.add(sign.tex);
    this._disposableMaterials.add(sign.mat);
    this.envGroup.add(sign.sprite);

    const pylonLight = new THREE.PointLight(crimsonCol, 3.2, 11, 1.55);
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
      beamMat.uniforms.uTime.value = elapsed;

      const pulse = this.isOverclockActive
        ? 5.2 + Math.sin(elapsed * 10.0) * 1.2
        : 2.8 + Math.sin(elapsed * 4.2) * 0.7;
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

    ctrl.crimsonMat.emissiveIntensity = 2.35;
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
    ctrl.pylonLight.intensity = 0.8;
    ctrl.sign.updateLines(['OVERCLOCK PYLON [BYPASSED]', 'SECTOR ALREADY CLEARED'], '#849ab8');
  }

  /**
   * REACTOR_CORE: Massive, brightly glowing central multi-ring plasma column stretching
   * floor-to-ceiling (`Y = -3.5` pit floor to `Y = +24.8` ceiling; suspended above Boss Dais
   * on Boss Citadels with twin flanking floor-to-ceiling moat columns) and radial power conduits
   * branching outward to all 4 upper containment walls.
   */
  _buildCentralReactorPillar(rm, mats, suspended = false) {
    const { x: cx, y: by, z: cz, w: rw, d: rd, wallHeight, isFinal, isBossChamber } = rm;
    const rz = !isBossChamber && isFinal ? cz + 2.4 : cz;

    // Upper ceiling containment collar
    this._addBox({
      x: cx,
      y: by + wallHeight - 0.7,
      z: rz,
      w: 5.8,
      h: 1.4,
      d: 5.8,
      material: mats.alloyMat,
      collide: false,
    });

    const coreMinH = suspended ? 8.8 : -3.45;
    const coreH = Math.max(4.0, wallHeight - 0.7 - coreMinH);
    const coreMidY = by + coreMinH + coreH * 0.5;

    // 1. Blazing white-hot/magenta inner plasma filament + translucent outer plasma containment sheath
    this._addBox({
      x: cx,
      y: coreMidY,
      z: rz,
      w: 1.08,
      h: coreH,
      d: 1.08,
      material: mats.hotCoreMat,
      collide: !suspended,
    });
    this._addBox({
      x: cx,
      y: coreMidY,
      z: rz,
      w: 1.72,
      h: coreH - 0.2,
      d: 1.72,
      material: mats.holoGlassMat,
      collide: false,
      raycast: false,
      castShadow: false,
    });

    // 4 Sleek ribbed titanium-silver containment spines + deck collar bases
    for (const [sx, sz] of [
      [-0.86, -0.86],
      [0.86, -0.86],
      [-0.86, 0.86],
      [0.86, 0.86],
    ]) {
      this._addBox({
        x: cx + sx,
        y: coreMidY,
        z: rz + sz,
        w: 0.44,
        h: coreH + 0.3,
        d: 0.44,
        material: mats.alloyMat,
        collide: false,
      });
    }

    if (!suspended) {
      // Deck containment collars at Y = 0 and Y = +5.5 bridge intersections
      for (const deckY of [0.18, 5.68]) {
        this._addBox({
          x: cx,
          y: by + deckY,
          z: rz,
          w: 2.35,
          h: 0.36,
          d: 2.35,
          material: mats.alloyMat,
          collide: false,
        });
      }
    }

    // 2. Multi-Ring Counter-Rotating Plasma Containment Gyroscopes (clearing Y = 0 & Y = +5.5 head heights!)
    const rings = [];
    const ringHeights = suspended ? [10.4, 14.2, 18.0, 21.4] : [3.25, 8.65, 13.8, 19.2];
    ringHeights.forEach((rh, idx) => {
      const grp = new THREE.Group();
      grp.position.set(cx, by + rh, rz);
      const segs = 12;
      const radius = 2.85 + (idx % 2 === 1 ? 0.55 : 0);
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const g = new THREE.BoxGeometry(1.06, 0.38, 0.46);
        this._disposableGeometries.add(g);
        const m = new THREE.Mesh(g, i % 2 === 0 ? mats.alloyMat : mats.neonPureMat);
        m.position.set(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
        m.rotation.y = -ang;
        grp.add(m);
      }
      this.envGroup.add(grp);
      rings.push({
        grp,
        speed: (idx % 2 === 0 ? 1 : -1) * (0.9 + idx * 0.22),
        tilt: idx % 2 === 1 ? 0.18 : -0.14,
      });
    });

    // 3. Radial Power Conduits Branching Outward from Upper Column Manifolds to All 4 Upper Walls!
    const halfW = rw * 0.5;
    const halfD = rd * 0.5;
    for (const branchY of [11.6, 17.8]) {
      // Central manifold junction collar
      this._addBox({
        x: cx,
        y: by + branchY,
        z: rz,
        w: 2.9,
        h: 0.65,
        d: 2.9,
        material: mats.alloyMat,
        collide: false,
      });

      // West & East radial power conduits reaching tocx ± halfW
      for (const sx of [-1, 1]) {
        const wallX = cx + sx * halfW;
        const startX = cx + sx * 1.3;
        const spanW = Math.abs(wallX - startX);
        const midX = (startX + wallX) * 0.5;
        this._addBox({
          x: midX,
          y: by + branchY + 0.14,
          z: rz,
          w: spanW,
          h: 0.46,
          d: 0.68,
          material: mats.alloyMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
        this._addBox({
          x: midX,
          y: by + branchY - 0.16,
          z: rz,
          w: spanW,
          h: 0.24,
          d: 0.36,
          material: mats.neonPureMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }

      // North & South radial power conduits reaching to cz ± halfD
      for (const sz of [-1, 1]) {
        const wallZ = cz + sz * halfD;
        const startZ = rz + sz * 1.3;
        const spanD = Math.abs(wallZ - startZ);
        const midZ = (startZ + wallZ) * 0.5;
        if (spanD > 1.0) {
          this._addBox({
            x: cx,
            y: by + branchY + 0.14,
            z: midZ,
            w: 0.68,
            h: 0.46,
            d: spanD,
            material: mats.alloyMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
          this._addBox({
            x: cx,
            y: by + branchY - 0.16,
            z: midZ,
            w: 0.36,
            h: 0.24,
            d: spanD,
            material: mats.neonPureMat,
            collide: false,
            raycast: false,
            castShadow: false,
          });
        }
      }
    }

    // On Boss Citadels, also add twin full floor-to-ceiling auxiliary plasma columns in the East/West moat
    if (isBossChamber) {
      const auxH = wallHeight + 3.2;
      const auxMidY = by - 3.4 + auxH * 0.5;
      for (const sx of [-1, 1]) {
        const ax = cx + sx * 11.8;
        const az = cz - 5.2;
        this._addBox({
          x: ax,
          y: auxMidY,
          z: az,
          w: 0.85,
          h: auxH,
          d: 0.85,
          material: mats.hotCoreMat,
          collide: true,
        });
        this._addBox({
          x: ax,
          y: auxMidY,
          z: az,
          w: 1.38,
          h: auxH - 0.4,
          d: 1.38,
          material: mats.holoGlassMat,
          collide: false,
          raycast: false,
          castShadow: false,
        });
      }
    }

    this._animatedCallbacks.push((dt, elapsed) => {
      for (const r of rings) {
        r.grp.rotation.y += dt * r.speed;
        r.grp.rotation.z = Math.sin(elapsed * 1.4) * r.tilt;
      }
    });
  }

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
      unit.pl.intensity = 1.2;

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

  _prepareRoomClearSet(depth) {
    const mats = this._activeMats;
    const finalRm = this.finalRoom || { x: 0, y: 0, z: 0, d: 38 };
    const mezX = finalRm.x;
    const northY = finalRm.y + 2.4;
    const mezZ = finalRm.z - finalRm.d * 0.5 + 8.6;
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
    const fz = mezZ + (hasExtractOption ? 1.6 : 0.7);
    const forgeGold = new THREE.Color('#ffb800');
    const forgeCyan = new THREE.Color('#00f2ff');

    const anvilDarkMat = this._trackMaterial(createGunmetalMaterial(0x3b4659));
    const anvilCarbonMat = this._trackMaterial(createCarbonMaterial(0x181e2a));
    const forgeGlowMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: forgeGold,
        emissive: forgeGold,
        emissiveIntensity: 1.9,
        roughness: 0.24,
      })
    );
    const holoCrystalMat = this._trackMaterial(
      new THREE.MeshStandardMaterial({
        color: forgeCyan,
        emissive: forgeCyan,
        emissiveIntensity: 2.05,
        roughness: 0.18,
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

    const forgeLight = this._takeRoomClearLight('forge', forgeGold, 0, 13, 1.5);
    forgeLight.position.set(fx, northY + 2.2, fz + 0.4);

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
        x: mezX + (hasExtractOption ? -4.8 : 2.6),
        y: northY,
        z: mezZ - 1.4,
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
        x: mezX + 4.8,
        y: northY,
        z: mezZ - 1.4,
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

      const pl = this._takeRoomClearLight('portal', new THREE.Color(spec.primaryHex), 0, 14, 1.5);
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
    forge.light.intensity = 4.6;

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
      fc.forgeLight.intensity = 0.9;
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
      pc.pl.intensity = 4.5;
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
        entry.baseIntensity * (0.95 + 0.05 * Math.sin(this.elapsed * 2.8 + i * 1.4));
    }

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

    // Texel-snapped player-following directional shadow frustum across multi-story vertical atriums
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
