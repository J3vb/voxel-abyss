/**
 * src/enemies.js
 * Phase 4.5 + Visual Rig Pass Procedural 3D Cyber-Voxel Enemy System:
 * - Articulated PBR voxel rigs, contact shadows, `animateRig(...)` cycles, and `spawnRigShatter(...)`
 *   powered by `src/models.js` across all 8 enemy archetypes + Sector Bosses + Aegis Shield Pylons.
 * - Exponential Depth Scaling (`hp = 1.26^(depth-1)`, `dmg = 1.14^(depth-1)`, faster projectiles).
 * - 4 Elite Affixes from Depth 4+ (`SHIELDED`, `HASTED`, `VOLATILE`, `BULWARK`) with colored auras & HP bar tags.
 * - 4 Biome-Specific Signature Archetypes:
 *   * Aegis Support Orb (`DATA_VAULT`)   - Tethers glowing 50% damage-resistance beam to nearest ally
 *   * Phase Blinker (`ALIEN_SANCTUM`)    - Teleports 6-8m with particle flash & fires 3-round plasma bursts
 *   * Slag Bombardier (`SLAG_FOUNDRY`)   - Lobs arcing molten mortar shells with 1.2s orange impact warning rings
 *   * Shock Spider (`REACTOR_CORE`)      - Fast low pack-sprinter discharging a short-range electric pulse
 * - Dynamic Randomized Spawn Node selection (>= 10m from player), 0.8s Holographic Warp-In Beams,
 *   Multi-Tier Ramp/Ledge Traversal, and 2 Staggered Waves from Depth 4+.
 */

import * as THREE from 'three';
import {
  DIFFICULTY_SCALING,
  getEnemyHpMultiplier,
  getEnemyDmgMultiplier,
  getEnemyProjectileSpeedMultiplier,
  ELITE_AFFIXES,
  ELITE_AFFIX_IDS,
  BIOME_SPAWN_TABLES,
  getDifficultyTier,
} from './config.js';
import {
  buildEnemyRig,
  animateRig,
  createShatterPieces,
  disposeRig,
  createCarbonMaterial,
  createGunmetalMaterial,
  createCoreMaterial,
  createTrimMaterial,
} from './models.js';

export const ENEMY_TYPES = Object.freeze({
  HOVER_DRONE: 'HOVER_DRONE',
  STALKER_HOUND: 'STALKER_HOUND',
  LASER_TURRET: 'LASER_TURRET',
  HEAVY_GOLEM: 'HEAVY_GOLEM',
  AEGIS_ORB: 'AEGIS_ORB',
  PHASE_BLINKER: 'PHASE_BLINKER',
  SLAG_BOMBARDIER: 'SLAG_BOMBARDIER',
  SHOCK_SPIDER: 'SHOCK_SPIDER',
  SECTOR_BOSS: 'SECTOR_BOSS',
});

const BASE_ARCHETYPES = Object.freeze({
  HOVER_DRONE: {
    name: 'Vesp-04 Hover Drone',
    hp: 66,
    damage: 12,
    speed: 6.5,
    radius: 0.68,
    height: 1.5,
    isElite: false,
    isBoss: false,
    isFlying: true,
    accent: '#00f2ff',
  },
  STALKER_HOUND: {
    name: 'K9-X Stalker Hound',
    hp: 82,
    damage: 16,
    speed: 8.7,
    radius: 0.72,
    height: 1.15,
    isElite: false,
    isBoss: false,
    isFlying: false,
    accent: '#00ff88',
  },
  LASER_TURRET: {
    name: 'Aegis Laser Node',
    hp: 104,
    damage: 24,
    speed: 0,
    radius: 0.72,
    height: 2.1,
    isElite: false,
    isBoss: false,
    isFlying: false,
    accent: '#ff4444',
  },
  AEGIS_ORB: {
    name: 'Aegis Support Orb',
    hp: 76,
    damage: 12,
    speed: 5.6,
    radius: 0.7,
    height: 1.75,
    isElite: false,
    isBoss: false,
    isFlying: true,
    accent: '#38b6ff',
  },
  PHASE_BLINKER: {
    name: 'Xeno Phase Blinker',
    hp: 88,
    damage: 13,
    speed: 7.4,
    radius: 0.66,
    height: 2.05,
    isElite: false,
    isBoss: false,
    isFlying: false,
    accent: '#00ff88',
  },
  SLAG_BOMBARDIER: {
    name: 'Kiln Slag Bombardier',
    hp: 132,
    damage: 24,
    speed: 3.8,
    radius: 0.9,
    height: 2.35,
    isElite: false,
    isBoss: false,
    isFlying: false,
    accent: '#ff6a00',
  },
  SHOCK_SPIDER: {
    name: 'Flux Shock Spider',
    hp: 56,
    damage: 18,
    speed: 10.3,
    radius: 0.6,
    height: 0.92,
    isElite: false,
    isBoss: false,
    isFlying: false,
    accent: '#e100ff',
  },
  HEAVY_GOLEM: {
    name: 'MK-IX Cyber-Golem [ELITE]',
    hp: 290,
    damage: 22,
    speed: 3.6,
    radius: 1.05,
    height: 3.1,
    isElite: true,
    isBoss: false,
    isFlying: false,
    accent: '#ffb800',
  },
  SECTOR_BOSS: {
    name: 'THE CORE WARDEN',
    hp: 880,
    damage: 26,
    speed: 3.2,
    radius: 1.45,
    height: 4.4,
    isElite: true,
    isBoss: true,
    isFlying: false,
    accent: '#ff3d57',
  },
});

