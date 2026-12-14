# CLAUDE.md — Voxel Abyss Engineering Rules

> **Mandatory Pre-Flight Step**: Before planning or making **any** edits to this repository, you **MUST** read [`ARCHITECTURE.md`](./ARCHITECTURE.md) and [`STATUS.md`](./STATUS.md) in full.
> Both **Claude** and **Antigravity** pair-program on `voxel-abyss`; adhering strictly to these shared contracts prevents merge conflicts, broken imports, and save-data regressions.

---

## 1. Non-Negotiable Technical Constraints

### A. Pure Vanilla ES Modules + CDN Importmap (Zero Build Step)
- This repository deploys **directly to GitHub Pages** as static files (`.nojekyll`, `index.html`, `style.css`, `src/*.js`).
- **NO `npm`**, **NO `package.json`**, **NO `node_modules`**, **NO bundlers** (Vite, Webpack, Rollup, Parcel, esbuild), and **NO TypeScript / JSX compilation step**.
- Load external runtime dependencies exclusively via browser-native `<script type="importmap">` in `index.html` and standard ES Module `import` statements (Three.js `0.187.0` via jsDelivr CDN; PeerJS via ESM CDN when implementing Phase 5).
- Always include explicit `.js` extensions on relative imports (e.g., `import { BIOMES } from './config.js';`) so native browser ESM resolution succeeds on GitHub Pages.

### B. 100% Procedural Assets — Zero External Binary Files
- **NEVER** commit, fetch, or reference external binary asset files (`.glb`, `.gltf`, `.obj`, `.fbx`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg` files, `.mp3`, `.wav`, `.ogg`).
- **3D Models & Rigs**: All 3D character, enemy, boss, weapon, and prop rigs must be procedural Three.js voxel assemblies (`BoxGeometry`, `OctahedronGeometry`, `IcosahedronGeometry`, etc.). New and extracted shared 3D rigs live in `src/models.js` (cooperating cleanly with existing procedural builders in `src/combat.js`, `src/enemies.js`, `src/hub.js`, `src/world.js`, and `src/loot.js`).
- **Textures**: All surface, grate, circuit-vein, lava, and skylight textures must be generated procedurally via HTML5 `<canvas>` (`THREE.CanvasTexture` with `THREE.NearestFilter` and `generateMipmaps = false`) in `src/textures.js`.
- **Audio**: All SFX and feedback cues must be synthesized procedurally via the Web Audio API in `src/audio.js`.

### C. Contract Stability & `localStorage` Save Compatibility
- **Never break existing public function signatures, exported constants, class method contracts, or `world.targetMeshes` `userData` schemas** (`enemyTarget`, `dummyTarget`, `isWeakpoint`) documented in `ARCHITECTURE.md`.
- If a task genuinely requires extending or changing a module contract, update all call sites **and** document the updated signature in `ARCHITECTURE.md` in the same change.
- Preserve backward compatibility with saved player profiles under `localStorage` key `'voxel_abyss_profile_v2'` (`src/gear.js`). Any new profile field must fall back gracefully when loading an existing v2 save.

### D. Strict Three.js Disposal & Render-Loop Safety
- Always track and `.dispose()` Three.js `BufferGeometry`, `Material`, and `CanvasTexture` objects—and remove dynamic meshes/lights from parent groups—during room transitions (`VoxelWorld.clearEnvironment()` in `src/world.js`), wave resets (`EnemyManager.clearAll()`), FX cleanup (`CombatController.clearActiveEffects()`), loot clears (`LootManager.clearGroundDrops()`), and remote peer disconnects.
- In `src/main.js`, always keep `requestAnimationFrame` scheduled at the top of `_loop()` so a transient error can never permanently freeze rendering, and defer mid-iteration state resets (such as `_pendingPlayerDefeat`) until entity update loops finish.
- Preserve the calibrated HDR bloom & lighting sweet spot in `src/world.js` (`toneMappingExposure = 1.0`; `UnrealBloomPass` `threshold = 0.94`, `strength = 0.32`, `radius = 0.35`; walls/stone `emissiveIntensity <= 0.6`; sunken channels as "dark housing/crust + thin emissive veins/cracks" at `~1.1`; first-person gun albedo `#181c22`/`#2b313a` with `envMapIntensity <= 0.45`) so only true white-hot cores, visors, projectiles, portals and loot beams bloom.

### E. State-Machine & Multiplayer Readiness Discipline
- Respect `GAME_STATES` (`TITLE`, `HUB`, `COMBAT`, `DRAFT`, `SUMMARY`) in `src/config.js` and `src/main.js`, including clean PointerLock release/re-acquisition around modals.
- Keep logical game events (`onShoot`, `onEnemyDamage`, `onRoomClear`, `onLootDrop`, Overclock activation, portal transitions) decoupled from Three.js scene mutations and DOM updates so Phase 5 PeerJS WebRTC co-op hooks in cleanly (see Section 4 of `ARCHITECTURE.md`).

---

## 2. Required Post-Task Handoff Workflow

At the end of **any** major feature, bugfix, or refactor task:
1. Verify zero console/syntax errors and confirm all relative ESM imports include `.js` extensions.
2. If any exports, data shapes, DOM IDs, or `localStorage` fields changed, update [`ARCHITECTURE.md`](./ARCHITECTURE.md).
3. Update [`STATUS.md`](./STATUS.md) with:
   - What was completed and which files were touched.
   - Any new quirks, edge cases, or follow-up TODOs for the next agent session.
