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
    wallColor: '#0e131c',
    floorColor: '#080b11',
    accentColor: '#00f2ff',
    fogColor: '#05080e',
    fogDensity: 0.017,
    lightColor: '#88f4ff',
  },
  DATA_VAULT: {
    id: 'DATA_VAULT',
    name: 'DATA VAULT // ARCHIVE 04',
    subtitle: 'SUB-ZERO MAINFRAME',
    wallColor: '#0b1426',
    floorColor: '#060c18',
    accentColor: '#1e78ff',
    fogColor: '#040914',
    fogDensity: 0.019,
    lightColor: '#66a8ff',
  },
  ALIEN_SANCTUM: {
    id: 'ALIEN_SANCTUM',
    name: 'ALIEN SANCTUM // RELIC 09',
    subtitle: 'XENO-LITHOGRAPH VAULT',
    wallColor: '#0a1914',
    floorColor: '#06100c',
    accentColor: '#00ff88',
    fogColor: '#040d09',
    fogDensity: 0.02,
    lightColor: '#7affc2',
  },
  SLAG_FOUNDRY: {
    id: 'SLAG_FOUNDRY',
    name: 'SLAG FOUNDRY // KILN 12',
    subtitle: 'MOLTEN SMELTERY',
    wallColor: '#1e110c',
    floorColor: '#120a07',
    accentColor: '#ff6a00',
    fogColor: '#110704',
    fogDensity: 0.021,
    lightColor: '#ffaa55',
  },
  REACTOR_CORE: {
    id: 'REACTOR_CORE',
    name: 'REACTOR CORE // SINGULARITY',
    subtitle: 'HYPER-FLUX CONTAINMENT',
    wallColor: '#190c24',
    floorColor: '#0f0717',
    accentColor: '#e100ff',
    fogColor: '#0c0414',
    fogDensity: 0.019,
    lightColor: '#f285ff',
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
