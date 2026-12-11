# Voxel Abyss — Project Status & Agent Handoff Log

> **Cross-Agent Handoff Document** shared by **Claude** and **Antigravity**.
> Read this file before starting work and append/update it at the end of every major task.

---

## Current Repository State

- **Active Milestone Completed**: **Phases 1–5 Complete** (Full 5-Phase Roadmap: FPS Core, Nexus Hub & Gear, 4-Biome Dungeon & Loot, Roguelite Blessings & Bosses, Phase 4.5 Scaling/Layouts, and **Phase 5 2–4 Player PeerJS Co-op Multiplayer**)
- **Next Milestone**: Post-Phase-5 Polish / Additional Biomes, Weapons, Bosses, or Co-op Quick-Ping Enhancements
- **Deployment Mode**: Static Vanilla ES Modules (`index.html` + Three.js `0.187.0` & PeerJS `1.5.5` CDN `importmap` + `.nojekyll`), zero build step, direct GitHub Pages deployment.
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

### Perf — Zero-Hitch Room Clear (`#8`)
- **Cause found**: the ~1s freeze when the last enemy died came from `spawnRoomClearPortals()` adding 2–3 new `PointLight`s (Forge + Portals). The light count went 6 → 8, so Three.js recompiled every lit shader (10 programs) on the next frame. Measured in headless Chromium (swiftshader): room-clear frame 1.2–1.6s vs ~0.35s normal frames; after the fix the clear frame is a normal frame and 0 new shader programs compile (checked at Depth 2, 3, 5 boss, 7).
- **Fix (`src/world.js`)**: 3 pool `PointLight`s (1 Forge, 2 Portals) added at `intensity = 0` in `loadDungeonRoom()`; Forge/Portal rigs + sign sprites pre-built hidden (`_prepareRoomClearSet`); `_prewarmRoom()` runs `renderer.compile` against the composer render target and uploads sign textures; room clear now only adds colliders/interactables, raises light intensity and reveals with a 0.35s scale-up (`_popIn`). Gameplay, positions, colliders and interactables are unchanged.
- **Not changed (measured, not needed)**: loot drops add no lights (beams are emissive meshes only); `src/models.js` already caches box/cylinder geometries; enemy shatter already shares one cube geometry, and a normal kill costs ~3ms with no new shaders, so no shatter-cube pool was added.

### Phase 5 — 2–4 Player PeerJS Co-op Multiplayer (`#9` + Co-op Hotfix)
- **Host-Authoritative WebRTC Co-op Manager (`src/network.js` + `peerjs@1.5.5` CDN `importmap`)**:
  - `hostSession(playerName)` allocates a clean 4-character room code (`va-abyss-v1-XXXX`), `joinSession(code, playerName)` connects up to 3 squadmates (`2–4` players), and `leaveSession()` gracefully tears down peers and disposes 3D remote avatars.
  - Hybrid PeerJS WebRTC DataChannels (with Google/Twilio STUN servers for cross-device internet P2P, `12s` heartbeat grace) + same-origin `BroadcastChannel` bridge (for instant `<25ms` multi-tab local P2P testing, `4s` stale eviction) + `pagehide` / `beforeunload` disconnect hooks.
  - ~20Hz player transform/vitals interpolation (`position`, `yaw`, `pitch`, `isDashing`, `downed`, `weaponId`, `elementTint`, `hp`, `shield`), guaranteed 3D Breacher avatar spawning on **both Host and Clients** (`JOIN_HELLO`, `PLAYER_STATE`, and `update()` reconciliation), and remote weapon tracer FX (`PLAYER_SHOOT`).
  - Host-authoritative `LAUNCH_RUN` (deterministic `createSeededRng` room layout seed, template, Overclock flag, depth, and frame-0 `enemySnapshot`), live 20Hz `ENEMY_SYNC` & `BOSS_SYNC` (`_isInDungeonRoom()` matching `'COMBAT'`), `ENEMY_ATTACK_FX`, `ENEMY_DAMAGE` hit claims, `OVERCLOCK_ACTIVATE`, `ROOM_CLEAR`, and `ENEMY_KILLED` (**Personal Instanced Loot** rolled locally per player in `src/loot.js`, with at least 1 guaranteed Encrypted Gear Core per cleared room and `3.85m` proximity + `6.5m` crosshair look-at `#hud-loot-card` detection).
  - Co-op `DOWNED` crawl state (`0 HP`) with a `3.25m` 3D floor revive ring (`3.0s` teammate proximity revive + distant downed-ally HUD indicator) and `SQUAD_WIPE` full-team extraction summary.
  - Safe Hub (`NEXUS_HUB`) Co-op ergonomics: `ENTER NEXUS STATION // PLAY` modal button for joined Clients, `#btn-overlay-coop` 1-click overlay shortcut, direct `#game-canvas` click-to-lock PointerLock recovery, explicit `.hud { z-index: 15 }` stacking context above `#game-canvas` (`z-index: 1`), and non-disruptive `SUMMARY -> HUB` transitions so remote Clients never lose PointerLock control or HUD visibility.
