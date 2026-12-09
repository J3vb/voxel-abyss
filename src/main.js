/**
 * src/main.js
 * Phase 4 Orchestrator:
 * - Coordinates Nexus Station Hub (`GAME_STATES.HUB`), 4-Biome Dungeon Delve (`GAME_STATES.COMBAT`),
 *   3-Card Cyber-Forge Blessing Draft (`GAME_STATES.DRAFT`), and Run Summary (`GAME_STATES.SUMMARY`).
 * - Wires procedural voxel enemies & Sector Bosses every 5 Depths (`EnemyManager`),
 *   stackable in-run Cyber-Forge Blessings (`BlessingManager`), Optional Overclock Pylons,
 *   Diablo-style loot beams (`LootManager`), and permanent `localStorage` banking.
 */

import {
  GAME_STATES,
  BIOME_ORDER,
} from './config.js';
import { ProceduralAudio } from './audio.js';
import { GearManager, CYBER_AUGMENT_TREE } from './gear.js';
import {
  activeBlessingManager,
  rollBlessingChoices,
  applyBlessing,
} from './blessings.js';
import { VoxelWorld, getBiomeKeyForDepth } from './world.js';
import { CombatController } from './combat.js';
import { EnemyManager } from './enemies.js';
import { LootManager } from './loot.js';

class VoxelAbyssApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');

    this.ui = {
      damageVignette: document.getElementById('damage-vignette'),
      overlay: document.getElementById('pointer-overlay'),
      btnDeploy: document.getElementById('btn-deploy'),
      overlayStatus: document.getElementById('overlay-status-text'),

      // Armory Modal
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

      // Cyber-Augment Modal
      augmentModal: document.getElementById('augment-modal'),
      augmentCoresVal: document.getElementById('augment-cores-val'),
      augmentScrapVal: document.getElementById('augment-scrap-val'),
      augmentBranchesGrid: document.getElementById('augment-branches-grid'),
      btnCloseAugment: document.getElementById('btn-close-augment'),

      // 3-Card Cyber-Forge Blessing Draft Modal
      blessingModal: document.getElementById('blessing-modal'),
      blessingCardsGrid: document.getElementById('blessing-cards-grid'),
      blessingActiveCount: document.getElementById('blessing-active-count'),
      btnCloseBlessing: document.getElementById('btn-close-blessing'),

      // Run Summary / Extraction Modal
      summaryModal: document.getElementById('summary-modal'),
      summaryKicker: document.getElementById('summary-kicker'),
      summaryTitle: document.getElementById('summary-title'),
      summaryDepth: document.getElementById('summary-depth'),
      summaryKills: document.getElementById('summary-kills'),
      summaryScrap: document.getElementById('summary-scrap'),
      summaryCores: document.getElementById('summary-cores'),
      summaryLootList: document.getElementById('summary-loot-list'),
      btnReturnHub: document.getElementById('btn-return-hub'),

      // HUD
      stateBadge: document.getElementById('hud-state-badge'),
      biomeName: document.getElementById('hud-biome-name'),
      biomeSubtitle: document.getElementById('hud-biome-subtitle'),
      combatBanner: document.getElementById('hud-combat-banner'),
      depthLabel: document.getElementById('hud-depth-label'),
      enemiesRemaining: document.getElementById('hud-enemies-remaining'),
      overclockChip: document.getElementById('hud-overclock-chip'),

      // Top-of-Screen Sector Boss Health Bar
      bossBar: document.getElementById('hud-boss-bar'),
      bossName: document.getElementById('hud-boss-name'),
      bossSubtitle: document.getElementById('hud-boss-subtitle'),
      bossShieldBadge: document.getElementById('hud-boss-shield-badge'),
      bossHpText: document.getElementById('hud-boss-hp-text'),
      bossHpFill: document.getElementById('hud-boss-hp-fill'),
      bossShieldOverlay: document.getElementById('hud-boss-shield-overlay'),

      scrapCount: document.getElementById('hud-scrap-count'),
      coreCount: document.getElementById('hud-core-count'),
      crosshair: document.getElementById('hud-crosshair'),

      // Floating Ground Gear Comparison Card
      lootCard: document.getElementById('hud-loot-card'),
      lootCardSlot: document.getElementById('loot-card-slot'),
      lootCardRarity: document.getElementById('loot-card-rarity'),
      lootCardName: document.getElementById('loot-card-name'),
      lootCardStats: document.getElementById('loot-card-stats'),
      lootCardAffixes: document.getElementById('loot-card-affixes'),
      lootCardDelta: document.getElementById('loot-card-delta'),

      interactPrompt: document.getElementById('hud-interact-prompt'),
      interactLabel: document.getElementById('hud-interact-label'),
      toast: document.getElementById('hud-toast'),
      activeBlessings: document.getElementById('hud-active-blessings'),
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
    this.blessings = activeBlessingManager;
    this.world = new VoxelWorld(this.canvas);
    this.combat = new CombatController(this.world, this.audio, this.gear, this.blessings);
    this.loot = new LootManager(this.world, this.audio, this.gear);
    this.enemies = new EnemyManager(
      this.world,
      this.audio,
      (killInfo) => {
        this.combat.notifyEnemyKilled(killInfo);
        const dropMultiplier = this.world.isOverclockActive ? 2 : 1;
        this.loot.spawnDropsForKill({
          ...killInfo,
          dropMultiplier,
        });
        this._checkRoomClear();
      },
      (bossMessage) => {
        this.showToast(bossMessage, 3.0);
      }
    );

    // Player defeat handler -> queue Run Summary transition cleanly outside enemy tick loops
    this._pendingPlayerDefeat = false;
    this.combat.onPlayerDefeated = () => {
      this._pendingPlayerDefeat = true;
    };

    // State machine
    this.gameState = GAME_STATES.HUB;
    this.currentDepth = 0;
    this.roomCleared = false;
    this._currentRoomDraftChoices = null;
    this.biomeIndex = 0;
    this.isPointerLocked = false;
    this.activeModal = null; // 'ARMORY' | 'AUGMENT' | 'DRAFT' | 'SUMMARY' | null
    this.stashFilter = 'ALL';
    this.activeInteractable = null;
    this._lastRenderedLootId = null;
    this._toastTimer = 0;
    this._lastTime = performance.now();

    this.blessings.onChange(() => {
      this._renderActiveBlessingsHud();
    });

    // Start in Nexus Station Hub by default (supports optional ?depth=N & ?forge=1 query params for QA)
    const params = new URLSearchParams(window.location.search);
    const urlDepth = parseInt(params.get('depth') || '0', 10);
    if (Number.isFinite(urlDepth) && urlDepth >= 1) {
      this.startOrAdvanceDungeon(urlDepth, true);
      if (params.get('forge') === '1') {
        this.enemies.clearAll();
        this._checkRoomClear();
        const forge = this.world.interactables.find((i) => i.id === 'CYBER_FORGE_PEDESTAL');
        if (forge) {
          this.combat.resetSpawn(forge.position.x, 2.45, forge.position.z + 1.8, 0);
        }
      }
    } else {
      this.enterHub(false);
    }

    this.gear.onChange(() => {
      this._refreshCurrencyHud();
      if (this.activeModal === 'ARMORY') this.renderArmoryModal();
      if (this.activeModal === 'AUGMENT') this.renderAugmentModal();
      this._lastRenderedLootId = null; // Force comparison card refresh if weapon changed
    });

    this._refreshCurrencyHud();
    this._renderActiveBlessingsHud();
    this._bindEvents();
    this._updateHud();

    requestAnimationFrame((now) => this._loop(now));
  }

  setGameState(nextState) {
    if (!GAME_STATES[nextState]) return;
    this.gameState = nextState;
    this.ui.stateBadge.textContent =
      (nextState === GAME_STATES.COMBAT || nextState === GAME_STATES.DRAFT) &&
      this.currentDepth > 0
        ? `${nextState} // DEPTH ${this.currentDepth}`
        : nextState;

    const showCombatBanner =
      nextState === GAME_STATES.COMBAT || nextState === GAME_STATES.DRAFT;
    this.ui.combatBanner.classList.toggle('hidden', !showCombatBanner);
  }

  /**
   * Loads Nexus Station Hub, clears combat entities & temporary run blessings, and restores full vitals.
   */
  enterHub(announce = true) {
    this._pendingPlayerDefeat = false;
    this.enemies.clearAll();
    this.loot.clearGroundDrops();
    this.blessings.resetRun();
    this._currentRoomDraftChoices = null;
    this.currentDepth = 0;
    this.roomCleared = false;
    this.biomeIndex = 0;

    const biome = this.world.loadHub('NEXUS_HUB');
    this.setGameState(GAME_STATES.HUB);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = 'NEXUS STATION // OBSERVATORY';
    this.ui.biomeSubtitle.textContent = biome.subtitle;
    this.ui.damageVignette.style.opacity = '0';
    this.ui.bossBar.classList.add('hidden');
    this.ui.overclockChip.classList.add('hidden');

    this.combat.syncFromGear(true);
    this.combat.restoreFullVitals();
    this.combat.resetSpawn(0, 0.05, 13.5, 0);
    this._refreshCurrencyHud();
    this._renderActiveBlessingsHud();
    this._updateHud();
    this.world.render();

    if (announce) {
      this.showToast('DOCKED AT NEXUS STATION // VITALS RESTORED');
    }
  }

  /**
   * Starts a fresh dungeon run at Depth 1 (or advances to `depth` during an active run).
   */
  startOrAdvanceDungeon(depth = 1, isNewRun = false) {
    this._pendingPlayerDefeat = false;
    this._currentRoomDraftChoices = null;

    if (isNewRun) {
      this.blessings.resetRun();
      this.loot.resetRunInventory(depth);
      this.combat.restoreFullVitals();
    } else {
      this.loot.clearGroundDrops();
      this.combat.clearActiveEffects();
      this.loot.runInventory.maxDepthReached = Math.max(
        this.loot.runInventory.maxDepthReached,
        depth
      );
    }

    this.currentDepth = depth;
    this.roomCleared = false;

    const biomeKey = getBiomeKeyForDepth(depth);
    this.biomeIndex = Math.max(0, BIOME_ORDER.indexOf(biomeKey));

    const biome = this.world.loadDungeonRoom(depth, biomeKey);
    this.setGameState(GAME_STATES.COMBAT);

    const tplLabel = this.world.currentRoomTemplateLabel || 'CENTRAL CORE';
    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = `${biome.name}`;
    this.ui.biomeSubtitle.textContent = `DEPTH ${String(depth).padStart(2, '0')} · ${tplLabel}`;

    this.combat.resetSpawn(0, 0.05, 15.5, 0);

    const spawnedCount = this.enemies.spawnWaveForDepth(
      depth,
      biome.accentColor,
      this.combat.position,
      biome.id
    );
    this._refreshCurrencyHud();

    const activeBoss = this.enemies.getActiveBoss();
    if (activeBoss) {
      this.showToast(
        `WARNING: SECTOR BOSS // ${activeBoss.name} — DESTROY SHIELD PYLONS!`,
        3.6
      );
    } else {
      const shrineNote = this.world.hasOverclockPylon ? ' · OVERCLOCK PYLON' : '';
      this.showToast(
        `DEPTH ${depth} [${tplLabel}] — ${spawnedCount} HOSTILES${shrineNote}`,
        2.8
      );
    }
  }

  _checkRoomClear() {
    if (this.gameState !== GAME_STATES.COMBAT || this.roomCleared) return;
    if (this.enemies.getAliveCount() === 0) {
      this.roomCleared = true;
      this._currentRoomDraftChoices = rollBlessingChoices(3);
      this.world.spawnRoomClearPortals(this.currentDepth);
      this.audio.playHit(true);
      this.showToast(
        'SECTOR CLEARED // APPROACH CYBER-FORGE ANVIL TO DRAFT BLESSING!',
        3.5
      );
    }
  }

  /**
   * Finalizes a dungeon run (either via Safe Extraction Portal or Hull Depletion),
   * permanently banks all collected Scrap, Data Cores, and Stashed Gear into `localStorage`,
   * and opens the Run Summary modal before returning to Nexus Station.
   */
  finishDungeonRun(outcomeTitle = 'EXTRACTION COMPLETE') {
    this._pendingPlayerDefeat = false;
    this.enemies.clearAll();
    this.combat.clearActiveEffects();
    this.ui.damageVignette.style.opacity = '0';
    this.ui.bossBar.classList.add('hidden');
    const summary = this.loot.bankAndFinalizeRun(outcomeTitle);

    this.setGameState(GAME_STATES.SUMMARY);
    this.activeModal = 'SUMMARY';
    this.combat.clearInputs();
    this.ui.overlay.classList.remove('visible');

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    const isDefeat = outcomeTitle.includes('BREACHED');
    this.ui.summaryKicker.textContent = isDefeat
      ? 'EMERGENCY TELEPORT // LOOT TELEMETRY SECURED'
      : 'SAFE EXTRACTION // NEXUS VAULT UPDATED';
    this.ui.summaryTitle.textContent = outcomeTitle;
    this.ui.summaryTitle.style.color = isDefeat ? '#ff6b81' : '#00ff88';

    this.ui.summaryDepth.textContent = String(summary.maxDepthReached);
    const bossTag =
      summary.bossesDefeated > 0 ? ` · ${summary.bossesDefeated} BOSS` : '';
    this.ui.summaryKills.textContent = `${summary.enemiesDefeated} (${summary.elitesDefeated} ELITE${bossTag})`;
    this.ui.summaryScrap.textContent = `+${summary.scrapBanked}`;
    this.ui.summaryCores.textContent = `+${summary.dataCoresBanked}`;

    this.ui.summaryLootList.innerHTML = '';
    const activeBlessings = this.blessings.getActiveBlessingsList();
    if (activeBlessings.length > 0) {
      const bRow = document.createElement('div');
      bRow.className = 'summary-loot-item';
      bRow.style.borderLeft = '3px solid #00f2ff';
      const bSummary = activeBlessings
        .map((b) => `${b.name} (LVL ${b.stacks})`)
        .join(' · ');
      bRow.innerHTML = `<span>RUN BLESSINGS</span><strong style="color:#00f2ff">${bSummary}</strong>`;
      this.ui.summaryLootList.appendChild(bRow);
    }

    if (summary.stashedItems.length === 0 && summary.equippedInRunCount === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'summary-empty';
      emptyEl.textContent = 'No additional Encrypted Gear Cores stashed this delve.';
      this.ui.summaryLootList.appendChild(emptyEl);
    } else {
      if (summary.equippedInRunCount > 0) {
        const eqNote = document.createElement('div');
        eqNote.className = 'summary-loot-item';
        eqNote.innerHTML = `<span>FIELD-EQUIPPED MODULES</span><strong style="color:#00ff88">${summary.equippedInRunCount} ACTIVE</strong>`;
        this.ui.summaryLootList.appendChild(eqNote);
      }
      for (const it of summary.stashedItems) {
        const row = document.createElement('div');
        row.className = 'summary-loot-item';
        row.style.borderLeft = `3px solid ${it.rarityColor}`;
        row.innerHTML = `
          <span>[${it.slot.toUpperCase()}] <strong>${it.name}</strong></span>
          <span style="color:${it.rarityColor}">${it.rarity} · LVL ${it.level}</span>
        `;
        this.ui.summaryLootList.appendChild(row);
      }
    }

    this.ui.armoryModal.classList.add('hidden');
    this.ui.augmentModal.classList.add('hidden');
    this.ui.blessingModal.classList.add('hidden');
    this.ui.summaryModal.classList.remove('hidden');
    this._refreshCurrencyHud();
  }

  /**
   * Debug key 'B' cycles through all 5 biome themes live.
   */
  cycleBiome() {
    this.audio.playInteract();
    this.biomeIndex = (this.biomeIndex + 1) % BIOME_ORDER.length;
    const biomeKey = BIOME_ORDER[this.biomeIndex];

    if (this.gameState === GAME_STATES.HUB) {
      const biome = this.world.loadHub(biomeKey);
      document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
      this.ui.biomeName.textContent = `NEXUS STATION // ${biomeKey}`;
      this.ui.biomeSubtitle.textContent = biome.subtitle;
      this.showToast(`BIOME THEME // ${biome.name}`);
    } else if (this.gameState === GAME_STATES.COMBAT) {
      this.enemies.clearAll();
      this.loot.clearGroundDrops();
      this.roomCleared = false;
      const depth = Math.max(1, this.currentDepth);
      const biome = this.world.loadDungeonRoom(depth, biomeKey);
      const tplLabel = this.world.currentRoomTemplateLabel || 'CENTRAL CORE';
      document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
      this.ui.biomeName.textContent = biome.name;
      this.ui.biomeSubtitle.textContent = `DEPTH ${String(depth).padStart(2, '0')} · ${tplLabel}`;
      this.enemies.spawnWaveForDepth(depth, biome.accentColor, this.combat.position, biome.id);
      this.showToast(`BIOME PREVIEW // ${biome.name} [${tplLabel}]`);
    }
  }

  showToast(message, duration = 2.2) {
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
        // Ignore rapid ESC pointerlock cooldown rejections
      }
    }
  }

  openModal(modalType) {
    this.activeModal = modalType;
    this.combat.clearInputs();
    this.ui.overlay.classList.remove('visible');

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    this.ui.armoryModal.classList.add('hidden');
    this.ui.augmentModal.classList.add('hidden');
    this.ui.blessingModal.classList.add('hidden');

    if (modalType === 'ARMORY') {
      this.renderArmoryModal();
      this.ui.armoryModal.classList.remove('hidden');
    } else if (modalType === 'AUGMENT') {
      this.renderAugmentModal();
      this.ui.augmentModal.classList.remove('hidden');
    } else if (modalType === 'DRAFT') {
      this.setGameState(GAME_STATES.DRAFT);
      this.renderBlessingDraftModal();
      this.ui.blessingModal.classList.remove('hidden');
    }

    this.audio.playInteract();
  }

  closeModal(reLockPointer = true) {
    if (!this.activeModal) return;
    const wasSummary = this.activeModal === 'SUMMARY';
    const wasDraft = this.activeModal === 'DRAFT';
    this.activeModal = null;

    this.ui.armoryModal.classList.add('hidden');
    this.ui.augmentModal.classList.add('hidden');
    this.ui.blessingModal.classList.add('hidden');
    this.ui.summaryModal.classList.add('hidden');

    if (wasSummary) {
      this.enterHub(true);
    } else if (wasDraft && this.gameState === GAME_STATES.DRAFT) {
      this.setGameState(GAME_STATES.COMBAT);
    } else {
      this.audio.playInteract();
    }

    if (reLockPointer) {
      this.requestPlay();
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

  /**
   * Renders the 3-Card Cyber-Forge Blessing Draft Modal (`GAME_STATES.DRAFT`).
   */
  renderBlessingDraftModal() {
    if (!this._currentRoomDraftChoices || this._currentRoomDraftChoices.length === 0) {
      this._currentRoomDraftChoices = rollBlessingChoices(3);
    }

    this.ui.blessingActiveCount.textContent = String(
      this.blessings.getTotalBlessingCount()
    );
    this.ui.blessingCardsGrid.innerHTML = '';

    this._currentRoomDraftChoices.forEach((choice, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'blessing-card';
      card.style.setProperty('--card-accent', choice.schoolColor);

      const stackLabel =
        choice.currentStacks > 0
          ? `LVL ${choice.currentStacks} → LVL ${choice.nextLevel}`
          : `LVL 1 // NEW`;

      card.innerHTML = `
        <div class="blessing-card-top">
          <span class="blessing-school-tag" style="color:${choice.schoolColor};background:${choice.schoolBg}">
            ${choice.schoolLabel}
          </span>
          <span class="blessing-stack-tag" style="color:${choice.rarityColor}">
            ${stackLabel}
          </span>
        </div>

        <div class="blessing-icon-row">
          <div class="blessing-icon-box" aria-hidden="true">${choice.iconSvg}</div>
          <div>
            <div class="blessing-card-title">${choice.name}</div>
            <div class="blessing-card-rarity-sub" style="color:${choice.rarityColor}">
              ${choice.rarity} BLESSING
            </div>
          </div>
        </div>

        <p class="blessing-card-desc">${choice.descriptionHtml}</p>

        <div class="blessing-imprint-cta">[${idx + 1}] IMPRINT ${choice.name.toUpperCase()}</div>
      `;

      card.addEventListener('click', () => {
        this.selectBlessingChoice(idx, true);
      });

      this.ui.blessingCardsGrid.appendChild(card);
    });
  }

  /**
   * Imprints the chosen Blessing card, powers down the Cyber-Forge Anvil,
   * activates the Exit Rift Portal, and smoothly re-locks PointerLock!
   */
  selectBlessingChoice(index, fromClick = false) {
    if (
      this.activeModal !== 'DRAFT' ||
      !this._currentRoomDraftChoices ||
      !this._currentRoomDraftChoices[index]
    ) {
      return;
    }

    const picked = this._currentRoomDraftChoices[index];
    const applied = applyBlessing(picked.id);
    this._currentRoomDraftChoices = null;

    this.world.powerDownCyberForgeAndActivatePortals();
    this.audio.playBlessingPick();

    this.activeModal = null;
    this.ui.blessingModal.classList.add('hidden');
    this.setGameState(GAME_STATES.COMBAT);

    if (applied) {
      this.showToast(
        `BLESSING IMPRINTED // ${applied.name.toUpperCase()} (LVL ${applied.stacks}) — EXIT RIFT ACTIVE!`,
        3.4
      );
    }

    // Re-lock PointerLock smoothly on card selection
    this.requestPlay();
    if (!fromClick) {
      setTimeout(() => {
        if (!this.isPointerLocked && !this.activeModal) {
          this.ui.overlayStatus.textContent = 'CLICK TO RESUME POINTER LOCK';
          this.ui.overlay.classList.add('visible');
        }
      }, 90);
    } else {
      setTimeout(() => {
        if (!this.isPointerLocked && !this.activeModal) {
          this.ui.overlayStatus.textContent = 'CLICK TO RESUME POINTER LOCK';
          this.ui.overlay.classList.add('visible');
        }
      }, 90);
    }
  }

  /**
   * Updates the compact row of tiny active blessing icons above the bottom-left HP/Shield bars.
   */
  _renderActiveBlessingsHud() {
    if (!this.ui.activeBlessings) return;
    const list = this.blessings.getActiveBlessingsList();
    if (list.length === 0) {
      this.ui.activeBlessings.innerHTML = '';
      return;
    }

    this.ui.activeBlessings.innerHTML = list
      .map(
        (b) => `
        <div class="blessing-hud-chip" style="--chip-color:${b.schoolColor}" title="${b.name} (LVL ${b.stacks})">
          <span class="blessing-hud-icon">${b.iconSvg}</span>
          <span class="blessing-hud-code">${b.shortCode}</span>
          <span class="blessing-hud-lvl">L${b.stacks}</span>
        </div>`
      )
      .join('');
  }

  _refreshCurrencyHud() {
    const baseScrap = this.gear.profile.scrap;
    const baseCores = this.gear.profile.dataCores;
    const inRun =
      this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT;
    const runScrap = inRun ? this.loot.runInventory.scrap : 0;
    const runCores = inRun ? this.loot.runInventory.dataCores : 0;

    this.ui.scrapCount.textContent =
      runScrap > 0 ? `${baseScrap} (+${runScrap})` : String(baseScrap);
    this.ui.coreCount.textContent =
      runCores > 0 ? `${baseCores} (+${runCores})` : String(baseCores);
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
      return [`PWR ${bs.abilityDamage}`, `CD ${bs.cooldown}s`, `ELEM ${item.element}`];
    }
    return [`+${bs.bonusHp} HP`, `+${bs.bonusShield} SHIELD`, `+${bs.shieldRegen}/s REGEN`];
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

    this.ui.armoryEquippedSlots.innerHTML = '';
    for (const slot of ['weapon', 'ability', 'armor']) {
      const item = this.gear.getEquippedItem(slot);
      if (item) {
        this.ui.armoryEquippedSlots.appendChild(this._createGearCardElement(item, true));
      }
    }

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
    this.ui.btnDeploy.addEventListener('click', () => this.requestPlay());
    this.ui.overlay.addEventListener('click', (e) => {
      if (e.target === this.ui.overlay) this.requestPlay();
    });

    this.ui.btnCloseArmory.addEventListener('click', () => this.closeModal(true));
    this.ui.btnCloseAugment.addEventListener('click', () => this.closeModal(true));
    this.ui.btnCloseBlessing.addEventListener('click', () => this.closeModal(true));
    this.ui.btnReturnHub.addEventListener('click', () => this.closeModal(true));

    this.ui.armoryModal.addEventListener('click', (e) => {
      if (e.target === this.ui.armoryModal) this.closeModal(true);
    });
    this.ui.augmentModal.addEventListener('click', (e) => {
      if (e.target === this.ui.augmentModal) this.closeModal(true);
    });
    this.ui.blessingModal.addEventListener('click', (e) => {
      if (e.target === this.ui.blessingModal) this.closeModal(true);
    });
    this.ui.summaryModal.addEventListener('click', (e) => {
      if (e.target === this.ui.summaryModal) this.closeModal(true);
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

    this._pointerLockEngageTime = 0;

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      if (this.isPointerLocked) {
        this._pointerLockEngageTime = performance.now();
        this.ui.overlay.classList.remove('visible');
      } else {
        this.combat.clearInputs();
        if (!this.activeModal) {
          this.ui.overlayStatus.textContent = 'LINK PAUSED — CLICK TO RESUME POINTER LOCK';
          this.ui.overlay.classList.add('visible');
        }
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked || this.activeModal) return;
      if (performance.now() - this._pointerLockEngageTime < 90) return;
      const mx = e.movementX || 0;
      const my = e.movementY || 0;
      if (Math.abs(mx) > 220 || Math.abs(my) > 220) return;
      this.combat.onMouseMove(mx, my);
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
      if (delta !== 0) this.combat.cycleStashWeapon(delta);
    });

    window.addEventListener('keydown', (e) => {
      if (this.activeModal) {
        if (this.activeModal === 'DRAFT') {
          if (e.code === 'Digit1') {
            e.preventDefault();
            this.selectBlessingChoice(0, false);
            return;
          }
          if (e.code === 'Digit2') {
            e.preventDefault();
            this.selectBlessingChoice(1, false);
            return;
          }
          if (e.code === 'Digit3') {
            e.preventDefault();
            this.selectBlessingChoice(2, false);
            return;
          }
        }

        if (
          e.code === 'Escape' ||
          (this.activeModal === 'SUMMARY' && (e.code === 'Enter' || e.code === 'Space'))
        ) {
          e.preventDefault();
          this.closeModal(false);
        }
        return;
      }

      if (
        e.repeat &&
        (e.code === 'KeyB' ||
          e.code === 'KeyE' ||
          e.code === 'KeyF' ||
          e.code === 'Space' ||
          e.code === 'KeyQ')
      ) {
        return;
      }

      if (e.code === 'KeyB') {
        this.cycleBiome();
        return;
      }

      // [F] Send nearest Encrypted Gear Core to Hub Stash
      if (e.code === 'KeyF' && this.loot.nearestGearDrop) {
        const stashed = this.loot.stashNearestGearDrop();
        if (stashed) {
          this.showToast(`SENT TO HUB STASH // [${stashed.rarity}] ${stashed.name}`);
        }
        return;
      }

      // [E] Equip nearest Encrypted Gear Core OR interact with Hub/Forge/Overclock/Exit Portal
      if (e.code === 'KeyE' && (this.loot.nearestGearDrop || this.activeInteractable)) {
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
    if (this.loot.nearestGearDrop) {
      const equipped = this.loot.equipNearestGearDrop();
      if (equipped) {
        this.showToast(`EQUIPPED [${equipped.rarity}] ${equipped.name}!`);
      }
      return;
    }

    if (!this.activeInteractable) {
      this.audio.playInteract();
      this.showToast('NO INTERACTABLE IN RANGE', 1.2);
      return;
    }

    switch (this.activeInteractable.id) {
      case 'ARMORY_TERMINAL':
        this.openModal('ARMORY');
        break;
      case 'AUGMENT_SHRINE':
        this.openModal('AUGMENT');
        break;
      case 'CYBER_FORGE_PEDESTAL':
        this.openModal('DRAFT');
        break;
      case 'OVERCLOCK_PYLON':
        if (this.world.activateOverclockPylon()) {
          this.enemies.applyOverclockModifiers();
          this.audio.playOverclock();
          this.showToast(
            'OVERCLOCK ENGAGED // HOSTILES +35% SPD & DMG — 2X LOOT DROPS!',
            3.4
          );
        }
        break;
      case 'RIFT_PORTAL':
        this.audio.playDash();
        this.startOrAdvanceDungeon(1, true);
        break;
      case 'NEXT_DEPTH_PORTAL':
        this.audio.playDash();
        this.startOrAdvanceDungeon(this.currentDepth + 1, false);
        break;
      case 'EXTRACT_HUB_PORTAL':
        this.audio.playHit(true);
        this.finishDungeonRun('SAFE EXTRACTION COMPLETE');
        break;
      default:
        this.audio.playInteract();
        break;
    }
  }

  _updateLootComparisonHud() {
    const comp = this.loot.getNearestGearComparison();
    if (!comp || this.activeModal) {
      this.ui.lootCard.classList.add('hidden');
      this._lastRenderedLootId = null;
      return;
    }

    const { item, beamHex, deltaText, deltaColor } = comp;
    if (this._lastRenderedLootId !== item.id) {
      this._lastRenderedLootId = item.id;
      this.ui.lootCard.style.borderLeftColor = beamHex;
      this.ui.lootCardSlot.textContent = `ENCRYPTED ${item.slot.toUpperCase()} CORE`;
      this.ui.lootCardRarity.textContent = `${item.rarity} · LVL ${item.level}`;
      this.ui.lootCardRarity.style.color = item.rarityColor;
      this.ui.lootCardName.textContent = item.name;
      this.ui.lootCardStats.innerHTML = this._formatItemPrimaryStats(item)
        .map((s) => `<span>${s}</span>`)
        .join('');
      this.ui.lootCardAffixes.innerHTML = (item.affixes || [])
        .map((af) => `<li>◈ ${af.text}</li>`)
        .join('');
      this.ui.lootCardDelta.textContent = deltaText;
      this.ui.lootCardDelta.style.color = deltaColor;
    }

    this.ui.lootCard.classList.remove('hidden');
  }

  _updateHud() {
    const hud = this.combat.getHudState();

    this.ui.damageVignette.style.opacity = String((hud.damageFlashRatio * 0.9).toFixed(2));

    const shieldPct = hud.maxShield > 0 ? (hud.shield / hud.maxShield) * 100 : 0;
    const hpPct = hud.maxHp > 0 ? (hud.hp / hud.maxHp) * 100 : 0;
    this.ui.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
    this.ui.shieldText.textContent = `${Math.ceil(hud.shield)} / ${hud.maxShield}`;
    this.ui.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.ui.hpText.textContent = `${Math.ceil(hud.hp)} / ${hud.maxHp}`;

    const inDelve =
      this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT;

    if (inDelve) {
      this.ui.depthLabel.textContent = `DEPTH ${String(this.currentDepth).padStart(2, '0')}`;
      this.ui.overclockChip.classList.toggle('hidden', !this.world.isOverclockActive);

      const alive = this.enemies.getAliveCount();
      const activeBoss = this.enemies.getActiveBoss();
      const waveInfo = this.enemies.getWaveStatus();

      if (alive > 0) {
        if (activeBoss) {
          this.ui.enemiesRemaining.textContent = `SECTOR BOSS // ${activeBoss.name}`;
        } else if (waveInfo.totalWaves > 1) {
          this.ui.enemiesRemaining.textContent = `WAVE ${waveInfo.currentWave}/${waveInfo.totalWaves} · HOSTILES: ${alive}`;
        } else {
          this.ui.enemiesRemaining.textContent = `HOSTILES: ${alive}`;
        }
        this.ui.enemiesRemaining.classList.remove('cleared');
      } else if (!this.world.isCyberForgeClaimed) {
        this.ui.enemiesRemaining.textContent = 'SECTOR CLEARED — IMPRINT FORGE BLESSING';
        this.ui.enemiesRemaining.classList.add('cleared');
      } else {
        this.ui.enemiesRemaining.textContent = 'BLESSING IMPRINTED — ENTER EXIT RIFT';
        this.ui.enemiesRemaining.classList.add('cleared');
      }

      // Dedicated Top-of-Screen Sector Boss Health Bar
      if (activeBoss) {
        this.ui.bossBar.classList.remove('hidden');
        this.ui.bossName.textContent = activeBoss.name;
        this.ui.bossSubtitle.textContent = activeBoss.subtitle;
        const bossPct =
          activeBoss.maxHp > 0 ? (activeBoss.hp / activeBoss.maxHp) * 100 : 0;
        this.ui.bossHpFill.style.width = `${bossPct.toFixed(1)}%`;
        this.ui.bossHpText.textContent = `${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`;

        if (activeBoss.isShielded) {
          const pCount = activeBoss.activePylons;
          this.ui.bossShieldBadge.textContent = `AEGIS SHIELD: ${pCount} PYLON${pCount === 1 ? '' : 'S'}`;
          this.ui.bossShieldBadge.classList.add('shielded');
          this.ui.bossShieldBadge.classList.remove('exposed');
          this.ui.bossShieldOverlay.style.opacity = '1';
        } else {
          this.ui.bossShieldBadge.textContent = 'CORE EXPOSED // VULNERABLE';
          this.ui.bossShieldBadge.classList.remove('shielded');
          this.ui.bossShieldBadge.classList.add('exposed');
          this.ui.bossShieldOverlay.style.opacity = '0';
        }
      } else {
        this.ui.bossBar.classList.add('hidden');
      }
    } else {
      this.ui.bossBar.classList.add('hidden');
      this.ui.overclockChip.classList.add('hidden');
    }

    const dominantSchool = this.blessings.getDominantSchool();
    const weaponAccent = dominantSchool
      ? dominantSchool.color
      : hud.weapon
      ? hud.weapon.color
      : '#00f2ff';

    this.ui.dashFill.style.width = `${(hud.dashReadyRatio * 100).toFixed(1)}%`;
    const isDashReady = hud.dashCooldownRemaining <= 0.001;
    this.ui.dashFill.classList.toggle('ready', isDashReady);
    this.ui.dashStatus.classList.toggle('ready', isDashReady);
    this.ui.dashStatus.textContent = isDashReady
      ? 'READY [SHIFT]'
      : `${hud.dashCooldownRemaining.toFixed(1)}s`;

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

    if (hud.weapon) {
      this.ui.weaponRarity.textContent = `${hud.weapon.rarity} // LVL ${hud.weapon.level}`;
      this.ui.weaponRarity.style.color = hud.weapon.rarityColor || '#ffb800';
      this.ui.weaponName.textContent = hud.weapon.name;
      this.ui.ammoCurrent.textContent = String(hud.ammo);
      this.ui.ammoCurrent.style.color = weaponAccent;
      this.ui.ammoMax.textContent = String(hud.magSize);
      this.ui.reloadTag.classList.toggle('hidden', !hud.isReloading);
    }

    if (this.combat.recoilOffsetZ > 0.03) {
      this.ui.crosshair.classList.add('recoil');
    } else if (!this.combat.isPrimaryFireDown) {
      this.ui.crosshair.classList.remove('recoil');
    }

    this._updateLootComparisonHud();

    this.activeInteractable = this.world.getNearestInteractable(this.combat.position);
    if (this.activeInteractable && !this.activeModal && !this.loot.nearestGearDrop) {
      this.ui.interactLabel.textContent = this.activeInteractable.label;
      this.ui.interactPrompt.classList.remove('hidden');
    } else {
      this.ui.interactPrompt.classList.add('hidden');
    }
  }

  _loop(now) {
    // Schedule next frame first so the render loop can NEVER halt
    requestAnimationFrame((nextNow) => this._loop(nextNow));

    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this.ui.toast.classList.add('hidden');
      }
    }

    const canControl = this.isPointerLocked && !this.activeModal && !this._pendingPlayerDefeat;
    this.combat.update(dt, canControl);

    if (this.gameState === GAME_STATES.COMBAT && !this.activeModal && !this._pendingPlayerDefeat) {
      if (this.isPointerLocked) {
        this.enemies.update(dt, this.world.elapsed, this.combat);
        if (!this._pendingPlayerDefeat) {
          this._checkRoomClear();
        }
      }
      if (!this._pendingPlayerDefeat) {
        this.loot.update(dt, this.world.elapsed, this.combat.position, (kind, amount) => {
          this._refreshCurrencyHud();
          const label = kind === 'DATA_CORE' ? `+${amount} DATA CORE` : `+${amount} SCRAP`;
          this.showToast(label, 1.1);
        });
      }
    }

    if (this._pendingPlayerDefeat) {
      this._pendingPlayerDefeat = false;
      if (this.gameState === GAME_STATES.COMBAT) {
        this.finishDungeonRun('HULL BREACHED // EMERGENCY TELEPORT');
      }
    }

    this.world.update(dt);
    this._updateHud();
    this.world.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__voxelAbyss = new VoxelAbyssApp();
});
