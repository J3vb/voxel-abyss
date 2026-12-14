/**
 * src/combat.js
 * Responsive FPS player controller (WASD, Sprint, Jump, Directional Dash, PointerLock),
 * smooth sliding AABB collision with step-up, chunky multi-part 3D voxel firearm + gloved hand
 * viewmodel, live stat binding to `gear.getComputedPlayerStats()`, hitscan raycasting against
 * Target Dummies & world geometry, floating 3D damage numbers (with gold CRITs), and `Q` Tactical Ability.
 */

import * as THREE from 'three';
import { DEFAULT_PLAYER_STATS, MAX_CRIT_CHANCE } from './config.js';
import { activeBlessingManager, computeVampiricSiphonStats } from './blessings.js';
import { buildWeaponRig, createViewmodelMaterials, animateRig } from './models.js';

const VIEWMODEL_ARCHETYPES = ['PULSE_RIFLE', 'ARC_SCATTERGUN', 'RAIL_REVOLVER'];

const GRAVITY = 28.0;
const JUMP_VELOCITY = 10.4;
const PLAYER_HALF_WIDTH = 0.38;
const PLAYER_HEIGHT = 1.78;
const EYE_HEIGHT = 1.62;
const STEP_HEIGHT = 0.42;
const DASH_DURATION = 0.16;

export class CombatController {
  constructor(world, audio, gearManager, blessingManager = activeBlessingManager) {
    this.world = world;
    this.audio = audio;
    this.gear = gearManager;
    this.blessings = blessingManager;
    this.camera = world.camera;
    this.mouseSensitivity = 0.0021;
    this.baseFov = 76;
    this.scene = world.scene;

    // Live computed stats & player vitals
    this.stats = { ...DEFAULT_PLAYER_STATS };
    this.weapon = null;
    this.ability = null;
    this.hp = this.stats.maxHp;
    this.shield = this.stats.maxShield;
    this.shieldRegenDelayTimer = 0; // Regenerates after 4.0s out of combat
    this.damageFlashTimer = 0;
    this.hazardTickTimer = 0;
    this.isDead = false;
    this.onPlayerDefeated = null;

    // Phase 5 Co-op Multiplayer state & hooks
    this.isCoopSession = false;
    this.isClientReplicaMode = false;
    this.isDowned = false;
    this.reviveProgress = 0;
    this.reviveGraceTimer = 0;
    this._currentEyeHeight = EYE_HEIGHT;
    this.onPlayerDowned = null;
    this.onLocalShot = null;
    this.onEnemyDamageClaim = null;

    // Phase 4 / 4.5: In-run Blessing combat buff timers & counters
    this.siphonBuffTimer = 0;
    this.siphonRestoreCooldown = 0;
    this.solarBuffTimer = 0;
    this.shotCounter = 0;

    // Spatial kinematics (feet position)
    this.position = new THREE.Vector3(0, 0.05, 13.5);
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
    this._dashTiltVel = 0;

    // Tactical Ability (Q) cooldown & active deployed turrets
    this.abilityCooldownTimer = 0;
    this.activeProjectiles = [];
    this.activeTurrets = [];
    this.activeNovas = [];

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

    // Weapon ammo & firing state
    this.ammoByItemId = {};
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.isReloading = false;

    // Viewmodel 6-DOF damped spring physics & reticle hit-marker state
    this.recoilOffsetZ = 0;
    this._recoilOffsetY = 0;
    this.recoilPitch = 0;
    this._recoilYaw = 0;
    this._recoilRoll = 0;
    this._recoilVelZ = 0;
    this._recoilVelY = 0;
    this._recoilPitchVel = 0;
    this._recoilYawVel = 0;
    this._recoilRollVel = 0;

    this.swayX = 0;
    this.swayY = 0;
    this._swayTargetX = 0;
    this._swayTargetY = 0;
    this._swayVelX = 0;
    this._swayVelY = 0;
    this._swayRotX = 0;
    this._swayRotY = 0;
    this._swayRoll = 0;
    this._swayRotTargetX = 0;
    this._swayRotTargetY = 0;
    this._swayRollTarget = 0;
    this._swayRotVelX = 0;
    this._swayRotVelY = 0;
    this._swayRollVel = 0;

    this._strafeRoll = 0;
    this._strafeRollVel = 0;
    this._strafeOffsetX = 0;
    this._dashVmZ = 0;
    this._dashVmVelZ = 0;
    this._dashVmPitch = 0;
    this._dashVmPitchVel = 0;
    this._airLagY = 0;
    this._landDipY = 0;
    this._landDipVelY = 0;
    this._wasGrounded = true;
    this._fireFovKick = 0;

    this.muzzleFlashTimer = 0;
    this.muzzleFlashMaxTimer = 0.065;
    this._muzzlePeakIntensity = 6.5;

    this.hitMarkerTimer = 0;
    this.hitMarkerMaxTimer = 0.14;
    this.hitMarkerType = 'HIT'; // 'HIT' | 'CRIT' | 'KILL'
    this.onCanisterDetonatedLocal = null;

    // Visual FX containers (tracers, muzzle rings, lightning arcs, sparks, floating 3D damage numbers, ability FX)
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this.activeTracers = [];
    this.activeMuzzleRings = [];
    this.activeLightningArcs = [];
    this.activeSparks = [];
    this.floatingNumbers = [];
    this._sparkGeometry = new THREE.BoxGeometry(0.075, 0.075, 0.075);
    this._muzzleRingGeom = new THREE.RingGeometry(0.066, 0.104, 24);

    this.raycaster = new THREE.Raycaster();
    this._playerBox = new THREE.Box3();

    // Build chunky multi-part 3D voxel weapon + gloved hand viewmodel & 3D co-op revive ring
    this._buildChunkyVoxelViewmodel();
    this._buildLocalReviveRing();

    // Initial sync with GearManager + subscribe to equipment/augment/blessing updates
    this.syncFromGear(true);
    if (this.gear) {
      this.gear.onChange(() => this.syncFromGear(false));
    }
    if (this.blessings) {
      this.blessings.onChange(() => this._applyViewmodelTheme(false));
    }
  }

  /**
   * Pulls fresh computed stats, weapon, ability, and armor values from GearManager.
   */
  syncFromGear(fillVitals = false) {
    const computed = this.gear.getComputedPlayerStats();
    const prevMaxHp = this.stats.maxHp || 100;
    const prevMaxShield = this.stats.maxShield || 75;

    this.stats = computed;
    const prevWeaponId = this.weapon ? this.weapon.id : null;
    this.weapon = computed.weapon;
    this.ability = computed.ability;

    if (this.ammoByItemId[this.weapon.id] === undefined) {
      this.ammoByItemId[this.weapon.id] = this.weapon.magSize;
    } else {
      this.ammoByItemId[this.weapon.id] = Math.min(
        this.weapon.magSize,
        this.ammoByItemId[this.weapon.id]
      );
    }

    if (fillVitals) {
      this.hp = this.stats.maxHp;
      this.shield = this.stats.maxShield;
    } else {
      if (this.stats.maxHp > prevMaxHp) {
        this.hp += this.stats.maxHp - prevMaxHp;
      }
      if (this.stats.maxShield > prevMaxShield) {
        this.shield += this.stats.maxShield - prevMaxShield;
      }
      this.hp = Math.min(this.stats.maxHp, this.hp);
      this.shield = Math.min(this.stats.maxShield, this.shield);
    }

    this._applyViewmodelTheme(prevWeaponId !== this.weapon.id);
  }

