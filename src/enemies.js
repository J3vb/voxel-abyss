/**
 * src/enemies.js
 * Phase 4.5 Procedural 3D Cyber-Voxel Enemy System:
 * - Exponential Depth Scaling (`hp = 1.26^(depth-1)`, `dmg = 1.14^(depth-1)`, faster projectiles)
 * - 4 Elite Affixes from Depth 4+ (`SHIELDED`, `HASTED`, `VOLATILE`, `BULWARK`) with colored auras & HP bar tags
 * - 8 Distinct Archetypes + Sector Bosses:
 *   Core: Hover Drone, Stalker Hound, Laser Turret, Heavy Cyber-Golem [ELITE], Sector Boss
 *   Biome Signatures:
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
} from './config.js';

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

/**
 * Orbiting Shield Crystal Pylon protecting a Sector Boss's Aegis Invulnerability Dome.
 */
class BossShieldPylon {
  constructor(boss, index, totalCount, maxHp) {
    this.boss = boss;
    this.manager = boss.manager;
    this.world = boss.world;
    this.index = index;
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

    const matCrystal = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x00f2ff,
        emissive: 0x00f2ff,
        emissiveIntensity: 2.15,
        roughness: 0.15,
      })
    );
    const matFrame = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1c2638,
        roughness: 0.45,
        metalness: 0.68,
      })
    );
    this.matFlashWhite = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    const crystGeom = new THREE.OctahedronGeometry(0.44, 0);
    this.geometries.push(crystGeom);
    this.crystalMesh = new THREE.Mesh(crystGeom, matCrystal);
    this.crystalMesh.userData.enemyTarget = this;
    this.crystalMesh.userData.isWeakpoint = true;
    this.root.add(this.crystalMesh);
    this.hitMeshes.push(this.crystalMesh);
    this.world.targetMeshes.push(this.crystalMesh);
    this.flashable.push({ mesh: this.crystalMesh, origMat: matCrystal });

    for (const yOff of [-0.46, 0.46]) {
      const collarG = new THREE.BoxGeometry(0.56, 0.14, 0.56);
      this.geometries.push(collarG);
      const collarM = new THREE.Mesh(collarG, matFrame);
      collarM.position.y = yOff;
      collarM.userData.enemyTarget = this;
      this.root.add(collarM);
      this.hitMeshes.push(collarM);
      this.world.targetMeshes.push(collarM);
      this.flashable.push({ mesh: collarM, origMat: matFrame });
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
      this.manager.spawnShatterBurst(burstCenter, 0.2, '#00f2ff', 12);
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
    this.crystalMesh.rotation.y += dt * 2.6;
    this.root.rotation.y = -angle;

    const bossHeart = this.boss.position.clone().add(new THREE.Vector3(0, 2.25, 0));
    const delta = new THREE.Vector3().subVectors(bossHeart, this.root.position);
    const len = Math.max(0.2, delta.length());
    this.tetherMesh.scale.set(1, 1, len);
    this.tetherMesh.position.copy(this.root.position).addScaledVector(delta, 0.5);
    this.tetherMesh.lookAt(bossHeart);
  }

  dispose() {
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
  constructor(manager, type, depth, spawnPos, biomeAccent, affixId = null) {
    this.manager = manager;
    this.world = manager.world;
    this.type = type;
    this.depth = depth;

    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;

    // Phase 4.5 Exponential Depth Scaling: hp = 1.26^(depth-1), dmg = 1.14^(depth-1)
    const rawHpMult = getEnemyHpMultiplier(depth);
    // Bosses already have high base HP (880), scale cleanly with the exponential curve
    const hpScale = base.isBoss ? Math.pow(1.22, Math.max(0, depth - 1)) : rawHpMult;
    const dmgScale = getEnemyDmgMultiplier(depth);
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

    this.accentHex = this.isBoss
      ? bossTier % 2 === 1
        ? '#00ff88'
        : '#e100ff'
      : base.isElite
      ? '#ffb800'
      : base.accent || biomeAccent;

    this.position = spawnPos.clone();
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

    this.matDarkArmor = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: this.isBoss ? 0x161924 : base.isElite ? 0x2a2634 : 0x202838,
        roughness: 0.48,
        metalness: 0.6,
      })
    );
    this.matMidSlate = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: this.isBoss ? 0x2d3348 : base.isElite ? 0x3f384d : 0x313d54,
        roughness: 0.42,
        metalness: 0.66,
      })
    );
    this.matGoldTrim = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffb800,
        emissive: 0xff8f00,
        emissiveIntensity: 0.85,
        roughness: 0.3,
        metalness: 0.72,
      })
    );
    this.matCoreGlow = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(this.accentHex),
        emissive: new THREE.Color(this.accentHex),
        emissiveIntensity: 1.8,
        roughness: 0.2,
      })
    );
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
  }

  _addPart(parent, w, h, d, x, y, z, mat, isWeakpoint = false, flashable = true) {
    const geom = new THREE.BoxGeometry(w, h, d);
    this.geometries.push(geom);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.enemyTarget = this;
    mesh.userData.isWeakpoint = isWeakpoint;

    parent.add(mesh);
    this.hitMeshes.push(mesh);
    this.world.targetMeshes.push(mesh);

    if (flashable) {
      this.flashable.push({ mesh, origMat: mat });
    }
    return mesh;
  }

  /**
   * Builds visible Elite Affix auras (`SHIELDED` energy shell, `BULWARK` frontal shield plate,
   * colored affix base ring) and Aegis Support Orb ward ring.
   */
  _buildAffixAndSupportVisuals() {
    const auraY = this.isFlying ? 1.65 : 0.08;

    // Aegis Support Orb target ward ring (shown whenever tethered by an Aegis Orb)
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

    // Colored Elite Affix Ground/Hover Aura Ring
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

    // SHIELDED: Translucent blue wireframe energy shell around the body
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

    // BULWARK: Translucent violet directional frontal energy shield plate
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

  _buildArchetypeMesh() {
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      const hoverY = 1.65;
      const hull = new THREE.Group();
      hull.position.y = hoverY;
      this.bodyGroup.add(hull);
      this.animParts.hull = hull;

      this._addPart(hull, 0.56, 0.42, 0.62, 0, 0, 0, this.matDarkArmor);
      this._addPart(hull, 0.4, 0.16, 0.46, 0, 0.25, 0, this.matMidSlate);
      this._addPart(hull, 0.26, 0.2, 0.66, 0, 0.02, 0.03, this.matCoreGlow, true);

      this._addPart(hull, 0.12, 0.12, 0.36, -0.18, -0.22, 0.22, this.matMidSlate);
      this._addPart(hull, 0.12, 0.12, 0.36, 0.18, -0.22, 0.22, this.matMidSlate);

      const leftRotor = new THREE.Group();
      leftRotor.position.set(-0.56, 0.08, 0);
      hull.add(leftRotor);
      this._addPart(leftRotor, 0.38, 0.1, 0.38, 0, 0, 0, this.matMidSlate);
      const bladeL = this._addPart(leftRotor, 0.56, 0.04, 0.12, 0, 0.08, 0, this.matCoreGlow);

      const rightRotor = new THREE.Group();
      rightRotor.position.set(0.56, 0.08, 0);
      hull.add(rightRotor);
      this._addPart(rightRotor, 0.38, 0.1, 0.38, 0, 0, 0, this.matMidSlate);
      const bladeR = this._addPart(rightRotor, 0.56, 0.04, 0.12, 0, 0.08, 0, this.matCoreGlow);

      this.animParts.bladeL = bladeL;
      this.animParts.bladeR = bladeR;
      this.muzzleOffset = new THREE.Vector3(0, hoverY - 0.18, 0.45);
      this.hpBarHeight = 2.52;
      return;
    }

    if (this.type === ENEMY_TYPES.AEGIS_ORB) {
      // DATA_VAULT Signature: Hovering geometric twin-gyroscope Aegis Support Orb
      const hoverY = 1.75;
      const orbRoot = new THREE.Group();
      orbRoot.position.y = hoverY;
      this.bodyGroup.add(orbRoot);
      this.animParts.orbRoot = orbRoot;

      // Glowing diamond prism core (weakpoint)
      const coreG = new THREE.OctahedronGeometry(0.36, 0);
      this.geometries.push(coreG);
      const coreM = new THREE.Mesh(coreG, this.matCoreGlow);
      coreM.userData.enemyTarget = this;
      coreM.userData.isWeakpoint = true;
      orbRoot.add(coreM);
      this.hitMeshes.push(coreM);
      this.world.targetMeshes.push(coreM);
      this.flashable.push({ mesh: coreM, origMat: this.matCoreGlow });
      this.animParts.coreM = coreM;

      // Outer vertical & horizontal gyroscope voxel rings
      const ringOuter = new THREE.Group();
      orbRoot.add(ringOuter);
      this._addPart(ringOuter, 1.12, 0.14, 0.18, 0, 0.52, 0, this.matDarkArmor);
      this._addPart(ringOuter, 1.12, 0.14, 0.18, 0, -0.52, 0, this.matDarkArmor);
      this._addPart(ringOuter, 0.16, 0.92, 0.18, -0.52, 0, 0, this.matMidSlate);
      this._addPart(ringOuter, 0.16, 0.92, 0.18, 0.52, 0, 0, this.matMidSlate);
      this.animParts.ringOuter = ringOuter;

      const ringInner = new THREE.Group();
      orbRoot.add(ringInner);
      this._addPart(ringInner, 0.14, 0.14, 0.86, -0.4, 0, 0, this.matCoreGlow);
      this._addPart(ringInner, 0.14, 0.14, 0.86, 0.4, 0, 0, this.matCoreGlow);
      this._addPart(ringInner, 0.86, 0.14, 0.14, 0, 0, -0.4, this.matMidSlate);
      this._addPart(ringInner, 0.86, 0.14, 0.14, 0, 0, 0.4, this.matMidSlate);
      this.animParts.ringInner = ringInner;

      // Glowing Aegis Support Tether Beam (projects to nearest ally!)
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

      this.muzzleOffset = new THREE.Vector3(0, hoverY, 0.45);
      this.hpBarHeight = 2.68;
      return;
    }

    if (this.type === ENEMY_TYPES.PHASE_BLINKER) {
      // ALIEN_SANCTUM Signature: Agile bipedal xeno-stalker with shoulder phase-fins
      const legL = new THREE.Group();
      legL.position.set(-0.22, 0.88, 0);
      this.bodyGroup.add(legL);
      this._addPart(legL, 0.2, 0.5, 0.24, 0, -0.22, 0.06, this.matMidSlate);
      this._addPart(legL, 0.16, 0.48, 0.2, 0, -0.62, -0.06, this.matDarkArmor);
      this.animParts.legL = legL;

      const legR = new THREE.Group();
      legR.position.set(0.22, 0.88, 0);
      this.bodyGroup.add(legR);
      this._addPart(legR, 0.2, 0.5, 0.24, 0, -0.22, 0.06, this.matMidSlate);
      this._addPart(legR, 0.16, 0.48, 0.2, 0, -0.62, -0.06, this.matDarkArmor);
      this.animParts.legR = legR;

      // Lean cyber torso + phase core spine
      this._addPart(this.bodyGroup, 0.54, 0.72, 0.38, 0, 1.24, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.22, 0.52, 0.44, 0, 1.26, 0.02, this.matCoreGlow, true);

      // Swept glowing emerald phase-fins on shoulders
      for (const side of [-1, 1]) {
        const fin = this._addPart(
          this.bodyGroup,
          0.12,
          0.62,
          0.34,
          side * 0.42,
          1.62,
          -0.14,
          this.matCoreGlow
        );
        fin.rotation.z = -side * 0.28;
        fin.rotation.x = -0.25;
        this._addPart(
          this.bodyGroup,
          0.18,
          0.52,
          0.46,
          side * 0.42,
          1.22,
          0.22,
          this.matMidSlate
        );
      }

      // Xeno tri-optic head (weakpoint)
      this._addPart(this.bodyGroup, 0.38, 0.34, 0.44, 0, 1.8, 0.06, this.matDarkArmor, true);
      this._addPart(this.bodyGroup, 0.3, 0.12, 0.48, 0, 1.82, 0.08, this.matCoreGlow, true);

      this.muzzleOffset = new THREE.Vector3(0, 1.32, 0.55);
      this.hpBarHeight = 2.38;
      return;
    }

    if (this.type === ENEMY_TYPES.SLAG_BOMBARDIER) {
      // SLAG_FOUNDRY Signature: Heavy 4-legged industrial Siege Walker with dorsal mortar tubes
      const legOffsets = [
        [-0.58, 0.65, 0.48],
        [0.58, 0.65, 0.48],
        [-0.58, 0.65, -0.48],
        [0.58, 0.65, -0.48],
      ];
      this.animParts.legs = legOffsets.map(([lx, ly, lz]) => {
        const piv = new THREE.Group();
        piv.position.set(lx, ly, lz);
        this.bodyGroup.add(piv);
        this._addPart(piv, 0.3, 0.62, 0.34, 0, -0.28, 0, this.matMidSlate);
        this._addPart(piv, 0.36, 0.18, 0.4, 0, -0.58, 0, this.matDarkArmor);
        return piv;
      });

      // Heavy armored smelter hull + glowing molten furnace core weakpoint
      this._addPart(this.bodyGroup, 1.24, 0.72, 1.28, 0, 1.02, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.68, 0.38, 1.34, 0, 0.98, 0.02, this.matCoreGlow, true);
      this._addPart(this.bodyGroup, 0.96, 0.34, 0.92, 0, 1.52, -0.06, this.matMidSlate);

      // Twin dorsal angled molten mortar launch tubes
      const mortarAssembly = new THREE.Group();
      mortarAssembly.position.set(0, 1.72, -0.1);
      mortarAssembly.rotation.x = -0.58; // Angled upward for high-arc bombardment
      this.bodyGroup.add(mortarAssembly);
      this.animParts.mortarAssembly = mortarAssembly;

      for (const side of [-1, 1]) {
        this._addPart(mortarAssembly, 0.34, 0.78, 0.34, side * 0.3, 0.32, 0, this.matMidSlate);
        this._addPart(
          mortarAssembly,
          0.24,
          0.16,
          0.24,
          side * 0.3,
          0.74,
          0,
          this.matCoreGlow,
          true
        );
      }

      this.muzzleOffset = new THREE.Vector3(0, 2.25, 0.15);
      this.hpBarHeight = 2.68;
      return;
    }

    if (this.type === ENEMY_TYPES.SHOCK_SPIDER) {
      // REACTOR_CORE Signature: Fast low 6-legged cyber-arachnid with electric pulse abdomen
      this._addPart(this.bodyGroup, 0.48, 0.28, 0.56, 0, 0.42, 0.12, this.matDarkArmor);
      // Glowing violet capacitor abdomen bulb (weakpoint)
      this._addPart(this.bodyGroup, 0.54, 0.38, 0.58, 0, 0.52, -0.38, this.matCoreGlow, true);
      this._addPart(this.bodyGroup, 0.38, 0.12, 0.22, 0, 0.46, 0.46, this.matCoreGlow, true);

      // 6 articulated scuttling spider legs
      const spiderLegs = [];
      for (const side of [-1, 1]) {
        for (const lz of [0.28, 0.0, -0.28]) {
          const piv = new THREE.Group();
          piv.position.set(side * 0.26, 0.42, lz);
          this.bodyGroup.add(piv);
          const upper = this._addPart(
            piv,
            0.38,
            0.1,
            0.1,
            side * 0.18,
            0.06,
            0,
            this.matMidSlate
          );
          upper.rotation.z = side * 0.32;
          this._addPart(piv, 0.1, 0.42, 0.1, side * 0.36, -0.18, 0, this.matDarkArmor);
          spiderLegs.push({ piv, side });
        }
      }
      this.animParts.spiderLegs = spiderLegs;

      // Short-range electric discharge telegraph ring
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
      this.hpBarHeight = 1.35;
      return;
    }

    if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      this._addPart(this.bodyGroup, 0.56, 0.44, 1.08, 0, 0.66, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.42, 0.14, 0.86, 0, 0.92, -0.04, this.matMidSlate);
      this._addPart(this.bodyGroup, 0.12, 0.08, 0.78, 0, 0.98, -0.04, this.matCoreGlow);

      const head = new THREE.Group();
      head.position.set(0, 0.82, 0.66);
      this.bodyGroup.add(head);
      this._addPart(head, 0.44, 0.36, 0.46, 0, 0, 0, this.matDarkArmor, true);
      this._addPart(head, 0.32, 0.2, 0.34, 0, -0.08, 0.26, this.matMidSlate, true);
      this._addPart(head, 0.38, 0.1, 0.16, 0, 0.08, 0.2, this.matCoreGlow, true);
      this.animParts.head = head;

      const tail = this._addPart(this.bodyGroup, 0.1, 0.1, 0.55, 0, 0.85, -0.72, this.matMidSlate);
      tail.rotation.x = 0.4;

      const legCoords = [
        [-0.28, 0.42, 0.36],
        [0.28, 0.42, 0.36],
        [-0.28, 0.42, -0.38],
        [0.28, 0.42, -0.38],
      ];
      this.animParts.legs = legCoords.map(([lx, ly, lz]) => {
        const pivot = new THREE.Group();
        pivot.position.set(lx, ly + 0.18, lz);
        this.bodyGroup.add(pivot);
        this._addPart(pivot, 0.16, 0.56, 0.2, 0, -0.24, 0, this.matMidSlate);
        this._addPart(pivot, 0.18, 0.12, 0.26, 0, -0.52, 0.04, this.matDarkArmor);
        return pivot;
      });

      this.muzzleOffset = new THREE.Vector3(0, 0.82, 0.85);
      this.hpBarHeight = 1.68;
      return;
    }

    if (this.type === ENEMY_TYPES.LASER_TURRET) {
      this._addPart(this.bodyGroup, 1.15, 0.24, 1.15, 0, 0.12, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.72, 0.75, 0.72, 0, 0.6, 0, this.matMidSlate);

      const gimbal = new THREE.Group();
      gimbal.position.set(0, 1.38, 0);
      this.bodyGroup.add(gimbal);
      this.animParts.gimbal = gimbal;

      this._addPart(gimbal, 0.78, 0.62, 0.82, 0, 0, 0, this.matDarkArmor);
      this._addPart(gimbal, 0.34, 0.34, 0.2, 0, 0.06, 0.42, this.matCoreGlow, true);
      this._addPart(gimbal, 0.18, 0.18, 0.78, 0, -0.1, 0.58, this.matMidSlate);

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
      const legL = new THREE.Group();
      legL.position.set(-0.66, 1.45, 0);
      this.bodyGroup.add(legL);
      this._addPart(legL, 0.66, 1.4, 0.74, 0, -0.68, 0, this.matDarkArmor);
      this._addPart(legL, 0.78, 0.32, 0.92, 0, -1.32, 0.08, this.matMidSlate);
      this._addPart(legL, 0.7, 0.14, 0.78, 0, -0.5, 0.02, this.matGoldTrim);

      const legR = new THREE.Group();
      legR.position.set(0.66, 1.45, 0);
      this.bodyGroup.add(legR);
      this._addPart(legR, 0.66, 1.4, 0.74, 0, -0.68, 0, this.matDarkArmor);
      this._addPart(legR, 0.78, 0.32, 0.92, 0, -1.32, 0.08, this.matMidSlate);
      this._addPart(legR, 0.7, 0.14, 0.78, 0, -0.5, 0.02, this.matGoldTrim);
      this.animParts.legL = legL;
      this.animParts.legR = legR;

      this._addPart(this.bodyGroup, 1.58, 0.44, 0.98, 0, 1.62, 0, this.matMidSlate);
      this._addPart(this.bodyGroup, 2.2, 1.55, 1.32, 0, 2.6, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 2.3, 0.16, 1.38, 0, 3.28, 0, this.matGoldTrim);
      this._addPart(this.bodyGroup, 0.74, 0.72, 1.4, 0, 2.62, 0.04, this.matCoreGlow, true);

      for (const side of [-1, 1]) {
        this._addPart(this.bodyGroup, 0.85, 0.84, 1.18, side * 1.52, 3.12, 0, this.matMidSlate);
        this._addPart(this.bodyGroup, 0.92, 0.18, 1.24, side * 1.52, 3.58, 0, this.matGoldTrim);
        this._addPart(this.bodyGroup, 0.24, 0.56, 0.28, side * 1.72, 3.9, -0.1, this.matCoreGlow);
      }

      const armL = new THREE.Group();
      armL.position.set(-1.55, 2.85, 0.15);
      this.bodyGroup.add(armL);
      this._addPart(armL, 0.58, 0.68, 1.35, 0, -0.45, 0.45, this.matMidSlate);
      this._addPart(armL, 0.34, 0.34, 0.65, 0, -0.45, 1.25, this.matCoreGlow);
      this.animParts.armL = armL;

      const armR = new THREE.Group();
      armR.position.set(1.55, 2.85, 0.15);
      this.bodyGroup.add(armR);
      this._addPart(armR, 0.58, 0.68, 1.35, 0, -0.45, 0.45, this.matMidSlate);
      this._addPart(armR, 0.34, 0.34, 0.65, 0, -0.45, 1.25, this.matCoreGlow);
      this.animParts.armR = armR;

      this._addPart(this.bodyGroup, 0.96, 0.74, 0.88, 0, 3.76, 0.06, this.matDarkArmor, true);
      this._addPart(this.bodyGroup, 0.76, 0.22, 0.94, 0, 3.8, 0.08, this.matCoreGlow, true);
      this._addPart(this.bodyGroup, 1.06, 0.16, 0.92, 0, 4.18, 0.06, this.matGoldTrim, true);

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
    const legL = new THREE.Group();
    legL.position.set(-0.42, 1.05, 0);
    this.bodyGroup.add(legL);
    this._addPart(legL, 0.46, 1.05, 0.52, 0, -0.5, 0, this.matDarkArmor);
    this._addPart(legL, 0.52, 0.22, 0.64, 0, -0.96, 0.06, this.matMidSlate);

    const legR = new THREE.Group();
    legR.position.set(0.42, 1.05, 0);
    this.bodyGroup.add(legR);
    this._addPart(legR, 0.46, 1.05, 0.52, 0, -0.5, 0, this.matDarkArmor);
    this._addPart(legR, 0.52, 0.22, 0.64, 0, -0.96, 0.06, this.matMidSlate);
    this.animParts.legL = legL;
    this.animParts.legR = legR;

    this._addPart(this.bodyGroup, 1.05, 0.32, 0.65, 0, 1.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 1.44, 1.05, 0.88, 0, 1.84, 0, this.matDarkArmor);
    this._addPart(this.bodyGroup, 0.46, 0.42, 0.94, 0, 1.88, 0.02, this.matCoreGlow, true);

    this._addPart(this.bodyGroup, 0.54, 0.56, 0.78, -0.98, 2.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.54, 0.56, 0.78, 0.98, 2.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.58, 0.1, 0.82, -0.98, 2.46, 0, this.matCoreGlow);
    this._addPart(this.bodyGroup, 0.58, 0.1, 0.82, 0.98, 2.46, 0, this.matCoreGlow);

    this._addPart(this.bodyGroup, 0.38, 0.88, 0.42, -0.98, 1.48, 0.14, this.matDarkArmor);
    this._addPart(this.bodyGroup, 0.42, 0.52, 0.98, 0.98, 1.56, 0.36, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.22, 0.22, 0.45, 0.98, 1.56, 0.96, this.matCoreGlow);

    this._addPart(this.bodyGroup, 0.68, 0.52, 0.62, 0, 2.58, 0.04, this.matDarkArmor, true);
    this._addPart(this.bodyGroup, 0.52, 0.16, 0.68, 0, 2.6, 0.06, this.matCoreGlow, true);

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
    // Show floating HP bar + visible Elite Affix tag immediately on Elite/Affixed enemies!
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

    // Top Elite Affix / Aegis Tag Pill above HP bar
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
      // Extra blue SHIELDED energy bar above HP bar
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

  /**
   * Resolves incoming player/ability damage with Boss Aegis Dome, Aegis Support Orb (-50%),
   * BULWARK frontal shield (-35% non-AoE frontal hits), and SHIELDED extra energy shield bar.
   */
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

    // BULWARK Elite Affix: 35% reduced frontal non-AoE damage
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

    // Aegis Support Orb tether: 50% damage resistance while tethered!
    if (this.aegisProtectedTimer > 0) {
      adjusted *= 0.5;
      aegisReduced = true;
    }

    const dmg = Math.max(1, Math.round(adjusted));
    let shieldDamaged = false;

    // SHIELDED Elite Affix: blue energy shield absorbs damage first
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
    return this.position.clone().add(new THREE.Vector3(0, this.height * 0.56, 0));
  }

  /**
   * Vertical obstacle test band:
   * - Flying units (`HOVER_DRONE`, `AEGIS_ORB`) check Y = 1.35..2.58m.
   * - Ground units check above `position.y + 0.44m` so `<= 0.36m` ramp steps can be climbed smoothly!
   */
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

  _isBlockedAt(nx, nz, extraMargin = 0.06, testY = this.position.y) {
    const r = this.radius + extraMargin;
    const halfArena = 20.8 - r;
    if (nx < -halfArena || nx > halfArena || nz < -halfArena || nz > halfArena) {
      return true;
    }

    const minY = this.isFlying ? testY + 1.32 : testY + 0.44;
    const maxY = this.isFlying ? testY + 2.58 : testY + Math.max(0.95, this.height);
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

  /**
   * Updates ground unit elevation so ledge-spawned or ramp-climbing enemies step smoothly
   * up/down ramps and fall cleanly with gravity when stepping off elevated decks.
   */
  _updateGroundElevation(dt) {
    if (this.isFlying || this.type === ENEMY_TYPES.LASER_TURRET) return;

    const footR = Math.max(0.28, this.radius * 0.62);
    const maxClimbY = this.position.y + 0.44;
    let supportY = 0;

    const colliders = this.world.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.max.y <= 0.01 || c.max.y > maxClimbY) continue;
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
   * Pushes the enemy cleanly out of any overlapping world AABB or neighboring enemy.
   */
  _resolveDepenetration() {
    const r = this.radius + 0.04;
    const halfArena = 20.8 - r;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -halfArena, halfArena);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -halfArena, halfArena);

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

    // Soft enemy-to-enemy separation so packs don't stack inside each other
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

  /**
   * Attempts to teleport `PHASE_BLINKER` 6-8m sideways/forward into a valid open spot.
   */
  _tryPhaseBlink(dirToPlayer) {
    const angles = shuffleInPlace([-1.15, 1.15, -0.72, 0.72, -1.52, 1.52]);
    for (const ang of angles) {
      const blinkDist = 6.0 + Math.random() * 2.0;
      const vec = rotateXZ(dirToPlayer, ang);
      const tx = this.position.x + vec.x * blinkDist;
      const tz = this.position.z + vec.z * blinkDist;

      // Determine floor/deck height at target (tx, tz)
      let targetFloorY = 0;
      for (const c of this.world.colliders) {
        if (
          c.max.y > 0.05 &&
          c.max.y <= 2.55 &&
          tx >= c.min.x + 0.45 &&
          tx <= c.max.x - 0.45 &&
          tz >= c.min.z + 0.45 &&
          tz <= c.max.z - 0.45
        ) {
          if (c.max.y > targetFloorY) targetFloorY = c.max.y;
        }
      }

      if (!this._isBlockedAt(tx, tz, 0.14, targetFloorY)) {
        const oldCenter = this.getCenterWorldPos();
        const oldY = this.position.y;
        this.position.set(tx, targetFloorY, tz);
        this.root.position.copy(this.position);
        const newCenter = this.getCenterWorldPos();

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

    // 80ms hit-flash recovery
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
      this.bodyGroup.rotation.x = -this.hitJolt;
    } else {
      this.bodyGroup.rotation.x = 0;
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

    // Animate Elite Affix visuals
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

    // Elemental DoT ticks (BURN / CRYO)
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

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position);
    const flatToPlayer = new THREE.Vector3(toPlayer.x, 0, toPlayer.z);
    const dist = Math.max(0.001, flatToPlayer.length());
    const dirToPlayer = flatToPlayer.clone().divideScalar(dist);

    const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
    this.root.rotation.y = targetYaw;

    const playerAimPos = playerPos.clone().add(new THREE.Vector3(0, 1.25, 0));

    // --- Archetype-specific AI & Animations ---
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      this.animParts.bladeL.rotation.y += dt * 26;
      this.animParts.bladeR.rotation.y -= dt * 26;
      this.animParts.hull.position.y = 1.65 + Math.sin(elapsed * 4.2 + this.phase) * 0.16;
      this.animParts.hull.rotation.z = -this.strafeSign * 0.16;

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
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 1.65 + Math.random() * 0.55;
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
      // DATA_VAULT Signature: Orbits nearest ally & tethers glowing 50% DR beam
      this.animParts.coreM.rotation.y += dt * 2.8;
      this.animParts.ringOuter.rotation.y += dt * 1.9;
      this.animParts.ringOuter.rotation.x = Math.sin(elapsed * 2.2 + this.phase) * 0.35;
      this.animParts.ringInner.rotation.x += dt * 2.6;
      this.animParts.ringInner.rotation.z -= dt * 1.8;
      this.animParts.orbRoot.position.y = 1.75 + Math.sin(elapsed * 3.6 + this.phase) * 0.15;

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

        // Escort ally at ~4.2m standoff while keeping safe distance from player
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

        // Fallback self-defense pulse bolt when no allies remain
        this.attackCooldown -= dt * rateMult;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.85;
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
      // ALIEN_SANCTUM Signature: Teleports 6-8m sideways/forward & fires rapid 3-round plasma bursts
      const stride = elapsed * 11.5 * slowMult + this.phase;
      this.animParts.legL.rotation.x = Math.sin(stride) * 0.45;
      this.animParts.legR.rotation.x = Math.sin(stride + Math.PI) * 0.45;

      this.blinkCooldown -= dt * rateMult;
      if (this.blinkCooldown <= 0 && dist > 3.5) {
        this.blinkCooldown = 3.1 + Math.random() * 1.1;
        if (this._tryPhaseBlink(dirToPlayer)) {
          this.burstShotsRemaining = 3;
          this.burstShotTimer = 0.08;
        }
      }

      if (dist > 6.0) {
        const flankSlide = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x).multiplyScalar(
          this.strafeSign * 0.45
        );
        this._steerAndMove(
          dirToPlayer.clone().add(flankSlide).normalize(),
          this.speed * slowMult,
          dt
        );
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
      }

      if (this.burstShotsRemaining > 0) {
        this.burstShotTimer -= dt * rateMult;
        if (this.burstShotTimer <= 0) {
          this.burstShotsRemaining -= 1;
          this.burstShotTimer = 0.13;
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
      // SLAG_FOUNDRY Signature: Heavy walker lobbing arcing molten mortar shells with 1.2s impact warning ring
      const walkPhase = elapsed * 5.6 * slowMult + this.phase;
      if (dist > 13.5) {
        this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
        this.animParts.legs.forEach((p, idx) => {
          p.rotation.x = Math.sin(walkPhase + (idx % 2) * Math.PI) * 0.32;
        });
      } else if (dist < 6.8) {
        this._steerAndMove(dirToPlayer.clone().negate(), this.speed * 0.75 * slowMult, dt);
        this.animParts.legs.forEach((p, idx) => {
          p.rotation.x = Math.sin(walkPhase + (idx % 2) * Math.PI) * 0.28;
        });
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
        this.animParts.legs.forEach((p) => {
          p.rotation.x = 0;
        });
      }

      this.animParts.mortarAssembly.position.y = THREE.MathUtils.lerp(
        this.animParts.mortarAssembly.position.y,
        1.72,
        Math.min(1, dt * 8)
      );

      this.attackCooldown -= dt * rateMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.75 + Math.random() * 0.45;
        this.animParts.mortarAssembly.position.y = 1.54; // Mortar recoil kick
        this.root.updateMatrixWorld(true);
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);

        // Predict player position 0.62s ahead
        const pVel = combat && combat.velocity ? combat.velocity : new THREE.Vector3();
        const predX = THREE.MathUtils.clamp(playerPos.x + pVel.x * 0.62, -18.5, 18.5);
        const predZ = THREE.MathUtils.clamp(playerPos.z + pVel.z * 0.62, -18.5, 18.5);
        let impactY = 0;
        for (const c of this.world.colliders) {
          if (
            c.max.y > 0.05 &&
            c.max.y <= playerPos.y + 1.4 &&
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
      // REACTOR_CORE Signature: Fast pack sprinter discharging a short-range 3.8m electric pulse
      const scuttle = elapsed * 20.0 * slowMult + this.phase;
      this.animParts.spiderLegs.forEach((leg, idx) => {
        leg.piv.rotation.y = Math.sin(scuttle + idx * 1.1) * 0.34;
      });

      if (this.spiderPulseCooldown > 0) {
        this.spiderPulseCooldown -= dt * rateMult;
      }

      if (this.spiderPulseTimer > 0) {
        this.spiderPulseTimer -= dt * rateMult;
        this._steerAndMove(dirToPlayer, this.speed * 0.45 * slowMult, dt);

        const chargePct = 1 - Math.max(0, this.spiderPulseTimer / 0.48);
        this.spiderPulseMesh.visible = true;
        this.spiderPulseMesh.scale.setScalar(0.35 + chargePct * 0.65);
        this.spiderPulseMat.opacity = 0.45 + chargePct * 0.45;

        if (this.spiderPulseTimer <= 0) {
          this.spiderPulseMesh.visible = false;
          this.spiderPulseCooldown = 1.95;
          this.manager.audio.playLightning();
          this.manager.spawnShockwaveRing(
            this.position.clone(),
            this.damage,
            '#e100ff',
            3.9,
            15.5
          );
          const vDelta = Math.abs(playerPos.y - this.position.y);
          if (dist <= 3.85 && vDelta < 1.8 && combat && !combat.isDead) {
            combat.takePlayerDamage(this.damage, this.position);
          }
        }
      } else {
        this.spiderPulseMesh.visible = false;
        if (dist > 1.7) {
          const zig = Math.sin(elapsed * 5.2 + this.phase) * 0.28;
          const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);
          this._steerAndMove(
            dirToPlayer.clone().addScaledVector(side, zig).normalize(),
            this.speed * slowMult,
            dt
          );
        } else {
          this._updateGroundElevation(dt);
          this._resolveDepenetration();
        }

        const vDelta = Math.abs(playerPos.y - this.position.y);
        if (dist <= 3.65 && vDelta < 1.9 && this.spiderPulseCooldown <= 0) {
          this.spiderPulseTimer = 0.48;
        }
      }
    } else if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      const stride = elapsed * 14 * slowMult + this.phase;
      const legs = this.animParts.legs;
      legs[0].rotation.x = Math.sin(stride) * 0.55;
      legs[1].rotation.x = Math.sin(stride + Math.PI) * 0.55;
      legs[2].rotation.x = Math.sin(stride + Math.PI) * 0.55;
      legs[3].rotation.x = Math.sin(stride) * 0.55;

      if (this.lungeTimer > 0) {
        this.lungeTimer -= dt;
        this._steerAndMove(dirToPlayer, this.speed * 1.95 * slowMult, dt);
      } else if (dist > 1.85) {
        const zig = Math.sin(elapsed * 3.5 + this.phase) * 0.24;
        const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);
        const moveDir = dirToPlayer.clone().addScaledVector(side, zig).normalize();
        this._steerAndMove(moveDir, this.speed * slowMult, dt);
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
      }

      this.attackCooldown -= dt * rateMult;
      if (dist < 4.6 && dist > 2.0 && this.attackCooldown <= 0.35 && this.lungeTimer <= 0) {
        this.lungeTimer = 0.22;
      }

      const verticalDelta = Math.abs(playerPos.y - this.position.y);
      if (dist <= 2.2 && verticalDelta < 1.8 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.05;
        this.animParts.head.rotation.x = 0.38;
        if (combat && !combat.isDead) {
          combat.takePlayerDamage(this.damage, this.position);
        }
      } else {
        this.animParts.head.rotation.x = THREE.MathUtils.lerp(
          this.animParts.head.rotation.x,
          0,
          Math.min(1, dt * 10)
        );
      }
    } else if (this.type === ENEMY_TYPES.LASER_TURRET) {
      this.root.updateMatrixWorld(true);
      const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);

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
      const walkPhase = elapsed * 5.2 * slowMult + this.phase;
      if (dist > 5.5) {
        this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
        this.animParts.legL.rotation.x = Math.sin(walkPhase) * 0.36;
        this.animParts.legR.rotation.x = Math.sin(walkPhase + Math.PI) * 0.36;
        this.bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.08;
      } else {
        this._updateGroundElevation(dt);
        this._resolveDepenetration();
        this.animParts.legL.rotation.x = 0;
        this.animParts.legR.rotation.x = 0;
      }

      this.attackCooldown -= dt * rateMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.2;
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
        this.animParts.armL.rotation.x = THREE.MathUtils.lerp(0, -1.55, progress);
        this.animParts.armR.rotation.x = THREE.MathUtils.lerp(0, -1.55, progress);
        this.animParts.legL.rotation.x = 0;
        this.animParts.legR.rotation.x = 0;

        this.slamTelegraphMesh.visible = true;
        this.slamTelegraphMesh.scale.setScalar(0.55 + progress * 0.75);
        this.slamTelegraphMat.opacity =
          progress > 0.72 ? (Math.sin(elapsed * 48) > 0 ? 0.88 : 0.25) : 0.45 + progress * 0.3;

        if (this.slamTelegraphTimer <= 0) {
          this.slamTelegraphMesh.visible = false;
          this.animParts.armL.rotation.x = 0.42;
          this.animParts.armR.rotation.x = 0.42;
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
        this.animParts.armL.rotation.x = THREE.MathUtils.lerp(
          this.animParts.armL.rotation.x,
          0,
          Math.min(1, dt * 7)
        );
        this.animParts.armR.rotation.x = THREE.MathUtils.lerp(
          this.animParts.armR.rotation.x,
          0,
          Math.min(1, dt * 7)
        );

        const walkPhase = elapsed * 4.4 * slowMult + this.phase;
        if (dist > 6.8) {
          this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
          this.animParts.legL.rotation.x = Math.sin(walkPhase) * 0.32;
          this.animParts.legR.rotation.x = Math.sin(walkPhase + Math.PI) * 0.32;
          this.bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.09;
        } else {
          this._updateGroundElevation(dt);
          this._resolveDepenetration();
          this.animParts.legL.rotation.x = 0;
          this.animParts.legR.rotation.x = 0;
        }

        this.slamCooldown -= dt * slowMult;
        if (this.slamCooldown <= 0 && dist < 19.0) {
          this.slamTelegraphTimer = 1.15;
        }

        this.attackCooldown -= dt * slowMult;
        if (this.attackCooldown <= 0 && this.slamTelegraphTimer <= 0) {
          this.attackCooldown = this.isShielded() ? 2.3 : 1.8;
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

    this.root.position.copy(this.position);
  }

  dispose() {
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

    this.enemyGroup = new THREE.Group();
    this.world.scene.add(this.enemyGroup);

    this.enemies = [];
    this.projectiles = [];
    this.mortarShells = [];
    this.volatileBombs = [];
    this.warpBeams = [];
    this.shockwaves = [];
    this.shatterCubes = [];

    // Phase 4.5 Staggered 2-Wave state (Depth 4+)
    this._pendingWave2Specs = [];
    this._waveContext = { depth: 1, biomeAccent: '#1e78ff', biomeKey: 'DATA_VAULT' };
    this._currentWave = 1;
    this._totalWaves = 1;

    this._sharedCubeGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    this._sharedProjGeom = new THREE.BoxGeometry(1, 1, 1);
  }

  clearAll() {
    for (const e of this.enemies) {
      e.dispose();
    }
    this.enemies.length = 0;
    this._pendingWave2Specs.length = 0;
    this._currentWave = 1;
    this._totalWaves = 1;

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

  getWaveStatus() {
    return {
      currentWave: this._currentWave,
      totalWaves: this._totalWaves,
      pendingWave2Count: this._pendingWave2Specs.length,
    };
  }

  /**
   * Includes queued Wave 2 reinforcements so `_checkRoomClear()` never triggers before Wave 2 clears!
   */
  getAliveCount() {
    return this.enemies.length + this._pendingWave2Specs.length;
  }

  /**
   * Verifies candidate spawn position has zero AABB overlap with world geometry/hazards,
   * solid deck support when elevated, spacing from other enemies, and `>= minClearance` (10m) from player.
   */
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
    const arenaLimit = 19.6 - pad;

    if (
      pos.x < -arenaLimit ||
      pos.x > arenaLimit ||
      pos.z < -arenaLimit ||
      pos.z > arenaLimit
    ) {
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

    if (!isFlying && pos.y > 0.1) {
      let hasSupport = false;
      const footCheck = Math.min(0.55, base.radius * 0.65);
      for (const col of this.world.colliders) {
        if (
          Math.abs(col.max.y - pos.y) <= 0.09 &&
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

  /**
   * Selects a randomized spawn position from the room's 16+ dynamic `world.spawnNodes`
   * respecting `>= 10.0m` player clearance and zone/flank preferences.
   */
  _pickDynamicSpawnNode(type, placedList, playerPos, options = {}) {
    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const minClearance = options.minClearance ?? DIFFICULTY_SCALING.minPlayerSpawnClearance;
    const preferFlanks = Boolean(options.preferFlanks);
    const preferredSide = options.preferredSide || null;

    const rawNodes =
      this.world.spawnNodes && this.world.spawnNodes.length > 0
        ? [...this.world.spawnNodes]
        : [];
    shuffleInPlace(rawNodes);

    // Score & order randomized nodes by archetype / Wave-2 flank preference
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

    // Pass 1: Strict >= 10.0m clearance against dynamic spawnNodes
    for (const clearance of [minClearance, 7.8]) {
      for (const node of rawNodes) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const j = attempt === 0 ? 0 : 0.65;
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

      // Pass 2: Wide randomized arena floor sampling at current clearance
      for (let sample = 0; sample < 56; sample++) {
        const cand = new THREE.Vector3(
          (Math.random() - 0.5) * 32,
          0,
          -14 + Math.random() * 22
        );
        if (this._isSpawnPositionValid(cand, type, placedList, playerPos, clearance)) {
          placedList.push({ pos: cand.clone(), radius: base.radius });
          return cand;
        }
      }
    }

    // Far-corner fallback opposite player
    const fx = playerPos.x >= 0 ? -15.5 : 15.5;
    const fz = playerPos.z >= 0 ? -12.0 : 8.5;
    const fallback = new THREE.Vector3(fx, 0, fz);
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

  _rollEliteAffixForDepth(depth, forcedAffix = null) {
    if (forcedAffix && ELITE_AFFIXES[forcedAffix]) {
      return forcedAffix;
    }
    if (depth < DIFFICULTY_SCALING.eliteAffixStartDepth) return null;
    // 25% at Depth 4 scaling smoothly up to 40% at Depth 10+
    const chance = Math.min(0.4, 0.25 + (depth - 4) * 0.025);
    if (Math.random() < chance) {
      return ELITE_AFFIX_IDS[Math.floor(Math.random() * ELITE_AFFIX_IDS.length)];
    }
    return null;
  }

  /**
   * Spawns a 0.8s Holographic Warp-In Beam & floor materialization ring at `pos`.
   */
  spawnWarpInBeam(pos, colorHex = '#00f2ff', height = 4.6) {
    const group = new THREE.Group();
    group.position.copy(pos);
    this.enemyGroup.add(group);

    const col = new THREE.Color(colorHex);
    const cylGeom = new THREE.CylinderGeometry(0.18, 0.72, height, 10, 1, true);
    const cylMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cyl = new THREE.Mesh(cylGeom, cylMat);
    cyl.position.y = height * 0.5;
    group.add(cyl);

    const ringGeom = new THREE.RingGeometry(0.45, 0.95, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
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
      spec.affixId
    );
    if (this.world.isOverclockActive) {
      enemy.applyOverclock();
    }
    this.enemies.push(enemy);
    const beamHex = enemy.affix ? enemy.affix.color : enemy.accentHex;
    this.spawnWarpInBeam(pos, beamHex, Math.max(3.8, enemy.height + 1.8));
    return enemy;
  }

  /**
   * Spawns a Sector Boss every 5th Depth OR biome-specific dynamic waves (split into
   * 2 staggered waves from Depth 4+ so players cannot camp one corner!).
   */
  spawnWaveForDepth(
    depth,
    biomeAccent = '#1e78ff',
    playerSpawnPos = new THREE.Vector3(0, 0, 15.5),
    biomeKeyOverride = null
  ) {
    this.clearAll();
    const biomeKey = biomeKeyOverride || this.world.currentBiomeKey || 'DATA_VAULT';
    this._waveContext = { depth, biomeAccent, biomeKey };
    const placedList = [];

    // Every 5th Depth: Sector Boss Encounter!
    if (depth % 5 === 0) {
      let bossPos = new THREE.Vector3(0, 0, -1.5);
      for (const anchor of BOSS_COURT_ANCHORS) {
        if (this._isSpawnPositionValid(anchor, ENEMY_TYPES.SECTOR_BOSS, placedList, playerSpawnPos, 9.0)) {
          bossPos = anchor.clone();
          break;
        }
      }
      const boss = new VoxelEnemy(
        this,
        ENEMY_TYPES.SECTOR_BOSS,
        depth,
        bossPos,
        biomeAccent,
        null
      );
      this.enemies.push(boss);
      this.spawnWarpInBeam(bossPos, boss.accentHex, 6.5);
      return this.getAliveCount();
    }

    const urlAffix =
      typeof window !== 'undefined'
        ? (new URLSearchParams(window.location.search).get('affix') || '').toUpperCase()
        : '';
    const forcedAffix = ELITE_AFFIXES[urlAffix] ? urlAffix : null;

    // Build full room enemy roster from biome-specific table + Room Elite(s)
    const specs = [];
    const eliteCount = depth >= 7 ? 2 : 1;
    for (let e = 0; e < eliteCount; e++) {
      specs.push({
        type: ENEMY_TYPES.HEAVY_GOLEM,
        affixId: this._rollEliteAffixForDepth(depth, forcedAffix),
      });
    }

    const baseSlots = Math.min(12, 5 + Math.floor(depth * 0.95));
    for (let i = 0; i < baseSlots; i++) {
      const rolledType = this._rollBiomeEnemyType(biomeKey);
      specs.push({
        type: rolledType,
        affixId: this._rollEliteAffixForDepth(depth, i === 0 ? forcedAffix : null),
      });
      // Shock Spiders hunt in packs: rolling a Shock Spider adds an extra pack mate!
      if (rolledType === ENEMY_TYPES.SHOCK_SPIDER && specs.length < 16) {
        specs.push({
          type: ENEMY_TYPES.SHOCK_SPIDER,
          affixId: this._rollEliteAffixForDepth(depth, null),
        });
      }
    }

    // Guarantee at least 25% Elite Affix presence at Depth 4+ (so RNG streaks never produce 0 affixes)
    if (depth >= DIFFICULTY_SCALING.eliteAffixStartDepth) {
      const minAffixed = Math.max(2, Math.ceil(specs.length * 0.25));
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

    // guarantee at least 1 non-Orb ally whenever an AEGIS_ORB is in a wave
    const ensureOrbHasAlly = (waveArr) => {
      if (
        waveArr.length > 0 &&
        waveArr.every((s) => s.type === ENEMY_TYPES.AEGIS_ORB)
      ) {
        waveArr[waveArr.length - 1].type = ENEMY_TYPES.HOVER_DRONE;
      }
    };

    // Depth 4+: Split into 2 Staggered Waves (~60% Wave 1, ~40% Wave 2 flank surge)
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
   * Triggers Staggered Wave 2 when Wave 1 drops to <= 2 living enemies, warping reinforcements
   * onto opposite flanks (>= 10m from player) with a rift chime!
   */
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

    // Choose opposite flank(s) relative to player's current X coordinate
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

  /**
   * Spawns a Slag Bombardier arcing molten mortar shell + glowing orange 1.2s ground-impact warning ring.
   */
  spawnMortarShell(startPos, targetGroundPos, damage, flightDuration = 1.2) {
    const blastRadius = 3.4;
    const geoms = [];
    const mats = [];

    // Parabolic molten voxel bomb
    const shellGeom = new THREE.OctahedronGeometry(0.28, 0);
    const shellMat = new THREE.MeshBasicMaterial({ color: 0xff6a00 });
    const shellMesh = new THREE.Mesh(shellGeom, shellMat);
    shellMesh.position.copy(startPos);
    this.enemyGroup.add(shellMesh);
    geoms.push(shellGeom);
    mats.push(shellMat);

    // Ground-impact warning ring + expanding inner fill disc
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

  /**
   * Spawns a VOLATILE Elite Affix 1.2s telegraphed plasma detonation on enemy death!
   */
  spawnVolatileDeathBomb(groundPos, damage) {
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
      hitPlayer: maxRadius <= 4.2, // Short-range visual ring for Shock Spider handles its own direct pulse check
    });
  }

  spawnEnemyProjectile(origin, targetPos, speed, damage, colorHex, size = 0.16) {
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

    this.spawnShatterBurst(
      center,
      dropPos.y,
      accent,
      isBoss ? 26 : isElite ? 18 : 14,
      isBoss || isElite
    );

    // VOLATILE Elite Affix: telegraphed 1.2s plasma detonation on death!
    if (wasVolatile) {
      this.spawnVolatileDeathBomb(dropPos, volatileDmg);
    }

    enemy.dispose();
    this.audio.playShoot('scatter');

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

    // 1. Update active enemies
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

    // 1b. Check if Staggered Wave 2 reinforcements should warp in (<= 2 Wave 1 hostiles remaining)
    this._triggerStaggeredWave2IfReady(playerPos);

    // 1c. Update 0.8s Holographic Warp-In Beams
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
        wb.mats[1].opacity = ratio * 0.88;
        wb.cyl.scale.set(ratio, 1, ratio);
        wb.ring.scale.setScalar(0.7 + (1 - ratio) * 0.85);
      }
    }

    // 2. Update Slag Bombardier Arcing Molten Mortar Shells & 1.2s Warning Rings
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

    // 2b. Update VOLATILE Elite Affix 1.2s Telegraphed Plasma Death Detonations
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

    // 3. Update Boss Ground-Slam & Shock Spider Shockwave Rings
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

    // 4. Update enemy projectiles (remove hit projectile BEFORE takePlayerDamage)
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

    // 5. Update gravity-affected voxel death shatter cubes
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
