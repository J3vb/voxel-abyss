/**
 * src/config.js
 * Single source of truth for shared data contracts across Voxel Abyss modules.
 */

export const GAME_STATES = Object.freeze({
  TITLE: 'TITLE',
  HUB: 'HUB',
  COMBAT: 'COMBAT',
  DRAFT: 'DRAFT',
  SUMMARY: 'SUMMARY',
});

export const BIOMES = Object.freeze({
  NEXUS_HUB: {
    id: 'NEXUS_HUB',
    name: 'NEXUS HUB // SECTOR 00',
    subtitle: 'OBSIDIAN SANCTUARY',
    wallColor: '#2a3544',
    floorColor: '#253040',
    accentColor: '#00f2ff',
    secondaryAccent: '#ffb800',
    fogColor: '#0c1219',
    fogDensity: 0.0105,
    lightColor: '#c4f6ff',
    skyColor: '#8fc6dc',
    groundBounceColor: '#3a3426',
  },
  DATA_VAULT: {
    id: 'DATA_VAULT',
    name: 'DATA VAULT // ARCHIVE 04',
    subtitle: 'SUB-ZERO MAINFRAME',
    wallColor: '#2c3b4e',
    floorColor: '#273648',
    accentColor: '#24c8ff',
    secondaryAccent: '#7ce4ff',
    fogColor: '#0c131d',
    fogDensity: 0.0108,
    lightColor: '#b8ecff',
    skyColor: '#86bedc',
    groundBounceColor: '#22405e',
  },
  ALIEN_SANCTUM: {
    id: 'ALIEN_SANCTUM',
    name: 'ALIEN SANCTUM // RELIC 09',
    subtitle: 'XENO-LITHOGRAPH VAULT',
    wallColor: '#283d35',
    floorColor: '#23372f',
    accentColor: '#00ff88',
    secondaryAccent: '#7affcb',
    fogColor: '#0a1511',
    fogDensity: 0.0112,
    lightColor: '#b2ffe0',
    skyColor: '#8ad6bc',
    groundBounceColor: '#1f4a38',
  },
  SLAG_FOUNDRY: {
    id: 'SLAG_FOUNDRY',
    name: 'SLAG FOUNDRY // KILN 12',
    subtitle: 'MOLTEN SMELTERY',
    wallColor: '#422e25',
    floorColor: '#3a2921',
    accentColor: '#ff6a00',
    secondaryAccent: '#f5be0b',
    fogColor: '#160d09',
    fogDensity: 0.0116,
    lightColor: '#ffd094',
    skyColor: '#d6a27a',
    groundBounceColor: '#7a3412',
  },
  REACTOR_CORE: {
    id: 'REACTOR_CORE',
    name: 'REACTOR CORE // SINGULARITY',
    subtitle: 'HYPER-FLUX CONTAINMENT',
    wallColor: '#352d47',
    floorColor: '#2d263e',
    accentColor: '#e100ff',
    secondaryAccent: '#9d7bff',
    fogColor: '#120b1c',
    fogDensity: 0.011,
    lightColor: '#f7b8ff',
    skyColor: '#c3a2dc',
    groundBounceColor: '#4c2070',
  },
});

export const BIOME_ORDER = Object.freeze([
  'NEXUS_HUB',
  'DATA_VAULT',
  'ALIEN_SANCTUM',
  'SLAG_FOUNDRY',
  'REACTOR_CORE',
]);

export const DEFAULT_PLAYER_STATS = Object.freeze({
  maxHp: 100,
  maxShield: 75,
  moveSpeed: 9.2,
  sprintMultiplier: 1.38,
  dashSpeed: 28.0,
  dashCooldown: 1.15,
  critChance: 0.15,
  critMultiplier: 2.0,
});

export const STARTER_WEAPONS = Object.freeze({
  PULSE_RIFLE: {
    id: 'PULSE_RIFLE',
    name: 'VX-9 Pulse Rifle',
    rarity: 'COMMON',
    level: 1,
    damage: 18,
    fireRate: 9.5, // rounds per second
    magSize: 32,
    reloadTime: 1.25,
    projectileSpeed: 180,
    spread: 0.014,
    pellets: 1,
    automatic: true,
    soundType: 'pulse',
    color: '#00f2ff',
  },
  ARC_SCATTERGUN: {
    id: 'ARC_SCATTERGUN',
    name: 'SG-4 Arc Scattergun',
    rarity: 'RARE',
    level: 1,
    damage: 11, // per pellet (8 pellets)
    fireRate: 1.5,
    magSize: 8,
    reloadTime: 1.65,
    projectileSpeed: 140,
    spread: 0.072,
    pellets: 8,
    automatic: false,
    soundType: 'scatter',
    color: '#ffb800',
  },
  RAIL_REVOLVER: {
    id: 'RAIL_REVOLVER',
    name: 'MK-II Rail Revolver',
    rarity: 'EPIC',
    level: 1,
    damage: 58,
    fireRate: 2.4,
    magSize: 6,
    reloadTime: 1.4,
    projectileSpeed: 260,
    spread: 0.003,
    pellets: 1,
    automatic: false,
    soundType: 'rail',
    color: '#3b82ff',
  },
});

