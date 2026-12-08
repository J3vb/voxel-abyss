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
    radius: 0.68,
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
    radius: 0.72,
    height: 2.1,
    isElite: false,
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
    accent: '#ffb800',
  },
});

function rotateXZ(dir, angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return new THREE.Vector3(dir.x * c - dir.z * s, 0, dir.x * s + dir.z * c);
}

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

    // Obstacle flanking & anti-stuck state
    this._flankSign = Math.random() < 0.5 ? -1 : 1;
    this._flankCommitTimer = 0;
    this._flankAngle = 0;
    this._lastCheckPos = spawnPos.clone();
    this._progressCheckTimer = 0.35;

    // AI timers
    this.attackCooldown = 1.0 + Math.random() * 1.1;
    this.telegraphTimer = 0;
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

    // Tracked resources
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
      this.hpBarHeight = 2.45;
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
      this.hpBarHeight = 1.62;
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
      this.hpBarHeight = 2.25;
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
    if (this.type === ENEMY_TYPES.HOVER_DRONE) {
      return this.position.clone().add(new THREE.Vector3(0, 1.65, 0));
    }
    return this.position.clone().add(new THREE.Vector3(0, this.height * 0.58, 0));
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

      // Obstacle-aware flight so Drones never fly inside pillars, decks, or reactor cores!
      this._steerAndMove(wishDir, this.speed * slowMult, dt);

      this.attackCooldown -= dt * slowMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 1.65 + Math.random() * 0.6;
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
        this._resolveDepenetration();
      }

      this.attackCooldown -= dt * slowMult;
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
      const walkPhase = elapsed * 5.2 * slowMult + this.phase;
      if (dist > 5.5) {
        this._steerAndMove(dirToPlayer, this.speed * slowMult, dt);
        this.animParts.legL.rotation.x = Math.sin(walkPhase) * 0.36;
        this.animParts.legR.rotation.x = Math.sin(walkPhase + Math.PI) * 0.36;
        this.bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.08;
      } else {
        this._resolveDepenetration();
        this.animParts.legL.rotation.x = 0;
        this.animParts.legR.rotation.x = 0;
      }

      this.attackCooldown -= dt * slowMult;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 2.25;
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
   * Spawns a collider-validated wave of procedural voxel enemies + Room Elite for `depth`.
   */
  spawnWaveForDepth(depth, biomeAccent = '#1e78ff', playerSpawnPos = new THREE.Vector3(0, 0, 15.5)) {
    this.clearAll();

    const gruntCount = Math.min(11, 4 + Math.floor(depth * 1.15));
    const eliteCount = depth >= 6 ? 2 : 1;
    const placedList = [];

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
        floorY: dropPos.y + 0.12,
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

    // 2. Update enemy projectiles (remove hit projectile BEFORE takePlayerDamage to prevent array splice conflict)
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

    // 3. Update gravity-affected voxel death shatter cubes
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
