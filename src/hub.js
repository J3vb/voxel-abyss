/**
 * src/hub.js
 * Builds the 3D "Nexus Station" interactive observatory hub inside Three.js:
 * - Stepped voxel pillars with glowing trim rings, upper catwalk ledges,
 *   coffered ceiling with starfield skylight panels, and colored PointLight pools.
 * - 4 distinct interactive stations:
 *   1) Armory Terminal (Left wing, cyan/gold weapon pedestal)
 *   2) Cyber-Augment Shrine (Right wing, violet/emerald neural core)
 *   3) Combat Target Range (Side alcove with 2 chunky voxel Target Dummies,
 *      floating HP bars, white hit-flash, and live DPS readout)
 *   4) Rift Launch Portal (Far north platform with multi-ring rotating quantum portal)
 * Visual pass: Target Dummies, vendor terminals (screens, consoles, server cabinets, floating
 * holographic voxel icons) and the Rift Portal (multi-ring frames, layered additive horizon,
 * rising motes) are articulated rigs from `src/models.js`, driven by `animateRig(...)`.
 */

import * as THREE from 'three';
import {
  buildTargetDummyRig,
  buildVendorTerminalRig,
  buildRiftPortalRig,
  animateRig,
  createCarbonMaterial,
  createGunmetalMaterial,
  createTrimMaterial,
  createCoreMaterial,
  createHoloMaterial,
} from './models.js';

function trackRig(world, rig) {
  for (const g of rig.ownedGeometries) world._disposableGeometries.add(g);
  for (const m of rig.ownedMaterials) world._disposableMaterials.add(m);
  return rig;
}

function createWorldLabelSprite(lines, borderColor = '#00f2ff', widthPx = 360, heightPx = 104) {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((widthPx / 120), (heightPx / 120), 1);

  const redraw = (nextLines) => {
    ctx.clearRect(0, 0, widthPx, heightPx);
    ctx.fillStyle = 'rgba(8, 13, 22, 0.84)';
    ctx.fillRect(6, 6, widthPx - 12, heightPx - 12);

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, widthPx - 12, heightPx - 12);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (nextLines[0]) {
      ctx.font = '700 24px "Chakra Petch", sans-serif';
      ctx.fillStyle = '#eef6ff';
      ctx.fillText(nextLines[0], widthPx / 2, heightPx * 0.36);
    }
    if (nextLines[1]) {
      ctx.font = '600 17px "JetBrains Mono", monospace';
      ctx.fillStyle = borderColor;
      ctx.fillText(nextLines[1], widthPx / 2, heightPx * 0.7);
    }
    tex.needsUpdate = true;
  };

  redraw(lines);
  return { sprite, tex, mat, redraw };
}

/**
 * Chunky multi-part voxel Target Dummy with floating HP bar, white hit-flash,
 * auto-reset when depleted, and rolling DPS tracking.
 */
