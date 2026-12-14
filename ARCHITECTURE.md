# Voxel Abyss — Architecture & Shared Technical Contracts

> **Single Technical Source of Truth** for **Claude** and **Antigravity**.
> Read this document alongside `STATUS.md` before modifying any file in `voxel-abyss`. Any intentional change to public exports, data contracts, `userData` raycast hooks, or `localStorage` schemas **must** update this file in the same commit/PR.

---

## 1. Architectural Pillars (Non-Negotiable)

1. **Zero-Build Vanilla ES Modules (GitHub Pages Native)**
   - The game runs directly from static files via `<script type="importmap">` and `<script type="module" src="./src/main.js"></script>` in `index.html` (with `.nojekyll` at root).
   - **NO** `npm`, `package.json`, `node_modules`, Vite/Webpack/Rollup bundlers, or TypeScript build steps.
   - External runtime libraries are restricted to CDN ESM imports declared in `index.html`'s `importmap` (Three.js `0.187.0` + `three/addons/` and PeerJS `1.5.5` via `https://esm.sh/peerjs@1.5.5`).
2. **100% Procedural Assets (Zero External Binary Files)**
   - **NO** `.glb`, `.gltf`, `.obj`, `.png`, `.jpg`, `.webp`, `.mp3`, `.wav`, or `.ogg` files anywhere in the repo.
   - **3D Voxel Rigs**: Assembled procedurally from `THREE.BoxGeometry` / `OctahedronGeometry` / `IcosahedronGeometry` hierarchies (`src/models.js` is the designated shared rig module; existing inline builders in `combat.js`, `enemies.js`, `hub.js`, `world.js`, and `loot.js` follow the same procedural BoxGeometry pattern).
   - **Textures**: Generated procedurally via HTML5 `<canvas>` (`THREE.CanvasTexture` with `THREE.NearestFilter` and `generateMipmaps = false`) in `src/textures.js`.
   - **Audio**: Synthesized in real time via the Web Audio API (`OscillatorNode`, `BiquadFilterNode`, white-noise `AudioBuffer`, `DynamicsCompressorNode`) in `src/audio.js`.
3. **Strict Three.js GPU Memory Hygiene**
   - Every room transition (`VoxelWorld.clearEnvironment()`), wave reset (`EnemyManager.clearAll()`), FX reset (`CombatController.clearActiveEffects()`), ground-loot clear (`LootManager.clearGroundDrops()`), and remote peer disconnect (`NetworkManager._removeRemotePeer()`) **must** remove meshes/lights from the scene graph and call `.dispose()` on dynamically allocated `BufferGeometry`, `Material`, and `CanvasTexture` instances.