- **3rd-Person Procedural Breacher Avatar (`createPlayerAvatarRig` in `src/models.js`)**:
  - Articulated cyber-voxel Breacher character model (armored torso, glowing visor helmet, articulated walking legs, dorsal jump pack, swappable held 3D voxel weapon tinted by dominant element, floating canvas Nameplate + Shield/HP bar, and `3.0m` 3D revive ring) with full `.dispose()` GPU cleanup (and zero dynamic `PointLight` additions so mid-room peer connects/revives never trigger shader recompiles).
- **Nexus Hub Squad Terminal, Invite Links, Squad Scaling & Synced Cyber-Forge (`src/hub.js`, `src/world.js`, `src/enemies.js`, `index.html`, `style.css`, `src/main.js`)**:
  - Added `COOP_TERMINAL` beside the Rift Launch Portal on the North Mezzanine in Nexus Station, top-right `#hud-coop-pill` (`[C]` shortcut), `#hud-squad-roster`, `#coop-modal`, and `?room=XXXX` URL query parameter auto-fill + 1-click Copy Invite Link button.
  - Squad scaling (`getSquadScalingMultiplier(playerCount) = 1 + 0.55 * (playerCount - 1)`) scales dungeon wave size and Boss/Elite HP dynamically.
  - Synchronized End-of-Room Cyber-Forge Blessing Drafts (`FORGE_SYNC`) showing `"Waiting for Squad (X/Y Ready)..."` until every connected player selects their local 1-of-3 blessing and the Exit Rift Portal opens.
  - Zero-click solo startup preserved (`100%` identical solo flow when not hosting/joining).

### Main Menu, Pause Menu & Persistent Settings
- **Main Menu (`GAME_STATES.TITLE`)**: the game now boots into `#main-menu` over the live Nexus Hub with a slow camera orbit (HUD and viewmodel hidden). Buttons: SINGLE PLAYER, HOST MULTIPLAYER (creates the room, shows the 4-char code with Copy Code / Copy Invite Link, then ENTER NEXUS STATION), JOIN MULTIPLAYER (inline code + callsign, CONNECT with status feedback, pre-filled from `?room=XXXX`), SETTINGS and CONTROLS (inline keybind list). Phase/debug labels removed from the title card.
- **Pause menu (`#pointer-overlay`)**: shows when PointerLock is lost mid-session with RESUME, SETTINGS and RETURN TO MAIN MENU. Returning mid-run or while in a squad needs a second click; run loot is banked and the squad is left. In live co-op the title reads MENU and the game keeps running.
- **Settings (`src/settings.js`, `#settings-modal`, `localStorage['voxel_abyss_settings_v1']`)**: mouse sensitivity (`0.2–2.5x`), FOV (`70–110°`), audio volume (`0–100%`, master gain), effects quality (`HIGH` = calibrated bloom + shadows + up to 2x pixel ratio; `LOW` = no bloom, no sun shadows, 1x pixel ratio). Applied live via `combat.setMouseSensitivity/setBaseFov`, `audio.setMasterVolume`, `world.setGraphicsQuality`.
- **Keys**: gameplay keys (`E`, `F`, `C`, `B`, movement) now only work while PointerLock is held, so nothing opens behind a menu. `ESC` closes any modal and shows the Pause menu.
- **Files**: `index.html`, `style.css`, `src/main.js`, `src/config.js`, `src/settings.js` (new), `src/combat.js`, `src/world.js`, `src/audio.js`, `ARCHITECTURE.md`.
- **Verified headless (Chromium/swiftshader)**: zero console errors; settings persist across reload; `?depth=2` + switching to LOW mid-run + room clear compiles 0 new shader programs at the clear and keeps the light count fixed; host/join via the menu (BroadcastChannel bridge) and a host launch pulls a client off the Main Menu into the run.

