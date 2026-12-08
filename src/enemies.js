/**
 * src/enemies.js
 * Procedural 3D cyber-voxel enemy system with 4 distinct archetypes, animations, & AI:
 * 1) Hover Drone       - Fast aerial scout with spinning thruster wings; strafes & fires plasma bolts
 * 2) Stalker Hound     - Low, fast 4-legged voxel beast with glowing eyes; lunges aggressively
 * 3) Laser Turret      - Armored floating/pedestal node that telegraphs a laser sight before firing
 * 4) Heavy Cyber-Golem - Tall armored room Elite juggernaut with shoulder pads & heavy plasma cannon
 *
 * Combat feedback: floating HP bars when damaged, 80ms bright white hit-flash,
 * elemental DoT/slow ticks, and shattering into 14-18 gravity-affected voxel cubes on death.
 */

import * as THREE from 'three';

export const ENEMY_TYPES = Object.freeze({
  HOVER_DRONE: 'HOVER_DRONE',
  STALKER_HOUND: 'STALKER_HOUND',
  LASER_TURRET: 'LASER_TURRET',
  HEAVY_GOLEM: 'HEAVY_GOLEM',
});

const BASE_ARCHETYPES = Object.freeze({
  HOVER_DRONE: {
    name: 'Vesp-04 Hover Drone',
    hp: 68,
    damage: 11,
    speed: 6.4,
    radius: 0.65,
    height: 1.5,
    isElite: false,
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
    accent: '#00ff88',
  },
  LASER_TURRET: {
    name: 'Aegis Laser Node',
    hp: 105,
    damage: 24,
    speed: 0,
    radius: 0.7,
    height: 2.1,
    isElite: false,
    accent: '#ff4444',
  },
  HEAVY_GOLEM: {
    name: 'MK-IX Cyber-Golem [ELITE]',
    hp: 310,
    damage: 22,
    speed: 3.4,
    radius: 1.05,
    height: 3.1,
    isElite: true,
    accent: '#ffb800',
  },
});