function rotateXZ(dir, angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return new THREE.Vector3(dir.x * c - dir.z * s, 0, dir.x * s + dir.z * c);
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function getSquadScalingMultiplier(playerCount = 1) {
  const extraPlayers = Math.max(0, Math.min(3, Math.floor(playerCount || 1) - 1));
  return 1 + 0.55 * extraPlayers;
}

/**
 * Orbiting Shield Crystal Pylon protecting a Sector Boss's Aegis Invulnerability Dome.
 */
class BossShieldPylon {
  constructor(boss, index, totalCount, maxHp) {
    this.boss = boss;
    this.manager = boss.manager;
    this.world = boss.world;
    this.index = index;
    this.netId = `${boss.netId}_pylon_${index}`;
    this.baseAngle = (index / totalCount) * Math.PI * 2;

    this.name = `AEGIS PYLON 0${index + 1}`;
    this.isPylon = true;
    this.isBoss = false;
    this.isElite = false;
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.radius = 0.65;
    this.height = 1.4;
    this.dead = false;
    this.cryoTimer = 0;
    this.burnTimer = 0;
    this.flashTimer = 0;

    this.orbitRadius = 3.95;
    this.orbitHeight = 2.0;

    this.geometries = [];
    this.materials = [];
    this.textures = [];
    this.hitMeshes = [];
    this.flashable = [];

    this.root = new THREE.Group();
    this.manager.enemyGroup.add(this.root);

    const matCrystal = this._trackMat(createCoreMaterial(0x00f2ff, 2.15));
    const matFrame = this._trackMat(createCarbonMaterial(0x1c2638));
    const matMetal = this._trackMat(createGunmetalMaterial(0x6a7894));
    const matTrim = this._trackMat(createTrimMaterial(0x00f2ff, 0.9, 0x00c8ff));
    this.matFlashWhite = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    // Articulated Aegis Orb rig from `src/models.js`
    this.rig = buildEnemyRig('AEGIS_ORB', {
      carbon: matFrame,
      gunmetal: matMetal,
      trim: matTrim,
      core: matCrystal,
    });
    this.root.add(this.rig.root);
    this.crystalMesh = this.rig.meta.crystalMesh;
    for (const mesh of this.rig.parts) {
      mesh.userData.enemyTarget = this;
      if (!mesh.userData.noHit) {
        this.hitMeshes.push(mesh);
        this.world.targetMeshes.push(mesh);
      }
      if (!mesh.userData.noFlash) {
        this.flashable.push({ mesh, origMat: mesh.material });
      }
    }

    const tetherGeom = new THREE.BoxGeometry(0.075, 0.075, 1.0);
    this.geometries.push(tetherGeom);
    const tetherMat = this._trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x00f2ff,
        transparent: true,
        opacity: 0.72,
      })
    );
    this.tetherMesh = new THREE.Mesh(tetherGeom, tetherMat);
    this.manager.enemyGroup.add(this.tetherMesh);

    this._buildMiniHpBar();
    this.updateOrbit(0, 0);
  }

  _trackMat(m) {
    this.materials.push(m);
    return m;
  }

  _buildMiniHpBar() {
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 160;
    this.hudCanvas.height = 38;
    this.hudCtx = this.hudCanvas.getContext('2d');
    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(this.hudTex);

    const mat = this._trackMat(
      new THREE.SpriteMaterial({
        map: this.hudTex,
        transparent: true,
        depthWrite: false,
      })
    );
    this.hudSprite = new THREE.Sprite(mat);
    this.hudSprite.position.set(0, 0.92, 0);
    this.hudSprite.scale.set(1.35, 0.32, 1);
    this.root.add(this.hudSprite);
    this._redrawHpBar();
  }

  _redrawHpBar() {
    const ctx = this.hudCtx;
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6, 14, 24, 0.88)';
    ctx.fillRect(2, 2, w - 4, h - 4);
    ctx.strokeStyle = '#00f2ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#00f2ff';
    ctx.textAlign = 'center';
    ctx.fillText('SHIELD PYLON', w * 0.5, 13);

    const pct = Math.max(0, Math.min(1, this.hp / this.maxHp));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(10, 20, w - 20, 10);
    ctx.fillStyle = '#00f2ff';
    ctx.fillRect(10, 20, (w - 20) * pct, 10);
    this.hudTex.needsUpdate = true;
  }

  isShielded() {
    return false;
  }

  getCenterWorldPos() {
    return this.root.position.clone();
  }

  applyElementalEffect(element) {
    if (element === 'CRYO') this.cryoTimer = 2.0;
    if (element === 'BURN') this.burnTimer = 2.0;
  }

  takeDamage(amount, element = 'KINETIC') {
    if (this.dead) return { killed: false, damage: 0 };
    const dmg = Math.max(1, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
    this.applyElementalEffect(element);
    this._redrawHpBar();

    this.flashTimer = 0.08;
    for (const f of this.flashable) {
      f.mesh.material = this.matFlashWhite;
    }

    if (this.hp <= 0) {
      this.dead = true;
      const burstCenter = this.getCenterWorldPos();
      this.manager.spawnRigShatter(this.rig, 0.2, burstCenter, 10, false);
      this.manager.spawnShatterBurst(burstCenter, 0.2, '#00f2ff', 8);
      this.manager.audio.playCryoShatter();
      this.dispose();
      this.boss.onPylonDestroyed(this);
      return { killed: true, damage: dmg };
    }
    return { killed: false, damage: dmg };
  }

  updateOrbit(dt, elapsed) {
    if (this.dead) return;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        for (const f of this.flashable) {
          f.mesh.material = f.origMat;
        }
      }
    }

    const angle = this.baseAngle + elapsed * 0.92;
    const bob = Math.sin(elapsed * 3.4 + this.index * 2.1) * 0.18;
    const px = this.boss.position.x + Math.cos(angle) * this.orbitRadius;
    const pz = this.boss.position.z + Math.sin(angle) * this.orbitRadius;
    const py = this.boss.position.y + this.orbitHeight + bob;

    this.root.position.set(px, py, pz);
    this.root.rotation.y = -angle;
    animateRig(this.rig, { time: elapsed, hitJolt: this.flashTimer > 0 ? 0.12 : 0 }, dt);

    const bossHeart = this.boss.position.clone().add(new THREE.Vector3(0, 2.25, 0));
    const delta = new THREE.Vector3().subVectors(bossHeart, this.root.position);
    const len = Math.max(0.2, delta.length());
    this.tetherMesh.scale.set(1, 1, len);
    this.tetherMesh.position.copy(this.root.position).addScaledVector(delta, 0.5);
    this.tetherMesh.lookAt(bossHeart);
  }

  dispose() {
    disposeRig(this.rig);
    this.manager.enemyGroup.remove(this.root);
    this.manager.enemyGroup.remove(this.tetherMesh);
    for (const hm of this.hitMeshes) {
      const idx = this.world.targetMeshes.indexOf(hm);
      if (idx !== -1) this.world.targetMeshes.splice(idx, 1);
    }
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

class VoxelEnemy {
  constructor(manager, type, depth, spawnPos, biomeAccent, affixId = null, options = {}) {
    this.manager = manager;
    this.world = manager.world;
    this.type = type;
    this.depth = depth;
    this.netId = options.netId || `en_${++manager._netSeq}`;
    const squadHpMult = Math.max(1, Number(options.squadHpMult) || 1);

    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;

    // Phase 4.5 Exponential Depth Scaling: hp = 1.26^(depth-1), dmg = 1.14^(depth-1)
    // Rift difficulty tier multiplies on top of depth scaling
    const tier = manager.difficulty || getDifficultyTier('STANDARD');
    const rawHpMult = getEnemyHpMultiplier(depth);
    const hpScale =
      (base.isBoss ? Math.pow(1.22, Math.max(0, depth - 1)) : rawHpMult) *
      squadHpMult *
      tier.enemyHpMult;
    const dmgScale = getEnemyDmgMultiplier(depth) * tier.enemyDmgMult;
    this.projSpeedMult = getEnemyProjectileSpeedMultiplier(depth);

    const bossTier = Math.max(1, Math.round(depth / 5));
    if (base.isBoss) {
      this.name = bossTier % 2 === 1 ? 'THE CORE WARDEN' : 'OBSIDIAN OVERLORD';
      this.bossSubtitle =
        bossTier % 2 === 1
          ? `DEPTH ${String(depth).padStart(2, '0')} // AEGIS SECTOR SOVEREIGN`
          : `DEPTH ${String(depth).padStart(2, '0')} // SINGULARITY DREADNOUGHT`;
    } else {
      this.name = base.name;
      this.bossSubtitle = '';
    }

    this.affix = !base.isBoss && affixId && ELITE_AFFIXES[affixId] ? ELITE_AFFIXES[affixId] : null;
    this.affixId = this.affix ? this.affix.id : null;

    this.isElite = Boolean(base.isElite || this.affix);
    this.isBoss = Boolean(base.isBoss);
    this.isFlying = Boolean(base.isFlying);
    this.isOverclocked = false;

    this.maxHp = Math.round(base.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = Math.round(base.damage * dmgScale);
    this.speed = base.speed;
    this.attackRateMult = 1.0;
    this.radius = base.radius;
    this.height = base.height;
    this.dead = false;

    // SHIELDED Elite Affix extra energy shield pool
    this.maxAffixShield =
      this.affixId === 'SHIELDED'
        ? Math.max(25, Math.round(this.maxHp * ELITE_AFFIXES.SHIELDED.shieldRatio))
        : 0;
    this.affixShield = this.maxAffixShield;

    // HASTED Elite Affix (+35% move & attack speed)
    if (this.affixId === 'HASTED') {
      this.speed *= ELITE_AFFIXES.HASTED.speedMult;
      this.attackRateMult *= ELITE_AFFIXES.HASTED.attackSpeedMult;
    }

    // Aegis Support Orb 50% damage reduction buff state
    this.aegisProtectedTimer = 0;
    this._wasAegisProtected = false;
    this._activeTetherAllyId = null;

    this.accentHex = this.isBoss
      ? bossTier % 2 === 1
        ? '#00ff88'
        : '#e100ff'
      : base.isElite
      ? '#ffb800'
      : base.accent || biomeAccent;

    this.position = spawnPos.clone();
    this._netTargetPos = spawnPos.clone();
    this._netTargetYaw = 0;
    this._netTetherTargetId = null;
    this.verticalVel = 0;
    this.velocity = new THREE.Vector3();
    this.phase = Math.random() * Math.PI * 2;
    this.strafeSign = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1.6 + Math.random() * 1.5;

    // 0.8s Holographic Warp-In Materialization Timer
    this.warpInTimer = DIFFICULTY_SCALING.warpInDuration;

    // Obstacle flanking & anti-stuck state
    this._flankSign = Math.random() < 0.5 ? -1 : 1;
    this._flankCommitTimer = 0;
    this._flankAngle = 0;
    this._lastCheckPos = spawnPos.clone();
    this._progressCheckTimer = 0.35;

    // AI timers
    this.attackCooldown = this.isBoss ? 1.8 : 1.1 + Math.random() * 1.0;
    this.slamCooldown = 3.6;
    this.slamTelegraphTimer = 0;
    this.telegraphTimer = 0;
    this.lungeTimer = 0;
    this.blinkCooldown = 2.6 + Math.random() * 1.2;
    this.blinkAnimTimer = 0;
    this.burstShotsRemaining = 0;
    this.burstShotTimer = 0;
    this.spiderPulseTimer = 0;
    this.spiderPulseCooldown = 0;
    this.flashTimer = 0;
    this.hitJolt = 0;

    // Elemental status effects
    this.cryoTimer = 0;
    this.burnTimer = 0;
    this.burnTickAccum = 0;
    this.burnDps = 0;

    // Boss rotating shield crystal pylons
    this.pylons = [];
    this.totalPylons = 0;

    // Scene Graph
    this.root = new THREE.Group();
    this.root.position.copy(this.position);
    this.manager.enemyGroup.add(this.root);

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.scale.set(0.18, 1.32, 0.18);
    this.root.add(this.bodyGroup);

    // Tracked resources
    this.geometries = [];
    this.materials = [];
    this.textures = [];
    this.hitMeshes = [];
    this.flashable = [];
    this.animParts = {};

    // Shared PBR tiers from `src/models.js`
    this.matDarkArmor = this._trackMat(
      createCarbonMaterial(this.isBoss ? 0x161924 : base.isElite ? 0x2a2634 : 0x202838)
    );
    this.matMidSlate = this._trackMat(
      createGunmetalMaterial(this.isBoss ? 0x5b6278 : base.isElite ? 0x74698c : 0x66738d)
    );
    this.matGoldTrim = this._trackMat(createTrimMaterial(0xffb800, 0.85, 0xff8f00));
    this.matCoreGlow = this._trackMat(createCoreMaterial(this.accentHex, 1.8));
    this.rigMats = {
      carbon: this.matDarkArmor,
      gunmetal: this.matMidSlate,
      trim: this.matGoldTrim,
      core: this.matCoreGlow,
    };
    this.matFlashWhite = this._trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );

    this._buildArchetypeMesh();
    this._buildAffixAndSupportVisuals();
    this._buildFloatingHpBar();

    if (this.isBoss) {
      this._spawnBossShieldPylons(hpScale);
    }
  }

  _trackMat(m) {
    this.materials.push(m);
    return m;
  }

  /**
   * Applies Optional Overclock Pylon modifier (+35% speed & +35% damage).
   */
  applyOverclock() {
    if (this.isOverclocked || this.dead) return;
    this.isOverclocked = true;
    this.speed *= 1.35;
    this.damage = Math.round(this.damage * 1.35);
    this.matCoreGlow.color.set('#ff2a55');
    this.matCoreGlow.emissive.set('#ff1744');
    this.matCoreGlow.emissiveIntensity = 2.15;
    this.matCoreGlow.userData.baseEmissive = 2.15;
  }

  _registerRigMesh(mesh) {
    mesh.userData.enemyTarget = this;
    if (!mesh.userData.noHit) {
      this.hitMeshes.push(mesh);
      this.world.targetMeshes.push(mesh);
    }
    if (!mesh.userData.noFlash) {
      this.flashable.push({ mesh, origMat: mesh.material });
    }
  }

  /**
   * Builds visible Elite Affix auras (`SHIELDED` energy shell, `BULWARK` frontal shield plate,
   * colored affix base ring) and Aegis Support Orb ward ring.
   */
  _buildAffixAndSupportVisuals() {
    const auraY = this.isFlying ? 1.65 : 0.08;

    const wardGeom = new THREE.RingGeometry(this.radius * 0.85, this.radius * 1.18, 20);
    this.geometries.push(wardGeom);
    const wardMat = this._trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38b6ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aegisWardRing = new THREE.Mesh(wardGeom, wardMat);
    this.aegisWardRing.rotation.x = Math.PI * 0.5;
    this.aegisWardRing.position.y = auraY + 0.06;
    this.aegisWardRing.visible = false;
    this.root.add(this.aegisWardRing);

    if (!this.affix) return;

    const affixColor = new THREE.Color(this.affix.color);

    const ringGeom = new THREE.RingGeometry(this.radius * 0.92, this.radius * 1.34, 24);
    this.geometries.push(ringGeom);
    this.affixAuraMat = this._trackMat(
      new THREE.MeshBasicMaterial({
        color: affixColor,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.affixAuraRing = new THREE.Mesh(ringGeom, this.affixAuraMat);
    this.affixAuraRing.rotation.x = Math.PI * 0.5;
    this.affixAuraRing.position.y = auraY;
    this.root.add(this.affixAuraRing);

    if (this.affixId === 'SHIELDED') {
      const shellGeom = new THREE.IcosahedronGeometry(Math.max(0.85, this.radius * 1.28), 1);
      this.geometries.push(shellGeom);
      this.affixShieldMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x29b6f6,
          wireframe: true,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        })
      );
      this.affixShieldShell = new THREE.Mesh(shellGeom, this.affixShieldMat);
      this.affixShieldShell.position.y = this.isFlying ? 1.65 : this.height * 0.54;
      this.root.add(this.affixShieldShell);
    }

    if (this.affixId === 'BULWARK') {
      const plateW = Math.max(1.15, this.radius * 1.85);
      const plateH = Math.max(1.05, this.height * 0.72);
      const plateGeom = new THREE.BoxGeometry(plateW, plateH, 0.08);
      this.geometries.push(plateGeom);
      const plateMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xb388ff,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        })
      );
      const borderMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xd1c4e9,
          wireframe: true,
          transparent: true,
          opacity: 0.75,
        })
      );
      this.bulwarkPlate = new THREE.Group();
      const plateY = this.isFlying ? 1.65 : this.height * 0.52;
      this.bulwarkPlate.position.set(0, plateY, this.radius + 0.24);
      this.bulwarkPlate.add(new THREE.Mesh(plateGeom, plateMat));
      this.bulwarkPlate.add(new THREE.Mesh(plateGeom, borderMat));
      this.root.add(this.bulwarkPlate);
    }
  }

  /**
   * Builds the articulated `src/models.js` rig for all 8 archetypes + Sector Boss.
   */
  _buildArchetypeMesh() {
    const bossTier = Math.max(1, Math.round(this.depth / 5));
    this.rig = buildEnemyRig(this.type, this.rigMats, {
      accentHex: this.accentHex,
      variant: this.isBoss && bossTier % 2 === 0 ? 1 : 0,
    });
    this.bodyGroup.add(this.rig.root);
    for (const mesh of this.rig.parts) {
      this._registerRigMesh(mesh);
    }
    this.animParts = this.rig.pivots;
    this._animState = {
      time: 0,
      moveSpeed: 0,
      strafe: 0,
      telegraph: 0,
      fireImpulse: 0,
      slamImpulse: false,
      hitJolt: 0,
      aimPitch: 0,
      slowMult: 1,
      blink: 0,
    };

    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      this.muzzleOffset = new THREE.Vector3(0, 1.65 - 0.18, 0.45);
      this.hpBarHeight = 2.52;
      return;
    }

    if (this.type === ENEMY_TYPES.AEGIS_ORB) {
      // Elevate Aegis Orb rig to hover altitude & create glowing ally support tether beam
      this.rig.root.position.y = 1.75;
      const beamG = new THREE.BoxGeometry(0.11, 0.11, 1.0);
      this.geometries.push(beamG);
      this.aegisTetherMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38b6ff,
          transparent: true,
          opacity: 0.82,
        })
      );
      this.aegisTetherMesh = new THREE.Mesh(beamG, this.aegisTetherMat);
      this.aegisTetherMesh.visible = false;
      this.manager.enemyGroup.add(this.aegisTetherMesh);

      this.muzzleOffset = new THREE.Vector3(0, 1.75, 0.45);
      this.hpBarHeight = 2.68;
      return;
    }

    if (this.type === ENEMY_TYPES.PHASE_BLINKER) {
      this.muzzleOffset = new THREE.Vector3(0, 1.35, 0.55);
      this.hpBarHeight = 2.38;
      return;
    }

    if (this.type === ENEMY_TYPES.SLAG_BOMBARDIER) {
      this.muzzleOffset = new THREE.Vector3(0, 2.05, 0.35);
      this.hpBarHeight = 2.68;
      return;
    }

    if (this.type === ENEMY_TYPES.SHOCK_SPIDER) {
      const pulseG = new THREE.RingGeometry(0.45, 3.8, 24);
      this.geometries.push(pulseG);
      this.spiderPulseMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe100ff,
          transparent: true,
          opacity: 0.0,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.spiderPulseMesh = new THREE.Mesh(pulseG, this.spiderPulseMat);
      this.spiderPulseMesh.rotation.x = Math.PI * 0.5;
      this.spiderPulseMesh.position.y = 0.08;
      this.spiderPulseMesh.visible = false;
      this.root.add(this.spiderPulseMesh);

      this.muzzleOffset = new THREE.Vector3(0, 0.45, 0.5);
      this.hpBarHeight = 1.38;
      return;
    }

    if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      this.muzzleOffset = new THREE.Vector3(0, 0.82, 0.85);
      this.hpBarHeight = 1.68;
      return;
    }

    if (this.type === ENEMY_TYPES.LASER_TURRET) {
      const sightGeom = new THREE.BoxGeometry(0.035, 0.035, 1);
      this.geometries.push(sightGeom);
      this.sightMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff2a2a,
          transparent: true,
          opacity: 0.78,
        })
      );
      this.sightBeam = new THREE.Mesh(sightGeom, this.sightMat);
      this.sightBeam.visible = false;
      this.manager.enemyGroup.add(this.sightBeam);

      this.muzzleOffset = new THREE.Vector3(0, 1.35, 0.85);
      this.hpBarHeight = 2.32;
      return;
    }

    if (this.type === ENEMY_TYPES.SECTOR_BOSS) {
      const domeGeom = new THREE.IcosahedronGeometry(2.65, 1);
      this.geometries.push(domeGeom);
      this.shieldDomeMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x00f2ff,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      this.shieldWireMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x00f2ff,
          wireframe: true,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      );
      this.shieldDomeMesh = new THREE.Mesh(domeGeom, this.shieldDomeMat);
      this.shieldDomeMesh.position.set(0, 2.3, 0);
      this.shieldWireMesh = new THREE.Mesh(domeGeom, this.shieldWireMat);
      this.shieldWireMesh.position.set(0, 2.3, 0);
      this.root.add(this.shieldDomeMesh);
      this.root.add(this.shieldWireMesh);

      const teleGeom = new THREE.RingGeometry(1.1, 3.6, 28);
      this.geometries.push(teleGeom);
      this.slamTelegraphMat = this._trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff3d57,
          transparent: true,
          opacity: 0.0,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.slamTelegraphMesh = new THREE.Mesh(teleGeom, this.slamTelegraphMat);
      this.slamTelegraphMesh.rotation.x = Math.PI * 0.5;
      this.slamTelegraphMesh.position.y = 0.08;
      this.slamTelegraphMesh.visible = false;
      this.root.add(this.slamTelegraphMesh);

      this.muzzleOffsetL = new THREE.Vector3(-1.55, 2.4, 1.55);
      this.muzzleOffsetR = new THREE.Vector3(1.55, 2.4, 1.55);
      this.muzzleOffset = new THREE.Vector3(0, 2.4, 1.55);
      this.hpBarHeight = 4.9;
      return;
    }

    // HEAVY_GOLEM (Room Elite Juggernaut Mech)
    this.muzzleOffset = new THREE.Vector3(0.98, 1.56, 1.1);
    this.hpBarHeight = 3.42;
  }

  _spawnBossShieldPylons(hpScale) {
    const pylonCount = 3;
    this.totalPylons = pylonCount;
    const pylonHp = Math.round(135 * hpScale);
    for (let i = 0; i < pylonCount; i++) {
      this.pylons.push(new BossShieldPylon(this, i, pylonCount, pylonHp));
    }
  }

  getActivePylonCount() {
    let alive = 0;
    for (const p of this.pylons) {
      if (!p.dead) alive += 1;
    }
    return alive;
  }

  isShielded() {
    return this.isBoss && this.getActivePylonCount() > 0;
  }

  onPylonDestroyed() {
    const remaining = this.getActivePylonCount();
    if (remaining === 0 && this.shieldDomeMesh) {
      this.shieldDomeMesh.visible = false;
      this.shieldWireMesh.visible = false;
      this.manager.spawnShatterBurst(
        this.getCenterWorldPos(),
        this.position.y + 0.2,
        '#00f2ff',
        20
      );
      if (this.manager.onBossEventCallback) {
        this.manager.onBossEventCallback(`${this.name} SHIELD SHATTERED — CORE EXPOSED!`);
      }
    } else if (this.manager.onBossEventCallback) {
      this.manager.onBossEventCallback(
        `SHIELD PYLON DESTROYED (${remaining} REMAINING)`
      );
    }
  }

  _buildFloatingHpBar() {
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 250;
    this.hudCanvas.height = 74;
    this.hudCtx = this.hudCanvas.getContext('2d');

    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(this.hudTex);

    const mat = this._trackMat(
      new THREE.SpriteMaterial({
        map: this.hudTex,
        transparent: true,
        depthWrite: false,
      })
    );
    this.hudSprite = new THREE.Sprite(mat);
    this.hudSprite.position.set(0, this.hpBarHeight, 0);
    const wide = this.isElite || Boolean(this.affix);
    this.hudSprite.scale.set(wide ? 2.35 : 1.95, wide ? 0.7 : 0.58, 1);
    this.hudSprite.visible = wide && !this.isBoss;
    this.root.add(this.hudSprite);

    this._redrawHpBar();
  }

  _redrawHpBar() {
    if (this.isBoss) return;
    const ctx = this.hudCtx;
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const hasAffix = Boolean(this.affix);
    const hasAegis = this.aegisProtectedTimer > 0;
    const borderCol = hasAffix
      ? this.affix.color
      : hasAegis
      ? '#38b6ff'
      : this.isElite
      ? '#ffb800'
      : 'rgba(255, 255, 255, 0.3)';

    if (hasAffix || hasAegis) {
      const tagText =
        hasAffix && hasAegis
          ? `◈ ${this.affix.label} · AEGIS -50%`
          : hasAffix
          ? `◈ ${this.affix.label} ELITE`
          : '◈ AEGIS TETHER -50%';
      const tagCol = hasAffix ? this.affix.color : '#38b6ff';

      ctx.fillStyle = 'rgba(6, 10, 18, 0.92)';
      ctx.fillRect(22, 2, w - 44, 18);
      ctx.strokeStyle = tagCol;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(22, 2, w - 44, 18);

      ctx.font = '800 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = tagCol;
      ctx.textAlign = 'center';
      ctx.fillText(tagText, w * 0.5, 14.5);
    }

    const panelTop = 23;
    const panelH = h - panelTop - 3;
    ctx.fillStyle = 'rgba(8, 12, 20, 0.88)';
    ctx.fillRect(4, panelTop, w - 8, panelH);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2;
    ctx.strokeRect(4, panelTop, w - 8, panelH);

    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = this.isElite ? '#ffe082' : '#dce8ff';
    ctx.textAlign = 'center';
    ctx.fillText(this.name.toUpperCase(), w * 0.5, panelTop + 13);

    const bx = 12;
    const bw = w - 24;

    if (this.maxAffixShield > 0) {
      const sPct = Math.max(0, Math.min(1, this.affixShield / this.maxAffixShield));
      ctx.fillStyle = 'rgba(41, 182, 246, 0.16)';
      ctx.fillRect(bx, panelTop + 18, bw, 8);
      ctx.fillStyle = '#29b6f6';
      ctx.fillRect(bx, panelTop + 18, bw * sPct, 8);

      const hpPct = Math.max(0, Math.min(1, this.hp / this.maxHp));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(bx, panelTop + 29, bw, 11);
      ctx.fillStyle = this.isElite ? '#ffb800' : '#ff3d57';
      ctx.fillRect(bx, panelTop + 29, bw * hpPct, 11);
    } else {
      const hpPct = Math.max(0, Math.min(1, this.hp / this.maxHp));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(bx, panelTop + 21, bw, 15);
      ctx.fillStyle = hasAegis ? '#38b6ff' : this.isElite ? '#ffb800' : '#ff3d57';
      ctx.fillRect(bx, panelTop + 21, bw * hpPct, 15);
    }

    this.hudTex.needsUpdate = true;
  }

  applyElementalEffect(element, baseDamage) {
    if (this.isShielded()) return;
    if (element === 'CRYO') {
      this.cryoTimer = this.isBoss ? 1.8 : 2.6;
    } else if (element === 'BURN') {
      this.burnTimer = 2.6;
      this.burnDps = Math.max(4, Math.round(baseDamage * 0.35));
    }
  }

  takeDamage(amount, element = 'KINETIC', context = null) {
    if (this.dead) return { killed: false, damage: 0 };

    if (this.isShielded()) {
      if (this.shieldDomeMat) {
        this.shieldDomeMat.opacity = 0.45;
      }
      return { killed: false, damage: 0, shielded: true };
    }

    let adjusted = amount;
    let bulwarkReduced = false;
    let aegisReduced = false;

    if (this.affixId === 'BULWARK' && context && !context.isAoE && context.sourcePos) {
      const toSource = new THREE.Vector3(
        context.sourcePos.x - this.position.x,
        0,
        context.sourcePos.z - this.position.z
      );
      if (toSource.lengthSq() > 0.001) {
        toSource.normalize();
        const forward = new THREE.Vector3(
          Math.sin(this.root.rotation.y),
          0,
          Math.cos(this.root.rotation.y)
        );
        if (forward.dot(toSource) > 0.32) {
          adjusted *= 1 - ELITE_AFFIXES.BULWARK.frontalReduction;
          bulwarkReduced = true;
        }
      }
    }

    if (this.aegisProtectedTimer > 0) {
      adjusted *= 0.5;
      aegisReduced = true;
    }

    const dmg = Math.max(1, Math.round(adjusted));
    let shieldDamaged = false;

    if (this.affixShield > 0) {
      shieldDamaged = true;
      const absorbed = Math.min(this.affixShield, dmg);
      this.affixShield -= absorbed;
      const overflow = dmg - absorbed;
      if (this.affixShield <= 0 && this.affixShieldShell && this.affixShieldShell.visible) {
        this.affixShieldShell.visible = false;
        this.manager.spawnShatterBurst(
          this.getCenterWorldPos(),
          this.position.y,
          '#29b6f6',
          10
        );
      }
      if (overflow > 0) {
        this.hp = Math.max(0, this.hp - overflow);
      }
    } else {
      this.hp = Math.max(0, this.hp - dmg);
    }

    if (!this.isBoss) {
      this.hudSprite.visible = true;
      this._redrawHpBar();
    }

    this.applyElementalEffect(element, dmg);

    this.flashTimer = 0.08;
    this.hitJolt = this.isBoss ? 0.05 : 0.14;
    for (const item of this.flashable) {
      item.mesh.material = this.matFlashWhite;
    }

    if (this.hp <= 0) {
      this.dead = true;
      return {
        killed: true,
        damage: dmg,
        bulwarkReduced,
        aegisReduced,
        shieldDamaged,
      };
    }

    return {
      killed: false,
      damage: dmg,
      bulwarkReduced,
      aegisReduced,
      shieldDamaged,
    };
  }

  getCenterWorldPos() {
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      return this.position.clone().add(new THREE.Vector3(0, 1.65, 0));
    }
    if (this.type === ENEMY_TYPES.AEGIS_ORB) {
      return this.position.clone().add(new THREE.Vector3(0, 1.75, 0));
    }
    if (this.type === ENEMY_TYPES.SLAG_BOMBARDIER) {
      return this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    }
    return this.position.clone().add(new THREE.Vector3(0, this.height * 0.56, 0));
  }

  _getCollisionYBand() {
    if (this.isFlying) {
      return {
        minY: this.position.y + 1.32,
        maxY: this.position.y + 2.58,
      };
    }
    return {
      minY: this.position.y + 0.44,
      maxY: this.position.y + Math.max(0.95, this.height),
    };
  }

  /**
   * Samples progressive walkable elevation from `this.position` to `(nx, nz)` across
   * multi-step ramps, inter-chamber corridor ramps, and elevated catwalks so lookahead
   * steering and wide-radius elites/bosses recognize stairways as open paths.
   */
  _sampleWalkableElevationAt(nx, nz) {
    const colliders = this.world.colliders;
    if (this.isFlying) {
      let deckY = -3.5;
      const r = this.radius;
      const maxDeckY = Math.max(this.position.y + 3.6, (this._targetAltitudeHint || 0) + 1.5);
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.max.y < -10.0 || c.max.y > maxDeckY) continue;
        if (nx + r > c.min.x && nx - r < c.max.x && nz + r > c.min.z && nz - r < c.max.z) {
          if (c.max.y > deckY) deckY = c.max.y;
        }
      }
      return Math.max(this.position.y, deckY);
    }

    let curY = this.position.y;
    const dx = nx - this.position.x;
    const dz = nz - this.position.z;
    const dist = Math.hypot(dx, dz);
    const totalSpan = dist + this.radius * 0.85;
    const dirX = dist > 0.001 ? dx / dist : 0;
    const dirZ = dist > 0.001 ? dz / dist : 0;
    const steps = Math.max(2, Math.min(6, Math.ceil(totalSpan / 0.55)));
    const footR = Math.max(0.28, this.radius * 0.55);

    for (let s = 1; s <= steps; s++) {
      const d = (s / steps) * totalSpan;
      const sx = this.position.x + dirX * Math.min(dist, d);
      const sz = this.position.z + dirZ * Math.min(dist, d);
      const fx = this.position.x + dirX * d;
      const fz = this.position.z + dirZ * d;
      const maxClimb = curY + 0.46;
      let stepSupportY = -12.0;

      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.max.y < -10.0 || c.max.y > maxClimb) continue;
        const hitsCenter =
          sx + footR > c.min.x && sx - footR < c.max.x && sz + footR > c.min.z && sz - footR < c.max.z;
        const hitsLead =
          fx + 0.24 > c.min.x && fx - 0.24 < c.max.x && fz + 0.24 > c.min.z && fz - 0.24 < c.max.z;
        if ((hitsCenter || hitsLead) && c.max.y > stepSupportY) {
          stepSupportY = c.max.y;
        }
      }
      if (stepSupportY > -11.0) {
        curY = stepSupportY;
      }
    }

    return curY;
  }

  _isBlockedAt(nx, nz, extraMargin = 0.06, testY = undefined) {
    const r = this.radius + extraMargin;
    if (!this.world.isPointInsideSector(nx, nz, r)) {
      return true;
    }

    const resolvedY = testY !== undefined ? testY : this._sampleWalkableElevationAt(nx, nz);
    const minY = this.isFlying ? resolvedY + 1.32 : resolvedY + 0.44;
    const maxY = this.isFlying ? resolvedY + 2.58 : resolvedY + Math.max(0.95, this.height);
    const probe = new THREE.Box3(
      new THREE.Vector3(nx - r, minY, nz - r),
      new THREE.Vector3(nx + r, maxY, nz + r)
    );

    const colliders = this.world.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (col.max.y > minY && col.min.y < maxY && probe.intersectsBox(col)) {
        return true;
      }
    }
    return false;
  }

  _updateGroundElevation(dt) {
    if (this.type === ENEMY_TYPES.LASER_TURRET) return;

    const colliders = this.world.colliders;
    if (this.isFlying) {
      let deckY = -3.5;
      const r = this.radius + 0.25;
      const maxDeckY = Math.max(this.position.y + 3.6, (this._targetAltitudeHint || 0) + 1.5);
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.max.y < -10.0 || c.max.y > maxDeckY) continue;
        if (
          this.position.x + r > c.min.x &&
          this.position.x - r < c.max.x &&
          this.position.z + r > c.min.z &&
          this.position.z - r < c.max.z
        ) {
          if (c.max.y > deckY) deckY = c.max.y;
        }
      }
      const targetHint = THREE.MathUtils.clamp(
        this._targetAltitudeHint || 0,
        Math.max(0, deckY),
        Math.max(deckY + 3.9, (this._targetAltitudeHint || 0) + 0.6)
      );
      const desiredY = Math.max(deckY, targetHint);
      this.position.y = THREE.MathUtils.lerp(this.position.y, desiredY, Math.min(1, dt * 4.5));
      return;
    }

    const footR = Math.max(0.28, this.radius * 0.62);
    const maxClimbY = this.position.y + 0.46;
    let supportY = -12.0;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.max.y < -10.0 || c.max.y > maxClimbY) continue;
      if (
        this.position.x + footR > c.min.x &&
        this.position.x - footR < c.max.x &&
        this.position.z + footR > c.min.z &&
        this.position.z - footR < c.max.z
      ) {
        if (c.max.y > supportY) {
          supportY = c.max.y;
        }
      }
    }
    if (supportY < -11.0) {
      supportY = -3.5;
    }

    if (supportY >= this.position.y - 0.06) {
      this.position.y = THREE.MathUtils.lerp(
        this.position.y,
        supportY,
        Math.min(1, dt * 18)
      );
      if (Math.abs(this.position.y - supportY) < 0.015) {
        this.position.y = supportY;
      }
      this.verticalVel = 0;
    } else {
      this.verticalVel -= 24.0 * dt;
      this.position.y += this.verticalVel * dt;
      if (this.position.y <= supportY) {
        this.position.y = supportY;
        this.verticalVel = 0;
      }
    }
  }

  /**
   * Routes ground enemies up/down the 30-degree staircases and sunken-trench stairs
   * (`world.stairLinks`) whenever their target player is on a different vertical story.
   */
  _resolveVerticalStairDir(activeTargetPos, fallbackDir) {
    if (this.isFlying || this.isBoss || !activeTargetPos) return fallbackDir;
    const dy = activeTargetPos.y - this.position.y;
    if (Math.abs(dy) < 1.65) return fallbackDir;

    const links = this.world.stairLinks;
    if (!Array.isArray(links) || links.length === 0) return fallbackDir;

    const climbing = dy > 0;
    let bestWaypoint = null;
    let bestScore = Infinity;

    for (let i = 0; i < links.length; i++) {
      const lk = links[i];
      if (climbing) {
        if (lk.minY > this.position.y + 0.95 || lk.maxY <= this.position.y + 0.65) continue;
        const dBot = Math.hypot(lk.bottomPos.x - this.position.x, lk.bottomPos.z - this.position.z);
        const onStair = this.position.y > lk.minY + 0.35 && dBot < 12.0;
        const wp = onStair || dBot < 1.85 ? lk.topPos : lk.bottomPos;
        const score =
          dBot +
          Math.hypot(lk.topPos.x - activeTargetPos.x, lk.topPos.z - activeTargetPos.z) * 0.35;
        if (score < bestScore) {
          bestScore = score;
          bestWaypoint = wp;
        }
      } else {
        if (lk.maxY < this.position.y - 1.1 || lk.minY >= this.position.y - 0.65) continue;
        const dTop = Math.hypot(lk.topPos.x - this.position.x, lk.topPos.z - this.position.z);
        const onStair = this.position.y < lk.maxY - 0.35 && dTop < 12.0;
        const wp = onStair || dTop < 1.85 ? lk.bottomPos : lk.topPos;
        const score =
          dTop +
          Math.hypot(lk.bottomPos.x - activeTargetPos.x, lk.bottomPos.z - activeTargetPos.z) * 0.35;
        if (score < bestScore) {
          bestScore = score;
          bestWaypoint = wp;
        }
      }
    }

    if (!bestWaypoint) return fallbackDir;
    const vx = bestWaypoint.x - this.position.x;
    const vz = bestWaypoint.z - this.position.z;
    const vLen = Math.hypot(vx, vz);
    return vLen > 0.05 ? new THREE.Vector3(vx / vLen, 0, vz / vLen) : fallbackDir;
  }

  _resolveDepenetration() {
    const r = this.radius + 0.04;
    const clamped = this.world.clampToSectorBounds(this.position.x, this.position.z, r);
    this.position.x = clamped.x;
    this.position.z = clamped.z;

    const { minY, maxY } = this._getCollisionYBand();
    const colliders = this.world.colliders;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.max.y <= minY || c.min.y >= maxY) continue;

      const minX = this.position.x - r;
      const maxX = this.position.x + r;
      const minZ = this.position.z - r;
      const maxZ = this.position.z + r;

      if (maxX > c.min.x && minX < c.max.x && maxZ > c.min.z && minZ < c.max.z) {
        const pushLeft = maxX - c.min.x;
        const pushRight = c.max.x - minX;
        const pushFront = maxZ - c.min.z;
        const pushBack = c.max.z - minZ;

        const minPush = Math.min(pushLeft, pushRight, pushFront, pushBack);
        const eps = 0.015;
        if (minPush === pushLeft) {
          this.position.x -= pushLeft + eps;
        } else if (minPush === pushRight) {
          this.position.x += pushRight + eps;
        } else if (minPush === pushFront) {
          this.position.z -= pushFront + eps;
        } else {
          this.position.z += pushBack + eps;
        }
      }
    }

    const peers = this.manager.enemies;
    for (let i = 0; i < peers.length; i++) {
      const other = peers[i];
      if (other === this || other.dead || this.isFlying !== other.isFlying) continue;
      if (!this.isFlying && Math.abs(this.position.y - other.position.y) > 1.1) continue;

      const dx = this.position.x - other.position.x;
      const dz = this.position.z - other.position.z;
      const minDist = this.radius + other.radius + 0.25;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.0001 && dSq < minDist * minDist) {
        const d = Math.sqrt(dSq);
        const push = (minDist - d) * 0.35;
        const nx = this.position.x + (dx / d) * push;
        const nz = this.position.z + (dz / d) * push;
        if (!this._isBlockedAt(nx, nz, 0.02)) {
          this.position.x = nx;
          this.position.z = nz;
        }
      }
    }
  }

  _steerAndMove(desiredDir, speed, dt) {
    if (speed <= 0.001) return;

    let moveDir = desiredDir.clone().normalize();
    const stepDist = speed * dt;
    const lookAhead = Math.max(this.radius + 0.65, stepDist * 4.0);

    if (this._flankCommitTimer > 0) {
      this._flankCommitTimer -= dt;
      const committedDir = rotateXZ(desiredDir, this._flankAngle);
      if (
        !this._isBlockedAt(
          this.position.x + committedDir.x * lookAhead,
          this.position.z + committedDir.z * lookAhead
        )
      ) {
        moveDir.copy(committedDir);
      } else {
        this._flankCommitTimer = 0;
      }
    }

    if (
      this._isBlockedAt(
        this.position.x + moveDir.x * lookAhead,
        this.position.z + moveDir.z * lookAhead
      )
    ) {
      const s = this._flankSign;
      const candidateAngles = [
        0.72 * s,
        -0.72 * s,
        1.32 * s,
        -1.32 * s,
        1.92 * s,
        -1.92 * s,
        Math.PI,
      ];

      for (const ang of candidateAngles) {
        const cand = rotateXZ(desiredDir, ang);
        if (
          !this._isBlockedAt(
            this.position.x + cand.x * lookAhead,
            this.position.z + cand.z * lookAhead
          )
        ) {
          moveDir.copy(cand);
          this._flankAngle = ang;
          this._flankSign = ang >= 0 ? 1 : -1;
          this._flankCommitTimer = 0.52;
          break;
        }
      }
    }

    const dx = moveDir.x * stepDist;
    const dz = moveDir.z * stepDist;

    if (!this._isBlockedAt(this.position.x + dx, this.position.z, 0.03)) {
      this.position.x += dx;
    }
    if (!this._isBlockedAt(this.position.x, this.position.z + dz, 0.03)) {
      this.position.z += dz;
    }

    this._updateGroundElevation(dt);
    this._resolveDepenetration();

    this._progressCheckTimer -= dt;
    if (this._progressCheckTimer <= 0) {
      const moved = this.position.distanceTo(this._lastCheckPos);
      const expected = speed * 0.35;
      if (expected > 0.3 && moved < expected * 0.25) {
        this._flankSign *= -1;
        this._flankAngle = this._flankSign * 1.45;
        this._flankCommitTimer = 0.75;
      }
      this._lastCheckPos.copy(this.position);
      this._progressCheckTimer = 0.35;
    }
  }

  _tryPhaseBlink(dirToPlayer) {
    const angles = shuffleInPlace([-1.15, 1.15, -0.72, 0.72, -1.52, 1.52]);
    for (const ang of angles) {
      const blinkDist = 6.0 + Math.random() * 2.0;
      const vec = rotateXZ(dirToPlayer, ang);
      const tx = this.position.x + vec.x * blinkDist;
      const tz = this.position.z + vec.z * blinkDist;

      let targetFloorY = -12.0;
      const maxBlinkY = this.position.y + 6.2;
      for (const c of this.world.colliders) {
        if (
          c.max.y >= -4.0 &&
          c.max.y <= maxBlinkY &&
          tx >= c.min.x + 0.45 &&
          tx <= c.max.x - 0.45 &&
          tz >= c.min.z + 0.45 &&
          tz <= c.max.z - 0.45
        ) {
          if (c.max.y > targetFloorY) targetFloorY = c.max.y;
        }
      }
      if (targetFloorY < -10.0) continue;

      if (!this._isBlockedAt(tx, tz, 0.14, targetFloorY)) {
        const oldCenter = this.getCenterWorldPos();
        const oldY = this.position.y;
        this.position.set(tx, targetFloorY, tz);
        this.root.position.copy(this.position);
        const newCenter = this.getCenterWorldPos();

        this.blinkAnimTimer = 0.22;
        this.manager.spawnShatterBurst(oldCenter, oldY, '#00ff88', 8, false);
        this.manager.spawnShatterBurst(newCenter, targetFloorY, '#00ff88', 8, false);
        this.manager.audio.playDash();
        return true;
      }
    }
    return false;
  }

  update(dt, elapsed, playerPos, combat) {
    if (this.dead || (combat && combat.isDead)) return;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        for (const item of this.flashable) {
          item.mesh.material = item.origMat;
        }
      }
    }

    if (this.hitJolt > 0) {
      this.hitJolt = Math.max(0, this.hitJolt - dt * 1.4);
    }

    // Animate Aegis Ward Ring & refresh HP bar tag when protection state toggles
    if (this.aegisProtectedTimer > 0) {
      this.aegisProtectedTimer = Math.max(0, this.aegisProtectedTimer - dt);
    }
    const nowProtected = this.aegisProtectedTimer > 0;
    if (this.aegisWardRing) {
      this.aegisWardRing.visible = nowProtected;
      if (nowProtected) {
        this.aegisWardRing.rotation.z += dt * 2.2;
      }
    }
    if (nowProtected !== this._wasAegisProtected) {
      this._wasAegisProtected = nowProtected;
      if (!this.isBoss) {
        if (nowProtected) this.hudSprite.visible = true;
        this._redrawHpBar();
      }
    }

    if (this.affixAuraRing) {
      this.affixAuraRing.rotation.z += dt * 1.5;
      this.affixAuraMat.opacity = 0.52 + Math.sin(elapsed * 5.0 + this.phase) * 0.22;
    }
    if (this.affixShieldShell && this.affixShieldShell.visible) {
      this.affixShieldShell.rotation.y += dt * 1.1;
    }

    // 0.8s Holographic Warp-In Materialization Phase
    if (this.warpInTimer > 0) {
      this.warpInTimer = Math.max(0, this.warpInTimer - dt);
      const t = 1 - this.warpInTimer / DIFFICULTY_SCALING.warpInDuration;
      const sx = THREE.MathUtils.lerp(0.18, 1.0, t);
      const sy = THREE.MathUtils.lerp(1.32, 1.0, t);
      this.bodyGroup.scale.set(sx, sy, sx);

      const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position);
      this.root.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
      this.root.position.copy(this.position);
      return;
    } else if (this.bodyGroup.scale.x !== 1) {
      this.bodyGroup.scale.set(1, 1, 1);
    }

    const slowMult = this.cryoTimer > 0 ? 0.55 : 1.0;
    const rateMult = slowMult * this.attackRateMult;
    if (this.cryoTimer > 0) this.cryoTimer -= dt;

    if (this.burnTimer > 0) {
      this.burnTimer -= dt;
      this.burnTickAccum += dt;
      if (this.burnTickAccum >= 0.48) {
        this.burnTickAccum = 0;
        const tickDmg = Math.max(2, Math.round(this.burnDps * 0.5));
        const res = this.takeDamage(tickDmg, 'KINETIC', { isAoE: true });
        if (combat) {
          combat.spawnFloatingDamageNumber(
            this.getCenterWorldPos(),
            res.damage || tickDmg,
            false,
            '#ff6d00'
          );
        }
        if (res.killed) {
          this.manager.handleEnemyKilled(this);
          return;
        }
      }
    }

    const targetActor = this.manager._selectNearestTargetPlayer(this.position, combat);
    const activeTargetPos = targetActor ? targetActor.position : playerPos;
    this._targetAltitudeHint = activeTargetPos ? activeTargetPos.y : 0;
    const activeTargetVel =
      targetActor && targetActor.velocity
        ? targetActor.velocity
        : combat && combat.velocity
        ? combat.velocity
        : new THREE.Vector3();

    const toPlayer = new THREE.Vector3().subVectors(activeTargetPos, this.position);
    const flatToPlayer = new THREE.Vector3(toPlayer.x, 0, toPlayer.z);
    const dist = Math.max(0.001, flatToPlayer.length());
    const dirToPlayer = flatToPlayer.clone().divideScalar(dist);
    const diffStory = !this.isFlying && Math.abs(activeTargetPos.y - this.position.y) > 1.65;
    const navDir = diffStory
      ? this._resolveVerticalStairDir(activeTargetPos, dirToPlayer)
      : dirToPlayer;

    const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
    this.root.rotation.y = targetYaw;

    const playerAimPos = activeTargetPos.clone().add(new THREE.Vector3(0, 1.25, 0));
    const anim = this._animState;

    // --- Archetype-specific AI & `src/models.js` Rig Animations ---
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      anim.moveSpeed = 1;
      anim.strafe = this.strafeSign;

      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeSign *= -1;
        this.strafeTimer = 1.5 + Math.random() * 1.4;
      }

      const strafeVec = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x).multiplyScalar(
        this.strafeSign
      );
      const radialPush = dist > 12.0 ? 0.75 : dist < 6.5 ? -0.65 : 0.0;
      const wishDir = strafeVec.addScaledVector(dirToPlayer, radialPush).normalize();

      this._steerAndMove(wishDir, this.speed * slowMult, dt);

      this.attackCooldown -= dt * rateMult;
      anim.telegraph = THREE.MathUtils.clamp((0.45 - this.attackCooldown) / 0.45, 0, 1);
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 1.65 + Math.random() * 0.55;
        anim.fireImpulse = 1;
        this.root.updateMatrixWorld(true);
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
        this.manager.spawnEnemyProjectile(
          muzzleWorld,
          playerAimPos,
          21.0 * this.projSpeedMult,
          this.damage,
          this.accentHex,
          0.14
        );
      }
    } else if (this.type === ENEMY_TYPES.AEGIS_ORB) {
      this.rig.root.position.y = 1.75 + Math.sin(elapsed * 3.6 + this.phase) * 0.14;
      anim.moveSpeed = 1;

      let nearestAlly = null;
      let nearestAllyDist = 17.5;
      for (const peer of this.manager.enemies) {
        if (
          peer === this ||
          peer.dead ||
          peer.type === ENEMY_TYPES.AEGIS_ORB ||
          peer.isBoss
        ) {
          continue;
        }
        const d = this.position.distanceTo(peer.position);
        if (d < nearestAllyDist) {
          nearestAllyDist = d;
          nearestAlly = peer;
        }
      }

      if (nearestAlly) {
        this._targetAltitudeHint = nearestAlly.position.y;
        this._activeTetherAllyId = nearestAlly.netId;
        nearestAlly.aegisProtectedTimer = 0.25;
        const orbCenter = this.getCenterWorldPos();
        const allyCenter = nearestAlly.getCenterWorldPos();
        const delta = new THREE.Vector3().subVectors(allyCenter, orbCenter);
        const len = Math.max(0.2, delta.length());
        this.aegisTetherMesh.visible = true;
        this.aegisTetherMesh.scale.set(1, 1, len);
        this.aegisTetherMesh.position.copy(orbCenter).addScaledVector(delta, 0.5);
        this.aegisTetherMesh.lookAt(allyCenter);
        this.aegisTetherMat.opacity = 0.62 + Math.sin(elapsed * 12) * 0.24;

        const toAlly = new THREE.Vector3(
          nearestAlly.position.x - this.position.x,
          0,
          nearestAlly.position.z - this.position.z
        );
        const allyFlatDist = Math.max(0.01, toAlly.length());
        toAlly.divideScalar(allyFlatDist);
        const orbitTangent = new THREE.Vector3(-toAlly.z, 0, toAlly.x).multiplyScalar(
          this.strafeSign
        );
        const pull = allyFlatDist > 5.2 ? 0.8 : allyFlatDist < 3.0 ? -0.6 : 0.0;
        const wish = orbitTangent.addScaledVector(toAlly, pull).normalize();
        this._steerAndMove(wish, this.speed * slowMult, dt);
      } else {
        this._activeTetherAllyId = null;
        this.aegisTetherMesh.visible = false;
        const strafeVec = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x).multiplyScalar(
          this.strafeSign
        );
        const radial = dist < 8.0 ? -0.65 : dist > 13.0 ? 0.55 : 0;
        this._steerAndMove(
          strafeVec.addScaledVector(dirToPlayer, radial).normalize(),
          this.speed * slowMult,
          dt
        );

        this.attackCooldown -= dt * rateMult;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.85;
          anim.fireImpulse = 1;
          this.root.updateMatrixWorld(true);
          const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
          this.manager.spawnEnemyProjectile(
            muzzleWorld,
            playerAimPos,
            20.0 * this.projSpeedMult,
            this.damage,
            '#38b6ff',
            0.15
          );
        }
      }
    } else if (this.type === ENEMY_TYPES.PHASE_BLINKER) {
      if (this.blinkAnimTimer > 0) {
        this.blinkAnimTimer = Math.max(0, this.blinkAnimTimer - dt);
      }
      anim.blink = this.blinkAnimTimer / 0.22;

      this.blinkCooldown -= dt * rateMult;
      if (this.blinkCooldown <= 0 && (dist > 3.5 || diffStory)) {
        this.blinkCooldown = 3.1 + Math.random() * 1.1;
        if (this._tryPhaseBlink(dirToPlayer)) {
          this.burstShotsRemaining = 3;
          this.burstShotTimer = 0.08;
        }
      }

      if (dist > 6.0 || diffStory) {
        anim.moveSpeed = 1;
        const flankSlide = new THREE.Vector3(-navDir.z, 0, navDir.x).multiplyScalar(
          diffStory ? 0 : this.strafeSign * 0.45
        );
        this._steerAndMove(
          navDir.clone().add(flankSlide).normalize(),
          this.speed * slowMult,
          dt
        );
      } else {
        anim.moveSpeed = 0;
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
      }

      anim.telegraph = this.burstShotsRemaining > 0 ? 0.85 : 0;
      if (this.burstShotsRemaining > 0) {
        this.burstShotTimer -= dt * rateMult;
        if (this.burstShotTimer <= 0) {
          this.burstShotsRemaining -= 1;
          this.burstShotTimer = 0.13;
          anim.fireImpulse = 1;
          this.root.updateMatrixWorld(true);
          const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
          this.manager.spawnEnemyProjectile(
            muzzleWorld,
            playerAimPos,
            24.5 * this.projSpeedMult,
            this.damage,
            '#00ff88',
            0.14
          );
        }
      } else {
        this.attackCooldown -= dt * rateMult;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 2.0 + Math.random() * 0.5;
          this.burstShotsRemaining = 3;
          this.burstShotTimer = 0.04;
        }
      }
    } else if (this.type === ENEMY_TYPES.SLAG_BOMBARDIER) {
      if (dist > 13.5 || diffStory) {
        this._steerAndMove(navDir, this.speed * slowMult, dt);
        anim.moveSpeed = 1;
      } else if (dist < 6.8) {
        this._steerAndMove(dirToPlayer.clone().negate(), this.speed * 0.75 * slowMult, dt);
        anim.moveSpeed = 0.8;
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
        anim.moveSpeed = 0.25;
      }

      this.attackCooldown -= dt * rateMult;
      anim.telegraph = THREE.MathUtils.clamp((0.7 - this.attackCooldown) / 0.7, 0, 1);
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.75 + Math.random() * 0.45;
        anim.fireImpulse = 1;
        this.root.updateMatrixWorld(true);
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);

        const pVel = activeTargetVel;
        const clampedPred = this.world.clampToSectorBounds(
          activeTargetPos.x + pVel.x * 0.62,
          activeTargetPos.z + pVel.z * 0.62,
          1.1
        );
        const predX = clampedPred.x;
        const predZ = clampedPred.z;
        let impactY = -3.5;
        for (const c of this.world.colliders) {
          if (
            c.max.y >= -4.0 &&
            c.max.y <= activeTargetPos.y + 1.4 &&
            predX >= c.min.x &&
            predX <= c.max.x &&
            predZ >= c.min.z &&
            predZ <= c.max.z
          ) {
            if (c.max.y > impactY) impactY = c.max.y;
          }
        }
        this.manager.spawnMortarShell(
          muzzleWorld,
          new THREE.Vector3(predX, impactY, predZ),
          this.damage,
          1.2
        );
      }
    } else if (this.type === ENEMY_TYPES.SHOCK_SPIDER) {
      if (this.spiderPulseCooldown > 0) {
        this.spiderPulseCooldown -= dt * rateMult;
      }

      if (this.spiderPulseTimer > 0) {
        this.spiderPulseTimer -= dt * rateMult;
        this._steerAndMove(navDir, this.speed * 0.45 * slowMult, dt);

        const chargePct = 1 - Math.max(0, this.spiderPulseTimer / 0.48);
        anim.moveSpeed = 0.45;
        anim.telegraph = chargePct;
        this.spiderPulseMesh.visible = true;
        this.spiderPulseMesh.scale.setScalar(0.35 + chargePct * 0.65);
        this.spiderPulseMat.opacity = 0.45 + chargePct * 0.45;

        if (this.spiderPulseTimer <= 0) {
          this.spiderPulseMesh.visible = false;
          this.spiderPulseCooldown = 1.95;
          anim.fireImpulse = 1;
          this.manager.audio.playLightning();
          this.manager.spawnShockwaveRing(
            this.position.clone(),
            this.damage,
            '#e100ff',
            3.9,
            15.5
          );
          const vDelta = Math.abs(activeTargetPos.y - this.position.y);
          if (dist <= 3.85 && vDelta < 1.8) {
            if (!targetActor || targetActor.isLocal) {
              if (combat && !combat.isDead) {
                combat.takePlayerDamage(this.damage, this.position);
              }
            } else if (this.manager.onRemotePlayerMeleeDamage) {
              this.manager.onRemotePlayerMeleeDamage(
                targetActor.peerId,
                this.damage,
                this.position
              );
            }
          }
        }
      } else {
        this.spiderPulseMesh.visible = false;
        anim.telegraph = 0;
        if (dist > 1.7 || diffStory) {
          anim.moveSpeed = 1.25;
          const zig = diffStory ? 0 : Math.sin(elapsed * 5.2 + this.phase) * 0.28;
          const side = new THREE.Vector3(-navDir.z, 0, navDir.x);
          this._steerAndMove(
            navDir.clone().addScaledVector(side, zig).normalize(),
            this.speed * slowMult,
            dt
          );
        } else {
          anim.moveSpeed = 0;
          this._updateGroundElevation(dt);
          this._resolveDepenetration();
        }

        const vDelta = Math.abs(activeTargetPos.y - this.position.y);
        if (dist <= 3.65 && vDelta < 1.9 && this.spiderPulseCooldown <= 0) {
          this.spiderPulseTimer = 0.48;
        }
      }
    } else if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      anim.moveSpeed = this.lungeTimer > 0 ? 1.6 : dist > 1.85 || diffStory ? 1 : 0;
      anim.telegraph =
        !diffStory && dist < 4.6
          ? THREE.MathUtils.clamp((0.6 - this.attackCooldown) / 0.6, 0, 1)
          : 0;

      if (this.lungeTimer > 0) {
        this.lungeTimer -= dt;
        this._steerAndMove(navDir, this.speed * 1.95 * slowMult, dt);
      } else if (dist > 1.85 || diffStory) {
        const zig = diffStory ? 0 : Math.sin(elapsed * 3.5 + this.phase) * 0.24;
        const side = new THREE.Vector3(-navDir.z, 0, navDir.x);
        const moveDir = navDir.clone().addScaledVector(side, zig).normalize();
        this._steerAndMove(moveDir, this.speed * slowMult, dt);
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
      }

      this.attackCooldown -= dt * rateMult;
      if (!diffStory && dist < 4.6 && dist > 2.0 && this.attackCooldown <= 0.35 && this.lungeTimer <= 0) {
        this.lungeTimer = 0.22;
      }

      const verticalDelta = Math.abs(activeTargetPos.y - this.position.y);
      if (dist <= 2.2 && verticalDelta < 1.8 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.05;
        anim.fireImpulse = 1;
        if (!targetActor || targetActor.isLocal) {
          if (combat && !combat.isDead) {
            combat.takePlayerDamage(this.damage, this.position);
          }
        } else if (this.manager.onRemotePlayerMeleeDamage) {
          this.manager.onRemotePlayerMeleeDamage(
            targetActor.peerId,
            this.damage,
            this.position
          );
        }
      }
    } else if (this.type === ENEMY_TYPES.LASER_TURRET) {
      this.root.updateMatrixWorld(true);
      const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
      anim.aimPitch = Math.atan2(playerAimPos.y - muzzleWorld.y, dist);
      anim.telegraph = this.telegraphTimer > 0 ? 1 - this.telegraphTimer / 0.92 : 0;

      if (this.telegraphTimer > 0) {
        this.telegraphTimer -= dt * rateMult;
        this.sightBeam.visible = true;
        const delta = new THREE.Vector3().subVectors(playerAimPos, muzzleWorld);
        const len = Math.max(0.2, delta.length());
        this.sightBeam.scale.set(1, 1, len);
        this.sightBeam.position.copy(muzzleWorld).addScaledVector(delta, 0.5);
        this.sightBeam.lookAt(playerAimPos);
        this.sightMat.opacity =
          this.telegraphTimer < 0.25
            ? Math.sin(elapsed * 55) > 0
              ? 0.95
              : 0.2
            : 0.65;

        if (this.telegraphTimer <= 0) {
          this.sightBeam.visible = false;
          anim.fireImpulse = 1;
          this.attackCooldown = 2.35 + Math.random() * 0.55;
          this.manager.spawnEnemyProjectile(
            muzzleWorld,
            playerAimPos,
            42.0 * this.projSpeedMult,
            this.damage,
            '#ff3b3b',
            0.16
          );
        }
      } else {
        this.sightBeam.visible = false;
        this.attackCooldown -= dt * rateMult;
        if (this.attackCooldown <= 0 && dist < 38) {
          this.telegraphTimer = 0.92;
        }
      }
    } else if (this.type === ENEMY_TYPES.HEAVY_GOLEM) {
      if (dist > 5.5 || diffStory) {
        this._steerAndMove(navDir, this.speed * slowMult, dt);
        anim.moveSpeed = 1;
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
        anim.moveSpeed = 0;
      }

      this.attackCooldown -= dt * rateMult;
      anim.telegraph = THREE.MathUtils.clamp((0.6 - this.attackCooldown) / 0.6, 0, 1);
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.2;
        anim.fireImpulse = 1;
        this.root.updateMatrixWorld(true);
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
        for (const angleOffset of [-0.14, 0, 0.14]) {
          const target = playerAimPos.clone();
          const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);
          target.addScaledVector(side, angleOffset * dist * 0.65);
          this.manager.spawnEnemyProjectile(
            muzzleWorld,
            target,
            18.5 * this.projSpeedMult,
            this.damage,
            '#ffb800',
            0.22
          );
        }
      }
    } else if (this.type === ENEMY_TYPES.SECTOR_BOSS) {
      for (const pylon of this.pylons) {
        if (!pylon.dead) {
          pylon.updateOrbit(dt, elapsed);
        }
      }
      if (this.shieldDomeMesh && this.shieldDomeMesh.visible) {
        this.shieldWireMesh.rotation.y += dt * 0.65;
        this.shieldWireMesh.rotation.x = Math.sin(elapsed * 1.3) * 0.15;
        this.shieldDomeMat.opacity = THREE.MathUtils.lerp(
          this.shieldDomeMat.opacity,
          0.14,
          Math.min(1, dt * 8)
        );
      }

      if (this.slamTelegraphTimer > 0) {
        this.slamTelegraphTimer -= dt * slowMult;
        this._updateGroundElevation(dt);
        this._resolveDepenetration();

        const progress = 1 - Math.max(0, this.slamTelegraphTimer / 1.15);
        anim.telegraph = progress;
        anim.moveSpeed = 0;

        this.slamTelegraphMesh.visible = true;
        this.slamTelegraphMesh.scale.setScalar(0.55 + progress * 0.75);
        this.slamTelegraphMat.opacity =
          progress > 0.72 ? (Math.sin(elapsed * 48) > 0 ? 0.88 : 0.25) : 0.45 + progress * 0.3;

        if (this.slamTelegraphTimer <= 0) {
          this.slamTelegraphMesh.visible = false;
          anim.telegraph = 0;
          anim.slamImpulse = true;
          this.slamCooldown = 6.0;
          this.manager.audio.playBossSlam();
          this.manager.spawnShockwaveRing(
            this.position.clone(),
            Math.round(this.damage * 1.25),
            '#ff3d57'
          );
        }
      } else {
        this.slamTelegraphMesh.visible = false;
        anim.telegraph = 0;

        if (dist > 6.8) {
          this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
          anim.moveSpeed = 1;
        } else {
          this._updateGroundElevation(dt);
          this._resolveDepenetration();
          anim.moveSpeed = 0;
        }

        this.slamCooldown -= dt * slowMult;
        if (this.slamCooldown <= 0 && dist < 19.0) {
          this.slamTelegraphTimer = 1.15;
        }

        this.attackCooldown -= dt * slowMult;
        if (this.attackCooldown <= 0 && this.slamTelegraphTimer <= 0) {
          this.attackCooldown = this.isShielded() ? 2.3 : 1.8;
          anim.fireImpulse = 1;
          this.root.updateMatrixWorld(true);
          const muzL = this.muzzleOffsetL.clone().applyMatrix4(this.root.matrixWorld);
          const muzR = this.muzzleOffsetR.clone().applyMatrix4(this.root.matrixWorld);
          const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);

          const fanAngles = [-0.26, -0.13, 0, 0.13, 0.26];
          fanAngles.forEach((ang, idx) => {
            const origin = idx % 2 === 0 ? muzL : muzR;
            const target = playerAimPos
              .clone()
              .addScaledVector(side, ang * Math.max(6.0, dist * 0.72));
            this.manager.spawnEnemyProjectile(
              origin,
              target,
              19.5 * this.projSpeedMult,
              this.damage,
              this.accentHex,
              0.26
            );
          });
        }
      }
    }

    anim.time = elapsed;
    anim.slowMult = slowMult;
    anim.hitJolt = this.hitJolt;
    animateRig(this.rig, anim, dt);
    anim.fireImpulse = 0;
    anim.slamImpulse = false;

    this.root.position.copy(this.position);
  }

  /**
   * Smoothly interpolates and animates a Client Replica enemy driven by Host `ENEMY_SYNC`.
   */
  updateReplica(dt, elapsed) {
    if (this.dead) return;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        for (const item of this.flashable) {
          item.mesh.material = item.origMat;
        }
      }
    }
    if (this.hitJolt > 0) {
      this.hitJolt = Math.max(0, this.hitJolt - dt * 1.4);
    }

    const prevPos = this.position.clone();
    const snapDistSq = this.position.distanceToSquared(this._netTargetPos);
    if (snapDistSq > 36) {
      this.position.copy(this._netTargetPos);
    } else {
      this.position.lerp(this._netTargetPos, Math.min(1, dt * 15));
    }

    let dyaw = this._netTargetYaw - this.root.rotation.y;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.root.rotation.y += dyaw * Math.min(1, dt * 15);
    this.root.position.copy(this.position);

    if (this.warpInTimer > 0) {
      this.warpInTimer = Math.max(0, this.warpInTimer - dt);
      const t = 1 - this.warpInTimer / DIFFICULTY_SCALING.warpInDuration;
      const sx = THREE.MathUtils.lerp(0.18, 1.0, t);
      const sy = THREE.MathUtils.lerp(1.32, 1.0, t);
      this.bodyGroup.scale.set(sx, sy, sx);
    } else if (this.bodyGroup.scale.x !== 1) {
      this.bodyGroup.scale.set(1, 1, 1);
    }

    const nowProtected = this.aegisProtectedTimer > 0;
    if (this.aegisWardRing) {
      this.aegisWardRing.visible = nowProtected;
      if (nowProtected) this.aegisWardRing.rotation.z += dt * 2.2;
    }
    if (nowProtected !== this._wasAegisProtected) {
      this._wasAegisProtected = nowProtected;
      if (!this.isBoss) {
        if (nowProtected) this.hudSprite.visible = true;
        this._redrawHpBar();
      }
    }

    if (this.affixAuraRing) {
      this.affixAuraRing.rotation.z += dt * 1.5;
      this.affixAuraMat.opacity = 0.52 + Math.sin(elapsed * 5.0 + this.phase) * 0.22;
    }
    if (this.affixShieldShell && this.affixShieldShell.visible) {
      this.affixShieldShell.rotation.y += dt * 1.1;
    }

    if (this.type === ENEMY_TYPES.AEGIS_ORB && this.aegisTetherMesh) {
      this.rig.root.position.y = 1.75 + Math.sin(elapsed * 3.6 + this.phase) * 0.14;
      const ally = this._netTetherTargetId
        ? this.manager.enemies.find((e) => e.netId === this._netTetherTargetId && !e.dead)
        : null;
      if (ally) {
        const orbCenter = this.getCenterWorldPos();
        const allyCenter = ally.getCenterWorldPos();
        const delta = new THREE.Vector3().subVectors(allyCenter, orbCenter);
        const len = Math.max(0.2, delta.length());
        this.aegisTetherMesh.visible = true;
        this.aegisTetherMesh.scale.set(1, 1, len);
        this.aegisTetherMesh.position.copy(orbCenter).addScaledVector(delta, 0.5);
        this.aegisTetherMesh.lookAt(allyCenter);
        this.aegisTetherMat.opacity = 0.62 + Math.sin(elapsed * 12) * 0.24;
      } else {
        this.aegisTetherMesh.visible = false;
      }
    }

    if (this.isBoss) {
      for (const pylon of this.pylons) {
        if (!pylon.dead) pylon.updateOrbit(dt, elapsed);
      }
      if (this.shieldDomeMesh) {
        const shielded = this.isShielded();
        this.shieldDomeMesh.visible = shielded;
        this.shieldWireMesh.visible = shielded;
        if (shielded) {
          this.shieldWireMesh.rotation.y += dt * 0.65;
          this.shieldWireMesh.rotation.x = Math.sin(elapsed * 1.3) * 0.15;
        }
      }
      if (this.slamTelegraphMesh) {
        if (this.slamTelegraphTimer > 0) {
          const progress = 1 - Math.max(0, Math.min(1, this.slamTelegraphTimer / 1.15));
          this.slamTelegraphMesh.visible = true;
          this.slamTelegraphMesh.scale.setScalar(0.55 + progress * 0.75);
          this.slamTelegraphMat.opacity = 0.5 + progress * 0.35;
        } else {
          this.slamTelegraphMesh.visible = false;
        }
      }
    }

    const movedSpeed = prevPos.distanceTo(this.position) / Math.max(0.001, dt);
    const anim = this._animState;
    anim.time = elapsed;
    anim.moveSpeed = movedSpeed > 0.35 ? 1 : 0;
    anim.slowMult = this.cryoTimer > 0 ? 0.55 : 1.0;
    anim.hitJolt = this.hitJolt;
    animateRig(this.rig, anim, dt);
  }

  dispose() {
    disposeRig(this.rig);
    if (this.pylons && this.pylons.length > 0) {
      for (const p of this.pylons) {
        if (!p.dead) {
          p.dead = true;
          p.dispose();
        }
      }
      this.pylons.length = 0;
    }

    if (this.sightBeam) {
      this.manager.enemyGroup.remove(this.sightBeam);
    }
    if (this.aegisTetherMesh) {
      this.manager.enemyGroup.remove(this.aegisTetherMesh);
    }
    this.manager.enemyGroup.remove(this.root);

    for (const hm of this.hitMeshes) {
      const idx = this.world.targetMeshes.indexOf(hm);
      if (idx !== -1) this.world.targetMeshes.splice(idx, 1);
    }

    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

const BOSS_COURT_ANCHORS = [
  new THREE.Vector3(0.0, 0, -1.5),
  new THREE.Vector3(0.0, 0, 1.5),
  new THREE.Vector3(-3.2, 0, -2.5),
  new THREE.Vector3(3.2, 0, -2.5),
];

export class EnemyManager {
  constructor(world, audio, onEnemyKilledCallback = null, onBossEventCallback = null) {
    this.world = world;
    this.audio = audio;
    this.onEnemyKilledCallback = onEnemyKilledCallback;
    this.onBossEventCallback = onBossEventCallback;

    // Phase 5 Co-op Multiplayer hooks
    this._netSeq = 0;
    this.isClientReplica = false;
    this._suppressFxBroadcast = false;
    this._remotePendingWave2Count = 0;
    this._recentlyKilledIds = new Set();
    this.getTargetPlayersCallback = null;
    this.onAttackFxBroadcast = null;
    this.onAuthoritativeKillBroadcast = null;
    this.onRemotePlayerMeleeDamage = null;

    // Rift Launch difficulty tier (STANDARD / OVERCLOCKED / ABYSSAL)
    this.difficulty = getDifficultyTier('STANDARD');

    this.enemyGroup = new THREE.Group();
    this.world.scene.add(this.enemyGroup);

    this.enemies = [];
    this.projectiles = [];
    this.mortarShells = [];
    this.volatileBombs = [];
    this.warpBeams = [];
    this.shockwaves = [];
    this.shatterCubes = [];

    this._pendingWave2Specs = [];
    this._pendingRoomEncounters = [];
    this._waveContext = {
      depth: 1,
      biomeAccent: '#1e78ff',
      biomeKey: 'DATA_VAULT',
      playerCount: 1,
      squadHpMult: 1,
    };
    this._currentWave = 1;
    this._totalWaves = 1;
    this._currentChamber = 1;
    this._totalChambers = 1;

    this._sharedCubeGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    this._sharedProjGeom = new THREE.BoxGeometry(1, 1, 1);
  }

  _selectNearestTargetPlayer(fromPos, fallbackCombat) {
    if (typeof this.getTargetPlayersCallback === 'function') {
      const candidates = this.getTargetPlayersCallback();
      if (Array.isArray(candidates) && candidates.length > 0) {
        let bestActive = null;
        let bestActiveDistSq = Infinity;
        let bestAny = null;
        let bestAnyDistSq = Infinity;

        for (const c of candidates) {
          if (!c || !c.position || c.isDead) continue;
          const dSq = fromPos.distanceToSquared(c.position);
          if (dSq < bestAnyDistSq) {
            bestAnyDistSq = dSq;
            bestAny = c;
          }
          if (!c.isDowned && dSq < bestActiveDistSq) {
            bestActiveDistSq = dSq;
            bestActive = c;
          }
        }
        if (bestActive || bestAny) return bestActive || bestAny;
      }
    }
    if (!fallbackCombat) return null;
    return {
      peerId: 'LOCAL',
      isLocal: true,
      position: fallbackCombat.position,
      velocity: fallbackCombat.velocity,
      isDowned: Boolean(fallbackCombat.isDowned),
      isDead: Boolean(fallbackCombat.isDead),
    };
  }

  clearAll() {
    for (const e of this.enemies) {
      e.dispose();
    }
    this.enemies.length = 0;
    this._pendingWave2Specs.length = 0;
    this._pendingRoomEncounters.length = 0;
    this._remotePendingWave2Count = 0;
    this._recentlyKilledIds.clear();
    this._netSeq = 0;
    this._currentWave = 1;
    this._totalWaves = 1;
    this._currentChamber = 1;
    this._totalChambers = 1;

    for (const p of this.projectiles) {
      this.enemyGroup.remove(p.mesh);
      p.mat.dispose();
    }
    this.projectiles.length = 0;

    for (const ms of this.mortarShells) {
      this.enemyGroup.remove(ms.shellMesh);
      this.enemyGroup.remove(ms.ringGroup);
      ms.geoms.forEach((g) => g.dispose());
      ms.mats.forEach((m) => m.dispose());
    }
    this.mortarShells.length = 0;

    for (const vb of this.volatileBombs) {
      this.enemyGroup.remove(vb.group);
      vb.geoms.forEach((g) => g.dispose());
      vb.mats.forEach((m) => m.dispose());
    }
    this.volatileBombs.length = 0;

    for (const wb of this.warpBeams) {
      this.enemyGroup.remove(wb.group);
      wb.geoms.forEach((g) => g.dispose());
      wb.mats.forEach((m) => m.dispose());
    }
    this.warpBeams.length = 0;

    for (const sw of this.shockwaves) {
      this.enemyGroup.remove(sw.mesh);
      sw.geom.dispose();
      sw.mat.dispose();
    }
    this.shockwaves.length = 0;

    for (const c of this.shatterCubes) {
      this.enemyGroup.remove(c.mesh);
      c.mat.dispose();
    }
    this.shatterCubes.length = 0;
  }

  applyOverclockModifiers() {
    for (const e of this.enemies) {
      if (!e.dead) {
        e.applyOverclock();
      }
    }
  }

  getActiveBoss() {
    for (const e of this.enemies) {
      if (e.isBoss && !e.dead) {
        return {
          netId: e.netId,
          name: e.name,
          subtitle: e.bossSubtitle,
          hp: e.hp,
          maxHp: e.maxHp,
          activePylons: e.getActivePylonCount(),
          totalPylons: e.totalPylons,
          isShielded: e.isShielded(),
          accentHex: e.accentHex,
        };
      }
    }
    return null;
  }

  _getQueuedEnemyCount() {
    let queued = this._pendingWave2Specs.length;
    for (let i = 0; i < this._pendingRoomEncounters.length; i++) {
      queued += this._pendingRoomEncounters[i].specs.length;
    }
    return queued;
  }

  getWaveStatus() {
    return {
      currentWave: this._currentWave,
      totalWaves: this._totalWaves,
      currentChamber: this._currentChamber,
      totalChambers: this._totalChambers,
      pendingWave2Count: this.isClientReplica
        ? this._remotePendingWave2Count
        : this._getQueuedEnemyCount(),
    };
  }

  getAliveCount() {
    return (
      this.enemies.length +
      (this.isClientReplica ? this._remotePendingWave2Count : this._getQueuedEnemyCount())
    );
  }

  _isSpawnPositionValid(
    pos,
    type,
    placedList,
    playerPos,
    minClearance = DIFFICULTY_SCALING.minPlayerSpawnClearance
  ) {
    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const isFlying = Boolean(base.isFlying);
    const pad = base.radius + 0.36;

    if (!this.world.isPointInsideSector(pos.x, pos.z, pad)) {
      return false;
    }

    const flatPlayerDist = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);
    if (flatPlayerDist < minClearance) {
      return false;
    }

    const minY = isFlying ? pos.y + 1.32 : pos.y + 0.08;
    const maxY = isFlying ? pos.y + 2.6 : pos.y + base.height + 0.1;

    const testBox = new THREE.Box3(
      new THREE.Vector3(pos.x - pad, minY, pos.z - pad),
      new THREE.Vector3(pos.x + pad, maxY, pos.z + pad)
    );

    for (const col of this.world.colliders) {
      if (col.max.y > minY && col.min.y < maxY && testBox.intersectsBox(col)) {
        return false;
      }
    }

    if (!isFlying) {
      let hasSupport = false;
      const footCheck = Math.min(0.55, base.radius * 0.65);
      for (const col of this.world.colliders) {
        if (
          Math.abs(col.max.y - pos.y) <= 0.11 &&
          pos.x - footCheck >= col.min.x &&
          pos.x + footCheck <= col.max.x &&
          pos.z - footCheck >= col.min.z &&
          pos.z + footCheck <= col.max.z
        ) {
          hasSupport = true;
          break;
        }
      }
      if (!hasSupport) return false;
    }

    if (!isFlying && this.world.hazardZones) {
      for (const hz of this.world.hazardZones) {
        if (testBox.intersectsBox(hz.box)) {
          return false;
        }
      }
    }

    for (const other of placedList) {
      const minSep = base.radius + other.radius + 0.8;
      const dx = pos.x - other.pos.x;
      const dz = pos.z - other.pos.z;
      if (dx * dx + dz * dz < minSep * minSep && Math.abs(pos.y - other.pos.y) < 1.1) {
        return false;
      }
    }

    return true;
  }

  _pickDynamicSpawnNode(type, placedList, playerPos, options = {}) {
    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const minClearance = options.minClearance ?? DIFFICULTY_SCALING.minPlayerSpawnClearance;
    const preferFlanks = Boolean(options.preferFlanks);
    const preferredSide = options.preferredSide || null;
    const targetRoom = options.room || null;

    const sourceNodes =
      targetRoom && Array.isArray(targetRoom.spawnNodes) && targetRoom.spawnNodes.length > 0
        ? targetRoom.spawnNodes
        : this.world.spawnNodes && this.world.spawnNodes.length > 0
        ? this.world.spawnNodes
        : [];
    const rawNodes = [...sourceNodes];
    shuffleInPlace(rawNodes);

    rawNodes.sort((a, b) => {
      const score = (n) => {
        let s = Math.random() * 0.4;
        if (preferFlanks) {
          if (n.zone === 'FLANK' || n.zone === 'LEDGE') s += 2.0;
          if (preferredSide && n.side === preferredSide) s += 2.5;
        } else if (type === ENEMY_TYPES.LASER_TURRET || type === ENEMY_TYPES.SLAG_BOMBARDIER) {
          if (n.zone === 'LEDGE') s += 2.2;
        } else if (type === ENEMY_TYPES.HEAVY_GOLEM) {
          if (n.zone === 'GROUND') s += 1.8;
        } else if (type === ENEMY_TYPES.SHOCK_SPIDER || type === ENEMY_TYPES.PHASE_BLINKER) {
          if (n.zone === 'FLANK' || n.zone === 'LEDGE') s += 1.2;
        }
        return s;
      };
      return score(b) - score(a);
    });

    const roomCenterX = targetRoom ? targetRoom.x : 0;
    const roomBaseY = targetRoom ? targetRoom.y : 0;
    const roomCenterZ = targetRoom ? targetRoom.z : 0;
    const sampleSpanX = targetRoom ? Math.max(24, targetRoom.w - 14) : 36;
    const sampleSpanZ = targetRoom ? Math.max(22, targetRoom.d - 14) : 32;

    for (const clearance of [minClearance, 7.2, 4.8]) {
      for (const node of rawNodes) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const j = attempt === 0 ? 0 : 0.7;
          const cand = new THREE.Vector3(
            node.pos.x + (Math.random() - 0.5) * 2 * j,
            node.pos.y,
            node.pos.z + (Math.random() - 0.5) * 2 * j
          );
          if (this._isSpawnPositionValid(cand, type, placedList, playerPos, clearance)) {
            placedList.push({ pos: cand.clone(), radius: base.radius });
            return cand;
          }
        }
      }

      for (let sample = 0; sample < 56; sample++) {
        const cand = new THREE.Vector3(
          roomCenterX + (Math.random() - 0.5) * sampleSpanX,
          roomBaseY,
          roomCenterZ + (Math.random() - 0.5) * sampleSpanZ
        );
        if (this._isSpawnPositionValid(cand, type, placedList, playerPos, clearance)) {
          placedList.push({ pos: cand.clone(), radius: base.radius });
          return cand;
        }
      }
    }

    const fx = roomCenterX + (playerPos.x >= roomCenterX ? -12.5 : 12.5);
    const fz = roomCenterZ - 6.0;
    const fallback = new THREE.Vector3(fx, roomBaseY, fz);
    placedList.push({ pos: fallback.clone(), radius: base.radius });
    return fallback;
  }

  _rollBiomeEnemyType(biomeKey) {
    const table = BIOME_SPAWN_TABLES[biomeKey] || BIOME_SPAWN_TABLES.DATA_VAULT;
    let totalWeight = 0;
    for (const entry of table) totalWeight += entry.weight;
    let roll = Math.random() * totalWeight;
    for (const entry of table) {
      roll -= entry.weight;
      if (roll <= 0) return entry.type;
    }
    return table[0].type;
  }

  setDifficultyTier(tierId = 'STANDARD') {
    this.difficulty = getDifficultyTier(tierId);
    return this.difficulty;
  }

  _getEliteAffixStartDepth() {
    return Math.min(DIFFICULTY_SCALING.eliteAffixStartDepth, this.difficulty.eliteAffixStartDepth);
  }

  _rollEliteAffixForDepth(depth, forcedAffix = null) {
    if (forcedAffix && ELITE_AFFIXES[forcedAffix]) {
      return forcedAffix;
    }
    if (depth < this._getEliteAffixStartDepth()) return null;
    const chance =
      Math.min(0.4, 0.25 + Math.max(0, depth - 4) * 0.025) + this.difficulty.eliteAffixChanceBonus;
    if (Math.random() < chance) {
      return ELITE_AFFIX_IDS[Math.floor(Math.random() * ELITE_AFFIX_IDS.length)];
    }
    return null;
  }

  spawnWarpInBeam(pos, colorHex = '#00f2ff', height = 4.6) {
    const group = new THREE.Group();
    group.position.copy(pos);
    this.enemyGroup.add(group);

    const col = new THREE.Color(colorHex);
    const cylGeom = new THREE.CylinderGeometry(0.22, 0.78, height, 24, 1, true);
    const cylMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: col },
        uOpacity: { value: 0.48 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(clamp(abs(dot(N, V)), 0.0, 1.0), 2.2);
          float vFade = smoothstep(1.0, 0.12, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
          float a = uOpacity * fresnel * vFade;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cyl = new THREE.Mesh(cylGeom, cylMat);
    cyl.position.y = height * 0.5;
    group.add(cyl);

    const ringGeom = new THREE.RingGeometry(0.45, 0.92, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.07;
    group.add(ring);

    this.warpBeams.push({
      group,
      cyl,
      ring,
      geoms: [cylGeom, ringGeom],
      mats: [cylMat, ringMat],
      life: DIFFICULTY_SCALING.warpInDuration,
      maxLife: DIFFICULTY_SCALING.warpInDuration,
    });
  }

  _instantiateEnemy(spec, pos) {
    const enemy = new VoxelEnemy(
      this,
      spec.type,
      this._waveContext.depth,
      pos,
      this._waveContext.biomeAccent,
      spec.affixId,
      {
        netId: spec.netId || undefined,
        squadHpMult: this._waveContext.squadHpMult || 1,
      }
    );
    if (this.world.isOverclockActive) {
      enemy.applyOverclock();
    }
    this.enemies.push(enemy);
    const beamHex = enemy.affix ? enemy.affix.color : enemy.accentHex;
    this.spawnWarpInBeam(pos, beamHex, Math.max(3.8, enemy.height + 1.8));
    return enemy;
  }

  spawnWaveForDepth(
    depth,
    biomeAccent = '#1e78ff',
    playerSpawnPos = new THREE.Vector3(0, 0, 15.5),
    biomeKeyOverride = null,
    playerCount = 1
  ) {
    this.clearAll();
    const biomeKey = biomeKeyOverride || this.world.currentBiomeKey || 'DATA_VAULT';
    const squadMult = getSquadScalingMultiplier(playerCount);
    this._waveContext = {
      depth,
      biomeAccent,
      biomeKey,
      playerCount: Math.max(1, Math.floor(playerCount || 1)),
      squadHpMult: 1,
    };
    const placedList = [];
    const rooms =
      Array.isArray(this.world.rooms) && this.world.rooms.length > 0 ? this.world.rooms : [];
    this._totalChambers = Math.max(1, rooms.length);
    this._currentChamber = 1;

    if (depth % 5 === 0) {
      const bossCenter = this.world.bossArenaCenter || new THREE.Vector3(0, 0, 0);
      let bossPos = new THREE.Vector3(bossCenter.x, bossCenter.y, bossCenter.z - 1.5);
      for (const relAnchor of BOSS_COURT_ANCHORS) {
        const worldAnchor = new THREE.Vector3(
          bossCenter.x + relAnchor.x,
          bossCenter.y + relAnchor.y,
          bossCenter.z + relAnchor.z
        );
        if (
          this._isSpawnPositionValid(
            worldAnchor,
            ENEMY_TYPES.SECTOR_BOSS,
            placedList,
            playerSpawnPos,
            9.0
          )
        ) {
          bossPos = worldAnchor;
          break;
        }
      }
      const boss = new VoxelEnemy(
        this,
        ENEMY_TYPES.SECTOR_BOSS,
        depth,
        bossPos,
        biomeAccent,
        null,
        { squadHpMult: squadMult }
      );
      this.enemies.push(boss);
      this.spawnWarpInBeam(bossPos, boss.accentHex, 6.5);

      // Spawn a light 2-3 scout vanguard in the entry Breach Vestibule (Room 0) if multi-room Boss Sector
      if (rooms.length >= 2) {
        const vestCount = Math.min(4, Math.max(2, Math.round(2 * Math.sqrt(squadMult))));
        for (let v = 0; v < vestCount; v++) {
          const vType = this._rollBiomeEnemyType(biomeKey);
          const safeType = vType === ENEMY_TYPES.AEGIS_ORB ? ENEMY_TYPES.HOVER_DRONE : vType;
          const vPos = this._pickDynamicSpawnNode(safeType, placedList, playerSpawnPos, {
            room: rooms[0],
          });
          this._instantiateEnemy({ type: safeType, affixId: null }, vPos);
        }
      }
      return this.getAliveCount();
    }

    const urlAffix =
      typeof window !== 'undefined'
        ? (new URLSearchParams(window.location.search).get('affix') || '').toUpperCase()
        : '';
    const forcedAffix = ELITE_AFFIXES[urlAffix] ? urlAffix : null;

    const specs = [];
    const roomScaleFactor = 1 + 0.36 * Math.max(0, this._totalChambers - 1);
    const soloEliteCount = Math.max(1, (depth >= 7 ? 2 : 1) + Math.floor((this._totalChambers - 1) * 0.5));
    const eliteCount = Math.min(5, Math.max(1, Math.round(soloEliteCount * Math.sqrt(squadMult))));
    for (let e = 0; e < eliteCount; e++) {
      specs.push({
        type: ENEMY_TYPES.HEAVY_GOLEM,
        affixId: this._rollEliteAffixForDepth(depth, forcedAffix),
      });
    }

    const soloBaseSlots = Math.min(18, Math.round((5 + Math.floor(depth * 0.95)) * roomScaleFactor));
    const rawScaledSlots = Math.round(soloBaseSlots * squadMult);
    const baseSlots = Math.min(28, rawScaledSlots);
    this._waveContext.squadHpMult =
      rawScaledSlots > 28 ? rawScaledSlots / 28 : 1 + 0.15 * Math.max(0, playerCount - 1);

    for (let i = 0; i < baseSlots; i++) {
      const rolledType = this._rollBiomeEnemyType(biomeKey);
      specs.push({
        type: rolledType,
        affixId: this._rollEliteAffixForDepth(depth, i === 0 ? forcedAffix : null),
      });
      if (rolledType === ENEMY_TYPES.SHOCK_SPIDER && specs.length < 30) {
        specs.push({
          type: ENEMY_TYPES.SHOCK_SPIDER,
          affixId: this._rollEliteAffixForDepth(depth, null),
        });
      }
    }

    if (depth >= this._getEliteAffixStartDepth()) {
      const minAffixed = Math.max(2, Math.ceil(specs.length * this.difficulty.minAffixedRatio));
      let currentAffixed = specs.filter((s) => Boolean(s.affixId)).length;
      const indices = shuffleInPlace(specs.map((_, idx) => idx));
      for (const idx of indices) {
        if (currentAffixed >= minAffixed) break;
        if (!specs[idx].affixId) {
          specs[idx].affixId =
            forcedAffix ||
            ELITE_AFFIX_IDS[Math.floor(Math.random() * ELITE_AFFIX_IDS.length)];
          currentAffixed += 1;
        }
      }
    }

    const ensureOrbHasAlly = (waveArr) => {
      if (
        waveArr.length > 0 &&
        waveArr.every((s) => s.type === ENEMY_TYPES.AEGIS_ORB)
      ) {
        waveArr[waveArr.length - 1].type = ENEMY_TYPES.HOVER_DRONE;
      }
    };

    // Multi-Room Encounter Distribution across Chambers 0 .. K-1
    if (rooms.length >= 2) {
      const buckets = rooms.map(() => []);
      // Put primary Heavy Golem Elite(s) in the final chamber first, then spread backward
      const elites = specs.filter((s) => s.type === ENEMY_TYPES.HEAVY_GOLEM);
      const grunts = shuffleInPlace(specs.filter((s) => s.type !== ENEMY_TYPES.HEAVY_GOLEM));

      elites.forEach((el, idx) => {
        const targetIdx = rooms.length - 1 - (idx % rooms.length);
        buckets[targetIdx].push(el);
      });
      grunts.forEach((gr, idx) => {
        buckets[idx % rooms.length].push(gr);
      });

      buckets.forEach((b) => ensureOrbHasAlly(b));

      // Spawn Chamber 0 immediately on delve entry
      const room0Specs = buckets[0];
      for (const spec of room0Specs) {
        const pos = this._pickDynamicSpawnNode(spec.type, placedList, playerSpawnPos, {
          room: rooms[0],
        });
        this._instantiateEnemy(spec, pos);
      }

      // Queue Chambers 1 .. K-1 to trigger dynamically as players breach each chamber threshold!
      for (let rIdx = 1; rIdx < rooms.length; rIdx++) {
        if (buckets[rIdx].length === 0) continue;
        this._pendingRoomEncounters.push({
          roomIndex: rIdx,
          room: rooms[rIdx],
          specs: buckets[rIdx],
        });
      }

      this._totalWaves = rooms.length;
      this._currentWave = 1;
      return this.getAliveCount();
    }

    if (depth >= DIFFICULTY_SCALING.staggeredWaveStartDepth && specs.length >= 6) {
      this._totalWaves = 2;
      this._currentWave = 1;
      const wave1Count = Math.max(4, Math.ceil(specs.length * 0.58));
      const wave1Specs = specs.slice(0, wave1Count);
      const wave2Specs = specs.slice(wave1Count);
      ensureOrbHasAlly(wave1Specs);
      ensureOrbHasAlly(wave2Specs);

      for (const spec of wave1Specs) {
        const pos = this._pickDynamicSpawnNode(spec.type, placedList, playerSpawnPos);
        this._instantiateEnemy(spec, pos);
      }
      this._pendingWave2Specs = wave2Specs;
    } else {
      this._totalWaves = 1;
      this._currentWave = 1;
      ensureOrbHasAlly(specs);
      for (const spec of specs) {
        const pos = this._pickDynamicSpawnNode(spec.type, placedList, playerSpawnPos);
        this._instantiateEnemy(spec, pos);
      }
    }

    return this.getAliveCount();
  }

  /**
   * Dynamically triggers queued encounters in connected Chambers 1..K-1 when any living
   * squadmate enters a chamber's corridor/threshold `triggerBox` (or clears the active chamber
   * and pushes forward).
   */
  _checkMultiRoomBreachTriggers(fallbackPlayerPos) {
    if (this._pendingRoomEncounters.length === 0) return;

    const playerPositions = [];
    if (typeof this.getTargetPlayersCallback === 'function') {
      const squad = this.getTargetPlayersCallback();
      if (Array.isArray(squad)) {
        for (const p of squad) {
          if (p && p.position && !p.isDead) {
            playerPositions.push(p.position);
          }
        }
      }
    }
    if (playerPositions.length === 0 && fallbackPlayerPos) {
      playerPositions.push(fallbackPlayerPos);
    }

    for (let i = 0; i < this._pendingRoomEncounters.length; i++) {
      const enc = this._pendingRoomEncounters[i];
      const rm = enc.room;
      let breached = false;

      for (const pPos of playerPositions) {
        if (rm.triggerBox && rm.triggerBox.containsPoint(pPos)) {
          breached = true;
          break;
        }
        // Also pre-trigger next sequential chamber if active chamber is cleared and player approaches corridor
        if (
          i === 0 &&
          this.enemies.length === 0 &&
          rm.bounds &&
          pPos.z <= rm.bounds.max.z + 20.0
        ) {
          breached = true;
          break;
        }
      }

      if (!breached) continue;

      this._pendingRoomEncounters.splice(i, 1);
      i -= 1;

      this._currentChamber = Math.max(this._currentChamber, enc.roomIndex + 1);
      this._currentWave = this._currentChamber;

      const placedList = this.enemies.map((e) => ({
        pos: e.position.clone(),
        radius: e.radius,
      }));
      const anchorPlayer = playerPositions[0] || fallbackPlayerPos;

      for (const spec of enc.specs) {
        const pos = this._pickDynamicSpawnNode(spec.type, placedList, anchorPlayer, {
          room: rm,
          minClearance: 7.5,
        });
        this._instantiateEnemy(spec, pos);
      }

      if (this.audio && typeof this.audio.playWaveWarp === 'function') {
        this.audio.playWaveWarp();
      }
      if (this.onBossEventCallback) {
        this.onBossEventCallback(
          `CHAMBER ${enc.roomIndex + 1}/${this._totalChambers} BREACHED // ${enc.specs.length} HOSTILES WARPING IN!`
        );
      }
    }
  }

  _triggerStaggeredWave2IfReady(playerPos) {
    if (this._pendingWave2Specs.length === 0 || this.enemies.length > 2) {
      return;
    }

    const wave2 = this._pendingWave2Specs.splice(0, this._pendingWave2Specs.length);
    this._currentWave = 2;

    const placedList = this.enemies.map((e) => ({
      pos: e.position.clone(),
      radius: e.radius,
    }));

    const primaryOppositeSide =
      playerPos.x > 2.2 ? 'LEFT' : playerPos.x < -2.2 ? 'RIGHT' : null;

    wave2.forEach((spec, idx) => {
      const sidePref =
        primaryOppositeSide || (idx % 2 === 0 ? 'LEFT' : 'RIGHT');
      const pos = this._pickDynamicSpawnNode(spec.type, placedList, playerPos, {
        preferFlanks: true,
        preferredSide: sidePref,
      });
      this._instantiateEnemy(spec, pos);
    });

    if (this.audio && typeof this.audio.playWaveWarp === 'function') {
      this.audio.playWaveWarp();
    }
    if (this.onBossEventCallback) {
      this.onBossEventCallback(
        `RIFT SURGE // WAVE 2 REINFORCEMENTS WARPING IN (${wave2.length} HOSTILES)!`
      );
    }
  }

  spawnMortarShell(startPos, targetGroundPos, damage, flightDuration = 1.2) {
    if (!this.isClientReplica && !this._suppressFxBroadcast && this.onAttackFxBroadcast) {
      this.onAttackFxBroadcast({
        kind: 'MORTAR',
        sx: Number(startPos.x.toFixed(2)),
        sy: Number(startPos.y.toFixed(2)),
        sz: Number(startPos.z.toFixed(2)),
        tx: Number(targetGroundPos.x.toFixed(2)),
        ty: Number(targetGroundPos.y.toFixed(2)),
        tz: Number(targetGroundPos.z.toFixed(2)),
        damage,
        duration: flightDuration,
      });
    }

    const blastRadius = 3.4;
    const geoms = [];
    const mats = [];

    const shellGeom = new THREE.OctahedronGeometry(0.28, 0);
    const shellMat = new THREE.MeshBasicMaterial({ color: 0xff6a00 });
    const shellMesh = new THREE.Mesh(shellGeom, shellMat);
    shellMesh.position.copy(startPos);
    this.enemyGroup.add(shellMesh);
    geoms.push(shellGeom);
    mats.push(shellMat);

    const ringGroup = new THREE.Group();
    ringGroup.position.set(targetGroundPos.x, targetGroundPos.y + 0.08, targetGroundPos.z);
    this.enemyGroup.add(ringGroup);

    const outerGeom = new THREE.RingGeometry(blastRadius - 0.16, blastRadius, 32);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xff6a00,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeom, outerMat);
    outerMesh.rotation.x = Math.PI * 0.5;
    ringGroup.add(outerMesh);

    const fillGeom = new THREE.CircleGeometry(blastRadius, 32);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xff3d00,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.rotation.x = Math.PI * 0.5;
    fillMesh.scale.setScalar(0.08);
    ringGroup.add(fillMesh);

    geoms.push(outerGeom, fillGeom);
    mats.push(outerMat, fillMat);

    this.mortarShells.push({
      shellMesh,
      ringGroup,
      outerMat,
      fillMesh,
      fillMat,
      geoms,
      mats,
      startPos: startPos.clone(),
      targetPos: targetGroundPos.clone(),
      elapsed: 0,
      duration: flightDuration,
      arcHeight: 5.6,
      blastRadius,
      damage,
    });
  }

  spawnVolatileDeathBomb(groundPos, damage) {
    if (!this.isClientReplica && !this._suppressFxBroadcast && this.onAttackFxBroadcast) {
      this.onAttackFxBroadcast({
        kind: 'VOLATILE',
        ox: Number(groundPos.x.toFixed(2)),
        oy: Number(groundPos.y.toFixed(2)),
        oz: Number(groundPos.z.toFixed(2)),
        damage,
      });
    }

    const fuseTime = ELITE_AFFIXES.VOLATILE.fuseTime;
    const blastRadius = ELITE_AFFIXES.VOLATILE.blastRadius;
    const group = new THREE.Group();
    group.position.copy(groundPos);
    this.enemyGroup.add(group);

    const geoms = [];
    const mats = [];

    const coreGeom = new THREE.OctahedronGeometry(0.42, 1);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xff5722,
      transparent: true,
      opacity: 0.92,
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    coreMesh.position.y = 0.75;
    group.add(coreMesh);

    const ringGeom = new THREE.RingGeometry(blastRadius - 0.18, blastRadius, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5722,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeom, ringMat);
    ringMesh.rotation.x = Math.PI * 0.5;
    ringMesh.position.y = 0.08;
    group.add(ringMesh);

    const fillGeom = new THREE.CircleGeometry(blastRadius, 32);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xff1744,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.rotation.x = Math.PI * 0.5;
    fillMesh.position.y = 0.07;
    fillMesh.scale.setScalar(0.1);
    group.add(fillMesh);

    geoms.push(coreGeom, ringGeom, fillGeom);
    mats.push(coreMat, ringMat, fillMat);

    this.volatileBombs.push({
      group,
      coreMesh,
      fillMesh,
      ringMat,
      fillMat,
      geoms,
      mats,
      origin: groundPos.clone(),
      timer: fuseTime,
      maxTimer: fuseTime,
      blastRadius,
      damage,
    });
  }

  spawnShockwaveRing(
    origin,
    damage,
    colorHex = '#ff3d57',
    maxRadius = 23.5,
    speed = 13.5
  ) {
    if (!this.isClientReplica && !this._suppressFxBroadcast && this.onAttackFxBroadcast) {
      this.onAttackFxBroadcast({
        kind: 'RING',
        ox: Number(origin.x.toFixed(2)),
        oy: Number(origin.y.toFixed(2)),
        oz: Number(origin.z.toFixed(2)),
        damage,
        colorHex,
        maxRadius,
        speed,
      });
    }

    const geom = new THREE.TorusGeometry(1.0, 0.14, 8, 36);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = Math.PI * 0.5;
    mesh.position.set(origin.x, origin.y + 0.22, origin.z);
    this.enemyGroup.add(mesh);

    this.shockwaves.push({
      mesh,
      geom,
      mat,
      origin: origin.clone(),
      radius: 0.8,
      maxRadius,
      speed,
      damage,
      hitPlayer: maxRadius <= 4.2 && !this.isClientReplica,
    });
  }

  spawnEnemyProjectile(origin, targetPos, speed, damage, colorHex, size = 0.16) {
    if (!this.isClientReplica && !this._suppressFxBroadcast && this.onAttackFxBroadcast) {
      this.onAttackFxBroadcast({
        kind: 'PROJ',
        ox: Number(origin.x.toFixed(2)),
        oy: Number(origin.y.toFixed(2)),
        oz: Number(origin.z.toFixed(2)),
        tx: Number(targetPos.x.toFixed(2)),
        ty: Number(targetPos.y.toFixed(2)),
        tz: Number(targetPos.z.toFixed(2)),
        speed: Number(speed.toFixed(2)),
        damage,
        colorHex,
        size,
      });
    }

    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
    });
    const mesh = new THREE.Mesh(this._sharedProjGeom, mat);
    mesh.scale.set(size, size, size * 2.2);
    mesh.position.copy(origin);
    mesh.lookAt(targetPos);
    this.enemyGroup.add(mesh);

    this.projectiles.push({
      mesh,
      mat,
      vel: dir.multiplyScalar(speed),
      damage,
      colorHex,
      life: 3.5,
    });
  }

  spawnShatterBurst(center, floorY, accentHex, count = 14, isLarge = false) {
    const palette = [0x232c3d, 0x344159, new THREE.Color(accentHex).getHex()];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: palette[i % palette.length],
        emissive: i % 3 === 2 ? new THREE.Color(accentHex) : new THREE.Color(0x000000),
        emissiveIntensity: i % 3 === 2 ? 1.65 : 0,
        roughness: 0.5,
      });
      const cube = new THREE.Mesh(this._sharedCubeGeom, mat);
      const scale = (isLarge ? 1.45 : 0.95) * (0.65 + Math.random() * 0.65);
      cube.scale.setScalar(scale);
      cube.position.copy(center).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * (isLarge ? 1.6 : 0.8),
          (Math.random() - 0.5) * (isLarge ? 1.6 : 0.8),
          (Math.random() - 0.5) * (isLarge ? 1.6 : 0.8)
        )
      );
      this.enemyGroup.add(cube);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * (isLarge ? 11.5 : 8.5),
        3.5 + Math.random() * (isLarge ? 6.8 : 5.0),
        (Math.random() - 0.5) * (isLarge ? 11.5 : 8.5)
      );
      this.shatterCubes.push({
        mesh: cube,
        mat,
        vel,
        floorY: floorY + 0.12,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        life: 1.4 + Math.random() * 0.55,
        maxLife: 1.95,
      });
    }
  }

  /**
   * Flings the `src/models.js` rig's own armour plates, joints and glowing cores as gravity-affected shards.
   */
  spawnRigShatter(rig, floorY, center, maxPieces = 16, isLarge = false) {
    if (!rig) return;
    const pieces = createShatterPieces(rig, maxPieces, isLarge ? 0.75 : 0.5);
    const unit = 0.22;
    for (const pc of pieces) {
      const mat = new THREE.MeshStandardMaterial({
        color: pc.color,
        emissive: pc.emissive,
        emissiveIntensity: pc.emissiveIntensity,
        roughness: pc.roughness,
        metalness: Math.min(0.7, pc.metalness),
      });
      const cube = new THREE.Mesh(this._sharedCubeGeom, mat);
      cube.position.copy(pc.position);
      cube.quaternion.copy(pc.quaternion);
      cube.scale.set(pc.size.x / unit, pc.size.y / unit, pc.size.z / unit);
      cube.castShadow = true;
      this.enemyGroup.add(cube);

      const out = new THREE.Vector3().subVectors(pc.position, center);
      out.y = 0;
      if (out.lengthSq() < 0.0001) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      out.normalize().multiplyScalar((isLarge ? 4.5 : 3.2) + Math.random() * 3.0);
      out.y = 3.2 + Math.random() * (isLarge ? 5.5 : 4.0);

      this.shatterCubes.push({
        mesh: cube,
        mat,
        vel: out,
        floorY: floorY + Math.min(pc.size.x, pc.size.y, pc.size.z) * 0.5,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        life: 1.5 + Math.random() * 0.6,
        maxLife: 2.1,
      });
    }
  }

  handleEnemyKilled(enemy) {
    const idx = this.enemies.indexOf(enemy);
    if (idx === -1) return;
    this.enemies.splice(idx, 1);

    const center = enemy.getCenterWorldPos();
    const dropPos = enemy.position.clone();
    const isElite = enemy.isElite;
    const isBoss = Boolean(enemy.isBoss);
    const wasChilled = enemy.cryoTimer > 0;
    const accent = enemy.affix ? enemy.affix.color : enemy.accentHex;
    const wasVolatile = enemy.affixId === 'VOLATILE';
    const volatileDmg = Math.round(enemy.damage * 1.45);

    this.spawnRigShatter(
      enemy.rig,
      dropPos.y,
      center,
      isBoss ? 30 : isElite ? 22 : 14,
      isBoss || isElite
    );
    this.spawnShatterBurst(
      center,
      dropPos.y,
      accent,
      isBoss ? 12 : isElite ? 8 : 6,
      isBoss || isElite
    );

    if (wasVolatile) {
      this.spawnVolatileDeathBomb(dropPos, volatileDmg);
    }

    enemy.dispose();
    this.audio.playShoot('scatter');

    if (!this.isClientReplica && this.onAuthoritativeKillBroadcast) {
      this.onAuthoritativeKillBroadcast({
        netId: enemy.netId,
        pos: {
          x: Number(dropPos.x.toFixed(2)),
          y: Number(dropPos.y.toFixed(2)),
          z: Number(dropPos.z.toFixed(2)),
        },
        centerPos: {
          x: Number(center.x.toFixed(2)),
          y: Number(center.y.toFixed(2)),
          z: Number(center.z.toFixed(2)),
        },
        isElite,
        isBoss,
        wasChilled,
        depth: enemy.depth,
        enemyType: enemy.type,
        affixId: enemy.affixId,
        accent,
      });
    }

    if (this.onEnemyKilledCallback) {
      this.onEnemyKilledCallback({
        position: dropPos,
        centerPos: center,
        isElite,
        isBoss,
        wasChilled,
        depth: enemy.depth,
        enemyType: enemy.type,
        affixId: enemy.affixId,
      });
    }
  }

  /**
   * Serializes authoritative enemy & Boss state on Host (~20Hz) for connected Clients.
   */
  serializeSyncSnapshot() {
    return {
      depth: this._waveContext.depth,
      biomeAccent: this._waveContext.biomeAccent,
      currentWave: this._currentWave,
      totalWaves: this._totalWaves,
      currentChamber: this._currentChamber,
      totalChambers: this._totalChambers,
      pendingWave2Count: this._getQueuedEnemyCount(),
      boss: this.getActiveBoss(),
      enemies: this.enemies
        .filter((e) => e && !e.dead)
        .map((e) => ({
          id: e.netId,
          t: e.type,
          af: e.affixId,
          oc: e.isOverclocked ? 1 : 0,
          x: Number(e.position.x.toFixed(2)),
          y: Number(e.position.y.toFixed(2)),
          z: Number(e.position.z.toFixed(2)),
          ry: Number(e.root.rotation.y.toFixed(2)),
          hp: e.hp,
          mhp: e.maxHp,
          sh: e.affixShield,
          msh: e.maxAffixShield,
          wi: Number(e.warpInTimer.toFixed(2)),
          ag: e.aegisProtectedTimer > 0 ? 1 : 0,
          at: e._activeTetherAllyId || null,
          st: Number((e.slamTelegraphTimer || 0).toFixed(2)),
          py: e.isBoss
            ? e.pylons.map((p) => ({
                id: p.netId,
                hp: p.hp,
                mhp: p.maxHp,
                d: p.dead ? 1 : 0,
              }))
            : undefined,
        })),
    };
  }

  /**
   * Reconciles a Host `ENEMY_SYNC` / `BOSS_SYNC` snapshot on a connected Client.
   */
  applyHostSyncSnapshot(snap) {
    if (!snap || !Array.isArray(snap.enemies)) return;
    this.isClientReplica = true;
    this._waveContext.depth = snap.depth || this._waveContext.depth || 1;
    this._waveContext.biomeAccent = snap.biomeAccent || this._waveContext.biomeAccent;
    this._currentWave = snap.currentWave || 1;
    this._totalWaves = snap.totalWaves || 1;
    this._currentChamber = snap.currentChamber || snap.currentWave || 1;
    this._totalChambers = snap.totalChambers || snap.totalWaves || 1;
    this._remotePendingWave2Count = snap.pendingWave2Count || 0;

    const liveIds = new Set();

    for (const item of snap.enemies) {
      if (!item || !item.id || this._recentlyKilledIds.has(item.id)) continue;
      liveIds.add(item.id);

      let enemy = this.enemies.find((e) => e.netId === item.id);
      if (!enemy) {
        const spawnPos = new THREE.Vector3(item.x || 0, item.y || 0, item.z || 0);
        enemy = new VoxelEnemy(
          this,
          item.t,
          this._waveContext.depth,
          spawnPos,
          this._waveContext.biomeAccent,
          item.af || null,
          { netId: item.id }
        );
        enemy.root.rotation.y = item.ry || 0;
        enemy._netTargetYaw = item.ry || 0;
        enemy.warpInTimer = typeof item.wi === 'number' ? item.wi : 0;
        this.enemies.push(enemy);
        if (enemy.warpInTimer > 0.15) {
          const beamHex = enemy.affix ? enemy.affix.color : enemy.accentHex;
          this.spawnWarpInBeam(spawnPos, beamHex, Math.max(3.8, enemy.height + 1.8));
        }
      }

      enemy._netTargetPos.set(item.x || 0, item.y || 0, item.z || 0);
      enemy._netTargetYaw = item.ry || 0;
      enemy.maxHp = item.mhp || enemy.maxHp;
      const hpChanged = enemy.hp !== item.hp || enemy.affixShield !== (item.sh || 0);
      enemy.hp = typeof item.hp === 'number' ? item.hp : enemy.hp;
      enemy.maxAffixShield = item.msh || enemy.maxAffixShield;
      enemy.affixShield = typeof item.sh === 'number' ? item.sh : enemy.affixShield;
      if (enemy.affixShield <= 0 && enemy.affixShieldShell) {
        enemy.affixShieldShell.visible = false;
      }
      enemy.aegisProtectedTimer = item.ag ? 0.3 : 0;
      enemy._netTetherTargetId = item.at || null;
      enemy.slamTelegraphTimer = item.st || 0;

      if (item.oc && !enemy.isOverclocked) {
        enemy.applyOverclock();
      }

      if (hpChanged && !enemy.isBoss) {
        if (enemy.hp < enemy.maxHp || (enemy.maxAffixShield > 0 && enemy.affixShield < enemy.maxAffixShield)) {
          enemy.hudSprite.visible = true;
        }
        enemy._redrawHpBar();
      }

      if (enemy.isBoss && Array.isArray(item.py)) {
        for (const pSnap of item.py) {
          const pylon = enemy.pylons.find((p) => p.netId === pSnap.id);
          if (!pylon) continue;
          if (pSnap.d && !pylon.dead) {
            pylon.dead = true;
            const burstCenter = pylon.getCenterWorldPos();
            this.spawnRigShatter(pylon.rig, 0.2, burstCenter, 10, false);
            this.spawnShatterBurst(burstCenter, 0.2, '#00f2ff', 8);
            this.audio.playCryoShatter();
            pylon.dispose();
            enemy.onPylonDestroyed();
          } else if (!pylon.dead) {
            pylon.maxHp = pSnap.mhp || pylon.maxHp;
            if (pylon.hp !== pSnap.hp) {
              pylon.hp = pSnap.hp;
              pylon._redrawHpBar();
            }
          }
        }
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const existing = this.enemies[i];
      if (!liveIds.has(existing.netId)) {
        existing.dispose();
        this.enemies.splice(i, 1);
      }
    }
  }

  /**
   * Spawns a Host-broadcast enemy projectile, shockwave, mortar shell, or volatile bomb on a Client.
   */
  applyRemoteAttackFx(fx) {
    if (!fx || !fx.kind) return;
    this._suppressFxBroadcast = true;
    try {
      if (fx.kind === 'PROJ') {
        this.spawnEnemyProjectile(
          new THREE.Vector3(fx.ox, fx.oy, fx.oz),
          new THREE.Vector3(fx.tx, fx.ty, fx.tz),
          fx.speed || 20,
          fx.damage || 12,
          fx.colorHex || '#00f2ff',
          fx.size || 0.16
        );
      } else if (fx.kind === 'RING') {
        if (fx.maxRadius > 10) {
          this.audio.playBossSlam();
        } else {
          this.audio.playLightning();
        }
        this.spawnShockwaveRing(
          new THREE.Vector3(fx.ox, fx.oy, fx.oz),
          fx.damage || 18,
          fx.colorHex || '#ff3d57',
          fx.maxRadius || 23.5,
          fx.speed || 13.5
        );
      } else if (fx.kind === 'MORTAR') {
        this.spawnMortarShell(
          new THREE.Vector3(fx.sx, fx.sy, fx.sz),
          new THREE.Vector3(fx.tx, fx.ty, fx.tz),
          fx.damage || 22,
          fx.duration || 1.2
        );
      } else if (fx.kind === 'VOLATILE') {
        this.spawnVolatileDeathBomb(
          new THREE.Vector3(fx.ox, fx.oy, fx.oz),
          fx.damage || 26
        );
      }
    } finally {
      this._suppressFxBroadcast = false;
    }
  }

  /**
   * Resolves a remote Client's `ENEMY_DAMAGE` hit claim authoritatively on the Host.
   */
  applyAuthoritativeDamageClaim(claim) {
    if (!claim || !claim.targetId || this.isClientReplica) {
      return { hit: false, killed: false, damage: 0 };
    }

    let target = this.enemies.find((e) => e && !e.dead && e.netId === claim.targetId);
    if (!target) {
      for (const e of this.enemies) {
        if (e && e.isBoss && Array.isArray(e.pylons)) {
          const pylon = e.pylons.find((p) => p && !p.dead && p.netId === claim.targetId);
          if (pylon) {
            target = pylon;
            break;
          }
        }
      }
    }

    if (!target || target.dead) {
      return { hit: false, killed: false, damage: 0 };
    }

    const srcVec = claim.sourcePos
      ? new THREE.Vector3(claim.sourcePos.x || 0, claim.sourcePos.y || 0, claim.sourcePos.z || 0)
      : null;

    const res = target.takeDamage(Math.max(1, Number(claim.amount) || 1), claim.element || 'KINETIC', {
      isAoE: Boolean(claim.isAoE),
      sourcePos: srcVec,
    });
    this.harvestDeadEnemies();
    return {
      hit: true,
      killed: Boolean(res && res.killed),
      damage: (res && res.damage) || 0,
    };
  }

  /**
   * Handles an authoritative `ENEMY_KILLED` broadcast on a Client: shatters the replica rig
   * and triggers personal instanced local loot roll (`onEnemyKilledCallback`).
   */
  applyRemoteKill(killPacket) {
    if (!killPacket || !killPacket.netId) return;
    if (this._recentlyKilledIds.has(killPacket.netId)) return;
    this._recentlyKilledIds.add(killPacket.netId);

    const dropPos = new THREE.Vector3(
      killPacket.pos?.x || 0,
      killPacket.pos?.y || 0,
      killPacket.pos?.z || 0
    );
    const center = new THREE.Vector3(
      killPacket.centerPos?.x || dropPos.x,
      killPacket.centerPos?.y || dropPos.y + 1.0,
      killPacket.centerPos?.z || dropPos.z
    );
    const isElite = Boolean(killPacket.isElite);
    const isBoss = Boolean(killPacket.isBoss);
    const accent = killPacket.accent || '#00f2ff';

    const idx = this.enemies.findIndex((e) => e.netId === killPacket.netId);
    if (idx !== -1) {
      const enemy = this.enemies[idx];
      this.enemies.splice(idx, 1);
      this.spawnRigShatter(
        enemy.rig,
        dropPos.y,
        center,
        isBoss ? 30 : isElite ? 22 : 14,
        isBoss || isElite
      );
      enemy.dispose();
    }

    this.spawnShatterBurst(
      center,
      dropPos.y,
      accent,
      isBoss ? 12 : isElite ? 8 : 6,
      isBoss || isElite
    );
    this.audio.playShoot('scatter');

    if (this.onEnemyKilledCallback) {
      this.onEnemyKilledCallback({
        position: dropPos,
        centerPos: center,
        isElite,
        isBoss,
        wasChilled: Boolean(killPacket.wasChilled),
        depth: killPacket.depth || this._waveContext.depth || 1,
        enemyType: killPacket.enemyType || 'HOVER_DRONE',
        affixId: killPacket.affixId || null,
      });
    }
  }

  harvestDeadEnemies() {
    let safety = 36;
    while (safety-- > 0) {
      const deadEnemy = this.enemies.find((e) => e && e.dead);
      if (!deadEnemy) break;
      this.handleEnemyKilled(deadEnemy);
    }
  }

  update(dt, elapsed, combat) {
    if (!combat || combat.isDead) return;
    const playerPos = combat.position;

    if (this.isClientReplica) {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e && !e.dead) {
          e.updateReplica(dt, elapsed);
        }
      }
    } else {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (combat.isDead || i >= this.enemies.length) return;
        const e = this.enemies[i];
        if (!e) continue;

        if (e.dead) {
          this.handleEnemyKilled(e);
        } else {
          e.update(dt, elapsed, playerPos, combat);
          if (combat.isDead) return;
        }
      }

      this.harvestDeadEnemies();
      this._checkMultiRoomBreachTriggers(playerPos);
      this._triggerStaggeredWave2IfReady(playerPos);
    }

    for (let i = this.warpBeams.length - 1; i >= 0; i--) {
      const wb = this.warpBeams[i];
      wb.life -= dt;
      if (wb.life <= 0) {
        this.enemyGroup.remove(wb.group);
        wb.geoms.forEach((g) => g.dispose());
        wb.mats.forEach((m) => m.dispose());
        this.warpBeams.splice(i, 1);
      } else {
        const ratio = wb.life / wb.maxLife;
        wb.mats[0].opacity = ratio * 0.48;
        if (wb.mats[0].uniforms && wb.mats[0].uniforms.uOpacity) {
          wb.mats[0].uniforms.uOpacity.value = ratio * 0.48;
        }
        wb.mats[1].opacity = ratio * 0.88;
        wb.cyl.scale.set(ratio, 1, ratio);
        wb.ring.scale.setScalar(0.7 + (1 - ratio) * 0.85);
      }
    }

    for (let i = this.mortarShells.length - 1; i >= 0; i--) {
      if (combat.isDead || i >= this.mortarShells.length) return;
      const ms = this.mortarShells[i];
      ms.elapsed += dt;
      const t = Math.min(1, ms.elapsed / ms.duration);

      const curPos = new THREE.Vector3().lerpVectors(ms.startPos, ms.targetPos, t);
      curPos.y += Math.sin(t * Math.PI) * ms.arcHeight;
      ms.shellMesh.position.copy(curPos);
      ms.shellMesh.rotation.x += dt * 10;
      ms.shellMesh.rotation.y += dt * 12;

      ms.fillMesh.scale.setScalar(0.1 + t * 0.9);
      ms.outerMat.opacity = t > 0.72 ? (Math.sin(elapsed * 50) > 0 ? 0.96 : 0.28) : 0.82;
      ms.fillMat.opacity = 0.16 + t * 0.34;

      if (t >= 1) {
        const impactOrigin = ms.targetPos.clone();
        const blastR = ms.blastRadius;
        const dmg = ms.damage;

        this.enemyGroup.remove(ms.shellMesh);
        this.enemyGroup.remove(ms.ringGroup);
        ms.geoms.forEach((g) => g.dispose());
        ms.mats.forEach((m) => m.dispose());
        this.mortarShells.splice(i, 1);

        this.spawnShatterBurst(
          impactOrigin.clone().add(new THREE.Vector3(0, 0.35, 0)),
          impactOrigin.y,
          '#ff6a00',
          12,
          false
        );
        this.audio.playShoot('scatter');

        const flatDist = Math.hypot(
          playerPos.x - impactOrigin.x,
          playerPos.z - impactOrigin.z
        );
        const vertDist = Math.abs(playerPos.y - impactOrigin.y);
        if (flatDist <= blastR && vertDist < 2.1) {
          combat.takePlayerDamage(dmg, impactOrigin);
          if (combat.isDead) return;
        }
      }
    }

    for (let i = this.volatileBombs.length - 1; i >= 0; i--) {
      if (combat.isDead || i >= this.volatileBombs.length) return;
      const vb = this.volatileBombs[i];
      vb.timer -= dt;
      const t = 1 - Math.max(0, vb.timer / vb.maxTimer);

      vb.coreMesh.rotation.y += dt * (4 + t * 14);
      vb.coreMesh.scale.setScalar(0.85 + Math.sin(elapsed * 28) * 0.18 + t * 0.45);
      vb.fillMesh.scale.setScalar(0.12 + t * 0.88);
      vb.ringMat.opacity = t > 0.68 ? (Math.sin(elapsed * 55) > 0 ? 0.98 : 0.25) : 0.85;
      vb.fillMat.opacity = 0.18 + t * 0.36;

      if (vb.timer <= 0) {
        const origin = vb.origin.clone();
        const blastR = vb.blastRadius;
        const dmg = vb.damage;

        this.enemyGroup.remove(vb.group);
        vb.geoms.forEach((g) => g.dispose());
        vb.mats.forEach((m) => m.dispose());
        this.volatileBombs.splice(i, 1);

        this.spawnShatterBurst(
          origin.clone().add(new THREE.Vector3(0, 0.7, 0)),
          origin.y,
          '#ff5722',
          16,
          true
        );
        this.audio.playBossSlam();

        const flatDist = Math.hypot(playerPos.x - origin.x, playerPos.z - origin.z);
        const vertDist = Math.abs(playerPos.y - origin.y);
        if (flatDist <= blastR && vertDist < 2.4) {
          combat.takePlayerDamage(dmg, origin);
          if (combat.isDead) return;
        }
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      if (combat.isDead || i >= this.shockwaves.length) return;
      const sw = this.shockwaves[i];
      if (!sw) continue;

      sw.radius += sw.speed * dt;
      sw.mesh.scale.set(sw.radius, sw.radius, 1);
      sw.mat.opacity = Math.max(0, 0.92 * (1 - sw.radius / sw.maxRadius));

      if (!sw.hitPlayer) {
        const flatDist = Math.hypot(
          playerPos.x - sw.origin.x,
          playerPos.z - sw.origin.z
        );
        if (Math.abs(flatDist - sw.radius) <= 0.85) {
          const jumpedOver = playerPos.y > sw.origin.y + 0.48;
          const dashedThrough = combat.dashActiveTimer > 0;
          if (!jumpedOver && !dashedThrough) {
            sw.hitPlayer = true;
            combat.takePlayerDamage(sw.damage, sw.origin);
            if (combat.isDead) return;
          }
        }
      }

      if (sw.radius >= sw.maxRadius) {
        this.enemyGroup.remove(sw.mesh);
        sw.geom.dispose();
        sw.mat.dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    const playerCenter = playerPos.clone().add(new THREE.Vector3(0, 1.0, 0));
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      if (combat.isDead || i >= this.projectiles.length) return;
      const p = this.projectiles[i];
      if (!p) continue;

      p.life -= dt;
      const nextPos = p.mesh.position.clone().addScaledVector(p.vel, dt);

      let remove = p.life <= 0 || nextPos.y <= 0.05;
      let hitPlayer = false;

      if (!remove && nextPos.distanceTo(playerCenter) < 0.72) {
        hitPlayer = true;
        remove = true;
      }

      if (!remove) {
        for (const col of this.world.colliders) {
          if (col.max.y > 0.2 && col.containsPoint(nextPos)) {
            remove = true;
            break;
          }
        }
      }

      if (remove) {
        const hitOrigin = p.mesh.position.clone();
        const dmg = p.damage;
        this.enemyGroup.remove(p.mesh);
        p.mat.dispose();
        this.projectiles.splice(i, 1);

        if (hitPlayer) {
          combat.takePlayerDamage(dmg, hitOrigin);
          if (combat.isDead) return;
        }
      } else {
        p.mesh.position.copy(nextPos);
      }
    }

    for (let i = this.shatterCubes.length - 1; i >= 0; i--) {
      const c = this.shatterCubes[i];
      if (!c) continue;
      c.life -= dt;
      if (c.life <= 0) {
        this.enemyGroup.remove(c.mesh);
        c.mat.dispose();
        this.shatterCubes.splice(i, 1);
        continue;
      }

      c.vel.y -= 22.0 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      const minFloor = c.floorY || 0.12;
      if (c.mesh.position.y < minFloor) {
        c.mesh.position.y = minFloor;
        c.vel.y = Math.abs(c.vel.y) * 0.42;
        c.vel.x *= 0.78;
        c.vel.z *= 0.78;
      }

      c.mesh.rotation.x += c.rotVel.x * dt;
      c.mesh.rotation.y += c.rotVel.y * dt;
      c.mesh.rotation.z += c.rotVel.z * dt;

      if (c.life < 0.4) {
        c.mesh.scale.multiplyScalar(0.92);
      }
    }
  }
}
