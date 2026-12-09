# Voxel Abyss — Project Status & Agent Handoff Log

> **Cross-Agent Handoff Document** shared by **Claude** and **Antigravity**.
> Read this file before starting work and append/update it at the end of every major task.

---

## Current Repository State

- **Active Milestone Completed**: Phases 1–4.5 + Cyber-Voxel Visual/Model Calibration & Shared Documentation/Rule Layer
- **Next Milestone**: **Phase 5 — 2–4 Player PeerJS Co-op Multiplayer**
- **Deployment Mode**: Static Vanilla ES Modules (`index.html` + Three.js `0.187.0` CDN `importmap` + `.nojekyll`), zero build step, direct GitHub Pages deployment.
- **Save Schema Version**: `localStorage['voxel_abyss_profile_v2']` (`src/gear.js`)

---

## Completed Milestones Summary

### Phase 1 — Cyber-Voxel Skeleton, Shared Contracts & FPS Feel (`#1`)
- Established zero-build vanilla ES Module architecture (`index.html`, `style.css`, `src/config.js`, `src/main.js`, `src/world.js`, `src/combat.js`, `src/textures.js`, `src/audio.js`).
- Implemented responsive first-person kinematics: `WASD` movement, Sprint, Exo-Jump, Directional Dash (`Shift`) with camera roll tilt & FOV kick, PointerLock mouse look, and sliding AABB collision with `0.42m` step-up over voxel stairs.
- Built zero-dependency Web Audio API procedural sound synthesizer (`ProceduralAudio` in `src/audio.js`) with master dynamics limiter.

### Phase 2 — Nexus Station Hub, Persistent Gear & Cyber-Augments (`#2`)
- Built 3D **Nexus Station Observatory** (`src/hub.js`) featuring stepped voxel pillars, coffered starfield skylights, Armory & Forge Pedestal (`ARMORY_TERMINAL`), Cyber-Augment Shrine (`AUGMENT_SHRINE`), Rift Launch Portal (`RIFT_PORTAL`), and Combat Target Range with 2 chunky `VoxelTargetDummy` mechs + live rolling 3s DPS board.
- Implemented persistent `GearManager` (`src/gear.js`, `voxel_abyss_profile_v2`) with procedural Diablo-lite gear generation across 3 slots (`weapon`, `ability`, `armor`), 4 rarities (`COMMON`, `RARE`, `EPIC`, `LEGENDARY`), 8 affix types, Scrap `+1` level forging, item salvaging, and the 3-branch permanent **Cyber-Augment Matrix** (`OFFENSE`, `TECH`, `SURVIVAL`, 12 nodes total).
- Implemented `Q` Tactical Abilities (`SHOCK_GRENADE`, `PHASE_NOVA`, `AUTO_TURRET`), weapon hot-swapping (`1/2/3` & mouse wheel), and floating 3D damage numbers with gold `+CRIT` callouts.

### Phase 3 — 4-Biome Dungeon Loop, Procedural Voxel Enemies & Diablo Loot Beams (`#3`)
- Built 4-biome depth progression in `src/world.js`:
  - Depth `1–3`: `DATA_VAULT` (Electric Blue)
  - Depth `4–6`: `ALIEN_SANCTUM` (Emerald Green)
  - Depth `7–9`: `SLAG_FOUNDRY` (Molten Orange + animated `22 DPS` lava floor hazard strips)
  - Depth `10+`: `REACTOR_CORE` (Electric Violet + central counter-rotating 3-ring quantum reactor column)
- Implemented `EnemyManager` (`src/enemies.js`) with 4 procedural voxel enemy archetypes (`HOVER_DRONE`, `STALKER_HOUND`, `LASER_TURRET`, `HEAVY_GOLEM` Room Elite), collider-validated wave spawning, whisker-based obstacle flanking & depenetration, 80ms white hit-flash, elemental `CRYO`/`BURN` status effects, and gravity-affected voxel shatter deaths.
- Implemented `LootManager` (`src/loot.js`) with 3D `SCRAP` cubes, `DATA_CORE` octahedrons, `5.4m` currency magnetism, Encrypted Gear Cores with tall vertical rarity light beams, floating HUD comparison cards (`[E] Equip Now` / `[F] Send to Hub Stash`), and end-of-run `localStorage` banking (`GAME_STATES.SUMMARY`).

