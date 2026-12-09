/**
 * src/loot.js
 * Diablo-style in-run 3D loot drop system & Run Inventory tracker:
 * - Glowing 3D Scrap Cubes, Data Cores (from Room Elites), and Encrypted Gear Cores
 *   (Weapons, Ability Modules, Armor Cores) with tall vertical rarity light beams:
 *   White = Common, Cyan/Blue = Rare, Purple = Epic, Gold = Legendary.
 * - Currency auto-magnetizes to the player within 5.2m with a clean audio chime.
 * - Walking near an Encrypted Gear Core surfaces a floating HUD comparison payload
 *   supporting `[E] Equip Now` or `[F] Send to Hub Stash`.
 * - Run Inventory tracks all loot collected during the current run so extracting or dying
 *   permanently banks Scrap, Data Cores, and Stashed Gear into `src/gear.js` (`localStorage`).
 */

import * as THREE from 'three';
import { generateGearItem } from './gear.js';

export const BEAM_COLORS = Object.freeze({
  COMMON: '#e2ecf8',
  RARE: '#00e5ff',
  EPIC: '#d500f9',
  LEGENDARY: '#ffb800',
});

export class LootManager {
  constructor(world, audio, gearManager) {
    this.world = world;
    this.audio = audio;
    this.gear = gearManager;

    this.lootGroup = new THREE.Group();
    this.world.scene.add(this.lootGroup);

    this.drops = [];
    this.nearestGearDrop = null;

    // Run Inventory tracking current dungeon delve
    this.runInventory = {
      scrap: 0,
      dataCores: 0,
      stashedItems: [],
      equippedInRunCount: 0,
      enemiesDefeated: 0,
      elitesDefeated: 0,
      bossesDefeated: 0,
      maxDepthReached: 1,
    };

    this._scrapGeom = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    this._coreGeom = new THREE.OctahedronGeometry(0.28, 0);
    this._gearBoxGeom = new THREE.BoxGeometry(0.46, 0.46, 0.46);
    this._gearFrameGeom = new THREE.BoxGeometry(0.54, 0.54, 0.54);
    this._beamGeom = new THREE.CylinderGeometry(0.055, 0.16, 6.2, 8, 1, true);
    this._ringGeom = new THREE.RingGeometry(0.32, 0.46, 16);
  }

  resetRunInventory(startDepth = 1) {
    this.clearGroundDrops();
    this.runInventory = {
      scrap: 0,
      dataCores: 0,
      stashedItems: [],
      equippedInRunCount: 0,
      enemiesDefeated: 0,
      elitesDefeated: 0,
      bossesDefeated: 0,
      maxDepthReached: startDepth,
    };
  }

  clearGroundDrops() {
    for (const d of this.drops) {
      this._disposeDrop(d);
    }
    this.drops.length = 0;
    this.nearestGearDrop = null;
  }

  _disposeDrop(drop) {
    this.lootGroup.remove(drop.root);
    for (const m of drop.materials) {
      m.dispose();
    }
  }