export const STARTER_WEAPON_ORDER = Object.freeze([
  'PULSE_RIFLE',
  'ARC_SCATTERGUN',
  'RAIL_REVOLVER',
]);

// ============================================================================
// Phase 4.5: Exponential Difficulty Scaling, Elite Affixes, Room Templates & Biome Spawn Tables
// ============================================================================

export const MAX_CRIT_CHANCE = 0.85;

export const DIFFICULTY_SCALING = Object.freeze({
  hpExponentBase: 1.26,
  dmgExponentBase: 1.14,
  projSpeedPerDepth: 0.035,
  maxProjSpeedMult: 1.55,
  eliteAffixStartDepth: 4,
  staggeredWaveStartDepth: 4,
  minPlayerSpawnClearance: 10.0,
  warpInDuration: 0.8,
});

// Rift Launch difficulty tiers, applied on top of depth scaling (and synced to co-op via LAUNCH_RUN)
export const DIFFICULTY_TIERS = Object.freeze({
  STANDARD: Object.freeze({
    id: 'STANDARD',
    numeral: 'I',
    label: 'STANDARD',
    color: '#00f2ff',
    enemyHpMult: 1.0,
    enemyDmgMult: 1.0,
    eliteAffixChanceBonus: 0,
    eliteAffixStartDepth: 4,
    minAffixedRatio: 0.25,
    scrapMult: 1.0,
    gearDropMult: 1.0,
    rarityUpgradeChance: 0,
    maxUpgradeRarity: 'RARE',
    bonusCoreChance: 0,
    bossLegendaryBonus: 0,
    summary: 'Baseline hostiles. Standard Scrap and loot.',
  }),
  OVERCLOCKED: Object.freeze({
    id: 'OVERCLOCKED',
    numeral: 'II',
    label: 'OVERCLOCKED',
    color: '#ffb800',
    enemyHpMult: 1.45,
    enemyDmgMult: 1.3,
    eliteAffixChanceBonus: 0.12,
    eliteAffixStartDepth: 3,
    minAffixedRatio: 0.32,
    scrapMult: 1.35,
    gearDropMult: 1.35,
    rarityUpgradeChance: 0.35,
    maxUpgradeRarity: 'EPIC',
    bonusCoreChance: 0.08,
    bossLegendaryBonus: 0.1,
    summary: 'More Elites. +35% Scrap and better Rare/Epic odds.',
  }),
  ABYSSAL: Object.freeze({
    id: 'ABYSSAL',
    numeral: 'III',
    label: 'ABYSSAL',
    color: '#ff3d57',
    enemyHpMult: 2.1,
    enemyDmgMult: 1.65,
    eliteAffixChanceBonus: 0.25,
    eliteAffixStartDepth: 1,
    minAffixedRatio: 0.45,
    scrapMult: 1.8,
    gearDropMult: 1.5,
    rarityUpgradeChance: 0.55,
    maxUpgradeRarity: 'LEGENDARY',
    bonusCoreChance: 0.2,
    bossLegendaryBonus: 0.3,
    summary: 'Elite affixes everywhere. +80% Scrap, bonus Data Cores, boosted Epic/Legendary.',
  }),
});

export const DIFFICULTY_TIER_ORDER = Object.freeze(['STANDARD', 'OVERCLOCKED', 'ABYSSAL']);

export function getDifficultyTier(tierId = 'STANDARD') {
  return DIFFICULTY_TIERS[tierId] || DIFFICULTY_TIERS.STANDARD;
}

// Active weapon loadout size (hotkeys 1-4)
export const MAX_WEAPON_LOADOUT = 4;

export function getEnemyHpMultiplier(depth = 1) {
  return Math.pow(DIFFICULTY_SCALING.hpExponentBase, Math.max(0, depth - 1));
}

export function getEnemyDmgMultiplier(depth = 1) {
  return Math.pow(DIFFICULTY_SCALING.dmgExponentBase, Math.max(0, depth - 1));
}

export function getEnemyProjectileSpeedMultiplier(depth = 1) {
  return Math.min(
    DIFFICULTY_SCALING.maxProjSpeedMult,
    1 + Math.max(0, depth - 1) * DIFFICULTY_SCALING.projSpeedPerDepth
  );
}

