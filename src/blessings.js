/**
 * src/blessings.js
 * Phase 4: In-run temporary Roguelite Cyber-Forge Blessing system.
 * - Cleared upon returning to Nexus Station; stacked live during a dungeon delve.
 * - 12 distinct stackable Abyssus-style Blessings across rarities (RARE, EPIC, LEGENDARY)
 *   and elemental schools (VOLT, CRYO, PYRO, KINETIC).
 * - Exports both `BlessingManager` and bound module functions `rollBlessingChoices(count = 3)`
 *   and `applyBlessing(blessingId)` backed by a shared active run state.
 */

export const BLESSING_SCHOOLS = Object.freeze({
  VOLT: {
    id: 'VOLT',
    label: 'VOLT // ARC',
    color: '#00f2ff',
    secondaryColor: '#9d4edd',
    bgTint: 'rgba(0, 242, 255, 0.12)',
  },
  CRYO: {
    id: 'CRYO',
    label: 'CRYO // FROST',
    color: '#40c4ff',
    secondaryColor: '#b3e5fc',
    bgTint: 'rgba(64, 196, 255, 0.12)',
  },
  PYRO: {
    id: 'PYRO',
    label: 'PYRO // SOLAR',
    color: '#ff6d00',
    secondaryColor: '#ffd180',
    bgTint: 'rgba(255, 109, 0, 0.12)',
  },
  KINETIC: {
    id: 'KINETIC',
    label: 'KINETIC // BALLISTIC',
    color: '#ffd54f',
    secondaryColor: '#fff59d',
    bgTint: 'rgba(255, 213, 79, 0.12)',
  },
});

export const BLESSING_RARITY_WEIGHTS = Object.freeze({
  RARE: { weight: 52, color: '#38b6ff' },
  EPIC: { weight: 34, color: '#d500f9' },
  LEGENDARY: { weight: 14, color: '#ffb800' },
});

/**
 * 12 Stackable Cyber-Forge Blessings (all 8 core blessings + 4 elemental capstone synergies).
 */
