/**
 * src/main.js
 * Phase 5 Orchestrator:
 * - Coordinates Nexus Station Hub (`GAME_STATES.HUB`), 4-Biome Dungeon Delve (`GAME_STATES.COMBAT`),
 *   3-Card Cyber-Forge Blessing Draft (`GAME_STATES.DRAFT`), and Run Summary (`GAME_STATES.SUMMARY`).
 * - Wires 2–4 Player Host-Authoritative PeerJS Co-op Multiplayer (`NetworkManager`), `?room=XXXX`
 *   invite URLs, 3rd-person Breacher avatars, Downed/Revive sync, Personal Instanced Loot, and
 *   synchronized Cyber-Forge Blessing Drafts ("Waiting for Squad (X/Y Ready)...").
 */

import {
  GAME_STATES,
  BIOMES,
  BIOME_ORDER,
  DIFFICULTY_TIER_ORDER,
  getDifficultyTier,
  MAX_WEAPON_LOADOUT,
} from './config.js';
import { ProceduralAudio } from './audio.js';
import { GearManager, CYBER_AUGMENT_TREE, RARITIES } from './gear.js';
import {
  activeBlessingManager,
  rollBlessingChoices,
  applyBlessing,
} from './blessings.js';
import { VoxelWorld, getBiomeKeyForDepth } from './world.js';
import { CombatController } from './combat.js';
import { EnemyManager } from './enemies.js';
import { LootManager } from './loot.js';
import { NetworkManager, sanitizeRoomCode } from './network.js';
import { SettingsManager } from './settings.js';

class VoxelAbyssApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');

    this.ui = {
      damageVignette: document.getElementById('damage-vignette'),
      overlay: document.getElementById('pointer-overlay'),
      overlayStatus: document.getElementById('overlay-status-text'),
      pauseTitle: document.getElementById('pause-title'),
      btnPauseResume: document.getElementById('btn-pause-resume'),
      btnPauseSettings: document.getElementById('btn-pause-settings'),
      btnPauseMenu: document.getElementById('btn-pause-menu'),

      // Main Menu (GAME_STATES.TITLE)
      mainMenu: document.getElementById('main-menu'),
      btnMenuSolo: document.getElementById('btn-menu-solo'),
      btnMenuHost: document.getElementById('btn-menu-host'),
      btnMenuJoin: document.getElementById('btn-menu-join'),
      btnMenuSettings: document.getElementById('btn-menu-settings'),
      btnMenuControls: document.getElementById('btn-menu-controls'),
      menuHostPanel: document.getElementById('menu-host-panel'),
      menuHostCallsign: document.getElementById('menu-host-callsign'),
      menuHostStatus: document.getElementById('menu-host-status'),
      menuHostRoom: document.getElementById('menu-host-room'),
      menuHostCode: document.getElementById('menu-host-code'),
      btnMenuCopyCode: document.getElementById('btn-menu-copy-code'),
      btnMenuCopyLink: document.getElementById('btn-menu-copy-link'),
      btnMenuHostEnter: document.getElementById('btn-menu-host-enter'),
      btnMenuHostCancel: document.getElementById('btn-menu-host-cancel'),
      menuJoinPanel: document.getElementById('menu-join-panel'),
      menuJoinCallsign: document.getElementById('menu-join-callsign'),
      menuJoinCode: document.getElementById('menu-join-code'),
      btnMenuConnect: document.getElementById('btn-menu-connect'),
      menuJoinStatus: document.getElementById('menu-join-status'),
      btnMenuJoinEnter: document.getElementById('btn-menu-join-enter'),
      btnMenuJoinCancel: document.getElementById('btn-menu-join-cancel'),
      menuControlsPanel: document.getElementById('menu-controls-panel'),

      // Settings Modal
      settingsModal: document.getElementById('settings-modal'),
      btnCloseSettings: document.getElementById('btn-close-settings'),
      setSensitivity: document.getElementById('set-sensitivity'),
      setSensitivityVal: document.getElementById('set-sensitivity-val'),
      setFov: document.getElementById('set-fov'),
      setFovVal: document.getElementById('set-fov-val'),
      setVolume: document.getElementById('set-volume'),
      setVolumeVal: document.getElementById('set-volume-val'),
      setQualityHint: document.getElementById('set-quality-hint'),
      qualityButtons: Array.from(document.querySelectorAll('#settings-modal .quality-btn')),
      btnSettingsReset: document.getElementById('btn-settings-reset'),

      // Armory Modal
      armoryModal: document.getElementById('armory-modal'),
      armoryScrapVal: document.getElementById('armory-scrap-val'),
      armoryCoresVal: document.getElementById('armory-cores-val'),
      armoryEquippedSlots: document.getElementById('armory-equipped-slots'),
      armoryStatsSummary: document.getElementById('armory-stats-summary'),
      armoryStashList: document.getElementById('armory-stash-list'),
      stashCount: document.getElementById('stash-count'),
      filterTabs: document.getElementById('armory-filter-tabs'),
      armoryLockNotice: document.getElementById('armory-lock-notice'),
      armoryLoadoutSlots: document.getElementById('armory-loadout-slots'),
      armoryLoadoutCount: document.getElementById('armory-loadout-count'),
      bulkSellBar: document.getElementById('armory-bulk-sell'),
      btnCloseArmory: document.getElementById('btn-close-armory'),

      // Rift Deployment Modal
      riftModal: document.getElementById('rift-modal'),
      btnCloseRift: document.getElementById('btn-close-rift'),
      riftHighestDepth: document.getElementById('rift-highest-depth'),
      riftDepthVal: document.getElementById('rift-depth-val'),
      riftDepthBiome: document.getElementById('rift-depth-biome'),
      riftDepthSlider: document.getElementById('rift-depth-slider'),
      btnRiftDepthDown: document.getElementById('btn-rift-depth-down'),
      btnRiftDepthUp: document.getElementById('btn-rift-depth-up'),
      riftCheckpoints: document.getElementById('rift-checkpoints'),
      riftTierGrid: document.getElementById('rift-tier-grid'),
      riftSquadNote: document.getElementById('rift-squad-note'),
      btnRiftLaunch: document.getElementById('btn-rift-launch'),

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

      // Phase 5 Squad Co-op Modal & HUD Elements
      coopModal: document.getElementById('coop-modal'),
      coopModalStatusPill: document.getElementById('coop-modal-status-pill'),
      coopCallsignInput: document.getElementById('coop-callsign-input'),
      btnCoopHost: document.getElementById('btn-coop-host'),
      coopActiveRoomBox: document.getElementById('coop-active-room-box'),
      coopRoomCodeVal: document.getElementById('coop-room-code-val'),
      btnCoopCopyLink: document.getElementById('btn-coop-copy-link'),
      btnCoopLeave: document.getElementById('btn-coop-leave'),
      btnCoopLaunch: document.getElementById('btn-coop-launch'),
      coopJoinCodeInput: document.getElementById('coop-join-code-input'),
      btnCoopJoin: document.getElementById('btn-coop-join'),
      coopRosterCount: document.getElementById('coop-roster-count'),
      coopRosterList: document.getElementById('coop-roster-list'),
      btnCloseCoop: document.getElementById('btn-close-coop'),

      btnHudCoop: document.getElementById('btn-hud-coop'),
      hudCoopDot: document.getElementById('hud-coop-dot'),
      hudCoopLabel: document.getElementById('hud-coop-label'),
      btnHudCopyInvite: document.getElementById('btn-hud-copy-invite'),
      squadRosterHud: document.getElementById('hud-squad-roster'),
      reviveBanner: document.getElementById('hud-revive-banner'),
      reviveLabel: document.getElementById('hud-revive-label'),
      reviveFill: document.getElementById('hud-revive-fill'),
      draftWaitBanner: document.getElementById('hud-draft-wait-banner'),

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
      weaponSlots: document.getElementById('hud-weapon-slots'),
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
        const isLastEnemyInRoom = this.enemies.getAliveCount() === 0;
        this.loot.spawnDropsForKill({
          ...killInfo,
          dropMultiplier,
          forceGuaranteedGear: isLastEnemyInRoom && this.loot.gearDropsThisRoom === 0,
        });
        if (!this.network || !this.network.isClient()) {
          this._checkRoomClear();
        }
      },
      (bossMessage) => {
        this.showToast(bossMessage, 3.0);
      }
    );

    // Destructible Hazard Canister AoE detonation & Co-op sync hooks
    this.world.onHazardCanisterDetonated = (payload) => {
      this.combat.executeHazardCanisterBlast(payload);
      if (!this.network || !this.network.isClient()) {
        this.enemies.harvestDeadEnemies();
        this._checkRoomClear();
      }
    };
    this.combat.onCanisterDetonatedLocal = (canisterId) => {
      if (this.network && this.network.isActiveSession()) {
        this.network.notifyCanisterDetonated(canisterId);
      }
    };

    // Phase 5 PeerJS WebRTC Co-op Manager
    this.network = new NetworkManager({
      world: this.world,
      combat: this.combat,
      enemies: this.enemies,
      audio: this.audio,
    });
    this._bindNetworkCallbacks();

    // Persistent player settings (applied before the first room loads so LOW quality never recompiles mid-run)
    this.settings = new SettingsManager();
    this._applySettings(this.settings.get(), null);
    this.settings.onChange((values, changed) => this._applySettings(values, changed));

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
    this.activeModal = null; // 'ARMORY' | 'AUGMENT' | 'DRAFT' | 'SUMMARY' | 'COOP' | 'SETTINGS' | 'RIFT' | null
    this.runDifficulty = 'STANDARD';
    this.riftSelection = this.gear.getLastLaunch();
    this._bulkSellArmed = null;
    this._weaponSlotsKey = '';
    this.mainMenuOpen = false;
    this._titleOrbitTime = 0;
    this._menuConfirmArmed = false;
    this.stashFilter = 'ALL';
    this.activeInteractable = null;
    this._lastRenderedLootId = null;
    this._toastTimer = 0;
    this._lastTime = performance.now();

    this.blessings.onChange(() => {
      this._renderActiveBlessingsHud();
    });

    // Boot into the Main Menu over the live Nexus Hub scene (?depth=N & ?forge=1 QA params skip the menu)
    const params = new URLSearchParams(window.location.search);
    const urlRoom = sanitizeRoomCode(params.get('room') || '');
    const urlDepth = parseInt(params.get('depth') || '0', 10);

    if (Number.isFinite(urlDepth) && urlDepth >= 1 && !urlRoom) {
      this._setRunDifficulty((params.get('difficulty') || 'STANDARD').toUpperCase());
      this.startOrAdvanceDungeon(urlDepth, true);
      if (params.get('forge') === '1') {
        this.enemies.clearAll();
        this._checkRoomClear();
        const forge = this.world.interactables.find((i) => i.id === 'CYBER_FORGE_PEDESTAL');
        if (forge) {
          const mezY = (this.world.finalRoom ? this.world.finalRoom.y : 0) + 2.45;
          this.combat.resetSpawn(forge.position.x, mezY, forge.position.z + 1.8, 0);
        }
      }
    } else {
      this.mainMenuOpen = true;
      this.enterHub(false);
    }

    this.gear.onChange(() => {
      this._refreshCurrencyHud();
      if (this.activeModal === 'ARMORY') this.renderArmoryModal();
      if (this.activeModal === 'AUGMENT') this.renderAugmentModal();
      this._lastRenderedLootId = null; // Force comparison card refresh if weapon changed
    });

    if (this.ui.coopCallsignInput) {
      this.ui.coopCallsignInput.value = this.network.localName;
    }

    this._refreshCurrencyHud();
    this._renderActiveBlessingsHud();
    this._refreshCoopUi();
    this._bindEvents();

    if (this.mainMenuOpen) {
      this.openMainMenu();
    } else {
      this.ui.mainMenu.classList.remove('visible');
      document.body.classList.remove('on-title');
      this._showPauseMenu('CLICK TO PLAY');
    }

    // ?room=XXXX invite link: open the Join panel with the code filled in
    if (urlRoom.length === 4) {
      if (this.ui.coopJoinCodeInput) this.ui.coopJoinCodeInput.value = urlRoom;
      this.ui.menuJoinCode.value = urlRoom;
      this._showMenuPanel('JOIN');
      this._setMenuStatus(
        this.ui.menuJoinStatus,
        `Invite code ${urlRoom} filled in. Press CONNECT.`,
        'ok'
      );
    }

    this._updateHud();

    requestAnimationFrame((now) => this._loop(now));
  }

  _bindNetworkCallbacks() {
    this.network.onStatusChange = () => {
      this._refreshCoopUi();
    };

    this.network.onBannerMessage = (msg) => {
      this.showToast(msg, 3.0);
    };

    this.network.onRemoteLaunchRun = (roomDesc) => {
      if (!roomDesc) return;
      const isNewRun = Boolean(roomDesc.isNewRun) || this.currentDepth === 0;
      if (this.activeModal && this.activeModal !== 'SUMMARY') {
        this.closeModal(false);
      }
      const wasOnMenu = this.mainMenuOpen;
      if (wasOnMenu) this.closeMainMenu();
      this.startOrAdvanceDungeon(roomDesc.depth || 1, isNewRun, roomDesc);
      if (wasOnMenu && !this.isPointerLocked) {
        this._showPauseMenu('YOUR SQUAD LAUNCHED A DELVE — CLICK TO PLAY');
      }
    };

    this.network.onRemoteReturnHub = (summaryOutcome) => {
      if (
        summaryOutcome === 'EXTRACTED' &&
        (this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT)
      ) {
        this.finishDungeonRun('SAFE EXTRACTION COMPLETE');
        return;
      }
      if (this.activeModal === 'SUMMARY' && this.network && this.network.isClient()) {
        return;
      }
      if (this.activeModal && this.activeModal !== 'COOP') {
        this.activeModal = null;
        this._hideAllModals();
      }
      this.enterHub(true);
    };

    this.network.onRemoteRoomClear = (depth) => {
      if (this.roomCleared) return;
      this.roomCleared = true;
      this._currentRoomDraftChoices = rollBlessingChoices(3);
      this.world.spawnRoomClearPortals(depth || this.currentDepth || 1);
      this.audio.playHit(true);
      this.showToast(
        'SECTOR CLEARED // APPROACH FINAL CHAMBER CYBER-FORGE TO DRAFT BLESSING!',
        3.5
      );
    };

    this.network.onRemoteOverclock = (byName) => {
      if (this.world.activateOverclockPylon()) {
        this.enemies.applyOverclockModifiers();
        this.audio.playOverclock();
        this.showToast(
          `OVERCLOCK ENGAGED BY ${byName} // HOSTILES +35% SPD & DMG — 2X LOOT!`,
          3.4
        );
      }
    };

    this.network.onRemoteCanisterDetonate = (canisterId) => {
      this.world.detonateHazardCanister(canisterId, true);
    };

    this.network.onRemoteSupplyCache = (byName) => {
      const cachePos = this.world.claimSupplyCacheShrine();
      if (cachePos) {
        this.loot.spawnDropsForKill({
          position: cachePos,
          isElite: true,
          isBoss: false,
          depth: Math.max(1, this.currentDepth),
          dropMultiplier: this.world.isOverclockActive ? 2 : 1,
          forceGuaranteedGear: true,
        });
        this.audio.playHit(true);
        this.showToast(`SUPPLY CACHE BREACHED BY ${byName} // PERSONAL LOOT EJECTED!`, 2.8);
      }
    };

    this.network.onDraftSyncUpdate = (status) => {
      if (this.gameState !== GAME_STATES.COMBAT && this.gameState !== GAME_STATES.DRAFT) return;
      if (status.allReady) {
        this.world.activateExitPortalsOnly();
        if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');
        this.showToast('SQUAD BLESSINGS IMPRINTED — EXIT RIFT PORTAL UNLOCKED!', 3.2);
      } else {
        this.world.updateCyberForgeSquadWait(status.readyCount, status.totalCount);
      }
    };

    this.network.onPortalRequestFromClient = (portalId, byName) => {
      if (!this.network.isHost()) return;
      if (portalId === 'RIFT_PORTAL' && this.gameState === GAME_STATES.HUB) {
        this.audio.playInteract();
        this.showToast(`${byName} IS READY // OPEN THE RIFT PORTAL TO PICK DEPTH & DIFFICULTY`, 3.0);
      } else if (
        portalId === 'NEXT_DEPTH_PORTAL' &&
        this.gameState === GAME_STATES.COMBAT &&
        this.world.areExitPortalsActive
      ) {
        this.audio.playDash();
        this.startOrAdvanceDungeon(this.currentDepth + 1, false);
      } else if (
        portalId === 'EXTRACT_HUB_PORTAL' &&
        this.gameState === GAME_STATES.COMBAT &&
        this.world.areExitPortalsActive
      ) {
        this.audio.playHit(true);
        this.network.broadcastReturnToHub('EXTRACTED');
        this.finishDungeonRun('SAFE EXTRACTION COMPLETE');
      } else {
        this.showToast(`${byName} IS READY AT RIFT PORTAL`, 2.2);
      }
    };

    this.network.onSquadWipe = () => {
      this.combat.forceSquadWipeDefeat();
    };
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
    this.gear.setEquipLocked(false);
    this.enemies.clearAll();
    this.loot.clearGroundDrops();
    this.blessings.resetRun();
    this._currentRoomDraftChoices = null;
    this.currentDepth = 0;
    this.roomCleared = false;
    this.biomeIndex = 0;

    const biome = this.world.loadHub('NEXUS_HUB');
    this.setGameState(this.mainMenuOpen ? GAME_STATES.TITLE : GAME_STATES.HUB);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = 'NEXUS STATION // OBSERVATORY';
    this.ui.biomeSubtitle.textContent = biome.subtitle;
    this.ui.damageVignette.style.opacity = '0';
    this.ui.bossBar.classList.add('hidden');
    this.ui.overclockChip.classList.add('hidden');
    if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');
    if (this.ui.reviveBanner) this.ui.reviveBanner.classList.add('hidden');

    this.combat.syncFromGear(true);
    this.combat.restoreFullVitals();
    const spawnOffsetX = this.network ? this.network.getSpawnOffsetForSlot() : 0;
    this.combat.resetSpawn(spawnOffsetX, 0.05, 13.5, 0);
    this._refreshCurrencyHud();
    this._renderActiveBlessingsHud();
    this._refreshCoopUi();

    if (!this.isPointerLocked && !this.activeModal) {
      this._showPauseMenu('CLICK TO PLAY');
    }

    this._updateHud();
    this.world.render();

    if (announce) {
      this.showToast('DOCKED AT NEXUS STATION // VITALS RESTORED');
    }
  }

  /**
   * Applies a Rift difficulty tier to every system that reads it (enemies, loot, room descriptor).
   */
  _setRunDifficulty(tierId = 'STANDARD') {
    const tier = getDifficultyTier(tierId);
    this.runDifficulty = tier.id;
    this.world.difficultyTier = tier.id;
    this.enemies.setDifficultyTier(tier.id);
    this.loot.setDifficultyTier(tier.id);
    return tier;
  }

  /**
   * Starts a fresh dungeon run at `depth` (or advances to `depth` during an active run).
   * Uses the current run difficulty (`_setRunDifficulty`), or the one in `remoteRoomDescriptor`.
   * In Co-op: Host generates deterministic room seed & broadcasts `LAUNCH_RUN`; Clients reconstruct exact room.
   */
  startOrAdvanceDungeon(depth = 1, isNewRun = false, remoteRoomDescriptor = null) {
    this._pendingPlayerDefeat = false;
    if (remoteRoomDescriptor && remoteRoomDescriptor.difficulty) {
      this._setRunDifficulty(remoteRoomDescriptor.difficulty);
    }
    this.gear.setEquipLocked(true);
    this.gear.recordDepthReached(depth);
    this._currentRoomDraftChoices = null;
    if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');

    if (isNewRun) {
      this.blessings.resetRun();
      this.loot.resetRunInventory(depth);
      this.combat.restoreFullVitals();
    } else {
      this.loot.clearGroundDrops();
      this.combat.clearActiveEffects();
      if (this.combat.isDowned) {
        this.combat.reviveFromDowned(0.75, 1.0);
      }
      this.loot.runInventory.maxDepthReached = Math.max(
        this.loot.runInventory.maxDepthReached,
        depth
      );
    }

    this.currentDepth = depth;
    this.roomCleared = false;

    const biomeKey = remoteRoomDescriptor?.biomeKey || getBiomeKeyForDepth(depth);
    this.biomeIndex = Math.max(0, BIOME_ORDER.indexOf(biomeKey));

    const roomOptions = remoteRoomDescriptor
      ? {
          seed: remoteRoomDescriptor.seed,
          roomCount: remoteRoomDescriptor.roomCount,
          hasOverclockPylon: remoteRoomDescriptor.hasOverclockPylon,
        }
      : null;

    const biome = this.world.loadDungeonRoom(
      depth,
      biomeKey,
      remoteRoomDescriptor?.template || null,
      roomOptions
    );
    this.setGameState(GAME_STATES.COMBAT);

    const tplLabel = this.world.currentRoomTemplateLabel || 'CENTRAL CORE';
    const tier = getDifficultyTier(this.runDifficulty);
    const tierTag = `TIER ${tier.numeral} ${tier.label}`;
    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = `${biome.name}`;
    this.ui.biomeSubtitle.textContent = `DEPTH ${String(depth).padStart(2, '0')} · ${tplLabel} · ${tierTag}`;

    const spawnOffsetX = this.network ? this.network.getSpawnOffsetForSlot() : 0;
    const entry = this.world.entrySpawnPos;
    this.combat.resetSpawn(entry.x + spawnOffsetX, entry.y, entry.z, 0);

    const squadSize = this.network ? this.network.getSquadSize() : 1;

    if (this.network && this.network.isClient() && remoteRoomDescriptor) {
      this.enemies.clearAll();
      this.enemies.isClientReplica = true;
      if (remoteRoomDescriptor.enemySnapshot) {
        this.enemies.applyHostSyncSnapshot(remoteRoomDescriptor.enemySnapshot);
      }
      this._refreshCurrencyHud();
      const repCount = this.enemies.getAliveCount();
      this.showToast(
        `SQUAD DELVE // DEPTH ${depth} [${tplLabel}] ${tier.label} (${repCount || '?'} HOSTILES · ${squadSize}P)`,
        2.8
      );
      return;
    }

    this.enemies.isClientReplica = false;
    const spawnedCount = this.enemies.spawnWaveForDepth(
      depth,
      biome.accentColor,
      this.combat.position,
      biome.id,
      squadSize
    );
    this._refreshCurrencyHud();

    if (this.network && this.network.isHost()) {
      this.network.broadcastLaunchRun({ ...this.world.getRoomDescriptor(), isNewRun });
    }

    const activeBoss = this.enemies.getActiveBoss();
    if (activeBoss) {
      this.showToast(
        `WARNING: SECTOR BOSS // ${activeBoss.name} — DESTROY SHIELD PYLONS!`,
        3.6
      );
    } else {
      const shrineNote = this.world.hasOverclockPylon ? ' · OVERCLOCK PYLON' : '';
      const squadNote = squadSize > 1 ? ` · ${squadSize}P SQUAD` : '';
      const tierNote = tier.id !== 'STANDARD' ? ` · ${tier.label}` : '';
      this.showToast(
        `DEPTH ${depth} [${tplLabel}] — ${spawnedCount} HOSTILES${squadNote}${tierNote}${shrineNote}`,
        2.8
      );
    }
  }

  _checkRoomClear() {
    if (this.gameState !== GAME_STATES.COMBAT || this.roomCleared) return;
    if (this.network && this.network.isClient()) return;
    if (this.enemies.getAliveCount() === 0) {
      this.roomCleared = true;
      this._currentRoomDraftChoices = rollBlessingChoices(3);
      this.world.spawnRoomClearPortals(this.currentDepth);
      if (this.network && this.network.isHost()) {
        this.network.notifyHostRoomCleared(this.currentDepth);
      }
      this.audio.playHit(true);
      this.showToast(
        'SECTOR CLEARED // APPROACH FINAL CHAMBER CYBER-FORGE TO DRAFT BLESSING!',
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

    this._hideAllModals();
    this.ui.summaryModal.classList.remove('hidden');
    if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');
    if (this.ui.reviveBanner) this.ui.reviveBanner.classList.add('hidden');
    this._refreshCurrencyHud();
  }

  /**
   * Debug key 'B' cycles through all 5 biome themes live.
   */
  cycleBiome() {
    if (this.network && this.network.isClient()) {
      this.showToast('BIOME CYCLE LOCKED TO SQUAD HOST', 1.8);
      return;
    }
    this.audio.playInteract();
    this.biomeIndex = (this.biomeIndex + 1) % BIOME_ORDER.length;
    const biomeKey = BIOME_ORDER[this.biomeIndex];

    if (this.gameState === GAME_STATES.HUB) {
      const biome = this.world.loadHub(biomeKey);
      document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
      this.ui.biomeName.textContent = `NEXUS STATION // ${biomeKey}`;
      this.ui.biomeSubtitle.textContent = biome.subtitle;
      this._refreshCoopUi();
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
      const spawnOffsetX = this.network ? this.network.getSpawnOffsetForSlot() : 0;
      const entry = this.world.entrySpawnPos;
      this.combat.resetSpawn(entry.x + spawnOffsetX, entry.y, entry.z, 0);
      const squadSize = this.network ? this.network.getSquadSize() : 1;
      this.enemies.spawnWaveForDepth(
        depth,
        biome.accentColor,
        this.combat.position,
        biome.id,
        squadSize
      );
      if (this.network && this.network.isHost()) {
        this.network.broadcastLaunchRun(this.world.getRoomDescriptor());
      }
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
    if (this.activeModal || this.mainMenuOpen) return;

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

  _hideAllModals() {
    this.ui.armoryModal.classList.add('hidden');
    this.ui.augmentModal.classList.add('hidden');
    this.ui.blessingModal.classList.add('hidden');
    this.ui.summaryModal.classList.add('hidden');
    if (this.ui.coopModal) this.ui.coopModal.classList.add('hidden');
    this.ui.settingsModal.classList.add('hidden');
    if (this.ui.riftModal) this.ui.riftModal.classList.add('hidden');
  }

  openModal(modalType) {
    this.activeModal = modalType;
    this.combat.clearInputs();
    this.ui.overlay.classList.remove('visible');

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    this._hideAllModals();

    if (modalType === 'ARMORY') {
      this._bulkSellArmed = null;
      this.renderArmoryModal();
      this.ui.armoryModal.classList.remove('hidden');
    } else if (modalType === 'AUGMENT') {
      this.renderAugmentModal();
      this.ui.augmentModal.classList.remove('hidden');
    } else if (modalType === 'DRAFT') {
      this.setGameState(GAME_STATES.DRAFT);
      this.renderBlessingDraftModal();
      this.ui.blessingModal.classList.remove('hidden');
    } else if (modalType === 'COOP' && this.ui.coopModal) {
      this._refreshCoopUi();
      this.ui.coopModal.classList.remove('hidden');
    } else if (modalType === 'SETTINGS') {
      this._renderSettingsModal();
      this.ui.settingsModal.classList.remove('hidden');
    } else if (modalType === 'RIFT') {
      this.riftSelection = this.gear.getLastLaunch();
      this.renderRiftModal();
      this.ui.riftModal.classList.remove('hidden');
    }

    this.audio.playInteract();
  }

  closeModal(reLockPointer = true) {
    if (!this.activeModal) return;
    const wasSummary = this.activeModal === 'SUMMARY';
    const wasDraft = this.activeModal === 'DRAFT';
    const wasSettings = this.activeModal === 'SETTINGS';
    this.activeModal = null;

    this._hideAllModals();

    // Settings goes back to wherever it was opened from (Main Menu or Pause Menu), never re-locks
    if (wasSettings) {
      this.audio.playInteract();
      if (!this.mainMenuOpen) this._showPauseMenu();
      return;
    }

    if (wasSummary) {
      if (this.network && this.network.isHost()) {
        this.network.broadcastReturnToHub(null);
      }
      this.enterHub(true);
    } else if (wasDraft && this.gameState === GAME_STATES.DRAFT) {
      this.setGameState(GAME_STATES.COMBAT);
    } else {
      this.audio.playInteract();
    }

    if (reLockPointer) {
      this.requestPlay();
      setTimeout(() => {
        if (!this.isPointerLocked && !this.activeModal) this._showPauseMenu();
      }, 80);
    } else {
      this._showPauseMenu();
    }
  }

  // ==========================================================================
  // Main Menu (GAME_STATES.TITLE), Pause Menu & Settings
  // ==========================================================================

  openMainMenu() {
    this.mainMenuOpen = true;
    this._menuConfirmArmed = false;
    this.combat.clearInputs();
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.overlay.classList.remove('visible');
    this.ui.mainMenu.classList.add('visible');
    document.body.classList.add('on-title');
    if (this.combat.weaponAnchor) this.combat.weaponAnchor.visible = false;
    if (this.gameState === GAME_STATES.HUB) this.setGameState(GAME_STATES.TITLE);
    this.ui.menuHostCallsign.value = this.network.localName;
    this.ui.menuJoinCallsign.value = this.network.localName;
    this._showMenuPanel(null);
    this._refreshMenuCoopUi();
  }

  closeMainMenu() {
    if (!this.mainMenuOpen) return;
    this.mainMenuOpen = false;
    this.ui.mainMenu.classList.remove('visible');
    document.body.classList.remove('on-title');
    if (this.combat.weaponAnchor) this.combat.weaponAnchor.visible = true;
    if (this.gameState === GAME_STATES.TITLE) this.setGameState(GAME_STATES.HUB);
    this._refreshCoopUi();
  }

  /**
   * Leaves the Main Menu into Nexus Station and grabs PointerLock (needs a fresh click, so this
   * always runs straight from a button press).
   */
  enterNexusFromMenu() {
    this.audio.ensureContext();
    this.closeMainMenu();
    if (this.gameState === GAME_STATES.HUB) {
      const spawnOffsetX = this.network.getSpawnOffsetForSlot();
      this.combat.resetSpawn(spawnOffsetX, 0.05, 13.5, 0);
    }
    this.audio.playDash();
    this.requestPlay();
    setTimeout(() => {
      if (!this.isPointerLocked && !this.activeModal && !this.mainMenuOpen) {
        this._showPauseMenu('CLICK TO PLAY');
      }
    }, 150);
  }

  /**
   * Abandons the current run (loot collected so far is banked), leaves any co-op session
   * and goes back to the Main Menu. Asks for a second click when something would be lost.
   */
  returnToMainMenu() {
    const inRun =
      this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT;
    const inSquad = this.network.isActiveSession();
    if ((inRun || inSquad) && !this._menuConfirmArmed) {
      this._menuConfirmArmed = true;
      this.ui.btnPauseMenu.classList.add('confirm');
      this.ui.btnPauseMenu.textContent = inRun
        ? 'END RUN? CLICK AGAIN (LOOT IS KEPT)'
        : 'LEAVE SQUAD? CLICK AGAIN';
      this.audio.playInteract();
      return;
    }
    this._resetPauseConfirm();
    if (inSquad) this.network.leaveSession();
    if (inRun) {
      this.combat.clearActiveEffects();
      this.loot.bankAndFinalizeRun('RUN ENDED FROM MENU');
      this._refreshCurrencyHud();
    }
    if (this.activeModal) {
      this.activeModal = null;
      this._hideAllModals();
    }
    this.mainMenuOpen = true;
    this.enterHub(false);
    this.openMainMenu();
    this.audio.playInteract();
  }

  _resetPauseConfirm() {
    this._menuConfirmArmed = false;
    this.ui.btnPauseMenu.classList.remove('confirm');
    this.ui.btnPauseMenu.textContent = 'RETURN TO MAIN MENU';
  }

  _showPauseMenu(statusText = null) {
    if (this.mainMenuOpen) return;
    this._resetPauseConfirm();
    const liveSquad = this.network.isActiveSession() && this.network.getSquadSize() >= 2;
    this.ui.pauseTitle.textContent = liveSquad ? 'MENU' : 'PAUSED';
    this.ui.overlayStatus.textContent =
      statusText ||
      (liveSquad ? 'YOUR SQUAD IS STILL PLAYING — CLICK TO RESUME' : 'CLICK TO RESUME');
    this.ui.overlay.classList.add('visible');
  }

  /**
   * Shows one Main Menu sub-panel: 'HOST' | 'JOIN' | 'CONTROLS' | null (none).
   */
  _showMenuPanel(which) {
    this._menuPanel = which;
    this.ui.menuHostPanel.classList.toggle('is-collapsed', which !== 'HOST');
    this.ui.menuJoinPanel.classList.toggle('is-collapsed', which !== 'JOIN');
    this.ui.menuControlsPanel.classList.toggle('is-collapsed', which !== 'CONTROLS');
    this.ui.btnMenuHost.classList.toggle('active', which === 'HOST');
    this.ui.btnMenuJoin.classList.toggle('active', which === 'JOIN');
    this.ui.btnMenuControls.classList.toggle('active', which === 'CONTROLS');
    this.ui.btnMenuHost.setAttribute('aria-expanded', String(which === 'HOST'));
    this.ui.btnMenuJoin.setAttribute('aria-expanded', String(which === 'JOIN'));
    this.ui.btnMenuControls.setAttribute('aria-expanded', String(which === 'CONTROLS'));
    this._refreshMenuCoopUi();
  }

  _setMenuStatus(el, text, kind = '') {
    el.textContent = text;
    el.classList.remove('ok', 'error', 'busy');
    if (kind) el.classList.add(kind);
  }

  async _menuHost() {
    this._showMenuPanel('HOST');
    if (this.network.isHost() || this.network.status === 'CONNECTING') return;
    this._setMenuStatus(this.ui.menuHostStatus, 'Creating room...', 'busy');
    const res = await this.network.hostSession(this.ui.menuHostCallsign.value);
    this.ui.menuHostCallsign.value = this.network.localName;
    if (res.ok) {
      this.audio.playHit(true);
      this._setMenuStatus(
        this.ui.menuHostStatus,
        'Room ready. Share the code, then enter Nexus Station.',
        'ok'
      );
    } else {
      this._setMenuStatus(
        this.ui.menuHostStatus,
        `${res.reason || 'Could not create room'}. Press HOST MULTIPLAYER to retry.`,
        'error'
      );
    }
    this._refreshMenuCoopUi();
  }

  async _menuJoin() {
    const code = sanitizeRoomCode(this.ui.menuJoinCode.value);
    this.ui.menuJoinCode.value = code;
    if (code.length !== 4) {
      this._setMenuStatus(this.ui.menuJoinStatus, 'Room codes are 4 characters.', 'error');
      return;
    }
    if (this.network.status === 'CONNECTING') return;
    this._setMenuStatus(this.ui.menuJoinStatus, `Connecting to ${code}...`, 'busy');
    this.ui.btnMenuConnect.disabled = true;
    const res = await this.network.joinSession(code, this.ui.menuJoinCallsign.value);
    this.ui.btnMenuConnect.disabled = false;
    this.ui.menuJoinCallsign.value = this.network.localName;
    if (res.ok) {
      this.audio.playHit(true);
      this._setMenuStatus(
        this.ui.menuJoinStatus,
        `Connected to room ${res.roomCode || code}. Enter when ready.`,
        'ok'
      );
    } else {
      this._setMenuStatus(
        this.ui.menuJoinStatus,
        `${res.reason || 'Could not connect'}. Check the code and try again.`,
        'error'
      );
    }
    this._refreshMenuCoopUi();
  }

  async _copyText(text, okToast) {
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (_) {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {
        copied = false;
      }
    }
    this.audio.playInteract();
    return copied;
  }

  _refreshMenuCoopUi() {
    if (!this.ui.mainMenu || !this.network) return;
    const isHost = this.network.isHost();
    const isClient = this.network.isClient();
    const code = this.network.roomCode;
    const squad = this.network.getSquadSize();

    this.ui.menuHostRoom.classList.toggle('is-collapsed', !(isHost && code));
    this.ui.menuHostCode.textContent = code || '----';
    this.ui.btnMenuHostEnter.disabled = !isHost;
    this.ui.btnMenuHostEnter.textContent = isHost
      ? `ENTER NEXUS STATION (${squad}/4)`
      : 'ENTER NEXUS STATION';
    this.ui.btnMenuJoinEnter.classList.toggle('is-collapsed', !isClient);
    this.ui.btnMenuConnect.disabled = this.network.status === 'CONNECTING';

    if (this._menuPanel === 'HOST' && !isHost && this.network.status !== 'CONNECTING') {
      if (this.ui.menuHostStatus.classList.contains('ok')) {
        this._setMenuStatus(this.ui.menuHostStatus, 'Room closed. Press HOST MULTIPLAYER to open a new one.', 'error');
      }
    }
    if (this._menuPanel === 'JOIN' && !isClient && this.ui.menuJoinStatus.classList.contains('ok') && this.network.status !== 'CONNECTING' && this._lastMenuClientState) {
      this._setMenuStatus(this.ui.menuJoinStatus, 'Disconnected from host.', 'error');
    }
    this._lastMenuClientState = isClient;
  }

  _applySettings(values, changedKeys) {
    const all = !changedKeys;
    const has = (k) => all || changedKeys.includes(k);
    if (has('mouseSensitivity')) this.combat.setMouseSensitivity(values.mouseSensitivity);
    if (has('fov')) this.combat.setBaseFov(values.fov);
    if (has('masterVolume')) this.audio.setMasterVolume(values.masterVolume);
    if (has('graphicsQuality')) this.world.setGraphicsQuality(values.graphicsQuality);
    if (this.activeModal === 'SETTINGS') this._renderSettingsModal();
  }

  _renderSettingsModal() {
    const v = this.settings.get();
    this.ui.setSensitivity.value = String(v.mouseSensitivity);
    this.ui.setSensitivityVal.textContent = v.mouseSensitivity.toFixed(2);
    this.ui.setFov.value = String(v.fov);
    this.ui.setFovVal.textContent = `${v.fov}°`;
    const volPct = Math.round(v.masterVolume * 100);
    this.ui.setVolume.value = String(volPct);
    this.ui.setVolumeVal.textContent = `${volPct}%`;
    for (const btn of this.ui.qualityButtons) {
      const on = btn.dataset.quality === v.graphicsQuality;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    }
    this.ui.setQualityHint.textContent =
      v.graphicsQuality === 'HIGH' ? 'GTAO + Bloom + shadows' : 'Faster';
  }

  _bindMenuEvents() {
    const syncCallsign = (input) => {
      input.value = this.network.setLocalCallsign(input.value);
      this.ui.menuHostCallsign.value = input.value;
      this.ui.menuJoinCallsign.value = input.value;
      if (this.ui.coopCallsignInput) this.ui.coopCallsignInput.value = input.value;
    };
    this.ui.menuHostCallsign.addEventListener('change', () => syncCallsign(this.ui.menuHostCallsign));
    this.ui.menuJoinCallsign.addEventListener('change', () => syncCallsign(this.ui.menuJoinCallsign));

    this.ui.btnMenuSolo.addEventListener('click', () => {
      if (this.network.isActiveSession()) this.network.leaveSession(true);
      this.enterNexusFromMenu();
    });
    this.ui.btnMenuHost.addEventListener('click', () => {
      this.audio.ensureContext();
      this.audio.playInteract();
      this._menuHost();
    });
    this.ui.btnMenuJoin.addEventListener('click', () => {
      this.audio.ensureContext();
      this.audio.playInteract();
      this._showMenuPanel(this._menuPanel === 'JOIN' ? null : 'JOIN');
      if (this._menuPanel === 'JOIN') this.ui.menuJoinCode.focus();
    });
    this.ui.btnMenuControls.addEventListener('click', () => {
      this.audio.ensureContext();
      this.audio.playInteract();
      this._showMenuPanel(this._menuPanel === 'CONTROLS' ? null : 'CONTROLS');
    });
    this.ui.btnMenuSettings.addEventListener('click', () => {
      this.audio.ensureContext();
      this.openModal('SETTINGS');
    });

    this.ui.btnMenuCopyCode.addEventListener('click', async () => {
      if (!this.network.roomCode) return;
      const ok = await this._copyText(this.network.roomCode);
      this._setMenuStatus(
        this.ui.menuHostStatus,
        ok ? `Code ${this.network.roomCode} copied.` : `Code: ${this.network.roomCode}`,
        'ok'
      );
    });
    this.ui.btnMenuCopyLink.addEventListener('click', async () => {
      const url = this.network.getInviteUrl();
      if (!url) return;
      const ok = await this._copyText(url);
      this._setMenuStatus(
        this.ui.menuHostStatus,
        ok ? 'Invite link copied.' : `Invite link: ${url}`,
        'ok'
      );
    });
    this.ui.btnMenuHostEnter.addEventListener('click', () => this.enterNexusFromMenu());
    this.ui.btnMenuHostCancel.addEventListener('click', () => {
      if (this.network.isHost()) this.network.leaveSession();
      this._setMenuStatus(this.ui.menuHostStatus, '', '');
      this._showMenuPanel(null);
    });

    this.ui.menuJoinCode.addEventListener('input', () => {
      const pos = this.ui.menuJoinCode.selectionStart;
      this.ui.menuJoinCode.value = this.ui.menuJoinCode.value.toUpperCase();
      this.ui.menuJoinCode.setSelectionRange(pos, pos);
    });
    this.ui.menuJoinCode.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        this._menuJoin();
      }
    });
    this.ui.btnMenuConnect.addEventListener('click', () => this._menuJoin());
    this.ui.btnMenuJoinEnter.addEventListener('click', () => this.enterNexusFromMenu());
    this.ui.btnMenuJoinCancel.addEventListener('click', () => {
      if (this.network.isClient()) this.network.leaveSession();
      this._setMenuStatus(this.ui.menuJoinStatus, 'Enter the 4-character code from your host.', '');
      this._showMenuPanel(null);
    });

    // Pause menu
    this.ui.btnPauseResume.addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestPlay();
      setTimeout(() => {
        if (!this.isPointerLocked && !this.activeModal && !this.mainMenuOpen) {
          this._showPauseMenu('BROWSER BLOCKED THE MOUSE LOCK — CLICK RESUME AGAIN');
        }
      }, 250);
    });
    this.ui.btnPauseSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openModal('SETTINGS');
    });
    this.ui.btnPauseMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      this.returnToMainMenu();
    });

    // Settings modal
    this.ui.btnCloseSettings.addEventListener('click', () => this.closeModal(false));
    this.ui.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.ui.settingsModal) this.closeModal(false);
    });
    this.ui.setSensitivity.addEventListener('input', () => {
      this.settings.update({ mouseSensitivity: parseFloat(this.ui.setSensitivity.value) });
    });
    this.ui.setFov.addEventListener('input', () => {
      this.settings.update({ fov: parseInt(this.ui.setFov.value, 10) });
    });
    this.ui.setVolume.addEventListener('input', () => {
      this.settings.update({ masterVolume: parseInt(this.ui.setVolume.value, 10) / 100 });
    });
    this.ui.setVolume.addEventListener('change', () => {
      this.audio.ensureContext();
      this.audio.playInteract();
    });
    for (const btn of this.ui.qualityButtons) {
      btn.addEventListener('click', () => {
        this.settings.update({ graphicsQuality: btn.dataset.quality });
        this.audio.playInteract();
      });
    }
    this.ui.btnSettingsReset.addEventListener('click', () => {
      this.settings.reset();
      this.audio.playInteract();
    });
  }

  /**
   * Refreshes the Squad Co-op Modal, top-right HUD Status Pill, and Hub Terminal sign.
   */
  _refreshCoopUi() {
    if (!this.network) return;
    this._refreshMenuCoopUi();
    const active = this.network.isActiveSession();
    const squadSize = this.network.getSquadSize();
    const code = this.network.roomCode;

    if (this.ui.hudCoopDot) {
      this.ui.hudCoopDot.classList.toggle('online', active);
      this.ui.hudCoopDot.classList.toggle(
        'connecting',
        this.network.status === 'CONNECTING'
      );
    }
    if (this.ui.hudCoopLabel) {
      this.ui.hudCoopLabel.textContent = active
        ? `ROOM ${code} · ${squadSize}/4 [C]`
        : 'CO-OP [C]';
    }
    if (this.ui.btnHudCopyInvite) {
      this.ui.btnHudCopyInvite.classList.toggle('hidden', !active || !code);
    }

    if (this.ui.coopModalStatusPill) {
      this.ui.coopModalStatusPill.textContent = this.network.statusMessage || 'SOLO // OFFLINE';
    }
    if (this.ui.coopActiveRoomBox) {
      this.ui.coopActiveRoomBox.classList.toggle('hidden', !active);
    }
    if (this.ui.btnCoopHost) {
      this.ui.btnCoopHost.disabled = this.network.status === 'CONNECTING';
      this.ui.btnCoopHost.textContent =
        this.network.status === 'CONNECTING' && !active
          ? 'ALLOCATING ROOM...'
          : active && this.network.isHost()
          ? `HOSTING ROOM ${code}`
          : 'HOST NEW 2–4P ROOM';
    }
    if (this.ui.btnCoopJoin) {
      this.ui.btnCoopJoin.disabled = this.network.status === 'CONNECTING';
    }
    if (this.ui.coopRoomCodeVal) {
      this.ui.coopRoomCodeVal.textContent = code || '----';
    }
    if (this.ui.btnCoopCopyLink) {
      this.ui.btnCoopCopyLink.textContent = code
        ? `COPY INVITE LINK (?room=${code})`
        : 'COPY INVITE LINK';
    }
    if (this.ui.btnCoopLaunch) {
      const inHub = active && this.gameState === GAME_STATES.HUB;
      this.ui.btnCoopLaunch.classList.toggle('hidden', !inHub);
      if (this.network.isHost()) {
        this.ui.btnCoopLaunch.textContent = `LAUNCH SQUAD DELVE // DEPTH 01 (${squadSize}P)`;
      } else {
        this.ui.btnCoopLaunch.textContent = `ENTER NEXUS STATION // PLAY (${squadSize}P SQUAD)`;
      }
    }

    const roster = active
      ? this.network.getSquadList()
      : [
          {
            peerId: 'LOCAL',
            name: this.network.localName,
            isHost: true,
            accentColor: '#00f2ff',
            hp: Math.round(this.combat.hp),
            maxHp: Math.round(this.combat.stats.maxHp),
          },
        ];

    if (this.ui.coopRosterCount) {
      this.ui.coopRosterCount.textContent = String(roster.length);
    }
    if (this.ui.coopRosterList) {
      this.ui.coopRosterList.innerHTML = roster
        .map((m) => {
          const isMe = m.peerId === this.network.localPeerId || m.peerId === 'LOCAL';
          const roleTag = active
            ? `${m.isHost ? 'SQUAD HOST' : 'BREACHER'}${isMe ? ' · YOU' : ''}`
            : 'SOLO BREACHER · OFFLINE';
          return `
            <div class="coop-roster-member" style="--member-accent:${m.accentColor || '#00f2ff'}">
              <strong style="color:${m.accentColor || '#00f2ff'}">${m.name}</strong>
              <span class="coop-member-role">${roleTag}</span>
            </div>
          `;
        })
        .join('');
    }
  }

  async copyCoopInviteLink() {
    if (!this.network || !this.network.roomCode) return;
    const url = this.network.getInviteUrl();
    if (!url) return;

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch (_) {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        copied = true;
      } catch (_) {
        copied = false;
      }
    }

    this.audio.playInteract();
    this.showToast(
      copied
        ? `INVITE LINK COPIED // ?room=${this.network.roomCode}`
        : `INVITE URL: ${url}`,
      3.0
    );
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
   * Imprints the chosen Blessing card, powers down the local Cyber-Forge Anvil,
   * synchronizes Squad Draft readiness (`Waiting for Squad (X/Y Ready)...`),
   * and smoothly re-locks PointerLock!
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

    this.audio.playBlessingPick();

    this.activeModal = null;
    this.ui.blessingModal.classList.add('hidden');
    this.setGameState(GAME_STATES.COMBAT);

    const isMultiSquad =
      this.network && this.network.isActiveSession() && this.network.getSquadSize() > 1;

    if (isMultiSquad) {
      const draftStatus = this.network.notifyLocalDraftCompleted();
      this.world.claimLocalCyberForge(draftStatus.readyCount, draftStatus.totalCount);
      if (draftStatus.allReady) {
        if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');
        if (applied) {
          this.showToast(
            `BLESSING IMPRINTED // ${applied.name.toUpperCase()} (LVL ${applied.stacks}) — EXIT RIFT ACTIVE!`,
            3.4
          );
        }
      } else {
        if (applied) {
          this.showToast(
            `IMPRINTED ${applied.name.toUpperCase()} — WAITING FOR SQUAD (${draftStatus.readyCount}/${draftStatus.totalCount} READY)...`,
            3.2
          );
        }
      }
    } else {
      this.world.powerDownCyberForgeAndActivatePortals();
      if (applied) {
        this.showToast(
          `BLESSING IMPRINTED // ${applied.name.toUpperCase()} (LVL ${applied.stacks}) — EXIT RIFT ACTIVE!`,
          3.4
        );
      }
    }

    // Re-lock PointerLock smoothly on card selection
    this.requestPlay();
    setTimeout(() => {
      if (!this.isPointerLocked && !this.activeModal) this._showPauseMenu();
    }, 90);
    void fromClick;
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
    const isEquipped = this.gear.isItemEquipped(item);
    const loadout = this.gear.profile.loadout;
    const loadoutIdx = item.slot === 'weapon' ? loadout.indexOf(item.id) : -1;
    const upgradeCost = this.gear.getUpgradeCost(item);
    const salvageVal = this.gear.getSalvageValue(item);
    const canAffordUpgrade = this.gear.profile.scrap >= upgradeCost;

    const card = document.createElement('div');
    card.className = `gear-card${isEquipped ? ' equipped-highlight' : ''}${item.isLocked ? ' is-locked' : ''}`;
    card.style.borderLeft = `3px solid ${item.rarityColor}`;

    const statsHtml = this._formatItemPrimaryStats(item)
      .map((s) => `<span>${s}</span>`)
      .join('');

    const affixesHtml = (item.affixes || [])
      .map((af) => `<li>◈ ${af.text}</li>`)
      .join('');

    const equipTag =
      loadoutIdx >= 0
        ? ` // SLOT ${loadoutIdx + 1}${this.gear.profile.equipped.weapon === item.id ? ' ACTIVE' : ''}`
        : isEquipped
        ? ' // EQUIPPED'
        : '';

    card.innerHTML = `
      <div class="gear-card-top">
        <span class="gear-slot-tag">${item.slot}${equipTag}</span>
        <span class="gear-card-top-right">
          <span class="gear-rarity-tag" style="color:${item.rarityColor}">
            ${item.rarity} · LVL ${item.level}
          </span>
          <button type="button" class="gear-lock-btn${item.isLocked ? ' locked' : ''}"
            aria-pressed="${item.isLocked ? 'true' : 'false'}"
            title="${item.isLocked ? 'Locked: cannot be sold. Click to unlock.' : 'Lock to protect from selling'}"
            aria-label="${item.isLocked ? 'Unlock item' : 'Lock item'}">${item.isLocked ? '🔒' : '🔓'}</button>
        </span>
      </div>
      <div class="gear-item-title">${item.name}</div>
      <div class="gear-base-stats">${statsHtml}</div>
      <ul class="gear-affix-list">${affixesHtml}</ul>
      <div class="gear-actions"></div>
    `;

    card.querySelector('.gear-lock-btn').addEventListener('click', () => {
      const nowLocked = this.gear.toggleItemLock(item.id);
      this.audio.playInteract();
      this.showToast(nowLocked ? `LOCKED // ${item.name}` : `UNLOCKED // ${item.name}`, 1.6);
    });

    const actionsEl = card.querySelector('.gear-actions');

    if (!isEquipped) {
      const full = loadout.length >= MAX_WEAPON_LOADOUT;
      const activeSlot = Math.max(0, loadout.indexOf(this.gear.profile.equipped.weapon)) + 1;
      const equipBtn = document.createElement('button');
      equipBtn.type = 'button';
      equipBtn.className = 'cyber-action-btn';
      equipBtn.textContent =
        item.slot !== 'weapon'
          ? 'EQUIP'
          : full
          ? `EQUIP (REPLACES SLOT ${activeSlot})`
          : 'ADD TO LOADOUT';
      equipBtn.addEventListener('click', () => this._tryEquipFromArmory(item));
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
      slvBtn.disabled = Boolean(item.isLocked);
      slvBtn.textContent = item.isLocked ? 'LOCKED' : `SELL (+${salvageVal})`;
      slvBtn.addEventListener('click', () => {
        const res = this.gear.salvageItem(item.id);
        if (res.ok) {
          this.audio.playInteract();
          this.showToast(`SOLD FOR +${res.scrapGain} SCRAP`);
        } else {
          this.showToast(res.reason.toUpperCase(), 1.8);
        }
      });
      actionsEl.appendChild(slvBtn);
    }

    return card;
  }

  _tryEquipFromArmory(item) {
    if (this.gear.isEquipLocked()) {
      this.audio.playInteract();
      this.showToast(`${this.gear.getEquipLockReason().toUpperCase()}`, 2.6);
      return;
    }
    const prevActive = this.gear.getEquippedItem('weapon');
    const wasFull = this.gear.profile.loadout.length >= MAX_WEAPON_LOADOUT;
    if (!this.gear.equipItem(item.id)) return;
    this.audio.playInteract();
    if (item.slot === 'weapon' && wasFull && prevActive) {
      this.showToast(`EQUIPPED ${item.name} // REPLACED ${prevActive.name}`, 2.6);
    } else {
      this.showToast(`EQUIPPED // ${item.name}`);
    }
  }

  _collectNearestGearDrop() {
    const item = this.loot.stashNearestGearDrop();
    if (!item) return;
    const note = this.gear.isEquipLocked() ? ' // EQUIP AT NEXUS STATION' : '';
    this.showToast(`COLLECTED TO RUN STASH // [${item.rarity}] ${item.name}${note}`, 2.6);
  }

  _handleBulkSell(rarity) {
    if (!RARITIES[rarity]) return;
    const preview = this.gear.getBulkSellPreview(rarity);
    if (preview.count === 0) {
      this._bulkSellArmed = null;
      this.audio.playInteract();
      this.showToast(`NO UNLOCKED ${rarity} ITEMS TO SELL`, 1.8);
      this.renderArmoryModal();
      return;
    }
    const armed = this._bulkSellArmed;
    if (armed && armed.rarity === rarity && performance.now() < armed.until) {
      this._bulkSellArmed = null;
      const res = this.gear.bulkSellByRarity(rarity);
      if (res.ok) {
        this.audio.playHit(true);
        this.showToast(`SOLD ${res.count} ${rarity} ITEMS FOR +${res.scrapGain} SCRAP`, 2.6);
      }
      return;
    }
    this._bulkSellArmed = { rarity, until: performance.now() + 4000 };
    this.audio.playInteract();
    this.renderArmoryModal();
  }

  _renderBulkSellBar() {
    const armed =
      this._bulkSellArmed && performance.now() < this._bulkSellArmed.until ? this._bulkSellArmed : null;
    for (const btn of this.ui.bulkSellBar.querySelectorAll('[data-rarity]')) {
      const rarity = btn.dataset.rarity;
      const preview = this.gear.getBulkSellPreview(rarity);
      const isArmed = armed && armed.rarity === rarity;
      btn.classList.toggle('confirm', Boolean(isArmed));
      btn.disabled = preview.count === 0;
      btn.textContent = isArmed
        ? `CONFIRM: SELL ${preview.count} (+${preview.scrap})`
        : `SELL ALL ${rarity} (${preview.count})`;
    }
  }

  _renderLoadoutSlots() {
    const weapons = this.gear.getEquippedWeaponsList();
    const activeId = this.gear.profile.equipped.weapon;
    const locked = this.gear.isEquipLocked();
    this.ui.armoryLoadoutCount.textContent = String(weapons.length);
    this.ui.armoryLoadoutSlots.innerHTML = '';

    for (let i = 0; i < MAX_WEAPON_LOADOUT; i++) {
      const item = weapons[i];
      const slotEl = document.createElement('div');
      if (!item) {
        slotEl.className = 'loadout-slot empty';
        slotEl.innerHTML = `<span class="loadout-slot-key">${i + 1}</span><span class="loadout-slot-empty">EMPTY // ADD A WEAPON FROM THE STASH</span>`;
        this.ui.armoryLoadoutSlots.appendChild(slotEl);
        continue;
      }
      const isActive = item.id === activeId;
      slotEl.className = `loadout-slot${isActive ? ' active' : ''}`;
      slotEl.style.borderLeftColor = item.rarityColor;
      slotEl.innerHTML = `
        <span class="loadout-slot-key">${i + 1}</span>
        <span class="loadout-slot-info">
          <span class="loadout-slot-name">${item.name}${item.isLocked ? ' 🔒' : ''}</span>
          <span class="loadout-slot-meta" style="color:${item.rarityColor}">${item.rarity} · LVL ${item.level} · ${this._formatItemPrimaryStats(item).slice(0, 2).join(' · ')}</span>
        </span>
        <span class="loadout-slot-actions"></span>
      `;
      const actions = slotEl.querySelector('.loadout-slot-actions');
      if (isActive) {
        const tag = document.createElement('span');
        tag.className = 'loadout-active-tag';
        tag.textContent = 'ACTIVE';
        actions.appendChild(tag);
      } else {
        const activeBtn = document.createElement('button');
        activeBtn.type = 'button';
        activeBtn.className = 'cyber-action-btn';
        activeBtn.textContent = 'SET ACTIVE';
        activeBtn.addEventListener('click', () => {
          if (this.gear.setActiveWeapon(item.id)) this.audio.playInteract();
        });
        actions.appendChild(activeBtn);
      }
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'cyber-action-btn salvage-btn';
      removeBtn.textContent = 'REMOVE';
      removeBtn.disabled = weapons.length <= 1 || locked;
      removeBtn.addEventListener('click', () => {
        const res = this.gear.removeFromLoadout(item.id);
        if (res.ok) {
          this.audio.playInteract();
          this.showToast(`REMOVED FROM LOADOUT // ${item.name}`, 1.8);
        } else {
          this.showToast(res.reason.toUpperCase(), 1.8);
        }
      });
      actions.appendChild(removeBtn);
      this.ui.armoryLoadoutSlots.appendChild(slotEl);
    }
  }

  renderArmoryModal() {
    const { scrap, dataCores, inventory } = this.gear.profile;
    this.ui.armoryScrapVal.textContent = String(scrap);
    this.ui.armoryCoresVal.textContent = String(dataCores);
    this.ui.stashCount.textContent = String(inventory.length);
    this.ui.armoryLockNotice.classList.toggle('hidden', !this.gear.isEquipLocked());

    this._renderLoadoutSlots();

    this.ui.armoryEquippedSlots.innerHTML = '';
    for (const slot of ['ability', 'armor']) {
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

    this._renderBulkSellBar();

    this.ui.armoryStashList.innerHTML = '';
    const filtered =
      this.stashFilter === 'ALL'
        ? inventory
        : inventory.filter((it) => it.slot === this.stashFilter);

    for (const item of filtered) {
      this.ui.armoryStashList.appendChild(this._createGearCardElement(item, false));
    }
  }

  // ==========================================================================
  // Rift Deployment (starting depth + difficulty tier)
  // ==========================================================================

  _setRiftDepth(depth) {
    const highest = this.gear.getHighestDepthReached();
    this.riftSelection.depth = Math.min(highest, Math.max(1, Math.floor(Number(depth) || 1)));
    this.renderRiftModal();
  }

  _bindRiftEvents() {
    this.ui.btnCloseRift.addEventListener('click', () => this.closeModal(true));
    this.ui.riftModal.addEventListener('click', (e) => {
      if (e.target === this.ui.riftModal) this.closeModal(true);
    });
    this.ui.btnRiftDepthDown.addEventListener('click', () => this._setRiftDepth(this.riftSelection.depth - 1));
    this.ui.btnRiftDepthUp.addEventListener('click', () => this._setRiftDepth(this.riftSelection.depth + 1));
    this.ui.riftDepthSlider.addEventListener('input', () => this._setRiftDepth(this.ui.riftDepthSlider.value));
    this.ui.riftCheckpoints.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-depth]');
      if (btn) this._setRiftDepth(btn.dataset.depth);
    });
    this.ui.riftTierGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tier]');
      if (!btn) return;
      this.riftSelection.difficulty = btn.dataset.tier;
      this.audio.playInteract();
      this.renderRiftModal();
    });
    this.ui.btnRiftLaunch.addEventListener('click', () => this.launchRiftDelve());
  }

  renderRiftModal() {
    const highest = this.gear.getHighestDepthReached();
    const depth = Math.min(highest, Math.max(1, this.riftSelection.depth || 1));
    this.riftSelection.depth = depth;
    const tier = getDifficultyTier(this.riftSelection.difficulty);
    this.riftSelection.difficulty = tier.id;

    this.ui.riftHighestDepth.textContent = String(highest);
    this.ui.riftDepthVal.textContent = String(depth).padStart(2, '0');
    const biome = BIOMES[getBiomeKeyForDepth(depth)];
    const bossNote = depth % 5 === 0 ? ' · SECTOR BOSS' : '';
    this.ui.riftDepthBiome.textContent = `${biome ? biome.name : ''}${bossNote}`;
    this.ui.riftDepthBiome.style.color = biome ? biome.accentColor : '';
    this.ui.riftDepthSlider.max = String(highest);
    this.ui.riftDepthSlider.value = String(depth);
    this.ui.riftDepthSlider.disabled = highest <= 1;
    this.ui.btnRiftDepthDown.disabled = depth <= 1;
    this.ui.btnRiftDepthUp.disabled = depth >= highest;

    const checkpoints = [1];
    for (let d = 5; d <= highest; d += 5) checkpoints.push(d);
    if (!checkpoints.includes(highest)) checkpoints.push(highest);
    this.ui.riftCheckpoints.innerHTML = checkpoints
      .map(
        (d) =>
          `<button type="button" class="rift-checkpoint${d === depth ? ' active' : ''}" data-depth="${d}">${
            d === highest && d !== 1 ? `DEEPEST ${d}` : `DEPTH ${d}`
          }</button>`
      )
      .join('');

    const pct = (v) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
    this.ui.riftTierGrid.innerHTML = DIFFICULTY_TIER_ORDER.map((id) => {
      const t = getDifficultyTier(id);
      const active = t.id === tier.id;
      const statLine =
        t.id === 'STANDARD'
          ? 'ENEMY HP ×1.0 · DMG ×1.0'
          : `ENEMY HP ${pct(t.enemyHpMult)} · DMG ${pct(t.enemyDmgMult)}`;
      const lootLine = t.id === 'STANDARD' ? 'SCRAP & LOOT ×1.0' : `SCRAP ${pct(t.scrapMult)} · LOOT ${pct(t.gearDropMult)}`;
      return `
        <button type="button" class="rift-tier-card${active ? ' active' : ''}" data-tier="${t.id}"
          role="radio" aria-checked="${active ? 'true' : 'false'}" style="--tier-color:${t.color}">
          <span class="rift-tier-numeral">TIER ${t.numeral}</span>
          <span class="rift-tier-name">${t.label}</span>
          <span class="rift-tier-stat">${statLine}</span>
          <span class="rift-tier-stat loot">${lootLine}</span>
          <span class="rift-tier-desc">${t.summary}</span>
        </button>`;
    }).join('');

    const squadSize = this.network ? this.network.getSquadSize() : 1;
    this.ui.riftSquadNote.textContent =
      this.network && this.network.isHost() && squadSize > 1
        ? `SQUAD OF ${squadSize} // DEPTH & TIER SYNC TO ALL TEAMMATES`
        : `DEPTH ${depth} · TIER ${tier.numeral} ${tier.label}`;
  }

  launchRiftDelve() {
    if (this.activeModal !== 'RIFT') return;
    if (this.network && this.network.isClient()) {
      this.closeModal(true);
      return;
    }
    const { depth, difficulty } = this.riftSelection;
    this.gear.setLastLaunch(depth, difficulty);
    this.closeModal(true);
    this.audio.playDash();
    this._setRunDifficulty(difficulty);
    this.startOrAdvanceDungeon(this.gear.getLastLaunch().depth, true);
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
    this._bindMenuEvents();
    this.ui.overlay.addEventListener('click', (e) => {
      if (e.target === this.ui.overlay) this.requestPlay();
    });
    this.canvas.addEventListener('click', () => {
      if (!this.activeModal && !this.isPointerLocked) {
        this.requestPlay();
      }
    });

    this.ui.btnCloseArmory.addEventListener('click', () => this.closeModal(true));
    this.ui.btnCloseAugment.addEventListener('click', () => this.closeModal(true));
    this.ui.btnCloseBlessing.addEventListener('click', () => this.closeModal(true));
    this.ui.btnReturnHub.addEventListener('click', () => this.closeModal(true));
    if (this.ui.btnCloseCoop) {
      this.ui.btnCloseCoop.addEventListener('click', () => this.closeModal(true));
    }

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
    if (this.ui.coopModal) {
      this.ui.coopModal.addEventListener('click', (e) => {
        if (e.target === this.ui.coopModal) this.closeModal(true);
      });
    }

    // Phase 5 Squad Co-op UI bindings
    if (this.ui.btnHudCoop) {
      this.ui.btnHudCoop.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.activeModal === 'COOP') {
          this.closeModal(false);
        } else {
          this.openModal('COOP');
        }
      });
    }
    if (this.ui.btnHudCopyInvite) {
      this.ui.btnHudCopyInvite.addEventListener('click', (e) => {
        e.stopPropagation();
        this.copyCoopInviteLink();
      });
    }
    if (this.ui.coopCallsignInput) {
      this.ui.coopCallsignInput.addEventListener('change', () => {
        const clean = this.network.setLocalCallsign(this.ui.coopCallsignInput.value);
        this.ui.coopCallsignInput.value = clean;
      });
    }
    if (this.ui.btnCoopHost) {
      this.ui.btnCoopHost.addEventListener('click', async () => {
        const callsign = this.ui.coopCallsignInput
          ? this.ui.coopCallsignInput.value
          : this.network.localName;
        const res = await this.network.hostSession(callsign);
        if (res.ok) {
          this.audio.playHit(true);
          this.showToast(`HOSTING SQUAD ROOM [${res.roomCode}] — COPY INVITE LINK!`, 3.5);
        } else {
          this.showToast(res.reason || 'FAILED TO HOST ROOM', 3.2);
        }
      });
    }
    if (this.ui.btnCoopJoin) {
      this.ui.btnCoopJoin.addEventListener('click', async () => {
        const callsign = this.ui.coopCallsignInput
          ? this.ui.coopCallsignInput.value
          : this.network.localName;
        const code = this.ui.coopJoinCodeInput ? this.ui.coopJoinCodeInput.value : '';
        const res = await this.network.joinSession(code, callsign);
        if (res.ok) {
          if (this.gameState === GAME_STATES.HUB) {
            const offsetX = this.network.getSpawnOffsetForSlot() * 1.35 || 1.35;
            this.combat.resetSpawn(offsetX, 0.05, 11.2, 0);
          }
          this.audio.playHit(true);
          this.showToast(`JOINED SQUAD ROOM [${res.roomCode}] — CLICK ENTER NEXUS STATION!`, 3.4);
        } else {
          this.showToast(res.reason || 'FAILED TO JOIN ROOM', 3.2);
        }
      });
    }
    if (this.ui.coopJoinCodeInput) {
      this.ui.coopJoinCodeInput.addEventListener('keydown', (e) => {
        if (e.code === 'Enter') {
          e.preventDefault();
          this.ui.btnCoopJoin?.click();
        }
      });
    }
    if (this.ui.btnCoopCopyLink) {
      this.ui.btnCoopCopyLink.addEventListener('click', () => {
        this.copyCoopInviteLink();
      });
    }
    if (this.ui.btnCoopLeave) {
      this.ui.btnCoopLeave.addEventListener('click', () => {
        this.network.leaveSession();
        this.audio.playInteract();
        this.showToast('DISCONNECTED FROM SQUAD SESSION', 2.4);
        if (this.gameState !== GAME_STATES.HUB) {
          this.enterHub(false);
        }
      });
    }
    if (this.ui.btnCoopLaunch) {
      this.ui.btnCoopLaunch.addEventListener('click', () => {
        if (!this.network || !this.network.isActiveSession()) return;
        if (this.network.isHost()) {
          if (this.gameState === GAME_STATES.HUB) {
            this.openModal('RIFT');
          } else {
            this.closeModal(true);
          }
        } else {
          this.closeModal(true);
        }
      });
    }
    const notifyUnloadLeave = () => {
      if (this.network && this.network.isActiveSession()) {
        this.network.leaveSession(true);
      }
    };
    window.addEventListener('pagehide', notifyUnloadLeave);
    window.addEventListener('beforeunload', notifyUnloadLeave);

    this.ui.bulkSellBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rarity]');
      if (btn) this._handleBulkSell(btn.dataset.rarity);
    });

    this._bindRiftEvents();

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
        this._resetPauseConfirm();
      } else {
        this.combat.clearInputs();
        this.combat.setPrimaryFire(false);
        if (!this.activeModal && !this.mainMenuOpen) this._showPauseMenu();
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

        if (this.activeModal === 'RIFT' && e.code === 'Enter') {
          e.preventDefault();
          this.launchRiftDelve();
          return;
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

      // Main Menu and Pause Menu: no gameplay keys (typing in menu inputs, E/F/C never open modals behind it)
      if (this.mainMenuOpen || !this.isPointerLocked) return;

      if (
        e.repeat &&
        (e.code === 'KeyB' ||
          e.code === 'KeyC' ||
          e.code === 'KeyE' ||
          e.code === 'KeyF' ||
          e.code === 'Space' ||
          e.code === 'KeyQ')
      ) {
        return;
      }

      if (e.code === 'KeyC') {
        e.preventDefault();
        this.openModal('COOP');
        return;
      }

      if (e.code === 'KeyB') {
        this.cycleBiome();
        return;
      }

      // [F] Collect nearest Encrypted Gear Core to the Run Stash
      if (e.code === 'KeyF' && !this.combat.isDowned && this.loot.nearestGearDrop) {
        this._collectNearestGearDrop();
        return;
      }

      // [E] Collect nearest Encrypted Gear Core OR interact with Hub/Forge/Overclock/Exit Portal
      if (
        e.code === 'KeyE' &&
        !this.combat.isDowned &&
        (this.loot.nearestGearDrop || this.activeInteractable)
      ) {
        this._handleInteract();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
      }

      if (e.code === 'KeyE' && !this.combat.isDowned) {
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
    if (this.combat.isDowned) return;

    if (this.loot.nearestGearDrop) {
      if (this.gear.isEquipLocked()) {
        this._collectNearestGearDrop();
        return;
      }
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
      case 'COOP_TERMINAL':
        this.openModal('COOP');
        break;
      case 'CYBER_FORGE_PEDESTAL':
        this.openModal('DRAFT');
        break;
      case 'SUPPLY_CACHE_SHRINE': {
        const cachePos = this.world.claimSupplyCacheShrine();
        if (cachePos) {
          this.loot.spawnDropsForKill({
            position: cachePos,
            isElite: true,
            isBoss: false,
            depth: Math.max(1, this.currentDepth),
            dropMultiplier: this.world.isOverclockActive ? 2 : 1,
            forceGuaranteedGear: true,
          });
          if (this.network && this.network.isActiveSession()) {
            this.network.notifySupplyCacheClaimed();
          }
          this.audio.playHit(true);
          this.showToast('SUPPLY CACHE BREACHED // BONUS SCRAP & GEAR CORE EJECTED!', 3.0);
        }
        break;
      }
      case 'OVERCLOCK_PYLON':
        if (this.world.activateOverclockPylon()) {
          this.enemies.applyOverclockModifiers();
          if (this.network && this.network.isActiveSession()) {
            this.network.notifyOverclockActivated();
          }
          this.audio.playOverclock();
          this.showToast(
            'OVERCLOCK ENGAGED // HOSTILES +35% SPD & DMG — 2X LOOT DROPS!',
            3.4
          );
        }
        break;
      case 'RIFT_PORTAL':
        if (this.network && this.network.isClient()) {
          this.audio.playInteract();
          this.network.requestPortalAction('RIFT_PORTAL');
          return;
        }
        if (this.gameState === GAME_STATES.HUB) this.openModal('RIFT');
        break;
      case 'NEXT_DEPTH_PORTAL':
        if (this.network && this.network.isClient()) {
          this.audio.playInteract();
          this.network.requestPortalAction('NEXT_DEPTH_PORTAL');
          return;
        }
        this.audio.playDash();
        this.startOrAdvanceDungeon(this.currentDepth + 1, false);
        break;
      case 'EXTRACT_HUB_PORTAL':
        if (this.network && this.network.isClient()) {
          this.audio.playInteract();
          this.network.requestPortalAction('EXTRACT_HUB_PORTAL');
          return;
        }
        this.audio.playHit(true);
        if (this.network && this.network.isHost()) {
          this.network.broadcastReturnToHub('EXTRACTED');
        }
        this.finishDungeonRun('SAFE EXTRACTION COMPLETE');
        break;
      default:
        this.audio.playInteract();
        break;
    }
  }

  _updateLootComparisonHud() {
    const comp = this.loot.getNearestGearComparison();
    if (!comp || this.activeModal || this.combat.isDowned) {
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

  _updateCoopSquadHud(inDelve) {
    if (!this.network || !this.network.isActiveSession() || this.network.getSquadSize() < 2) {
      if (this.ui.squadRosterHud) this.ui.squadRosterHud.classList.add('hidden');
      if (this.ui.reviveBanner) this.ui.reviveBanner.classList.add('hidden');
      if (this.ui.draftWaitBanner) this.ui.draftWaitBanner.classList.add('hidden');
      return;
    }

    // 1. Top-Left Squad Teammates Vitals Strip
    if (this.ui.squadRosterHud) {
      const teammates = this.network
        .getSquadList()
        .filter((m) => m.peerId !== this.network.localPeerId);

      if (teammates.length === 0) {
        this.ui.squadRosterHud.classList.add('hidden');
      } else {
        this.ui.squadRosterHud.classList.remove('hidden');
        this.ui.squadRosterHud.innerHTML = teammates
          .map((m) => {
            const sPct = m.maxShield > 0 ? Math.max(0, Math.min(100, ((m.shield || 0) / m.maxShield) * 100)) : 0;
            const hPct = m.maxHp > 0 ? Math.max(0, Math.min(100, ((m.hp || 0) / m.maxHp) * 100)) : 0;
            const tagHtml = m.downed
              ? `<span class="squad-hud-tag downed">DOWNED ${Math.round((m.reviveProgress || 0) * 100)}%</span>`
              : m.draftReady && inDelve && this.roomCleared
              ? `<span class="squad-hud-tag ready">READY</span>`
              : `<span class="squad-hud-tag">${Math.ceil(m.hp || 0)} HP</span>`;

            return `
              <div class="squad-hud-card" style="--member-accent:${m.accentColor || '#00f2ff'}">
                <div class="squad-hud-top">
                  <span style="color:${m.accentColor || '#00f2ff'}">${m.name}</span>
                  ${tagHtml}
                </div>
                <div class="squad-hud-bars">
                  <div class="squad-mini-track"><div class="squad-mini-fill shield" style="width:${sPct.toFixed(0)}%"></div></div>
                  <div class="squad-mini-track"><div class="squad-mini-fill hp${m.downed ? ' downed' : ''}" style="width:${m.downed ? 100 : hPct.toFixed(0)}%"></div></div>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // 2. Center Co-op Downed / 3.0s Revive Progress Banner
    const reviveInfo = this.network.getReviveBannerState();
    if (this.ui.reviveBanner) {
      if (reviveInfo && inDelve) {
        this.ui.reviveBanner.classList.remove('hidden');
        this.ui.reviveBanner.style.borderColor = reviveInfo.color;
        this.ui.reviveLabel.textContent = reviveInfo.label;
        this.ui.reviveLabel.style.color = reviveInfo.color;
        this.ui.reviveFill.style.width = `${Math.round(reviveInfo.progress * 100)}%`;
      } else {
        this.ui.reviveBanner.classList.add('hidden');
      }
    }

    // 3. Top-Center "Waiting for Squad (X/Y Ready)..." Draft Banner
    if (this.ui.draftWaitBanner) {
      const draftStatus = this.network.getDraftStatus();
      const showWait =
        inDelve &&
        this.roomCleared &&
        this.world.isCyberForgeClaimed &&
        !this.world.areExitPortalsActive &&
        !draftStatus.allReady;
      if (showWait) {
        this.ui.draftWaitBanner.textContent = `WAITING FOR SQUAD (${draftStatus.readyCount}/${draftStatus.totalCount} READY)...`;
        this.ui.draftWaitBanner.classList.remove('hidden');
      } else {
        this.ui.draftWaitBanner.classList.add('hidden');
      }
    }
  }

  _renderHudWeaponSlots() {
    if (!this.ui.weaponSlots) return;
    const loadout = this.gear.profile.loadout;
    const activeId = this.gear.profile.equipped.weapon;
    const key = `${loadout.join(',')}|${activeId}`;
    if (key === this._weaponSlotsKey) return;
    this._weaponSlotsKey = key;
    let html = '';
    for (let i = 0; i < MAX_WEAPON_LOADOUT; i++) {
      const id = loadout[i];
      const cls = !id ? 'ws empty' : id === activeId ? 'ws active' : 'ws';
      html += `<b class="${cls}">${i + 1}</b>`;
    }
    this.ui.weaponSlots.innerHTML = html;
  }

  _updateHud() {
    const hud = this.combat.getHudState();

    this.ui.damageVignette.style.opacity = String((hud.damageFlashRatio * 0.9).toFixed(2));

    const shieldPct = hud.maxShield > 0 ? (hud.shield / hud.maxShield) * 100 : 0;
    const hpPct = hud.maxHp > 0 ? (hud.hp / hud.maxHp) * 100 : 0;
    this.ui.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
    this.ui.shieldText.textContent = `${Math.ceil(hud.shield)} / ${hud.maxShield}`;
    this.ui.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.ui.hpText.textContent = hud.isDowned
      ? 'DOWNED // REVIVE 3M'
      : `${Math.ceil(hud.hp)} / ${hud.maxHp}`;

    const inDelve =
      this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT;

    this._updateCoopSquadHud(inDelve);

    if (inDelve) {
      this.ui.depthLabel.textContent = `DEPTH ${String(this.currentDepth).padStart(2, '0')}`;
      this.ui.overclockChip.classList.toggle('hidden', !this.world.isOverclockActive);

      const alive = this.enemies.getAliveCount();
      const activeBoss = this.enemies.getActiveBoss();
      const waveInfo = this.enemies.getWaveStatus();

      if (alive > 0) {
        if (activeBoss) {
          this.ui.enemiesRemaining.textContent =
            waveInfo.totalChambers > 1 && alive > 1
              ? `CHAMBER ${waveInfo.currentChamber}/${waveInfo.totalChambers} · ${activeBoss.name} + ${alive - 1} VANGUARD`
              : `SECTOR BOSS // ${activeBoss.name}`;
        } else if (waveInfo.totalChambers > 1) {
          this.ui.enemiesRemaining.textContent = `CHAMBER ${waveInfo.currentChamber}/${waveInfo.totalChambers} · HOSTILES: ${alive}`;
        } else if (waveInfo.totalWaves > 1) {
          this.ui.enemiesRemaining.textContent = `WAVE ${waveInfo.currentWave}/${waveInfo.totalWaves} · HOSTILES: ${alive}`;
        } else {
          this.ui.enemiesRemaining.textContent = `HOSTILES: ${alive}`;
        }
        this.ui.enemiesRemaining.classList.remove('cleared');
      } else if (!this.roomCleared) {
        this.ui.enemiesRemaining.textContent = 'SYNCING HOSTILES...';
        this.ui.enemiesRemaining.classList.remove('cleared');
      } else if (!this.world.isCyberForgeClaimed) {
        this.ui.enemiesRemaining.textContent = 'SECTOR CLEARED — IMPRINT FORGE BLESSING';
        this.ui.enemiesRemaining.classList.add('cleared');
      } else if (!this.world.areExitPortalsActive && this.network && this.network.getSquadSize() > 1) {
        const ds = this.network.getDraftStatus();
        this.ui.enemiesRemaining.textContent = `WAITING FOR SQUAD (${ds.readyCount}/${ds.totalCount} READY)...`;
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
      this._renderHudWeaponSlots();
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

    this.ui.crosshair.classList.toggle('hit-active', Boolean(hud.hitMarkerActive));
    this.ui.crosshair.classList.toggle(
      'hit-crit',
      Boolean(hud.hitMarkerActive && hud.hitMarkerType === 'CRIT')
    );
    this.ui.crosshair.classList.toggle(
      'hit-kill',
      Boolean(hud.hitMarkerActive && hud.hitMarkerType === 'KILL')
    );

    this._updateLootComparisonHud();

    this.activeInteractable = this.world.getNearestInteractable(this.combat.position);
    if (
      this.activeInteractable &&
      !this.activeModal &&
      !this.loot.nearestGearDrop &&
      !this.combat.isDowned
    ) {
      this.ui.interactLabel.textContent = this.activeInteractable.label;
      this.ui.interactPrompt.classList.remove('hidden');
    } else {
      this.ui.interactPrompt.classList.add('hidden');
    }
  }

  _stepFrame(dt, shouldRender = true) {
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this.ui.toast.classList.add('hidden');
      }
    }

    if (this.mainMenuOpen && this.gameState === GAME_STATES.TITLE) {
      this._updateTitleCamera(dt);
      if (this.network) this.network.update(dt, this.world.elapsed);
      this.world.update(dt);
      if (shouldRender) this.world.render();
      return;
    }

    const canControl =
      shouldRender && this.isPointerLocked && !this.activeModal && !this._pendingPlayerDefeat;
    this.combat.update(dt, canControl);

    const isLiveCoop =
      Boolean(this.network && this.network.isActiveSession() && this.network.getSquadSize() >= 2);
    const inCombatOrCoopDraft =
      this.gameState === GAME_STATES.COMBAT ||
      (isLiveCoop && this.gameState === GAME_STATES.DRAFT);

    if (inCombatOrCoopDraft && !this._pendingPlayerDefeat) {
      if ((this.isPointerLocked && !this.activeModal) || isLiveCoop) {
        this.enemies.update(dt, this.world.elapsed, this.combat);
        if (!this._pendingPlayerDefeat) {
          this._checkRoomClear();
        }
      }
      if ((!this.activeModal || isLiveCoop) && !this._pendingPlayerDefeat) {
        this.loot.update(
          dt,
          this.world.elapsed,
          this.combat.position,
          (kind, amount) => {
            this._refreshCurrencyHud();
            const label = kind === 'DATA_CORE' ? `+${amount} DATA CORE` : `+${amount} SCRAP`;
            this.showToast(label, 1.1);
          },
          this.world.camera
        );
      }
    }

    if (this.network) {
      this.network.update(dt, this.world.elapsed);
    }

    if (this._pendingPlayerDefeat) {
      this._pendingPlayerDefeat = false;
      if (this.gameState === GAME_STATES.COMBAT || this.gameState === GAME_STATES.DRAFT) {
        this.finishDungeonRun('HULL BREACHED // EMERGENCY TELEPORT');
      }
    }

    this.world.update(dt);
    this._updateHud();
    if (shouldRender) {
      this.world.render();
    }
  }

  /**
   * Slow cinematic orbit around the Nexus Hub behind the Main Menu.
   */
  _updateTitleCamera(dt) {
    this._titleOrbitTime += dt;
    const t = this._titleOrbitTime * 0.05 + 0.6;
    const cam = this.world.camera;
    const radius = 15.5;
    cam.position.set(
      Math.sin(t) * radius,
      5.2 + Math.sin(this._titleOrbitTime * 0.21) * 0.6,
      Math.cos(t) * radius
    );
    cam.lookAt(0, 3.4, -2);
    if (Math.abs(cam.fov - this.combat.baseFov) > 0.01) {
      cam.fov = this.combat.baseFov;
      cam.updateProjectionMatrix();
    }
  }

  _ensureCoopBackgroundHeartbeat() {
    if (this._coopBgHeartbeatId) return;
    this._lastRafWallTime = performance.now();
    this._coopBgHeartbeatId = setInterval(() => {
      if (!this.network || !this.network.isActiveSession()) return;
      const now = performance.now();
      // Only step when browser throttles requestAnimationFrame on a background tab
      if (now - this._lastRafWallTime > 140) {
        this._lastTime = now;
        this._stepFrame(0.05, false);
      }
    }, 55);
  }

  _loop(now) {
    // Schedule next frame first so the render loop can NEVER halt
    requestAnimationFrame((nextNow) => this._loop(nextNow));
    this._ensureCoopBackgroundHeartbeat();
    this._lastRafWallTime = performance.now();

    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

    this._stepFrame(dt, true);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__voxelAbyss = new VoxelAbyssApp();
});