### Phase 4 — Roguelite Build-Crafting Layer: Cyber-Forge Blessings, Sector Bosses & Overclock Pylons (`#4`)
- Implemented `BlessingManager` (`src/blessings.js`) with **12 stackable in-run Cyber-Forge Blessings** across 4 schools (`VOLT`, `CRYO`, `PYRO`, `KINETIC`): `CHAIN_LIGHTNING` (3D jagged multi-target lightning arcs), `CRYO_SHATTER`, `THERMAL_DETONATION`, `SPLIT_CHAMBER`, `VAMPIRIC_SIPHON`, `RICOCHET_ROUNDS`, `OVERCHARGED_CORE`, `EXECUTIONER`, `STATIC_OVERLOAD`, `GLACIAL_ROUNDS`, `INFERNO_PAYLOAD`, and `SOLAR_FLARE_CORE`.
- Added end-of-room **3D Cyber-Forge Anvil** (`CYBER_FORGE_PEDESTAL`) & 3-Card Blessing Draft Modal (`GAME_STATES.DRAFT`, selectable via `1/2/3` or click) that powers up Standby Exit Rift & Safe Extraction Portals once imprinted.
- Implemented monumental `4.4m` **Sector Bosses** every 5th Depth (`THE CORE WARDEN` / `OBSIDIAN OVERLORD`) with 3 orbiting `BossShieldPylon` weakpoints, Aegis invulnerability forcefield dome, dedicated top-of-screen Boss HP & Shield HUD bar, dual-cannon 5-bolt plasma fan barrages, and telegraphed Ground-Slam expanding shockwave rings (evadable via Jump or Dash).
- Added optional risk/reward **Overclock Pylons** (`OVERCLOCK_PYLON` in 50% of non-boss rooms, or `?overclock=1`) granting enemies `+35%` speed & damage in exchange for `2x` Scrap & Encrypted Gear Core drops.

### Phase 4.5 — Exponential Scaling, Biome Enemies, Procedural Room Templates & `src/models.js` Rigs (`#5`, `#6`, `#7`)
- **Centralized 3D Voxel Rig Factory (`src/models.js`, `#6`)**: Articulated PBR voxel rigs, bump-mapped surfaces, contact shadows, `animateRig(...)` animations, and `createShatterPieces(...)` death bursts across all weapons, 8 enemy archetypes + Sector Bosses + Aegis Shield Pylons, Hub stations/dummies, Rift Portals, Cyber-Forge Anvils, and loot light beams.
- **Exponential Difficulty Scaling & 4 Elite Affixes (`#7`)**: `hp = 1.26^(depth-1)`, `dmg = 1.14^(depth-1)`, progressive projectile speed, `85%` max Crit cap, diminishing returns above stack 2 on `VAMPIRIC_SIPHON`, and 4 visible Elite Affixes from Depth 4+ (`25%–40%` of foes): `SHIELDED`, `HASTED`, `VOLATILE` (`1.2s` plasma death bomb), and `BULWARK` (`35%` frontal non-AoE reduction).
- **4 Biome-Specific Signature Enemy Archetypes (`#7`)**: `AEGIS_ORB` (`DATA_VAULT`, `50%` ally DR tether), `PHASE_BLINKER` (`ALIEN_SANCTUM`, `6–8m` blink + 3-round burst), `SLAG_BOMBARDIER` (`SLAG_FOUNDRY`, parabolic molten mortar + `1.2s` orange ground warning ring), and `SHOCK_SPIDER` (`REACTOR_CORE`, pack sprinter + `3.8m` electric pulse).
- **5 Procedural Room Layouts, Dynamic Spawn Nodes & Staggered Waves (`#7`)**: `CENTRAL_CORE`, `TWIN_CATWALKS`, `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, and `TIERED_FORTRESS` with 18–26 collider-validated `world.spawnNodes` (`>= 10m` player clearance), `0.8s` holographic warp-in beams, multi-tier ground elevation traversal, and **2 staggered waves** from Depth 4+.
- **Shared Multi-Agent Rule Layer (`#5`)**: `ARCHITECTURE.md`, `CLAUDE.md`, `.agents/rules/project-rules.md`, `AGENTS.md`, and `STATUS.md`.

### Perf — Zero-Hitch Room Clear
- **Cause found**: the ~1s freeze when the last enemy died came from `spawnRoomClearPortals()` adding 2–3 new `PointLight`s (Forge + Portals). The light count went 6 → 8, so Three.js recompiled every lit shader (10 programs) on the next frame. Measured in headless Chromium (swiftshader): room-clear frame 1.2–1.6s vs ~0.35s normal frames; after the fix the clear frame is a normal frame and 0 new shader programs compile (checked at Depth 2, 3, 5 boss, 7).
- **Fix (`src/world.js`)**: 3 pool `PointLight`s (1 Forge, 2 Portals) added at `intensity = 0` in `loadDungeonRoom()`; Forge/Portal rigs + sign sprites pre-built hidden (`_prepareRoomClearSet`); `_prewarmRoom()` runs `renderer.compile` against the composer render target and uploads sign textures; room clear now only adds colliders/interactables, raises light intensity and reveals with a 0.35s scale-up (`_popIn`). Gameplay, positions, colliders and interactables are unchanged.
- **Not changed (measured, not needed)**: loot drops add no lights (beams are emissive meshes only); `src/models.js` already caches box/cylinder geometries; enemy shatter already shares one cube geometry, and a normal kill costs ~3ms with no new shaders, so no shatter-cube pool was added.