export const BLESSING_CATALOG = Object.freeze({
  CHAIN_LIGHTNING: {
    id: 'CHAIN_LIGHTNING',
    name: 'Chain Lightning',
    school: 'VOLT',
    rarity: 'EPIC',
    shortCode: 'ARC',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z"/></svg>`,
    formatDesc(nextLevel) {
      const chance = Math.min(95, 35 + (nextLevel - 1) * 15);
      const targets = 2 + nextLevel;
      const dmgPct = 55 + (nextLevel - 1) * 15;
      return `Hits have a <strong>${chance}%</strong> chance to arc glowing Volt lightning to up to <strong>${targets}</strong> nearby foes for <strong>${dmgPct}%</strong> hit damage.`;
    },
  },

  CRYO_SHATTER: {
    id: 'CRYO_SHATTER',
    name: 'Cryo Shatter',
    school: 'CRYO',
    rarity: 'EPIC',
    shortCode: 'SHAT',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1L19.1 4.9"/><polygon points="12,7 17,12 12,17 7,12" stroke-width="1.6"/></svg>`,
    formatDesc(nextLevel) {
      const vuln = 25 + (nextLevel - 1) * 15;
      const novaDmg = 45 * nextLevel;
      return `Shots chill foes. Chilled enemies take <strong>+${vuln}%</strong> damage; killing a chilled foe triggers an Ice Nova dealing <strong>${novaDmg}</strong> Cryo damage &amp; slowing nearby enemies.`;
    },
  },

  THERMAL_DETONATION: {
    id: 'THERMAL_DETONATION',
    name: 'Thermal Detonation',
    school: 'PYRO',
    rarity: 'EPIC',
    shortCode: 'DET',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="6"/><path d="M12 2v4M4.5 6.5l2.8 2.8M19.5 6.5l-2.8 2.8M10 13h4M12 11v4"/></svg>`,
    formatDesc(nextLevel) {
      const blastPct = 50 + (nextLevel - 1) * 25;
      return `Critical hits trigger an explosive <strong>3.8m</strong> Pyro fire blast dealing <strong>${blastPct}%</strong> hit damage as AoE Burn around the target.`;
    },
  },

  SPLIT_CHAMBER: {
    id: 'SPLIT_CHAMBER',
    name: 'Split Chamber',
    school: 'KINETIC',
    rarity: 'LEGENDARY',
    shortCode: 'MULT',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 12h6l8-7M10 12l10 0M10 12l8 7"/><circle cx="19" cy="5" r="1.5"/><circle cx="20" cy="12" r="1.5"/><circle cx="19" cy="19" r="1.5"/></svg>`,
    formatDesc(nextLevel) {
      return `Fires <strong>+${nextLevel}</strong> extra projectile${nextLevel > 1 ? 's' : ''} (+${nextLevel * 2} on Scatterguns) in a tight tactical spread on every shot.`;
    },
  },

  VAMPIRIC_SIPHON: {
    id: 'VAMPIRIC_SIPHON',
    name: 'Vampiric Siphon',
    school: 'KINETIC',
    rarity: 'RARE',
    shortCode: 'SIPH',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7 4v6c0 4.5-3 7.5-7 8-4-.5-7-3.5-7-8V7l7-4z"/><path d="M12 8v8M8 12h8"/></svg>`,
    formatDesc(nextLevel) {
      const { shieldRestore, hastePct } = computeVampiricSiphonStats(nextLevel);
      const drNote = nextLevel > 2 ? ' <em>(diminishing above LVL 2)</em>' : '';
      return `Kills restore <strong>${shieldRestore} Shield</strong>${drNote} and grant <strong>+${hastePct}%</strong> movement speed &amp; fire rate for <strong>4s</strong>.`;
    },
  },

  RICOCHET_ROUNDS: {
    id: 'RICOCHET_ROUNDS',
    name: 'Ricochet Rounds',
    school: 'KINETIC',
    rarity: 'RARE',
    shortCode: 'RICO',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M3 17l7-10 6 8 5-7"/><polyline points="17 8 21 8 21 12"/><line x1="2" y1="20" x2="22" y2="20" stroke-opacity="0.5"/></svg>`,
    formatDesc(nextLevel) {
      const range = 10 + (nextLevel - 1) * 3;
      const dmgPct = 75 + (nextLevel - 1) * 15;
      return `Shots striking walls or floors ricochet toward the nearest hostile within <strong>${range}m</strong> for <strong>${dmgPct}%</strong> weapon damage.`;
    },
  },

  OVERCHARGED_CORE: {
    id: 'OVERCHARGED_CORE',
    name: 'Overcharged Core',
    school: 'VOLT',
    rarity: 'RARE',
    shortCode: 'CORE',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7"/><circle cx="12" cy="12" r="3.5"/></svg>`,
    formatDesc(nextLevel) {
      const cdRed = Math.round((1 - Math.max(0.3, Math.pow(0.7, nextLevel))) * 100);
      const shockDmg = 42 * nextLevel;
      return `Reduces Tactical Ability (<strong>Q</strong>) cooldown by <strong>${cdRed}%</strong> and unleashes a <strong>${shockDmg}</strong> DMG Volt shockwave whenever you Dash (<strong>Shift</strong>).`;
    },
  },

  EXECUTIONER: {
    id: 'EXECUTIONER',
    name: 'Executioner',
    school: 'KINETIC',
    rarity: 'EPIC',
    shortCode: 'EXEC',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="8"/><line x1="12" y1="2" x2="12" y2="7"/><line x1="12" y1="17" x2="12" y2="22"/><line x1="2" y1="12" x2="7" y2="12"/><line x1="17" y1="12" x2="22" y2="12"/></svg>`,
    formatDesc(nextLevel) {
      const bonusPct = 60 + (nextLevel - 1) * 35;
      return `Deal <strong>+${bonusPct}%</strong> damage against enemies below <strong>40% HP</strong> and against all <strong>Sector Bosses</strong>.`;
    },
  },

  STATIC_OVERLOAD: {
    id: 'STATIC_OVERLOAD',
    name: 'Static Overload',
    school: 'VOLT',
    rarity: 'LEGENDARY',
    shortCode: 'OVLD',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3 6 6 1-4.5 4.2 1.2 6.3L12 16.5 6.3 19.5l1.2-6.3L3 9l6-1 3-6z"/></svg>`,
    formatDesc(nextLevel) {
      const bonusPct = 75 + (nextLevel - 1) * 45;
      return `Every <strong>4th shot</strong> fires an Overloaded Volt Bolt dealing <strong>+${bonusPct}%</strong> bonus damage and arcing static sparks.`;
    },
  },

  GLACIAL_ROUNDS: {
    id: 'GLACIAL_ROUNDS',
    name: 'Glacial Rounds',
    school: 'CRYO',
    rarity: 'RARE',
    shortCode: 'GLAC',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12,2 19,9 12,22 5,9"/><line x1="5" y1="9" x2="19" y2="9"/></svg>`,
    formatDesc(nextLevel) {
      const critBonus = 15 + (nextLevel - 1) * 8;
      return `Imbues rounds with deep Cryo frost (<strong>45% slow</strong>) and grants <strong>+${critBonus}%</strong> Critical Chance against chilled foes (85% max Crit cap).`;
    },
  },

  INFERNO_PAYLOAD: {
    id: 'INFERNO_PAYLOAD',
    name: 'Inferno Payload',
    school: 'PYRO',
    rarity: 'RARE',
    shortCode: 'PYRO',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2c2 4 6 6.5 6 12a6 6 0 1 1-12 0c0-3 1.5-5.5 3-7.5 0 2 1.5 3 2.5 3-.5-3 0-5.5.5-7.5z"/></svg>`,
    formatDesc(nextLevel) {
      const bonusPyro = 20 + (nextLevel - 1) * 12;
      const burnPct = 40 + (nextLevel - 1) * 20;
      return `Shots deal <strong>+${bonusPyro}%</strong> bonus Pyro damage and ignite targets for <strong>${burnPct}%</strong> weapon damage/sec over 3s.`;
    },
  },

  SOLAR_FLARE_CORE: {
    id: 'SOLAR_FLARE_CORE',
    name: 'Solar Flare Core',
    school: 'PYRO',
    rarity: 'LEGENDARY',
    shortCode: 'SOLR',
    iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2"/></svg>`,
    formatDesc(nextLevel) {
      const pulseDmg = 55 * nextLevel;
      const dmgBuff = 25 + (nextLevel - 1) * 15;
      return `Reloading or firing Tactical Ability (<strong>Q</strong>) emits a <strong>${pulseDmg}</strong> DMG Pyro Nova and boosts weapon damage by <strong>+${dmgBuff}%</strong> for 5s.`;
    },
  },
});