export const ELITE_AFFIXES = Object.freeze({
  SHIELDED: {
    id: 'SHIELDED',
    label: 'SHIELDED',
    color: '#29b6f6',
    shieldRatio: 0.6,
  },
  HASTED: {
    id: 'HASTED',
    label: 'HASTED',
    color: '#ffee58',
    speedMult: 1.35,
    attackSpeedMult: 1.35,
  },
  VOLATILE: {
    id: 'VOLATILE',
    label: 'VOLATILE',
    color: '#ff5722',
    fuseTime: 1.2,
    blastRadius: 4.6,
  },
  BULWARK: {
    id: 'BULWARK',
    label: 'BULWARK',
    color: '#b388ff',
    frontalReduction: 0.35,
  },
});

export const ELITE_AFFIX_IDS = Object.freeze(Object.keys(ELITE_AFFIXES));

export const ROOM_TEMPLATES = Object.freeze([
  'CENTRAL_CORE',
  'TWIN_CATWALKS',
  'PILLAR_LABYRINTH',
  'SUNKEN_ARENA',
  'TIERED_FORTRESS',
]);

export const ROOM_TEMPLATE_LABELS = Object.freeze({
  CENTRAL_CORE: 'CENTRAL CORE',
  TWIN_CATWALKS: 'TWIN CATWALKS',
  PILLAR_LABYRINTH: 'PILLAR LABYRINTH',
  SUNKEN_ARENA: 'SUNKEN ARENA',
  TIERED_FORTRESS: 'TIERED FORTRESS',
});

/**
 * Biome-specific enemy spawn weight tables giving each sector a distinct signature rhythm:
 * - DATA_VAULT:     Aegis Support Orb + Hover Drones + Laser Turrets
 * - ALIEN_SANCTUM:  Phase Blinkers + Stalker Hounds + Hover Drones
 * - SLAG_FOUNDRY:   Slag Bombardiers + Laser Turrets + Hover Drones
 * - REACTOR_CORE:   Shock Spider packs + Phase Blinkers + Aegis Support Orbs + Slag Bombardiers
 */
export const BIOME_SPAWN_TABLES = Object.freeze({
  DATA_VAULT: [
    { type: 'AEGIS_ORB', weight: 28 },
    { type: 'HOVER_DRONE', weight: 32 },
    { type: 'LASER_TURRET', weight: 24 },
    { type: 'STALKER_HOUND', weight: 16 },
  ],
  ALIEN_SANCTUM: [
    { type: 'PHASE_BLINKER', weight: 38 },
    { type: 'STALKER_HOUND', weight: 32 },
    { type: 'HOVER_DRONE', weight: 18 },
    { type: 'AEGIS_ORB', weight: 12 },
  ],
  SLAG_FOUNDRY: [
    { type: 'SLAG_BOMBARDIER', weight: 38 },
    { type: 'LASER_TURRET', weight: 24 },
    { type: 'HOVER_DRONE', weight: 20 },
    { type: 'STALKER_HOUND', weight: 18 },
  ],
  REACTOR_CORE: [
    { type: 'SHOCK_SPIDER', weight: 42 },
    { type: 'PHASE_BLINKER', weight: 22 },
    { type: 'AEGIS_ORB', weight: 18 },
    { type: 'SLAG_BOMBARDIER', weight: 18 },
  ],
});


/**
 * Player Settings (persisted separately from the gear profile under SETTINGS_STORAGE_KEY).
 * - mouseSensitivity: multiplier on the base look speed (1.0 = original feel)
 * - fov: base vertical camera FOV in degrees (sprint/dash kick is added on top)
 * - masterVolume: 0..1 master gain scale
 * - graphicsQuality: 'HIGH' (bloom + 2048 shadows + up to 2x pixel ratio) | 'LOW' (no bloom, no shadows, 1x pixel ratio)
 */
export const SETTINGS_STORAGE_KEY = 'voxel_abyss_settings_v1';

export const SETTINGS_LIMITS = Object.freeze({
  mouseSensitivity: Object.freeze({ min: 0.2, max: 2.5, step: 0.05 }),
  fov: Object.freeze({ min: 70, max: 110, step: 1 }),
  masterVolume: Object.freeze({ min: 0, max: 1, step: 0.01 }),
});

export const GRAPHICS_QUALITY_LEVELS = Object.freeze(['HIGH', 'LOW']);

export const DEFAULT_SETTINGS = Object.freeze({
  mouseSensitivity: 1.0,
  fov: 76,
  masterVolume: 0.8,
  graphicsQuality: 'HIGH',
});
