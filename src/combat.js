/**
 * src/combat.js
 * Responsive FPS player controller (WASD, Sprint, Jump, Directional Dash, PointerLock),
 * smooth sliding AABB collision with step-up, detailed 3D procedural voxel weapon viewmodel,
 * and hitscan tracer rays with voxel impact sparks.
 */

import * as THREE from 'three';
import {
  DEFAULT_PLAYER_STATS,
  STARTER_WEAPONS,
  STARTER_WEAPON_ORDER,
} from './config.js';

const GRAVITY = 28.0;
const JUMP_VELOCITY = 10.4;
const PLAYER_HALF_WIDTH = 0.38;
const PLAYER_HEIGHT = 1.78;
const EYE_HEIGHT = 1.62;
const STEP_HEIGHT = 0.42;
const DASH_DURATION = 0.16;

export class CombatController {
  constructor(world, audio) {
    this.world = world;
    this.audio = audio;
    this.camera = world.camera;
    this.scene = world.scene;

    // Player stats & live resources
    this.stats = { ...DEFAULT_PLAYER_STATS };
    this.hp = this.stats.maxHp;
    this.shield = this.stats.maxShield;

    // Spatial kinematics (feet position)
    this.position = new THREE.Vector3(0, 0.05, 14.5);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.isGrounded = false;

    // Dash state
    this.dashCooldownTimer = 0;
    this.dashActiveTimer = 0;
    this.dashDirection = new THREE.Vector3(0, 0, -1);
    this.dashTiltTarget = 0;
    this.dashTiltCurrent = 0;

    // Input state
    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
    };
    this.isPrimaryFireDown = false;
    this.semiAutoLatched = false;

    // Walk bobbing & footsteps
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.stepAccumulator = 0;

    // Weapon state
    this.currentWeaponIndex = 0;
    this.weapon = { ...STARTER_WEAPONS[STARTER_WEAPON_ORDER[0]] };
    this.ammo = {};
    for (const key of STARTER_WEAPON_ORDER) {
      this.ammo[key] = STARTER_WEAPONS[key].magSize;
    }
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.isReloading = false;

    // Viewmodel kinematics
    this.recoilOffsetZ = 0;
    this.recoilPitch = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.muzzleFlashTimer = 0;

    // Visual FX containers (tracers & voxel sparks)
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this.activeTracers = [];
    this.activeSparks = [];
    this._sparkGeometry = new THREE.BoxGeometry(0.075, 0.075, 0.075);

    this.raycaster = new THREE.Raycaster();
    this._playerBox = new THREE.Box3();