---

## Known Quirks, Watch-Items & Open TODOs

1. **`src/models.js` Centralization Status**:
   - All weapons, all 8 enemy archetypes + Sector Bosses + Aegis Pylons, Hub Target Dummies & Vendor Terminals, Rift Portals, Cyber-Forge Anvils, and Loot Light Beams are centralized in `src/models.js`!
   - **Phase 5 Next Step**: Add the **3rd-Person Co-op Player Exosuit Rig** (`buildPlayerRig`) directly inside `src/models.js`.
2. **`GAME_STATES.TITLE` Currently Unused**:
   - `GAME_STATES.TITLE` exists in `src/config.js`, while `VoxelAbyssApp` currently boots directly into `GAME_STATES.HUB` with `#pointer-overlay` serving as the click-to-play gate. Phase 5 can either add a Co-op Comms Terminal inside Nexus Station (`HUB`) or utilize `TITLE` / a lobby modal for Host / Join Room Code flows.
3. **Inline Combat -> Damage Side Effects (Phase 5 Prep)**:
   - `CombatController._tryFireWeapon()` and `_detonateAoE()` currently apply `enemy.takeDamage()` directly during raycast/AoE evaluation, and `Math.random()` is unseeded for room Overclock Pylon spawning (`world.js`) and wave placement (`enemies.js`). Phase 5 should introduce deterministic entity IDs (`enemyId`, `pylonId`) and clean event hooks (`onShoot`, `onEnemyDamage`, `onRoomClear`, `onLootDrop`) so Host/Client PeerJS sync never diverges.
4. **Cross-Module Underscore Helpers on `VoxelWorld`**:
   - `src/hub.js` calls `world._addBox(...)`, `world._trackMaterial(...)`, and adds directly to `world._disposableGeometries`, `world._disposableMaterials`, and `world._disposableTextures`. Keep those properties/methods intact on `VoxelWorld` when refactoring `world.js`.
5. **Light Count Is Frozen During Combat**:
   - Never `add`/`remove` a light or toggle `light.visible` mid-room (see `ARCHITECTURE.md` pillar 4). Pre-add at `intensity = 0` during `loadDungeonRoom()` instead. Possible follow-up: Wave 2 enemies (Depth 4+) and first-time enemy archetypes can still compile shaders when they spawn mid-room.
6. **PointerLock Cooldown Guard**:
   - Browsers reject `canvas.requestPointerLock()` if called immediately after the user presses `Escape`. `main.js` handles this with a caught promise and an `80–90ms` fallback check that surfaces `#pointer-overlay` (`CLICK TO RESUME POINTER LOCK`). Preserve this pattern for any new Co-op Lobby modal.

---

## Next Milestone: Phase 5 — 2–4 Player PeerJS Co-op Multiplayer

- [ ] **PeerJS CDN Integration**: Add `peerjs` ESM entry to `index.html`'s `<script type="importmap">` (zero npm/bundler).
- [ ] **Network Transport & Lobby (`src/net.js` + Hub Co-op Terminal / HUD Squad Panel)**:
  - Host generates a short shareable 6-character Abyss Room Code (mapped to a deterministic PeerJS ID namespace); up to 3 clients join (`2–4` players total).
  - HUD Squad Vitals widget showing connected teammates' callsigns, Hull/Shield bars, and ready/portal status.
- [ ] **3rd-Person Procedural Co-op Player Rig (`src/models.js`)**:
  - Build articulated Cyber-Voxel Exosuit rig (visor, torso core, legs, weapon held in hands tinted by peer's equipped archetype & dominant Blessing school, floating callsign nameplate, dash trail, and muzzle tracers) with full `.dispose()` cleanup on peer disconnect.
- [ ] **Decoupled Gameplay Sync (`onShoot`, `onEnemyDamage`, `onRoomClear`, `onLootDrop`)**:
  - Client-side movement & weapon firing (`20–30 Hz` transform interpolation) for zero-latency FPS feel.
  - Host-authoritative room descriptor (`{ depth, biomeKey, hasOverclockPylon }`), enemy wave spawning & AI target selection (aggro across nearest living players), enemy/boss/pylon HP & shatter broadcasts, Overclock Pylon activation sync, independent per-player Cyber-Forge Blessing drafts, and squad Rift Portal depth transitions + downed-teammate revive / room-clear auto-revive.