  /**
   * Builds the three detailed first-person weapon rigs from `src/models.js` (Pulse Rifle, Arc Scattergun,
   * Rail Revolver: chamfered shrouds, recessed cooling coils, holographic sight & reticle, and dark armored
   * exo-gauntlet hand/forearm). Only the equipped archetype's rig is visible.
   */
  _buildChunkyVoxelViewmodel() {
    this.weaponAnchor = new THREE.Group();
    this.weaponAnchor.position.set(0.28, -0.25, -0.45);
    this.camera.add(this.weaponAnchor);

    this.weaponModelGroup = new THREE.Group();
    this.weaponAnchor.add(this.weaponModelGroup);

    const vm = createViewmodelMaterials();
    this.viewmodelMats = vm;
    this.matCarbonDark = vm.carbon;
    this.matSlateSteel = vm.gunmetal;
    this.matBronzeTrim = vm.trim;
    this.matGloveDark = vm.glove;
    this.matSkinVoxel = vm.skin;
    this.matElementVent = vm.core;
    this.matSightGlow = vm.sight;

    this.weaponRigs = {};
    for (const archetypeId of VIEWMODEL_ARCHETYPES) {
      const rig = buildWeaponRig(archetypeId, vm);
      rig.root.visible = false;
      rig.root.traverse((o) => {
        o.frustumCulled = false;
      });
      this.weaponModelGroup.add(rig.root);
      this.weaponRigs[archetypeId] = rig;
    }
    this.activeWeaponRig = null;
    this._vmFireImpulse = 0;

    // Muzzle tip & multi-layered star + shock-ring muzzle flash (repositioned per archetype)
    this.muzzleTip = new THREE.Object3D();
    this.muzzleTip.position.set(0, 0.022, -0.63);
    this.weaponModelGroup.add(this.muzzleTip);

    this.muzzleFlashGroup = new THREE.Group();
    this.muzzleFlashGroup.position.copy(this.muzzleTip.position);
    this.muzzleFlashGroup.visible = false;
    this.weaponModelGroup.add(this.muzzleFlashGroup);

    this.muzzleFlashStar = new THREE.Group();
    this.muzzleFlashGroup.add(this.muzzleFlashStar);

    this.muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: 0x00f2ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleRingMat = new THREE.MeshBasicMaterial({
      color: 0x00f2ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const addFlash = (w, h, d, z, mat = this.muzzleFlashMat, rz = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(0, 0, z);
      mesh.rotation.z = rz;
      mesh.frustumCulled = false;
      this.muzzleFlashStar.add(mesh);
    };
    addFlash(0.22, 0.036, 0.036, -0.02);
    addFlash(0.036, 0.22, 0.036, -0.02);
    addFlash(0.15, 0.026, 0.028, -0.028, this.muzzleFlashMat, Math.PI * 0.25);
    addFlash(0.15, 0.026, 0.028, -0.028, this.muzzleFlashMat, -Math.PI * 0.25);
    addFlash(0.072, 0.072, 0.16, -0.065, this.muzzleFlashMat);
    addFlash(0.044, 0.044, 0.11, -0.045, this.muzzleCoreMat);

    this.muzzleLocalRing = new THREE.Mesh(
      new THREE.RingGeometry(0.036, 0.064, 24),
      this.muzzleRingMat
    );
    this.muzzleLocalRing.position.set(0, 0, -0.03);
    this.muzzleLocalRing.frustumCulled = false;
    this.muzzleFlashGroup.add(this.muzzleLocalRing);

    // Pre-attached muzzle light (intensity = 0 when idle so scene light count never mutates mid-combat)
    this.muzzleLight = new THREE.PointLight(0x00f2ff, 0, 7.8, 2.0);
    this.muzzleLight.position.copy(this.muzzleTip.position);
    this.weaponModelGroup.add(this.muzzleLight);

    this._showWeaponRig('PULSE_RIFLE');
  }

  _buildLocalReviveRing() {
    this.localReviveGroup = new THREE.Group();
    this.localReviveGroup.visible = false;
    this.scene.add(this.localReviveGroup);

    const outerGeom = new THREE.RingGeometry(2.78, 3.0, 40);
    this.localReviveOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff3d57,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeom, this.localReviveOuterMat);
    outerMesh.rotation.x = Math.PI * 0.5;
    this.localReviveGroup.add(outerMesh);

    const fillGeom = new THREE.CircleGeometry(2.96, 40);
    this.localReviveFillMat = new THREE.MeshBasicMaterial({
      color: 0x00ff88,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.localReviveFillMesh = new THREE.Mesh(fillGeom, this.localReviveFillMat);
    this.localReviveFillMesh.rotation.x = Math.PI * 0.5;
    this.localReviveFillMesh.position.y = -0.01;
    this.localReviveFillMesh.scale.setScalar(0.05);
    this.localReviveGroup.add(this.localReviveFillMesh);
  }

  _showWeaponRig(archetypeId) {
    const key = this.weaponRigs[archetypeId] ? archetypeId : 'PULSE_RIFLE';
    for (const id of VIEWMODEL_ARCHETYPES) {
      this.weaponRigs[id].root.visible = id === key;
    }
    const rig = this.weaponRigs[key];
    this.activeWeaponRig = rig;
    this.shroudGroup = rig.pivots.shroud;
    this.magMesh = rig.pivots.mag || null;
    this.handGroup = rig.pivots.hand || null;
    this.muzzleTip.position.copy(rig.meta.muzzle);
    this.muzzleFlashGroup.position.copy(rig.meta.muzzle);
    this.muzzleLight.position.copy(rig.meta.muzzle);
  }

  _applyViewmodelTheme(playEquipKick = false) {
    if (!this.weapon) return;

    const dominantSchool = this.blessings ? this.blessings.getDominantSchool() : null;
    const ventHex = dominantSchool ? dominantSchool.color : this.weapon.color || '#00f2ff';
    const col = new THREE.Color(ventHex);
    this.matElementVent.color.copy(col);
    this.matElementVent.emissive.copy(col);
    this.muzzleFlashMat.color.copy(col);
    if (this.muzzleRingMat) {
      this.muzzleRingMat.color.copy(col).lerp(new THREE.Color(0xffffff), 0.25);
    }
    this.muzzleLight.color.copy(col);
    if (this.viewmodelMats && this.viewmodelMats.holo) {
      this.viewmodelMats.holo.color.copy(col).lerp(new THREE.Color(0xffffff), 0.45);
    }

    // Tint metallic collar trim by weapon rarity
    const rarityTint =
      this.weapon.rarity === 'LEGENDARY'
        ? '#ffb800'
        : this.weapon.rarity === 'EPIC'
        ? '#d500f9'
        : this.weapon.rarity === 'RARE'
        ? '#38b6ff'
        : '#5d6a7c';
    // Darkened albedo (rarity hue preserved via the low emissive tint) so bright floor channels &
    // skylight reflections never bleach the collar trim into a pale-gray stripe.
    this.matBronzeTrim.color.set(rarityTint).multiplyScalar(0.5);
    this.matBronzeTrim.emissive.set(rarityTint);

    // Dedicated rig per archetype (Pulse Rifle / Arc Scattergun / Rail Revolver)
    this._showWeaponRig(this.weapon.archetypeId);

    if (playEquipKick) {
      this.isReloading = false;
      this.reloadTimer = 0;
      this.recoilOffsetZ = 0.08;
      this._recoilOffsetY = -0.028;
      this.recoilPitch = -0.14;
      this._recoilRollVel = 0.55;
    }
  }

  /**
   * Switches to loadout slot 0-3 (hotkeys 1-4). Empty slots are ignored.
   */
  equipWeaponByStashIndex(slotIndex) {
    if (this.isDowned) return;
    const weapons = this.gear.getEquippedWeaponsList();
    const target = weapons[slotIndex];
    if (target && target.id !== this.weapon.id && this.gear.setActiveWeapon(target.id)) {
      this.audio.playInteract();
    }
  }

  cycleStashWeapon(delta) {
    if (this.isDowned) return;
    const weapons = this.gear.getEquippedWeaponsList();
    if (weapons.length <= 1) return;
    const curIdx = Math.max(
      0,
      weapons.findIndex((w) => w.id === this.weapon.id)
    );
    const next = (((curIdx + delta) % weapons.length) + weapons.length) % weapons.length;
    this.equipWeaponByStashIndex(next);
  }

  reload() {
    if (!this.weapon || this.isDowned) return;
    const curAmmo = this.ammoByItemId[this.weapon.id] ?? this.weapon.magSize;
    if (this.isReloading || curAmmo >= this.weapon.magSize) return;
    this.isReloading = true;
    this.reloadTimer = this.weapon.reloadTime;
    this.audio.playInteract();
  }

  resetSpawn(x = 0, y = 0.05, z = 13.5, yaw = 0) {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this._syncCameraTransform(0, 0);
  }

  /**
   * Scales mouse look speed. 1.0 = original feel (0.0021 rad per pixel).
   */
  setMouseSensitivity(multiplier = 1) {
    const m = Number(multiplier);
    this.mouseSensitivity = 0.0021 * (Number.isFinite(m) && m > 0 ? m : 1);
  }

  /**
   * Sets the base vertical FOV in degrees. Sprint (+3) and dash (+8) kicks are added on top.
   */
  setBaseFov(fovDeg = 76) {
    const f = Number(fovDeg);
    this.baseFov = Number.isFinite(f) ? Math.min(110, Math.max(50, f)) : 76;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  onMouseMove(movementX, movementY) {
    const sensitivity = this.mouseSensitivity || 0.0021;
    this.yaw -= movementX * sensitivity;
    this.pitch -= movementY * sensitivity;
    const maxPitch = Math.PI * 0.485;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    // Soft-saturated translational & rotational mouse-look sway targets
    const dx = Math.tanh(movementX * 0.022);
    const dy = Math.tanh(movementY * 0.022);
    this._swayTargetX = THREE.MathUtils.clamp(this._swayTargetX - dx * 0.019, -0.05, 0.05);
    this._swayTargetY = THREE.MathUtils.clamp(this._swayTargetY + dy * 0.018, -0.046, 0.046);
    this._swayRotTargetY = THREE.MathUtils.clamp(this._swayRotTargetY - dx * 0.048, -0.115, 0.115);
    this._swayRotTargetX = THREE.MathUtils.clamp(this._swayRotTargetX - dy * 0.04, -0.095, 0.095);
    this._swayRollTarget = THREE.MathUtils.clamp(this._swayRollTarget - dx * 0.036, -0.088, 0.088);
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
      case 'KeyQ':
        if (isDown) this.triggerAbility();
        break;
      case 'Digit1':
        if (isDown) this.equipWeaponByStashIndex(0);
        break;
      case 'Digit2':
        if (isDown) this.equipWeaponByStashIndex(1);
        break;
      case 'Digit3':
        if (isDown) this.equipWeaponByStashIndex(2);
        break;
      case 'Digit4':
        if (isDown) this.equipWeaponByStashIndex(3);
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
    if (!this.isGrounded || this.isDowned) return;
    this.velocity.y = JUMP_VELOCITY;
    this.isGrounded = false;
    this._landDipVelY += 0.34;
    this.audio.playJump();
  }

  getEffectiveAbilityCooldown() {
    if (!this.ability) return 1;
    const overchargedStacks = this.blessings
      ? this.blessings.getStacks('OVERCHARGED_CORE')
      : 0;
    const cdMult =
      overchargedStacks > 0 ? Math.max(0.3, Math.pow(0.7, overchargedStacks)) : 1.0;
    return Math.max(0.8, this.ability.cooldown * cdMult);
  }

  triggerDash() {
    if (this.dashCooldownTimer > 0 || this.isDowned) return;

    const { forwardVec, rightVec, moveX, moveZ } = this._getMoveVectors();
    const dir = new THREE.Vector3();

    if (Math.abs(moveX) > 0.01 || Math.abs(moveZ) > 0.01) {
      dir.addScaledVector(forwardVec, moveZ).addScaledVector(rightVec, moveX).normalize();
      this.dashTiltTarget = -moveX * 0.115;
    } else {
      dir.copy(forwardVec);
      this.dashTiltTarget = 0.04;
    }

    this._dashTiltVel += this.dashTiltTarget * 10.5;
    this._dashVmVelZ += 0.58;
    this._dashVmPitchVel -= 0.72;
    this._strafeRollVel -= moveX * 0.95;
    this.dashDirection.copy(dir);
    this.dashActiveTimer = DASH_DURATION;
    this.dashCooldownTimer = this.stats.dashCooldown;

    if (this.velocity.y < 0) {
      this.velocity.y = 0;
    }

    if (typeof this.world.triggerPostPulse === 'function') {
      this.world.triggerPostPulse({ aberration: 0.0058, vignette: 0.15 });
    }

    this.audio.playDash();

    // Blessing: Overcharged Core — triggers a Volt shockwave around player on Dash!
    const overchargedStacks = this.blessings
      ? this.blessings.getStacks('OVERCHARGED_CORE')
      : 0;
    if (overchargedStacks > 0) {
      this.audio.playLightning();
      const center = this.position.clone().add(new THREE.Vector3(0, 0.9, 0));
      this._detonateAoE(center, 4.5, 42 * overchargedStacks, '#00f2ff', 'VOLT');
    }
  }

  /**
   * Executes the equipped Tactical Ability (`Q` key):
   * - SHOCK_GRENADE: Arcing voxel ordnance exploding in AoE Volt burst
   * - PHASE_NOVA: Instant radial quantum shockwave around player + restores 25 Shield
   * - AUTO_TURRET: Deploys a hovering voxel sentry drone that auto-fires at Target Dummies / Enemies
   */
  triggerAbility() {
    if (!this.ability || this.abilityCooldownTimer > 0 || this.isDowned) return;

    this.abilityCooldownTimer = this.getEffectiveAbilityCooldown();
    const arch = this.ability.archetypeId;

    // Blessing: Solar Flare Core — firing Q emits a Pyro Nova & boosts weapon damage for 5s
    this._triggerSolarFlareCoreIfActive();

    this.camera.updateMatrixWorld(true);
    const camOrigin = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    this.camera.getWorldPosition(camOrigin);
    this.camera.getWorldDirection(camForward);

    if (arch === 'PHASE_NOVA') {
      this.audio.playDash();
      this.audio.playShoot('scatter');
      this.shield = Math.min(this.stats.maxShield, this.shield + 25);
      const center = this.position.clone().add(new THREE.Vector3(0, 1.0, 0));
      this._detonateAoE(center, this.ability.radius, this.ability.damage, this.ability.color);
      return;
    }

    if (arch === 'AUTO_TURRET') {
      this.audio.playInteract();
      const deployPos = this.position
        .clone()
        .addScaledVector(new THREE.Vector3(camForward.x, 0, camForward.z).normalize(), 1.8)
        .add(new THREE.Vector3(0, 1.35, 0));

      const turretGroup = new THREE.Group();
      turretGroup.position.copy(deployPos);

      const bodyGeom = new THREE.BoxGeometry(0.42, 0.32, 0.48);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x242e3f,
        roughness: 0.45,
        metalness: 0.65,
      });
      const coreGeom = new THREE.BoxGeometry(0.22, 0.16, 0.54);
      const coreMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(this.ability.color),
        emissive: new THREE.Color(this.ability.color),
        emissiveIntensity: 2.2,
      });
      turretGroup.add(new THREE.Mesh(bodyGeom, bodyMat));
      turretGroup.add(new THREE.Mesh(coreGeom, coreMat));
      this.fxGroup.add(turretGroup);

      this.activeTurrets.push({
        group: turretGroup,
        geoms: [bodyGeom, coreGeom],
        mats: [bodyMat, coreMat],
        life: this.ability.duration || 10.0,
        fireTimer: 0.15,
        damage: this.ability.damage,
        color: this.ability.color,
        baseY: deployPos.y,
      });
      return;
    }

    // Default: SHOCK_GRENADE arcing voxel bomb
    this.audio.playJump();
    const nadeGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    const nadeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.ability.color),
      emissive: new THREE.Color(this.ability.color),
      emissiveIntensity: 2.4,
    });
    const nadeMesh = new THREE.Mesh(nadeGeom, nadeMat);
    nadeMesh.position.copy(camOrigin).addScaledVector(camForward, 0.7);
    this.fxGroup.add(nadeMesh);

    const throwVel = camForward.clone().multiplyScalar(19.0).add(new THREE.Vector3(0, 4.2, 0));
    this.activeProjectiles.push({
      mesh: nadeMesh,
      geom: nadeGeom,
      mat: nadeMat,
      vel: throwVel,
      life: 1.8,
      radius: this.ability.radius || 5.2,
      damage: this.ability.damage,
      color: this.ability.color,
    });
  }

  _triggerSolarFlareCoreIfActive() {
    const solarStacks = this.blessings
      ? this.blessings.getStacks('SOLAR_FLARE_CORE')
      : 0;
    if (solarStacks <= 0) return;
    this.solarBuffTimer = 5.0;
    const center = this.position.clone().add(new THREE.Vector3(0, 0.95, 0));
    this._detonateAoE(center, 5.5, 55 * solarStacks, '#ff6d00', 'BURN');
  }

  /**
   * Called whenever an enemy is killed in combat to trigger kill-based Blessings & kill hit-marker!
   */
  notifyEnemyKilled({ centerPos, position, wasChilled = false }) {
    this.triggerHitMarker('KILL');
    if (!this.blessings) return;

    const siphonStacks = this.blessings.getStacks('VAMPIRIC_SIPHON');
    if (siphonStacks > 0) {
      const { shieldRestore } = computeVampiricSiphonStats(siphonStacks);
      if (this.siphonRestoreCooldown <= 0) {
        this.shield = Math.min(this.stats.maxShield, this.shield + shieldRestore);
        this.siphonRestoreCooldown = 0.35;
      }
      this.siphonBuffTimer = 4.0;
    }

    const cryoShatterStacks = this.blessings.getStacks('CRYO_SHATTER');
    if (cryoShatterStacks > 0 && wasChilled) {
      const origin = (centerPos || position || this.position).clone();
      this.audio.playCryoShatter();
      this._detonateAoE(origin, 4.8, 45 * cryoShatterStacks, '#40c4ff', 'CRYO');
    }
  }

  clearActiveEffects() {
    this.damageFlashTimer = 0;
    this.muzzleFlashTimer = 0;
    this._fireFovKick = 0;
    this.siphonBuffTimer = 0;
    this.siphonRestoreCooldown = 0;
    this.solarBuffTimer = 0;
    if (this.muzzleFlashGroup) this.muzzleFlashGroup.visible = false;
    if (this.muzzleLight) this.muzzleLight.intensity = 0;

    for (const t of this.activeTracers) {
      this.fxGroup.remove(t.mesh);
      t.geom.dispose();
      t.mat.dispose();
    }
    this.activeTracers.length = 0;

    for (const ring of this.activeMuzzleRings) {
      this.fxGroup.remove(ring.mesh);
      ring.mat.dispose();
    }
    this.activeMuzzleRings.length = 0;

    for (const arc of this.activeLightningArcs) {
      this.fxGroup.remove(arc.group);
      arc.geoms.forEach((g) => g.dispose());
      arc.mats.forEach((m) => m.dispose());
    }
    this.activeLightningArcs.length = 0;

    for (const s of this.activeSparks) {
      this.fxGroup.remove(s.mesh);
      s.mat.dispose();
    }
    this.activeSparks.length = 0;

    for (const fn of this.floatingNumbers) {
      this.fxGroup.remove(fn.sprite);
      fn.tex.dispose();
      fn.mat.dispose();
    }
    this.floatingNumbers.length = 0;

    for (const p of this.activeProjectiles) {
      this.fxGroup.remove(p.mesh);
      p.geom.dispose();
      p.mat.dispose();
    }
    this.activeProjectiles.length = 0;

    for (const nv of this.activeNovas) {
      this.fxGroup.remove(nv.mesh);
      nv.geom.dispose();
      nv.mat.dispose();
    }
    this.activeNovas.length = 0;

    for (const tur of this.activeTurrets) {
      this.fxGroup.remove(tur.group);
      tur.geoms.forEach((g) => g.dispose());
      tur.mats.forEach((m) => m.dispose());
    }
    this.activeTurrets.length = 0;
  }

  restoreFullVitals() {
    this.isDead = false;
    this.isDowned = false;
    this.reviveProgress = 0;
    this.reviveGraceTimer = 0;
    this._currentEyeHeight = EYE_HEIGHT;
    if (this.localReviveGroup) this.localReviveGroup.visible = false;
    if (this.weaponAnchor) this.weaponAnchor.visible = true;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.hp = this.stats.maxHp;
    this.shield = this.stats.maxShield;
    this.shieldRegenDelayTimer = 0;
    this.damageFlashTimer = 0;
    this.clearActiveEffects();
    if (this.weapon) {
      this.ammoByItemId[this.weapon.id] = this.weapon.magSize;
    }
  }

  /**
   * Revives the local Breacher from Co-op `DOWNED` state back into active combat.
   */
  reviveFromDowned(hpRatio = 0.55, shieldRatio = 0.5) {
    if (!this.isDowned && !this.isDead) return;
    this.isDowned = false;
    this.isDead = false;
    this.reviveProgress = 0;
    this.reviveGraceTimer = 1.4;
    if (this.localReviveGroup) this.localReviveGroup.visible = false;
    if (this.weaponAnchor) this.weaponAnchor.visible = true;
    this.hp = Math.max(1, Math.round(this.stats.maxHp * hpRatio));
    this.shield = Math.round(this.stats.maxShield * shieldRatio);
    this.shieldRegenDelayTimer = 1.5;
    if (this.audio && typeof this.audio.playBlessingPick === 'function') {
      this.audio.playBlessingPick();
    }
  }

  /**
   * Triggers final squad-wipe defeat when all co-op squadmates are downed.
   */
  forceSquadWipeDefeat() {
    if (this.isDead) return;
    this.isDowned = false;
    this.reviveProgress = 0;
    if (this.localReviveGroup) this.localReviveGroup.visible = false;
    this.isDead = true;
    this.clearInputs();
    if (this.onPlayerDefeated) {
      this.onPlayerDefeated();
    }
  }

  /**
   * Routes damage against an enemy or Boss Shield Pylon:
   * - Solo / Host: applies `enemy.takeDamage(...)` directly.
   * - Co-op Client Replica: flashes target locally for responsive gunfeel and sends `ENEMY_DAMAGE` claim to Host.
   */
  _applyDamageToEnemyTarget(enemy, amount, element = 'KINETIC', context = null) {
    if (!enemy || enemy.dead) return { killed: false, damage: 0 };

    if (!this.isClientReplicaMode) {
      return enemy.takeDamage(amount, element, context);
    }

    if (typeof enemy.isShielded === 'function' && enemy.isShielded()) {
      if (enemy.shieldDomeMat) enemy.shieldDomeMat.opacity = 0.45;
      return { killed: false, damage: 0, shielded: true };
    }

    let adjusted = amount;
    let bulwarkReduced = false;
    if (enemy.affixId === 'BULWARK' && context && !context.isAoE && context.sourcePos) {
      const toSource = new THREE.Vector3(
        context.sourcePos.x - enemy.position.x,
        0,
        context.sourcePos.z - enemy.position.z
      );
      if (toSource.lengthSq() > 0.001) {
        toSource.normalize();
        const forward = new THREE.Vector3(
          Math.sin(enemy.root.rotation.y),
          0,
          Math.cos(enemy.root.rotation.y)
        );
        if (forward.dot(toSource) > 0.32) {
          adjusted *= 0.65;
          bulwarkReduced = true;
        }
      }
    }
    if (enemy.aegisProtectedTimer > 0) {
      adjusted *= 0.5;
    }

    const estDmg = Math.max(1, Math.round(adjusted));
    enemy.flashTimer = 0.08;
    enemy.hitJolt = enemy.isBoss ? 0.05 : 0.14;
    if (Array.isArray(enemy.flashable) && enemy.matFlashWhite) {
      for (const item of enemy.flashable) {
        item.mesh.material = enemy.matFlashWhite;
      }
    }
    if (typeof enemy.applyElementalEffect === 'function') {
      enemy.applyElementalEffect(element, estDmg);
    }

    if (this.onEnemyDamageClaim && enemy.netId) {
      this.onEnemyDamageClaim({
        targetId: enemy.netId,
        amount: Math.max(1, Math.round(amount)),
        element,
        isAoE: Boolean(context && context.isAoE),
        sourcePos:
          context && context.sourcePos
            ? {
                x: Number(context.sourcePos.x.toFixed(2)),
                y: Number(context.sourcePos.y.toFixed(2)),
                z: Number(context.sourcePos.z.toFixed(2)),
              }
            : null,
      });
    }

    return {
      killed: false,
      damage: estDmg,
      shieldDamaged: (enemy.affixShield || 0) > 0,
      bulwarkReduced,
    };
  }

  /**
   * Applies incoming enemy or environmental hazard damage:
   * - Brief dash i-frames evade direct projectile hits
   * - Shield absorbs damage first; resets 4.0s out-of-combat shield regen delay
   * - In Co-op (`isCoopSession`), depleting HP enters `DOWNED` state with a 3m revive ring;
   *   in Solo, depleting HP triggers `onPlayerDefeated()` for the Run Summary / Extraction modal
   */
  triggerHitMarker(type = 'HIT') {
    const rank = { HIT: 1, CRIT: 2, KILL: 3 };
    if (this.hitMarkerTimer > 0 && (rank[this.hitMarkerType] || 0) > (rank[type] || 1)) {
      this.hitMarkerTimer = Math.max(this.hitMarkerTimer, 0.11);
      return;
    }
    this.hitMarkerType = type;
    const dur = type === 'KILL' ? 0.19 : type === 'CRIT' ? 0.15 : 0.11;
    this.hitMarkerMaxTimer = dur;
    this.hitMarkerTimer = dur;
  }

  takePlayerDamage(rawAmount, sourcePos = null, isHazard = false) {
    if (this.isDead || this.isDowned || this.reviveGraceTimer > 0) return;
    if (!isHazard && this.dashActiveTimer > 0) return; // Dash evade i-frames!

    const dmg = Math.max(1, Math.round(rawAmount));
    this.shieldRegenDelayTimer = 4.0;
    this.damageFlashTimer = 0.24;

    const brokeShieldOrHeavy = dmg >= 18 || (this.shield > 0 && dmg >= this.shield);
    if (typeof this.world.triggerPostPulse === 'function') {
      this.world.triggerPostPulse({
        aberration: brokeShieldOrHeavy ? 0.0088 : 0.0048,
        vignette: brokeShieldOrHeavy ? 0.26 : 0.16,
      });
    }

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      const overflow = dmg - absorbed;
      if (overflow > 0) {
        this.hp = Math.max(0, this.hp - overflow);
      }
    } else {
      this.hp = Math.max(0, this.hp - dmg);
    }

    // Spring-driven camera/weapon flinch
    this.recoilPitch = Math.min(0.22, this.recoilPitch + 0.035);
    this._recoilPitchVel += 0.55;
    this._recoilRollVel += (Math.random() - 0.5) * 0.8;
    this.audio.playHit(false);

    if (sourcePos && !isHazard) {
      const push = new THREE.Vector3().subVectors(this.position, sourcePos);
      push.y = 0;
      if (push.lengthSq() > 0.01) {
        push.normalize().multiplyScalar(4.2);
        this.velocity.x += push.x;
        this.velocity.z += push.z;
      }
    }

    if (this.hp <= 0 && !this.isDead) {
      if (this.isCoopSession) {
        this.isDowned = true;
        this.hp = 0;
        this.shield = 0;
        this.reviveProgress = 0;
        this.isPrimaryFireDown = false;
        this.isReloading = false;
        if (this.onPlayerDowned) {
          this.onPlayerDowned();
        }
      } else {
        this.isDead = true;
        this.clearInputs();
        if (this.onPlayerDefeated) {
          this.onPlayerDefeated();
        }
      }
    }
  }

  _detonateAoE(center, radius, baseDamage, colorHex, overrideElement = null) {
    const ringGeom = new THREE.RingGeometry(0.35, 0.65, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const ringMesh = new THREE.Mesh(ringGeom, ringMat);
    ringMesh.position.copy(center);
    ringMesh.rotation.x = Math.PI * 0.5;
    this.fxGroup.add(ringMesh);
    this.activeNovas.push({
      mesh: ringMesh,
      geom: ringGeom,
      mat: ringMat,
      life: 0.34,
      maxLife: 0.34,
      maxScale: radius * 1.6,
    });

    this._spawnImpactSparks(center, new THREE.Vector3(0, 1, 0), colorHex, true);

    const elem = overrideElement || (this.ability ? this.ability.element : 'VOLT');
    const cappedCrit = Math.min(MAX_CRIT_CHANCE, this.stats.critChance);
    const seenTargets = new Set();
    const hitCanisters = [];

    for (const mesh of this.world.targetMeshes) {
      const canister = mesh.userData?.hazardCanister;
      if (canister && !canister.exploded && !seenTargets.has(canister)) {
        seenTargets.add(canister);
        if (canister.position.distanceTo(center) <= radius) {
          hitCanisters.push(canister);
        }
        continue;
      }

      const dummy = mesh.userData?.dummyTarget;
      const enemy = mesh.userData?.enemyTarget;
      const target = enemy || dummy;
      if (!target || seenTargets.has(target) || (enemy && enemy.dead)) continue;
      seenTargets.add(target);

      const targetPos = enemy
        ? enemy.getCenterWorldPos()
        : new THREE.Vector3().setFromMatrixPosition(dummy.root.matrixWorld);

      if (targetPos.distanceTo(center) <= radius) {
        const isCrit = Math.random() < cappedCrit;
        const dmg = Math.round(baseDamage * (isCrit ? this.stats.critMultiplier : 1));
        if (enemy) {
          const res = this._applyDamageToEnemyTarget(enemy, dmg, elem, {
            sourcePos: center,
            isAoE: true,
          });
          if (res.shielded) {
            this.spawnFloatingStatusText(targetPos, 'SHIELDED', '#00f2ff');
          } else {
            this.spawnFloatingDamageNumber(targetPos, res.damage ?? dmg, isCrit, colorHex);
          }
          this.triggerHitMarker(res.killed ? 'KILL' : isCrit ? 'CRIT' : 'HIT');
        } else {
          const res = dummy.takeDamage(dmg, this.world.elapsed);
          this.spawnFloatingDamageNumber(res.worldPos, res.damage, isCrit, colorHex);
          this.triggerHitMarker(isCrit ? 'CRIT' : 'HIT');
        }
        this.audio.playHit(isCrit);
      }
    }

    for (const can of hitCanisters) {
      const res = this.world.damageHazardCanister(can, baseDamage, false);
      if (res && res.detonated && this.onCanisterDetonatedLocal) {
        this.onCanisterDetonatedLocal(can.id);
      }
    }
  }

  /**
   * Executes the elemental AoE explosion for a detonated PYRO Barrel or CRYO Cell canister
   * without allocating any dynamic lights.
   */
  executeHazardCanisterBlast(payload) {
    if (!payload || !payload.origin) return;
    const { origin, radius, damage, color, element, kind, isRemote } = payload;

    // Dual layered expanding elemental shockwave rings + spark shower
    for (const [scaleMult, dur, opacity] of [
      [1.65, 0.38, 0.92],
      [1.15, 0.28, 0.72],
    ]) {
      const ringGeom = new THREE.RingGeometry(0.4, 0.8, 28);
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color),
        side: THREE.DoubleSide,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeom, ringMat);
      ringMesh.position.copy(origin);
      ringMesh.rotation.x = Math.PI * 0.5;
      this.fxGroup.add(ringMesh);
      this.activeNovas.push({
        mesh: ringMesh,
        geom: ringGeom,
        mat: ringMat,
        life: dur,
        maxLife: dur,
        maxScale: radius * scaleMult,
      });
    }

    this._spawnImpactSparks(origin, new THREE.Vector3(0, 1, 0), color, true);
    this._spawnImpactSparks(origin, new THREE.Vector3(0, 0.6, 0.4).normalize(), color, false);

    if (kind === 'CRYO' && typeof this.audio.playCryoShatter === 'function') {
      this.audio.playCryoShatter();
    } else if (typeof this.audio.playBossSlam === 'function') {
      this.audio.playBossSlam();
    } else {
      this.audio.playShoot('scatter');
    }

    this.spawnFloatingStatusText(
      origin.clone().add(new THREE.Vector3(0, 0.55, 0)),
      kind === 'CRYO' ? 'CRYO RUPTURE!' : 'VOLATILE PYRO!',
      color
    );

    // Authoritative enemy damage runs on Solo / Host (avoid double-claiming on Client replicas)
    if (!this.isClientReplicaMode || !isRemote) {
      const seen = new Set();
      for (const mesh of this.world.targetMeshes) {
        const enemy = mesh.userData?.enemyTarget;
        const dummy = mesh.userData?.dummyTarget;
        const target = enemy || dummy;
        if (!target || seen.has(target) || (enemy && enemy.dead)) continue;
        seen.add(target);

        const tPos = enemy
          ? enemy.getCenterWorldPos()
          : new THREE.Vector3().setFromMatrixPosition(dummy.root.matrixWorld);
        if (tPos.distanceTo(origin) <= radius) {
          if (enemy) {
            if (!this.isClientReplicaMode) {
              const res = enemy.takeDamage(damage, element, {
                sourcePos: origin,
                isAoE: true,
              });
              if (res.shielded) {
                this.spawnFloatingStatusText(tPos, 'SHIELDED', '#00f2ff');
              } else {
                this.spawnFloatingDamageNumber(tPos, res.damage ?? damage, true, color);
              }
              if (!isRemote) {
                this.triggerHitMarker(res.killed ? 'KILL' : 'CRIT');
              }
            }
          } else {
            const res = dummy.takeDamage(damage, this.world.elapsed);
            this.spawnFloatingDamageNumber(res.worldPos, res.damage, true, color);
          }
        }
      }
    }

    // Mild proximity hazard splash if player stands right beside an exploding barrel (< 2.6m)
    if (this.position.distanceTo(origin) < 2.6) {
      this.takePlayerDamage(16, origin, true);
    }
  }

  /**
   * Spawns a crisp 3D status callout sprite (e.g. "SHIELDED", "RICOCHET", "ARC").
   */
  spawnFloatingStatusText(worldPos, text, colorHex = '#00f2ff') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(5, 8, 15, 0.92)';
    ctx.strokeText(text, 128, 40);
    ctx.fillStyle = colorHex;
    ctx.fillText(text, 128, 40);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 999;
    sprite.position.copy(worldPos).add(new THREE.Vector3(0, 0.4, 0));
    sprite.scale.set(2.1, 0.65, 1);
    this.fxGroup.add(sprite);

    this.floatingNumbers.push({
      sprite,
      tex,
      mat,
      vel: new THREE.Vector3(0, 1.35, 0),
      life: 0.7,
      maxLife: 0.7,
    });
  }

  /**
   * Spawns a crisp 3D floating damage number sprite (with bold gold "+248 CRIT" styling on crits).
   */
  spawnFloatingDamageNumber(worldPos, amount, isCrit = false, elementColor = '#ecf4ff') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const label = isCrit ? `+${amount} CRIT` : `${amount}`;
    ctx.font = isCrit
      ? '800 40px "Chakra Petch", sans-serif'
      : '700 32px "Chakra Petch", sans-serif';

    // Crisp dark outline so numbers pop cleanly against bloom & bright impacts
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(5, 8, 15, 0.92)';
    ctx.strokeText(label, 128, 48);

    ctx.fillStyle = isCrit ? '#ffd000' : elementColor || '#ffffff';
    ctx.fillText(label, 128, 48);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 999;
    sprite.position.copy(worldPos).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 0.55,
        (Math.random() - 0.2) * 0.35,
        (Math.random() - 0.5) * 0.55
      )
    );
    const baseScale = isCrit ? 1.55 : 1.15;
    sprite.scale.set(baseScale * 1.8, baseScale * 0.68, 1);
    this.fxGroup.add(sprite);

    this.floatingNumbers.push({
      sprite,
      tex,
      mat,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, isCrit ? 2.1 : 1.55, (Math.random() - 0.5) * 0.9),
      life: 0.85,
      maxLife: 0.85,
    });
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

  _moveAndSlide(dt) {
    const horizDist = Math.hypot(this.velocity.x * dt, this.velocity.z * dt);
    const subSteps = Math.max(1, Math.min(5, Math.ceil(horizDist / 0.34)));
    const subDt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this._moveAndSlideStep(subDt);
    }
  }

  _moveAndSlideStep(dt) {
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

    if (this.position.y < -18) {
      const entry = this.world && this.world.entrySpawnPos;
      this.resetSpawn(
        entry ? entry.x : 0,
        entry ? entry.y : 0.05,
        entry ? entry.z : 13.5,
        this.yaw
      );
    }
  }

  /**
   * Collects unique living targets (Dungeon Enemies, Boss Shield Pylons, or Hub Target Dummies)
   * within `maxRange` of `origin`, sorted by unshielded-first then nearest distance.
   */
  _findNearestTargets(origin, maxRange, excludeSet = null) {
    const seen = new Set();
    const candidates = [];

    for (const m of this.world.targetMeshes) {
      const en = m.userData?.enemyTarget;
      const dm = m.userData?.dummyTarget;
      const entity = en || dm;
      if (!entity || seen.has(entity) || (en && en.dead)) continue;
      if (excludeSet && excludeSet.has(entity)) continue;
      seen.add(entity);

      const pos = en
        ? en.getCenterWorldPos()
        : new THREE.Vector3()
            .setFromMatrixPosition(dm.root.matrixWorld)
            .add(new THREE.Vector3(0, 1.5, 0));

      const dist = pos.distanceTo(origin);
      if (dist <= maxRange) {
        const shielded = Boolean(en && typeof en.isShielded === 'function' && en.isShielded());
        candidates.push({ entity, isEnemy: Boolean(en), pos, dist, shielded });
      }
    }

    candidates.sort((a, b) => {
      if (a.shielded !== b.shielded) return a.shielded ? 1 : -1;
      return a.dist - b.dist;
    });
    return candidates;
  }

  /**
   * Renders a glowing 3D jagged multi-segment cyan/violet lightning arc between two 3D points!
   */
  _spawnLightningArc(startPos, endPos) {
    const group = new THREE.Group();
    const geoms = [];
    const mats = [];

    const segments = 5;
    const fullDelta = new THREE.Vector3().subVectors(endPos, startPos);
    const totalLen = fullDelta.length();
    if (totalLen < 0.2) return;

    const points = [startPos.clone()];
    for (let i = 1; i < segments; i++) {
      const t = i / segments;
      const pt = startPos.clone().addScaledVector(fullDelta, t);
      pt.x += (Math.random() - 0.5) * 0.65;
      pt.y += (Math.random() - 0.5) * 0.55;
      pt.z += (Math.random() - 0.5) * 0.65;
      points.push(pt);
    }
    points.push(endPos.clone());

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segDelta = new THREE.Vector3().subVectors(b, a);
      const segLen = Math.max(0.05, segDelta.length());

      const colorHex = i % 2 === 0 ? '#00f2ff' : '#b388ff';
      const geom = new THREE.BoxGeometry(0.055, 0.055, segLen);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.98,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.copy(a).addScaledVector(segDelta, 0.5);
      mesh.lookAt(b);
      group.add(mesh);

      geoms.push(geom);
      mats.push(mat);
    }

    this.fxGroup.add(group);
    this.activeLightningArcs.push({
      group,
      geoms,
      mats,
      life: 0.18,
      maxLife: 0.18,
    });
  }

  /**
   * Fires primary hitscan weapon using live computed stats + all active Cyber-Forge Blessings!
   */
  _tryFireWeapon() {
    if (!this.weapon || this.isReloading || this.fireCooldown > 0 || this.isDowned) return;
    if (!this.weapon.automatic && this.semiAutoLatched) return;

    const wId = this.weapon.id;
    const curAmmo = this.ammoByItemId[wId] ?? this.weapon.magSize;
    if (curAmmo <= 0) {
      this.reload();
      return;
    }

    // Active Blessing stack lookups
    const b = this.blessings;
    const splitStacks = b ? b.getStacks('SPLIT_CHAMBER') : 0;
    const chainStacks = b ? b.getStacks('CHAIN_LIGHTNING') : 0;
    const cryoStacks = b ? b.getStacks('CRYO_SHATTER') : 0;
    const glacialStacks = b ? b.getStacks('GLACIAL_ROUNDS') : 0;
    const thermalStacks = b ? b.getStacks('THERMAL_DETONATION') : 0;
    const infernoStacks = b ? b.getStacks('INFERNO_PAYLOAD') : 0;
    const ricochetStacks = b ? b.getStacks('RICOCHET_ROUNDS') : 0;
    const execStacks = b ? b.getStacks('EXECUTIONER') : 0;
    const siphonStacks = b ? b.getStacks('VAMPIRIC_SIPHON') : 0;
    const staticStacks = b ? b.getStacks('STATIC_OVERLOAD') : 0;
    const solarStacks = b ? b.getStacks('SOLAR_FLARE_CORE') : 0;

    // Vampiric Siphon fire rate haste (diminishing returns above stack 2)
    const siphonHaste =
      this.siphonBuffTimer > 0 && siphonStacks > 0
        ? 1 + computeVampiricSiphonStats(siphonStacks).hasteBonus
        : 1.0;

    this.ammoByItemId[wId] = curAmmo - 1;
    this.fireCooldown = 1.0 / (this.weapon.fireRate * siphonHaste);
    if (!this.weapon.automatic) {
      this.semiAutoLatched = true;
    }

    this.shotCounter += 1;
    const isOverloadedShot = staticStacks > 0 && this.shotCounter % 4 === 0;

    // Audio, multi-vane muzzle flash & dynamic light/ring burst
    this.audio.playShoot(this.weapon.soundType || this.weapon.archetypeId);
    if (isOverloadedShot) {
      this.audio.playLightning();
    }

    const dominantSchool = b ? b.getDominantSchool() : null;
    const activeShotColor = isOverloadedShot
      ? '#b388ff'
      : dominantSchool
      ? dominantSchool.color
      : this.weapon.color;

    const arch = this.weapon.archetypeId;
    const isScatter = arch === 'ARC_SCATTERGUN';
    const isRail = arch === 'RAIL_REVOLVER';
    const flashDur = isScatter ? 0.082 : isRail ? 0.076 : 0.058;
    const peakLight = (isScatter ? 8.2 : isRail ? 7.6 : 6.4) * (isOverloadedShot ? 1.18 : 1.0);

    this.muzzleFlashMaxTimer = flashDur;
    this.muzzleFlashTimer = flashDur;
    this._muzzlePeakIntensity = peakLight;
    this._vmFireImpulse = 1;

    const shotCol = new THREE.Color(activeShotColor);
    this.muzzleFlashMat.color.copy(shotCol);
    this.muzzleFlashMat.opacity = 0.96;
    if (this.muzzleCoreMat) this.muzzleCoreMat.opacity = 1.0;
    if (this.muzzleRingMat) {
      this.muzzleRingMat.color.copy(shotCol).lerp(new THREE.Color(0xffffff), 0.28);
      this.muzzleRingMat.opacity = 0.92;
    }
    if (this.muzzleLocalRing) {
      this.muzzleLocalRing.scale.setScalar(0.46);
    }
    this.muzzleLight.color.copy(shotCol);
    this.muzzleLight.intensity = peakLight;

    this.muzzleFlashGroup.visible = true;
    if (this.muzzleFlashStar) {
      this.muzzleFlashStar.rotation.z = Math.random() * Math.PI;
      const starScale = isScatter ? 1.32 : isRail ? 1.18 : 0.96 + Math.random() * 0.14;
      this.muzzleFlashStar.scale.setScalar(starScale);
    }

    // Snappy 6-DOF spring-damped recoil kickback & subtle FOV punch
    const kickScale = isScatter ? 1.62 : isRail ? 1.46 : 1.0;
    this.recoilOffsetZ = Math.min(0.155, this.recoilOffsetZ + 0.038 * kickScale);
    this._recoilVelZ = Math.min(1.85, this._recoilVelZ + 0.82 * kickScale);
    this._recoilOffsetY = Math.min(0.036, this._recoilOffsetY + 0.0065 * kickScale);
    this._recoilVelY = Math.min(0.55, this._recoilVelY + 0.22 * kickScale);
    this.recoilPitch = Math.min(0.28, this.recoilPitch + 0.041 * kickScale);
    this._recoilPitchVel = Math.min(2.35, this._recoilPitchVel + 0.96 * kickScale);
    this._recoilYawVel += (Math.random() - 0.5) * 0.52 * kickScale;
    this._recoilRollVel += (Math.random() - 0.5) * 1.12 * kickScale;
    this._fireFovKick = Math.min(2.4, this._fireFovKick + (isScatter ? 1.45 : isRail ? 1.15 : 0.52));

    this.camera.updateMatrixWorld(true);
    const muzzleWorldPos = new THREE.Vector3();
    this.muzzleTip.getWorldPosition(muzzleWorldPos);

    const camOrigin = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    this.camera.getWorldPosition(camOrigin);
    this.camera.getWorldDirection(camForward);

    // Crisp world-space expanding muzzle shockwave ring burst (zero dynamic lights)
    this._spawnMuzzleRingBurst(muzzleWorldPos, camForward, activeShotColor, {
      doubleRing: isScatter || isRail || isOverloadedShot,
      maxScale: isScatter ? 3.35 : isRail ? 2.75 : 1.95,
      duration: isScatter ? 0.125 : isRail ? 0.115 : 0.09,
    });

    const camRight = new THREE.Vector3()
      .crossVectors(camForward, new THREE.Vector3(0, 1, 0))
      .normalize();
    const camUp = new THREE.Vector3().crossVectors(camRight, camForward).normalize();

    // Split Chamber: +1 extra projectile per stack (+2 per stack on Scatterguns)
    const basePellets = this.weapon.pellets || 1;
    const bonusPellets = splitStacks > 0 ? (basePellets > 1 ? splitStacks * 2 : splitStacks) : 0;
    const pellets = basePellets + bonusPellets;
    const effectiveSpread =
      bonusPellets > 0 ? Math.max(0.017, this.weapon.spread) : this.weapon.spread;

    const combinedTargets = [...this.world.targetMeshes, ...this.world.raycastMeshes];
    let anyTargetHit = false;
    let anyCrit = false;
    const shotEndpoints = [];

    // Aggregate multi-pellet & ricochet hits per target
    const targetDamageAccumulator = new Map();
    const canisterDamageAccumulator = new Map();

    const recordTargetDamage = (targetEntity, isEnemy, dmg, isCrit, hitPoint) => {
      const prev = targetDamageAccumulator.get(targetEntity) || {
        isEnemy,
        total: 0,
        isCrit: false,
        hitPoint: hitPoint.clone(),
      };
      prev.total += dmg;
      prev.isCrit = prev.isCrit || isCrit;
      prev.hitPoint = hitPoint.clone();
      targetDamageAccumulator.set(targetEntity, prev);
    };

    const computePelletDamage = (enemy, isCrit) => {
      let mult = isCrit ? this.stats.critMultiplier : 1.0;

      if (this.solarBuffTimer > 0 && solarStacks > 0) {
        mult *= 1 + 0.25 + (solarStacks - 1) * 0.15;
      }
      if (isOverloadedShot) {
        mult *= 1 + 0.75 + (staticStacks - 1) * 0.45;
      }
      if (infernoStacks > 0) {
        mult *= 1 + 0.2 + (infernoStacks - 1) * 0.12;
      }
      if (enemy) {
        if (cryoStacks > 0 && enemy.cryoTimer > 0) {
          mult *= 1 + 0.25 + (cryoStacks - 1) * 0.15;
        }
        const lowHp = enemy.maxHp > 0 && enemy.hp / enemy.maxHp <= 0.4;
        if (execStacks > 0 && (lowHp || enemy.isBoss)) {
          mult *= 1 + 0.6 + (execStacks - 1) * 0.35;
        }
      }
      return Math.max(1, Math.round(this.weapon.damage * mult));
    };

    for (let p = 0; p < pellets; p++) {
      const spreadX = (Math.random() - 0.5) * 2 * effectiveSpread;
      const spreadY = (Math.random() - 0.5) * 2 * effectiveSpread;

      const rayDir = camForward
        .clone()
        .addScaledVector(camRight, spreadX)
        .addScaledVector(camUp, spreadY)
        .normalize();

      this.raycaster.set(camOrigin, rayDir);
      this.raycaster.near = 0.1;
      this.raycaster.far = 180;

      const hits = this.raycaster.intersectObjects(combinedTargets, false);
      let endPoint;

      if (hits.length > 0) {
        const hit = hits[0];
        endPoint = hit.point.clone();
        const normal = hit.face
          ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
          : rayDir.clone().negate();

        const dummy = hit.object.userData?.dummyTarget;
        const enemy = hit.object.userData?.enemyTarget;
        const canister = hit.object.userData?.hazardCanister;
        const targetEntity = enemy || dummy;

        const isWeakpoint = Boolean(hit.object.userData?.isWeakpoint);
        const chillCritBonus =
          glacialStacks > 0 && enemy && enemy.cryoTimer > 0
            ? 0.15 + (glacialStacks - 1) * 0.1
            : 0;
        const cappedCritChance = Math.min(
          MAX_CRIT_CHANCE,
          this.stats.critChance + chillCritBonus
        );
        const isCrit = isWeakpoint || Math.random() < cappedCritChance;

        if (targetEntity) {
          anyTargetHit = true;
          if (isCrit) anyCrit = true;
          const dmg = computePelletDamage(enemy, isCrit);
          recordTargetDamage(targetEntity, Boolean(enemy), dmg, isCrit, endPoint);
        } else if (canister && !canister.exploded) {
          anyTargetHit = true;
          const dmg = computePelletDamage(null, false);
          const prev = canisterDamageAccumulator.get(canister) || {
            total: 0,
            hitPoint: endPoint.clone(),
          };
          prev.total += dmg;
          prev.hitPoint = endPoint.clone();
          canisterDamageAccumulator.set(canister, prev);
        } else if (ricochetStacks > 0) {
          const ricoRange = 10 + (ricochetStacks - 1) * 3;
          const nearby = this._findNearestTargets(endPoint, ricoRange);
          if (nearby.length > 0) {
            anyTargetHit = true;
            if (isCrit) anyCrit = true;
            const bounce = nearby[0];
            const ricoMult = 0.75 + (ricochetStacks - 1) * 0.15;
            const ricoDmg = Math.max(
              1,
              Math.round(computePelletDamage(bounce.isEnemy ? bounce.entity : null, isCrit) * ricoMult)
            );
            this._spawnTracer(endPoint, bounce.pos, '#ffd54f');
            this._spawnImpactSparks(bounce.pos, new THREE.Vector3(0, 1, 0), '#ffd54f', isCrit);
            recordTargetDamage(bounce.entity, bounce.isEnemy, ricoDmg, isCrit, bounce.pos);
          }
        }

        this._spawnImpactSparks(
          endPoint,
          normal,
          canister ? canister.color : activeShotColor,
          Boolean(targetEntity && isCrit)
        );
      } else {
        endPoint = camOrigin.clone().addScaledVector(rayDir, 95);
      }

      shotEndpoints.push(endPoint);
      this._spawnTracer(muzzleWorldPos, endPoint, activeShotColor);
    }

    if (this.onLocalShot) {
      this.onLocalShot({
        muzzle: {
          x: Number(muzzleWorldPos.x.toFixed(2)),
          y: Number(muzzleWorldPos.y.toFixed(2)),
          z: Number(muzzleWorldPos.z.toFixed(2)),
        },
        ends: shotEndpoints.slice(0, 6).map((pt) => ({
          x: Number(pt.x.toFixed(2)),
          y: Number(pt.y.toFixed(2)),
          z: Number(pt.z.toFixed(2)),
        })),
        color: activeShotColor,
        sound: this.weapon.soundType || this.weapon.archetypeId,
      });
    }

    // Resolve Destructible Hazard Canister hits
    for (const [canister, cInfo] of canisterDamageAccumulator.entries()) {
      const res = this.world.damageHazardCanister(canister, cInfo.total, false);
      if (res && res.detonated) {
        anyCrit = true;
        if (this.onCanisterDetonatedLocal) {
          this.onCanisterDetonatedLocal(canister.id);
        }
      } else if (res) {
        this.spawnFloatingDamageNumber(cInfo.hitPoint, cInfo.total, false, canister.color);
      }
    }

    // Resolve primary element imbue (weapon element + Cryo/Pyro blessings)
    let resolvedElement = this.weapon.element || 'KINETIC';
    if (cryoStacks > 0 || glacialStacks > 0) {
      resolvedElement = 'CRYO';
    } else if (infernoStacks > 0) {
      resolvedElement = 'BURN';
    }

    const numColor =
      dominantSchool
        ? dominantSchool.color
        : this.weapon.element && this.weapon.element !== 'KINETIC'
        ? this.weapon.color
        : '#ffffff';

    let anyKilled = false;

    for (const [target, info] of targetDamageAccumulator.entries()) {
      const numOrigin = info.hitPoint.clone().add(new THREE.Vector3(0, 0.25, 0));
      let wasShielded = false;
      let dealtDamage = info.total;

      if (info.isEnemy) {
        const res = this._applyDamageToEnemyTarget(target, info.total, resolvedElement, {
          sourcePos: this.position,
          isAoE: false,
        });
        if (res.killed) anyKilled = true;
        if (res.shielded) {
          wasShielded = true;
          this.spawnFloatingStatusText(numOrigin, 'SHIELDED', '#00f2ff');
        } else {
          dealtDamage = res.damage ?? info.total;
          if ((cryoStacks > 0 || glacialStacks > 0) && infernoStacks > 0) {
            target.applyElementalEffect('BURN', dealtDamage);
          }
          const finalNumCol = res.shieldDamaged
            ? '#29b6f6'
            : res.bulwarkReduced
            ? '#d1c4e9'
            : numColor;
          this.spawnFloatingDamageNumber(numOrigin, dealtDamage, info.isCrit, finalNumCol);
        }
      } else {
        target.takeDamage(info.total, this.world.elapsed);
        this.spawnFloatingDamageNumber(numOrigin, info.total, info.isCrit, numColor);
      }

      if (wasShielded) continue;

      // Blessing: Chain Lightning — 35% (+15%/stack) chance to arc lightning bolts to up to 3+ nearby foes
      if (chainStacks > 0) {
        const arcChance = Math.min(0.95, 0.35 + (chainStacks - 1) * 0.15);
        if (Math.random() < arcChance) {
          const maxChains = 2 + chainStacks;
          const arcDmg = Math.max(
            2,
            Math.round(dealtDamage * (0.55 + (chainStacks - 1) * 0.15))
          );
          const visited = new Set([target]);
          let currentOrigin = info.isEnemy
            ? target.getCenterWorldPos()
            : info.hitPoint.clone();
          let chainedAny = false;

          for (let c = 0; c < maxChains; c++) {
            const nextTargets = this._findNearestTargets(currentOrigin, 11.5, visited);
            if (nextTargets.length === 0) break;
            const hop = nextTargets[0];
            visited.add(hop.entity);
            this._spawnLightningArc(currentOrigin, hop.pos);

            if (hop.isEnemy) {
              const hopRes = this._applyDamageToEnemyTarget(hop.entity, arcDmg, 'VOLT', {
                sourcePos: currentOrigin,
                isAoE: true,
              });
              if (hopRes.killed) anyKilled = true;
              if (hopRes.shielded) {
                this.spawnFloatingStatusText(hop.pos, 'SHIELDED', '#00f2ff');
              } else {
                this.spawnFloatingDamageNumber(
                  hop.pos,
                  hopRes.damage ?? arcDmg,
                  false,
                  '#00f2ff'
                );
              }
            } else {
              hop.entity.takeDamage(arcDmg, this.world.elapsed);
              this.spawnFloatingDamageNumber(hop.pos, arcDmg, false, '#00f2ff');
            }

            currentOrigin = hop.pos;
            chainedAny = true;
          }

          if (chainedAny) {
            this.audio.playLightning();
          }
        }
      }

      // Blessing: Thermal Detonation — Critical hits trigger an explosive Pyro fire blast!
      if (info.isCrit && thermalStacks > 0) {
        const blastDmg = Math.max(
          4,
          Math.round(info.total * (0.5 + (thermalStacks - 1) * 0.25))
        );
        this._detonateAoE(info.hitPoint.clone(), 3.8, blastDmg, '#ff6d00', 'BURN');
      }
    }

    if (anyTargetHit) {
      this.audio.playHit(anyCrit);
      this.triggerHitMarker(anyKilled ? 'KILL' : anyCrit ? 'CRIT' : 'HIT');
    }

    if (this.ammoByItemId[wId] <= 0) {
      this.reload();
    }
  }

  /**
   * Renders tracer beams, muzzle ring bursts, and impact sparks for a remote co-op teammate's gunfire.
   */
  spawnRemotePeerShotFx(shot, avatarMuzzlePos = null) {
    if (!shot || !Array.isArray(shot.ends)) return;
    const start = avatarMuzzlePos
      ? avatarMuzzlePos.clone()
      : new THREE.Vector3(shot.muzzle?.x || 0, shot.muzzle?.y || 1.3, shot.muzzle?.z || 0);
    const color = shot.color || '#00f2ff';
    if (this.audio) {
      this.audio.playShoot(shot.sound || 'pulse');
    }
    if (shot.ends.length > 0) {
      const firstEnd = new THREE.Vector3(
        shot.ends[0].x || 0,
        shot.ends[0].y || 0,
        shot.ends[0].z || 0
      );
      const shotDir = firstEnd.sub(start);
      if (shotDir.lengthSq() > 0.001) {
        shotDir.normalize();
        this._spawnMuzzleRingBurst(start, shotDir, color, {
          doubleRing: String(shot.sound || '').includes('scatter') || String(shot.sound || '').includes('rail'),
          maxScale: 2.2,
          duration: 0.1,
        });
      }
    }
    for (const pt of shot.ends) {
      const end = new THREE.Vector3(pt.x || 0, pt.y || 0, pt.z || 0);
      this._spawnTracer(start, end, color);
      if (start.distanceTo(end) < 82) {
        this._spawnImpactSparks(end, new THREE.Vector3(0, 1, 0), color, false);
      }
    }
  }

  /**
   * Spawns 1–2 crisp additive shockwave rings perpendicular to the barrel axis at the muzzle
   * using shared `_muzzleRingGeom` (zero per-shot geometry allocations and zero dynamic lights).
   */
  _spawnMuzzleRingBurst(origin, forwardDir, colorHex, opts = {}) {
    if (!this._muzzleRingGeom || !origin || !forwardDir) return;
    const baseCol = new THREE.Color(colorHex || '#00f2ff');
    const maxScale = opts.maxScale ?? 2.0;
    const dur = opts.duration ?? 0.095;
    const layers = opts.doubleRing
      ? [
          { offset: 0.015, startScale: 0.55, endScale: maxScale, life: dur, op: 0.88, whiteMix: 0.22 },
          { offset: 0.085, startScale: 0.35, endScale: maxScale * 0.66, life: dur * 0.82, op: 0.95, whiteMix: 0.58 },
        ]
      : [{ offset: 0.02, startScale: 0.5, endScale: maxScale, life: dur, op: 0.86, whiteMix: 0.28 }];

    for (const layer of layers) {
      const mat = new THREE.MeshBasicMaterial({
        color: baseCol.clone().lerp(new THREE.Color(0xffffff), layer.whiteMix),
        transparent: true,
        opacity: layer.op,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._muzzleRingGeom, mat);
      mesh.position.copy(origin).addScaledVector(forwardDir, layer.offset);
      mesh.lookAt(
        mesh.position.x + forwardDir.x,
        mesh.position.y + forwardDir.y,
        mesh.position.z + forwardDir.z
      );
      mesh.scale.setScalar(layer.startScale);
      this.fxGroup.add(mesh);
      this.activeMuzzleRings.push({
        mesh,
        mat,
        life: layer.life,
        maxLife: layer.life,
        startScale: layer.startScale,
        endScale: layer.endScale,
        baseOpacity: layer.op,
      });
    }
  }

  _spawnTracer(startPos, endPos, colorHex) {
    const delta = new THREE.Vector3().subVectors(endPos, startPos);
    const dist = delta.length();
    if (dist < 0.15) return;

    const thickness = this.weapon?.archetypeId === 'RAIL_REVOLVER' ? 0.044 : 0.025;
    const geom = new THREE.BoxGeometry(thickness, thickness, dist);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.94,
    });

    const beam = new THREE.Mesh(geom, mat);
    beam.position.copy(startPos).addScaledVector(delta, 0.5);
    beam.lookAt(endPos);
    this.fxGroup.add(beam);

    const maxLife = this.weapon?.archetypeId === 'RAIL_REVOLVER' ? 0.14 : 0.075;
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

      const jitter = new THREE.Vector3(
        (Math.random() - 0.5) * 2.3,
        Math.random() * 1.9,
        (Math.random() - 0.5) * 2.3
      );
      const vel = normal
        .clone()
        .multiplyScalar(3.2 + Math.random() * 4.2)
        .add(jitter);

      spark.scale.setScalar(isCrit ? 1.25 : 0.95);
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
    // 1. Tracers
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

    // 1a. World-space Expanding Muzzle Shockwave Rings
    for (let i = this.activeMuzzleRings.length - 1; i >= 0; i--) {
      const r = this.activeMuzzleRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.fxGroup.remove(r.mesh);
        r.mat.dispose();
        this.activeMuzzleRings.splice(i, 1);
      } else {
        const progress = 1 - r.life / r.maxLife;
        const eased = 1 - (1 - progress) * (1 - progress);
        const sc = THREE.MathUtils.lerp(r.startScale, r.endScale, eased);
        r.mesh.scale.setScalar(sc);
        r.mat.opacity = r.baseOpacity * (1 - progress) * (1 - progress * 0.35);
      }
    }

    // 1b. Chain Lightning 3D Arcs
    for (let i = this.activeLightningArcs.length - 1; i >= 0; i--) {
      const arc = this.activeLightningArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        this.fxGroup.remove(arc.group);
        arc.geoms.forEach((g) => g.dispose());
        arc.mats.forEach((m) => m.dispose());
        this.activeLightningArcs.splice(i, 1);
      } else {
        const ratio = arc.life / arc.maxLife;
        for (const m of arc.mats) {
          m.opacity = ratio;
        }
      }
    }

    // 2. Voxel impact sparks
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

    // 3. Floating 3D Damage Numbers & Status Sprites
    for (let i = this.floatingNumbers.length - 1; i >= 0; i--) {
      const fn = this.floatingNumbers[i];
      fn.life -= dt;
      if (fn.life <= 0) {
        this.fxGroup.remove(fn.sprite);
        fn.tex.dispose();
        fn.mat.dispose();
        this.floatingNumbers.splice(i, 1);
      } else {
        fn.vel.y -= 2.2 * dt;
        fn.sprite.position.addScaledVector(fn.vel, dt);
        const ratio = fn.life / fn.maxLife;
        fn.mat.opacity = Math.min(1, ratio * 1.5);
      }
    }

    // 4. Arcing Grenade Projectiles
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const p = this.activeProjectiles[i];
      p.life -= dt;
      p.vel.y -= 22.0 * dt;
      const nextPos = p.mesh.position.clone().addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 9;
      p.mesh.rotation.y += dt * 12;

      let hitSomething = nextPos.y <= -8.0 || p.life <= 0;
      if (!hitSomething) {
        for (const c of this.world.colliders) {
          if (c.containsPoint(nextPos)) {
            hitSomething = true;
            break;
          }
        }
      }
      if (!hitSomething) {
        for (const m of this.world.targetMeshes) {
          const en = m.userData?.enemyTarget;
          if (en && !en.dead && en.getCenterWorldPos().distanceTo(nextPos) < en.radius + 0.45) {
            hitSomething = true;
            break;
          }
        }
      }

      if (hitSomething) {
        this.audio.playShoot('scatter');
        this._detonateAoE(p.mesh.position.clone(), p.radius, p.damage, p.color);
        this.fxGroup.remove(p.mesh);
        p.geom.dispose();
        p.mat.dispose();
        this.activeProjectiles.splice(i, 1);
      } else {
        p.mesh.position.copy(nextPos);
      }
    }

    // 5. Expanding Nova Rings
    for (let i = this.activeNovas.length - 1; i >= 0; i--) {
      const nv = this.activeNovas[i];
      nv.life -= dt;
      if (nv.life <= 0) {
        this.fxGroup.remove(nv.mesh);
        nv.geom.dispose();
        nv.mat.dispose();
        this.activeNovas.splice(i, 1);
      } else {
        const progress = 1 - nv.life / nv.maxLife;
        const s = 0.5 + progress * nv.maxScale;
        nv.mesh.scale.set(s, s, 1);
        nv.mat.opacity = (1 - progress) * 0.85;
      }
    }

    // 6. Deployed Auto-Turret Drones (prioritizes unshielded targets like Boss Shield Crystal Pylons!)
    for (let i = this.activeTurrets.length - 1; i >= 0; i--) {
      const tur = this.activeTurrets[i];
      tur.life -= dt;
      if (tur.life <= 0) {
        this.fxGroup.remove(tur.group);
        tur.geoms.forEach((g) => g.dispose());
        tur.mats.forEach((m) => m.dispose());
        this.activeTurrets.splice(i, 1);
        continue;
      }

      tur.group.position.y = tur.baseY + Math.sin(performance.now() * 0.005 + i) * 0.08;
      tur.fireTimer -= dt;

      const candidates = this._findNearestTargets(tur.group.position, 24.0);
      if (candidates.length > 0) {
        const nearest = candidates[0];
        tur.group.lookAt(nearest.pos);
        if (tur.fireTimer <= 0) {
          tur.fireTimer = 0.3;
          this.audio.playShoot('pulse');
          const isCrit = Math.random() < Math.min(MAX_CRIT_CHANCE, this.stats.critChance);
          const dmg = Math.round(tur.damage * (isCrit ? this.stats.critMultiplier : 1));
          this._spawnTracer(tur.group.position.clone(), nearest.pos, tur.color);
          if (nearest.isEnemy) {
            const res = this._applyDamageToEnemyTarget(nearest.entity, dmg, 'KINETIC', {
              sourcePos: tur.group.position,
              isAoE: false,
            });
            if (res.shielded) {
              this.spawnFloatingStatusText(nearest.pos, 'SHIELDED', '#00f2ff');
            } else {
              this.spawnFloatingDamageNumber(
                nearest.pos,
                res.damage ?? dmg,
                isCrit,
                tur.color
              );
            }
          } else {
            nearest.entity.takeDamage(dmg, this.world.elapsed);
            this.spawnFloatingDamageNumber(nearest.pos, dmg, isCrit, tur.color);
          }
        }
      } else {
        tur.group.rotation.y += dt * 1.4;
      }
    }
  }

  _syncCameraTransform(dt, horizontalSpeed = 0) {
    if (this.dashActiveTimer <= 0) {
      this.dashTiltTarget = 0;
    }
    // Damped spring roll for directional Shift Dash
    const tiltForce = (this.dashTiltTarget - this.dashTiltCurrent) * 260;
    this._dashTiltVel = (this._dashTiltVel + tiltForce * dt) * Math.exp(-19 * dt);
    this.dashTiltCurrent += this._dashTiltVel * dt;

    const desiredEye = this.isDowned ? 0.76 : EYE_HEIGHT;
    this._currentEyeHeight = THREE.MathUtils.lerp(
      this._currentEyeHeight,
      desiredEye,
      Math.min(1, dt * 10)
    );

    let camBobY = 0;
    let camBobX = 0;
    if (this.isGrounded && horizontalSpeed > 0.6 && this.dashActiveTimer <= 0) {
      const freq = this.isDowned ? 6.0 : this.keys.sprint ? 13.5 : 10.2;
      this.bobPhase += dt * freq;
      this.bobAmount = THREE.MathUtils.lerp(this.bobAmount, 1, Math.min(1, dt * 12));
      camBobY = Math.sin(this.bobPhase) * 0.038 * this.bobAmount;
      camBobX = Math.cos(this.bobPhase * 0.5) * 0.022 * this.bobAmount;
    } else {
      this.bobAmount = THREE.MathUtils.lerp(this.bobAmount, 0, Math.min(1, dt * 10));
      camBobY = Math.sin(this.bobPhase) * 0.038 * this.bobAmount;
    }

    const downedTilt = this.isDowned ? 0.08 : 0;
    this.camera.position.set(
      this.position.x + camBobX,
      this.position.y + this._currentEyeHeight + camBobY + this._landDipY * 0.45,
      this.position.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, this.dashTiltCurrent + downedTilt, 'YXZ');

    this._fireFovKick *= Math.exp(-24 * dt);
    if (this._fireFovKick < 0.01) this._fireFovKick = 0;

    const baseFov = this.baseFov || 76;
    const moveFov =
      this.dashActiveTimer > 0
        ? baseFov + 8
        : this.keys.sprint && horizontalSpeed > 1 && !this.isDowned
        ? baseFov + 3
        : baseFov;
    const targetFov = moveFov + this._fireFovKick;
    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 16));
      this.camera.updateProjectionMatrix();
    }
  }

  _updateViewmodel(dt, horizontalSpeed) {
    if (this.weaponAnchor) {
      this.weaponAnchor.visible = !this.isDowned;
    }

    // 1. Snappy 6-DOF Hooke's-law recoil springs (Z kickback, Y muzzle hop, pitch climb, yaw & roll torque)
    const recDamp = Math.exp(-24 * dt);
    this._recoilVelZ = (this._recoilVelZ - this.recoilOffsetZ * 320 * dt) * recDamp;
    this.recoilOffsetZ = THREE.MathUtils.clamp(this.recoilOffsetZ + this._recoilVelZ * dt, -0.024, 0.175);

    this._recoilVelY = (this._recoilVelY - this._recoilOffsetY * 310 * dt) * recDamp;
    this._recoilOffsetY = THREE.MathUtils.clamp(this._recoilOffsetY + this._recoilVelY * dt, -0.035, 0.045);

    this._recoilPitchVel = (this._recoilPitchVel - this.recoilPitch * 295 * dt) * recDamp;
    this.recoilPitch = THREE.MathUtils.clamp(this.recoilPitch + this._recoilPitchVel * dt, -0.18, 0.34);

    this._recoilYawVel = (this._recoilYawVel - this._recoilYaw * 270 * dt) * recDamp;
    this._recoilYaw = THREE.MathUtils.clamp(this._recoilYaw + this._recoilYawVel * dt, -0.12, 0.12);

    this._recoilRollVel = (this._recoilRollVel - this._recoilRoll * 265 * dt) * recDamp;
    this._recoilRoll = THREE.MathUtils.clamp(this._recoilRoll + this._recoilRollVel * dt, -0.2, 0.2);

    // 2. Smooth procedural mouse-look sway (translational lag + rotational wrist follow/roll)
    const targetDecay = Math.exp(-15 * dt);
    this._swayTargetX *= targetDecay;
    this._swayTargetY *= targetDecay;
    this._swayRotTargetX *= targetDecay;
    this._swayRotTargetY *= targetDecay;
    this._swayRollTarget *= targetDecay;

    const swayDamp = Math.exp(-19 * dt);
    this._swayVelX = (this._swayVelX + (this._swayTargetX - this.swayX) * 235 * dt) * swayDamp;
    this._swayVelY = (this._swayVelY + (this._swayTargetY - this.swayY) * 235 * dt) * swayDamp;
    this.swayX = THREE.MathUtils.clamp(this.swayX + this._swayVelX * dt, -0.056, 0.056);
    this.swayY = THREE.MathUtils.clamp(this.swayY + this._swayVelY * dt, -0.052, 0.052);

    this._swayRotVelX = (this._swayRotVelX + (this._swayRotTargetX - this._swayRotX) * 245 * dt) * swayDamp;
    this._swayRotVelY = (this._swayRotVelY + (this._swayRotTargetY - this._swayRotY) * 245 * dt) * swayDamp;
    this._swayRollVel = (this._swayRollVel + (this._swayRollTarget - this._swayRoll) * 225 * dt) * swayDamp;
    this._swayRotX = THREE.MathUtils.clamp(this._swayRotX + this._swayRotVelX * dt, -0.12, 0.12);
    this._swayRotY = THREE.MathUtils.clamp(this._swayRotY + this._swayRotVelY * dt, -0.14, 0.14);
    this._swayRoll = THREE.MathUtils.clamp(this._swayRoll + this._swayRollVel * dt, -0.11, 0.11);

    // 3. Landing suspension dip, airborne vertical velocity lag & dash tuck/cant springs
    const landDamp = Math.exp(-18 * dt);
    this._landDipVelY = (this._landDipVelY - this._landDipY * 215 * dt) * landDamp;
    this._landDipY = THREE.MathUtils.clamp(this._landDipY + this._landDipVelY * dt, -0.078, 0.038);

    const targetAirLag = this.isGrounded
      ? 0
      : THREE.MathUtils.clamp(-this.velocity.y * 0.0022, -0.022, 0.022);
    this._airLagY = THREE.MathUtils.lerp(this._airLagY, targetAirLag, Math.min(1, dt * 11));

    const dashTargetZ = this.dashActiveTimer > 0 ? 0.052 : 0;
    const dashTargetPitch = this.dashActiveTimer > 0 ? -0.065 : 0;
    const dashDamp = Math.exp(-20 * dt);
    this._dashVmVelZ = (this._dashVmVelZ + (dashTargetZ - this._dashVmZ) * 260 * dt) * dashDamp;
    this._dashVmZ = THREE.MathUtils.clamp(this._dashVmZ + this._dashVmVelZ * dt, -0.03, 0.09);
    this._dashVmPitchVel =
      (this._dashVmPitchVel + (dashTargetPitch - this._dashVmPitch) * 250 * dt) * dashDamp;
    this._dashVmPitch = THREE.MathUtils.clamp(
      this._dashVmPitch + this._dashVmPitchVel * dt,
      -0.14,
      0.08
    );

    // 4. Velocity-aware strafe tilt & subtle lateral shift
    const strafeInput = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const lateralVelNorm = THREE.MathUtils.clamp(
      (this.velocity.x * rightX + this.velocity.z * rightZ) / Math.max(1, this.stats.moveSpeed),
      -1.35,
      1.35
    );
    const strafeBlend = strafeInput * 0.45 + lateralVelNorm * 0.55;
    const targetStrafeRoll = -strafeBlend * 0.044;
    this._strafeRollVel =
      (this._strafeRollVel + (targetStrafeRoll - this._strafeRoll) * 210 * dt) * Math.exp(-18 * dt);
    this._strafeRoll = THREE.MathUtils.clamp(
      this._strafeRoll + this._strafeRollVel * dt,
      -0.11,
      0.11
    );
    this._strafeOffsetX = THREE.MathUtils.lerp(
      this._strafeOffsetX,
      -strafeBlend * 0.012,
      Math.min(1, dt * 12)
    );

    // 5. Smooth quadratic muzzle light decay & local viewmodel shock-ring expansion
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashTimer = 0;
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      } else {
        const ratio = Math.max(0, this.muzzleFlashTimer / Math.max(0.01, this.muzzleFlashMaxTimer));
        const progress = 1 - ratio;
        this.muzzleLight.intensity = this._muzzlePeakIntensity * ratio * ratio;
        this.muzzleFlashMat.opacity = 0.96 * ratio;
        if (this.muzzleCoreMat) this.muzzleCoreMat.opacity = Math.min(1, ratio * 1.25);
        if (this.muzzleLocalRing && this.muzzleRingMat) {
          this.muzzleLocalRing.scale.setScalar(0.46 + progress * 1.32);
          this.muzzleRingMat.opacity = 0.92 * ratio * ratio;
        }
      }
    }

    // 6. Lissajous stride bob & dual-harmonic figure-8 idle breathing
    const nowSec = performance.now() * 0.001;
    const vmBobX = Math.cos(this.bobPhase * 0.5) * 0.0155 * this.bobAmount;
    const vmBobY = Math.abs(Math.sin(this.bobPhase)) * -0.0175 * this.bobAmount;
    const vmBobRoll = Math.cos(this.bobPhase * 0.5) * 0.012 * this.bobAmount;
    const idleScale = 1 - this.bobAmount * 0.7;
    const idleX = Math.cos(nowSec * 1.25) * 0.0018 * idleScale;
    const idleY = Math.sin(nowSec * 2.5) * 0.0028 * idleScale;
    const idleRoll = Math.sin(nowSec * 1.25) * 0.004 * idleScale;

    let reloadDipY = 0;
    let reloadRoll = 0;
    let reloadProgress = -1;
    if (this.isReloading && this.weapon) {
      reloadProgress = 1 - this.reloadTimer / this.weapon.reloadTime;
      const arc = Math.sin(reloadProgress * Math.PI);
      reloadDipY = -arc * 0.11;
      reloadRoll = arc * 0.42;
    }

    // Rig-level motion: shroud/bolt kickback, mag drop, pump, revolver cylinder, core heat glow
    animateRig(
      this.activeWeaponRig,
      { fireImpulse: this._vmFireImpulse, reload: reloadProgress },
      dt
    );
    this._vmFireImpulse = 0;

    this.weaponModelGroup.position.set(
      this.swayX + this._strafeOffsetX + vmBobX + idleX,
      this.swayY + this._recoilOffsetY + vmBobY + idleY + reloadDipY + this._landDipY + this._airLagY,
      this.recoilOffsetZ + this._dashVmZ
    );

    const speedRatio = Math.min(
      1,
      horizontalSpeed / (this.stats.moveSpeed * this.stats.sprintMultiplier)
    );
    this.weaponModelGroup.rotation.set(
      this.recoilPitch +
        this._swayRotX +
        this.swayY * 0.45 +
        this._dashVmPitch -
        speedRatio * 0.03 +
        this._landDipY * 0.6 +
        this._airLagY * 0.85,
      this._swayRotY + this.swayX * 0.65 + this._recoilYaw,
      -this.dashTiltCurrent * 1.55 +
        this._strafeRoll +
        this._swayRoll +
        this._recoilRoll +
        vmBobRoll +
        idleRoll -
        reloadRoll
    );
  }

  update(dt, controlsEnabled = true) {
    // Cooldowns, Blessing buff timers & 4s Out-of-Combat Shield Regeneration
    if (this.dashCooldownTimer > 0) {
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    }
    if (this.dashActiveTimer > 0) {
      this.dashActiveTimer = Math.max(0, this.dashActiveTimer - dt);
    }
    if (this.abilityCooldownTimer > 0) {
      this.abilityCooldownTimer = Math.max(0, this.abilityCooldownTimer - dt);
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer = Math.max(0, this.damageFlashTimer - dt);
    }
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    }
    if (this.reviveGraceTimer > 0) {
      this.reviveGraceTimer = Math.max(0, this.reviveGraceTimer - dt);
    }
    if (this.siphonBuffTimer > 0) {
      this.siphonBuffTimer = Math.max(0, this.siphonBuffTimer - dt);
    }
    if (this.siphonRestoreCooldown > 0) {
      this.siphonRestoreCooldown = Math.max(0, this.siphonRestoreCooldown - dt);
    }
    if (this.solarBuffTimer > 0) {
      this.solarBuffTimer = Math.max(0, this.solarBuffTimer - dt);
    }
    if (this.shieldRegenDelayTimer > 0) {
      this.shieldRegenDelayTimer = Math.max(0, this.shieldRegenDelayTimer - dt);
    } else if (
      !this.isDead &&
      !this.isDowned &&
      this.shield < this.stats.maxShield &&
      this.stats.shieldRegen > 0
    ) {
      this.shield = Math.min(
        this.stats.maxShield,
        this.shield + this.stats.shieldRegen * dt
      );
    }

    if (this.isReloading && this.weapon && !this.isDowned) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.isReloading = false;
        this.ammoByItemId[this.weapon.id] = this.weapon.magSize;
        this._triggerSolarFlareCoreIfActive();
      }
    }

    if (controlsEnabled && !this.isDead) {
      const { forwardVec, rightVec, moveX, moveZ } = this._getMoveVectors();

      if (this.dashActiveTimer > 0 && !this.isDowned) {
        this.velocity.x = this.dashDirection.x * this.stats.dashSpeed;
        this.velocity.z = this.dashDirection.z * this.stats.dashSpeed;
      } else {
        const wishDir = new THREE.Vector3();
        if (moveX !== 0 || moveZ !== 0) {
          wishDir.addScaledVector(forwardVec, moveZ).addScaledVector(rightVec, moveX).normalize();
        }

        const siphonStacks = this.blessings
          ? this.blessings.getStacks('VAMPIRIC_SIPHON')
          : 0;
        const siphonSpeedMult =
          this.siphonBuffTimer > 0 && siphonStacks > 0 && !this.isDowned
            ? computeVampiricSiphonStats(siphonStacks).hasteMult
            : 1.0;

        const speedMult = this.isDowned
          ? 0.22
          : (this.keys.sprint && moveZ > 0 ? this.stats.sprintMultiplier : 1.0) *
            siphonSpeedMult;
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

      if (this.isPrimaryFireDown && !this.isDowned) {
        this._tryFireWeapon();
      }
    } else {
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, 0, Math.min(1, dt * 14));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, 0, Math.min(1, dt * 14));
    }

    if (this.dashActiveTimer <= 0) {
      this.velocity.y -= GRAVITY * dt;
    }

    const preMoveVelY = this.velocity.y;
    const wasGroundedBefore = this.isGrounded;
    this._moveAndSlide(dt);
    if (!wasGroundedBefore && this.isGrounded && preMoveVelY < -2.2) {
      this._landDipVelY -= Math.min(0.95, Math.abs(preMoveVelY) * 0.085);
    }
    this._wasGrounded = this.isGrounded;

    // Local 3D 3.0m Co-op Revive Ring animation when DOWNED
    if (this.localReviveGroup) {
      this.localReviveGroup.visible = Boolean(this.isDowned && !this.isDead);
      if (this.localReviveGroup.visible) {
        this.localReviveGroup.position.set(this.position.x, this.position.y + 0.08, this.position.z);
        const reviving = this.reviveProgress > 0.01;
        this.localReviveOuterMat.color.set(reviving ? '#00ff88' : '#ff3d57');
        this.localReviveOuterMat.opacity = 0.58 + Math.sin(this.world.elapsed * 7.5) * 0.26;
        this.localReviveFillMesh.scale.setScalar(Math.max(0.05, Math.min(1, this.reviveProgress)));
      }
    }

    // Environmental Hazard check (SLAG_FOUNDRY molten lava floor channels)
    if (!this.isDead && !this.isDowned && this.world.hazardZones && this.world.hazardZones.length > 0) {
      this._updatePlayerBox();
      let activeHazard = null;
      for (const hz of this.world.hazardZones) {
        if (this._playerBox.intersectsBox(hz.box)) {
          activeHazard = hz;
          break;
        }
      }
      if (activeHazard) {
        this.hazardTickTimer -= dt;
        if (this.hazardTickTimer <= 0) {
          this.hazardTickTimer = 0.45;
          this.takePlayerDamage(Math.round(activeHazard.dps * 0.45), null, true);
        }
      } else {
        this.hazardTickTimer = 0;
      }
    }

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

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
   * Compact ~20Hz transform & combat telemetry snapshot for `src/network.js`.
   */
  getNetworkStateSnapshot() {
    const dominantSchool = this.blessings ? this.blessings.getDominantSchool() : null;
    const elementTint = dominantSchool
      ? dominantSchool.color
      : this.weapon?.color || '#00f2ff';

    return {
      x: Number(this.position.x.toFixed(2)),
      y: Number(this.position.y.toFixed(2)),
      z: Number(this.position.z.toFixed(2)),
      vx: Number(this.velocity.x.toFixed(2)),
      vy: Number(this.velocity.y.toFixed(2)),
      vz: Number(this.velocity.z.toFixed(2)),
      yaw: Number(this.yaw.toFixed(3)),
      pitch: Number(this.pitch.toFixed(3)),
      isDashing: this.dashActiveTimer > 0,
      downed: Boolean(this.isDowned),
      isDead: Boolean(this.isDead),
      weaponId: this.weapon?.archetypeId || 'PULSE_RIFLE',
      elementTint,
      hp: Math.max(0, Math.round(this.hp)),
      maxHp: Math.max(1, Math.round(this.stats.maxHp)),
      shield: Math.max(0, Math.round(this.shield)),
      maxShield: Math.max(0, Math.round(this.stats.maxShield)),
      reviveProgress: Number(this.reviveProgress.toFixed(2)),
    };
  }

  getHudState() {
    const dashReadyRatio =
      this.stats.dashCooldown > 0
        ? 1 - this.dashCooldownTimer / this.stats.dashCooldown
        : 1;

    const abilityTotalCd = this.getEffectiveAbilityCooldown();
    const abilityReadyRatio =
      abilityTotalCd > 0 ? 1 - this.abilityCooldownTimer / abilityTotalCd : 1;

    const wId = this.weapon ? this.weapon.id : '';
    const curAmmo = this.weapon ? (this.ammoByItemId[wId] ?? this.weapon.magSize) : 0;

    return {
      hp: this.hp,
      maxHp: this.stats.maxHp,
      shield: this.shield,
      maxShield: this.stats.maxShield,
      isDowned: this.isDowned,
      reviveProgress: this.reviveProgress,
      damageFlashRatio: Math.min(1, this.damageFlashTimer / 0.24),
      hitMarkerActive: this.hitMarkerTimer > 0.001,
      hitMarkerType: this.hitMarkerType,
      hitMarkerRatio:
        this.hitMarkerMaxTimer > 0 ? Math.min(1, this.hitMarkerTimer / this.hitMarkerMaxTimer) : 0,
      weapon: this.weapon,
      ability: this.ability,
      ammo: curAmmo,
      magSize: this.weapon ? this.weapon.magSize : 0,
      isReloading: this.isReloading,
      dashReadyRatio: Math.max(0, Math.min(1, dashReadyRatio)),
      dashCooldownRemaining: this.dashCooldownTimer,
      abilityReadyRatio: Math.max(0, Math.min(1, abilityReadyRatio)),
      abilityCooldownRemaining: this.abilityCooldownTimer,
    };
  }
}
