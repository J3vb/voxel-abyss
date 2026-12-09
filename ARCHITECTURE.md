# Voxel Abyss — Architecture & Shared Technical Contracts

> **Single Technical Source of Truth** for **Claude** and **Antigravity**.
> Read this document alongside `STATUS.md` before modifying any file in `voxel-abyss`. Any intentional change to public exports, data contracts, `userData` raycast hooks, or `localStorage` schemas **must** update this file in the same commit/PR.

---

## 1. Architectural Pillars (Non-Negotiable)

1. **Zero-Build Vanilla ES Modules (GitHub Pages Native)**
   - The game runs directly from static files via `<script type="importmap">` and `<script type="module" src="./src/main.js"></script>` in `index.html` (with `.nojekyll` at root).
   - **NO** `npm`, `package.json`, `node_modules`, Vite/Webpack/Rollup bundlers, or TypeScript build steps.
   - External runtime libraries are restricted to CDN ESM imports declared in `index.html`'s `importmap` (currently Three.js `0.187.0` + `three/addons/`; Phase 5 adds PeerJS ESM via CDN).
2. **100% Procedural Assets (Zero External Binary Files)**
   - **NO** `.glb`, `.gltf`, `.obj`, `.png`, `.jpg`, `.webp`, `.mp3`, `.wav`, or `.ogg` files anywhere in the repo.
   - **3D Voxel Rigs**: Assembled procedurally from `THREE.BoxGeometry` / `OctahedronGeometry` / `IcosahedronGeometry` hierarchies (`src/models.js` is the designated shared rig module; existing inline builders in `combat.js`, `enemies.js`, `hub.js`, `world.js`, and `loot.js` follow the same procedural BoxGeometry pattern).
   - **Textures**: Generated procedurally via HTML5 `<canvas>` (`THREE.CanvasTexture` with `THREE.NearestFilter` and `generateMipmaps = false`) in `src/textures.js`.
   - **Audio**: Synthesized in real time via the Web Audio API (`OscillatorNode`, `BiquadFilterNode`, white-noise `AudioBuffer`, `DynamicsCompressorNode`) in `src/audio.js`.
3. **Strict Three.js GPU Memory Hygiene**
   - Every room transition (`VoxelWorld.clearEnvironment()`), wave reset (`EnemyManager.clearAll()`), FX reset (`CombatController.clearActiveEffects()`), and ground-loot clear (`LootManager.clearGroundDrops()`) **must** remove meshes/lights from the scene graph and call `.dispose()` on dynamically allocated `BufferGeometry`, `Material`, and `CanvasTexture` instances.
