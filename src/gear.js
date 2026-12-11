/**
 * src/gear.js
 * Persistent Player Profile, Procedural Gear Generator, Hub Forging/Stash,
 * and 3-Branch Permanent Cyber-Augment Tree saved automatically in localStorage.
 */

import {
  DEFAULT_PLAYER_STATS,
  STARTER_WEAPONS,
  MAX_CRIT_CHANCE,
  MAX_WEAPON_LOADOUT,
  DIFFICULTY_TIERS,
} from './config.js';

const STORAGE_KEY = 'voxel_abyss_profile_v2';

export const RARITIES = Object.freeze({
  COMMON: {
    id: 'COMMON',
    label: 'Common',
    color: '#9fb3c8',
    statMult: 1.0,
    affixCount: 1,
    salvageScrap: 25,
    upgradeBaseCost: 45,
  },
  RARE: {
    id: 'RARE',
    label: 'Rare',
    color: '#2979ff',
    statMult: 1.18,
    affixCount: 1,
    salvageScrap: 55,
    upgradeBaseCost: 75,
  },
  EPIC: {
    id: 'EPIC',
    label: 'Epic',
    color: '#d500f9',
    statMult: 1.38,
    affixCount: 2,
    salvageScrap: 110,
    upgradeBaseCost: 120,
  },
  LEGENDARY: {
    id: 'LEGENDARY',
    label: 'Legendary',
    color: '#ffb800',
    statMult: 1.65,
    affixCount: 3,
    salvageScrap: 220,
    upgradeBaseCost: 185,
  },
});

export const RARITY_ORDER = Object.freeze(['COMMON', 'RARE', 'EPIC', 'LEGENDARY']);

export const ELEMENT_COLORS = Object.freeze({
  KINETIC: '#00f2ff',
  VOLT: '#38b6ff',
  CRYO: '#64ffda',
  BURN: '#ff6d00',
  VOID: '#e040fb',
});

export const WEAPON_ARCHETYPES = Object.freeze({
  PULSE_RIFLE: {
    ...STARTER_WEAPONS.PULSE_RIFLE,
    archetypeId: 'PULSE_RIFLE',
    baseName: 'Pulse Rifle',
  },
  ARC_SCATTERGUN: {
    ...STARTER_WEAPONS.ARC_SCATTERGUN,
    archetypeId: 'ARC_SCATTERGUN',
    baseName: 'Arc Scattergun',
  },
  RAIL_REVOLVER: {
    ...STARTER_WEAPONS.RAIL_REVOLVER,
    archetypeId: 'RAIL_REVOLVER',
    baseName: 'Rail Revolver',
  },
});

export const ABILITY_ARCHETYPES = Object.freeze({
  SHOCK_GRENADE: {
    archetypeId: 'SHOCK_GRENADE',
    baseName: 'Shock Grenade',
    description: 'Lobs an arc-charge detonation dealing AoE Volt damage.',
    baseDamage: 65,
    cooldown: 5.5,
    radius: 5.2,
    element: 'VOLT',
    color: '#38b6ff',
  },
  PHASE_NOVA: {
    archetypeId: 'PHASE_NOVA',
    baseName: 'Phase Nova',
    description: 'Emits a radial quantum shockwave around you & restores 25 Shield.',
    baseDamage: 82,
    cooldown: 7.0,
    radius: 6.5,
    element: 'VOID',
    color: '#e040fb',
  },
  AUTO_TURRET: {
    archetypeId: 'AUTO_TURRET',
    baseName: 'Auto-Turret',
    description: 'Deploys a hovering voxel sentry drone that fires pulse bolts for 10s.',
    baseDamage: 20,
    cooldown: 10.5,
    duration: 10.0,
    fireRate: 3.5,
    element: 'KINETIC',
    color: '#00ff88',
  },
});

export const ARMOR_ARCHETYPES = Object.freeze({
  AEGIS_CORE: {
    archetypeId: 'AEGIS_CORE',
    baseName: 'Aegis Cyber-Core',
    baseHp: 25,
    baseShield: 35,
    baseShieldRegen: 5.0,
    color: '#00f2ff',
  },
  VANGUARD_CHASSIS: {
    archetypeId: 'VANGUARD_CHASSIS',
    baseName: 'Vanguard Exo-Core',
    baseHp: 45,
    baseShield: 20,
    baseShieldRegen: 3.5,
    color: '#ffb800',
  },
  PHANTOM_WEAVE: {
    archetypeId: 'PHANTOM_WEAVE',
    baseName: 'Phantom Flux-Core',
    baseHp: 15,
    baseShield: 50,
    baseShieldRegen: 7.5,
    color: '#2979ff',
  },
});