class VoxelEnemy {
  constructor(manager, type, depth, spawnPos, biomeAccent) {
    this.manager = manager;
    this.world = manager.world;
    this.type = type;
    this.depth = depth;

    const base = BASE_ARCHETYPES[type] || BASE_ARCHETYPES.HOVER_DRONE;
    const hpScale = 1 + (depth - 1) * 0.24;
    const dmgScale = 1 + (depth - 1) * 0.16;

    this.name = base.name;
    this.isElite = base.isElite;
    this.maxHp = Math.round(base.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = Math.round(base.damage * dmgScale);
    this.speed = base.speed;
    this.radius = base.radius;
    this.height = base.height;
    this.dead = false;

    this.accentHex = base.isElite ? '#ffb800' : biomeAccent || base.accent;
    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.phase = Math.random() * Math.PI * 2;
    this.strafeSign = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1.6 + Math.random() * 1.5;

    // AI timers
    this.attackCooldown = 1.0 + Math.random() * 1.1;
    this.telegraphTimer = 0; // Used by Laser Turret & Golem windups
    this.lungeTimer = 0;
    this.flashTimer = 0;
    this.hitJolt = 0;

    // Elemental status effects
    this.cryoTimer = 0;
    this.burnTimer = 0;
    this.burnTickAccum = 0;
    this.burnDps = 0;

    // Scene Graph
    this.root = new THREE.Group();
    this.root.position.copy(this.position);
    this.manager.enemyGroup.add(this.root);

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    // Materials
    this.geometries = [];
    this.materials = [];
    this.textures = [];
    this.hitMeshes = [];
    this.flashable = [];
    this.animParts = {};

    this.matDarkArmor = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: this.isElite ? 0x2a2634 : 0x202838,
        roughness: 0.52,
        metalness: 0.55,
      })
    );
    this.matMidSlate = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: this.isElite ? 0x3f384d : 0x313d54,
        roughness: 0.45,
        metalness: 0.62,
      })
    );
    this.matCoreGlow = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(this.accentHex),
        emissive: new THREE.Color(this.accentHex),
        emissiveIntensity: 1.75,
        roughness: 0.2,
      })
    );
    this.matFlashWhite = this._trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );

    this._buildArchetypeMesh();
    this._buildFloatingHpBar();
  }

  _trackMat(m) {
    this.materials.push(m);
    return m;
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

  _buildArchetypeMesh() {
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      const hoverY = 1.65;
      const hull = new THREE.Group();
      hull.position.y = hoverY;
      this.bodyGroup.add(hull);
      this.animParts.hull = hull;

      // Central armored sensor pod + glowing optic eye (weakpoint)
      this._addPart(hull, 0.56, 0.42, 0.62, 0, 0, 0, this.matDarkArmor);
      this._addPart(hull, 0.4, 0.16, 0.46, 0, 0.25, 0, this.matMidSlate);
      this._addPart(hull, 0.26, 0.2, 0.66, 0, 0.02, 0.03, this.matCoreGlow, true);

      // Twin under-slung plasma emitters
      this._addPart(hull, 0.12, 0.12, 0.36, -0.18, -0.22, 0.22, this.matMidSlate);
      this._addPart(hull, 0.12, 0.12, 0.36, 0.18, -0.22, 0.22, this.matMidSlate);

      // Left & Right Spinning Thruster Wing Pods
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
      this.hpBarHeight = 2.45;
      return;
    }

    if (this.type === ENEMY_TYPES.STALKER_HOUND) {
      // Sleek aggressive 4-legged cyber-wolf (inspired by Alien Sanctum hound reference)
      this._addPart(this.bodyGroup, 0.56, 0.44, 1.08, 0, 0.66, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.42, 0.14, 0.86, 0, 0.92, -0.04, this.matMidSlate);
      // Glowing spine ridge
      this._addPart(this.bodyGroup, 0.12, 0.08, 0.78, 0, 0.98, -0.04, this.matCoreGlow);

      // Angular snout head + glowing eyes & fangs (weakpoint)
      const head = new THREE.Group();
      head.position.set(0, 0.82, 0.66);
      this.bodyGroup.add(head);
      this._addPart(head, 0.44, 0.36, 0.46, 0, 0, 0, this.matDarkArmor, true);
      this._addPart(head, 0.32, 0.2, 0.34, 0, -0.08, 0.26, this.matMidSlate, true);
      this._addPart(head, 0.38, 0.1, 0.16, 0, 0.08, 0.2, this.matCoreGlow, true);
      this.animParts.head = head;

      // Tail blade
      const tail = this._addPart(this.bodyGroup, 0.1, 0.1, 0.55, 0, 0.85, -0.72, this.matMidSlate);
      tail.rotation.x = 0.4;

      // 4 articulated voxel legs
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
      this.hpBarHeight = 1.62;
      return;
    }

    if (this.type === ENEMY_TYPES.LASER_TURRET) {
      // Heavy tripod base + rotating gimbal laser turret head
      this._addPart(this.bodyGroup, 1.15, 0.24, 1.15, 0, 0.12, 0, this.matDarkArmor);
      this._addPart(this.bodyGroup, 0.72, 0.75, 0.72, 0, 0.6, 0, this.matMidSlate);

      const gimbal = new THREE.Group();
      gimbal.position.set(0, 1.38, 0);
      this.bodyGroup.add(gimbal);
      this.animParts.gimbal = gimbal;

      this._addPart(gimbal, 0.78, 0.62, 0.82, 0, 0, 0, this.matDarkArmor);
      // Glowing targeting lens (weakpoint)
      this._addPart(gimbal, 0.34, 0.34, 0.2, 0, 0.06, 0.42, this.matCoreGlow, true);
      // Long precision rail barrel
      this._addPart(gimbal, 0.18, 0.18, 0.78, 0, -0.1, 0.58, this.matMidSlate);

      // Telegraph Laser Sight Line (attached to scene fxGroup so it aims cleanly in world space)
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

    // HEAVY_GOLEM (Room Elite Juggernaut Mech)
    // Articulated chunky legs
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

    // Pelvis & Massive Armored Torso + Glowing Reactor Core
    this._addPart(this.bodyGroup, 1.05, 0.32, 0.65, 0, 1.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 1.44, 1.05, 0.88, 0, 1.84, 0, this.matDarkArmor);
    this._addPart(this.bodyGroup, 0.46, 0.42, 0.94, 0, 1.88, 0.02, this.matCoreGlow, true);

    // Towering Stepped Shoulder Pads (Pauldrons)
    this._addPart(this.bodyGroup, 0.54, 0.56, 0.78, -0.98, 2.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.54, 0.56, 0.78, 0.98, 2.16, 0, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.58, 0.1, 0.82, -0.98, 2.46, 0, this.matCoreGlow);
    this._addPart(this.bodyGroup, 0.58, 0.1, 0.82, 0.98, 2.46, 0, this.matCoreGlow);

    // Left shield-fist arm + Right Heavy Plasma Cannon arm
    this._addPart(this.bodyGroup, 0.38, 0.88, 0.42, -0.98, 1.48, 0.14, this.matDarkArmor);
    this._addPart(this.bodyGroup, 0.42, 0.52, 0.98, 0.98, 1.56, 0.36, this.matMidSlate);
    this._addPart(this.bodyGroup, 0.22, 0.22, 0.45, 0.98, 1.56, 0.96, this.matCoreGlow);

    // Recessed Juggernaut Helmet + Glowing Visor Slit (Weakpoint!)
    this._addPart(this.bodyGroup, 0.68, 0.52, 0.62, 0, 2.58, 0.04, this.matDarkArmor, true);
    this._addPart(this.bodyGroup, 0.52, 0.16, 0.68, 0, 2.6, 0.06, this.matCoreGlow, true);

    this.muzzleOffset = new THREE.Vector3(0.98, 1.56, 1.1);
    this.hpBarHeight = 3.35;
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
    // Only display crisp floating HP bar once damaged (or always for Room Elites)
    this.hudSprite.visible = this.isElite;
    this.root.add(this.hudSprite);

    this._redrawHpBar();
  }

  _redrawHpBar() {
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
    if (element === 'CRYO') {
      this.cryoTimer = 2.6;
    } else if (element === 'BURN') {
      this.burnTimer = 2.4;
      this.burnDps = Math.max(4, Math.round(baseDamage * 0.32));
    }
  }

  takeDamage(amount, element = 'KINETIC') {
    if (this.dead) return { killed: false, damage: 0 };

    const dmg = Math.max(1, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
    this.hudSprite.visible = true;
    this._redrawHpBar();

    this.applyElementalEffect(element, dmg);

    // 80ms bright white hit-flash
    this.flashTimer = 0.08;
    this.hitJolt = 0.14;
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
    return this.position.clone().add(new THREE.Vector3(0, this.height * 0.6, 0));
  }

  _moveHorizontalWithObstacles(dx, dz) {
    const halfArena = 21.2 - this.radius;
    const nextX = THREE.MathUtils.clamp(this.position.x + dx, -halfArena, halfArena);
    const probeX = new THREE.Box3(
      new THREE.Vector3(nextX - this.radius, 0.25, this.position.z - this.radius),
      new THREE.Vector3(nextX + this.radius, 1.9, this.position.z + this.radius)
    );
    let blockedX = false;
    for (const col of this.world.colliders) {
      if (col.max.y > 0.6 && probeX.intersectsBox(col)) {
        blockedX = true;
        break;
      }
    }
    if (!blockedX) this.position.x = nextX;

    const nextZ = THREE.MathUtils.clamp(this.position.z + dz, -halfArena, halfArena);
    const probeZ = new THREE.Box3(
      new THREE.Vector3(this.position.x - this.radius, 0.25, nextZ - this.radius),
      new THREE.Vector3(this.position.x + this.radius, 1.9, nextZ + this.radius)
    );
    let blockedZ = false;
    for (const col of this.world.colliders) {
      if (col.max.y > 0.6 && probeZ.intersectsBox(col)) {
        blockedZ = true;
        break;
      }
    }
    if (!blockedZ) this.position.z = nextZ;
  }

  update(dt, elapsed, playerPos, combat) {
    if (this.dead) return;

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

    // Face player smoothly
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
      const moveVec = strafeVec
        .addScaledVector(dirToPlayer, radialPush)
        .normalize()
        .multiplyScalar(this.speed * slowMult * dt);

      // Drones fly above low cover, clamp inside arena walls
      const halfArena = 20.5;
      this.position.x = THREE.MathUtils.clamp(this.position.x + moveVec.x, -halfArena, halfArena);
      this.position.z = THREE.MathUtils.clamp(this.position.z + moveVec.z, -halfArena, halfArena);

      this.attackCooldown -= dt * slowMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 1.65 + Math.random() * 0.6;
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
      // Quadruped gallop animation
      const stride = elapsed * 14 * slowMult + this.phase;
      const legs = this.animParts.legs;
      legs[0].rotation.x = Math.sin(stride) * 0.55;
      legs[1].rotation.x = Math.sin(stride + Math.PI) * 0.55;
      legs[2].rotation.x = Math.sin(stride + Math.PI) * 0.55;
      legs[3].rotation.x = Math.sin(stride) * 0.55;

      if (this.lungeTimer > 0) {
        this.lungeTimer -= dt;
        const step = this.speed * 2.05 * slowMult * dt;
        this._moveHorizontalWithObstacles(dirToPlayer.x * step, dirToPlayer.z * step);
      } else if (dist > 1.85) {
        const zig = Math.sin(elapsed * 3.5 + this.phase) * 0.28;
        const side = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);
        const moveDir = dirToPlayer.clone().addScaledVector(side, zig).normalize();
        const step = this.speed * slowMult * dt;
        this._moveHorizontalWithObstacles(moveDir.x * step, moveDir.z * step);
      }

      this.attackCooldown -= dt * slowMult;
      if (dist < 4.8 && dist > 2.0 && this.attackCooldown <= 0.35 && this.lungeTimer <= 0) {
        this.lungeTimer = 0.24;
      }

      if (dist <= 2.15 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.05;
        this.animParts.head.rotation.x = 0.38;
        if (combat) {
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
      const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);

      if (this.telegraphTimer > 0) {
        this.telegraphTimer -= dt * slowMult;
        // Show thin telegraph laser sight beam locking onto player position
        this.sightBeam.visible = true;
        const delta = new THREE.Vector3().subVectors(playerAimPos, muzzleWorld);
        const len = Math.max(0.2, delta.length());
        this.sightBeam.scale.set(1, 1, len);
        this.sightBeam.position.copy(muzzleWorld).addScaledVector(delta, 0.5);
        this.sightBeam.lookAt(playerAimPos);
        // Rapid flash right before firing
        this.sightMat.opacity =
          this.telegraphTimer < 0.25
            ? (Math.sin(elapsed * 55) > 0 ? 0.95 : 0.2)
            : 0.65;

        if (this.telegraphTimer <= 0) {
          this.sightBeam.visible = false;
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
        if (this.attackCooldown <= 0 && dist < 34) {
          this.telegraphTimer = 0.95;
        }
      }
    } else if (this.type === ENEMY_TYPES.HEAVY_GOLEM) {
      // Heavy stomping mech walk cycle
      const walkPhase = elapsed * 5.2 * slowMult + this.phase;
      if (dist > 5.5) {
        const step = this.speed * slowMult * dt;
        this._moveHorizontalWithObstacles(dirToPlayer.x * step, dirToPlayer.z * step);
        this.animParts.legL.rotation.x = Math.sin(walkPhase) * 0.36;
        this.animParts.legR.rotation.x = Math.sin(walkPhase + Math.PI) * 0.36;
        this.bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.08;
      } else {
        this.animParts.legL.rotation.x = 0;
        this.animParts.legR.rotation.x = 0;
      }

      this.attackCooldown -= dt * slowMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.25;
        const muzzleWorld = this.muzzleOffset.clone().applyMatrix4(this.root.matrixWorld);
        // Fires a 3-orb heavy plasma fan spread!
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
    }

    this.root.position.copy(this.position);
  }

  dispose() {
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

export class EnemyManager {
  constructor(world, audio, onEnemyKilledCallback = null) {
    this.world = world;
    this.audio = audio;
    this.onEnemyKilledCallback = onEnemyKilledCallback;

    this.enemyGroup = new THREE.Group();
    this.world.scene.add(this.enemyGroup);

    this.enemies = [];
    this.projectiles = [];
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

    for (const c of this.shatterCubes) {
      this.enemyGroup.remove(c.mesh);
      c.mat.dispose();
    }
    this.shatterCubes.length = 0;
  }

  /**
   * Spawns a scaled wave of procedural voxel enemies + Room Elite for the given dungeon depth.
   */
  spawnWaveForDepth(depth, biomeAccent = '#1e78ff') {
    this.clearAll();

    // Progressive enemy count scaling with Depth (Depth 1 = 5 enemies incl. 1 Elite; scales up smoothly)
    const gruntCount = Math.min(11, 4 + Math.floor(depth * 1.15));
    const eliteCount = depth >= 6 ? 2 : 1;

    const spawnAnchors = [
      new THREE.Vector3(-13, 0, -11),
      new THREE.Vector3(13, 0, -11),
      new THREE.Vector3(-14, 0, 1),
      new THREE.Vector3(14, 0, 1),
      new THREE.Vector3(-5, 0, -10),
      new THREE.Vector3(5, 0, -10),
      new THREE.Vector3(0, 0, -6.5),
      new THREE.Vector3(-11, 0, 9),
      new THREE.Vector3(11, 0, 9),
      new THREE.Vector3(-4, 0, 1),
      new THREE.Vector3(4, 0, 1),
    ];

    const gruntTypes = [
      ENEMY_TYPES.HOVER_DRONE,
      ENEMY_TYPES.STALKER_HOUND,
      ENEMY_TYPES.LASER_TURRET,
    ];

    for (let i = 0; i < gruntCount; i++) {
      const anchor = spawnAnchors[i % spawnAnchors.length];
      const jitter = new THREE.Vector3(
        (Math.random() - 0.5) * 2.4,
        0,
        (Math.random() - 0.5) * 2.4
      );
      const pos = anchor.clone().add(jitter);
      const type = gruntTypes[i % gruntTypes.length];
      this.enemies.push(new VoxelEnemy(this, type, depth, pos, biomeAccent));
    }

    // Spawn Heavy Cyber-Golem Room Elite(s) guarding the North sector
    const eliteSpawns = [
      new THREE.Vector3(0, 0, -10.2),
      new THREE.Vector3(-6.0, 0, -11.0),
    ];
    for (let e = 0; e < eliteCount; e++) {
      this.enemies.push(
        new VoxelEnemy(
          this,
          ENEMY_TYPES.HEAVY_GOLEM,
          depth,
          eliteSpawns[e % eliteSpawns.length].clone(),
          biomeAccent
        )
      );
    }

    return this.enemies.length;
  }

  getAliveCount() {
    return this.enemies.length;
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

  /**
   * Shatters a defeated enemy into 14-18 gravity-affected bouncing voxel cubes and fires loot callback.
   */
  handleEnemyKilled(enemy) {
    const idx = this.enemies.indexOf(enemy);
    if (idx === -1) return;
    this.enemies.splice(idx, 1);

    const center = enemy.getCenterWorldPos();
    const dropPos = enemy.position.clone();
    const isElite = enemy.isElite;
    const accent = enemy.accentHex;

    // Spawn 15-18 gravity-affected voxel shatter debris cubes
    const count = isElite ? 18 : 14;
    const palette = [0x232c3d, 0x344159, new THREE.Color(accent).getHex()];

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: palette[i % palette.length],
        emissive: i % 3 === 2 ? new THREE.Color(accent) : new THREE.Color(0x000000),
        emissiveIntensity: i % 3 === 2 ? 1.5 : 0,
        roughness: 0.5,
      });
      const cube = new THREE.Mesh(this._sharedCubeGeom, mat);
      const scale = (isElite ? 1.25 : 0.9) * (0.65 + Math.random() * 0.65);
      cube.scale.setScalar(scale);
      cube.position.copy(center).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8
        )
      );
      this.enemyGroup.add(cube);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 8.5,
        3.2 + Math.random() * 5.2,
        (Math.random() - 0.5) * 8.5
      );
      this.shatterCubes.push({
        mesh: cube,
        mat,
        vel,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        life: 1.35 + Math.random() * 0.5,
        maxLife: 1.85,
      });
    }

    enemy.dispose();
    this.audio.playShoot('scatter');

    if (this.onEnemyKilledCallback) {
      this.onEnemyKilledCallback({
        position: dropPos,
        isElite,
        depth: enemy.depth,
        enemyType: enemy.type,
      });
    }
  }

  update(dt, elapsed, combat) {
    const playerPos = combat.position;

    // 1. Update active enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) {
        this.handleEnemyKilled(e);
      } else {
        e.update(dt, elapsed, playerPos, combat);
      }
    }

    // 2. Update enemy plasma/laser projectiles & player hit check
    const playerCenter = playerPos.clone().add(new THREE.Vector3(0, 1.0, 0));
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      const nextPos = p.mesh.position.clone().addScaledVector(p.vel, dt);

      let remove = p.life <= 0 || nextPos.y <= 0.05;

      // Hit player cylinder/sphere check
      if (!remove && nextPos.distanceTo(playerCenter) < 0.72) {
        combat.takePlayerDamage(p.damage, p.mesh.position);
        remove = true;
      }

      // Hit world wall/pillar AABB check
      if (!remove) {
        for (const col of this.world.colliders) {
          if (col.max.y > 0.2 && col.containsPoint(nextPos)) {
            remove = true;
            break;
          }
        }
      }

      if (remove) {
        this.enemyGroup.remove(p.mesh);
        p.mat.dispose();
        this.projectiles.splice(i, 1);
      } else {
        p.mesh.position.copy(nextPos);
      }
    }

    // 3. Update gravity-affected voxel death shatter cubes (bounce on floor!)
    for (let i = this.shatterCubes.length - 1; i >= 0; i--) {
      const c = this.shatterCubes[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.enemyGroup.remove(c.mesh);
        c.mat.dispose();
        this.shatterCubes.splice(i, 1);
        continue;
      }

      c.vel.y -= 22.0 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      if (c.mesh.position.y < 0.12) {
        c.mesh.position.y = 0.12;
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