4. **No Mid-Combat Light-Count Changes or Shader Compiles**
   - Adding or removing a `THREE.Light` (or toggling its `visible`) changes the scene's light count, which makes Three.js recompile every lit shader on the next frame (~1s freeze). Only do this during room loads. To "spawn" a light mid-combat, pre-add it at `intensity = 0` and raise the intensity later.
   - `VoxelWorld.loadDungeonRoom()` pre-builds the room-clear Cyber-Forge + Exit/Extraction Portal rigs, signs and pool lights hidden (`_prepareRoomClearSet`), then runs `_prewarmRoom()` (`renderer.compile` against the composer's render target). `spawnRoomClearPortals(depth)` only adds colliders/interactables and reveals them with a short scale-up.
5. **Sweet-Spot Lighting & HDR Bloom Calibration**
   - `VoxelWorld` uses `ACESFilmicToneMapping` (`toneMappingExposure = 1.14`) and `UnrealBloomPass` calibrated to `threshold = 0.92`, `strength = 0.36`, `radius = 0.38`.
   - Architectural slate/charcoal surfaces keep `emissiveIntensity <= 1.05` (with `#000000` emissive base outside circuit veins) so only true neon conduits, visors, projectiles, portals, and Diablo loot beams (`emissiveIntensity >= 1.25–2.45`) bloom.

---

## 2. Exact Repository File Map & Module Responsibilities

```text
voxel-abyss/
├── .nojekyll                        # Disables Jekyll processing for direct GitHub Pages deployment
├── index.html                       # Entry HTML, Three.js r187 CDN importmap, HUD & 4 Cyber-Modals
├── style.css                        # Dark cyber-voxel HUD, chamfered modals, boss bar & responsive styles
├── ARCHITECTURE.md                  # Shared technical source of truth & data contracts (this file)
├── CLAUDE.md                        # Root instructions automatically loaded by Claude
├── AGENTS.md                        # Universal agent instructions (mirrored workspace rules)
├── STATUS.md                        # Cross-agent handoff & milestone progress log
├── .agents/
│   └── rules/
│       └── project-rules.md         # Antigravity always-on workspace rule mirror
└── src/
    ├── config.js                    # Core frozen constants: GAME_STATES, BIOMES, player & starter weapon baselines
    ├── textures.js                  # Procedural HTML5 <canvas> pixel-art diffuse + emissive CanvasTextures
    ├── audio.js                     # Zero-dependency Web Audio API procedural sound synthesizer
    ├── gear.js                      # Persistent PlayerProfile (localStorage), procedural gear & Cyber-Augments
    ├── blessings.js                 # In-run temporary Roguelite Cyber-Forge Blessings (12 stackable perks)
    ├── hub.js                       # 3D Nexus Station Hub builder & interactive VoxelTargetDummy range
    ├── world.js                     # Three.js renderer/composer, 4-biome dungeon builder, portals & disposal
    ├── combat.js                    # FPS movement/collision, 3D voxel firearm viewmodel, hitscan, abilities & FX
    ├── enemies.js                   # Procedural voxel enemies (4 archetypes + Sector Bosses + Shield Pylons) & AI
    ├── loot.js                      # Diablo-style 3D currency/gear drops, rarity beams, magnet & run banking
    ├── main.js                      # Top-level VoxelAbyssApp state machine, DOM/HUD bindings & main rAF loop
    └── models.js                    # (Reserved / Phase 4.5–5) Centralized procedural 3D voxel rig factories
```

### Module-by-Module Dependency & Export Matrix

#### `index.html`
- **Role**: Declares the CDN `importmap` (`three@0.187.0` and `three/addons/`), Google Fonts (`Chakra Petch`, `JetBrains Mono`), `#game-canvas`, `#damage-vignette`, `#pointer-overlay`, 4 modals (`#armory-modal`, `#augment-modal`, `#blessing-modal`, `#summary-modal`), `#hud`, and loads `./src/main.js`.
- **Dependencies**: `./style.css`, `./src/main.js`, CDN `three@0.187.0`.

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
  - `getEnemyHpMultiplier(depth)`, `getEnemyDmgMultiplier(depth)`, `getEnemyProjectileSpeedMultiplier(depth)`
  - `ELITE_AFFIXES` (`SHIELDED`, `HASTED`, `VOLATILE`, `BULWARK`), `ELITE_AFFIX_IDS`
  - `ROOM_TEMPLATES` (`CENTRAL_CORE`, `TWIN_CATWALKS`, `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, `TIERED_FORTRESS`), `ROOM_TEMPLATE_LABELS`
  - `BIOME_SPAWN_TABLES` (`DATA_VAULT`, `ALIEN_SANCTUM`, `SLAG_FOUNDRY`, `REACTOR_CORE`)

#### `src/textures.js`
- **Role**: Procedural pixel-art `<canvas>` texture generator returning `{ map, emissiveMap, bumpMap }` triples (`THREE.CanvasTexture`, `NearestFilter`, `RepeatWrapping`, `SRGBColorSpace` on diffuse).
- **Imports**: `* as THREE from 'three'`
- **Public Exports**:
  - `createCyberWallTextures(wallHex, accentHex, repeatX = 1, repeatY = 1)`
  - `createFloorGrateTextures(floorHex, accentHex, repeatX = 1, repeatY = 1)`
  - `createEmissiveTrimTextures(accentHex, darkHex = '#171d29', repeatX = 1, repeatY = 1)`
  - `createMoltenLavaTextures(repeatX = 4, repeatY = 1)`
  - `createStarfieldSkylightTextures(accentHex = '#00f2ff', repeatX = 1, repeatY = 1)`

#### `src/audio.js`
- **Role**: Real-time Web Audio API synthesizer with master `DynamicsCompressorNode` limiter. Lazily resumes `AudioContext` on first user gesture.
- **Imports**: *None*.
- **Public Exports**:
  - `class ProceduralAudio`
    - `ensureContext()`
    - `playShoot(type = 'pulse')` — `'pulse' | 'scatter' | 'rail'` (also accepts weapon/archetype IDs via substring match)
    - `playHit(isCrit = false)`
    - `playDash()`, `playJump()`, `playStep()`, `playInteract()`
    - `playLightning()`, `playCryoShatter()`, `playBossSlam()`, `playOverclock()`, `playBlessingPick()`, `playWaveWarp()`

#### `src/gear.js`
- **Role**: Persistent meta-progression layer (`localStorage`), procedural Diablo-lite gear item generator, Armory upgrade/salvage economy, 3-branch permanent Cyber-Augment skill matrix, and unified player stat computation (enforcing `MAX_CRIT_CHANCE = 0.85`).
- **Imports**: `{ DEFAULT_PLAYER_STATS, STARTER_WEAPONS, MAX_CRIT_CHANCE } from './config.js'`
- **Public Exports**:
  - `RARITIES`, `RARITY_ORDER`, `ELEMENT_COLORS`
  - `WEAPON_ARCHETYPES`, `ABILITY_ARCHETYPES`, `ARMOR_ARCHETYPES`
  - `CYBER_AUGMENT_TREE` (`OFFENSE`, `TECH`, `SURVIVAL`)
  - `generateGearItem(slot = 'weapon', level = 1, forcedRarity = null, forcedArchetype = null)`
  - `class GearManager`
    - `onChange(fn)` -> returns unsubscribe callback `() => boolean`
    - `loadProfile()`, `saveProfile()`
    - `getItemById(itemId)`, `getEquippedItem(slot)`, `getEquippedWeaponsList()`
    - `equipItem(itemId)`
    - `getUpgradeCost(item)`, `upgradeItemLevel(itemId)` -> `{ ok, item?, cost?, reason? }`
    - `getSalvageValue(item)`, `salvageItem(itemId)` -> `{ ok, scrapGain?, reason? }`
    - `grantTestSupplyDrop()` -> `GearItem`
    - `addItemToStash(item)`, `addAndEquipItem(item)`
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
- **Role**: Populates the 3D Nexus Station Observatory inside `VoxelWorld` with 4 interactive zones: Armory & Forge Pedestal (`ARMORY_TERMINAL`), Cyber-Augment Shrine (`AUGMENT_SHRINE`), Combat Target Range (`DUMMY_ALPHA`, `DUMMY_BETA` via internal `VoxelTargetDummy` class with live 3s rolling DPS board), and Rift Launch Portal (`RIFT_PORTAL`).
- **Imports**: `* as THREE from 'three'`, `./models.js`
- **Public Exports**:
  - `buildNexusHub(world, mats)` -> `{ dummies: VoxelTargetDummy[], update(dt, elapsed) }`
- **Cross-Module Contract with `VoxelWorld`**: Uses `world.envGroup`, `world.colliders`, `world.targetMeshes`, `world.interactables`, `world._addBox(...)`, `world._trackMaterial(...)`, `world._trackRig(...)`, `world._disposableGeometries`, `world._disposableMaterials`, and `world._disposableTextures`. **Do not rename or remove these `VoxelWorld` members** without updating `src/hub.js`.

#### `src/world.js`
- **Role**: Owns the `THREE.WebGLRenderer`, `THREE.Scene`, `THREE.PerspectiveCamera`, `EffectComposer` (`RenderPass` + `UnrealBloomPass` + `OutputPass`), lighting rig, AABB `colliders`, `hazardZones`, `raycastMeshes`, `targetMeshes`, `interactables`, `spawnNodes` (18–26 collider-validated dynamic spawn points per room), 5 procedural room templates (`CENTRAL_CORE`, `TWIN_CATWALKS`, `PILLAR_LABYRINTH`, `SUNKEN_ARENA`, `TIERED_FORTRESS`), Optional Overclock Pylon, End-of-Room Cyber-Forge Anvil, and Standby/Active Exit & Extraction Portals.
- **Imports**: `three`, `three/addons/postprocessing/*`, `./config.js`, `./textures.js`, `./hub.js`, `./models.js`
- **Public Exports**:
  - `getBiomeKeyForDepth(depth = 1)` -> `'DATA_VAULT' | 'ALIEN_SANCTUM' | 'SLAG_FOUNDRY' | 'REACTOR_CORE'`
  - `class VoxelWorld`
    - `onResize()`
    - `clearEnvironment()` — disposes all tracked room geometries, materials, and textures and resets arrays/flags
    - `loadHub(biomeOverrideKey = 'NEXUS_HUB')` -> `BiomeConfig`
    - `loadDungeonRoom(depth = 1, biomeKeyOverride = null, templateOverride = null)` -> `BiomeConfig`
    - `loadEnvironment(biomeKey = 'NEXUS_HUB', layoutType = 'HUB')` -> `BiomeConfig`
    - `activateOverclockPylon()` -> `boolean`
    - `disableOverclockPylonIfUnused()`
    - `spawnRoomClearPortals(depth)`
    - `powerDownCyberForgeAndActivatePortals()`
    - `getNearestInteractable(position)` -> `Interactable | null`
    - `update(dt)`, `render()`

#### `src/combat.js`
- **Role**: First-person kinematic controller (WASD, Sprint, Jump, Directional Dash with i-frames, sliding AABB collision with `0.42m` step-up), first-person 3D voxel weapon rigs (`src/models.js`), hitscan raycasting, all 12 Blessing combat hooks (with `85%` max Crit cap and Siphon diminishing returns), directional `BULWARK` / `SHIELDED` hit feedback, `Q` Tactical Abilities (`SHOCK_GRENADE`, `PHASE_NOVA`, `AUTO_TURRET`), environmental lava hazard damage, 4s out-of-combat shield regen, and 3D floating damage/status sprites.
- **Imports**: `* as THREE from 'three'`, `{ DEFAULT_PLAYER_STATS, MAX_CRIT_CHANCE } from './config.js'`, `{ activeBlessingManager, computeVampiricSiphonStats } from './blessings.js'`, `./models.js`
- **Public Exports**:
  - `class CombatController`
    - Constructor: `new CombatController(world, audio, gearManager, blessingManager = activeBlessingManager)`
    - `syncFromGear(fillVitals = false)`
    - `equipWeaponByStashIndex(slotIndex)`, `cycleStashWeapon(delta)`, `reload()`
    - `resetSpawn(x = 0, y = 0.05, z = 13.5, yaw = 0)`
    - `onMouseMove(movementX, movementY)`, `setKey(code, isDown)`, `setPrimaryFire(isDown)`, `clearInputs()`
    - `triggerJump()`, `triggerDash()`, `triggerAbility()`, `getEffectiveAbilityCooldown()`
    - `notifyEnemyKilled({ centerPos, position, wasChilled })`
    - `takePlayerDamage(rawAmount, sourcePos = null, isHazard = false)`
    - `spawnFloatingStatusText(worldPos, text, colorHex = '#00f2ff')`
    - `spawnFloatingDamageNumber(worldPos, amount, isCrit = false, elementColor = '#ecf4ff')`
    - `clearActiveEffects()`, `restoreFullVitals()`
    - `update(dt, controlsEnabled = true)`
    - `getHudState()` -> `HudTelemetrySnapshot`
    - Callback hook: `combat.onPlayerDefeated = () => void`

#### `src/enemies.js`
- **Role**: Spawns, animates (`animateRig`), steers, and disposes 8 procedural voxel enemy archetypes (`HOVER_DRONE`, `STALKER_HOUND`, `LASER_TURRET`, `HEAVY_GOLEM`, `AEGIS_ORB`, `PHASE_BLINKER`, `SLAG_BOMBARDIER`, `SHOCK_SPIDER`) plus Depth-5n `SECTOR_BOSS` sovereigns (`THE CORE WARDEN` / `OBSIDIAN OVERLORD`) with 3 orbiting `BossShieldPylon` weakpoints, exponential difficulty scaling, 4 Elite Affixes (`SHIELDED`, `HASTED`, `VOLATILE`, `BULWARK`), `0.8s` holographic warp-in beams, multi-tier ground elevation traversal, 2 staggered waves from Depth 4+, arcing mortar shells, volatile death bombs, and rig-shatter death bursts.
- **Imports**: `* as THREE from 'three'`, `./config.js`, `./models.js`
- **Public Exports**:
  - `ENEMY_TYPES` (`Object.freeze({ HOVER_DRONE, STALKER_HOUND, LASER_TURRET, HEAVY_GOLEM, AEGIS_ORB, PHASE_BLINKER, SLAG_BOMBARDIER, SHOCK_SPIDER, SECTOR_BOSS })`)
  - `class EnemyManager`
    - Constructor: `new EnemyManager(world, audio, onEnemyKilledCallback = null, onBossEventCallback = null)`
    - `clearAll()`, `applyOverclockModifiers()`
    - `getActiveBoss()` -> `{ name, subtitle, hp, maxHp, activePylons, totalPylons, isShielded, accentHex } | null`
    - `getWaveStatus()` -> `{ currentWave, totalWaves, pendingWave2Count }`
    - `spawnWaveForDepth(depth, biomeAccent = '#1e78ff', playerSpawnPos, biomeKeyOverride = null)` -> `number` (total room enemy count including queued Wave 2)
    - `getAliveCount()` -> `number` (`enemies.length + _pendingWave2Specs.length`)
    - `spawnWarpInBeam(pos, colorHex, height)`, `spawnMortarShell(startPos, targetGroundPos, damage, flightDuration)`, `spawnVolatileDeathBomb(groundPos, damage)`
    - `spawnShockwaveRing(origin, damage, colorHex = '#ff3d57', maxRadius = 23.5, speed = 13.5)`
    - `spawnEnemyProjectile(origin, targetPos, speed, damage, colorHex, size = 0.16)`
    - `spawnShatterBurst(...)`, `spawnRigShatter(...)`
    - `handleEnemyKilled(enemy)`, `harvestDeadEnemies()`
    - `update(dt, elapsed, combat)`

#### `src/loot.js`
- **Role**: Spawns physical 3D loot drops (`SCRAP` gold cubes, `DATA_CORE` cyan octahedrons, and `GEAR` encrypted voxel cubes with tall Diablo-style rarity light beams via `src/models.js`), handles `5.4m` currency auto-magnetism, computes ground-vs-equipped gear comparison deltas (`[E] Equip Now` / `[F] Send to Hub Stash`), tracks `runInventory`, and permanently banks run rewards into `GearManager` on extraction or defeat.
- **Imports**: `* as THREE from 'three'`, `{ generateGearItem } from './gear.js'`, `./models.js`
- **Public Exports**:
  - `BEAM_COLORS` (`Object.freeze({ COMMON, RARE, EPIC, LEGENDARY })`)
  - `class LootManager`
    - Constructor: `new LootManager(world, audio, gearManager)`
    - `resetRunInventory(startDepth = 1)`
    - `clearGroundDrops()`
    - `spawnDropsForKill({ position, isElite = false, isBoss = false, depth = 1, dropMultiplier = 1 })`
    - `spawnCurrencyDrop(kind, amount, origin)` — `kind: 'SCRAP' | 'DATA_CORE'`
    - `spawnGearDrop(item, origin)`
    - `equipNearestGearDrop()` -> `GearItem | null`
    - `stashNearestGearDrop()` -> `GearItem | null`
    - `bankAndFinalizeRun(outcome = 'EXTRACTED')` -> `RunSummarySnapshot`
    - `getNearestGearComparison()` -> `{ item, beamHex, currentEquippedName, deltaText, deltaColor } | null`
    - `update(dt, elapsed, playerPos, onCurrencyPickup = null)`

#### `src/main.js`
- **Role**: Entry orchestrator (`class VoxelAbyssApp`, attached to `window.__voxelAbyss` on `DOMContentLoaded`). Manages `GAME_STATES` transitions, PointerLock lifecycle, modal rendering (`ARMORY`, `AUGMENT`, `DRAFT`, `SUMMARY`), HUD synchronization, URL QA shortcuts (`?depth=N`, `?forge=1`, `?overclock=1`, `?template=NAME`, `?affix=ID`), and the fail-safe `requestAnimationFrame` loop.
- **Imports**: `./config.js`, `./audio.js`, `./gear.js`, `./blessings.js`, `./world.js`, `./combat.js`, `./enemies.js`, `./loot.js`
- **Public Exports**: *None* (top-level application bootstrapper).

#### `src/models.js` *(Centralized Shared Procedural Voxel Rig Factory)*
- **Role**: Canonical home for PBR material tiers (`createCarbonMaterial`, `createGunmetalMaterial`, `createCoreMaterial`, `createTrimMaterial`, `createViewmodelMaterials`), articulated enemy rigs (`buildEnemyRig` across all 8 enemy archetypes + Sector Bosses), first-person weapon rigs (`buildWeaponRig`), Hub target dummy/vendor rigs (`buildTargetDummyRig`, `buildVendorTerminalRig`), Rift Portals & Cyber-Forge Anvils (`buildRiftPortalRig`, `buildForgeAnvilRig`), loot light beams (`buildLightBeam`), procedural animations (`animateRig`), death shatter extraction (`createShatterPieces`), and disposal (`disposeRig`). Phase 5's 3rd-person Co-op Exosuit Player Rig belongs here as well.

---

## 3. Core Data Contracts

### 3.1 `GAME_STATES` (`src/config.js`)

```js
export const GAME_STATES = Object.freeze({
  TITLE: 'TITLE',     // Reserved for Title / Co-op Lobby screen
  HUB: 'HUB',         // Nexus Station Observatory (safe zone, Armory, Shrine, Target Range)
  COMBAT: 'COMBAT',   // Active 4-biome dungeon room delve (also post-clear portal walk)
  DRAFT: 'DRAFT',     // 3-card Cyber-Forge Blessing selection modal open
  SUMMARY: 'SUMMARY', // End-of-run Extraction / Hull Breach summary modal open
});
```

- **PointerLock & Modal Rule**: Whenever `activeModal` is non-null (`'ARMORY' | 'AUGMENT' | 'DRAFT' | 'SUMMARY'`), `CombatController.clearInputs()` is called and `document.exitPointerLock()` releases the cursor. Closing a modal re-requests PointerLock cleanly.
- **Deferred Defeat Transition**: Player death inside an enemy projectile/shockwave tick sets `this._pendingPlayerDefeat = true` and resolves **after** `enemies.update(...)` finishes so `enemies.clearAll()` never mutates arrays mid-iteration.

### 3.2 `BIOMES` & Depth Progression (`src/config.js`, `src/world.js`)

Each entry in `BIOMES` conforms to:

```js
{
  id: 'DATA_VAULT',               // Matches object key in BIOMES & BIOME_ORDER
  name: 'DATA VAULT // ARCHIVE 04',
  subtitle: 'SUB-ZERO MAINFRAME',
  wallColor: '#0b1426',           // Hex string
  floorColor: '#060c18',          // Hex string
  accentColor: '#1e78ff',         // Hex string (drives neon veins, lights & CSS --biome-accent)
  fogColor: '#040914',            // Hex string
  fogDensity: 0.019,              // Number (scaled by 0.64 in FogExp2)
  lightColor: '#66a8ff',          // Hex string
}
```

| Depth Range | Biome Key (`getBiomeKeyForDepth`) | Accent | Special Room Mechanics |
| :--- | :--- | :--- | :--- |
| Hub (`depth = 0`) | `NEXUS_HUB` | `#00f2ff` | Armory, Augment Shrine, 2 Target Dummies, Rift Launch Portal |
| Depth `1–3` | `DATA_VAULT` | `#1e78ff` | Elevated tactical decks, pillars, 50% Overclock Pylon |
| Depth `4–6` | `ALIEN_SANCTUM` | `#00ff88` | Depth 5 spawns Sector Boss (`THE CORE WARDEN`); Depth 6+ spawns 2 Room Elites |
| Depth `7–9` | `SLAG_FOUNDRY` | `#ff6a00` | 3 animated molten lava floor hazard channels (`22 DPS`, `BURN`) |
| Depth `10+` | `REACTOR_CORE` | `#e100ff` | Central rotating 3-ring quantum reactor pillar (suspended overhead on Depth `10n` Boss rooms) |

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
    weapon: 'itm_...',
    ability: 'itm_...',
    armor: 'itm_...',
  },
}
```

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

3. **`EnemyManager` Kill Callback Payload (`onEnemyKilledCallback(killInfo)`)**:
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
- Hub (`src/hub.js`): `'ARMORY_TERMINAL'`, `'AUGMENT_SHRINE'`, `'RIFT_PORTAL'`
- Dungeon (`src/world.js`): `'OVERCLOCK_PYLON'`, `'CYBER_FORGE_PEDESTAL'`, `'NEXT_DEPTH_PORTAL'`, `'EXTRACT_HUB_PORTAL'`

### 3.7 QA URL Query Parameters

Supported out of the box for rapid browser testing without modifying code:
- `?depth=5` — Boots directly into Combat Depth `N` (e.g., `?depth=5` or `?depth=10` for Sector Bosses, `?depth=7` for Slag Foundry lava hazards).
- `?depth=3&forge=1` — Auto-clears the wave, spawns the Cyber-Forge Anvil + Exit/Extraction Portals, and teleports the player in front of the Anvil.
- `?depth=2&overclock=1` — Forces the Optional Overclock Pylon to spawn near the room entrance (`100%` instead of `50%`).

---

## 4. Multiplayer Readiness (Phase 5 PeerJS Co-op)

Phase 5 introduces **2–4 Player PeerJS WebRTC Co-op Multiplayer** (Host-authoritative room/AI/world state + responsive client-predicted movement and hitscan). Because the repo deploys as a static GitHub Pages site with zero backend servers, PeerJS DataChannels will carry all session state.

To keep the codebase ready for PeerJS without invasive rewrites, **all edits by Claude and Antigravity must preserve strict separation between logical game events and Three.js/DOM rendering**:

1. **Decouple Core Gameplay Events from Rendering**:
   - **`onShoot`**: Logical shot parameters (`{ playerId, origin, directions, weaponArchetype, element, color, isOverloaded }`) must be separable from visual tracer/muzzle/spark rendering (`_spawnTracer`, `_spawnImpactSparks`, `audio.playShoot`) so remote peer shots render identically through the same FX helpers without re-running local ammo/raycast state.
   - **`onEnemyDamage`**: Assigning deterministic `enemyId`s (`en_0`, `en_1`, `pylon_0`...) to `VoxelEnemy` and `BossShieldPylon` allows client hitscans/abilities to emit `{ enemyId, amount, element, isCrit, hitPoint }` while the Host arbitrates authoritative HP/shield state and broadcasts damage/shatter events + floating number triggers.
   - **`onRoomClear`**: Room-clear detection (`enemies.getAliveCount() === 0`) should trigger a clean state transition hook (`spawnRoomClearPortals(depth)`) driven by the Host's authoritative wave clear event, ensuring all peers unlock the Cyber-Forge Anvil simultaneously and each peer drafts their own independent 3-card Blessing locally (`DRAFT` modal is per-player).
   - **`onLootDrop`**: Currency pickups (`SCRAP`, `DATA_CORE`) and Encrypted Gear Core drops (`GEAR`) should either roll locally per peer on authoritative kill broadcast (`killInfo`) **or** carry deterministic `dropId`s so co-op teammates never suffer race-condition crashes or missing meshes.
2. **Deterministic Room Generation**:
   - Room layout variations (such as `hasOverclockPylon` 50% spawn roll and enemy spawn anchor selection) should accept an optional room seed or explicit Host descriptor `{ depth, biomeKey, hasOverclockPylon }` so every connected peer constructs identical `world.colliders` and `world.interactables`.
3. **Remote Co-op Player Avatars (`src/models.js`)**:
   - Remote teammates will be rendered as chunky procedural 3D Cyber-Voxel Exosuits built in `src/models.js`, interpolating `{ position, yaw, pitch, weaponArchetype, dominantSchoolColor, isDashing, hp, shield }` at 20–30 Hz and disposing all geometries/materials/nameplate `CanvasTexture`s cleanly when a peer disconnects.