class VoxelTargetDummy {
  constructor(world, id, name, x, y, z, facingYaw = 0) {
    this.world = world;
    this.id = id;
    this.name = name;
    this.maxHp = 1000;
    this.hp = this.maxHp;
    this.flashTimer = 0;
    this.hitJolt = 0;
    this.hitEvents = []; // { time, amount } for rolling 3s DPS

    this.root = new THREE.Group();
    this.root.position.set(x, y, z);
    this.root.rotation.y = facingYaw;
    world.envGroup.add(this.root);

    // Base & body materials (cloneable for white flash)
    this.matArmor = world._trackMaterial(createGunmetalMaterial(0x6d7a92));
    this.matDarkJoint = world._trackMaterial(createCarbonMaterial(0x181e29));
    this.matVisor = world._trackMaterial(createCoreMaterial('#ff6a00', 1.9));
    this.matVisor.emissive.set(0xff5500);
    this.matChestCore = world._trackMaterial(createCoreMaterial('#00f2ff', 1.6));
    this.matChestCore.emissive.set(0x00d8ff);
    this.matTrim = world._trackMaterial(createTrimMaterial(0xffb800, 0.85, 0xff9900));
    this.matFlashWhite = world._trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      })
    );

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    this.flashableMeshes = [];
    this._hitImpulse = 0;
    this._buildVoxelMechDummy(world);
    this._buildFloatingHpBar(world);

    // Register AABB collider so player cannot walk through dummy
    const colBox = new THREE.Box3(
      new THREE.Vector3(x - 0.7, y, z - 0.7),
      new THREE.Vector3(x + 0.7, y + 2.5, z + 0.7)
    );
    world.colliders.push(colBox);
  }

  _addPart(w, h, d, px, py, pz, mat, isCritSpot = false, flashable = true) {
    const geom = new THREE.BoxGeometry(w, h, d);
    this.world._disposableGeometries.add(geom);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.dummyTarget = this;
    mesh.userData.isWeakpoint = isCritSpot;

    this.bodyGroup.add(mesh);
    this.world.targetMeshes.push(mesh);

    if (flashable) {
      this.flashableMeshes.push({ mesh, origMat: mat });
    }
    return mesh;
  }

  /**
   * Articulated mech dummy rig: plinth, legs, sprung torso with scoring frame, pauldrons, arms,
   * back battery & antenna, and a visor head (head/visor/sensors = guaranteed-CRIT weakpoints).
   */
  _buildVoxelMechDummy(world) {
    this.rig = trackRig(
      world,
      buildTargetDummyRig({
        carbon: this.matDarkJoint,
        gunmetal: this.matArmor,
        trim: this.matTrim,
        core: this.matChestCore,
        visor: this.matVisor,
      })
    );
    this.bodyGroup.add(this.rig.root);
    for (const mesh of this.rig.parts) {
      mesh.userData.dummyTarget = this;
      if (!mesh.userData.noHit) {
        this.world.targetMeshes.push(mesh);
      }
      if (!mesh.userData.noFlash) {
        this.flashableMeshes.push({ mesh, origMat: mesh.material });
      }
    }
  }

  _buildFloatingHpBar(world) {
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 256;
    this.hudCanvas.height = 80;
    this.hudCtx = this.hudCanvas.getContext('2d');

    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    world._disposableTextures.add(this.hudTex);

    const mat = world._trackMaterial(
      new THREE.SpriteMaterial({
        map: this.hudTex,
        transparent: true,
        depthWrite: false,
      })
    );
    this.hudSprite = new THREE.Sprite(mat);
    this.hudSprite.position.set(0, 2.95, 0);
    this.hudSprite.scale.set(2.2, 0.68, 1);
    this.root.add(this.hudSprite);

    this._redrawHpCanvas(0);
  }

  _redrawHpCanvas(dpsValue) {
    const ctx = this.hudCtx;
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Panel backdrop
    ctx.fillStyle = 'rgba(9, 14, 24, 0.85)';
    ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = 'rgba(0, 242, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    // Name & DPS header
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillStyle = '#ecf4ff';
    ctx.textAlign = 'left';
    ctx.fillText(this.name, 18, 28);

    ctx.textAlign = 'right';
    ctx.fillStyle = dpsValue > 0 ? '#ffb800' : '#7f95b2';
    ctx.fillText(`DPS: ${Math.round(dpsValue)}`, w - 18, 28);

    // HP bar track
    const barX = 18;
    const barY = 42;
    const barW = w - 36;
    const barH = 18;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(barX, barY, barW, barH);

    const pct = Math.max(0, Math.min(1, this.hp / this.maxHp));
    ctx.fillStyle = pct > 0.35 ? '#00ff88' : '#ff5252';
    ctx.fillRect(barX, barY, barW * pct, barH);

    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#071019';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.ceil(this.hp)} / ${this.maxHp}`, w * 0.5, barY + 13);

    this.hudTex.needsUpdate = true;
  }

  takeDamage(amount, nowSec) {
    const dmg = Math.max(1, Math.round(amount));
    this.hp -= dmg;
    if (this.hp <= 0) {
      // Auto-recharge dummy after kill burst so testing is seamless
      this.hp = this.maxHp;
    }

    this.hitEvents.push({ time: nowSec, amount: dmg });
    this.flashTimer = 0.085;
    this.hitJolt = 0.14;
    this._hitImpulse = Math.min(1.5, this._hitImpulse + 0.6);

    for (const item of this.flashableMeshes) {
      item.mesh.material = this.matFlashWhite;
    }

    return {
      damage: dmg,
      worldPos: new THREE.Vector3().setFromMatrixPosition(this.root.matrixWorld).add(
        new THREE.Vector3(0, 2.35, 0)
      ),
    };
  }

  getRollingDps(nowSec) {
    const windowSec = 3.0;
    while (this.hitEvents.length > 0 && nowSec - this.hitEvents[0].time > windowSec) {
      this.hitEvents.shift();
    }
    if (this.hitEvents.length === 0) return 0;
    let sum = 0;
    for (const ev of this.hitEvents) sum += ev.amount;
    const span = Math.max(0.5, nowSec - this.hitEvents[0].time + 0.15);
    return sum / Math.min(windowSec, span);
  }

  update(dt, nowSec) {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        for (const item of this.flashableMeshes) {
          item.mesh.material = item.origMat;
        }
      }
    }

    if (this.hitJolt > 0) {
      this.hitJolt = Math.max(0, this.hitJolt - dt * 1.1);
    }
    animateRig(this.rig, { time: nowSec, hitJolt: this.hitJolt, hitImpulse: this._hitImpulse }, dt);
    this._hitImpulse = 0;

    const dps = this.getRollingDps(nowSec);
    this._redrawHpCanvas(dps);
    return dps;
  }
}