export const BLESSING_IDS = Object.freeze(Object.keys(BLESSING_CATALOG));

export class BlessingManager {
  constructor() {
    // Map of blessingId -> stack count (1, 2, 3...)
    this.stacks = {};
    this.acquireOrder = [];
    this._listeners = new Set();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    for (const fn of this._listeners) {
      fn(this);
    }
  }

  /**
   * Clears all temporary in-run blessings when returning to Nexus Station or starting a fresh run.
   */
  resetRun() {
    this.stacks = {};
    this.acquireOrder = [];
    this._emit();
  }

  getStacks(blessingId) {
    return this.stacks[blessingId] || 0;
  }

  getTotalBlessingCount() {
    let total = 0;
    for (const count of Object.values(this.stacks)) {
      total += count;
    }
    return total;
  }

  /**
   * Applies/stacks a blessing into the active run state.
   */
  applyBlessing(blessingId) {
    const def = BLESSING_CATALOG[blessingId];
    if (!def) return null;

    if (!this.stacks[blessingId]) {
      this.stacks[blessingId] = 1;
      this.acquireOrder.push(blessingId);
    } else {
      this.stacks[blessingId] += 1;
    }

    this._emit();
    return {
      ...def,
      stacks: this.stacks[blessingId],
      schoolMeta: BLESSING_SCHOOLS[def.school],
      rarityMeta: BLESSING_RARITY_WEIGHTS[def.rarity],
    };
  }

  /**
   * Rolls `count` distinct blessing cards weighted by rarity, avoiding duplicates in the same draft.
   */
  rollBlessingChoices(count = 3) {
    const pool = [...BLESSING_IDS];
    const choices = [];
    const targetCount = Math.min(count, pool.length);

    while (choices.length < targetCount && pool.length > 0) {
      let totalWeight = 0;
      const weights = pool.map((id) => {
        const def = BLESSING_CATALOG[id];
        const baseW = BLESSING_RARITY_WEIGHTS[def.rarity]?.weight || 30;
        // Slight synergy nudge (+15%) toward upgrading or matching existing schools
        const hasStack = this.getStacks(id) > 0 ? 1.15 : 1.0;
        const w = baseW * hasStack;
        totalWeight += w;
        return w;
      });

      let r = Math.random() * totalWeight;
      let pickedIndex = 0;
      for (let i = 0; i < pool.length; i++) {
        r -= weights[i];
        if (r <= 0) {
          pickedIndex = i;
          break;
        }
      }

      const [pickedId] = pool.splice(pickedIndex, 1);
      const def = BLESSING_CATALOG[pickedId];
      const currentStacks = this.getStacks(pickedId);
      const nextLevel = currentStacks + 1;
      const schoolMeta = BLESSING_SCHOOLS[def.school];
      const rarityMeta = BLESSING_RARITY_WEIGHTS[def.rarity];

      choices.push({
        id: def.id,
        name: def.name,
        school: def.school,
        schoolLabel: schoolMeta.label,
        schoolColor: schoolMeta.color,
        schoolBg: schoolMeta.bgTint,
        rarity: def.rarity,
        rarityColor: rarityMeta.color,
        iconSvg: def.iconSvg,
        shortCode: def.shortCode,
        currentStacks,
        nextLevel,
        descriptionHtml: def.formatDesc(nextLevel),
      });
    }

    return choices;
  }

