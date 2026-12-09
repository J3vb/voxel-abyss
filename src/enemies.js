/**
 * src/enemies.js
 * Procedural 3D cyber-voxel enemy system with 4 distinct archetypes, animations,
 * collider-validated spawning, smart obstacle flanking/depenetration, & AI:
 * 1) Hover Drone       - Fast aerial scout with spinning thruster wings; strafes & fires plasma bolts
 * 2) Stalker Hound     - Low, fast 4-legged voxel beast with glowing eyes; flanks obstacles & lunges
 * 3) Laser Turret      - Armored node (floor or elevated deck) that telegraphs a laser sight before firing
 * 4) Heavy Cyber-Golem - Tall armored room Elite juggernaut with shoulder pads & heavy plasma cannon
 *
 * Combat feedback: floating HP bars when damaged, 80ms bright white hit-flash,
 * elemental DoT/slow ticks, and shattering into 14-18 gravity-affected voxel cubes on death.
 *
 * Visual pass: every archetype (and the Boss's Aegis Shield Pylons) now uses an articulated
 * rig from `src/models.js`, animated each frame through `animateRig(...)` (walk cycles, hover
 * bob, thrusters, attack telegraphs, recoil), and death bursts fling the rig's own armour blocks.
 * AI, stats, hit volumes, muzzle points and timings are unchanged.
 */

import * as THREE from 'three';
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
  SECTOR_BOSS: 'SECTOR_BOSS',
});

const BASE_ARCHETYPES = Object.freeze({
  HOVER_DRONE: {
    name: 'Vesp-04 Hover Drone',
    hp: 68,
    damage: 11,
    speed: 6.4,
    radius: 0.68,
    height: 1.5,
    isElite: false,
    isBoss: false,
    accent: '#00f2ff',
  },
  STALKER_HOUND: {
    name: 'K9-X Stalker Hound',
    hp: 82,
    damage: 16,
    speed: 8.6,
    radius: 0.72,
    height: 1.15,
    isElite: false,
    isBoss: false,
    accent: '#00ff88',
  },
  LASER_TURRET: {
    name: 'Aegis Laser Node',
    hp: 105,
    damage: 24,
    speed: 0,
    radius: 0.72,
    height: 2.1,
    isElite: false,
    isBoss: false,
    accent: '#ff4444',
  },
  HEAVY_GOLEM: {
    name: 'MK-IX Cyber-Golem [ELITE]',
    hp: 310,
    damage: 22,
    speed: 3.5,
    radius: 1.05,
    height: 3.1,
    isElite: true,
    isBoss: false,
    accent: '#ffb800',
  },
  SECTOR_BOSS: {
    name: 'THE CORE WARDEN',
    hp: 940,
    damage: 26,
    speed: 3.1,
    radius: 1.45,
    height: 4.4,
    isElite: true,
    isBoss: true,
    accent: '#ff3d57',
  },
});

function rotateXZ(dir, angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return new THREE.Vector3(dir.x * c - dir.z * s, 0, dir.x * s + dir.z * c);
}