4. **No Mid-Combat Light-Count Changes or Shader Compiles**
   - Adding or removing a `THREE.Light` (or toggling its `visible`) changes the scene's light count, which makes Three.js recompile every lit shader on the next frame (~1s freeze). Only do this during room loads. To "spawn" a light mid-combat, pre-add it at `intensity = 0` and raise the intensity later.
   - `VoxelWorld.loadDungeonRoom()` pre-builds the room-clear Cyber-Forge + Exit/Extraction Portal rigs, signs and pool lights hidden (`_prepareRoomClearSet`), then runs `_prewarmRoom()` (`renderer.compile` against the composer's render target). `spawnRoomClearPortals(depth)` only adds colliders/interactables and reveals them with a short scale-up.
5. **Contrast-Calibrated Lighting, Smoky Bounce-Light & Tamed HDR Bloom**
   - `VoxelWorld` uses `ACESFilmicToneMapping` (`toneMappingExposure = 1.0`, constant `SCENE_TONE_EXPOSURE`), moderated `RoomEnvironment` PMREM IBL (`scene.environmentIntensity = 0.55`, `SCENE_ENV_INTENSITY`), biome-specific `HemisphereLight(skyColor, groundBounceColor, intensity)` (`0.84–0.88`, within the `0.75–0.90` band), a steep main skylight `DirectionalLight` (`intensity: 1.25–1.35`), dark smoky `FogExp2` (`#160d09` Foundry, `#0a1511` Sanctum, `#0c131d` Data Vault, `#120b1c` Reactor, `#0c1219` Hub), `GTAOPass` (on `HIGH` quality, excluding transparent/Sprite/Points FX from its normal/depth G-buffer), `UnrealBloomPass` calibrated to `threshold = 0.94`, `strength = 0.32`, `radius = 0.35` (`BLOOM_CALIBRATION`), `OutputPass`, and a final `ShaderPass` (`VignetteAberrationShader`). The per-biome values live in `BIOME_ATMOS_PALETTE` (`src/world.js`), which takes precedence over `BIOMES` fog/sky/bounce hexes (kept in sync as fallbacks).
   - Mid-tone procedural biome surfaces (`#2a3544` to `#422e25` range) keep wall/pillar/stone `emissiveIntensity <= 0.6` (pure black emissive outside thin carved veins), trims `0.75`, louvered light-panel glass `0.75`, conduits `0.95`, neon `1.15`, hot cores `1.5`. Sunken channels follow **"dark housing + thin crisp veins"**: `SLAG_FOUNDRY` magma is ~70% non-emissive `#1a110e` basalt crust laced with ~30% `#d93800`→`#ff9922` cracks (`emissiveIntensity 1.1`, slow UV-scroll); other biomes use `createConduitVeinTextures`. Only white-hot crack cores, visors, projectiles, portals and Diablo loot beams should cross the bloom threshold—never broad floors, fog, or the first-person gun (viewmodel body albedo `#181c22`/`#2b313a`, `envMapIntensity <= 0.45`).

---

## 2. Exact Repository File Map & Module Responsibilities

```text
voxel-abyss/
├── .nojekyll                        # Disables Jekyll processing for direct GitHub Pages deployment
├── index.html                       # Entry HTML, Three.js r187 + PeerJS 1.5.5 CDN importmap, HUD & 5 Cyber-Modals
├── style.css                        # Dark cyber-voxel HUD, chamfered modals, squad roster, revive banner & responsive styles
├── ARCHITECTURE.md                  # Shared technical source of truth & data contracts (this file)
├── CLAUDE.md                        # Root instructions automatically loaded by Claude
├── AGENTS.md                        # Universal agent instructions (mirrored workspace rules)
├── STATUS.md                        # Cross-agent handoff & milestone progress log
├── .agents/
│   └── rules/
│       └── project-rules.md         # Antigravity always-on workspace rule mirror
└── src/
    ├── config.js                    # Core frozen constants: GAME_STATES, BIOMES, scaling, room templates, spawn tables & DEFAULT_SETTINGS
    ├── settings.js                  # Persistent player settings (sensitivity, FOV, volume, quality) in localStorage
    ├── textures.js                  # Procedural HTML5 <canvas> 3-map PBR (map + bumpMap + roughnessMap) & emissiveMap CanvasTextures
    ├── audio.js                     # Zero-dependency Web Audio API procedural sound synthesizer
    ├── gear.js                      # Persistent PlayerProfile (localStorage), procedural gear & Cyber-Augments
    ├── blessings.js                 # In-run temporary Roguelite Cyber-Forge Blessings (12 stackable perks)
    ├── hub.js                       # 3D Nexus Station Hub builder, Squad Co-op Terminal & VoxelTargetDummy range
    ├── world.js                     # Three.js renderer/composer, seeded 4-biome dungeon builder, portals & disposal
    ├── combat.js                    # FPS movement/collision, 3D voxel firearm viewmodel, hitscan, abilities, DOWNED & FX
    ├── enemies.js                   # Procedural voxel enemies (8 archetypes + Sector Bosses + Shield Pylons), AI & sync
    ├── loot.js                      # Diablo-style 3D currency/gear drops, rarity beams, magnet & run banking
    ├── models.js                    # Centralized procedural 3D voxel rig factory (weapons, enemies, portals & 3rd-person player avatar)
    ├── network.js                   # Host-authoritative 2–4 player PeerJS WebRTC (+ BroadcastChannel) Co-op Manager
    └── main.js                      # Top-level VoxelAbyssApp state machine, DOM/HUD/Co-op bindings & main rAF loop
```

### Module-by-Module Dependency & Export Matrix

#### `index.html`
- **Role**: Declares the CDN `importmap` (`three@0.187.0`, `three/addons/`, and `peerjs@1.5.5`), Google Fonts (`Chakra Petch`, `JetBrains Mono`), `#game-canvas`, `#damage-vignette`, `#main-menu` (Title screen: `#btn-menu-solo`, `#btn-menu-host`, `#btn-menu-join`, `#btn-menu-settings`, `#btn-menu-controls` + `#menu-host-panel`, `#menu-join-panel`, `#menu-controls-panel`), `#pointer-overlay` (Pause menu: `#btn-pause-resume`, `#btn-pause-settings`, `#btn-pause-menu`), 7 modals (`#armory-modal`, `#augment-modal`, `#blessing-modal`, `#summary-modal`, `#coop-modal`, `#settings-modal`, `#rift-modal`), Armory loadout/lock/bulk-sell elements (`#armory-lock-notice`, `#armory-loadout-slots`, `#armory-loadout-count`, `#armory-bulk-sell` with `.bulk-sell-btn[data-rarity]`), Rift Deployment elements (`#rift-depth-slider`, `#btn-rift-depth-down`, `#btn-rift-depth-up`, `#rift-depth-val`, `#rift-depth-biome`, `#rift-highest-depth`, `#rift-checkpoints`, `#rift-tier-grid`, `#rift-squad-note`, `#btn-rift-launch`, `#btn-close-rift`), `#hud-weapon-slots` (4 `.ws` slot chips), `#hud` (including `#hud-coop-pill`, `#hud-squad-roster`, `#hud-revive-banner`, and `#hud-draft-wait-banner`), and loads `./src/main.js`.
- **Dependencies**: `./style.css`, `./src/main.js`, CDN `three@0.187.0`, CDN `peerjs@1.5.5`.

#### `style.css`
- **Role**: All UI styling using CSS custom properties (`--bg-obsidian`, `--neon-cyan`, `--electric-blue`, `--cyber-gold`, `--emerald-green`, and runtime `--biome-accent` updated by `main.js` on biome transitions). Zero external CSS frameworks.

#### `src/config.js`
- **Role**: Leaf configuration module defining shared immutable constants.
- **Imports**: *None* (must remain dependency-free to prevent circular imports).
- **Public Exports**:
  - `GAME_STATES` (`Object.freeze({ TITLE, HUB, COMBAT, DRAFT, SUMMARY })`)
  - `BIOMES` (`Object.freeze({ NEXUS_HUB, DATA_VAULT, ALIEN_SANCTUM, SLAG_FOUNDRY, REACTOR_CORE })`)
  - `BIOME_ORDER` (`Object.freeze(['NEXUS_HUB', 'DATA_VAULT', 'ALIEN_SANCTUM', 'SLAG_FOUNDRY', 'REACTOR_CORE'])`)
  - `DEFAULT_PLAYER_STATS`
  - `STARTER_WEAPONS` (`PULSE_RIFLE`, `ARC_SCATTERGUN`, `RAIL_REVOLVER`)
  - `STARTER_WEAPON_ORDER`
  - `MAX_CRIT_CHANCE` (`0.85`), `DIFFICULTY_SCALING`
  - `DIFFICULTY_TIERS` (`STANDARD`, `OVERCLOCKED`, `ABYSSAL`), `DIFFICULTY_TIER_ORDER`, `getDifficultyTier(tierId = 'STANDARD')` (unknown ids fall back to `STANDARD`; see §3.8)
  - `MAX_WEAPON_LOADOUT` (`4`)
  - `getEnemyHpMultiplier(depth)`, `getEnemyDmgMultiplier(depth)`, `getEnemyProjectileSpeedMultiplier(depth)`
  - `ELITE_AFFIXES` (`SHIELDED`, `HASTED`, `VOLATILE`, `BULWARK`), `ELITE_AFFIX_IDS`
  - `ROOM_TEMPLATES` (`CENTRAL_CORE`, `TWIN_CATWALKS`, `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, `TIERED_FORTRESS`), `ROOM_TEMPLATE_LABELS`
  - `BIOME_SPAWN_TABLES` (`DATA_VAULT`, `ALIEN_SANCTUM`, `SLAG_FOUNDRY`, `REACTOR_CORE`)
  - `SETTINGS_STORAGE_KEY` (`'voxel_abyss_settings_v1'`), `SETTINGS_LIMITS`, `GRAPHICS_QUALITY_LEVELS` (`['HIGH', 'LOW']`), `DEFAULT_SETTINGS` (`{ mouseSensitivity: 1.0, fov: 76, masterVolume: 0.8, graphicsQuality: 'HIGH' }`)

#### `src/settings.js`
- **Role**: Loads, clamps, saves and broadcasts player settings. Broken JSON or blocked storage (sandboxed iframes) falls back to `DEFAULT_SETTINGS` without throwing.
- **Imports**: `./config.js`
- **Public Exports**:
  - `sanitizeSettings(raw)` -> clamped `PlayerSettings`
  - `class SettingsManager`
    - `get()` -> copy of `PlayerSettings`
    - `update(partial)` -> saves and calls listeners with `(values, changedKeys)`
    - `reset()`, `onChange(fn)` -> unsubscribe function

#### `src/textures.js`
- **Role**: Procedural 3-map PBR + selective emissive `<canvas>` texture generator returning `{ map, emissiveMap?, bumpMap, roughnessMap }` sets (`THREE.CanvasTexture`, `NearestFilter`, `RepeatWrapping`, `SRGBColorSpace` on diffuse/emissive, linear grayscale on structural `bumpMap` & `roughnessMap`) with distinct mid-tone material sets for all 5 biomes (`DATA_VAULT` steel-blue server panels & raised grid floors, `ALIEN_SANCTUM` carved weathered jade/moss-stone masonry & emerald circuit-veins, `SLAG_FOUNDRY` oxidized rust-brown/bronze iron plating, riveted soot-banded iron, sparing hazard stripes & cooling-crust magma with glowing Voronoi cracks, `REACTOR_CORE` gunmetal-silver & royal-violet ribbed titanium plating, and `NEXUS_HUB` obsidian-and-gold/cyan command deck plating).
- **Imports**: `* as THREE from 'three'`
- **Public Exports**:
  - `createCyberWallTextures(wallHex, accentHex, repeatX = 1, repeatY = 1, biomeId = null)`
  - `createObsidianStoneTextures(wallHex = '#2a3544', repeatX = 1, repeatY = 1, biomeId = null, accentHex = null)`
  - `createBrushedAlloyTextures(metalHex = '#485970', repeatX = 1, repeatY = 1, biomeId = null)`
  - `createHazardStripeTextures(repeatX = 1, repeatY = 1)`
  - `createFloorGrateTextures(floorHex, accentHex, repeatX = 1, repeatY = 1, biomeId = null)`
  - `createEmissiveTrimTextures(accentHex, darkHex = '#2a3544', repeatX = 1, repeatY = 1, biomeId = null)`
  - `createMoltenLavaTextures(repeatX = 4, repeatY = 1)` — tileable Voronoi "cooling crust + glowing cracks" (~70% non-emissive `#1a110e` basalt, ~30% `#d93800`→`#ff9922` emissive cracks/hairlines)
  - `createConduitVeinTextures(accentHex = '#24c8ff', repeatX = 1, repeatY = 1, biomeId = null)` — sunken conduit "dark housing + thin crisp veins" (V runs along the channel; `DATA_VAULT` twin data lines + packets, `ALIEN_SANCTUM` Voronoi jade veins, `REACTOR_CORE` weaving plasma filaments + rungs)
  - `createLightPanelTextures(accentHex = '#24c8ff', repeatX = 1, repeatY = 1, biomeId = null)` — louvered industrial light fixture (dim diffuser + thin LED strips) for holo-glass panels
  - `createRivetedIronBandTextures(baseHex = '#2e2420', repeatX = 1, repeatY = 1)` — non-emissive riveted iron band with soot gradient & rust streaks (replaces hazard stripes on pillar rings, collars, crane blocks, bridge edges)
  - `createStarfieldSkylightTextures(accentHex = '#00f2ff', repeatX = 1, repeatY = 1, biomeId = null)`

#### `src/audio.js`
- **Role**: Real-time Web Audio API synthesizer with master `DynamicsCompressorNode` limiter. Lazily resumes `AudioContext` on first user gesture.
- **Imports**: *None*.
- **Public Exports**:
  - `class ProceduralAudio`
    - `ensureContext()`
    - `setMasterVolume(volume = 0.8)` — `0..1`; master gain = `0.45 * volume` (0.8 = original mix). Safe before the context exists.
    - `playShoot(type = 'pulse')` — `'pulse' | 'scatter' | 'rail'` (also accepts weapon/archetype IDs via substring match)
    - `playHit(isCrit = false)`
    - `playDash()`, `playJump()`, `playStep()`, `playInteract()`
    - `playLightning()`, `playCryoShatter()`, `playBossSlam()`, `playOverclock()`, `playBlessingPick()`, `playWaveWarp()`

#### `src/gear.js`
- **Role**: Persistent meta-progression layer (`localStorage`), procedural Diablo-lite gear item generator, Armory upgrade/salvage economy, 3-branch permanent Cyber-Augment skill matrix, and unified player stat computation (enforcing `MAX_CRIT_CHANCE = 0.85`).
- **Imports**: `{ DEFAULT_PLAYER_STATS, STARTER_WEAPONS, MAX_CRIT_CHANCE, MAX_WEAPON_LOADOUT, DIFFICULTY_TIERS } from './config.js'`
- **Public Exports**:
  - `RARITIES`, `RARITY_ORDER`, `ELEMENT_COLORS`
  - `rollRarity(forcedRarity = null)` -> base rarity roll (42/32/18/8%), used by `loot.js` for tier rarity boosts
  - `WEAPON_ARCHETYPES`, `ABILITY_ARCHETYPES`, `ARMOR_ARCHETYPES`
  - `CYBER_AUGMENT_TREE` (`OFFENSE`, `TECH`, `SURVIVAL`)
  - `generateGearItem(slot = 'weapon', level = 1, forcedRarity = null, forcedArchetype = null)`
  - `class GearManager`
    - `onChange(fn)` -> returns unsubscribe callback `() => boolean`
    - `loadProfile()`, `saveProfile()`
    - `getItemById(itemId)`, `getEquippedItem(slot)`
    - `getEquippedWeaponsList()` -> the weapon **loadout** (`profile.loadout`, max 4, hotkey order 1–4). Before this change it returned every stash weapon.
    - `isItemEquipped(item)` -> `true` for equipped ability/armor and for **any** loadout weapon
    - `setEquipLocked(locked, reason?)`, `isEquipLocked()`, `getEquipLockReason()` — `main.js` locks equipping for the whole run (`startOrAdvanceDungeon`) and unlocks in `enterHub()`
    - `equipItem(itemId)` -> `boolean` (`false` while locked). A weapon joins the loadout, or replaces the **active** slot when the loadout is full.
    - `setActiveWeapon(itemId)` -> `boolean` — switch between loadout weapons; allowed mid-run
    - `removeFromLoadout(itemId)` -> `{ ok, reason? }` (min 1 weapon; refused while locked)
    - `toggleItemLock(itemId)` -> new `isLocked`
    - `getUpgradeCost(item)`, `upgradeItemLevel(itemId)` -> `{ ok, item?, cost?, reason? }`
    - `getSalvageValue(item)`, `salvageItem(itemId)` -> `{ ok, scrapGain?, reason? }` (refuses equipped/loadout and locked items)
    - `getBulkSellPreview(rarity)` -> `{ rarity, count, scrap, items }`, `bulkSellByRarity(rarity)` -> `{ ok, count, scrapGain, reason? }` (always skips equipped/loadout and locked items)
    - `getHighestDepthReached()`, `recordDepthReached(depth)` -> `boolean` (only raises)
    - `getLastLaunch()` -> `{ depth, difficulty }`, `setLastLaunch(depth, difficulty)` (clamped to `highestDepthReached`)
    - `grantTestSupplyDrop()` -> `GearItem` (QA only; the Armory debug button was removed)
    - `addItemToStash(item)`, `addAndEquipItem(item)` (adds to stash; only equips when not locked)
    - `bankRunLoot({ scrap = 0, dataCores = 0, items = [] })`
    - `getAugmentRank(nodeId)`, `canUnlockAugment(nodeId)`, `unlockAugment(nodeId)`
    - `getComputedPlayerStats()` -> `ComputedPlayerStats`

#### `src/blessings.js`
- **Role**: Temporary in-run Roguelite Cyber-Forge Blessing state (12 stackable blessings across 4 elemental schools: `VOLT`, `CRYO`, `PYRO`, `KINETIC`). Cleared on hub return or new run start.
- **Imports**: *None*.
- **Public Exports**:
  - `BLESSING_SCHOOLS`, `BLESSING_RARITY_WEIGHTS`, `BLESSING_CATALOG`, `BLESSING_IDS`
  - `computeVampiricSiphonStats(stacks = 1)` -> `{ shieldRestore, hastePct, hasteMult }` (diminishing returns above stack 2)
  - `class BlessingManager`
    - `onChange(fn)` -> unsubscribe function
    - `resetRun()`
    - `getStacks(blessingId)` -> `number`
    - `getTotalBlessingCount()` -> `number`
    - `applyBlessing(blessingId)` -> applied blessing metadata + stack count
    - `rollBlessingChoices(count = 3)` -> `BlessingChoiceCard[]`
    - `getActiveBlessingsList()` -> `ActiveBlessingHudEntry[]`
    - `getDominantSchool()` -> `BLESSING_SCHOOLS[school] | null` (drives dynamic weapon energy vent tinting)
  - `activeBlessingManager` (singleton `BlessingManager`)
  - `rollBlessingChoices(count = 3)`
  - `applyBlessing(blessingId)`
  - `resetRunBlessings()`

#### `src/hub.js`
- **Role**: Populates the 3D Nexus Station Observatory inside `VoxelWorld` with 5 interactive zones: Armory & Forge Pedestal (`ARMORY_TERMINAL`), Cyber-Augment Shrine (`AUGMENT_SHRINE`), Combat Target Range (`DUMMY_ALPHA`, `DUMMY_BETA` via internal `VoxelTargetDummy` class with live 3s rolling DPS board), Rift Launch Portal (`RIFT_PORTAL`), and Squad Co-op Comms Terminal (`COOP_TERMINAL`, North Mezzanine beside the Rift Portal).
- **Imports**: `* as THREE from 'three'`, `./models.js`
- **Public Exports**:
  - `buildNexusHub(world, mats)` -> `{ dummies: VoxelTargetDummy[], setCoopStatusLines(lines: string[]), update(dt, elapsed) }`
- **Cross-Module Contract with `VoxelWorld`**: Uses `world.envGroup`, `world.colliders`, `world.targetMeshes`, `world.interactables`, `world._addBox(...)`, `world._trackMaterial(...)`, `world._trackRig(...)`, `world._disposableGeometries`, `world._disposableMaterials`, and `world._disposableTextures`. **Do not rename or remove these `VoxelWorld` members** without updating `src/hub.js`.

#### `src/world.js`
- **Role**: Owns the `THREE.WebGLRenderer` (`ACESFilmicToneMapping`, `toneMappingExposure = 1.0`), `THREE.Scene` (with moderated `RoomEnvironment` PMREM assigned to `scene.environment` at `scene.environmentIntensity = 0.55`), `THREE.PerspectiveCamera`, `EffectComposer` (`RenderPass` + `0.5x` half-res `GTAOPass` on `HIGH` quality + sweet-spot `UnrealBloomPass` + `OutputPass` + final `VignetteAberrationShader` `ShaderPass`), texel-snapped player-following main skylight `DirectionalLight` (`intensity: 1.98–2.14`), biome-tinted `THREE.FogExp2` & strong sky/floor-bounce `HemisphereLight` (`intensity: 1.48–1.58`), AABB `colliders`, `hazardZones`, `raycastMeshes`, `targetMeshes`, `interactables`, `spawnNodes`, `stairLinks`, deterministic multi-room vertical atrium sector generator (`2–4` interconnected `38–42m x 38–42m` chambers with `24m–26m` vaulted ceilings, biome-distinct structural pillars, skylights, sunken channels/lava rivers, `2.5m`-deep 3D recessed wall alcoves with animated shrines, `Y = +5.5` walkable `4.5m`-wide perimeter catwalks & central cross-bridges with `1.2m` Warren under-trusses, `InstancedMesh` 3D railings & 30° staircases), custom `THREE.ShaderMaterial` Fresnel-faded volumetric skylight shafts, batched `THREE.InstancedMesh` scenery + animated props, deterministic **Destructible Hazard Canisters**, pooled 250-particle GPU `THREE.Points` biome motes, Optional Overclock Pylon, Supply Cache Shrine, and Final-Chamber Cyber-Forge Anvil + Exit/Extraction Portals.
- **Imports**: `three`, `three/addons/environments/RoomEnvironment.js`, `three/addons/postprocessing/*`, `./config.js`, `./textures.js`, `./hub.js`, `./models.js`
- **Public Exports**:
  - `createSeededRng(seedInt = 1337)` -> `() => number`
  - `getBiomeKeyForDepth(depth = 1)` -> `'DATA_VAULT' | 'ALIEN_SANCTUM' | 'SLAG_FOUNDRY' | 'REACTOR_CORE'`
  - `class VoxelWorld`
    - `onResize()`
    - `triggerPostPulse({ aberration = 0.0058, vignette = 0.16 })` / `triggerChromaticPulse(strength = 0.85)` — triggers decaying radial chromatic aberration + edge vignette pulse
    - `setGraphicsQuality(quality = 'HIGH')` — `'HIGH'`: `GTAOPass` enabled (on hardware GPUs), calibrated bloom, 2048 sun shadows, up to 2x pixel ratio. `'LOW'`: GTAO off, bloom off, `dirLight.castShadow = false`, 1x pixel ratio. Never adds/removes lights; re-runs `_prewarmRoom()`.
    - `clearEnvironment()` — disposes all tracked room geometries, `InstancedMesh` materials, and `CanvasTexture`s (including `roughnessMap`)
    - `isPointInsideSector(x, z, pad = 0)` -> `boolean`, `clampToSectorBounds(x, z, pad = 0.5)` -> `{ x, z }`
    - `loadHub(biomeOverrideKey = 'NEXUS_HUB')` -> `BiomeConfig`
    - `loadDungeonRoom(depth = 1, biomeKeyOverride = null, templateOverride = null, roomOptions = null)` -> `BiomeConfig` (`roomOptions`: `{ seed?, roomSeed?, roomCount?, template?, hasOverclockPylon? }`)
    - `difficultyTier` (`'STANDARD' | 'OVERCLOCKED' | 'ABYSSAL'`, set by `main.js`)
    - `getRoomDescriptor()` -> `{ depth, biomeKey, template, roomCount, seed, roomSeed, hasOverclockPylon, difficulty }`
    - `damageHazardCanister(canisterOrId, amount, isRemote = false)`, `detonateHazardCanister(canisterId, isRemote = false)`
    - `claimSupplyCacheShrine()` -> `THREE.Vector3 | null`
    - `loadEnvironment(biomeKey = 'NEXUS_HUB', layoutType = 'HUB')` -> `BiomeConfig`
    - `activateOverclockPylon()` -> `boolean`, `disableOverclockPylonIfUnused()`
    - `spawnRoomClearPortals(depth)`, `powerDownCyberForgeAndActivatePortals()`
    - `claimLocalCyberForge(readyCount = 1, totalCount = 1)`, `updateCyberForgeSquadWait(readyCount = 1, totalCount = 1)`, `activateExitPortalsOnly()`
    - `getNearestInteractable(position)` -> `Interactable | null`
    - `update(dt)`, `render()`
    - Multi-room & arena state fields: `world.arenaSize`, `world.arenaHalfSize`, `world.rooms`, `world.corridors`, `world.alcoveRoom`, `world.finalRoom`, `world.walkableZones`, `world.sectorBounds`, `world.stairLinks`, `world.entrySpawnPos`, `world.bossArenaCenter`, `world.hazardCanisters`, `world.onHazardCanisterDetonated`

#### `src/combat.js`
- **Role**: First-person kinematic controller (WASD, Sprint, Jump, Directional Dash with i-frames & post-processing chromatic pulse, sliding AABB collision with `0.42m` step-up), first-person 3D voxel weapon rigs (`src/models.js`) driven by damped Hooke's-law spring physics (recoil kickback/pitch/roll springs, mouse rotational sway spring, strafing bank, and landing suspension dip), hitscan raycasting against enemies, dummies & Destructible Hazard Canisters (`mesh.userData.hazardCanister`), dynamic reticle hit-marker states (`HIT`, `CRIT`, `KILL`), all 12 Blessing combat hooks, `Q` Tactical Abilities (`SHOCK_GRENADE`, `PHASE_NOVA`, `AUTO_TURRET`), environmental lava hazard damage, 4s out-of-combat shield regen, 3D floating damage/status sprites, Co-op `DOWNED` crawl + `3.0m` 3D revive ring, and remote peer shot FX / hit claim hooks.
- **Imports**: `* as THREE from 'three'`, `{ DEFAULT_PLAYER_STATS, MAX_CRIT_CHANCE } from './config.js'`, `{ activeBlessingManager, computeVampiricSiphonStats } from './blessings.js'`, `./models.js`
- **Public Exports**:
  - `class CombatController`
    - Constructor: `new CombatController(world, audio, gearManager, blessingManager = activeBlessingManager)`
    - `syncFromGear(fillVitals = false)`
    - `equipWeaponByStashIndex(slotIndex)` (loadout slot `0–3`, keys `1–4`; empty slots ignored), `cycleStashWeapon(delta)` (mouse wheel, wraps within the loadout), `reload()` — both use `gear.setActiveWeapon()`, so they work mid-run
    - `resetSpawn(x = 0, y = 0.05, z = 13.5, yaw = 0)`
    - `setMouseSensitivity(multiplier = 1)`, `setBaseFov(fovDeg = 76)`
    - `onMouseMove(movementX, movementY)`, `setKey(code, isDown)`, `setPrimaryFire(isDown)`, `clearInputs()`
    - `triggerJump()`, `triggerDash()`, `triggerAbility()`, `getEffectiveAbilityCooldown()`
    - `triggerHitMarker(type = 'HIT')` — `'HIT' | 'CRIT' | 'KILL'`
    - `executeHazardCanisterBlast(payload)` — renders zero-light dual elemental shockwave rings + voxel sparks & applies `PYRO`/`CRYO` AoE damage
    - `notifyEnemyKilled({ centerPos, position, wasChilled })`
    - `takePlayerDamage(rawAmount, sourcePos = null, isHazard = false)`
    - `reviveFromDowned(hpFraction = 0.55, shieldFraction = 0.5)`, `forceSquadWipeDefeat()`
    - `spawnRemotePeerShotFx(shotData)`, `getNetworkStateSnapshot()`
    - `spawnFloatingStatusText(worldPos, text, colorHex = '#00f2ff')`
    - `spawnFloatingDamageNumber(worldPos, amount, isCrit = false, elementColor = '#ecf4ff')`
    - `clearActiveEffects()`, `restoreFullVitals()`
    - `update(dt, controlsEnabled = true)`
    - `getHudState()` -> `HudTelemetrySnapshot` (includes `hitMarkerActive`, `hitMarkerType`, `hitMarkerRatio`)
    - Callback hooks: `combat.onPlayerDefeated`, `combat.onPlayerDowned`, `combat.onLocalShot`, `combat.onEnemyDamageClaim`, `combat.onCanisterDetonatedLocal`

#### `src/enemies.js`
- **Role**: Spawns, animates (`animateRig`), steers, and disposes 8 procedural voxel enemy archetypes plus Depth-5n `SECTOR_BOSS` sovereigns (`THE CORE WARDEN` / `OBSIDIAN OVERLORD` positioned at `world.bossArenaCenter` inside the final Boss Citadel chamber), distributes sector encounters across the `2–4` connected chambers (spawning Chamber 1 on entry and dynamically warping in Chambers `2..K` via `_checkMultiRoomBreachTriggers` as squadmates breach each chamber threshold), clamps navigation against `world.isPointInsideSector` / `world.clampToSectorBounds`, and runs `20Hz` Host->Client replica sync.
- **Imports**: `* as THREE from 'three'`, `./config.js`, `./models.js`
- **Public Exports**:
  - `ENEMY_TYPES`, `getSquadScalingMultiplier(playerCount = 1)`
  - `class EnemyManager`
    - `clearAll()`, `applyOverclockModifiers()`, `getActiveBoss()`
    - `setDifficultyTier(tierId = 'STANDARD')` -> tier; `manager.difficulty` multiplies enemy/boss HP (`enemyHpMult`, also Boss Pylons) and damage (`enemyDmgMult`), lowers the Elite affix start depth and raises affix chance / minimum affixed share
    - `getWaveStatus()` -> `{ currentWave, totalWaves, currentChamber, totalChambers, pendingWave2Count }`
    - `spawnWaveForDepth(depth, biomeAccent = '#24c8ff', playerSpawnPos, biomeKeyOverride = null, playerCount = 1)` -> `number` (total sector enemy count across all chambers)
    - `getAliveCount()` -> `number` (`enemies.length` + queued wave/chamber encounters)
    - `serializeSyncSnapshot()`, `applyHostSyncSnapshot(snapshot)`, `applyRemoteAttackFx(evt)`, `applyAuthoritativeDamageClaim(claim)`, `applyRemoteKill(payload)`
    - `spawnWarpInBeam`, `spawnMortarShell`, `spawnVolatileDeathBomb`, `spawnShockwaveRing`, `spawnEnemyProjectile`, `spawnShatterBurst`, `spawnRigShatter`, `handleEnemyKilled`, `harvestDeadEnemies`, `update(dt, elapsed, combat)`

#### `src/loot.js`
- **Role**: Spawns physical 3D loot drops (`SCRAP` gold cubes, `DATA_CORE` cyan octahedrons, and `GEAR` encrypted voxel cubes with tall Diablo-style rarity light beams via `src/models.js`), clamps ballistic drop bounces within `world.clampToSectorBounds`, handles `5.4m` currency auto-magnetism, computes ground-vs-equipped gear comparison deltas (`[E]`/`[F]` Collect to Run Stash; equipping is Hub-only), tracks `runInventory`, and permanently banks run rewards into `GearManager` on extraction or defeat.
- **Imports**: `* as THREE from 'three'`, `{ generateGearItem, rollRarity, RARITY_ORDER } from './gear.js'`, `{ getDifficultyTier } from './config.js'`, `./models.js`
- **Public Exports**: `BEAM_COLORS`, `class LootManager`
  - `setDifficultyTier(tierId = 'STANDARD')` -> tier; `loot.difficulty` scales Scrap (`scrapMult`), gear drop chance (`gearDropMult`), rarity bumps (`rarityUpgradeChance` up to `maxUpgradeRarity`), bonus Data Cores (`bonusCoreChance`) and Boss Legendary odds (`bossLegendaryBonus`)
  - `equipNearestGearDrop()` collects to the Run Stash while gear is locked; `stashNearestGearDrop()` is `[E]`/`[F]` mid-run (banked on extraction/defeat)

#### `src/models.js` *(Centralized Shared Procedural Voxel Rig Factory)*
- **Role**: Canonical home for PBR material tiers, articulated enemy & Sector Boss rigs (`buildEnemyRig`), first-person & 3rd-person weapon rigs (`buildWeaponRig`), Hub target dummy/vendor rigs (`buildTargetDummyRig`, `buildVendorTerminalRig`), Rift Portals & Cyber-Forge Anvils (`buildRiftPortalRig`, `buildForgeAnvilRig`), loot light beams (`buildLightBeam`), 3rd-person Co-op Breacher Exosuit Avatars (`createPlayerAvatarRig`), cached merged `THREE.InstancedMesh` environmental scenery geometries (`getSceneryBatchGeometries()` covering 15 universal, animated & biome-specific prop archetypes), and procedural Destructible Hazard Canisters (`buildHazardCanisterRig('PYRO' | 'CRYO')`).
- **Material tier factories**: `createCarbonMaterial(hex = 0x1d2431, envIntensity = 0.35)`, `createGunmetalMaterial(hex = 0x7a869c, envIntensity = 1.0)` (optional `envIntensity` added backward-compatibly), `createCoreMaterial`, `createTrimMaterial`, `createHoloMaterial`, `createRigMaterials`, and `createViewmodelMaterials()` — first-person body tiers use deep charcoal/gunmetal albedo (`carbonDark #181c22`, `gunmetal #2b313a`, `steelDark #232830`) and trim with `envMapIntensity <= 0.45` so bright channels never bleach the gun (`CombatController` tints the trim by rarity at 50% albedo).

#### `src/network.js`
- **Role**: Host-authoritative 2–4 Player Co-op Multiplayer Manager using PeerJS (`peerjs@1.5.5` loaded dynamically via `importmap`) with explicit STUN config + same-origin `BroadcastChannel` multi-tab P2P bridge. Synchronizes deterministic multi-room sector descriptors (`seed`, `roomCount`, `template`, `hasOverclockPylon`), `20Hz` player/enemy/Boss telemetry, `CANISTER_DETONATE` barrel explosions, `SUPPLY_CACHE_CLAIM` alcove shrine breaches, `DOWNED` `3.0m / 3.0s` revives, and `FORGE_SYNC` squad blessing drafts.
- **Imports**: `* as THREE from 'three'`, `{ createPlayerAvatarRig } from './models.js'`
- **Public Exports**: `PEER_NAMESPACE_PREFIX`, `MAX_SQUAD_SIZE`, `REVIVE_RADIUS`, `REVIVE_DURATION`, `sanitizeRoomCode`, `class NetworkManager` (including `notifyCanisterDetonated(canisterId)` & `notifySupplyCacheClaimed()`)

#### `src/main.js`
- **Role**: Entry orchestrator (`class VoxelAbyssApp`, attached to `window.__voxelAbyss` on `DOMContentLoaded`). Manages `GAME_STATES` transitions, PointerLock lifecycle, modal rendering (`ARMORY`, `AUGMENT`, `DRAFT`, `SUMMARY`, `COOP`, `SETTINGS`), HUD chamber counter & dynamic crosshair hit-marker ticks, destructible canister & supply cache callbacks, `?room=XXXX` invite auto-fill, URL QA shortcuts (`?depth=N`, `?rooms=N`, `?forge=1`, `?overclock=1`, `?template=NAME`, `?affix=ID`), and the fail-safe `requestAnimationFrame` loop.
- **Imports**: `./config.js`, `./audio.js`, `./gear.js`, `./blessings.js`, `./world.js`, `./combat.js`, `./enemies.js`, `./loot.js`, `./network.js`, `./settings.js`
- **Rift Deployment flow**: `[E]` on `RIFT_PORTAL` (Host or solo, in `HUB`) or the Co-op modal's launch button (Host) opens `activeModal = 'RIFT'` (`renderRiftModal()`): starting depth `1..highestDepthReached` (−/+ buttons, slider, checkpoint chips at Depth 1, every 5th depth and the deepest) and one of the 3 `DIFFICULTY_TIERS`. `LAUNCH DELVE` (or `Enter`) calls `launchRiftDelve()` -> `gear.setLastLaunch()`, `_setRunDifficulty(tier)` (world + enemies + loot) and `startOrAdvanceDungeon(depth, true)`. A Client pressing `[E]` at the portal only signals the Host. `?difficulty=ABYSSAL` works with `?depth=N`.
- **Public Exports**: *None* (top-level application bootstrapper).

---

## 3. Core Data Contracts

### 3.1 `GAME_STATES` (`src/config.js`)

```js
export const GAME_STATES = Object.freeze({
  TITLE: 'TITLE',     // Main Menu (live Nexus Hub orbit behind #main-menu)
  HUB: 'HUB',         // Nexus Station Observatory (safe zone, Armory, Shrine, Target Range)
  COMBAT: 'COMBAT',   // Active 4-biome dungeon room delve (also post-clear portal walk)
  DRAFT: 'DRAFT',     // 3-card Cyber-Forge Blessing selection modal open
  SUMMARY: 'SUMMARY', // End-of-run Extraction / Hull Breach summary modal open
});
```

- **PointerLock & Modal Rule**: Whenever `activeModal` is non-null (`'ARMORY' | 'AUGMENT' | 'DRAFT' | 'SUMMARY' | 'COOP' | 'SETTINGS' | 'RIFT'`), `CombatController.clearInputs()` is called and `document.exitPointerLock()` releases the cursor. Closing a modal with its button re-requests PointerLock; closing with `ESC` (or closing `SETTINGS`) shows the Pause menu instead. Gameplay keys (`E`, `F`, `C`, `B`, movement) only work while PointerLock is held, so they never fire behind the Main/Pause menu.
- **Deferred Defeat Transition**: Player death inside an enemy projectile/shockwave tick sets `this._pendingPlayerDefeat = true` and resolves **after** `enemies.update(...)` finishes so `enemies.clearAll()` never mutates arrays mid-iteration.

### 3.2 `BIOMES` & Depth Progression (`src/config.js`, `src/world.js`)

Each entry in `BIOMES` conforms to:

```js
{
  id: 'DATA_VAULT',               // Matches object key in BIOMES & BIOME_ORDER
  name: 'DATA VAULT // ARCHIVE 04',
  subtitle: 'SUB-ZERO MAINFRAME',
  wallColor: '#2c3b4e',           // Mid-tone base wall albedo hex
  floorColor: '#273648',          // Mid-tone base floor albedo hex
  accentColor: '#24c8ff',         // Hex string (drives neon veins, lights & CSS --biome-accent)
  secondaryAccent: '#7ce4ff',     // Hex string (secondary highlight/trim)
  fogColor: '#0c131d',            // Atmospheric FogExp2 hex (dark & smoky; BIOME_ATMOS_PALETTE.fogHex takes precedence)
  fogDensity: 0.0108,             // FogExp2 density
  lightColor: '#b8ecff',          // Skylight & key tint hex
  skyColor: '#86bedc',            // HemisphereLight sky downlight hex
  groundBounceColor: '#22405e',   // HemisphereLight simulated floor-bounce hex
}
```

| Depth Range | Biome Key (`getBiomeKeyForDepth`) | Accent | Special Room Mechanics & Architectural Identity |
| :--- | :--- | :--- | :--- |
| Hub (`depth = 0`) | `NEXUS_HUB` | `#00f2ff` | Obsidian-and-gold/cyan command deck, Armory, Augment Shrine, 2 Target Dummies, Co-op Terminal, Rift Portal |
| Depth `1–3` | `DATA_VAULT` | `#24c8ff` | Illuminated glass/holo server monolith columns & spires, suspended cooling ducts, cool blue skylight grid, 55% Overclock Pylon |
| Depth `4–6` | `ALIEN_SANCTUM` | `#00ff88` | Open sunlit jade skylight wells, stepped Gothic arches, floating rotating crystal shrines; Depth 5 Boss (`THE CORE WARDEN`) |
| Depth `7–9` | `SLAG_FOUNDRY` | `#ff6a00` | Wide sunken cooling-crust magma rivers with glowing cracks (`22 DPS`, `BURN`), hydraulic piston pillars with riveted iron bands, hazard stripes only on low cover & pit curbs, overhead pipes |
| Depth `10+` | `REACTOR_CORE` | `#e100ff` | Massive floor-to-ceiling multi-ring central plasma column + radial upper wall power conduits (suspended + twin moat columns on Depth `10n` Boss rooms) |

*Note*: Safe Extraction Beacons (`EXTRACT_HUB_PORTAL`) spawn alongside `NEXT_DEPTH_PORTAL` whenever `depth % 3 === 0 || depth % 5 === 0`.

### 3.3 `PlayerProfile` (`PlayerLoadout`), `GearItem` & `localStorage` Schema (`src/gear.js`)

- **`localStorage` Key**: `'voxel_abyss_profile_v2'`
- **Backward-Compatibility Rule**: Never rename `'voxel_abyss_profile_v2'` or remove existing fields without migrating legacy saved profiles inside `GearManager.loadProfile()`.

#### `PlayerProfile` Shape (Persisted JSON)
```js
{
  scrap: 250,                     // Integer >= 0 (used to FORGE +1 item levels)
  dataCores: 3,                   // Integer >= 0 (used to unlock CYBER_AUGMENT_TREE ranks)
  augments: {                     // Map<AugmentNodeId, currentRank>
    OFF_1: 2,
    TECH_1: 1,
  },
  inventory: [ /* GearItem[] */ ],
  equipped: {                     // Map<SlotKey, GearItem.id>
    weapon: 'itm_...',            // Active weapon; always one of `loadout`
    ability: 'itm_...',
    armor: 'itm_...',
  },
  loadout: ['itm_...'],           // 1–4 weapon ids (MAX_WEAPON_LOADOUT), hotkeys 1–4
  highestDepthReached: 1,         // Deepest depth entered; caps the Rift starting depth
  lastLaunch: { depth: 1, difficulty: 'STANDARD' }, // Last Rift Deployment choice
}
```

- **Legacy v2 saves** (`GearManager._normalizeProfile()`): missing `loadout` is filled with the active weapon plus the next stash weapons up to 4; a loadout over 4 is trimmed keeping the active weapon; missing `highestDepthReached` -> `1`; missing/invalid `lastLaunch` -> `{ depth: 1, difficulty: 'STANDARD' }`; missing `isLocked` -> `false`.

#### `GearItem` Shapes (by `slot`)
All `GearItem` objects share:
```js
{
  id: 'itm_<base36_ts>_<rand5>',
  slot: 'weapon' | 'ability' | 'armor',
  archetypeId: string,            // Key in WEAPON_ARCHETYPES | ABILITY_ARCHETYPES | ARMOR_ARCHETYPES
  name: string,                   // e.g. 'Overclocked Pulse Rifle'
  description?: string,           // Present on 'ability' items
  rarity: 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY',
  rarityColor: string,            // '#9fb3c8' | '#2979ff' | '#d500f9' | '#ffb800'
  level: number,                  // Integer >= 1
  element: 'KINETIC' | 'VOLT' | 'CRYO' | 'BURN' | 'VOID',
  color: string,                  // Hex accent for weapon vents / tracers / ability FX
  baseStats: { ... },             // Slot-specific (see below)
  affixes: [                      // 1 (Common/Rare), 2 (Epic), or 3 (Legendary) rolled affixes
    {
      id: 'CRIT_CHANCE' | 'FIRE_RATE' | 'RELOAD_SPEED' | 'VOLT_DMG' | 'CRYO_DMG' | 'BURN_DMG' | 'SHIELD_REGEN' | 'MAX_SHIELD',
      element: 'VOLT' | 'CRYO' | 'BURN' | null,
      value: number,
      text: string,               // Human-readable formatted label, e.g. '+18% Volt Damage'
    }
  ],
  isLocked: boolean,              // true = protected from single and bulk selling
}
```

Slot-specific `baseStats`:
- **`slot === 'weapon'`** (`PULSE_RIFLE` | `ARC_SCATTERGUN` | `RAIL_REVOLVER`):
  `{ damage, fireRate, magSize, reloadTime, spread, pellets, automatic, soundType }`
- **`slot === 'ability'`** (`SHOCK_GRENADE` | `PHASE_NOVA` | `AUTO_TURRET`):
  `{ abilityDamage, cooldown, radius, duration }`
- **`slot === 'armor'`** (`AEGIS_CORE` | `VANGUARD_CHASSIS` | `PHANTOM_WEAVE`):
  `{ bonusHp, bonusShield, shieldRegen }`

#### `ComputedPlayerStats` (Returned by `gear.getComputedPlayerStats()`)
Combines `DEFAULT_PLAYER_STATS` + equipped `armor.baseStats` + unlocked `CYBER_AUGMENT_TREE` ranks + all equipped item `affixes`:
```js
{
  maxHp, maxShield, moveSpeed, sprintMultiplier, dashSpeed, dashCooldown,
  critChance, critMultiplier, shieldRegen,
  weaponDamageMult, fireRateMult, reloadSpeedMult,
  elementalBonusPct, abilityDamageMult, abilityCooldownMult,
  weapon: { id, archetypeId, name, rarity, rarityColor, level, element, color, damage, fireRate, magSize, reloadTime, spread, pellets, automatic, soundType },
  ability: { id, archetypeId, name, rarity, rarityColor, level, element, color, damage, cooldown, radius, duration },
  armor: GearItem | null,
}
```

### 3.3b `PlayerSettings` (`src/settings.js`)

- **`localStorage` Key**: `'voxel_abyss_settings_v1'` (separate from the gear profile; missing or invalid fields fall back to `DEFAULT_SETTINGS`)
```js
{
  mouseSensitivity: 1.0,     // 0.2 – 2.5 multiplier
  fov: 76,                   // 70 – 110 degrees (vertical)
  masterVolume: 0.8,         // 0 – 1
  graphicsQuality: 'HIGH',   // 'HIGH' | 'LOW'
}
```

### 3.4 `Blessing` Catalog & Combat Hooks (`src/blessings.js`, `src/combat.js`)

- **Schools (`BLESSING_SCHOOLS`)**: `VOLT` (`#00f2ff`), `CRYO` (`#40c4ff`), `PYRO` (`#ff6d00`), `KINETIC` (`#ffd54f`).
- **12 Blessing IDs (`BLESSING_IDS`) & Trigger Hooks**:

| Blessing ID | School | Rarity | Hook Location in `CombatController` |
| :--- | :--- | :--- | :--- |
| `CHAIN_LIGHTNING` | `VOLT` | `EPIC` | `_tryFireWeapon()` post-hit loop -> `_spawnLightningArc()` chaining up to `2 + stacks` targets |
| `STATIC_OVERLOAD` | `VOLT` | `LEGENDARY` | `_tryFireWeapon()` every 4th shot (`this.shotCounter % 4 === 0`) bonus multiplier & `#b388ff` bolt |
| `OVERCHARGED_CORE` | `VOLT` | `RARE` | `getEffectiveAbilityCooldown()` (`0.7^stacks` down to `0.3x`) + `triggerDash()` Volt AoE |
| `CRYO_SHATTER` | `CRYO` | `EPIC` | `_tryFireWeapon()` (`CRYO` chill + bonus DMG vs `enemy.cryoTimer > 0`) + `notifyEnemyKilled()` Ice Nova |
| `GLACIAL_ROUNDS` | `CRYO` | `RARE` | `_tryFireWeapon()` (`CRYO` chill + bonus `critChance` vs `enemy.cryoTimer > 0`) |
| `THERMAL_DETONATION` | `PYRO` | `EPIC` | `_tryFireWeapon()` post-hit (`info.isCrit` triggers `3.8m` Pyro AoE) |
| `INFERNO_PAYLOAD` | `PYRO` | `RARE` | `_tryFireWeapon()` bonus Pyro multiplier + `BURN` DoT imbue |
| `SOLAR_FLARE_CORE` | `PYRO` | `LEGENDARY` | `triggerAbility()` & `update()` reload-complete -> `_triggerSolarFlareCoreIfActive()` Pyro Nova + 5s `solarBuffTimer` |
| `SPLIT_CHAMBER` | `KINETIC` | `LEGENDARY` | `_tryFireWeapon()` (`+stacks` pellets, or `+2 * stacks` on multi-pellet Scatterguns) |
| `VAMPIRIC_SIPHON` | `KINETIC` | `RARE` | `notifyEnemyKilled()` restores Shield & sets 4s `siphonBuffTimer` (move speed & fire rate haste) |
| `RICOCHET_ROUNDS` | `KINETIC` | `RARE` | `_tryFireWeapon()` world-geometry hit bounces tracer & damage to nearest target within `10 + 3*(stacks-1)`m |
| `EXECUTIONER` | `KINETIC` | `EPIC` | `_tryFireWeapon()` (`computePelletDamage`) bonus damage when `enemy.hp / enemy.maxHp <= 0.4` or `enemy.isBoss` |

### 3.5 `Enemy` & `Target` Rig Interfaces (`src/enemies.js`, `src/hub.js`, `src/combat.js`)

Any shootable 3D entity in the world registers its hitboxes into `world.targetMeshes` (`THREE.Mesh[]`) with `mesh.userData` tags:

1. **Dungeon Enemies & Boss Shield Pylons (`src/enemies.js`)**:
   - Every hitbox mesh sets:
     - `mesh.userData.enemyTarget = enemyInstance` (`VoxelEnemy` or `BossShieldPylon`)
     - `mesh.userData.isWeakpoint = boolean` (`true` guarantees a Critical Hit on hitscan impact)
   - Required `enemyTarget` interface consumed by `CombatController`:
     ```js
     {
       name: string,
       hp: number,
       maxHp: number,
       radius: number,
       height: number,
       dead: boolean,
       isElite: boolean,
       isBoss: boolean,
       cryoTimer: number,
       burnTimer: number,
       isShielded(): boolean,
       getCenterWorldPos(): THREE.Vector3,
       applyElementalEffect(element: string, baseDamage?: number): void,
       takeDamage(amount: number, element?: string): {
         killed: boolean,
         damage: number,
         shielded?: boolean,
       },
       dispose(): void,
     }
     ```
2. **Hub Target Dummies (`src/hub.js`)**:
   - Every hitbox mesh sets:
     - `mesh.userData.dummyTarget = dummyInstance` (`VoxelTargetDummy`)
     - `mesh.userData.isWeakpoint = boolean`
   - Interface consumed by `CombatController`:
     - `dummy.root` (`THREE.Group`)
     - `dummy.takeDamage(amount, nowSec)` -> `{ damage: number, worldPos: THREE.Vector3 }`

3. **Destructible Hazard Canisters (`src/world.js`)**:
   - Every canister hitbox sets `mesh.userData.hazardCanister = canisterInstance` (`{ id, kind: 'PYRO' | 'CRYO', element: 'BURN' | 'CRYO', color, position, hp, maxHp, exploded }`), resolved via `world.damageHazardCanister(canister, dmg)` -> `combat.executeHazardCanisterBlast(payload)` + `CANISTER_DETONATE` co-op broadcast.

4. **`EnemyManager` Kill Callback Payload (`onEnemyKilledCallback(killInfo)`)**:
   ```js
   {
     position: THREE.Vector3,   // Floor position for loot drop spawn
     centerPos: THREE.Vector3,  // Chest/hull center for Cryo Shatter Ice Nova & shatter cubes
     isElite: boolean,
     isBoss: boolean,
     wasChilled: boolean,       // True if enemy.cryoTimer > 0 at death
     depth: number,
     enemyType: string,         // Value from ENEMY_TYPES
   }
   ```

### 3.6 World Interactable IDs (`world.interactables`)

Each entry in `world.interactables` has `{ id: string, label: string, position: THREE.Vector3, radius: number }`:
- Hub (`src/hub.js`): `'ARMORY_TERMINAL'`, `'AUGMENT_SHRINE'`, `'COOP_TERMINAL'`, `'RIFT_PORTAL'` (opens the Rift Deployment modal)
- Dungeon (`src/world.js`): `'OVERCLOCK_PYLON'`, `'SUPPLY_CACHE_SHRINE'`, `'CYBER_FORGE_PEDESTAL'`, `'NEXT_DEPTH_PORTAL'`, `'EXTRACT_HUB_PORTAL'`

### 3.7 Invite & QA URL Query Parameters

Supported out of the box for instant co-op invites and rapid browser testing without modifying code:
- `?room=XXXX` — Opens the Main Menu's Join panel with the 4-character room code pre-filled so friends opening a shared invite link only press CONNECT.
- `?depth=5` — Skips the Main Menu and boots directly into Combat Depth `N` (e.g., `?depth=5` or `?depth=10` for 2-chamber Sector Boss Citadels, `?depth=7` for Slag Foundry lava hazards).
- `?depth=2&rooms=3` — Forces a specific number of connected chambers (`2..4`) in the procedural dungeon sector.
- `?depth=3&forge=1` — Auto-clears the sector, spawns the Final-Chamber Cyber-Forge Anvil + Exit/Extraction Portals, and teleports the player onto the final chamber's Citadel Mezzanine in front of the Anvil.
- `?depth=2&overclock=1` — Forces the Optional Overclock Pylon to spawn near the room entrance (`100%` instead of `55%`).
- `?template=PILLAR_LABYRINTH` / `?affix=SHIELDED` — Forces a specific primary room layout template or Elite affix during QA.
- `?depth=5&difficulty=ABYSSAL` — Boots straight into a run on a difficulty tier (`STANDARD` | `OVERCLOCKED` | `ABYSSAL`).

### 3.8 Rift Difficulty Tiers & Loadout Rules (`src/config.js`, `src/gear.js`)

| Tier | Enemy HP | Enemy DMG | Elite affixes | Scrap | Gear drop chance | Rarity bump | Bonus Data Cores |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `STANDARD` (I) | `1.0x` | `1.0x` | from Depth 4, base chance | `1.0x` | `1.0x` | none | none |
| `OVERCLOCKED` (II) | `1.45x` | `1.30x` | from Depth 3, `+12%` chance, ≥32% of a wave | `1.35x` | `1.35x` | `35%` one step, max `EPIC` | `8%` per kill (16% Elite), Boss `+1`, Boss Legendary `+10%` |
| `ABYSSAL` (III) | `2.10x` | `1.65x` | from Depth 1, `+25%` chance, ≥45% of a wave | `1.80x` | `1.50x` | `55%` one step, max `LEGENDARY` | `20%` per kill (40% Elite), Boss `+2`, Boss Legendary `+30%` |

- Tier multipliers stack on top of depth scaling, squad scaling and Overclock Pylons.
- Co-op: the tier travels in `LAUNCH_RUN.room.difficulty` (from `world.getRoomDescriptor()`, also in late-join payloads) together with `isNewRun`; Clients apply it before building the room.
- **Loadout**: max 4 weapons. Equipping (`equipItem`, `removeFromLoadout`, `addAndEquipItem`) only works in `HUB`; during a run gear drops go to the Run Stash and the Armory shows `#armory-lock-notice`. Switching between loadout weapons (`1–4`, wheel) always works.

---

## 4. Phase 5 Multiplayer Architecture (`src/network.js`)

Phase 5 implements **2–4 Player Host-Authoritative Co-op Multiplayer** using PeerJS (`https://esm.sh/peerjs@1.5.5` via `index.html` `importmap`) with zero backend servers:

1. **Transport & Session Lifecycle**:
   - **Room Codes**: `hostSession(playerName)` allocates a clean 4-character room code (`XXXX`, internally namespaced as `va-abyss-v1-XXXX` on the PeerJS broker); `joinSession(code, playerName)` connects up to 3 teammates (`MAX_SQUAD_SIZE = 4`); `leaveSession()` gracefully tears down connections and disposes all remote 3D avatars.
   - **Hybrid Cross-Device WebRTC + Same-Origin `BroadcastChannel` Bridge**: Cross-device internet peers communicate over PeerJS WebRTC DataChannels (with explicit Google/Twilio STUN ICE servers), while local multi-tab testing in the same browser also bridges seamlessly via `BroadcastChannel('va-abyss-room-' + code)` with `1.0s` `PING` / `3.6s` stale-peer eviction.
2. **20Hz State Sync & Host-Authoritative Combat**:
   - **Player State (`PLAYER_STATE`)**: Every peer broadcasts `{ position, yaw, pitch, isMoving, isDashing, downed, reviveProgress, weaponId, elementTint, hp, maxHp, shield, maxShield }` at ~20Hz; remote Breacher avatars (`createPlayerAvatarRig` in `src/models.js`) smoothly interpolate transforms, walk cycles, held weapons, floating nameplates/vitals, and 3rd-person tracer rays (`PLAYER_SHOT`).
   - **Seeded Room & Squad Scaling (`LAUNCH_RUN`)**: Host generates `{ depth, biomeKey, template, seed, hasOverclockPylon, difficulty, isNewRun, enemySnapshot }` via `createSeededRng` so all peers build identical `world.colliders`, `world.interactables`, and frame-0 enemy replicas. Enemy count and Boss/Elite HP scale by `getSquadScalingMultiplier(playerCount) = 1 + 0.55 * (playerCount - 1)`.
   - **Authoritative Enemy Sync & Hit Claims (`ENEMY_SYNC`, `ENEMY_DAMAGE`, `ENEMY_KILLED`)**: Host runs enemy AI across all living squadmates (`getTargetPlayers()`), broadcasts `ENEMY_SYNC` (`20Hz`, including Boss & `BossShieldPylon` states) and `ENEMY_ATTACK_FX`, arbitrates client `ENEMY_DAMAGE` hit claims on `VoxelEnemy` / `BossShieldPylon` `netId`s, and broadcasts `ENEMY_KILLED` so **every connected player rolls their own Personal Instanced Loot** locally (`src/loot.js`).
3. **Co-op Downed / Revive & Cyber-Forge Sync**:
   - **Downed & `3.0m / 3.0s` Revive (`DOWNED`, `REVIVE_PROGRESS`, `REVIVE_COMPLETE`, `SQUAD_WIPE`)**: Reaching `0 HP` in Co-op enters `DOWNED` crawl state with a pulsing `3.0m` 3D revive ring instead of immediate defeat. Any standing teammate within `3.05m` charges a `3.0s` revive; if all squadmates go down simultaneously, Host broadcasts `SQUAD_WIPE` -> `GAME_STATES.SUMMARY` extraction for all peers.
   - **Synchronized Cyber-Forge Drafts (`FORGE_SYNC`)**: Each peer drafts their own 1-of-3 Cyber-Forge Blessing locally (`GAME_STATES.DRAFT`), displaying `"Waiting for Squad (X/Y Ready)..."` until all connected squadmates imprint their blessing and the Exit Rift Portal activates.
