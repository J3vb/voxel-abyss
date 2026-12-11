/**
 * src/settings.js
 * Persistent player settings (mouse sensitivity, FOV, master volume, graphics quality).
 * Stored as JSON under SETTINGS_STORAGE_KEY; unknown or broken values fall back to DEFAULT_SETTINGS.
 */

import {
  DEFAULT_SETTINGS,
  SETTINGS_LIMITS,
  SETTINGS_STORAGE_KEY,
  GRAPHICS_QUALITY_LEVELS,
} from './config.js';

function clampNumber(value, limits, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, n));
}

export function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    mouseSensitivity: clampNumber(
      src.mouseSensitivity,
      SETTINGS_LIMITS.mouseSensitivity,
      DEFAULT_SETTINGS.mouseSensitivity
    ),
    fov: Math.round(clampNumber(src.fov, SETTINGS_LIMITS.fov, DEFAULT_SETTINGS.fov)),
    masterVolume: clampNumber(
      src.masterVolume,
      SETTINGS_LIMITS.masterVolume,
      DEFAULT_SETTINGS.masterVolume
    ),
    graphicsQuality: GRAPHICS_QUALITY_LEVELS.includes(src.graphicsQuality)
      ? src.graphicsQuality
      : DEFAULT_SETTINGS.graphicsQuality,
  };
}

export class SettingsManager {
  constructor() {
    this.values = this._load();
    this._listeners = new Set();
  }

  _load() {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) return sanitizeSettings(JSON.parse(saved));
    } catch (_) {
      // Broken JSON or blocked storage (private mode / sandboxed iframe): use defaults
    }
    return sanitizeSettings(null);
  }

  _save() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.values));
    } catch (_) {
      // Storage can be blocked in embedded iframes; settings still apply for this session
    }
  }

  get() {
    return { ...this.values };
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  /**
   * Merges a partial update, clamps it, saves it and notifies listeners with (values, changedKeys).
   */
  update(partial) {
    const next = sanitizeSettings({ ...this.values, ...partial });
    const changed = Object.keys(next).filter((k) => next[k] !== this.values[k]);
    if (changed.length === 0) return this.get();
    this.values = next;
    this._save();
    for (const fn of this._listeners) fn(this.get(), changed);
    return this.get();
  }

  reset() {
    return this.update({ ...DEFAULT_SETTINGS });
  }
}
