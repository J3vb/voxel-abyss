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

### Procedural Multi-Room Level Generation, Living Scenery & Graphics Polish Pass
- **Multi-Room Connected Dungeon Sectors & `~1.6x` Expanded Arenas (`src/world.js`, `src/enemies.js`, `src/loot.js`, `src/network.js`, `src/main.js`)**:
  - Upgraded dungeon floors from single `46x46` rooms into **2 to 4 interconnected `~1.6x` expanded chambers** (`64–74m x 58–68m`, `12m` tall, with multi-tier `Y+2.4m` catwalks, `Y+3.8m` corner sniper overwatch ledges, and flanking lanes) linked by walkable enclosed **Cyber-Corridors**, inter-chamber elevation ramps (`+1.2m`), and chunky **Open Blast-Door Arch Frames** — plus an optional side **Shrine / Treasure Alcove** housing the Overclock Pylon and an interactive **Encrypted Supply Cache** (`SUPPLY_CACHE_SHRINE`).
  - Boss Depths (`depth % 5 === 0`) generate a 2-chamber Boss Sector (Entry Breach Vestibule with vanguard scouts -> grand `74x74m` Boss Citadel centered at `world.bossArenaCenter`).
  - Dynamic chamber-by-chamber encounter triggers (`EnemyManager._checkMultiRoomBreachTriggers`): Chamber 1 spawns on delve entry; Chambers `2..K` warp in dynamically (`0.8s` warp beams + rift chime + `CHAMBER X/Y` HUD progress) as any squadmate breaches each corridor threshold. The **Exit Rift Portal + Cyber-Forge Anvil** pre-build hidden on the **final chamber's** Citadel Mezzanine (using pre-allocated room-clear lights at `intensity = 0` so mid-combat light counts stay 100% frozen) and unlock only once all sector threats across all rooms are cleared.
  - Replaced hardcoded single-room bounds in `VoxelEnemy` and `LootManager` with `world.isPointInsideSector` / `world.clampToSectorBounds`, integrated progressive stair-step ramp lookahead (`_sampleWalkableElevationAt`) & multi-tier flying altitude adaptation (`_targetAltitudeHint`) from `#15`, and synced deterministic multi-room seeds (`seed` / `roomSeed`, `roomCount`, `template`, `hasOverclockPylon`) across PeerJS Co-op `LAUNCH_RUN`.
- **High-Density `THREE.InstancedMesh` Scenery, Animated Props & Destructible Hazard Canisters (`src/models.js`, `src/world.js`, `src/combat.js`)**:
  - Added 15 cached merged `BufferGeometry` prop archetypes (`getSceneryBatchGeometries()` in `src/models.js`) rendered via frustum-culled `THREE.InstancedMesh` batches: overhead cable trays, floor grating trims, angled wall buttresses, ventilation ducts, supply crate clusters (with AABB colliders), `DATA_VAULT` server monoliths & data terminals, `ALIEN_SANCTUM` floating emerald crystal formations & ancient pylons, `SLAG_FOUNDRY` industrial pipe manifolds & hazard barriers, and `REACTOR_CORE` vertical plasma conduits & turbine rings.
  - Added animated world elements: slow-rotating ceiling exhaust turbines, pulsing energy containment rings, hovering crystal shards, and flickering blast-door status beacons.
  - Added deterministic **Destructible Hazard Canisters** (`buildHazardCanisterRig('PYRO' | 'CRYO')`, `mesh.userData.hazardCanister`) across chambers that detonate on gunfire/AoE into zero-light elemental `BURN` / `CRYO` blasts with sympathetic chain-reactions and PeerJS Co-op sync (`CANISTER_DETONATE`).
- **Post-Processing, Paired `roughnessMap` Materials, Atmospheric Motes & Weapon Spring Physics (`src/world.js`, `src/textures.js`, `src/combat.js`, `index.html`, `style.css`)**:
  - Configured `THREE.ACESFilmicToneMapping` + `0.5x` half-resolution `GTAOPass` on `HIGH` quality (bypassed on `LOW` quality and CPU software rasterizers) + sweet-spot `UnrealBloomPass` + custom `VignetteAberrationShader` `ShaderPass` (`world.triggerPostPulse` on `Shift` Dash, heavy shield/hull hit, and canister detonation) + texel-snapped player-following `2048` directional shadow frustum.
  - Upgraded `src/textures.js` to output paired `roughnessMap`s contrasting matte dark slate blocks (`~0.85`) against reflective metallic floor grate strips & rivets (`~0.28`), paired with tilted translucent volumetric skylight shafts and a pooled 260-particle GPU `THREE.Points` biome mote system (cyan data dust, emerald spores, rising embers, violet static).
  - Upgraded `CombatController` viewmodel motion to damped Hooke's-law spring physics (recoil Z/pitch/roll springs, rotational mouse sway inertia, strafe banking, landing suspension dip, and dash roll spring) and added 4-tick diagonal `X` reticle hit-markers (`HIT` white, `CRIT` gold, `KILL` crimson).

