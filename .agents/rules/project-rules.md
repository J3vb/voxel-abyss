---
trigger: always_on
description: Voxel Abyss shared architectural rules, zero-build GitHub Pages constraints, procedural-only assets, Three.js memory disposal, and Claude/Antigravity handoff protocol.
---

# Voxel Abyss — Workspace Rules (Antigravity & Multi-Agent Mirror)

> **Mandatory Pre-Flight Step**: Before planning or editing any file in `voxel-abyss`, read [`ARCHITECTURE.md`](../../ARCHITECTURE.md) and [`STATUS.md`](../../STATUS.md) so Antigravity and Claude stay 100% aligned on exports, data contracts, style, and current progress.

---

## 1. Non-Negotiable Technical Rules

1. **Zero-Build Vanilla ES Modules + CDN Importmap (GitHub Pages Ready)**
   - `voxel-abyss` deploys directly to GitHub Pages as static files (`.nojekyll`, `index.html`, `style.css`, `src/*.js`).
   - **NO `npm`**, **NO `package.json`**, **NO `node_modules`**, **NO bundlers** (Vite, Webpack, Rollup, esbuild), and **NO TypeScript build steps**.
   - Import external libraries solely via `<script type="importmap">` in `index.html` (Three.js `0.187.0` + `three/addons/` via CDN; PeerJS via ESM CDN in Phase 5).
   - Every local ES Module import **must** include the `.js` extension (e.g., `import { GAME_STATES } from './config.js';`).

2. **Zero External Binary Assets (100% Procedural)**
   - **NEVER** add `.glb`, `.gltf`, `.obj`, `.png`, `.jpg`, `.webp`, `.mp3`, `.wav`, or `.ogg` files to the repository.
   - **3D Voxel Rigs**: All 3D models/rigs are procedural Three.js voxel hierarchies. Centralized/shared rigs (including Phase 5 co-op player rigs and extracted rigs) belong in `src/models.js`, matching the procedural voxel pattern in `src/combat.js`, `src/enemies.js`, `src/hub.js`, `src/world.js`, and `src/loot.js`.
   - **Textures**: All textures are procedural HTML5 `<canvas>` textures (`THREE.CanvasTexture`, `THREE.NearestFilter`, `generateMipmaps = false`) in `src/textures.js`.
   - **Audio**: All sound effects are synthesized via the Web Audio API in `src/audio.js`.

3. **Module Contract & `localStorage` Compatibility**
   - Never break existing public exports, method signatures, `world.targetMeshes` `userData` hooks (`enemyTarget`, `dummyTarget`, `isWeakpoint`), or `world.interactables` IDs without updating all callers **and** documenting the change in `ARCHITECTURE.md`.
   - Maintain backward compatibility for player saves stored under `localStorage` key `'voxel_abyss_profile_v2'` (`src/gear.js`). Never wipe or invalidate existing saves without a safe migration fallback in `GearManager.loadProfile()`.

4. **Leak-Free Three.js Disposal & Lighting Sweet Spot**
   - Register and `.dispose()` all dynamic `BufferGeometry`, `Material`, and `CanvasTexture` instances—and detach lights/groups—on every room transition (`VoxelWorld.clearEnvironment()` in `src/world.js`), wave clear/reset (`EnemyManager.clearAll()`), combat FX clear (`CombatController.clearActiveEffects()`), loot clear (`LootManager.clearGroundDrops()`), and remote peer disconnect.
   - Preserve the HDR post-processing & lighting calibration (`toneMappingExposure = 1.0`; `UnrealBloomPass` `threshold = 0.94`, `strength = 0.32`, `radius = 0.35`; walls/stone `emissiveIntensity <= 0.6`; sunken channels as "dark housing/crust + thin emissive veins/cracks" at `~1.1`; first-person gun albedo `#181c22`/`#2b313a` with `envMapIntensity <= 0.45`) so bloom highlights only white-hot crack cores, neon veins, visors, projectiles, portals, and loot beams.

5. **State-Machine & Phase 5 Multiplayer Discipline**
   - Follow the `GAME_STATES` state machine (`TITLE`, `HUB`, `COMBAT`, `DRAFT`, `SUMMARY`), clean PointerLock/modal transitions, and deferred mid-loop transitions (`_pendingPlayerDefeat`) in `src/main.js`.
   - Keep logical gameplay events (`onShoot`, `onEnemyDamage`, `onRoomClear`, `onLootDrop`, Overclock activation, portal travel) decoupled from Three.js rendering and DOM mutations so PeerJS WebRTC co-op hooks in cleanly without duplicating physics or UI side effects.

---

## 2. Required Post-Task Handoff

At the completion of any major task:
1. Update `ARCHITECTURE.md` if any file paths, public exports, or data contracts changed.
2. Update `STATUS.md` summarizing completed work, modified files, known quirks/TODOs, and handoff context for the next Claude or Antigravity session.
3. Keep `CLAUDE.md`, `AGENTS.md`, and `.agents/rules/project-rules.md` synchronized whenever core project rules evolve.