  /**
   * Called whenever an enemy or Sector Boss shatters in combat; rolls Scrap, Data Cores, and Gear Cores.
   * Supports `isBoss` (guaranteed Epic/Legendary Gear Core + bonus Data Cores) and `dropMultiplier` (2x from Overclock Pylon).
   */
  spawnDropsForKill({
    position,
    isElite = false,
    isBoss = false,
    depth = 1,
    dropMultiplier = 1,
  }) {
    this.runInventory.enemiesDefeated += 1;
    if (isElite) this.runInventory.elitesDefeated += 1;
    if (isBoss) this.runInventory.bossesDefeated += 1;
    this.runInventory.maxDepthReached = Math.max(this.runInventory.maxDepthReached, depth);

    const mult = Math.max(1, dropMultiplier);

    // 1. Scrap Cubes (doubled when Overclock Pylon is active; huge shower on Sector Bosses)
    const baseScrapClusters = isBoss
      ? 5
      : isElite
      ? 3
      : 1 + (Math.random() < 0.45 ? 1 : 0);
    const scrapClusters = Math.round(baseScrapClusters * mult);

    for (let i = 0; i < scrapClusters; i++) {
      const amount = Math.round(
        (10 + Math.random() * 10 + depth * 4) * (isBoss ? 1.8 : isElite ? 1.4 : 1)
      );
      this.spawnCurrencyDrop('SCRAP', amount, position);
    }

    // 2. Data Cores (Bosses burst 3-5 bonus Data Cores; Elites drop 1-2; Grunts 12% * mult)
    if (isBoss) {
      const bossCoreCount = 3 + Math.min(3, Math.floor(depth / 5));
      for (let c = 0; c < bossCoreCount; c++) {
        this.spawnCurrencyDrop('DATA_CORE', 1, position);
      }
    } else if (isElite || Math.random() < 0.12 * mult) {
      const cores = (isElite && depth >= 4 ? 2 : 1) * (mult > 1 ? 2 : 1);
      this.spawnCurrencyDrop('DATA_CORE', cores, position);
    }

    // 3. Diablo-style Encrypted Gear Core drops
    const rollRandomSlot = () => {
      const slotRoll = Math.random();
      return slotRoll < 0.5 ? 'weapon' : slotRoll < 0.76 ? 'ability' : 'armor';
    };

    if (isBoss) {
      // Guaranteed Epic/Legendary Gear Core drop (+ second Epic/Legendary core at Depth 10+)
      const primaryRarity =
        depth >= 10 || Math.random() < 0.42 ? 'LEGENDARY' : 'EPIC';
      this.spawnGearDrop(generateGearItem(rollRandomSlot(), depth + 1, primaryRarity), position);

      if (depth >= 10 || Math.random() < 0.5) {
        const secondaryRarity = Math.random() < 0.35 ? 'LEGENDARY' : 'EPIC';
        this.spawnGearDrop(generateGearItem(rollRandomSlot(), depth, secondaryRarity), position);
      }
      return;
    }

    const totalGearChance = (isElite ? 1.0 : 0.34) * mult;
    const guaranteedDrops = Math.floor(totalGearChance);
    const remainderChance = totalGearChance - guaranteedDrops;
    const dropsToSpawn = guaranteedDrops + (Math.random() < remainderChance ? 1 : 0);

    for (let g = 0; g < dropsToSpawn; g++) {
      let forcedRarity = null;
      if (isElite) {
        const r = Math.random();
        forcedRarity = r < 0.46 ? 'RARE' : r < 0.84 ? 'EPIC' : 'LEGENDARY';
      }
      const gearItem = generateGearItem(rollRandomSlot(), depth, forcedRarity);
      this.spawnGearDrop(gearItem, position);
    }
  }