    // Build detailed 3D procedural voxel weapon viewmodel attached to camera
    this._buildViewmodel();
  }

  _buildViewmodel() {
    this.weaponAnchor = new THREE.Group();
    // Base ergonomic FPS hip/shoulder anchor in camera space
    this.weaponAnchor.position.set(0.27, -0.24, -0.46);
    this.camera.add(this.weaponAnchor);

    this.weaponModelGroup = new THREE.Group();
    this.weaponAnchor.add(this.weaponModelGroup);

    // Shared voxel materials for the cyber weapon chassis
    this.matDarkChassis = new THREE.MeshStandardMaterial({
      color: 0x151b26,
      roughness: 0.42,
      metalness: 0.78,
    });
    this.matGunmetal = new THREE.MeshStandardMaterial({
      color: 0x2b3547,
      roughness: 0.35,
      metalness: 0.85,
    });
    this.matGrip = new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      roughness: 0.78,
      metalness: 0.25,
    });
    this.matAccent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.weapon.color),
      emissive: new THREE.Color(this.weapon.color),
      emissiveIntensity: 2.4,
      roughness: 0.2,
      metalness: 0.2,
    });

    const addVoxel = (parent, w, h, d, x, y, z, mat) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // Upper & lower cyber-voxel receiver blocks
    addVoxel(this.weaponModelGroup, 0.085, 0.09, 0.44, 0, 0.015, 0.02, this.matDarkChassis);
    addVoxel(this.weaponModelGroup, 0.096, 0.045, 0.32, 0, -0.04, 0.05, this.matGunmetal);

    // Top picatinny voxel rail teeth
    for (let i = 0; i < 6; i++) {
      addVoxel(
        this.weaponModelGroup,
        0.052,
        0.014,
        0.026,
        0,
        0.066,
        -0.1 + i * 0.048,
        this.matGunmetal
      );
    }

    // Holographic reflex sight housing + glowing reticle dot
    addVoxel(this.weaponModelGroup, 0.058, 0.042, 0.07, 0, 0.088, 0.06, this.matDarkChassis);
    addVoxel(this.weaponModelGroup, 0.012, 0.012, 0.01, 0, 0.092, 0.06, this.matAccent);

    // Angled pistol grip & magazine cell
    const grip = addVoxel(this.weaponModelGroup, 0.062, 0.13, 0.075, 0, -0.11, 0.14, this.matGrip);
    grip.rotation.x = 0.24;

    this.magMesh = addVoxel(
      this.weaponModelGroup,
      0.056,
      0.13,
      0.068,
      0,
      -0.115,
      -0.02,
      this.matGunmetal
    );
    addVoxel(this.magMesh, 0.06, 0.08, 0.016, 0, -0.01, 0, this.matAccent);

    // Precision fluted barrel + shroud + Glowing side energy coils
    this.barrelShroud = addVoxel(
      this.weaponModelGroup,
      0.068,
      0.068,
      0.24,
      0,
      0.016,
      -0.28,
      this.matGunmetal
    );
    addVoxel(this.weaponModelGroup, 0.032, 0.032, 0.16, 0, 0.018, -0.44, this.matDarkChassis);

    // Glowing lateral energy strips along receiver & barrel
    for (const side of [-1, 1]) {
      addVoxel(
        this.weaponModelGroup,
        0.01,
        0.018,
        0.34,
        side * 0.046,
        0.022,
        -0.06,
        this.matAccent
      );
      // Cooling vents / arc coils
      for (let c = 0; c < 3; c++) {
        addVoxel(
          this.weaponModelGroup,
          0.014,
          0.034,
          0.024,
          side * 0.038,
          0.016,
          -0.21 - c * 0.055,
          this.matAccent
        );
      }
    }

    // Muzzle tip & 3D voxel muzzle flash star
    this.muzzleTip = new THREE.Object3D();
    this.muzzleTip.position.set(0, 0.018, -0.54);
    this.weaponModelGroup.add(this.muzzleTip);

    this.muzzleFlashGroup = new THREE.Group();
    this.muzzleFlashGroup.position.copy(this.muzzleTip.position);
    this.muzzleFlashGroup.visible = false;
    this.weaponModelGroup.add(this.muzzleFlashGroup);

    this.muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.weapon.color),
      transparent: true,
      opacity: 0.95,
    });
    addVoxel(this.muzzleFlashGroup, 0.18, 0.038, 0.038, 0, 0, -0.02, this.muzzleFlashMat);
    addVoxel(this.muzzleFlashGroup, 0.038, 0.18, 0.038, 0, 0, -0.02, this.muzzleFlashMat);
    addVoxel(this.muzzleFlashGroup, 0.075, 0.075, 0.14, 0, 0, -0.05, this.muzzleFlashMat);

    this.muzzleLight = new THREE.PointLight(new THREE.Color(this.weapon.color), 0, 6.5, 2.0);
    this.muzzleLight.position.copy(this.muzzleTip.position);
    this.weaponModelGroup.add(this.muzzleLight);
  }

  /**
   * Equips one of the starter weapons by index or ID and updates viewmodel accents.
   */
  equipWeapon(indexOrId) {
    let idx = 0;
    if (typeof indexOrId === 'number') {
      idx = ((indexOrId % STARTER_WEAPON_ORDER.length) + STARTER_WEAPON_ORDER.length) % STARTER_WEAPON_ORDER.length;
    } else {
      const found = STARTER_WEAPON_ORDER.indexOf(indexOrId);
      if (found !== -1) idx = found;
    }

    this.currentWeaponIndex = idx;
    const key = STARTER_WEAPON_ORDER[idx];
    this.weapon = { ...STARTER_WEAPONS[key] };
    this.isReloading = false;
    this.reloadTimer = 0;

    const col = new THREE.Color(this.weapon.color);
    this.matAccent.color.copy(col);
    this.matAccent.emissive.copy(col);
    this.muzzleFlashMat.color.copy(col);
    this.muzzleLight.color.copy(col);

    // Subtle equip kick animation
    this.recoilOffsetZ = 0.07;
    this.recoilPitch = -0.12;
  }

  reload() {
    const key = this.weapon.id;
    if (this.isReloading || this.ammo[key] >= this.weapon.magSize) return;
    this.isReloading = true;
    this.reloadTimer = this.weapon.reloadTime;
    this.audio.playInteract();
  }

  resetSpawn(x = 0, y = 0.05, z = 14.5) {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this._syncCameraTransform(0);
  }

  onMouseMove(movementX, movementY) {
    const sensitivity = 0.0021;
    this.yaw -= movementX * sensitivity;
    this.pitch -= movementY * sensitivity;
    const maxPitch = Math.PI * 0.485;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    // Weapon mouse-look micro-sway
    this.swayX = THREE.MathUtils.clamp(this.swayX - movementX * 0.00035, -0.035, 0.035);
    this.swayY = THREE.MathUtils.clamp(this.swayY + movementY * 0.00035, -0.035, 0.035);
  }

  setKey(code, isDown) {
    switch (code) {
      case 'KeyW':
        this.keys.forward = isDown;
        break;
      case 'KeyS':
        this.keys.backward = isDown;
        break;
      case 'KeyA':
        this.keys.left = isDown;
        break;
      case 'KeyD':
        this.keys.right = isDown;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        if (isDown && !this.keys.sprint) {
          this.triggerDash();
        }
        this.keys.sprint = isDown;
        break;
      case 'Space':
        if (isDown) this.triggerJump();
        break;
      case 'KeyR':
        if (isDown) this.reload();
        break;
      case 'Digit1':
        if (isDown) this.equipWeapon(0);
        break;
      case 'Digit2':
        if (isDown) this.equipWeapon(1);
        break;
      case 'Digit3':
        if (isDown) this.equipWeapon(2);
        break;
      default:
        break;
    }
  }

  setPrimaryFire(isDown) {
    this.isPrimaryFireDown = isDown;
    if (!isDown) {
      this.semiAutoLatched = false;
    }
  }

  clearInputs() {
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.sprint = false;
    this.isPrimaryFireDown = false;
    this.semiAutoLatched = false;
  }

  triggerJump() {
    if (!this.isGrounded) return;
    this.velocity.y = JUMP_VELOCITY;
    this.isGrounded = false;
    this.audio.playJump();
  }

  /**
   * Shift directional Dash with brief cooldown & camera roll tilt.
   */
  triggerDash() {
    if (this.dashCooldownTimer > 0) return;

    const { forwardVec, rightVec, moveX, moveZ } = this._getMoveVectors();
    const dir = new THREE.Vector3();

    if (Math.abs(moveX) > 0.01 || Math.abs(moveZ) > 0.01) {
      dir.addScaledVector(forwardVec, moveZ).addScaledVector(rightVec, moveX).normalize();
      // Roll camera into strafe dash direction
      this.dashTiltTarget = -moveX * 0.095;
    } else {
      dir.copy(forwardVec);
      this.dashTiltTarget = 0.03;
    }

    this.dashDirection.copy(dir);
    this.dashActiveTimer = DASH_DURATION;
    this.dashCooldownTimer = this.stats.dashCooldown;

    // Slight vertical hover stabilization on dash
    if (this.velocity.y < 0) {
      this.velocity.y = 0;
    }

    this.audio.playDash();
  }

  _getMoveVectors() {
    const forwardVec = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const moveZ = (this.keys.forward ? 1 : 0) - (this.keys.backward ? 1 : 0);
    const moveX = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    return { forwardVec, rightVec, moveX, moveZ };
  }

  _updatePlayerBox(pos = this.position) {
    this._playerBox.min.set(
      pos.x - PLAYER_HALF_WIDTH,
      pos.y,
      pos.z - PLAYER_HALF_WIDTH
    );
    this._playerBox.max.set(
      pos.x + PLAYER_HALF_WIDTH,
      pos.y + PLAYER_HEIGHT,
      pos.z + PLAYER_HALF_WIDTH
    );
    return this._playerBox;
  }

  _collidesAt(pos) {
    const box = this._updatePlayerBox(pos);
    const colliders = this.world.colliders;
    for (let i = 0; i < colliders.length; i++) {
      if (box.intersectsBox(colliders[i])) {
        return colliders[i];
      }
    }
    return null;
  }

  /**
   * Smooth per-axis sliding AABB collision with automatic stair/ramp step-up.
   */
  _moveAndSlide(dt) {
    const colliders = this.world.colliders;
    const epsilon = 0.0005;

    // --- X Axis Movement + Step-Up ---
    const dx = this.velocity.x * dt;
    if (Math.abs(dx) > 1e-6) {
      this.position.x += dx;
      const hitX = this._collidesAt(this.position);
      if (hitX) {
        let stepped = false;
        if (this.isGrounded) {
          const neededStep = hitX.max.y - this.position.y + epsilon;
          if (neededStep > 0 && neededStep <= STEP_HEIGHT) {
            const testPos = this.position.clone();
            testPos.y += neededStep;
            if (!this._collidesAt(testPos)) {
              this.position.y = testPos.y;
              stepped = true;
            }
          }
        }
        if (!stepped) {
          if (dx > 0) {
            this.position.x = hitX.min.x - PLAYER_HALF_WIDTH - epsilon;
          } else {
            this.position.x = hitX.max.x + PLAYER_HALF_WIDTH + epsilon;
          }
          this.velocity.x = 0;
        }
      }
    }

    // Resolve any residual X overlaps across multiple boxes
    this._updatePlayerBox();
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (this._playerBox.intersectsBox(c)) {
        const overlapLeft = this._playerBox.max.x - c.min.x;
        const overlapRight = c.max.x - this._playerBox.min.x;
        if (overlapLeft < overlapRight) {
          this.position.x -= overlapLeft + epsilon;
        } else {
          this.position.x += overlapRight + epsilon;
        }
        this._updatePlayerBox();
      }
    }

    // --- Z Axis Movement + Step-Up ---
    const dz = this.velocity.z * dt;
    if (Math.abs(dz) > 1e-6) {
      this.position.z += dz;
      const hitZ = this._collidesAt(this.position);
      if (hitZ) {
        let stepped = false;
        if (this.isGrounded) {
          const neededStep = hitZ.max.y - this.position.y + epsilon;
          if (neededStep > 0 && neededStep <= STEP_HEIGHT) {
            const testPos = this.position.clone();
            testPos.y += neededStep;
            if (!this._collidesAt(testPos)) {
              this.position.y = testPos.y;
              stepped = true;
            }
          }
        }
        if (!stepped) {
          if (dz > 0) {
            this.position.z = hitZ.min.z - PLAYER_HALF_WIDTH - epsilon;
          } else {
            this.position.z = hitZ.max.z + PLAYER_HALF_WIDTH + epsilon;
          }
          this.velocity.z = 0;
        }
      }
    }

    this._updatePlayerBox();
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (this._playerBox.intersectsBox(c)) {
        const overlapFront = this._playerBox.max.z - c.min.z;
        const overlapBack = c.max.z - this._playerBox.min.z;
        if (overlapFront < overlapBack) {
          this.position.z -= overlapFront + epsilon;
        } else {
          this.position.z += overlapBack + epsilon;
        }
        this._updatePlayerBox();
      }
    }

    // --- Y Axis Movement & Ground Check ---
    this.isGrounded = false;
    this.position.y += this.velocity.y * dt;
    this._updatePlayerBox();

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (this._playerBox.intersectsBox(c)) {
        if (this.velocity.y <= 0) {
          this.position.y = c.max.y + epsilon;
          this.velocity.y = 0;
          this.isGrounded = true;
        } else {
          this.position.y = c.min.y - PLAYER_HEIGHT - epsilon;
          this.velocity.y = 0;
        }
        this._updatePlayerBox();
      }
    }

    // Ground probe right beneath feet so standing still keeps isGrounded = true
    if (!this.isGrounded && this.velocity.y <= 0.01) {
      const probeBox = new THREE.Box3(
        new THREE.Vector3(
          this.position.x - PLAYER_HALF_WIDTH * 0.95,
          this.position.y - 0.06,
          this.position.z - PLAYER_HALF_WIDTH * 0.95
        ),
        new THREE.Vector3(
          this.position.x + PLAYER_HALF_WIDTH * 0.95,
          this.position.y + 0.02,
          this.position.z + PLAYER_HALF_WIDTH * 0.95
        )
      );
      for (let i = 0; i < colliders.length; i++) {
        if (probeBox.intersectsBox(colliders[i])) {
          this.isGrounded = true;
          break;
        }
      }
    }

    // Safety floor net
    if (this.position.y < -15) {
      this.resetSpawn();
    }
  }

  /**
   * Fires primary hitscan weapon, generates bright 3D tracer beams, and bursts voxel sparks on impact.
   */
  _tryFireWeapon() {
    if (this.isReloading || this.fireCooldown > 0) return;
    if (!this.weapon.automatic && this.semiAutoLatched) return;

    const key = this.weapon.id;
    if (this.ammo[key] <= 0) {
      this.reload();
      return;
    }

    this.ammo[key] -= 1;
    this.fireCooldown = 1.0 / this.weapon.fireRate;
    if (!this.weapon.automatic) {
      this.semiAutoLatched = true;
    }

    // Audio & muzzle flash
    this.audio.playShoot(this.weapon.soundType || this.weapon.id);
    this.muzzleFlashTimer = 0.048;
    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.intensity = 5.0;

    // Punchy weapon viewmodel recoil kickback
    const kickScale = this.weapon.id === 'ARC_SCATTERGUN' ? 1.55 : this.weapon.id === 'RAIL_REVOLVER' ? 1.4 : 1.0;
    this.recoilOffsetZ = Math.min(0.14, this.recoilOffsetZ + 0.058 * kickScale);
    this.recoilPitch = Math.min(0.24, this.recoilPitch + 0.065 * kickScale);

    // World muzzle origin for tracer rendering
    this.camera.updateMatrixWorld(true);
    const muzzleWorldPos = new THREE.Vector3();
    this.muzzleTip.getWorldPosition(muzzleWorldPos);

    // Camera center ray origin & basis
    const camOrigin = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    this.camera.getWorldPosition(camOrigin);
    this.camera.getWorldDirection(camForward);

    const camRight = new THREE.Vector3().crossVectors(camForward, new THREE.Vector3(0, 1, 0)).normalize();
    const camUp = new THREE.Vector3().crossVectors(camRight, camForward).normalize();

    const pellets = this.weapon.pellets || 1;
    let anyHit = false;
    let anyCrit = false;

    for (let p = 0; p < pellets; p++) {
      const spreadX = (Math.random() - 0.5) * 2 * this.weapon.spread;
      const spreadY = (Math.random() - 0.5) * 2 * this.weapon.spread;

      const rayDir = camForward
        .clone()
        .addScaledVector(camRight, spreadX)
        .addScaledVector(camUp, spreadY)
        .normalize();

      this.raycaster.set(camOrigin, rayDir);
      this.raycaster.near = 0.1;
      this.raycaster.far = 140;

      const hits = this.raycaster.intersectObjects(this.world.raycastMeshes, false);
      let endPoint;

      if (hits.length > 0) {
        const hit = hits[0];
        endPoint = hit.point.clone();
        const normal = hit.face
          ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
          : rayDir.clone().negate();

        const isCrit = Math.random() < this.stats.critChance;
        if (isCrit) anyCrit = true;
        anyHit = true;

        this._spawnImpactSparks(endPoint, normal, this.weapon.color, isCrit);
      } else {
        endPoint = camOrigin.clone().addScaledVector(rayDir, 90);
      }

      this._spawnTracer(muzzleWorldPos, endPoint, this.weapon.color);
    }

    if (anyHit) {
      this.audio.playHit(anyCrit);
    }

    if (this.ammo[key] <= 0) {
      this.reload();
    }
  }

  _spawnTracer(startPos, endPos, colorHex) {
    const delta = new THREE.Vector3().subVectors(endPos, startPos);
    const dist = delta.length();
    if (dist < 0.15) return;

    const thickness = this.weapon.id === 'RAIL_REVOLVER' ? 0.042 : 0.024;
    const geom = new THREE.BoxGeometry(thickness, thickness, dist);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.92,
    });

    const beam = new THREE.Mesh(geom, mat);
    beam.position.copy(startPos).addScaledVector(delta, 0.5);
    beam.lookAt(endPos);
    this.fxGroup.add(beam);

    const maxLife = this.weapon.id === 'RAIL_REVOLVER' ? 0.14 : 0.075;
    this.activeTracers.push({ mesh: beam, geom, mat, life: maxLife, maxLife });
  }

  _spawnImpactSparks(point, normal, colorHex, isCrit = false) {
    const sparkCount = isCrit ? 11 : 7;
    const baseColor = new THREE.Color(isCrit ? '#ffd700' : colorHex);

    for (let i = 0; i < sparkCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : baseColor,
        transparent: true,
        opacity: 1.0,
      });
      const spark = new THREE.Mesh(this._sparkGeometry, mat);
      spark.position.copy(point).addScaledVector(normal, 0.05);

      // Reflect/scatter velocity along surface normal hemisphere
      const jitter = new THREE.Vector3(
        (Math.random() - 0.5) * 2.2,
        Math.random() * 1.8,
        (Math.random() - 0.5) * 2.2
      );
      const vel = normal
        .clone()
        .multiplyScalar(3.2 + Math.random() * 4.2)
        .add(jitter);

      const scale = isCrit ? 1.25 : 0.95;
      spark.scale.setScalar(scale);
      this.fxGroup.add(spark);

      this.activeSparks.push({
        mesh: spark,
        mat,
        vel,
        life: 0.24 + Math.random() * 0.14,
        maxLife: 0.38,
      });
    }
  }

  _updateEffects(dt) {
    // Update tracers
    for (let i = this.activeTracers.length - 1; i >= 0; i--) {
      const t = this.activeTracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.fxGroup.remove(t.mesh);
        t.geom.dispose();
        t.mat.dispose();
        this.activeTracers.splice(i, 1);
      } else {
        const ratio = t.life / t.maxLife;
        t.mat.opacity = ratio * 0.92;
        t.mesh.scale.x = ratio;
        t.mesh.scale.y = ratio;
      }
    }

    // Update voxel impact sparks
    for (let i = this.activeSparks.length - 1; i >= 0; i--) {
      const s = this.activeSparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.fxGroup.remove(s.mesh);
        s.mat.dispose();
        this.activeSparks.splice(i, 1);
      } else {
        s.vel.y -= 18.0 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += dt * 11;
        s.mesh.rotation.y += dt * 14;
        const ratio = Math.max(0, s.life / s.maxLife);
        s.mat.opacity = ratio;
        s.mesh.scale.setScalar(0.35 + ratio * 0.85);
      }
    }
  }

  _syncCameraTransform(dt, horizontalSpeed = 0) {
    // Smooth dash tilt recovery
    if (this.dashActiveTimer <= 0) {
      this.dashTiltTarget = 0;
    }
    this.dashTiltCurrent = THREE.MathUtils.lerp(
      this.dashTiltCurrent,
      this.dashTiltTarget,
      Math.min(1, dt * 16)
    );

    // Camera walk head-bob
    let camBobY = 0;
    let camBobX = 0;
    if (this.isGrounded && horizontalSpeed > 0.6 && this.dashActiveTimer <= 0) {
      const freq = this.keys.sprint ? 13.5 : 10.2;
      this.bobPhase += dt * freq;
      this.bobAmount = THREE.MathUtils.lerp(this.bobAmount, 1, Math.min(1, dt * 12));
      camBobY = Math.sin(this.bobPhase) * 0.038 * this.bobAmount;
      camBobX = Math.cos(this.bobPhase * 0.5) * 0.022 * this.bobAmount;
    } else {
      this.bobAmount = THREE.MathUtils.lerp(this.bobAmount, 0, Math.min(1, dt * 10));
      camBobY = Math.sin(this.bobPhase) * 0.038 * this.bobAmount;
    }

    this.camera.position.set(
      this.position.x + camBobX,
      this.position.y + EYE_HEIGHT + camBobY,
      this.position.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, this.dashTiltCurrent, 'YXZ');

    // Dynamic FOV boost during dash
    const targetFov = this.dashActiveTimer > 0 ? 84 : this.keys.sprint && horizontalSpeed > 1 ? 79 : 76;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 14));
      this.camera.updateProjectionMatrix();
    }
  }

  _updateViewmodel(dt, horizontalSpeed) {
    // Recover recoil & sway smoothly
    this.recoilOffsetZ = THREE.MathUtils.lerp(this.recoilOffsetZ, 0, Math.min(1, dt * 18));
    this.recoilPitch = THREE.MathUtils.lerp(this.recoilPitch, 0, Math.min(1, dt * 16));
    this.swayX = THREE.MathUtils.lerp(this.swayX, 0, Math.min(1, dt * 12));
    this.swayY = THREE.MathUtils.lerp(this.swayY, 0, Math.min(1, dt * 12));

    // Muzzle flash decay
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Viewmodel figure-8 walk bobbing + reload dip + dash bank
    const vmBobX = Math.cos(this.bobPhase * 0.5) * 0.014 * this.bobAmount;
    const vmBobY = Math.abs(Math.sin(this.bobPhase)) * -0.016 * this.bobAmount;
    const idleBreath = Math.sin(performance.now() * 0.0024) * 0.003;

    let reloadDipY = 0;
    let reloadRoll = 0;
    if (this.isReloading) {
      const progress = 1 - this.reloadTimer / this.weapon.reloadTime;
      const arc = Math.sin(progress * Math.PI);
      reloadDipY = -arc * 0.11;
      reloadRoll = arc * 0.42;
    }

    const dashOffsetZ = this.dashActiveTimer > 0 ? 0.045 : 0;

    this.weaponModelGroup.position.set(
      this.swayX + vmBobX,
      this.swayY + vmBobY + idleBreath + reloadDipY,
      this.recoilOffsetZ + dashOffsetZ
    );

    const speedRatio = Math.min(1, horizontalSpeed / (this.stats.moveSpeed * this.stats.sprintMultiplier));
    this.weaponModelGroup.rotation.set(
      this.recoilPitch - speedRatio * 0.03,
      this.swayX * 0.8,
      -this.dashTiltCurrent * 1.4 - reloadRoll
    );
  }

  update(dt, controlsEnabled = true) {
    // Timers
    if (this.dashCooldownTimer > 0) {
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    }
    if (this.dashActiveTimer > 0) {
      this.dashActiveTimer = Math.max(0, this.dashActiveTimer - dt);
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }
    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.isReloading = false;
        this.ammo[this.weapon.id] = this.weapon.magSize;
      }
    }

    if (controlsEnabled) {
      const { forwardVec, rightVec, moveX, moveZ } = this._getMoveVectors();

      if (this.dashActiveTimer > 0) {
        this.velocity.x = this.dashDirection.x * this.stats.dashSpeed;
        this.velocity.z = this.dashDirection.z * this.stats.dashSpeed;
      } else {
        const wishDir = new THREE.Vector3();
        if (moveX !== 0 || moveZ !== 0) {
          wishDir.addScaledVector(forwardVec, moveZ).addScaledVector(rightVec, moveX).normalize();
        }

        const speedMult = this.keys.sprint && moveZ > 0 ? this.stats.sprintMultiplier : 1.0;
        const targetSpeed = this.stats.moveSpeed * speedMult;
        const accel = this.isGrounded ? 22.0 : 9.0;

        this.velocity.x = THREE.MathUtils.lerp(
          this.velocity.x,
          wishDir.x * targetSpeed,
          Math.min(1, dt * accel)
        );
        this.velocity.z = THREE.MathUtils.lerp(
          this.velocity.z,
          wishDir.z * targetSpeed,
          Math.min(1, dt * accel)
        );
      }

      // Primary fire
      if (this.isPrimaryFireDown) {
        this._tryFireWeapon();
      }
    } else {
      // Decelerate smoothly when overlay/pause is active
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, 0, Math.min(1, dt * 14));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, 0, Math.min(1, dt * 14));
    }

    // Gravity
    if (this.dashActiveTimer <= 0) {
      this.velocity.y -= GRAVITY * dt;
    }

    // Sliding AABB collision resolution
    this._moveAndSlide(dt);

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Footstep audio cadence when grounded and moving
    if (this.isGrounded && horizontalSpeed > 1.8 && this.dashActiveTimer <= 0) {
      this.stepAccumulator += horizontalSpeed * dt;
      const stepStride = this.keys.sprint ? 3.2 : 2.75;
      if (this.stepAccumulator >= stepStride) {
        this.stepAccumulator = 0;
        this.audio.playStep();
      }
    } else {
      this.stepAccumulator = 1.6;
    }

    this._syncCameraTransform(dt, horizontalSpeed);
    this._updateViewmodel(dt, horizontalSpeed);
    this._updateEffects(dt);
  }

  /**
   * Exposes normalized HUD telemetry for UI rendering.
   */
  getHudState() {
    const dashReadyRatio =
      this.stats.dashCooldown > 0
        ? 1 - this.dashCooldownTimer / this.stats.dashCooldown
        : 1;

    return {
      hp: this.hp,
      maxHp: this.stats.maxHp,
      shield: this.shield,
      maxShield: this.stats.maxShield,
      weapon: this.weapon,
      ammo: this.ammo[this.weapon.id],
      magSize: this.weapon.magSize,
      isReloading: this.isReloading,
      dashReadyRatio: Math.max(0, Math.min(1, dashReadyRatio)),
      dashCooldownRemaining: this.dashCooldownTimer,
    };
  }
}