/**
 * Orbiting Shield Crystal Pylon protecting a Sector Boss's Aegis Invulnerability Dome.
 * Implements the standard `enemyTarget` interface so weapons, abilities, and blessings
 * (Chain Lightning, Ricochet Rounds, Auto-Turrets, etc.) seamlessly lock onto and shatter Pylons.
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

    const matCrystal = this._trackMat(createCoreMaterial(0x00f2ff, 2.15));
    const matFrame = this._trackMat(createCarbonMaterial(0x1c2638));
    const matMetal = this._trackMat(createGunmetalMaterial(0x6a7894));
    const matTrim = this._trackMat(createTrimMaterial(0x00f2ff, 0.9, 0x00c8ff));
    this.matFlashWhite = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    // Articulated Aegis Orb rig: spinning crystal core (weakpoint) inside an armoured shell & orbit ring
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

    // Glowing tether beam linking Pylon to Boss's Aegis Forcefield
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

    // Update tether beam from Pylon to Boss's Aegis heart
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
  constructor(manager, type, depth, spawnPos, biomeAccent) {
    this.manager = manager;
    this.world = manager.world;
    this.type = type;
    this.depth = depth;

    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const hpScale = 1 + (depth - 1) * (base.isBoss ? 0.2 : 0.24);
    const dmgScale = 1 + (depth - 1) * 0.16;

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

    this.isElite = base.isElite;
    this.isBoss = Boolean(base.isBoss);
    this.isOverclocked = false;
    this.maxHp = Math.round(base.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = Math.round(base.damage * dmgScale);
    this.speed = base.speed;
    this.radius = base.radius;
    this.height = base.height;
    this.dead = false;

    this.accentHex = this.isBoss
      ? bossTier % 2 === 1
        ? '#00ff88'
        : '#e100ff'
      : base.isElite
      ? '#ffb800'
      : biomeAccent || base.accent;

    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.phase = Math.random() * Math.PI * 2;
    this.strafeSign = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1.6 + Math.random() * 1.5;

    // Obstacle flanking & anti-stuck state
    this._flankSign = Math.random() < 0.5 ? -1 : 1;
    this._flankCommitTimer = 0;
    this._flankAngle = 0;
    this._lastCheckPos = spawnPos.clone();
    this._progressCheckTimer = 0.35;

    // AI timers
    this.attackCooldown = this.isBoss ? 1.8 : 1.0 + Math.random() * 1.1;
    this.slamCooldown = 3.6;
    this.slamTelegraphTimer = 0;
    this.telegraphTimer = 0;
    this.lungeTimer = 0;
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
    this.root.add(this.bodyGroup);

    // Tracked resources
    this.geometries = [];
    this.materials = [];
    this.textures = [];
    this.hitMeshes = [];
    this.flashable = [];
    this.animParts = {};

    // Shared PBR tiers: matte dark carbon armour, brushed gunmetal, gold elite trim, emissive core
    this.matDarkArmor = this._trackMat(
      createCarbonMaterial(this.isBoss ? 0x161924 : this.isElite ? 0x2a2634 : 0x202838)
    );
    this.matMidSlate = this._trackMat(
      createGunmetalMaterial(this.isBoss ? 0x5b6278 : this.isElite ? 0x74698c : 0x66738d)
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
   * Builds the articulated `src/models.js` rig for this archetype. Muzzle offsets, HP bar heights,
   * weakpoints (heads, visors, reactor cores) and overall hit volumes match the previous models.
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
    };

    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      this.muzzleOffset = new THREE.Vector3(0, 1.65 - 0.18, 0.45);
      this.hpBarHeight = 2.45;
      return;
    }

    if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      this.muzzleOffset = new THREE.Vector3(0, 0.82, 0.85);
      this.hpBarHeight = 1.62;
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
      this.hpBarHeight = 2.25;
      return;
    }

    if (this.type === ENEMY_TYPES.SECTOR_BOSS) {
      // Aegis Invulnerability Forcefield Dome (active until all 3 Shield Crystal Pylons shatter!)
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

      // Floor Ground-Slam Telegraph Warning Ring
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
    this.hpBarHeight = 3.35;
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
    this.hudCanvas.width = 220;
    this.hudCanvas.height = 54;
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
    this.hudSprite.scale.set(this.isElite ? 2.35 : 1.75, this.isElite ? 0.58 : 0.44, 1);
    // Sector Bosses use the dedicated top-of-screen Boss Health Bar
    this.hudSprite.visible = this.isElite && !this.isBoss;
    this.root.add(this.hudSprite);

    this._redrawHpBar();
  }

  _redrawHpBar() {
    if (this.isBoss) return;
    const ctx = this.hudCtx;
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(8, 12, 20, 0.86)';
    ctx.fillRect(4, 4, w - 8, h - 8);
    ctx.strokeStyle = this.isElite ? '#ffb800' : 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillStyle = this.isElite ? '#ffb800' : '#dce8ff';
    ctx.textAlign = 'center';
    ctx.fillText(this.name.toUpperCase(), w * 0.5, 18);

    const bx = 12;
    const by = 27;
    const bw = w - 24;
    const bh = 14;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(bx, by, bw, bh);

    const pct = Math.max(0, Math.min(1, this.hp / this.maxHp));
    ctx.fillStyle = this.isElite ? '#ffb800' : '#ff3d57';
    ctx.fillRect(bx, by, bw * pct, bh);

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

  takeDamage(amount, element = 'KINETIC') {
    if (this.dead) return { killed: false, damage: 0 };

    if (this.isShielded()) {
      if (this.shieldDomeMat) {
        this.shieldDomeMat.opacity = 0.45;
      }
      return { killed: false, damage: 0, shielded: true };
    }

    const dmg = Math.max(1, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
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
      return { killed: true, damage: dmg };
    }

    return { killed: false, damage: dmg };
  }

  getCenterWorldPos() {
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      return this.position.clone().add(new THREE.Vector3(0, 1.65, 0));
    }
    return this.position.clone().add(new THREE.Vector3(0, this.height * 0.56, 0));
  }

  /**
   * Vertical obstacle test band for this enemy:
   * - Hover Drones fly at Y ~ 1.65m, clearing 1.15m low cover blocks while colliding cleanly
   *   against 1.8m+ platforms, 2.4m decks, and 10.6m pillars/reactor cores.
   * - Ground units check everything rising > 0.08m above their floor plane (including 0.30m ramp steps & plinths).
   */
  _getCollisionYBand() {
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      return { minY: 1.35, maxY: 2.55 };
    }
    return {
      minY: this.position.y + 0.08,
      maxY: this.position.y + this.height,
    };
  }

  _isBlockedAt(nx, nz, extraMargin = 0.06) {
    const r = this.radius + extraMargin;
    const halfArena = 20.8 - r;
    if (nx < -halfArena || nx > halfArena || nz < -halfArena || nz > halfArena) {
      return true;
    }

    const { minY, maxY } = this._getCollisionYBand();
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
   * Pushes the enemy cleanly out of any overlapping world AABB or neighboring enemy
   * so it can NEVER get wedged or stuck inside pillars, ramps, platforms, or cover blocks.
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
      if (other === this || other.dead) continue;
      if (
        (this.type === ENEMY_TYPES.HOVER_DRONE) !==
        (other.type === ENEMY_TYPES.HOVER_DRONE)
      ) {
        continue;
      }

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

  /**
   * Smart obstacle-aware movement:
   * - Probes ahead along `desiredDir`; when blocked by cover, ramps, pillars, or platforms,
   *   smoothly commits to a flanking tangent angle (`±42°`, `±78°`, `±112°`) to walk around the obstacle.
   * - Slides per-axis and runs `_resolveDepenetration()` so corners never snag.
   */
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

    // If direct/current moveDir hits an obstacle ahead, pick best open flanking whisker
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

    // Per-axis sliding step
    const dx = moveDir.x * stepDist;
    const dz = moveDir.z * stepDist;

    if (!this._isBlockedAt(this.position.x + dx, this.position.z, 0.03)) {
      this.position.x += dx;
    }
    if (!this._isBlockedAt(this.position.x, this.position.z + dz, 0.03)) {
      this.position.z += dz;
    }

    this._resolveDepenetration();

    // Anti-stuck progress watchdog: if trapped in a concave pocket, flip flank side & commit wider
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
    }
    const anim = this._animState;

    // Elemental DoT ticks (BURN / CRYO)
    const slowMult = this.cryoTimer > 0 ? 0.55 : 1.0;
    if (this.cryoTimer > 0) this.cryoTimer -= dt;

    if (this.burnTimer > 0) {
      this.burnTimer -= dt;
      this.burnTickAccum += dt;
      if (this.burnTickAccum >= 0.48) {
        this.burnTickAccum = 0;
        const tickDmg = Math.max(2, Math.round(this.burnDps * 0.5));
        const res = this.takeDamage(tickDmg, 'KINETIC');
        if (combat) {
          combat.spawnFloatingDamageNumber(
            this.getCenterWorldPos(),
            tickDmg,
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

      // Obstacle-aware flight so Drones never fly inside pillars, decks, or reactor cores!
      this._steerAndMove(wishDir, this.speed * slowMult, dt);

      this.attackCooldown -= dt * slowMult;
      anim.telegraph = THREE.MathUtils.clamp((0.45 - this.attackCooldown) / 0.45, 0, 1);
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 1.65 + Math.random() * 0.6;
        anim.fireImpulse = 1;
        this.root.updateMatrixWorld(true);
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
        this.manager.spawnEnemyProjectile(
          muzzleWorld,
          playerAimPos,
          21.0,
          this.damage,
          this.accentHex,
          0.14
        );
      }
    } else if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      anim.moveSpeed = this.lungeTimer > 0 ? 1.6 : dist > 1.85 ? 1 : 0;
      anim.telegraph =
        dist < 4.6 ? THREE.MathUtils.clamp((0.6 - this.attackCooldown) / 0.6, 0, 1) : 0;

      if (this.lungeTimer > 0) {
        this.lungeTimer -= dt;
        this._steerAndMove(dirToPlayer, this.speed * 1.95 * slowMult, dt);
      } else if (dist > 1.85) {
        const zig = Math.sin(elapsed * 3.5 + this.phase) * 0.24;
        const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);
        const moveDir = dirToPlayer.clone().addScaledVector(side, zig).normalize();
        this._steerAndMove(moveDir, this.speed * slowMult, dt);
      } else {
        this._resolveDepenetration();
      }

      this.attackCooldown -= dt * slowMult;
      if (dist < 4.6 && dist > 2.0 && this.attackCooldown <= 0.35 && this.lungeTimer <= 0) {
        this.lungeTimer = 0.22;
      }

      const verticalDelta = Math.abs(playerPos.y - this.position.y);
      if (dist <= 2.2 && verticalDelta < 1.8 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.05;
        anim.fireImpulse = 1;
        if (combat && !combat.isDead) {
          combat.takePlayerDamage(this.damage, this.position);
        }
      }
    } else if (this.type === ENEMY_TYPES.LASER_TURRET) {
      this.root.updateMatrixWorld(true);
      const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
      anim.aimPitch = Math.atan2(playerAimPos.y - muzzleWorld.y, dist);
      anim.telegraph = this.telegraphTimer > 0 ? 1 - this.telegraphTimer / 0.95 : 0;

      if (this.telegraphTimer > 0) {
        this.telegraphTimer -= dt * slowMult;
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
          this.attackCooldown = 2.4 + Math.random() * 0.6;
          this.manager.spawnEnemyProjectile(
            muzzleWorld,
            playerAimPos,
            42.0,
            this.damage,
            '#ff3b3b',
            0.16
          );
        }
      } else {
        this.sightBeam.visible = false;
        this.attackCooldown -= dt * slowMult;
        if (this.attackCooldown <= 0 && dist < 36) {
          this.telegraphTimer = 0.95;
        }
      }
    } else if (this.type === ENEMY_TYPES.HEAVY_GOLEM) {
      if (dist > 5.5) {
        this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
        anim.moveSpeed = 1;
      } else {
        this._resolveDepenetration();
        anim.moveSpeed = 0;
      }

      this.attackCooldown -= dt * slowMult;
      anim.telegraph = THREE.MathUtils.clamp((0.6 - this.attackCooldown) / 0.6, 0, 1);
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.25;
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
            18.5,
            this.damage,
            '#ffb800',
            0.22
          );
        }
      }
    } else if (this.type === ENEMY_TYPES.SECTOR_BOSS) {
      // Update rotating Shield Crystal Pylons & Aegis Forcefield Dome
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

      // Ground-Slam Telegraph & Execution (player must Jump or Dash over expanding shockwave ring!)
      if (this.slamTelegraphTimer > 0) {
        this.slamTelegraphTimer -= dt * slowMult;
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
          this.slamCooldown = 6.2;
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
          this._resolveDepenetration();
          anim.moveSpeed = 0;
        }

        this.slamCooldown -= dt * slowMult;
        if (this.slamCooldown <= 0 && dist < 19.0) {
          this.slamTelegraphTimer = 1.15;
        }

        // Heavy Dual-Cannon Plasma Barrage (5-bolt fan spread)
        this.attackCooldown -= dt * slowMult;
        if (this.attackCooldown <= 0 && this.slamTelegraphTimer <= 0) {
          this.attackCooldown = this.isShielded() ? 2.35 : 1.85;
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
              19.5,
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

// Curated open arena anchors (all verified against world.colliders at spawn time!)
const OPEN_FLOOR_ANCHORS = [
  new THREE.Vector3(-4.6, 0, -9.6),
  new THREE.Vector3(4.6, 0, -9.6),
  new THREE.Vector3(-8.5, 0, 0.0),
  new THREE.Vector3(8.5, 0, 0.0),
  new THREE.Vector3(-4.6, 0, -1.8),
  new THREE.Vector3(4.6, 0, -1.8),
  new THREE.Vector3(-3.8, 0, 7.2),
  new THREE.Vector3(3.8, 0, 7.2),
  new THREE.Vector3(-11.4, 0, 10.8),
  new THREE.Vector3(11.4, 0, 10.8),
  new THREE.Vector3(0.0, 0, 4.2),
];

// Elevated platform vantage anchors for stationary Laser Turrets (perched on top of decks!)
const TURRET_VANTAGE_ANCHORS = [
  new THREE.Vector3(-5.2, 2.4, -14.2),
  new THREE.Vector3(5.2, 2.4, -14.2),
  new THREE.Vector3(-15.5, 1.8, 1.5),
  new THREE.Vector3(15.5, 1.8, 1.5),
  new THREE.Vector3(-4.6, 0, -9.6),
  new THREE.Vector3(4.6, 0, -9.6),
];

const ELITE_FLOOR_ANCHORS = [
  new THREE.Vector3(-4.6, 0, -7.2),
  new THREE.Vector3(4.6, 0, -7.2),
  new THREE.Vector3(0.0, 0, 4.5),
  new THREE.Vector3(-8.5, 0, 0.0),
];

const BOSS_COURT_ANCHORS = [
  new THREE.Vector3(0.0, 0, -1.5),
  new THREE.Vector3(0.0, 0, 2.5),
  new THREE.Vector3(-3.5, 0, -2.5),
  new THREE.Vector3(3.5, 0, -2.5),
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
    this.shockwaves = [];
    this.shatterCubes = [];

    this._sharedCubeGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    this._sharedProjGeom = new THREE.BoxGeometry(1, 1, 1);
  }

  clearAll() {
    for (const e of this.enemies) {
      e.dispose();
    }
    this.enemies.length = 0;

    for (const p of this.projectiles) {
      this.enemyGroup.remove(p.mesh);
      p.mat.dispose();
    }
    this.projectiles.length = 0;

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

  /**
   * Boosts all living enemies in the current room by +35% speed & damage when Overclock Pylon is activated.
   */
  applyOverclockModifiers() {
    for (const e of this.enemies) {
      if (!e.dead) {
        e.applyOverclock();
      }
    }
  }

  /**
   * Returns live telemetry for the active Sector Boss (if any) to drive the top-of-screen Boss Health Bar.
   */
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

  /**
   * Verifies that a candidate spawn position has zero AABB overlap with any wall, pillar,
   * ramp, platform, cover barricade, reactor column, lava hazard, player spawn, or other enemy.
   */
  _isSpawnPositionValid(pos, type, placedList, playerSpawnPos) {
    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const isFlying = type === ENEMY_TYPES.HOVER_DRONE;
    const pad = base.radius + 0.42;
    const arenaLimit = 19.6 - pad;

    if (
      pos.x < -arenaLimit ||
      pos.x > arenaLimit ||
      pos.z < -arenaLimit ||
      pos.z > arenaLimit
    ) {
      return false;
    }

    // Keep safe buffer around player entry spawn
    const flatPlayerDist = Math.hypot(pos.x - playerSpawnPos.x, pos.z - playerSpawnPos.z);
    if (flatPlayerDist < 6.4) {
      return false;
    }

    const minY = isFlying ? 1.35 : pos.y + 0.08;
    const maxY = isFlying ? 2.6 : pos.y + base.height + 0.1;

    const testBox = new THREE.Box3(
      new THREE.Vector3(pos.x - pad, minY, pos.z - pad),
      new THREE.Vector3(pos.x + pad, maxY, pos.z + pad)
    );

    for (const col of this.world.colliders) {
      if (col.max.y > minY && col.min.y < maxY && testBox.intersectsBox(col)) {
        return false;
      }
    }

    // If elevated (e.g. Turret perched on 1.8m/2.4m deck), verify solid supporting deck underneath
    if (!isFlying && pos.y > 0.1) {
      let hasSupport = false;
      for (const col of this.world.colliders) {
        if (
          Math.abs(col.max.y - pos.y) <= 0.08 &&
          pos.x - 0.55 >= col.min.x &&
          pos.x + 0.55 <= col.max.x &&
          pos.z - 0.55 >= col.min.z &&
          pos.z + 0.55 <= col.max.z
        ) {
          hasSupport = true;
          break;
        }
      }
      if (!hasSupport) return false;
    }

    // Keep ground enemies out of molten lava hazard strips on spawn
    if (!isFlying && this.world.hazardZones) {
      for (const hz of this.world.hazardZones) {
        if (testBox.intersectsBox(hz.box)) {
          return false;
        }
      }
    }

    // Maintain clear spacing from already placed enemies in this wave
    for (const other of placedList) {
      const minSep = base.radius + other.radius + 0.85;
      const dx = pos.x - other.pos.x;
      const dz = pos.z - other.pos.z;
      if (dx * dx + dz * dz < minSep * minSep) {
        return false;
      }
    }

    return true;
  }

  _findValidSpawnPosition(type, preferredPool, seedIndex, placedList, playerSpawnPos) {
    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;

    // 1. Try preferred curated anchors (cycling from seedIndex) with light jitter & zero jitter
    for (let offset = 0; offset < preferredPool.length; offset++) {
      const anchor = preferredPool[(seedIndex + offset) % preferredPool.length];
      for (let attempt = 0; attempt < 5; attempt++) {
        const jScale = attempt === 0 ? 0 : 0.9;
        const candidate = new THREE.Vector3(
          anchor.x + (Math.random() - 0.5) * 2 * jScale,
          anchor.y,
          anchor.z + (Math.random() - 0.5) * 2 * jScale
        );
        if (this._isSpawnPositionValid(candidate, type, placedList, playerSpawnPos)) {
          placedList.push({ pos: candidate.clone(), radius: base.radius });
          return candidate;
        }
      }
    }

    // 2. Fallback: wide arena floor sampling across open coordinates
    for (let sample = 0; sample < 64; sample++) {
      const candidate = new THREE.Vector3(
        (Math.random() - 0.5) * 28,
        0,
        -11 + Math.random() * 21
      );
      if (this._isSpawnPositionValid(candidate, type, placedList, playerSpawnPos)) {
        placedList.push({ pos: candidate.clone(), radius: base.radius });
        return candidate;
      }
    }

    // 3. Guaranteed open mid-south fallback
    const safeFallback = new THREE.Vector3((seedIndex % 2 === 0 ? -1 : 1) * 3.6, 0, 5.5);
    placedList.push({ pos: safeFallback.clone(), radius: base.radius });
    return safeFallback;
  }

  /**
   * Spawns a Sector Boss every 5th Depth (Depth 5, 10, 15...) OR a collider-validated wave + Room Elite.
   */
  spawnWaveForDepth(depth, biomeAccent = '#1e78ff', playerSpawnPos = new THREE.Vector3(0, 0, 15.5)) {
    this.clearAll();
    const placedList = [];

    // Every 5th Depth: Sector Boss Encounter!
    if (depth % 5 === 0) {
      const bossPos = this._findValidSpawnPosition(
        ENEMY_TYPES.SECTOR_BOSS,
        BOSS_COURT_ANCHORS,
        0,
        placedList,
        playerSpawnPos
      );
      const boss = new VoxelEnemy(
        this,
        ENEMY_TYPES.SECTOR_BOSS,
        depth,
        bossPos,
        biomeAccent
      );
      this.enemies.push(boss);
      return this.enemies.length;
    }

    const gruntCount = Math.min(11, 4 + Math.floor(depth * 1.15));
    const eliteCount = depth >= 6 ? 2 : 1;

    // Place Heavy Cyber-Golem Room Elite(s) first so they claim prime unobstructed lanes
    for (let e = 0; e < eliteCount; e++) {
      const pos = this._findValidSpawnPosition(
        ENEMY_TYPES.HEAVY_GOLEM,
        ELITE_FLOOR_ANCHORS,
        e,
        placedList,
        playerSpawnPos
      );
      this.enemies.push(
        new VoxelEnemy(this, ENEMY_TYPES.HEAVY_GOLEM, depth, pos, biomeAccent)
      );
    }

    const gruntTypes = [
      ENEMY_TYPES.HOVER_DRONE,
      ENEMY_TYPES.STALKER_HOUND,
      ENEMY_TYPES.LASER_TURRET,
    ];

    for (let i = 0; i < gruntCount; i++) {
      const type = gruntTypes[i % gruntTypes.length];
      const pool =
        type === ENEMY_TYPES.LASER_TURRET ? TURRET_VANTAGE_ANCHORS : OPEN_FLOOR_ANCHORS;
      const pos = this._findValidSpawnPosition(
        type,
        pool,
        i,
        placedList,
        playerSpawnPos
      );
      this.enemies.push(new VoxelEnemy(this, type, depth, pos, biomeAccent));
    }

    if (this.world.isOverclockActive) {
      this.applyOverclockModifiers();
    }

    return this.enemies.length;
  }

  getAliveCount() {
    return this.enemies.length;
  }

  /**
   * Spawns a telegraphed Sector Boss Ground-Slam Shockwave Ring expanding across the floor.
   * Players can jump (`playerPos.y > origin.y + 0.48`) or dash (`dashActiveTimer > 0`) over it!
   */
  spawnShockwaveRing(origin, damage, colorHex = '#ff3d57') {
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
      radius: 1.2,
      maxRadius: 23.5,
      speed: 13.5,
      damage,
      hitPlayer: false,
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
      life: 3.4,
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
   * Flings the rig's own armour plates, joints and glowing cores as gravity-affected shards.
   */
  spawnRigShatter(rig, floorY, center, maxPieces = 16, isLarge = false) {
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

  /**
   * Shatters a defeated enemy or Sector Boss into gravity-affected bouncing voxel cubes and fires loot/blessing callbacks.
   */
  handleEnemyKilled(enemy) {
    const idx = this.enemies.indexOf(enemy);
    if (idx === -1) return;
    this.enemies.splice(idx, 1);

    const center = enemy.getCenterWorldPos();
    const dropPos = enemy.position.clone();
    const isElite = enemy.isElite;
    const isBoss = Boolean(enemy.isBoss);
    const wasChilled = enemy.cryoTimer > 0;
    const accent = enemy.accentHex;

    this.spawnRigShatter(enemy.rig, dropPos.y, center, isBoss ? 30 : isElite ? 22 : 14, isBoss || isElite);
    this.spawnShatterBurst(
      center,
      dropPos.y,
      accent,
      isBoss ? 12 : isElite ? 8 : 6,
      isBoss || isElite
    );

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
      });
    }
  }

  /**
   * Harvests any enemies marked `.dead` (including cascaded kills from Cryo Shatter / Chain Lightning).
   */
  harvestDeadEnemies() {
    let safety = 32;
    while (safety-- > 0) {
      const deadEnemy = this.enemies.find((e) => e && e.dead);
      if (!deadEnemy) break;
      this.handleEnemyKilled(deadEnemy);
    }
  }

  update(dt, elapsed, combat) {
    if (!combat || combat.isDead) return;
    const playerPos = combat.position;

    // 1. Update active enemies (guarded against re-entrant clearAll on player death!)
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

    // 2. Update Boss Ground-Slam Shockwave Rings (Jump or Dash over to evade!)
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

    // 3. Update enemy projectiles (remove hit projectile BEFORE takePlayerDamage to prevent array splice conflict)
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

    // 4. Update gravity-affected voxel death shatter cubes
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