  spawnCurrencyDrop(kind, amount, origin) {
    const isCore = kind === 'DATA_CORE';
    const colorHex = isCore ? '#00f2ff' : '#ffb800';

    const root = new THREE.Group();
    const pos = origin.clone().add(new THREE.Vector3(0, 0.55, 0));
    root.position.copy(pos);

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: 1.75,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(isCore ? this._coreGeom : this._scrapGeom, mat);
    root.add(mesh);

    // Mini subtle vertical spire on Data Cores
    const materials = [mat];
    if (isCore) {
      const spireMat = new THREE.MeshBasicMaterial({
        color: 0x00f2ff,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const spire = new THREE.Mesh(this._beamGeom, spireMat);
      spire.scale.set(0.55, 0.42, 0.55);
      spire.position.y = 1.3;
      root.add(spire);
      materials.push(spireMat);
    }

    this.lootGroup.add(root);

    const angle = Math.random() * Math.PI * 2;
    const speed = 2.2 + Math.random() * 2.6;
    this.drops.push({
      type: kind, // 'SCRAP' | 'DATA_CORE'
      amount,
      root,
      coreMesh: mesh,
      materials,
      vel: new THREE.Vector3(Math.cos(angle) * speed, 4.8 + Math.random() * 1.8, Math.sin(angle) * speed),
      grounded: false,
      phase: Math.random() * Math.PI * 2,
      age: 0,
    });
  }

  spawnGearDrop(item, origin) {
    const beamHex = BEAM_COLORS[item.rarity] || BEAM_COLORS.COMMON;
    const beamCol = new THREE.Color(beamHex);

    const root = new THREE.Group();
    root.position.copy(origin).add(new THREE.Vector3(0, 0.65, 0));

    // Encrypted Voxel Gear Core Cube + Wireframe Cage
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x1a2232,
      emissive: beamCol,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.65,
    });
    const coreMesh = new THREE.Mesh(this._gearBoxGeom, coreMat);
    root.add(coreMesh);

    const frameMat = new THREE.MeshBasicMaterial({
      color: beamCol,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    });
    const frameMesh = new THREE.Mesh(this._gearFrameGeom, frameMat);
    coreMesh.add(frameMesh);

    // Tall Diablo-style Vertical Rarity Light Beam
    const beamHeightScale =
      item.rarity === 'LEGENDARY' ? 1.35 : item.rarity === 'EPIC' ? 1.15 : 0.92;
    const beamMat = new THREE.MeshBasicMaterial({
      color: beamCol,
      transparent: true,
      opacity: item.rarity === 'COMMON' ? 0.22 : 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beamMesh = new THREE.Mesh(this._beamGeom, beamMat);
    beamMesh.scale.set(1, beamHeightScale, 1);
    beamMesh.position.y = 3.1 * beamHeightScale;
    root.add(beamMesh);

    // Floor puddle halo ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: beamCol,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this._ringGeom, ringMat);
    ringMesh.rotation.x = Math.PI * 0.5;
    ringMesh.position.y = -0.36;
    root.add(ringMesh);

    this.lootGroup.add(root);

    const angle = Math.random() * Math.PI * 2;
    const speed = 1.8 + Math.random() * 2.0;
    this.drops.push({
      type: 'GEAR',
      item,
      beamHex,
      root,
      coreMesh,
      ringMesh,
      materials: [coreMat, frameMat, beamMat, ringMat],
      vel: new THREE.Vector3(Math.cos(angle) * speed, 5.4, Math.sin(angle) * speed),
      grounded: false,
      phase: Math.random() * Math.PI * 2,
      age: 0,
    });
  }

  /**
   * `[E] Equip Now` on the nearest dropped Encrypted Gear Core.
   */
  equipNearestGearDrop() {
    if (!this.nearestGearDrop) return null;
    const drop = this.nearestGearDrop;
    const item = drop.item;

    this.gear.addAndEquipItem(item);
    this.runInventory.equippedInRunCount += 1;
    this._removeDrop(drop);
    this.audio.playHit(true);
    return item;
  }

  /**
   * `[F] Send to Hub Stash` on the nearest dropped Encrypted Gear Core.
   */
  stashNearestGearDrop() {
    if (!this.nearestGearDrop) return null;
    const drop = this.nearestGearDrop;
    const item = drop.item;

    this.runInventory.stashedItems.push(item);
    this._removeDrop(drop);
    this.audio.playInteract();
    return item;
  }

  _removeDrop(drop) {
    const idx = this.drops.indexOf(drop);
    if (idx !== -1) this.drops.splice(idx, 1);
    this._disposeDrop(drop);
    if (this.nearestGearDrop === drop) {
      this.nearestGearDrop = null;
    }
  }

  /**
   * Permanently commits all Run Inventory currencies & stashed items into `GearManager` (`localStorage`)
   * and returns an immutable snapshot for the Run Summary / Extraction modal.
   */
  bankAndFinalizeRun(outcome = 'EXTRACTED') {
    const snapshot = {
      outcome,
      maxDepthReached: this.runInventory.maxDepthReached,
      enemiesDefeated: this.runInventory.enemiesDefeated,
      elitesDefeated: this.runInventory.elitesDefeated,
      bossesDefeated: this.runInventory.bossesDefeated,
      scrapBanked: this.runInventory.scrap,
      dataCoresBanked: this.runInventory.dataCores,
      stashedItems: [...this.runInventory.stashedItems],
      equippedInRunCount: this.runInventory.equippedInRunCount,
    };

    this.gear.bankRunLoot({
      scrap: snapshot.scrapBanked,
      dataCores: snapshot.dataCoresBanked,
      items: snapshot.stashedItems,
    });

    // Reset unbanked counters so double-calls never duplicate rewards
    this.runInventory.scrap = 0;
    this.runInventory.dataCores = 0;
    this.runInventory.stashedItems = [];
    this.clearGroundDrops();

    return snapshot;
  }

  /**
   * Builds a clean comparison summary between a ground Gear Core and the currently equipped slot item.
   */
  getNearestGearComparison() {
    if (!this.nearestGearDrop) return null;
    const candidate = this.nearestGearDrop.item;
    const current = this.gear.getEquippedItem(candidate.slot);

    let deltaText = 'NEW SLOT MODULE';
    let deltaColor = '#00f2ff';

    if (current) {
      if (candidate.slot === 'weapon') {
        const candDps = candidate.baseStats.damage * (candidate.baseStats.pellets || 1) * candidate.baseStats.fireRate;
        const curDps = current.baseStats.damage * (current.baseStats.pellets || 1) * current.baseStats.fireRate;
        const diff = Math.round(candDps - curDps);
        deltaText = diff >= 0 ? `+${diff} BASE DPS vs EQUIPPED` : `${diff} BASE DPS vs EQUIPPED`;
        deltaColor = diff >= 0 ? '#00ff88' : '#ff6e6e';
      } else if (candidate.slot === 'ability') {
        const diff = candidate.baseStats.abilityDamage - current.baseStats.abilityDamage;
        deltaText = diff >= 0 ? `+${diff} ABILITY PWR vs EQUIPPED` : `${diff} ABILITY PWR vs EQUIPPED`;
        deltaColor = diff >= 0 ? '#00ff88' : '#ff6e6e';
      } else if (candidate.slot === 'armor') {
        const candEhp = candidate.baseStats.bonusHp + candidate.baseStats.bonusShield;
        const curEhp = current.baseStats.bonusHp + current.baseStats.bonusShield;
        const diff = candEhp - curEhp;
        deltaText = diff >= 0 ? `+${diff} TOTAL VITALS vs EQUIPPED` : `${diff} TOTAL VITALS vs EQUIPPED`;
        deltaColor = diff >= 0 ? '#00ff88' : '#ff6e6e';
      }
    }

    return {
      item: candidate,
      beamHex: this.nearestGearDrop.beamHex,
      currentEquippedName: current ? current.name : 'None',
      deltaText,
      deltaColor,
    };
  }

  update(dt, elapsed, playerPos, onCurrencyPickup = null) {
    const magnetRadius = 5.4;
    const pickupRadius = 1.15;
    const gearInspectRadiusSq = 3.2 * 3.2;

    let bestGear = null;
    let bestGearDistSq = Infinity;

    const playerChest = playerPos.clone().add(new THREE.Vector3(0, 0.9, 0));

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;

      // Ballistic pop-out physics with obstacle bounce & elevated deck landing
      if (!d.grounded) {
        d.vel.y -= 18.0 * dt;
        const halfArena = 20.2;
        const nextX = THREE.MathUtils.clamp(d.root.position.x + d.vel.x * dt, -halfArena, halfArena);
        const nextZ = THREE.MathUtils.clamp(d.root.position.z + d.vel.z * dt, -halfArena, halfArena);
        const nextY = d.root.position.y + d.vel.y * dt;

        const floorOffset = d.type === 'GEAR' ? 0.44 : 0.34;
        let supportSurfaceY = 0;
        let blockedHorizontal = false;

        for (const c of this.world.colliders) {
          if (c.max.y <= 0.05) continue;
          const insideXZ =
            nextX + 0.25 > c.min.x &&
            nextX - 0.25 < c.max.x &&
            nextZ + 0.25 > c.min.z &&
            nextZ - 0.25 < c.max.z;
          if (!insideXZ) continue;

          // If falling from above onto a walkable deck/ramp/cover (<= 2.6m), land cleanly on top of it
          if (c.max.y <= 2.65 && d.root.position.y >= c.max.y - 0.15) {
            supportSurfaceY = Math.max(supportSurfaceY, c.max.y);
          } else if (nextY < c.max.y + floorOffset) {
            blockedHorizontal = true;
          }
        }

        if (blockedHorizontal) {
          d.vel.x *= -0.5;
          d.vel.z *= -0.5;
        } else {
          d.root.position.x = nextX;
          d.root.position.z = nextZ;
        }

        d.root.position.y = nextY;
        const restY = supportSurfaceY + floorOffset;
        if (d.root.position.y <= restY && d.vel.y <= 0) {
          d.root.position.y = restY;
          d.vel.set(0, 0, 0);
          d.grounded = true;
        }
      }

      // Spin & hover bob
      d.coreMesh.rotation.y += dt * (d.type === 'GEAR' ? 1.8 : 2.8);
      d.coreMesh.position.y = Math.sin(elapsed * 3.2 + d.phase) * 0.08;

      if (d.type === 'SCRAP' || d.type === 'DATA_CORE') {
        const dist = d.root.position.distanceTo(playerChest);
        // Auto-magnetize currency once pop-out settles (age > 0.25s)
        if (d.age > 0.25 && dist < magnetRadius) {
          const pullDir = new THREE.Vector3().subVectors(playerChest, d.root.position).normalize();
          const pullSpeed = THREE.MathUtils.lerp(18.0, 7.0, dist / magnetRadius);
          d.root.position.addScaledVector(pullDir, pullSpeed * dt);
        }

        if (d.age > 0.2 && dist <= pickupRadius) {
          if (d.type === 'SCRAP') {
            this.runInventory.scrap += d.amount;
          } else {
            this.runInventory.dataCores += d.amount;
          }
          this.audio.playInteract();
          if (onCurrencyPickup) {
            onCurrencyPickup(d.type, d.amount);
          }
          this._disposeDrop(d);
          this.drops.splice(i, 1);
          continue;
        }
      } else if (d.type === 'GEAR') {
        if (d.ringMesh) {
          const pulse = 0.92 + Math.sin(elapsed * 4.0 + d.phase) * 0.1;
          d.ringMesh.scale.set(pulse, pulse, 1);
        }
        const dSq = d.root.position.distanceToSquared(playerPos);
        if (dSq <= gearInspectRadiusSq && dSq < bestGearDistSq) {
          bestGear = d;
          bestGearDistSq = dSq;
        }
      }
    }

    this.nearestGearDrop = bestGear;
  }
}