const AFFIX_POOL = [
  {
    id: 'CRIT_CHANCE',
    label: 'Crit Chance',
    slots: ['weapon', 'ability', 'armor'],
    min: 0.04,
    max: 0.11,
    format: (v) => `+${Math.round(v * 100)}% Crit Chance`,
  },
  {
    id: 'FIRE_RATE',
    label: 'Fire Rate',
    slots: ['weapon'],
    min: 0.08,
    max: 0.22,
    format: (v) => `+${Math.round(v * 100)}% Fire Rate`,
  },
  {
    id: 'RELOAD_SPEED',
    label: 'Reload Speed',
    slots: ['weapon', 'armor'],
    min: 0.1,
    max: 0.26,
    format: (v) => `+${Math.round(v * 100)}% Reload Speed`,
  },
  {
    id: 'VOLT_DMG',
    label: 'Volt Damage',
    slots: ['weapon', 'ability'],
    element: 'VOLT',
    min: 0.12,
    max: 0.28,
    format: (v) => `+${Math.round(v * 100)}% Volt Damage`,
  },
  {
    id: 'CRYO_DMG',
    label: 'Cryo Damage',
    slots: ['weapon', 'ability'],
    element: 'CRYO',
    min: 0.12,
    max: 0.28,
    format: (v) => `+${Math.round(v * 100)}% Cryo Damage`,
  },
  {
    id: 'BURN_DMG',
    label: 'Burn Damage',
    slots: ['weapon', 'ability'],
    element: 'BURN',
    min: 0.12,
    max: 0.28,
    format: (v) => `+${Math.round(v * 100)}% Burn Damage`,
  },
  {
    id: 'SHIELD_REGEN',
    label: 'Shield Regen',
    slots: ['armor', 'ability'],
    min: 2.0,
    max: 6.5,
    format: (v) => `+${v.toFixed(1)}/s Shield Regen`,
  },
  {
    id: 'MAX_SHIELD',
    label: 'Max Shield',
    slots: ['armor'],
    min: 12,
    max: 34,
    format: (v) => `+${Math.round(v)} Max Shield`,
  },
];

const RARITY_PREFIXES = {
  COMMON: ['Standard', 'Issued', 'Field'],
  RARE: ['Tuned', 'Calibrated', 'Cobalt'],
  EPIC: ['Overclocked', 'Quantum', 'Hyper'],
  LEGENDARY: ['Abyssal', 'Omega', 'Singularity'],
};

/**
 * 3-Branch Permanent Cyber-Augment Tree (OFFENSE, TECH, SURVIVAL - 4 tiers each).
 */
export const CYBER_AUGMENT_TREE = Object.freeze({
  OFFENSE: {
    id: 'OFFENSE',
    title: 'OFFENSE // BALLISTICS',
    color: '#ff6d00',
    nodes: [
      {
        id: 'OFF_1',
        tier: 1,
        name: 'High-Velocity Slugs',
        desc: '+8% Base Weapon Damage per rank',
        maxRank: 3,
        baseCost: 1,
        effect: { weaponDamagePct: 0.08 },
      },
      {
        id: 'OFF_2',
        tier: 2,
        name: 'Precision Optics',
        desc: '+4% Critical Hit Chance per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { critChance: 0.04 },
      },
      {
        id: 'OFF_3',
        tier: 3,
        name: 'Cyclic Overdrive',
        desc: '+7% Weapon Fire Rate per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { fireRatePct: 0.07 },
      },
      {
        id: 'OFF_4',
        tier: 4,
        name: 'Lethal Singularity',
        desc: '+25% Critical Hit Multiplier per rank',
        maxRank: 2,
        baseCost: 3,
        effect: { critMultiplier: 0.25 },
      },
    ],
  },
  TECH: {
    id: 'TECH',
    title: 'TECH // ORDNANCE',
    color: '#00f2ff',
    nodes: [
      {
        id: 'TECH_1',
        tier: 1,
        name: 'Flux Capacitors',
        desc: '+12% Tactical Ability Damage per rank',
        maxRank: 3,
        baseCost: 1,
        effect: { abilityDamagePct: 0.12 },
      },
      {
        id: 'TECH_2',
        tier: 2,
        name: 'Mag-Loader Servos',
        desc: '+10% Weapon Reload Speed per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { reloadSpeedPct: 0.1 },
      },
      {
        id: 'TECH_3',
        tier: 3,
        name: 'Chrono Heatsinks',
        desc: '-10% Tactical Ability Cooldown per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { abilityCooldownReduction: 0.1 },
      },
      {
        id: 'TECH_4',
        tier: 4,
        name: 'Elemental Resonance',
        desc: '+15% Elemental Affix Damage per rank',
        maxRank: 2,
        baseCost: 3,
        effect: { elementalDamagePct: 0.15 },
      },
    ],
  },
  SURVIVAL: {
    id: 'SURVIVAL',
    title: 'SURVIVAL // CHASSIS',
    color: '#00ff88',
    nodes: [
      {
        id: 'SURV_1',
        tier: 1,
        name: 'Reinforced Plating',
        desc: '+20 Max Hull Integrity (HP) per rank',
        maxRank: 3,
        baseCost: 1,
        effect: { maxHp: 20 },
      },
      {
        id: 'SURV_2',
        tier: 2,
        name: 'Barrier Harmonics',
        desc: '+20 Max Shield Matrix per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { maxShield: 20 },
      },
      {
        id: 'SURV_3',
        tier: 3,
        name: 'Thruster Injectors',
        desc: '-10% Dash Cooldown & +4% Move Speed per rank',
        maxRank: 3,
        baseCost: 2,
        effect: { dashCooldownReduction: 0.1, moveSpeedPct: 0.04 },
      },
      {
        id: 'SURV_4',
        tier: 4,
        name: 'Nano- Shield Trickle',
        desc: '+3.5/s Passive Shield Regen per rank',
        maxRank: 2,
        baseCost: 3,
        effect: { shieldRegen: 3.5 },
      },
    ],
  },
});