/**
 * Constructs the Nexus Station 3D observatory hub inside `world`.
 */
export function buildNexusHub(world, mats) {
  const animated = [];
  const dummies = [];

  const mkMat = (color, emissive, emissiveIntensity = 1.6, roughness = 0.3) =>
    world._trackMaterial(
      new THREE.MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity,
        roughness,
        metalness: 0.35,
      })
    );

  const cyanNeon = mkMat(0x00f2ff, 0x00e5ff, 1.75);
  const goldNeon = mkMat(0xffb800, 0xffa000, 1.8);
  const emeraldNeon = mkMat(0x00ff88, 0x00e676, 1.75);
  const goldTrimLow = mkMat(0xffb800, 0xffa000, 0.85, 0.4);
  const violetTrimLow = mkMat(0xd500f9, 0xc400ff, 0.85, 0.4);
  const darkSlate = world._trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0x1c2230,
      roughness: 0.66,
      metalness: 0.38,
    })
  );

  // =========================================================================
  // 1. ARMORY TERMINAL (Left Wing: X = -12.5, Z = -2.0) — Cyan & Gold Pedestal
  // =========================================================================
  const armX = -12.5;
  const armZ = -2.0;

  // Stepped Forge Dais (dark slate top + subtle perimeter rim, no giant glowing floor slab)
  world._addBox({ x: armX, y: 0.2, z: armZ, w: 4.4, h: 0.4, d: 4.4, material: mats.platMat });
  world._addBox({ x: armX, y: 0.52, z: armZ, w: 3.0, h: 0.26, d: 3.0, material: darkSlate });
  world._addBox({
    x: armX,
    y: 0.52,
    z: armZ + 1.52,
    w: 3.04,
    h: 0.08,
    d: 0.06,
    material: goldTrimLow,
    collide: false,
    raycast: false,
    castShadow: false,
  });

  // Central Anvil Console Pedestal
  world._addBox({ x: armX, y: 1.15, z: armZ, w: 1.35, h: 1.0, d: 1.35, material: mats.pillarMat });
  world._addBox({ x: armX, y: 1.7, z: armZ, w: 1.55, h: 0.16, d: 1.55, material: darkSlate });

  // Vendor terminal dressing: console deck, holo screen, server cabinets, cables + floating holo rifle
  const terminalCarbon = world._trackMaterial(createCarbonMaterial(0x1a202c));
  const terminalMetal = world._trackMaterial(createGunmetalMaterial(0x6a7790));
  const armoryRig = trackRig(
    world,
    buildVendorTerminalRig('ARMORY', {
      carbon: terminalCarbon,
      gunmetal: terminalMetal,
      trim: goldTrimLow,
      core: goldNeon,
      holo: world._trackMaterial(createHoloMaterial('#00f2ff', 0.32)),
      holoAlt: world._trackMaterial(createHoloMaterial('#ffb800', 0.55)),
    })
  );
  armoryRig.root.position.set(armX, 0, armZ);
  armoryRig.root.rotation.y = Math.PI * 0.5;
  world.envGroup.add(armoryRig.root);

  const armSign = createWorldLabelSprite(
    ['ARMORY & FORGE', '[E] EQUIP · UPGRADE · STASH'],
    '#ffb800'
  );
  armSign.sprite.position.set(armX, 3.65, armZ);
  world._disposableTextures.add(armSign.tex);
  world._disposableMaterials.add(armSign.mat);
  world.envGroup.add(armSign.sprite);

  const armLight = new THREE.PointLight(0xffb800, 4.2, 12, 1.6);
  armLight.position.set(armX, 3.1, armZ);
  world.envGroup.add(armLight);

  world.interactables.push({
    id: 'ARMORY_TERMINAL',
    label: 'OPEN ARMORY & GEAR STASH',
    position: new THREE.Vector3(armX, 1.4, armZ),
    radius: 4.0,
  });

  // =========================================================================
  // 2. CYBER-AUGMENT SHRINE (Right Wing: X = +12.5, Z = -2.0) — Violet/Emerald
  // =========================================================================
  const shrX = 12.5;
  const shrZ = -2.0;

  world._addBox({ x: shrX, y: 0.2, z: shrZ, w: 4.4, h: 0.4, d: 4.4, material: mats.platMat });
  world._addBox({ x: shrX, y: 0.52, z: shrZ, w: 3.0, h: 0.26, d: 3.0, material: darkSlate });
  world._addBox({
    x: shrX,
    y: 0.52,
    z: shrZ + 1.52,
    w: 3.04,
    h: 0.08,
    d: 0.06,
    material: violetTrimLow,
    collide: false,
    raycast: false,
    castShadow: false,
  });

  // Four corner neural obelisk pylons framing the Shrine core
  for (const [ox, oz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
    world._addBox({
      x: shrX + ox,
      y: 1.55,
      z: shrZ + oz,
      w: 0.36,
      h: 1.85,
      d: 0.36,
      material: mats.pillarMat,
    });
    world._addBox({
      x: shrX + ox,
      y: 2.55,
      z: shrZ + oz,
      w: 0.24,
      h: 0.24,
      d: 0.24,
      material: emeraldNeon,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }

  world._addBox({ x: shrX, y: 1.05, z: shrZ, w: 1.2, h: 0.85, d: 1.2, material: mats.pillarMat });

  // Vendor terminal dressing + floating neural core with orbiting voxel helix
  const shrineRig = trackRig(
    world,
    buildVendorTerminalRig('AUGMENT', {
      carbon: terminalCarbon,
      gunmetal: terminalMetal,
      trim: violetTrimLow,
      core: emeraldNeon,
      holo: world._trackMaterial(createHoloMaterial('#d500f9', 0.4)),
      holoAlt: world._trackMaterial(createHoloMaterial('#00f2ff', 0.5)),
    })
  );
  shrineRig.root.position.set(shrX, 0, shrZ);
  shrineRig.root.rotation.y = -Math.PI * 0.5;
  world.envGroup.add(shrineRig.root);

  const shrSign = createWorldLabelSprite(
    ['CYBER-AUGMENT SHRINE', '[E] PERMANENT SKILL MATRIX'],
    '#00ff88'
  );
  shrSign.sprite.position.set(shrX, 3.7, shrZ);
  world._disposableTextures.add(shrSign.tex);
  world._disposableMaterials.add(shrSign.mat);
  world.envGroup.add(shrSign.sprite);

  const shrLight = new THREE.PointLight(0xd500f9, 5.5, 13, 1.6);
  shrLight.position.set(shrX, 3.1, shrZ);
  world.envGroup.add(shrLight);

  world.interactables.push({
    id: 'AUGMENT_SHRINE',
    label: 'OPEN CYBER-AUGMENT MATRIX',
    position: new THREE.Vector3(shrX, 1.4, shrZ),
    radius: 4.0,
  });

  // =========================================================================
  // 3. COMBAT TARGET RANGE (South-East / Side Alcove: X = 9.5 .. 14.5, Z = 9.5)
  // =========================================================================
  const rngX = 11.5;
  const rngZ = 10.5;

  // Firing line floor strip & low range divider rail
  world._addBox({
    x: rngX,
    y: 0.03,
    z: rngZ - 4.8,
    w: 7.4,
    h: 0.06,
    d: 0.16,
    material: goldTrimLow,
    collide: false,
    raycast: false,
    castShadow: false,
  });

  // Backstop armoured bunker wall behind the 2 Target Dummies
  world._addBox({
    x: rngX,
    y: 1.8,
    z: rngZ + 2.4,
    w: 8.2,
    h: 3.6,
    d: 0.8,
    material: mats.pillarMat,
  });
  world._addBox({
    x: rngX,
    y: 3.66,
    z: rngZ + 2.4,
    w: 8.26,
    h: 0.12,
    d: 0.86,
    material: mats.trimShortMat,
    collide: false,
    raycast: false,
    castShadow: false,
  });

  // Spawn 2 Chunky Voxel Mech Target Dummies facing the firing line (-Z)
  const dummyA = new VoxelTargetDummy(
    world,
    'DUMMY_ALPHA',
    'MECH-DUMMY // 01',
    rngX - 2.0,
    0,
    rngZ,
    Math.PI
  );
  const dummyB = new VoxelTargetDummy(
    world,
    'DUMMY_BETA',
    'MECH-DUMMY // 02',
    rngX + 2.0,
    0,
    rngZ,
    Math.PI
  );
  dummies.push(dummyA, dummyB);

  // Live Total Range DPS Holographic Board above backstop
  const rangeBoard = createWorldLabelSprite(
    ['COMBAT TARGET RANGE', 'LIVE RANGE DPS: 0'],
    '#00f2ff',
    400,
    104
  );
  rangeBoard.sprite.position.set(rngX, 4.55, rngZ + 2.1);
  world._disposableTextures.add(rangeBoard.tex);
  world._disposableMaterials.add(rangeBoard.mat);
  world.envGroup.add(rangeBoard.sprite);

  const rangeLight = new THREE.PointLight(0x38b6ff, 5.0, 14, 1.5);
  rangeLight.position.set(rngX, 3.8, rngZ - 1.0);
  world.envGroup.add(rangeLight);

  // =========================================================================
  // 4. RIFT LAUNCH PORTAL (Far North Mezzanine Platform: X = 0, Y = 2.4, Z = -15.8)
  // =========================================================================
  const prtX = 0;
  const prtY = 2.4;
  const prtZ = -16.2;

  // Stepped Quantum Gate Pedestal
  world._addBox({
    x: prtX,
    y: prtY + 0.22,
    z: prtZ,
    w: 5.8,
    h: 0.44,
    d: 3.6,
    material: darkSlate,
  });
  world._addBox({
    x: prtX,
    y: prtY + 0.52,
    z: prtZ,
    w: 4.4,
    h: 0.24,
    d: 2.6,
    material: mats.pillarMat,
  });

  // Left & Right Portal Arch Pylons
  for (const side of [-1, 1]) {
    world._addBox({
      x: prtX + side * 2.35,
      y: prtY + 2.5,
      z: prtZ,
      w: 0.75,
      h: 4.2,
      d: 0.95,
      material: mats.pillarMat,
    });
    world._addBox({
      x: prtX + side * 1.94,
      y: prtY + 2.5,
      z: prtZ,
      w: 0.12,
      h: 3.8,
      d: 0.35,
      material: cyanNeon,
      collide: false,
      raycast: false,
      castShadow: false,
    });
  }
  // Portal Crown Lintel
  world._addBox({
    x: prtX,
    y: prtY + 4.75,
    z: prtZ,
    w: 5.8,
    h: 0.65,
    d: 1.1,
    material: mats.pillarMat,
  });

  // Multi-Ring Rotating Quantum Portal rig (layered additive horizon, rising motes, holo icon)
  const portalRig = trackRig(
    world,
    buildRiftPortalRig({
      radius: 1.55,
      primaryHex: '#00f2ff',
      secondaryHex: '#d500f9',
      tertiaryHex: '#ffb800',
      iconStyle: 'CHEVRON',
      gunmetal: darkSlate,
    })
  );
  portalRig.root.position.set(prtX, prtY + 2.55, prtZ);
  world.envGroup.add(portalRig.root);

  const portalSign = createWorldLabelSprite(
    ['RIFT LAUNCH PORTAL', '[E] CHOOSE DEPTH // DIFFICULTY'],
    '#00f2ff',
    420,
    104
  );
  portalSign.sprite.position.set(prtX, prtY + 5.65, prtZ + 0.4);
  world._disposableTextures.add(portalSign.tex);
  world._disposableMaterials.add(portalSign.mat);
  world.envGroup.add(portalSign.sprite);

  const portalLight = new THREE.PointLight(0x00f2ff, 8.0, 18, 1.5);
  portalLight.position.set(prtX, prtY + 2.6, prtZ + 0.8);
  world.envGroup.add(portalLight);

  world.interactables.push({
    id: 'RIFT_PORTAL',
    label: 'RIFT DEPLOYMENT // CHOOSE DEPTH & DIFFICULTY',
    position: new THREE.Vector3(prtX, prtY + 1.4, prtZ + 1.2),
    radius: 4.2,
  });

  // =========================================================================
  // 5. SQUAD CO-OP TERMINAL (Right beside Rift Launch Portal: X = 5.5, Y = 2.4, Z = -14.8)
  // =========================================================================
  const coopX = 5.5;
  const coopY = prtY;
  const coopZ = -14.8;

  world._addBox({
    x: coopX,
    y: coopY + 0.14,
    z: coopZ,
    w: 2.6,
    h: 0.28,
    d: 2.6,
    material: darkSlate,
  });
  world._addBox({
    x: coopX,
    y: coopY + 0.85,
    z: coopZ,
    w: 1.15,
    h: 0.82,
    d: 1.15,
    material: mats.pillarMat,
  });

  const coopRig = trackRig(
    world,
    buildVendorTerminalRig('COOP', {
      carbon: terminalCarbon,
      gunmetal: terminalMetal,
      trim: cyanNeon,
      core: emeraldNeon,
      holo: world._trackMaterial(createHoloMaterial('#00f2ff', 0.42)),
      holoAlt: world._trackMaterial(createHoloMaterial('#00ff88', 0.55)),
    })
  );
  coopRig.root.position.set(coopX, coopY, coopZ);
  coopRig.root.rotation.y = -0.36;
  world.envGroup.add(coopRig.root);

  const coopSign = createWorldLabelSprite(
    ['SQUAD CO-OP TERMINAL', '[E] HOST · INVITE · JOIN (2-4P)'],
    '#00ff88',
    420,
    104
  );
  coopSign.sprite.position.set(coopX, coopY + 3.55, coopZ);
  world._disposableTextures.add(coopSign.tex);
  world._disposableMaterials.add(coopSign.mat);
  world.envGroup.add(coopSign.sprite);

  const coopLight = new THREE.PointLight(0x00ff88, 4.8, 12, 1.55);
  coopLight.position.set(coopX, coopY + 2.8, coopZ + 0.5);
  world.envGroup.add(coopLight);

  world.interactables.push({
    id: 'COOP_TERMINAL',
    label: 'OPEN SQUAD CO-OP TERMINAL [HOST / JOIN 2-4P]',
    position: new THREE.Vector3(coopX, coopY + 1.2, coopZ + 0.6),
    radius: 3.6,
  });

  // Track hub animation callback
  animated.push((dt, elapsed) => {
    animateRig(armoryRig, { time: elapsed }, dt);
    animateRig(shrineRig, { time: elapsed }, dt);
    animateRig(coopRig, { time: elapsed }, dt);
    animateRig(portalRig, { time: elapsed, active: true }, dt);

    // Update Target Dummies & Aggregate Live Range DPS Board
    let totalDps = 0;
    for (const d of dummies) {
      totalDps += d.update(dt, elapsed);
    }
    const roundedDps = Math.round(totalDps);
    if (rangeBoard._lastDps !== roundedDps) {
      rangeBoard._lastDps = roundedDps;
      rangeBoard.redraw(['COMBAT TARGET RANGE', `LIVE RANGE DPS: ${roundedDps}`]);
    }
  });

  return {
    dummies,
    setCoopStatusLines(lines) {
      if (Array.isArray(lines) && lines.length >= 1) {
        coopSign.redraw(lines);
      }
    },
    update(dt, elapsed) {
      for (const fn of animated) fn(dt, elapsed);
    },
  };
}

