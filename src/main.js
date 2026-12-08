/**
 * src/main.js
 * Clean game loop with delta-time clamping, state machine management,
 * keyboard/mouse input routing, PointerLock lifecycle, HUD updates,
 * and debug key ('B') live cycling through all 5 biome themes.
 */

import {
  GAME_STATES,
  BIOMES,
  BIOME_ORDER,
} from './config.js';
import { ProceduralAudio } from './audio.js';
import { VoxelWorld } from './world.js';
import { CombatController } from './combat.js';

class VoxelAbyssApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');

    // UI DOM references
    this.ui = {
      overlay: document.getElementById('pointer-overlay'),
      btnDeploy: document.getElementById('btn-deploy'),
      overlayStatus: document.getElementById('overlay-status-text'),
      stateBadge: document.getElementById('hud-state-badge'),
      biomeName: document.getElementById('hud-biome-name'),
      biomeSubtitle: document.getElementById('hud-biome-subtitle'),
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
      weaponRarity: document.getElementById('hud-weapon-rarity'),
      weaponName: document.getElementById('hud-weapon-name'),
      ammoCurrent: document.getElementById('hud-ammo-current'),
      ammoMax: document.getElementById('hud-ammo-max'),
      reloadTag: document.getElementById('hud-reload-tag'),
    };

    // Core subsystems
    this.audio = new ProceduralAudio();
    this.world = new VoxelWorld(this.canvas);
    this.combat = new CombatController(this.world, this.audio);

    // State machine
    this.gameState = GAME_STATES.TITLE;
    this.biomeIndex = 0;
    this.isPointerLocked = false;
    this.activeInteractable = null;
    this._toastTimer = 0;
    this._lastTime = performance.now();

    // Load initial biome (NEXUS_HUB)
    this.applyBiome(0, false);
    this.combat.resetSpawn(0, 0.05, 14.5);

    this._bindEvents();
    this._updateHud();

    requestAnimationFrame((now) => this._loop(now));
  }

  /**
   * Transitions the shared GAME_STATES state machine cleanly.
   */
  setGameState(nextState) {
    if (!GAME_STATES[nextState]) return;
    this.gameState = nextState;
    this.ui.stateBadge.textContent = nextState;
  }

  /**
   * Loads one of the 5 biomes by index and updates CSS accent variables & HUD labels.
   */
  applyBiome(index, announce = true) {
    this.biomeIndex = ((index % BIOME_ORDER.length) + BIOME_ORDER.length) % BIOME_ORDER.length;
    const biomeKey = BIOME_ORDER[this.biomeIndex];
    const layoutType = biomeKey === 'NEXUS_HUB' ? 'HUB' : 'ARENA';

    const biome = this.world.loadEnvironment(biomeKey, layoutType);

    document.documentElement.style.setProperty('--biome-accent', biome.accentColor);
    this.ui.biomeName.textContent = biome.name;
    this.ui.biomeSubtitle.textContent = biome.subtitle;

    // Keep state badge aligned with hub vs combat sector once past TITLE
    if (this.gameState !== GAME_STATES.TITLE) {
      this.setGameState(biomeKey === 'NEXUS_HUB' ? GAME_STATES.HUB : GAME_STATES.COMBAT);
    }

    if (announce) {
      this.showToast(`BIOME LOADED // ${biome.name}`);
    }
  }

  cycleBiome() {
    this.audio.playInteract();
    this.applyBiome(this.biomeIndex + 1, true);
  }

  showToast(message, duration = 2.0) {
    this.ui.toast.textContent = message;
    this.ui.toast.classList.remove('hidden');
    this._toastTimer = duration;
  }

  requestPlay() {
    this.audio.ensureContext();
    if (!this.isPointerLocked && this.canvas.requestPointerLock) {
      try {
        const lockPromise = this.canvas.requestPointerLock();
        if (lockPromise && typeof lockPromise.catch === 'function') {
          lockPromise.catch(() => {});
        }
      } catch (_) {
        // Ignore browser gesture rejections if triggered too fast after ESC
      }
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

    // PointerLock state transitions
    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;

      if (this.isPointerLocked) {
        this.ui.overlay.classList.remove('visible');
        const currentBiomeKey = BIOME_ORDER[this.biomeIndex];
        this.setGameState(
          currentBiomeKey === 'NEXUS_HUB' ? GAME_STATES.HUB : GAME_STATES.COMBAT
        );
      } else {
        this.combat.clearInputs();
        this.ui.overlayStatus.textContent = 'LINK PAUSED — CLICK TO RESUME POINTER LOCK';
        this.ui.overlay.classList.add('visible');
      }
    });

    // Mouse look & primary fire
    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked) return;
      this.combat.onMouseMove(e.movementX || 0, e.movementY || 0);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isPointerLocked) return;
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

    // Mouse wheel weapon cycling
    window.addEventListener('wheel', (e) => {
      if (!this.isPointerLocked) return;
      const delta = Math.sign(e.deltaY);
      if (delta !== 0) {
        this.combat.equipWeapon(this.combat.currentWeaponIndex + delta);
      }
    });

    // Keyboard routing
    window.addEventListener('keydown', (e) => {
      if (e.repeat && (e.code === 'KeyB' || e.code === 'KeyE' || e.code === 'Space')) {
        return;
      }

      // Debug key 'B' cycles through all 5 biome themes live (works anytime)
      if (e.code === 'KeyB') {
        this.cycleBiome();
        return;
      }

      if (!this.isPointerLocked) return;

      if (e.code === 'Space') {
        e.preventDefault();
      }

      // [E] Interact action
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
    this.audio.playInteract();
    if (!this.activeInteractable) {
      this.showToast('NO ACTIVE TERMINAL IN RANGE', 1.2);
      return;
    }

    if (this.activeInteractable.id === 'OVERLOOK_CONSOLE') {
      this.cycleBiome();
    } else if (this.activeInteractable.id === 'NEXUS_CORE_TERMINAL') {
      const nextState =
        this.gameState === GAME_STATES.HUB ? GAME_STATES.COMBAT : GAME_STATES.HUB;
      this.setGameState(nextState);
      this.showToast(`NEXUS BEACON SYNCED // MODE: ${nextState}`);
    }
  }

  _updateHud() {
    const hud = this.combat.getHudState();

    // Shield & HP bars
    const shieldPct = (hud.shield / hud.maxShield) * 100;
    const hpPct = (hud.hp / hud.maxHp) * 100;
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

    // Weapon info
    this.ui.weaponRarity.textContent = `${hud.weapon.rarity} // LVL ${hud.weapon.level}`;
    this.ui.weaponName.textContent = hud.weapon.name;
    this.ui.ammoCurrent.textContent = String(hud.ammo);
    this.ui.ammoCurrent.style.color = hud.weapon.color;
    this.ui.ammoMax.textContent = String(hud.magSize);
    this.ui.reloadTag.classList.toggle('hidden', !hud.isReloading);

    // Crosshair dynamic recoil pulse when firing automatic weapons
    if (this.combat.recoilOffsetZ > 0.03) {
      this.ui.crosshair.classList.add('recoil');
    } else if (!this.combat.isPrimaryFireDown) {
      this.ui.crosshair.classList.remove('recoil');
    }

    // [E] Interact prompt proximity check
    this.activeInteractable = this.world.getNearestInteractable(this.combat.position);
    if (this.activeInteractable) {
      this.ui.interactLabel.textContent = this.activeInteractable.label;
      this.ui.interactPrompt.classList.remove('hidden');
    } else {
      this.ui.interactPrompt.classList.add('hidden');
    }
  }

  _loop(now) {
    // Clamp delta-time to max 50ms (20 FPS floor) so tab switches never tunnel through AABBs
    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this.ui.toast.classList.add('hidden');
      }
    }

    this.combat.update(dt, this.isPointerLocked);
    this.world.update(dt);
    this._updateHud();
    this.world.render();

    requestAnimationFrame((nextNow) => this._loop(nextNow));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__voxelAbyss = new VoxelAbyssApp();
});