  /**
   * Returns ordered list of active run blessings for HUD display.
   */
  getActiveBlessingsList() {
    return this.acquireOrder.map((id) => {
      const def = BLESSING_CATALOG[id];
      const stacks = this.stacks[id] || 1;
      const schoolMeta = BLESSING_SCHOOLS[def.school];
      const rarityMeta = BLESSING_RARITY_WEIGHTS[def.rarity];
      return {
        id: def.id,
        name: def.name,
        shortCode: def.shortCode,
        stacks,
        school: def.school,
        schoolColor: schoolMeta.color,
        rarity: def.rarity,
        rarityColor: rarityMeta.color,
        iconSvg: def.iconSvg,
        descriptionHtml: def.formatDesc(stacks),
      };
    });
  }

  /**
   * Computes the player's dominant blessing elemental school (highest total stacks, tie-broken by latest pick)
   * so `combat.js` can dynamically tint the first-person voxel weapon's energy vents!
   */
  getDominantSchool() {
    if (this.acquireOrder.length === 0) return null;

    const totals = { VOLT: 0, CRYO: 0, PYRO: 0, KINETIC: 0 };
    for (const id of this.acquireOrder) {
      const def = BLESSING_CATALOG[id];
      if (def) {
        totals[def.school] = (totals[def.school] || 0) + (this.stacks[id] || 0);
      }
    }

    let bestSchool = null;
    let bestScore = 0;
    for (const [school, score] of Object.entries(totals)) {
      if (score > bestScore) {
        bestScore = score;
        bestSchool = school;
      }
    }

    // Tie-breaker: prefer most recently acquired school matching bestScore
    for (let i = this.acquireOrder.length - 1; i >= 0; i--) {
      const def = BLESSING_CATALOG[this.acquireOrder[i]];
      if (def && totals[def.school] === bestScore) {
        bestSchool = def.school;
        break;
      }
    }

    return bestSchool ? BLESSING_SCHOOLS[bestSchool] : null;
  }
}

// Shared singleton instance + convenience module exports matching shared contracts
export const activeBlessingManager = new BlessingManager();

export function rollBlessingChoices(count = 3) {
  return activeBlessingManager.rollBlessingChoices(count);
}

export function applyBlessing(blessingId) {
  return activeBlessingManager.applyBlessing(blessingId);
}

export function resetRunBlessings() {
  activeBlessingManager.resetRun();
}

/**
 * Computes Vampiric Siphon Shield restore & Haste % with diminishing returns above stack 2
 * so runaway shield sustain cannot trivialize deeper exponential depths.
 */
export function computeVampiricSiphonStats(stacks = 0) {
  if (stacks <= 0) {
    return { shieldRestore: 0, hastePct: 0, hasteMult: 1.0 };
  }
  if (stacks === 1) {
    return { shieldRestore: 12, hastePct: 12, hasteMult: 1.12 };
  }
  if (stacks === 2) {
    return { shieldRestore: 18, hastePct: 18, hasteMult: 1.18 };
  }
  const extra = stacks - 2;
  const drBonusShield = Math.round(8 * (1 - Math.pow(0.55, extra)));
  const drBonusHaste = Math.round(7 * (1 - Math.pow(0.55, extra)));
  const shieldRestore = Math.min(26, 18 + drBonusShield);
  const hastePct = Math.min(25, 18 + drBonusHaste);
  return {
    shieldRestore,
    hastePct,
    hasteMult: 1 + hastePct / 100,
  };
}
