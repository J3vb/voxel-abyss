/**
 * src/main.js
 * Phase 2 Orchestrator: Starts in `GAME_STATES.HUB` inside Nexus Station,
 * coordinates PointerLock & modal unlocking/re-locking for the Armory & Cyber-Augment Shrine,
 * wires Rift Launch Portal transitions (`HUB` <-> `COMBAT` Depth 1),
 * and keeps live `B` biome theme cycling.
 */

import {
  GAME_STATES,
  BIOMES,
  BIOME_ORDER,
} from './config.js';
import { ProceduralAudio } from './audio.js';
import { GearManager, CYBER_AUGMENT_TREE } from './gear.js';
import { VoxelWorld } from './world.js';
import { CombatController } from './combat.js';

class VoxelAbyssApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');

    this.ui = {
      overlay: document.getElementById('pointer-overlay'),
      btnDeploy: document.getElementById('btn-deploy'),
      overlayStatus: document.getElementById('overlay-status-text'),

      // Modals
      armoryModal: document.getElementById('armory-modal'),
      armoryScrapVal: document.getElementById('armory-scrap-val'),
      armoryCoresVal: document.getElementById('armory-cores-val'),
      armoryEquippedSlots: document.getElementById('armory-equipped-slots'),
      armoryStatsSummary: document.getElementById('armory-stats-summary'),
      armoryStashList: document.getElementById('armory-stash-list'),
      stashCount: document.getElementById('stash-count'),
      filterTabs: document.getElementById('armory-filter-tabs'),
      btnTestLoot: document.getElementById('btn-test-loot'),
      btnCloseArmory: document.getElementById('btn-close-armory'),

      augmentModal: document.getElementById('augment-modal'),
      augmentCoresVal: document.getElementById('augment-cores-val'),
      augmentScrapVal: document.getElementById('augment-scrap-val'),
      augmentBranchesGrid: document.getElementById('augment-branches-grid'),
      btnCloseAugment: document.getElementById('btn-close-augment'),

      // HUD
      stateBadge: document.getElementById('hud-state-badge'),
      biomeName: document.getElementById('hud-biome-name'),
      biomeSubtitle: document.getElementById('hud-biome-subtitle'),
      scrapCount: document.getElementById('hud-scrap-count'),
      coreCount: document.getElementById('hud-core-count'),
      crosshair: document.getElementById('hud-crosshair'),
      interactPrompt: document.getElementById('hud-interact-prompt'),
      interactLabel: document.getElementById('hud-interact-label'),
      toast: document.getElementById('hud-toast'),
      shieldText: document.getElementById('hud-shield-text'),
      shieldFill: document.getElementById('hud-shield-fill'),
      hpText: document.getElementById('hud-hp-text'),
      hpFill: document.getElementById('hud-hp-fill'),
      dashStatus: document.getElementById('hud-dash-status'),
      dashFill: document.getElementById('hud-dash-fill'),
      abilityName: document.getElementById('hud-ability-name'),
      abilityStatus: document.getElementById('hud-ability-status'),
      abilityFill: document.getElementById('hud-ability-fill'),
      weaponRarity: document.getElementById('hud-weapon-rarity'),
      weaponName: document.getElementById('hud-weapon-name'),
      ammoCurrent: document.getElementById('hud-ammo-current'),
      ammoMax: document.getElementById('hud-ammo-max'),
      reloadTag: document.getElementById('hud-reload-tag'),
    };

    // Core subsystems
    this.audio = new ProceduralAudio();
    this.gear = new GearManager();
    this.world = new VoxelWorld(this.canvas);
    this.combat = new CombatController(this.world, this.audio, this.gear);

    // State machine: Start directly in GAME_STATES.HUB inside Nexus Station
    this.gameState = GAME_STATES.HUB;
    this.currentDepth = 0;
    this.biomeIndex = 0;
    this.isPointerLocked = false;
    this.activeModal = null; // 'ARMORY' | 'AUGMENT' | null
    this.stashFilter = 'ALL';
    this.activeInteractable = null;
    this._toastTimer = 0;
    this._lastTime = performance.now();

    // Load Nexus Station Hub
    this.enterHub(false);

    // Re-render open modals & currency counters whenever profile mutates
    this.gear.onChange(() => {
      this._refreshCurrencyHud();
      if (this.activeModal === 'ARMORY') this.renderArmoryModal();
      if (this.activeModal === 'AUGMENT') this.renderAugmentModal();
    });

    this._refreshCurrencyHud();
    this._bindEvents();
    this._updateHud();

    requestAnimationFrame((now) => this._loop(now));
  }

  setGameState(nextState) {
    if (!GAME_STATES[nextState]) return;
    this.gameState = nextState;
    this.ui.stateBadge.textContent =
      nextState === GAME_STATES.COMBAT && this.currentDepth > 0
        ? `COMBAT // DEPTH ${this.currentDepth}`
        : nextState;
  }

  /**
   * Loads Nexus Station Hub and spawns player facing the stations & Rift Portal.
   */
  enterHub(announce = true) {
    this.currentDepth = 0;
    this.biomeIndex = 0;
    const biome = this.world.loadHub('NEXUS_HUB');
    this.setGameState(GAME_STATES.HUB);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = 'NEXUS STATION // OBSERVATORY';
    this.ui.biomeSubtitle.textContent = biome.subtitle;

    this.combat.resetSpawn(0, 0.05, 13.5, 0);
    if (announce) {
      this.showToast('DOCKED AT NEXUS STATION');
    }
  }

  /**
   * Transitions through the Rift Launch Portal into Combat Dungeon Room at `depth`.
   */
  enterCombatDepth(depth = 1) {
    this.currentDepth = depth;
    const combatBiomes = BIOME_ORDER.filter((k) => k !== 'NEXUS_HUB');
    const biomeKey = combatBiomes[(depth - 1) % combatBiomes.length];
    this.biomeIndex = BIOME_ORDER.indexOf(biomeKey);

    const biome = this.world.loadDungeonRoom(depth, biomeKey);
    this.setGameState(GAME_STATES.COMBAT);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = `${biome.name} // DEPTH ${depth}`;
    this.ui.biomeSubtitle.textContent = biome.subtitle;

    this.combat.resetSpawn(0, 0.05, 14.5, 0);
    this.showToast(`RIFT TRANSIT COMPLETE // DEPTH ${depth}: ${biome.name}`, 2.6);
  }

  /**
   * Debug key 'B' cycles through all 5 biome visual themes live while preserving current HUB or COMBAT layout.
   */
  cycleBiome() {
    this.audio.playInteract();
    this.biomeIndex = (this.biomeIndex + 1) % BIOME_ORDER.length;
    const biomeKey = BIOME_ORDER[this.biomeIndex];

    const biome =
      this.gameState === GAME_STATES.HUB
        ? this.world.loadHub(biomeKey)
        : this.world.loadDungeonRoom(Math.max(1, this.currentDepth), biomeKey);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent =
      this.gameState === GAME_STATES.HUB
        ? `NEXUS STATION // ${biomeKey}`
        : `${biome.name} // DEPTH ${Math.max(1, this.currentDepth)}`;
    this.ui.biomeSubtitle.textContent = biome.subtitle;

    this.showToast(`BIOME THEME // ${biome.name}`);
  }

  showToast(message, duration = 2.1) {
    this.ui.toast.textContent = message;
    this.ui.toast.classList.remove('hidden');
    this._toastTimer = duration;
  }

  requestPlay() {
    this.audio.ensureContext();
    if (this.activeModal) return;

    if (!this.isPointerLocked && this.canvas.requestPointerLock) {
      try {
        const lockPromise = this.canvas.requestPointerLock();
        if (lockPromise && typeof lockPromise.catch === 'function') {
          lockPromise.catch(() => {});
        }
      } catch (_) {
        // Ignore rapid ESC pointerlock cooldown errors
      }
    }
  }

  /**
   * Smoothly unlocks PointerLock and opens either the Armory or Cyber-Augment modal.
   */
  openModal(modalType) {
    this.activeModal = modalType;
    this.combat.clearInputs();
    this.ui.overlay.classList.remove('visible');

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    if (modalType === 'ARMORY') {
      this.renderArmoryModal();
      this.ui.armoryModal.classList.remove('hidden');
      this.ui.augmentModal.classList.add('hidden');
    } else if (modalType === 'AUGMENT') {
      this.renderAugmentModal();
      this.ui.augmentModal.classList.remove('hidden');
      this.ui.armoryModal.classList.add('hidden');
    }

    this.audio.playInteract();
  }

  /**
   * Closes the active modal and smoothly re-locks PointerLock (with overlay fallback if browser blocks lock on ESC).
   */
  closeModal(reLockPointer = true) {
    if (!this.activeModal) return;
    this.activeModal = null;
    this.ui.armoryModal.classList.add('hidden');
    this.ui.augmentModal.classList.add('hidden');
    this.audio.playInteract();

    if (reLockPointer) {
      this.requestPlay();
      // If browser denied lock (e.g. ESC key gesture), show resume overlay smoothly
      setTimeout(() => {
        if (!this.isPointerLocked && !this.activeModal) {
          this.ui.overlayStatus.textContent = 'CLICK TO RESUME POINTER LOCK';
          this.ui.overlay.classList.add('visible');
        }
      }, 80);
    } else {
      this.ui.overlayStatus.textContent = 'CLICK TO RESUME POINTER LOCK';
      this.ui.overlay.classList.add('visible');
    }
  }

  _refreshCurrencyHud() {
    const { scrap, dataCores } = this.gear.profile;
    this.ui.scrapCount.textContent = String(scrap);
    this.ui.coreCount.textContent = String(dataCores);
  }

  _formatItemPrimaryStats(item) {
    const bs = item.baseStats || {};
    if (item.slot === 'weapon') {
      const pelletNote = bs.pellets > 1 ? ` ×${bs.pellets}` : '';
      return [
        `DMG ${bs.damage}${pelletNote}`,
        `ROF ${bs.fireRate}/s`,
        `MAG ${bs.magSize}`,
        `ELEM ${item.element}`,
      ];
    }
    if (item.slot === 'ability') {
      return [
        `PWR ${bs.abilityDamage}`,
        `CD ${bs.cooldown}s`,
        `ELEM ${item.element}`,
      ];
    }
    return [
      `+${bs.bonusHp} HP`,
      `+${bs.bonusShield} SHIELD`,
      `+${bs.shieldRegen}/s REGEN`,
    ];
  }

  _createGearCardElement(item, isEquippedView = false) {
    const isEquipped = this.gear.profile.equipped[item.slot] === item.id;
    const upgradeCost = this.gear.getUpgradeCost(item);
    const salvageVal = this.gear.getSalvageValue(item);
    const canAffordUpgrade = this.gear.profile.scrap >= upgradeCost;

    const card = document.createElement('div');
    card.className = `gear-card${isEquipped ? ' equipped-highlight' : ''}`;
    card.style.borderLeft = `3px solid ${item.rarityColor}`;

    const statsHtml = this._formatItemPrimaryStats(item)
      .map((s) => `<span>${s}</span>`)
      .join('');

    const affixesHtml = (item.affixes || [])
      .map((af) => `<li>◈ ${af.text}</li>`)
      .join('');

    card.innerHTML = `
      <div class="gear-card-top">
        <span class="gear-slot-tag">${item.slot}${isEquipped ? ' // EQUIPPED' : ''}</span>
        <span class="gear-rarity-tag" style="color:${item.rarityColor}">
          ${item.rarity} · LVL ${item.level}
        </span>
      </div>
      <div class="gear-item-title">${item.name}</div>
      <div class="gear-base-stats">${statsHtml}</div>
      <ul class="gear-affix-list">${affixesHtml}</ul>
      <div class="gear-actions"></div>
    `;

    const actionsEl = card.querySelector('.gear-actions');

    if (!isEquipped) {
      const equipBtn = document.createElement('button');
      equipBtn.type = 'button';
      equipBtn.className = 'cyber-action-btn';
      equipBtn.textContent = 'EQUIP';
      equipBtn.addEventListener('click', () => {
        this.gear.equipItem(item.id);
        this.audio.playInteract();
        this.showToast(`EQUIPPED // ${item.name}`);
      });
      actionsEl.appendChild(equipBtn);
    }

    const upgBtn = document.createElement('button');
    upgBtn.type = 'button';
    upgBtn.className = 'cyber-action-btn upgrade-btn';
    upgBtn.disabled = !canAffordUpgrade;
    upgBtn.textContent = `FORGE +1 (${upgradeCost} SCRAP)`;
    upgBtn.addEventListener('click', () => {
      const res = this.gear.upgradeItemLevel(item.id);
      if (res.ok) {
        this.audio.playHit(true);
        this.showToast(`UPGRADED ${item.name} -> LVL ${res.item.level}`);
      }
    });
    actionsEl.appendChild(upgBtn);

    if (!isEquipped && !isEquippedView) {
      const slvBtn = document.createElement('button');
      slvBtn.type = 'button';
      slvBtn.className = 'cyber-action-btn salvage-btn';
      slvBtn.textContent = `SALVAGE (+${salvageVal})`;
      slvBtn.addEventListener('click', () => {
        const res = this.gear.salvageItem(item.id);
        if (res.ok) {
          this.audio.playInteract();
          this.showToast(`SALVAGED FOR +${res.scrapGain} SCRAP`);
        }
      });
      actionsEl.appendChild(slvBtn);
    }

    return card;
  }

  renderArmoryModal() {
    const { scrap, dataCores, inventory } = this.gear.profile;
    this.ui.armoryScrapVal.textContent = String(scrap);
    this.ui.armoryCoresVal.textContent = String(dataCores);
    this.ui.stashCount.textContent = String(inventory.length);

    // 1. Equipped 3-slot column
    this.ui.armoryEquippedSlots.innerHTML = '';
    for (const slot of ['weapon', 'ability', 'armor']) {
      const item = this.gear.getEquippedItem(slot);
      if (item) {
        this.ui.armoryEquippedSlots.appendChild(this._createGearCardElement(item, true));
      }
    }

    // 2. Computed Stats Telemetry
    const st = this.gear.getComputedPlayerStats();
    const cells = [
      ['WEAPON DMG', `${st.weapon.damage}${st.weapon.pellets > 1 ? ` ×${st.weapon.pellets}` : ''}`],
      ['FIRE RATE', `${st.weapon.fireRate}/s`],
      ['CRIT CHANCE', `${Math.round(st.critChance * 100)}%`],
      ['CRIT MULT', `${st.critMultiplier.toFixed(2)}x`],
      ['MAX HULL (HP)', `${st.maxHp}`],
      ['MAX SHIELD', `${st.maxShield} (+${st.shieldRegen.toFixed(1)}/s)`],
      ['ABILITY PWR', `${st.ability.damage} (${st.ability.cooldown}s)`],
      ['ELEM BONUS', `+${Math.round(st.elementalBonusPct * 100)}%`],
    ];
    this.ui.armoryStatsSummary.innerHTML = cells
      .map(
        ([lbl, val]) => `
        <div class="stat-cell">
          <span class="stat-cell-label">${lbl}</span>
          <span class="stat-cell-val">${val}</span>
        </div>`
      )
      .join('');

    // 3. Filtered Stash Grid
    this.ui.armoryStashList.innerHTML = '';
    const filtered =
      this.stashFilter === 'ALL'
        ? inventory
        : inventory.filter((it) => it.slot === this.stashFilter);

    for (const item of filtered) {
      this.ui.armoryStashList.appendChild(this._createGearCardElement(item, false));
    }
  }

  renderAugmentModal() {
    const { scrap, dataCores } = this.gear.profile;
    this.ui.augmentCoresVal.textContent = String(dataCores);
    this.ui.augmentScrapVal.textContent = String(scrap);

    this.ui.augmentBranchesGrid.innerHTML = '';

    for (const branch of Object.values(CYBER_AUGMENT_TREE)) {
      const col = document.createElement('div');
      col.className = 'augment-branch-col';
      col.innerHTML = `<div class="branch-title" style="color:${branch.color}">${branch.title}</div>`;

      for (const node of branch.nodes) {
        const rank = this.gear.getAugmentRank(node.id);
        const check = this.gear.canUnlockAugment(node.id);
        const isMax = rank >= node.maxRank;

        const nodeCard = document.createElement('div');
        nodeCard.className = `augment-node-card${rank > 0 ? ' unlocked' : ''}`;
        nodeCard.innerHTML = `
          <div class="augment-node-header">
            <span class="augment-node-name">T${node.tier} · ${node.name}</span>
            <span class="augment-node-rank">${rank} / ${node.maxRank}</span>
          </div>
          <p class="augment-node-desc">${node.desc}</p>
        `;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cyber-action-btn upgrade-btn';
        if (isMax) {
          btn.disabled = true;
          btn.textContent = 'MAX AUGMENTED';
        } else if (check.ok) {
          btn.textContent = `AUGMENT (${check.cost} CORES)`;
          btn.addEventListener('click', () => {
            const res = this.gear.unlockAugment(node.id);
            if (res.ok) {
              this.audio.playHit(true);
              this.showToast(`AUGMENT UNLOCKED // ${node.name} (RANK ${res.newRank})`);
            }
          });
        } else {
          btn.disabled = true;
          btn.textContent = check.reason.toUpperCase();
        }

        nodeCard.appendChild(btn);
        col.appendChild(nodeCard);
      }

      this.ui.augmentBranchesGrid.appendChild(col);
    }
  }

  _bindEvents() {
    // Overlay click-to-play engagement
    this.ui.btnDeploy.addEventListener('click', () => this.requestPlay());
    this.ui.overlay.addEventListener('click', (e) => {
      if (e.target === this.ui.overlay) {
        this.requestPlay();
      }
    });

    // Armory & Augment Modal buttons
    this.ui.btnCloseArmory.addEventListener('click', () => this.closeModal(true));
    this.ui.btnCloseAugment.addEventListener('click', () => this.closeModal(true));

    this.ui.armoryModal.addEventListener('click', (e) => {
      if (e.target === this.ui.armoryModal) this.closeModal(true);
    });
    this.ui.augmentModal.addEventListener('click', (e) => {
      if (e.target === this.ui.augmentModal) this.closeModal(true);
    });

    this.ui.btnTestLoot.addEventListener('click', () => {
      const rolled = this.gear.grantTestSupplyDrop();
      this.audio.playHit(true);
      this.showToast(`+500 SCRAP, +5 CORES & ROLLED [${rolled.rarity}] ${rolled.name}!`, 3.0);
    });

    this.ui.filterTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      this.stashFilter = btn.dataset.filter;
      for (const child of this.ui.filterTabs.querySelectorAll('.filter-tab')) {
        child.classList.toggle('active', child === btn);
      }
      this.renderArmoryModal();
    });

    // PointerLock state transitions
    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;

      if (this.isPointerLocked) {
        this.ui.overlay.classList.remove('visible');
      } else {
        this.combat.clearInputs();
        if (!this.activeModal) {
          this.ui.overlayStatus.textContent = 'LINK PAUSED — CLICK TO RESUME POINTER LOCK';
          this.ui.overlay.classList.add('visible');
        }
      }
    });

    // Mouse look & primary fire
    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked || this.activeModal) return;
      this.combat.onMouseMove(e.movementX || 0, e.movementY || 0);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isPointerLocked || this.activeModal) return;
      if (e.button === 0) {
        this.combat.setPrimaryFire(true);
        this.ui.crosshair.classList.add('recoil');
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.combat.setPrimaryFire(false);
        this.ui.crosshair.classList.remove('recoil');
      }
    });

    window.addEventListener('wheel', (e) => {
      if (!this.isPointerLocked || this.activeModal) return;
      const delta = Math.sign(e.deltaY);
      if (delta !== 0) {
        this.combat.cycleStashWeapon(delta);
      }
    });

    // Keyboard routing
    window.addEventListener('keydown', (e) => {
      // Allow closing modals with Escape or E
      if (this.activeModal) {
        if (e.code === 'Escape') {
          e.preventDefault();
          this.closeModal(false);
        }
        return;
      }

      if (e.repeat && (e.code === 'KeyB' || e.code === 'KeyE' || e.code === 'Space' || e.code === 'KeyQ')) {
        return;
      }

      // Debug key 'B' cycles through all 5 biome themes live
      if (e.code === 'KeyB') {
        this.cycleBiome();
        return;
      }

      // Allow [E] station interaction whenever in range (works both in PointerLock & automated testing)
      if (e.code === 'KeyE' && this.activeInteractable) {
        this._handleInteract();
        return;
      }

      if (!this.isPointerLocked) return;

      if (e.code === 'Space') {
        e.preventDefault();
      }

      if (e.code === 'KeyE') {
        this._handleInteract();
        return;
      }

      this.combat.setKey(e.code, true);
    });

    window.addEventListener('keyup', (e) => {
      this.combat.setKey(e.code, false);
    });

    window.addEventListener('blur', () => {
      this.combat.clearInputs();
    });
  }

  _handleInteract() {
    if (!this.activeInteractable) {
      this.audio.playInteract();
      this.showToast('NO STATION IN RANGE', 1.2);
      return;
    }

    switch (this.activeInteractable.id) {
      case 'ARMORY_TERMINAL':
        this.openModal('ARMORY');
        break;
      case 'AUGMENT_SHRINE':
        this.openModal('AUGMENT');
        break;
      case 'RIFT_PORTAL':
        this.audio.playDash();
        this.enterCombatDepth(1);
        break;
      case 'EXTRACT_HUB_PORTAL':
        this.audio.playInteract();
        this.enterHub(true);
        break;
      default:
        this.audio.playInteract();
        break;
    }
  }

  _updateHud() {
    const hud = this.combat.getHudState();

    // Shield & HP bars
    const shieldPct = hud.maxShield > 0 ? (hud.shield / hud.maxShield) * 100 : 0;
    const hpPct = hud.maxHp > 0 ? (hud.hp / hud.maxHp) * 100 : 0;
    this.ui.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
    this.ui.shieldText.textContent = `${Math.ceil(hud.shield)} / ${hud.maxShield}`;
    this.ui.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.ui.hpText.textContent = `${Math.ceil(hud.hp)} / ${hud.maxHp}`;

    // Dash cooldown bar
    const dashPct = hud.dashReadyRatio * 100;
    this.ui.dashFill.style.width = `${dashPct.toFixed(1)}%`;
    const isDashReady = hud.dashCooldownRemaining <= 0.001;
    this.ui.dashFill.classList.toggle('ready', isDashReady);
    this.ui.dashStatus.classList.toggle('ready', isDashReady);
    this.ui.dashStatus.textContent = isDashReady
      ? 'READY [SHIFT]'
      : `${hud.dashCooldownRemaining.toFixed(1)}s`;

    // Tactical Ability [Q] cooldown bar
    if (hud.ability) {
      this.ui.abilityName.textContent = hud.ability.name.toUpperCase();
      this.ui.abilityFill.style.width = `${(hud.abilityReadyRatio * 100).toFixed(1)}%`;
      const isAbReady = hud.abilityCooldownRemaining <= 0.001;
      this.ui.abilityFill.classList.toggle('ready', isAbReady);
      this.ui.abilityStatus.classList.toggle('ability-ready', isAbReady);
      this.ui.abilityStatus.textContent = isAbReady
        ? '[Q] READY'
        : `${hud.abilityCooldownRemaining.toFixed(1)}s`;
    }

    // Weapon info
    if (hud.weapon) {
      this.ui.weaponRarity.textContent = `${hud.weapon.rarity} // LVL ${hud.weapon.level}`;
      this.ui.weaponRarity.style.color = hud.weapon.rarityColor || '#ffb800';
      this.ui.weaponName.textContent = hud.weapon.name;
      this.ui.ammoCurrent.textContent = String(hud.ammo);
      this.ui.ammoCurrent.style.color = hud.weapon.color;
      this.ui.ammoMax.textContent = String(hud.magSize);
      this.ui.reloadTag.classList.toggle('hidden', !hud.isReloading);
    }

    if (this.combat.recoilOffsetZ > 0.03) {
      this.ui.crosshair.classList.add('recoil');
    } else if (!this.combat.isPrimaryFireDown) {
      this.ui.crosshair.classList.remove('recoil');
    }

    // [E] Interact station proximity check
    this.activeInteractable = this.world.getNearestInteractable(this.combat.position);
    if (this.activeInteractable && !this.activeModal) {
      this.ui.interactLabel.textContent = this.activeInteractable.label;
      this.ui.interactPrompt.classList.remove('hidden');
    } else {
      this.ui.interactPrompt.classList.add('hidden');
    }
  }

  _loop(now) {
    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this.ui.toast.classList.add('hidden');
      }
    }

    const canControl = this.isPointerLocked && !this.activeModal;
    this.combat.update(dt, canControl);
    this.world.update(dt);
    this._updateHud();
    this.world.render();

    requestAnimationFrame((nextNow) => this._loop(nextNow));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__voxelAbyss = new VoxelAbyssApp();
});