### Two-Tier `68m x 68m` Vertical Arenas, Coffered Ceilings & `THREE.InstancedMesh` Biome Scenery
- **Two-Tier `~1.5x` Dungeon Scale (`68m x 68m` vs `46m` Hub) & Walkable Verticality (`src/world.js`)**:
  - Expanded dungeon rooms to `68m x 68m` (`world.arenaSize = 68`, `world.arenaHalfSize = 34`, calibrated directional shadow frustum & `0.62x` `FogExp2`) while leaving `loadHub()` untouched at `46m x 46m`.
  - Built a two-tier vertical arena architecture: a lower `Y = 0.0` combat pit / sub-floor trench network (with a zero-seam safety floor collider beneath open-lattice instanced steel grates, glowing sub-floor conduits, sunken molten channels in `SLAG_FOUNDRY`, and a `-3.2m` deep grated singularity energy pit in `REACTOR_CORE`) bordered by `360°` elevated `Y = 2.40m` perimeter catwalks and the North Citadel Overlook (`z in [-34.0, -11.2]`, preserving `?depth=3&forge=1` QA spawns and `main.js` `(0, 0.05, 15.5)` breach entries).
  - Connected lower pit and upper catwalks via `6` shared `12`-step walkable stair ramps (`0.20m` rise/step `<= 0.42m` `STEP_HEIGHT`, dash-safe even at `28 m/s`: Twin North Grand Stairs at `x = ±6.4`, Twin South Breach Ramps at `x = ±6.4`, and West/East Side-Hugging Flank Ramps at `x = ±16.6` onto railed balcony landings) plus hollow-underneath walkable **Overhead Skybridges** (`min.y = 2.18m` for `0.40m` sprint clearance above `1.78m` player head underneath; `max.y = 2.52m` for seamless `0.12m` step onto bridge decks and `<= 2.65m` `loot.js` drop landing compatibility).
  - Upgraded all 5 `ROOM_TEMPLATES` (`CENTRAL_CORE`, `TWIN_CATWALKS`, `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, `TIERED_FORTRESS`) to `68m` two-tier vertical layouts driven strictly by deterministic `createSeededRng` (`rng`) for exact PeerJS Co-op Host/Client geometry, collider, hazard, and `32`-node multi-tier `spawnNodes` parity.
- **Recessed Coffered Skylight Ceilings & Overhead Framing (`src/world.js`)**:
  - Replaced flat dungeon ceilings with a `4 x 4` grid of exposed structural box-girder ceiling ribs (`Y = 14.4m`), `3 x 3` deep stepped coffered skylight wells recessed up to `Y = 16.25m` with cross-mullion louver bars, skylight vault panels, downward volumetric light shafts, and 12 seeded instanced catenary hanging overhead cable bundles with ceiling clamp brackets.
- **Dense `THREE.InstancedMesh` Architecture & 4 Biome Centerpieces (`src/world.js`)**:
  - Added `InstancedBatchBuilder` (`box`, `cyl`, `oct` unit geometries) batching hundreds of repeating structural/prop elements—segmented `0.90m` catwalk/bridge safety railings, `24` stepped perimeter wall buttresses + flying struts, stepped pillar plinths/collar bands/capitals, sub-floor grates, ceiling coffers/cables, and 10–14 multi-tier supply crate clusters—into `19–22` `THREE.InstancedMesh` batches (`~83` 3D scene draw calls during active combat, `~21.6k–23.9k` triangles, full `.dispose()` in `clearEnvironment()`).
  - Built 4 biome-specific architectural centerpieces:
    - `DATA_VAULT`: 13 towering Blade-Server Mainframe Monoliths with instanced cyan/electric-blue LED telemetry arrays inside perimeter wall alcoves.
    - `ALIEN_SANCTUM`: 8 recessed Obsidian Ritual Alcove Shrines housing levitating, rotating multi-faceted Emerald Xeno-Crystal clusters & wireframe glyph rings.
    - `SLAG_FOUNDRY`: sunken animated glowing molten slag channels (`22 DPS`, `BURN`, collider-filtered), heavy overhead flanged smelt-pipes feeding 10 wall smelting crucibles, and instanced amber-chevron industrial hazard barriers.
    - `REACTOR_CORE`: `-3.2m` deep glowing violet singularity pit under open floor grates + towering full-height (`14.4m`) counter-rotating multi-ring plasma reactor column with 4 vertical energy conduit pylons and 8 radial ceiling power conduits (suspended overhead on Depth `10n` Boss rooms to keep the central Boss court clear).
- **Multi-Tier Enemy Pathing, Bounds & Flying Altitude Adaptation (`src/enemies.js`)**:
  - Replaced hardcoded `20.8 / 19.6 / 18.5` arena clamps and spawn filters with dynamic `world.arenaHalfSize`.
  - Added `_sampleWalkableElevationAt(nx, nz)` so obstacle lookahead and wide-radius elites/bosses (`HEAVY_GOLEM`, `SECTOR_BOSS`) sample progressive stair-step elevation up `12`-step ramps instead of treating step 3+ as a blocking wall, and adapted flying enemies (`HOVER_DRONE`, `AEGIS_ORB`) to glide smoothly between `Y = 0` pit altitude and `Y = 2.40..2.52m` catwalk/skybridge elevation.
- **Verified Headless (Chromium WebGL / SwiftShader)**:
  - `0` console errors, `0` page errors across all 4 biomes & 5 templates; deterministic room rebuild parity (`deterministicMatch: true`); frozen scene light count across room clear (`19 -> 19`); `1.76 ms` average JS simulation tick (`< 11%` of `16.67 ms` 60 FPS frame budget) with active Depth 8 wave; clean sprint & `28 m/s` dash climbs on North/South/Flank ramps, skybridge overpass (`y = 2.52`) & underpass sprint (`y = 0`), `-3.2m` Reactor Core pit grate walk (`minPitY = 0.0005`), and ground/elite/flying enemy vertical ramp traversal to `y = 2.40`.

### Item Locking, 4-Weapon Loadout & Rift Deployment
- **Armory (`src/gear.js`, `src/main.js`, `index.html`, `style.css`)**: removed the `+500 Scrap / +5 Cores / Roll Test Loot` button (`grantTestSupplyDrop()` stays for QA). Every item card has a 🔒/🔓 lock toggle (`GearItem.isLocked`, saved). Locked items can't be sold one by one or in bulk. New bulk sell bar (`SELL ALL COMMON / RARE / EPIC`) shows the item count, then needs a second click within 4s that shows the Scrap total. Bulk and single selling always skip equipped items and every loadout weapon. Legendary has no bulk button on purpose.
- **4-weapon loadout**: new `profile.loadout` (max `MAX_WEAPON_LOADOUT = 4`). The bug: `getEquippedWeaponsList()` returned every stash weapon, so `1–3` and the mouse wheel cycled through the whole stash. It now returns the loadout. Keys `1–4` pick a slot (empty slots do nothing), the wheel wraps within the loadout, and `#hud-weapon-slots` shows 4 chips with the active one lit. The Armory has a WEAPON LOADOUT panel (SET ACTIVE / REMOVE). Equipping a 5th weapon replaces the active slot.
- **Hub-only equipping**: `gear.setEquipLocked(true)` at the start of every run room, `false` in `enterHub()`. Mid-run `[E]` and `[F]` both collect a Gear Core into the Run Stash, with a toast that says to equip at Nexus Station. The loot card now reads `E/F COLLECT TO RUN STASH`. Swapping between loadout weapons still works mid-run.
- **Rift Deployment modal (`#rift-modal`, `activeModal = 'RIFT'`)**: `[E]` on the Rift Portal (Host/solo) or the Co-op modal's launch button opens it. Starting depth goes from 1 to `profile.highestDepthReached` (recorded on entering any depth), with checkpoint chips at 1, every 5th depth and the deepest. 3 tiers from `DIFFICULTY_TIERS` (`src/config.js`, table in `ARCHITECTURE.md` §3.8) applied by `_setRunDifficulty()` to `enemies`, `loot` and `world.difficultyTier`. The last choice is saved in `profile.lastLaunch`. The HUD subtitle shows `TIER N NAME`.
- **Co-op**: the tier and `isNewRun` ride in `LAUNCH_RUN` via `world.getRoomDescriptor()`. Clients now treat any `LAUNCH_RUN` received in the Hub as a new run (it used to require Depth 1). A Client pressing `[E]` at the portal only tells the Host, who now gets a toast instead of an instant Depth-1 launch.
- **Save compatibility**: old v2 profiles get a loadout (active weapon + next stash weapons up to 4), `highestDepthReached: 1`, `lastLaunch` and `isLocked: false` in `GearManager._normalizeProfile()`.
- **Files**: `src/config.js`, `src/gear.js`, `src/combat.js`, `src/enemies.js`, `src/loot.js`, `src/world.js`, `src/hub.js`, `src/network.js` (doc comment), `src/main.js`, `index.html`, `style.css`, `ARCHITECTURE.md`.
- **Verified headless (Chromium/swiftshader)**: zero console errors; legacy save with 6 weapons migrates to a 4-weapon loadout; keys 1–4; lock + single/bulk sell skip locked and equipped items; launching Depth 5 ABYSSAL gives the boss 2.1x HP (4094 vs 1949); mid-run equip is refused and `[E]` collects to the Run Stash, banked on extraction; Host launch at Depth 3 OVERCLOCKED arrives on the Client with the same depth and tier.

---

## Known Quirks, Watch-Items & Handoff Notes

1. **`src/models.js` Centralization Complete**:
   - All first-person & third-person weapons, all 8 enemy archetypes + Sector Bosses + Aegis Pylons, Hub Target Dummies & Vendor Terminals (`ARMORY`, `AUGMENT`, `COOP`), Rift Portals, Cyber-Forge Anvils, Loot Light Beams, and the 3rd-person Co-op Breacher Exosuit Avatar (`createPlayerAvatarRig`) live in `src/models.js`.
2. **Background-Tab Host Simulation Heartbeat (`src/main.js`)**:
   - Browsers pause `requestAnimationFrame` in unfocused tabs. While `network.isActiveSession()` is true and `document.hidden` is true, `VoxelAbyssApp._ensureCoopBackgroundHeartbeat()` drives a lightweight `50ms` (`20Hz`) simulation & network sync tick so a backgrounded Host tab continues running enemy AI and `ENEMY_SYNC` for foreground Client tabs.
3. **Cross-Module Underscore Helpers & Dynamic Arena Extents on `VoxelWorld`**:
   - `src/hub.js` calls `world._addBox(...)`, `world._trackMaterial(...)`, `world._trackRig(...)`, and adds directly to `world._disposableGeometries`, `world._disposableMaterials`, and `world._disposableTextures`. Keep those properties/methods intact on `VoxelWorld`.
   - `world.arenaSize` / `world.arenaHalfSize` dynamically reflect `46 / 23` in `NEXUS_HUB` and `68 / 34` in dungeon rooms; `src/enemies.js` reads `world.arenaHalfSize` rather than hardcoded `23m` bounds. Note that `src/loot.js` clamps dropped loot `X/Z` to `[-20.2, +20.2]` (`max.y <= 2.65`), which lands outer-catwalk kills safely onto the walkable `Y = 2.40m` inner catwalk lip (`±18.8..±20.2`) or `Y = 0` South Breach floor.
4. **Light Count Is Frozen During Combat**:
   - Never `add`/`remove` a light or toggle `light.visible` mid-room (see `ARCHITECTURE.md` pillar 4). Pre-add at `intensity = 0` during `loadDungeonRoom()` instead. Possible follow-up: Wave 2 enemies (Depth 4+) and first-time enemy archetypes can still compile shaders when they spawn mid-room.
5. **PointerLock Cooldown Guard**:
   - Browsers reject `canvas.requestPointerLock()` if called immediately after `Escape`. `main.js` handles this with a caught promise and an `80–250ms` fallback check that shows the Pause menu (`#pointer-overlay`) again, across all modals (`ARMORY`, `AUGMENT`, `DRAFT`, `SUMMARY`, `COOP`, `SETTINGS`).
6. **Quality Toggle Recompiles Once**:
   - Switching `HIGH`/`LOW` flips `dirLight.castShadow`, which changes the shader variant of every lit material. `world.setGraphicsQuality()` re-runs `_prewarmRoom()` so that cost lands at the click (in a menu), not at the next room clear. In live co-op the game keeps running while the menu is open, so expect a short hitch on that click. Saved quality is applied before the first room loads, so normal boots never pay it.
7. **Host flow needs a second click**: HOST MULTIPLAYER creates the room, then ENTER NEXUS STATION grabs the mouse. Browsers only allow PointerLock right after a click, and the PeerJS broker can take a few seconds, so entering automatically after it connects would often fail.
8. **Loadout vs. stash weapons**: weapons outside `profile.loadout` are only in the stash. Code that needs "the player's guns" should use `getEquippedWeaponsList()`, not filter the inventory. `isItemEquipped()` treats all 4 loadout weapons as equipped (they can't be sold).
9. **Equip lock lives in memory**: `GearManager._equipLocked` isn't saved. A reload mid-run boots into the Main Menu/Hub (unlocked), or via `?depth=N` straight into a run (locked again by `startOrAdvanceDungeon`).
10. **Difficulty and Overclock stack**: an ABYSSAL room with the Overclock Pylon on gives `2.1x` HP and `1.65x * 1.35x` damage. Watch balance at deep ABYSSAL starts.