function uid() {
  return `itm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function rollRarity(forcedRarity = null) {
  if (forcedRarity && RARITIES[forcedRarity]) return forcedRarity;
  const r = Math.random();
  if (r < 0.42) return 'COMMON';
  if (r < 0.74) return 'RARE';
  if (r < 0.92) return 'EPIC';
  return 'LEGENDARY';
}

/**
 * Procedural Gear Generator producing weapons, tactical abilities, or cyber-armor cores.
 * @param {'weapon'|'ability'|'armor'} slot
 * @param {number} level
 * @param {string|null} forcedRarity
 * @param {string|null} forcedArchetype
 */
export function generateGearItem(
  slot = 'weapon',
  level = 1,
  forcedRarity = null,
  forcedArchetype = null
) {
  const cleanLevel = Math.max(1, Math.round(level));
  const rarityKey = rollRarity(forcedRarity);
  const rarity = RARITIES[rarityKey];
  const levelScale = 1 + (cleanLevel - 1) * 0.14;
  const totalMult = rarity.statMult * levelScale;

  // Roll 1-3 unique permanent affixes valid for this slot
  const candidates = AFFIX_POOL.filter((a) => a.slots.includes(slot));
  const shuffled = [...candidates].sort(() => Math.random() - 0.5);
  const chosenAffixes = shuffled.slice(0, rarity.affixCount).map((aff) => {
    const t = 0.25 + Math.random() * 0.75;
    const rawVal = (aff.min + (aff.max - aff.min) * t) * (1 + (cleanLevel - 1) * 0.06);
    const val = aff.id === 'MAX_SHIELD' ? Math.round(rawVal) : Number(rawVal.toFixed(3));
    return {
      id: aff.id,
      element: aff.element || null,
      value: val,
      text: aff.format(val),
    };
  });

  const prefixes = RARITY_PREFIXES[rarityKey];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];

  // Determine dominant element tint from affixes (if any)
  const elemAffix = chosenAffixes.find((a) => a.element);

  if (slot === 'weapon') {
    const keys = Object.keys(WEAPON_ARCHETYPES);
    const archKey =
      forcedArchetype && WEAPON_ARCHETYPES[forcedArchetype]
        ? forcedArchetype
        : keys[Math.floor(Math.random() * keys.length)];
    const arch = WEAPON_ARCHETYPES[archKey];
    const element = elemAffix ? elemAffix.element : 'KINETIC';
    const ventColor = elemAffix ? ELEMENT_COLORS[element] : arch.color;

    return {
      id: uid(),
      slot: 'weapon',
      archetypeId: arch.archetypeId,
      name: `${prefix} ${arch.baseName}`,
      rarity: rarityKey,
      rarityColor: rarity.color,
      level: cleanLevel,
      element,
      color: ventColor,
      baseStats: {
        damage: Math.max(4, Math.round(arch.damage * totalMult)),
        fireRate: Number(arch.fireRate.toFixed(2)),
        magSize: arch.magSize,
        reloadTime: arch.reloadTime,
        spread: arch.spread,
        pellets: arch.pellets || 1,
        automatic: arch.automatic,
        soundType: arch.soundType,
      },
      affixes: chosenAffixes,
      isLocked: false,
    };
  }

  if (slot === 'ability') {
    const keys = Object.keys(ABILITY_ARCHETYPES);
    const archKey =
      forcedArchetype && ABILITY_ARCHETYPES[forcedArchetype]
        ? forcedArchetype
        : keys[Math.floor(Math.random() * keys.length)];
    const arch = ABILITY_ARCHETYPES[archKey];
    const element = elemAffix ? elemAffix.element : arch.element;

    return {
      id: uid(),
      slot: 'ability',
      archetypeId: arch.archetypeId,
      name: `${prefix} ${arch.baseName}`,
      description: arch.description,
      rarity: rarityKey,
      rarityColor: rarity.color,
      level: cleanLevel,
      element,
      color: ELEMENT_COLORS[element] || arch.color,
      baseStats: {
        abilityDamage: Math.round(arch.baseDamage * totalMult),
        cooldown: arch.cooldown,
        radius: arch.radius || 5.0,
        duration: arch.duration || 0,
      },
      affixes: chosenAffixes,
      isLocked: false,
    };
  }

  // Armor slot
  const keys = Object.keys(ARMOR_ARCHETYPES);
  const archKey =
    forcedArchetype && ARMOR_ARCHETYPES[forcedArchetype]
      ? forcedArchetype
      : keys[Math.floor(Math.random() * keys.length)];
  const arch = ARMOR_ARCHETYPES[archKey];

  return {
    id: uid(),
    slot: 'armor',
    archetypeId: arch.archetypeId,
    name: `${prefix} ${arch.baseName}`,
    rarity: rarityKey,
    rarityColor: rarity.color,
    level: cleanLevel,
    element: 'KINETIC',
    color: arch.color,
    baseStats: {
      bonusHp: Math.round(arch.baseHp * totalMult),
      bonusShield: Math.round(arch.baseShield * totalMult),
      shieldRegen: Number((arch.baseShieldRegen * rarity.statMult).toFixed(1)),
    },
    affixes: chosenAffixes,
    isLocked: false,
  };
}

/**
 * Recomputes baseStats of an existing item when its level is upgraded at the Armory Forge.
 */
function rescaleItemForLevel(item, newLevel) {
  const rarity = RARITIES[item.rarity] || RARITIES.COMMON;
  const levelScale = 1 + (newLevel - 1) * 0.14;
  const totalMult = rarity.statMult * levelScale;

  item.level = newLevel;

  if (item.slot === 'weapon') {
    const arch = WEAPON_ARCHETYPES[item.archetypeId] || WEAPON_ARCHETYPES.PULSE_RIFLE;
    item.baseStats.damage = Math.max(4, Math.round(arch.damage * totalMult));
  } else if (item.slot === 'ability') {
    const arch = ABILITY_ARCHETYPES[item.archetypeId] || ABILITY_ARCHETYPES.SHOCK_GRENADE;
    item.baseStats.abilityDamage = Math.round(arch.baseDamage * totalMult);
  } else if (item.slot === 'armor') {
    const arch = ARMOR_ARCHETYPES[item.archetypeId] || ARMOR_ARCHETYPES.AEGIS_CORE;
    item.baseStats.bonusHp = Math.round(arch.baseHp * totalMult);
    item.baseStats.bonusShield = Math.round(arch.baseShield * totalMult);
    item.baseStats.shieldRegen = Number(
      (arch.baseShieldRegen * rarity.statMult * (1 + (newLevel - 1) * 0.08)).toFixed(1)
    );
  }
}

export class GearManager {
  constructor() {
    this.profile = null;
    this._listeners = new Set();
    this._equipLocked = false;
    this._equipLockReason = '';
    this.loadProfile();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    this.saveProfile();
    for (const fn of this._listeners) {
      fn(this.profile);
    }
  }

  loadProfile() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.equipped && Array.isArray(parsed.inventory)) {
          this.profile = parsed;
          this._normalizeProfile();
          return;
        }
      }
    } catch (_) {
      // Fall back to fresh default profile if localStorage is restricted or malformed
    }

    this.profile = this._createDefaultProfile();
    this._normalizeProfile();
    this.saveProfile();
  }

  /**
   * Fills fields added after the first v2 saves (loadout, highestDepthReached, lastLaunch, isLocked)
   * so older profiles load cleanly.
   */
  _normalizeProfile() {
    const p = this.profile;
    p.scrap = Math.max(0, Math.round(Number(p.scrap) || 0));
    p.dataCores = Math.max(0, Math.round(Number(p.dataCores) || 0));
    if (!p.augments || typeof p.augments !== 'object') p.augments = {};
    p.inventory = p.inventory.filter((it) => it && it.id && it.slot);
    for (const it of p.inventory) {
      it.isLocked = it.isLocked === true;
    }

    const weaponIds = new Set(p.inventory.filter((it) => it.slot === 'weapon').map((it) => it.id));
    const loadout = [];
    for (const id of Array.isArray(p.loadout) ? p.loadout : []) {
      if (weaponIds.has(id) && !loadout.includes(id)) loadout.push(id);
    }
    if (!weaponIds.has(p.equipped.weapon)) {
      p.equipped.weapon = loadout[0] || p.inventory.find((it) => it.slot === 'weapon')?.id || null;
    }
    if (p.equipped.weapon && !loadout.includes(p.equipped.weapon)) {
      loadout.unshift(p.equipped.weapon);
    }
    if (!Array.isArray(p.loadout)) {
      // Legacy save: fill the loadout from the stash in its saved order
      for (const it of p.inventory) {
        if (loadout.length >= MAX_WEAPON_LOADOUT) break;
        if (it.slot === 'weapon' && !loadout.includes(it.id)) loadout.push(it.id);
      }
    }
    if (loadout.length > MAX_WEAPON_LOADOUT) {
      const active = p.equipped.weapon;
      const trimmed = loadout.filter((id) => id !== active).slice(0, MAX_WEAPON_LOADOUT - 1);
      loadout.length = 0;
      loadout.push(...trimmed);
      if (active) loadout.unshift(active);
    }
    p.loadout = loadout;

    p.highestDepthReached = Math.max(1, Math.floor(Number(p.highestDepthReached) || 1));
    const last = p.lastLaunch && typeof p.lastLaunch === 'object' ? p.lastLaunch : {};
    p.lastLaunch = {
      depth: Math.min(p.highestDepthReached, Math.max(1, Math.floor(Number(last.depth) || 1))),
      difficulty: DIFFICULTY_TIERS[last.difficulty] ? last.difficulty : 'STANDARD',
    };
  }

  saveProfile() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.profile));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  _createDefaultProfile() {
    // Starter loadout: 3 starter weapons in stash (Pulse Rifle equipped), Shock Grenade, Aegis Core
    const pulse = generateGearItem('weapon', 1, 'COMMON', 'PULSE_RIFLE');
    pulse.name = 'VX-9 Pulse Rifle';
    const scatter = generateGearItem('weapon', 1, 'RARE', 'ARC_SCATTERGUN');
    scatter.name = 'SG-4 Arc Scattergun';
    const rail = generateGearItem('weapon', 1, 'EPIC', 'RAIL_REVOLVER');
    rail.name = 'MK-II Rail Revolver';

    const shock = generateGearItem('ability', 1, 'COMMON', 'SHOCK_GRENADE');
    const nova = generateGearItem('ability', 1, 'RARE', 'PHASE_NOVA');
    const armor = generateGearItem('armor', 1, 'COMMON', 'AEGIS_CORE');

    return {
      scrap: 250,
      dataCores: 3,
      augments: {}, // nodeId -> rank
      inventory: [pulse, scatter, rail, shock, nova, armor],
      equipped: {
        weapon: pulse.id,
        ability: shock.id,
        armor: armor.id,
      },
      loadout: [pulse.id, scatter.id, rail.id],
      highestDepthReached: 1,
      lastLaunch: { depth: 1, difficulty: 'STANDARD' },
    };
  }

  getItemById(itemId) {
    return this.profile.inventory.find((it) => it.id === itemId) || null;
  }

  getEquippedItem(slot) {
    const id = this.profile.equipped[slot];
    return this.getItemById(id);
  }

  /**
   * The active weapon loadout (max `MAX_WEAPON_LOADOUT`), in hotkey order 1-4.
   */
  getEquippedWeaponsList() {
    return this.profile.loadout.map((id) => this.getItemById(id)).filter(Boolean);
  }

  isItemEquipped(item) {
    if (!item) return false;
    if (this.profile.equipped[item.slot] === item.id) return true;
    return item.slot === 'weapon' && this.profile.loadout.includes(item.id);
  }

  /**
   * Gear swaps are only allowed at Nexus Station; `main.js` locks this for the length of a run.
   */
  setEquipLocked(locked, reason = 'Gear can only be changed at Nexus Station') {
    this._equipLocked = Boolean(locked);
    this._equipLockReason = reason;
  }

  isEquipLocked() {
    return Boolean(this._equipLocked);
  }

  getEquipLockReason() {
    return this._equipLockReason || 'Gear can only be changed at Nexus Station';
  }

  /**
   * Equips a stash item. Weapons join the 4-slot loadout (or replace the active slot when full).
   * Returns false while equipping is locked (mid-run) or when the item is missing.
   */
  equipItem(itemId) {
    const item = this.getItemById(itemId);
    if (!item || this.isEquipLocked()) return false;
    if (item.slot === 'weapon') {
      const loadout = this.profile.loadout;
      if (!loadout.includes(item.id)) {
        if (loadout.length < MAX_WEAPON_LOADOUT) {
          loadout.push(item.id);
        } else {
          const activeIdx = Math.max(0, loadout.indexOf(this.profile.equipped.weapon));
          loadout[activeIdx] = item.id;
        }
      }
    }
    this.profile.equipped[item.slot] = item.id;
    this._emit();
    return true;
  }

  /**
   * Switches the active weapon to one already in the loadout (hotkeys 1-4 / mouse wheel).
   * Allowed mid-run because it doesn't change the loadout itself.
   */
  setActiveWeapon(itemId) {
    if (!this.profile.loadout.includes(itemId)) return false;
    if (this.profile.equipped.weapon === itemId) return false;
    this.profile.equipped.weapon = itemId;
    this._emit();
    return true;
  }

  /**
   * Removes a weapon from the loadout (at least 1 weapon always stays).
   */
  removeFromLoadout(itemId) {
    if (this.isEquipLocked()) return { ok: false, reason: this.getEquipLockReason() };
    const loadout = this.profile.loadout;
    const idx = loadout.indexOf(itemId);
    if (idx === -1) return { ok: false, reason: 'Not in loadout' };
    if (loadout.length <= 1) return { ok: false, reason: 'Keep at least 1 weapon equipped' };
    loadout.splice(idx, 1);
    if (this.profile.equipped.weapon === itemId) {
      this.profile.equipped.weapon = loadout[Math.min(idx, loadout.length - 1)];
    }
    this._emit();
    return { ok: true };
  }

  toggleItemLock(itemId) {
    const item = this.getItemById(itemId);
    if (!item) return false;
    item.isLocked = !item.isLocked;
    this._emit();
    return item.isLocked;
  }

  getHighestDepthReached() {
    return this.profile.highestDepthReached || 1;
  }

  recordDepthReached(depth) {
    const d = Math.max(1, Math.floor(Number(depth) || 1));
    if (d <= this.getHighestDepthReached()) return false;
    this.profile.highestDepthReached = d;
    this._emit();
    return true;
  }

  getLastLaunch() {
    return { ...this.profile.lastLaunch };
  }

  setLastLaunch(depth, difficulty) {
    this.profile.lastLaunch = {
      depth: Math.min(this.getHighestDepthReached(), Math.max(1, Math.floor(Number(depth) || 1))),
      difficulty: DIFFICULTY_TIERS[difficulty] ? difficulty : 'STANDARD',
    };
    this.saveProfile();
  }

  getUpgradeCost(item) {
    if (!item) return 9999;
    const rarity = RARITIES[item.rarity] || RARITIES.COMMON;
    return Math.round(rarity.upgradeBaseCost * (1 + (item.level - 1) * 0.45));
  }

  upgradeItemLevel(itemId) {
    const item = this.getItemById(itemId);
    if (!item) return { ok: false, reason: 'Item not found' };

    const cost = this.getUpgradeCost(item);
    if (this.profile.scrap < cost) {
      return { ok: false, reason: `Need ${cost} Scrap` };
    }

    this.profile.scrap -= cost;
    rescaleItemForLevel(item, item.level + 1);
    this._emit();
    return { ok: true, item, cost };
  }

  getSalvageValue(item) {
    if (!item) return 0;
    const rarity = RARITIES[item.rarity] || RARITIES.COMMON;
    return Math.round(rarity.salvageScrap * (1 + (item.level - 1) * 0.25));
  }

  salvageItem(itemId) {
    const item = this.getItemById(itemId);
    if (!item) return { ok: false, reason: 'Item not found' };

    // Prevent salvaging equipped gear (incl. any loadout weapon) and locked items
    if (this.isItemEquipped(item)) {
      return { ok: false, reason: 'Cannot salvage equipped gear' };
    }
    if (item.isLocked) {
      return { ok: false, reason: 'Item is locked' };
    }

    const scrapGain = this.getSalvageValue(item);
    this.profile.inventory = this.profile.inventory.filter((it) => it.id !== itemId);
    this.profile.scrap += scrapGain;
    this._emit();
    return { ok: true, scrapGain };
  }

  /**
   * Items a bulk sell of `rarity` would salvage: never equipped/loadout items, never locked ones.
   */
  getBulkSellPreview(rarity) {
    const items = this.profile.inventory.filter(
      (it) => it.rarity === rarity && !it.isLocked && !this.isItemEquipped(it)
    );
    const scrap = items.reduce((sum, it) => sum + this.getSalvageValue(it), 0);
    return { rarity, count: items.length, scrap, items };
  }

  bulkSellByRarity(rarity) {
    if (!RARITIES[rarity]) return { ok: false, reason: 'Invalid rarity' };
    const preview = this.getBulkSellPreview(rarity);
    if (preview.count === 0) return { ok: false, reason: 'Nothing to sell', count: 0, scrapGain: 0 };
    const sellIds = new Set(preview.items.map((it) => it.id));
    this.profile.inventory = this.profile.inventory.filter((it) => !sellIds.has(it.id));
    this.profile.scrap += preview.scrap;
    this._emit();
    return { ok: true, count: preview.count, scrapGain: preview.scrap };
  }

  /**
   * QA only (no UI button): grants test currencies and rolls a fresh randomized gear piece into the stash.
   */
  grantTestSupplyDrop() {
    this.profile.scrap += 500;
    this.profile.dataCores += 5;

    const slots = ['weapon', 'ability', 'armor'];
    const randomSlot = slots[Math.floor(Math.random() * slots.length)];
    const avgLevel = Math.max(
      1,
      (this.getEquippedItem('weapon')?.level || 1)
    );
    const rarities = ['RARE', 'EPIC', 'LEGENDARY'];
    const rolledRarity = rarities[Math.floor(Math.random() * rarities.length)];
    const newItem = generateGearItem(randomSlot, avgLevel, rolledRarity);
    this.profile.inventory.unshift(newItem);
    this._emit();
    return newItem;
  }

  addItemToStash(item) {
    if (!this.profile.inventory.some((it) => it.id === item.id)) {
      item.isLocked = item.isLocked === true;
      this.profile.inventory.unshift(item);
      this._emit();
    }
  }

  /**
   * Immediately inserts a dropped gear item into the player's persistent inventory and equips it.
   */
  addAndEquipItem(item) {
    if (!item) return false;
    if (!this.profile.inventory.some((it) => it.id === item.id)) {
      item.isLocked = item.isLocked === true;
      this.profile.inventory.unshift(item);
    }
    if (this.isEquipLocked()) {
      this._emit();
      return false;
    }
    return this.equipItem(item.id);
  }

  /**
   * Permanently banks all Scrap, Data Cores, and Stashed Gear collected during a dungeon run.
   */
  bankRunLoot({ scrap = 0, dataCores = 0, items = [] } = {}) {
    this.profile.scrap += Math.max(0, Math.round(scrap));
    this.profile.dataCores += Math.max(0, Math.round(dataCores));
    for (const item of items) {
      if (item && !this.profile.inventory.some((it) => it.id === item.id)) {
        item.isLocked = item.isLocked === true;
        this.profile.inventory.unshift(item);
      }
    }
    this._emit();
  }

  getAugmentRank(nodeId) {
    return this.profile.augments[nodeId] || 0;
  }

  _findAugmentNode(nodeId) {
    for (const branch of Object.values(CYBER_AUGMENT_TREE)) {
      for (const node of branch.nodes) {
        if (node.id === nodeId) return { branch, node };
      }
    }
    return null;
  }

  canUnlockAugment(nodeId) {
    const found = this._findAugmentNode(nodeId);
    if (!found) return { ok: false, reason: 'Invalid node' };
    const { branch, node } = found;
    const rank = this.getAugmentRank(nodeId);
    if (rank >= node.maxRank) {
      return { ok: false, reason: 'Max Rank Reached' };
    }

    // Tier > 1 requires at least 1 rank in previous tier of the same branch
    if (node.tier > 1) {
      const prevNode = branch.nodes.find((n) => n.tier === node.tier - 1);
      if (prevNode && this.getAugmentRank(prevNode.id) < 1) {
        return { ok: false, reason: `Requires ${prevNode.name}` };
      }
    }

    const cost = node.baseCost + rank;
    if (this.profile.dataCores < cost) {
      return { ok: false, reason: `Need ${cost} Data Cores`, cost };
    }

    return { ok: true, cost, node };
  }

  unlockAugment(nodeId) {
    const check = this.canUnlockAugment(nodeId);
    if (!check.ok) return check;

    this.profile.dataCores -= check.cost;
    this.profile.augments[nodeId] = this.getAugmentRank(nodeId) + 1;
    this._emit();
    return { ok: true, newRank: this.profile.augments[nodeId], node: check.node };
  }

  /**
   * Computes final live combat & player stats combining DEFAULT_PLAYER_STATS +
   * equipped Weapon/Ability/Armor + all permanent Cyber-Augments.
   */
  getComputedPlayerStats() {
    const stats = {
      ...DEFAULT_PLAYER_STATS,
      shieldRegen: 2.5,
      weaponDamageMult: 1.0,
      fireRateMult: 1.0,
      reloadSpeedMult: 1.0,
      elementalBonusPct: 0.0,
      abilityDamageMult: 1.0,
      abilityCooldownMult: 1.0,
    };

    const weapon = this.getEquippedItem('weapon') || generateGearItem('weapon', 1, 'COMMON', 'PULSE_RIFLE');
    const ability = this.getEquippedItem('ability') || generateGearItem('ability', 1, 'COMMON', 'SHOCK_GRENADE');
    const armor = this.getEquippedItem('armor');

    // 1. Armor base stats
    if (armor && armor.baseStats) {
      stats.maxHp += armor.baseStats.bonusHp || 0;
      stats.maxShield += armor.baseStats.bonusShield || 0;
      stats.shieldRegen += armor.baseStats.shieldRegen || 0;
    }

    // 2. Permanent Cyber-Augments
    let augmentElemScale = 1.0;
    for (const branch of Object.values(CYBER_AUGMENT_TREE)) {
      for (const node of branch.nodes) {
        const rank = this.getAugmentRank(node.id);
        if (rank <= 0) continue;
        const eff = node.effect;
        if (eff.weaponDamagePct) stats.weaponDamageMult += eff.weaponDamagePct * rank;
        if (eff.critChance) stats.critChance += eff.critChance * rank;
        if (eff.fireRatePct) stats.fireRateMult += eff.fireRatePct * rank;
        if (eff.critMultiplier) stats.critMultiplier += eff.critMultiplier * rank;
        if (eff.abilityDamagePct) stats.abilityDamageMult += eff.abilityDamagePct * rank;
        if (eff.reloadSpeedPct) stats.reloadSpeedMult += eff.reloadSpeedPct * rank;
        if (eff.abilityCooldownReduction) {
          stats.abilityCooldownMult *= Math.max(0.4, 1 - eff.abilityCooldownReduction * rank);
        }
        if (eff.elementalDamagePct) augmentElemScale += eff.elementalDamagePct * rank;
        if (eff.maxHp) stats.maxHp += eff.maxHp * rank;
        if (eff.maxShield) stats.maxShield += eff.maxShield * rank;
        if (eff.dashCooldownReduction) {
          stats.dashCooldown *= Math.max(0.45, 1 - eff.dashCooldownReduction * rank);
        }
        if (eff.moveSpeedPct) stats.moveSpeed *= 1 + eff.moveSpeedPct * rank;
        if (eff.shieldRegen) stats.shieldRegen += eff.shieldRegen * rank;
      }
    }

    // 3. Affixes across all 3 equipped items
    const equippedItems = [weapon, ability, armor].filter(Boolean);
    for (const item of equippedItems) {
      for (const aff of item.affixes || []) {
        switch (aff.id) {
          case 'CRIT_CHANCE':
            stats.critChance += aff.value;
            break;
          case 'FIRE_RATE':
            stats.fireRateMult += aff.value;
            break;
          case 'RELOAD_SPEED':
            stats.reloadSpeedMult += aff.value;
            break;
          case 'VOLT_DMG':
          case 'CRYO_DMG':
          case 'BURN_DMG':
            stats.elementalBonusPct += aff.value * augmentElemScale;
            break;
          case 'SHIELD_REGEN':
            stats.shieldRegen += aff.value;
            break;
          case 'MAX_SHIELD':
            stats.maxShield += aff.value;
            break;
          default:
            break;
        }
      }
    }

    stats.critChance = Math.min(MAX_CRIT_CHANCE, stats.critChance);

    // 4. Final computed weapon & ability payloads
    const totalWeaponDamage = Math.max(
      1,
      Math.round(
        weapon.baseStats.damage * stats.weaponDamageMult * (1 + stats.elementalBonusPct)
      )
    );
    const computedWeapon = {
      id: weapon.id,
      archetypeId: weapon.archetypeId,
      name: weapon.name,
      rarity: weapon.rarity,
      rarityColor: weapon.rarityColor,
      level: weapon.level,
      element: weapon.element || 'KINETIC',
      color: weapon.color,
      damage: totalWeaponDamage,
      fireRate: Number((weapon.baseStats.fireRate * stats.fireRateMult).toFixed(2)),
      magSize: weapon.baseStats.magSize,
      reloadTime: Number((weapon.baseStats.reloadTime / stats.reloadSpeedMult).toFixed(2)),
      spread: weapon.baseStats.spread,
      pellets: weapon.baseStats.pellets || 1,
      automatic: weapon.baseStats.automatic,
      soundType: weapon.baseStats.soundType,
    };

    const computedAbility = {
      id: ability.id,
      archetypeId: ability.archetypeId,
      name: ability.name,
      rarity: ability.rarity,
      rarityColor: ability.rarityColor,
      level: ability.level,
      element: ability.element,
      color: ability.color,
      damage: Math.round(
        ability.baseStats.abilityDamage * stats.abilityDamageMult * (1 + stats.elementalBonusPct * 0.5)
      ),
      cooldown: Number((ability.baseStats.cooldown * stats.abilityCooldownMult).toFixed(2)),
      radius: ability.baseStats.radius || 5.2,
      duration: ability.baseStats.duration || 0,
    };

    return {
      ...stats,
      weapon: computedWeapon,
      ability: computedAbility,
      armor,
    };
  }
}