### 3-Map PBR Material Contrast, ACES `1.05` Calibration, Biome `FogExp2` & GTAO G-Buffer Polish
- **3-Map PBR Procedural Textures & Matte-vs-Metal Contrast (`src/textures.js`, `src/world.js`)**:
  - Upgraded `src/textures.js` (`createCyberWallTextures`, `createFloorGrateTextures`, `createEmissiveTrimTextures`, `createMoltenLavaTextures`, `createStarfieldSkylightTextures`, plus `createObsidianStoneTextures` and `createBrushedAlloyTextures`) to generate dedicated structural `bumpMap` height relief alongside `map` (`SRGBColorSpace`) and linear `roughnessMap` `CanvasTexture`s.
  - Wired strong PBR material contrast in `VoxelWorld._createBiomeMaterials` with procedural PMREM environment reflections (`initRigEnvironment`): weathered dark charcoal/obsidian stone walls, pillars, and buttresses stay matte (`roughness: 0.90–0.91`, `metalness: 0.14–0.15`), while metallic catwalk grates, floor grates, handrails (`railingMat`), and neon housing trims gleam (`roughness: 0.28–0.32`, `metalness: 0.85–0.86`).
- **ACES `1.05` Tone Mapping, Desaturated Biome `FogExp2`, Persistent GPU Vertex Motes & `GTAOPass` G-Buffer Filter (`src/world.js`)**:
  - Calibrated `THREE.ACESFilmicToneMapping` to `toneMappingExposure = 1.05`, added curated dark desaturated biome-tinted `THREE.FogExp2` haze (`BIOME_FOG_PALETTE`), upgraded volumetric skylight cones with top/bottom soft vertical fade (`fog: false`), moved `VignetteAberrationShader` `ShaderPass` after `OutputPass`, pre-warmed `GTAOPass`'s normal override pass while filtering out `Points`/`Lines`/`Sprites`/transparent FX meshes from its G-buffer, and converted the 250-particle biome mote system into a persistent GPU vertex-shader `THREE.Points` buffer wrapping smoothly around `uCamPos`.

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
   - All first-person & third-person weapons, all 8 enemy archetypes + Sector Bosses + Aegis Pylons, Hub Target Dummies & Vendor Terminals (`ARMORY`, `AUGMENT`, `COOP`), Rift Portals, Cyber-Forge Anvils, Loot Light Beams, the 3rd-person Co-op Breacher Exosuit Avatar (`createPlayerAvatarRig`), `getSceneryBatchGeometries()` (`InstancedMesh` props), and `buildHazardCanisterRig` (`PYRO`/`CRYO` barrels) live in `src/models.js`.
2. **Background-Tab Host Simulation Heartbeat (`src/main.js`)**:
   - Browsers pause `requestAnimationFrame` in unfocused tabs. While `network.isActiveSession()` is true and `document.hidden` is true, `VoxelAbyssApp._ensureCoopBackgroundHeartbeat()` drives a lightweight `50ms` (`20Hz`) simulation & network sync tick so a backgrounded Host tab continues running enemy AI and `ENEMY_SYNC` for foreground Client tabs.
3. **Cross-Module Underscore Helpers & Sector/Arena Extents on `VoxelWorld`**:
   - `src/hub.js` calls `world._addBox(...)`, `world._trackMaterial(...)`, `world._trackRig(...)`, and adds directly to `world._disposableGeometries`, `world._disposableMaterials`, and `world._disposableTextures`. Keep those properties/methods intact on `VoxelWorld`.
   - `world.arenaSize` / `world.arenaHalfSize` (`46 / 23` in Hub, `68 / 34` in Dungeon) and multi-room `world.isPointInsideSector(x, z, pad)` / `world.clampToSectorBounds(x, z, pad)` over `world.walkableZones` govern enemy and loot spatial boundaries across all interconnected chambers.
4. **Light Count Is Frozen During Combat**:
   - Never `add`/`remove` a light or toggle `light.visible` mid-room (see `ARCHITECTURE.md` pillar 4). Pre-add at `intensity = 0` during `loadDungeonRoom()` instead — room breaches (`_checkMultiRoomBreachTriggers`) and Destructible Hazard Canister blasts allocate zero dynamic `PointLight`s.
5. **PointerLock Cooldown Guard**:
   - Browsers reject `canvas.requestPointerLock()` if called immediately after `Escape`. `main.js` handles this with a caught promise and an `80–250ms` fallback check that shows the Pause menu (`#pointer-overlay`) again, across all modals (`ARMORY`, `AUGMENT`, `DRAFT`, `SUMMARY`, `COOP`, `SETTINGS`).
6. **Quality Toggle & `GTAOPass` Notes**:
   - Switching `HIGH`/`LOW` toggles `gtaoPass.enabled`, `bloomPass.enabled`, and `dirLight.castShadow`, and re-runs `_prewarmRoom()` so shader variants compile inside the Settings menu rather than mid-fight. On CPU software WebGL drivers (`SwiftShader` / `llvmpipe`), `VoxelWorld` automatically disables the double-G-buffer `GTAOPass` and caps DPR at `1x` so headless/software browsers remain responsive.
7. **Host flow needs a second click**: HOST MULTIPLAYER creates the room, then ENTER NEXUS STATION grabs the mouse. Browsers only allow PointerLock right after a click, and the PeerJS broker can take a few seconds, so entering automatically after it connects would often fail.
8. **Loadout vs. stash weapons**: weapons outside `profile.loadout` are only in the stash. Code that needs "the player's guns" should use `getEquippedWeaponsList()`, not filter the inventory. `isItemEquipped()` treats all 4 loadout weapons as equipped (they can't be sold).
9. **Equip lock lives in memory**: `GearManager._equipLocked` isn't saved. A reload mid-run boots into the Main Menu/Hub (unlocked), or via `?depth=N` straight into a run (locked again by `startOrAdvanceDungeon`).
10. **Difficulty and Overclock stack**: an ABYSSAL room with the Overclock Pylon on gives `2.1x` HP and `1.65x * 1.35x` damage. Watch balance at deep ABYSSAL starts.
