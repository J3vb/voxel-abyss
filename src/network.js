/**
 * src/network.js
 * Phase 5: Host-Authoritative 2–4 Player WebRTC Co-op Multiplayer Manager (PeerJS ESM CDN).
 *
 * Features:
 * - Zero-backend P2P lobby: `hostSession(playerName)` generates a 4-character Room Code
 *   (namespaced internally as `va-abyss-v1-XXXX` on the PeerJS broker), `joinSession(code, playerName)`
 *   connects to the Host, and `leaveSession()` disposes connections & 3D avatars cleanly.
 * - ~20Hz transform & vitals state sync (`position`, `yaw`, `pitch`, `isDashing`, `downed`,
 *   `weaponId`, `elementTint`, `hp`, `shield`) with smooth 60fps 3rd-person avatar interpolation.
 * - Host-authoritative world & combat events:
 *   `LAUNCH_RUN` (deterministic room seed, template, depth, Overclock flag, Rift difficulty tier, isNewRun),
 *   `ENEMY_SYNC` & `BOSS_SYNC`, `ENEMY_ATTACK_FX`, `ENEMY_DAMAGE` hit claims,
 *   `ENEMY_KILLED` (triggering Personal Instanced Loot locally on every peer),
 *   `OVERCLOCK_ACTIVATE`, `ROOM_CLEAR`, and `FORGE_SYNC` ("Waiting for Squad (X/Y Ready)...").
 * - Co-op `DOWNED` & Revive sync (3.0m proximity ring for 3.0s revives downed teammates;
 *   full squad wipe triggers `SQUAD_WIPE` -> `SUMMARY` extraction screen for all players).
 */

import * as THREE from 'three';
import { createPlayerAvatarRig } from './models.js';

export const PEER_NAMESPACE_PREFIX = 'va-abyss-v1-';
export const MAX_SQUAD_SIZE = 4;
export const REVIVE_RADIUS = 3.25;
export const REVIVE_DURATION = 3.0;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SQUAD_SLOT_COLORS = ['#00f2ff', '#00ff88', '#ffb800', '#e100ff'];
const STATE_SYNC_INTERVAL = 0.05; // 20Hz

const PEER_ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

function safeConnSend(conn, payload) {
  if (!conn) return;
  if (conn.open) {
    try {
      conn.send(payload);
    } catch (_) {}
    return;
  }
  if (typeof conn.once === 'function') {
    conn.once('open', () => {
      try {
        conn.send(payload);
      } catch (_) {}
    });
  } else if (typeof conn.on === 'function') {
    let sent = false;
    conn.on('open', () => {
      if (sent) return;
      sent = true;
      try {
        conn.send(payload);
      } catch (_) {}
    });
  }
}

function sanitizeCallsign(raw, fallback = 'BREACHER') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .toUpperCase()
    .slice(0, 14);
  return cleaned || fallback;
}

export function sanitizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export class NetworkManager {
  constructor({ world, combat, enemies, audio }) {
    this.world = world;
    this.combat = combat;
    this.enemies = enemies;
    this.audio = audio;

    this.avatarGroup = new THREE.Group();
    this.world.scene.add(this.avatarGroup);

    this.peer = null;
    this.role = 'SOLO'; // 'SOLO' | 'HOST' | 'CLIENT'
    this.status = 'OFFLINE'; // 'OFFLINE' | 'CONNECTING' | 'HOSTING' | 'CONNECTED' | 'ERROR'
    this.statusMessage = 'SOLO // OFFLINE';
    this.roomCode = '';
    this.localPeerId = 'LOCAL';
    this.localName = this._loadSavedCallsign();

    // Host connections map: peerId -> DataConnection
    this.clientConnections = new Map();
    // Client connection to Host
    this.hostConnection = null;

    // Squad members map: peerId -> SquadMemberState
    this.members = new Map();
    // Remote 3D Breacher avatar instances: peerId -> ReturnType<createPlayerAvatarRig>
    this.remoteAvatars = new Map();

    this._syncAccum = 0;
    this._squadWipeDebounce = 0;
    this._roomDraftActive = false;
    this._localDraftReady = false;
    this._draftStatus = { active: false, readyCount: 0, totalCount: 1, allReady: false };
    this._reviveBannerState = null;

    // App-level callbacks wired by `src/main.js`
    this.onStatusChange = null;
    this.onBannerMessage = null;
    this.onRemoteLaunchRun = null;
    this.onRemoteReturnHub = null;
    this.onRemoteRoomClear = null;
    this.onRemoteOverclock = null;
    this.onDraftSyncUpdate = null;
    this.onPortalRequestFromClient = null;
    this.onSquadWipe = null;

    this._bindGameplayHooks();
  }

  _loadSavedCallsign() {
    try {
      const saved = localStorage.getItem('voxel_abyss_callsign_v1');
      if (saved) return sanitizeCallsign(saved, 'BREACHER-01');
    } catch (_) {
      // Ignore storage errors in restricted contexts
    }
    const suffix = String(10 + Math.floor(Math.random() * 89));
    return `BREACHER-${suffix}`;
  }

  setLocalCallsign(name) {
    this.localName = sanitizeCallsign(name, this.localName || 'BREACHER-01');
    try {
      localStorage.setItem('voxel_abyss_callsign_v1', this.localName);
    } catch (_) {
      // Ignore storage errors
    }
    const selfMember = this.members.get(this.localPeerId);
    if (selfMember) {
      selfMember.name = this.localName;
      this._emitStatusChange();
    }
    return this.localName;
  }

  isActiveSession() {
    return this.role === 'HOST' || this.role === 'CLIENT';
  }

  isHost() {
    return this.role === 'HOST';
  }

  isClient() {
    return this.role === 'CLIENT';
  }

  getSquadSize() {
    if (!this.isActiveSession()) return 1;
    return Math.max(1, this.members.size);
  }

  getSquadList() {
    if (!this.isActiveSession()) return [];
    return Array.from(this.members.values()).sort((a, b) => a.slotIndex - b.slotIndex);
  }

  getLocalSlotIndex() {
    const me = this.members.get(this.localPeerId);
    return me ? me.slotIndex : 0;
  }

  getSpawnOffsetForSlot(slotIndex = this.getLocalSlotIndex()) {
    const count = this.getSquadSize();
    if (count <= 1) return 0;
    return (slotIndex - (count - 1) * 0.5) * 1.45;
  }

  getInviteUrl() {
    if (!this.roomCode || typeof window === 'undefined') return '';
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', this.roomCode);
    return url.toString();
  }

  getDraftStatus() {
    return { ...this._draftStatus };
  }

  getReviveBannerState() {
    return this._reviveBannerState;
  }

  _bindGameplayHooks() {
    this.combat.onLocalShot = (shot) => {
      if (!this.isActiveSession()) return;
      if (this.isHost()) {
        this._broadcastToClients({
          type: 'PLAYER_SHOOT',
          peerId: this.localPeerId,
          shot,
        });
      } else if (this.isClient()) {
        this._sendToHost({
          type: 'PLAYER_SHOOT',
          peerId: this.localPeerId,
          shot,
        });
      }
    };

    this.combat.onEnemyDamageClaim = (claim) => {
      if (!this.isClient()) return;
      this._sendToHost({
        type: 'ENEMY_DAMAGE',
        peerId: this.localPeerId,
        claim,
      });
    };

    this.combat.onPlayerDowned = () => {
      if (!this.isActiveSession()) return;
      const me = this.members.get(this.localPeerId);
      if (me) {
        me.downed = true;
        me.hp = 0;
        me.shield = 0;
        me.reviveProgress = 0;
      }
      if (this.onBannerMessage) {
        this.onBannerMessage('HULL CRITICAL // DOWNED — AWAITING SQUAD REVIVE (3M)!', '#ff3d57');
      }
    };

    this.enemies.getTargetPlayersCallback = () => {
      if (!this.isActiveSession()) return null;
      const list = [];
      for (const m of this.members.values()) {
        if (m.peerId === this.localPeerId) {
          list.push({
            peerId: this.localPeerId,
            isLocal: true,
            position: this.combat.position,
            velocity: this.combat.velocity,
            isDowned: Boolean(this.combat.isDowned),
            isDead: Boolean(this.combat.isDead),
          });
        } else {
          list.push({
            peerId: m.peerId,
            isLocal: false,
            position: new THREE.Vector3(m.x || 0, m.y || 0, m.z || 0),
            velocity: new THREE.Vector3(m.vx || 0, m.vy || 0, m.vz || 0),
            isDowned: Boolean(m.downed),
            isDead: Boolean(m.isDead),
          });
        }
      }
      return list;
    };

    this.enemies.onAttackFxBroadcast = (fx) => {
      if (!this.isHost() || this.clientConnections.size === 0) return;
      this._broadcastToClients({ type: 'ENEMY_ATTACK_FX', fx });
    };

    this.enemies.onAuthoritativeKillBroadcast = (killPacket) => {
      if (!this.isHost() || this.clientConnections.size === 0) return;
      this._broadcastToClients({ type: 'ENEMY_KILLED', kill: killPacket });
    };

    this.enemies.onRemotePlayerMeleeDamage = (targetPeerId, damage, sourcePos) => {
      if (!this.isHost()) return;
      const conn = this.clientConnections.get(targetPeerId);
      if (conn && conn.open) {
        conn.send({
          type: 'PLAYER_DIRECT_HIT',
          damage,
          sourcePos: sourcePos
            ? {
                x: Number(sourcePos.x.toFixed(2)),
                y: Number(sourcePos.y.toFixed(2)),
                z: Number(sourcePos.z.toFixed(2)),
              }
            : null,
        });
      }
    };
  }

  async _loadPeerConstructor() {
    if (typeof window !== 'undefined' && typeof window.Peer === 'function') {
      return window.Peer;
    }
    const mod = await import('peerjs');
    const PeerCtor = mod.Peer || mod.default;
    if (typeof PeerCtor !== 'function') {
      throw new Error('PeerJS module failed to export Peer constructor.');
    }
    return PeerCtor;
  }

  /**
   * Hosts a 2–4 player Co-op squad room with a 4-character Room Code (`?room=XXXX`).
   */
  async hostSession(playerName = this.localName, preferredCode = null) {
    this.leaveSession(true);
    this.setLocalCallsign(playerName);

    this.status = 'CONNECTING';
    this.statusMessage = 'INITIALIZING QUANTUM RELAY...';
    this._emitStatusChange();

    let PeerCtor = null;
    try {
      PeerCtor = await this._loadPeerConstructor();
    } catch (_) {
      PeerCtor = null;
    }

    const maxAttempts = 4;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidateCode =
        attempt === 0 && preferredCode && sanitizeRoomCode(preferredCode).length === 4
          ? sanitizeRoomCode(preferredCode)
          : generateRoomCode();
      const brokerId = `${PEER_NAMESPACE_PREFIX}${candidateCode}`;

      const openResult = PeerCtor
        ? await new Promise((resolve) => {
            let settled = false;
            const peer = new PeerCtor(brokerId, {
              debug: 0,
              config: PEER_ICE_CONFIG,
            });

            const timer = setTimeout(() => {
              if (settled) return;
              settled = true;
              try {
                peer.destroy();
              } catch (_) {}
              resolve({ ok: false, retry: false, reason: 'SIGNALING BROKER TIMEOUT' });
            }, 9000);

            peer.on('open', (id) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve({ ok: true, peer, id, code: candidateCode });
            });

            peer.on('error', (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              try {
                peer.destroy();
              } catch (_) {}
              const isTaken = err && err.type === 'unavailable-id';
              resolve({
                ok: false,
                retry: isTaken,
                reason: isTaken ? 'ROOM CODE IN USE' : err?.message || 'SIGNALING ERROR',
              });
            });
          })
        : {
            ok: typeof BroadcastChannel === 'function',
            peer: null,
            id: `${brokerId}-local`,
            code: candidateCode,
            retry: false,
            reason: 'PEERJS UNAVAILABLE',
          };

      if (openResult.ok) {
        this.peer = openResult.peer;
        this.role = 'HOST';
        this.roomCode = openResult.code;
        this.localPeerId = openResult.id;
        this.status = 'HOSTING';
        this.statusMessage = `HOSTING ROOM ${this.roomCode} // 1/${MAX_SQUAD_SIZE} SQUAD`;

        this._syncGameplayFlags();
        this._registerSelfMember(0, SQUAD_SLOT_COLORS[0]);
        if (this.peer) {
          this._attachHostListeners(this.peer);
        }
        this._attachHostLocalBroadcastBridge(this.roomCode);
        this._startLivenessMonitor();
        this._emitStatusChange();

        return {
          ok: true,
          roomCode: this.roomCode,
          peerId: this.localPeerId,
          role: 'HOST',
          inviteUrl: this.getInviteUrl(),
        };
      }

      if (!openResult.retry) {
        this.status = 'ERROR';
        this.statusMessage = `HOST ERROR: ${openResult.reason}`;
        this._emitStatusChange();
        return { ok: false, reason: openResult.reason };
      }
    }

    this.status = 'ERROR';
    this.statusMessage = 'UNABLE TO ALLOCATE 4-CHAR ROOM CODE';
    this._emitStatusChange();
    return { ok: false, reason: this.statusMessage };
  }

  _startLivenessMonitor() {
    this._stopLivenessMonitor();
    this._livenessTimerId = setInterval(() => {
      if (!this.isActiveSession()) return;
      if (this.isClient()) {
        this._sendToHost({ type: 'PING' });
      } else if (this.isHost()) {
        const now = performance.now();
        for (const [peerId, m] of Array.from(this.members.entries())) {
          if (peerId === this.localPeerId) continue;
          const conn = this.clientConnections.get(peerId);
          if (!conn || !conn.open) {
            this._handleClientDisconnectedFromHost(peerId);
            continue;
          }
          if (conn.isLocalBroadcast) {
            const idleMs = now - (m.lastSeenAt || now);
            if (idleMs > 4200) {
              this._handleClientDisconnectedFromHost(peerId);
            } else if (idleMs > 1500) {
              // Event-driven BroadcastChannel ping replies immediately even on backgrounded tabs!
              conn.send({ type: 'HOST_PING' });
            }
          }
        }
      }
    }, 1000);
  }

  _stopLivenessMonitor() {
    if (this._livenessTimerId) {
      clearInterval(this._livenessTimerId);
      this._livenessTimerId = null;
    }
  }

  /**
   * Opens a same-origin BroadcastChannel responder alongside PeerJS WebRTC so local multi-tab
   * P2P sessions connect reliably even inside UDP-firewalled container sandboxes.
   */
  _attachHostLocalBroadcastBridge(roomCode) {
    if (typeof BroadcastChannel !== 'function') return;
    if (this._localChannel) {
      try {
        this._localChannel.close();
      } catch (_) {}
    }
    const channel = new BroadcastChannel(`va-abyss-room-${roomCode}`);
    this._localChannel = channel;

    channel.onmessage = (ev) => {
      const env = ev?.data;
      if (!env || env.to !== 'HOST' || !env.fromPeerId || !env.payload) return;
      if (!this.isHost() || env.fromPeerId === this.localPeerId) return;

      let vConn = this.clientConnections.get(env.fromPeerId);
      if (!vConn || !vConn.isLocalBroadcast) {
        vConn = {
          peer: env.fromPeerId,
          open: true,
          isLocalBroadcast: true,
          send: (msg) => {
            if (!vConn.open || !this._localChannel) return;
            try {
              this._localChannel.postMessage({
                to: env.fromPeerId,
                fromPeerId: this.localPeerId,
                payload: msg,
              });
            } catch (_) {}
          },
          close: () => {
            vConn.open = false;
          },
        };
      }
      this._handleHostMessageFromClient(vConn, env.payload);
    };
  }

  /**
   * Connects as a Client to an existing Host's 4-character Room Code (instant same-browser
   * BroadcastChannel P2P bridge + cross-device PeerJS WebRTC DataChannel).
   */
  async joinSession(code, playerName = this.localName) {
    const cleanCode = sanitizeRoomCode(code);
    if (cleanCode.length !== 4) {
      this.status = 'ERROR';
      this.statusMessage = 'ENTER A VALID 4-CHARACTER ROOM CODE';
      this._emitStatusChange();
      return { ok: false, reason: this.statusMessage };
    }

    this.leaveSession(true);
    this.setLocalCallsign(playerName);

    this.status = 'CONNECTING';
    this.statusMessage = `DIALING ROOM ${cleanCode}...`;
    this._emitStatusChange();

    let PeerCtor = null;
    try {
      PeerCtor = await this._loadPeerConstructor();
    } catch (_) {
      PeerCtor = null;
    }

    const hostBrokerId = `${PEER_NAMESPACE_PREFIX}${cleanCode}`;

    return new Promise((resolve) => {
      let settled = false;
      let helloRetryId = null;
      let localHelloRetryId = null;
      let localTryChannel = null;
      let webrtcConn = null;

      const clearJoinTimers = () => {
        if (helloRetryId) {
          clearInterval(helloRetryId);
          helloRetryId = null;
        }
        if (localHelloRetryId) {
          clearInterval(localHelloRetryId);
          localHelloRetryId = null;
        }
      };

      const failJoin = (reason) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        clearJoinTimers();
        if (localTryChannel) {
          try {
            localTryChannel.close();
          } catch (_) {}
          localTryChannel = null;
        }
        this.leaveSession(true);
        this.status = 'ERROR';
        this.statusMessage = reason;
        this._emitStatusChange();
        resolve({ ok: false, reason });
      };

      const completeWelcome = (msg, activeConn, keepLocalChannel = null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        clearJoinTimers();

        if (keepLocalChannel) {
          this._localChannel = keepLocalChannel;
          if (webrtcConn && webrtcConn !== activeConn) {
            try {
              webrtcConn.close();
            } catch (_) {}
          }
          if (this.peer) {
            try {
              this.peer.destroy();
            } catch (_) {}
            this.peer = null;
          }
        } else if (localTryChannel) {
          try {
            localTryChannel.close();
          } catch (_) {}
          localTryChannel = null;
        }

        this.hostConnection = activeConn;
        this.role = 'CLIENT';
        this.roomCode = cleanCode;
        this.status = 'CONNECTED';
        this._syncGameplayFlags();
        this._startLivenessMonitor();

        this._applySquadStates(msg.squad || []);
        this.statusMessage = `LINKED TO ROOM ${this.roomCode} // ${this.getSquadSize()}/${MAX_SQUAD_SIZE} SQUAD`;
        this._emitStatusChange();

        if (msg.activeRunRoom && this.onRemoteLaunchRun) {
          this.onRemoteLaunchRun(msg.activeRunRoom);
        }

        resolve({
          ok: true,
          roomCode: this.roomCode,
          peerId: this.localPeerId,
          role: 'CLIENT',
        });
      };

      const startLocalBroadcastProbe = () => {
        if (settled || typeof BroadcastChannel !== 'function' || localTryChannel) return;
        if (!this.localPeerId || this.localPeerId === 'LOCAL') {
          this.localPeerId = `va-client-${Math.random().toString(36).slice(2, 9)}`;
        }
        const ch = new BroadcastChannel(`va-abyss-room-${cleanCode}`);
        localTryChannel = ch;

        const localConn = {
          peer: hostBrokerId,
          open: true,
          isLocalBroadcast: true,
          send: (payload) => {
            if (!localConn.open) return;
            try {
              ch.postMessage({
                to: 'HOST',
                fromPeerId: this.localPeerId,
                payload,
              });
            } catch (_) {}
          },
          close: () => {
            localConn.open = false;
            try {
              ch.close();
            } catch (_) {}
          },
        };

        ch.onmessage = (ev) => {
          const env = ev?.data;
          if (!env || env.to !== this.localPeerId || !env.payload) return;
          const msg = env.payload;
          if (msg.type === 'JOIN_REJECT') {
            failJoin(msg.reason || 'ROOM FULL (MAX 4 PLAYERS)');
            return;
          }
          if (msg.type === 'WELCOME' && !settled) {
            completeWelcome(msg, localConn, ch);
            return;
          }
          if (this.hostConnection === localConn) {
            if (msg.type === 'HOST_CLOSING') {
              const msgText = 'HOST DISCONNECTED — RETURNED TO SOLO NEXUS';
              this.leaveSession(true);
              this.statusMessage = msgText;
              this._emitStatusChange();
              if (this.onBannerMessage) this.onBannerMessage(msgText, '#ffb800');
              if (this.onRemoteReturnHub) this.onRemoteReturnHub();
              return;
            }
            this._handleClientMessageFromHost(msg);
          }
        };

        const sendLocalHello = () => {
          if (settled) return;
          localConn.send({
            type: 'JOIN_HELLO',
            name: this.localName,
            snapshot: this.combat.getNetworkStateSnapshot(),
          });
        };
        sendLocalHello();
        localHelloRetryId = setInterval(sendLocalHello, 450);
      };

      const timeoutId = setTimeout(() => {
        failJoin(`ROOM ${cleanCode} UNREACHABLE OR TIMED OUT`);
      }, 10000);

      // Probe same-browser tab immediately (0ms) for instant multi-tab P2P pairing
      startLocalBroadcastProbe();

      if (!PeerCtor) {
        return;
      }

      const peer = new PeerCtor({
        debug: 0,
        config: PEER_ICE_CONFIG,
      });
      this.peer = peer;

      peer.on('error', (err) => {
        if (!settled && err?.type === 'peer-unavailable') {
          setTimeout(() => {
            if (!settled) failJoin(`ROOM ${cleanCode} NOT FOUND`);
          }, 500);
        }
      });

      peer.on('open', (myId) => {
        if (settled) return;
        const webrtcClientId = myId;
        if (!localTryChannel) {
          this.localPeerId = webrtcClientId;
        }
        const conn = peer.connect(hostBrokerId, { reliable: true });
        webrtcConn = conn;

        const sendHello = () => {
          if (settled || !conn.open) return;
          conn.send({
            type: 'JOIN_HELLO',
            name: this.localName,
            snapshot: this.combat.getNetworkStateSnapshot(),
          });
        };

        conn.on('open', () => {
          if (settled) {
            try {
              conn.close();
            } catch (_) {}
            return;
          }
          this.localPeerId = webrtcClientId;
          sendHello();
          helloRetryId = setInterval(sendHello, 850);
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'JOIN_REJECT') {
            failJoin(msg.reason || 'ROOM FULL (MAX 4 PLAYERS)');
            return;
          }
          if (msg.type === 'WELCOME' && !settled) {
            this.localPeerId = webrtcClientId;
            completeWelcome(msg, conn, null);
            return;
          }
          if (this.hostConnection === conn) {
            this._handleClientMessageFromHost(msg);
          }
        });

        conn.on('close', () => {
          if (!settled) return;
          if (this.isClient() && this.hostConnection === conn) {
            const msgText = 'HOST DISCONNECTED — RETURNED TO SOLO NEXUS';
            this.leaveSession(true);
            this.statusMessage = msgText;
            this._emitStatusChange();
            if (this.onBannerMessage) this.onBannerMessage(msgText, '#ffb800');
            if (this.onRemoteReturnHub) this.onRemoteReturnHub();
          }
        });
      });
    });
  }

  /**
   * Gracefully disconnects from the active PeerJS session and disposes all remote 3D avatars.
   */
  leaveSession(silent = false) {
    this._stopLivenessMonitor();

    if (this.isClient() && this.hostConnection && this.hostConnection.open) {
      try {
        this.hostConnection.send({ type: 'PEER_LEAVE', peerId: this.localPeerId });
      } catch (_) {}
    } else if (this.isHost()) {
      this._broadcastToClients({ type: 'HOST_CLOSING' });
    }

    for (const conn of this.clientConnections.values()) {
      try {
        conn.close();
      } catch (_) {}
    }
    this.clientConnections.clear();

    if (this.hostConnection) {
      try {
        this.hostConnection.close();
      } catch (_) {}
      this.hostConnection = null;
    }

    if (this._localChannel) {
      try {
        this._localChannel.close();
      } catch (_) {}
      this._localChannel = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch (_) {}
      this.peer = null;
    }

    // Dispose all 3D remote Breacher rigs, materials, geometries, and nameplate CanvasTextures
    for (const avatar of this.remoteAvatars.values()) {
      this.avatarGroup.remove(avatar.root);
      avatar.dispose();
    }
    this.remoteAvatars.clear();
    this.members.clear();

    this.role = 'SOLO';
    this.roomCode = '';
    this.localPeerId = 'LOCAL';
    this._roomDraftActive = false;
    this._localDraftReady = false;
    this._draftStatus = { active: false, readyCount: 0, totalCount: 1, allReady: false };
    this._reviveBannerState = null;
    this._squadWipeDebounce = 0;

    this._syncGameplayFlags();
    if (this.combat.isDowned) {
      this.combat.reviveFromDowned(1.0, 1.0);
    }

    if (!silent) {
      this.status = 'OFFLINE';
      this.statusMessage = 'SOLO // OFFLINE';
      this._emitStatusChange();
    }
  }

  _syncGameplayFlags() {
    const active = this.isActiveSession();
    this.combat.isCoopSession = active && this.getSquadSize() >= 2;
    this.combat.isClientReplicaMode = this.isClient();
    this.enemies.isClientReplica = this.isClient();
  }

  _registerSelfMember(slotIndex, accentColor) {
    const snap = this.combat.getNetworkStateSnapshot();
    this.members.set(this.localPeerId, {
      peerId: this.localPeerId,
      name: this.localName,
      isHost: this.isHost(),
      slotIndex,
      accentColor,
      draftReady: false,
      reviveTimer: 0,
      lastSeenAt: performance.now(),
      ...snap,
    });
    this._syncGameplayFlags();
  }

  _allocateNextFreeSlot() {
    const usedSlots = new Set();
    for (const m of this.members.values()) {
      usedSlots.add(m.slotIndex);
    }
    for (let s = 1; s < MAX_SQUAD_SIZE; s++) {
      if (!usedSlots.has(s)) return s;
    }
    return -1;
  }

  _attachHostListeners(peer) {
    peer.on('connection', (conn) => {
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        this._handleHostMessageFromClient(conn, msg);
      });

      conn.on('close', () => {
        if (this.clientConnections.get(conn.peer) === conn) {
          this._handleClientDisconnectedFromHost(conn.peer);
        }
      });

      conn.on('error', () => {
        if (this.clientConnections.get(conn.peer) === conn) {
          this._handleClientDisconnectedFromHost(conn.peer);
        }
      });
    });

    peer.on('error', (err) => {
      this.statusMessage = `RELAY WARNING: ${err?.type || 'NETWORK'}`;
      this._emitStatusChange();
    });
  }

  _isInDungeonRoom() {
    return (
      this.world.currentLayoutType === 'COMBAT' ||
      this.world.currentLayoutType === 'DUNGEON'
    );
  }

  _buildActiveRunPayload() {
    if (!this._isInDungeonRoom()) return null;
    return {
      ...this.world.getRoomDescriptor(),
      playerCount: this.getSquadSize(),
      enemySnapshot: this.enemies.serializeSyncSnapshot(),
    };
  }

  _handleHostMessageFromClient(conn, msg) {
    const peerId = conn.peer;

    if (msg.type === 'JOIN_HELLO') {
      const existingMember = this.members.get(peerId);
      if (existingMember) {
        existingMember.lastSeenAt = performance.now();
        this.clientConnections.set(peerId, conn);
        this._ensureAndSyncRemoteAvatar(existingMember);
        safeConnSend(conn, {
          type: 'WELCOME',
          roomCode: this.roomCode,
          assignedSlot: existingMember.slotIndex,
          accentColor: existingMember.accentColor,
          squad: this._serializeSquadStates(),
          activeRunRoom: this._buildActiveRunPayload(),
        });
        return;
      }

      if (this.members.size >= MAX_SQUAD_SIZE) {
        safeConnSend(conn, { type: 'JOIN_REJECT', reason: 'SQUAD FULL (4/4 BREACHERS)' });
        setTimeout(() => conn.close(), 120);
        return;
      }

      const slotIndex = this._allocateNextFreeSlot();
      if (slotIndex < 0) {
        safeConnSend(conn, { type: 'JOIN_REJECT', reason: 'NO SQUAD SLOTS AVAILABLE' });
        return;
      }

      const accentColor = SQUAD_SLOT_COLORS[slotIndex % SQUAD_SLOT_COLORS.length];
      const cleanName = sanitizeCallsign(msg.name, `BREACHER-0${slotIndex + 1}`);
      const snap = msg.snapshot || {};

      const newMember = {
        peerId,
        name: cleanName,
        isHost: false,
        slotIndex,
        accentColor,
        draftReady: false,
        reviveTimer: 0,
        lastSeenAt: performance.now(),
        x: snap.x ?? 0,
        y: snap.y ?? 0.05,
        z: snap.z ?? 13.5,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: snap.yaw ?? 0,
        pitch: snap.pitch ?? 0,
        isDashing: false,
        downed: false,
        isDead: false,
        weaponId: snap.weaponId || 'PULSE_RIFLE',
        elementTint: snap.elementTint || accentColor,
        hp: snap.hp ?? 100,
        maxHp: snap.maxHp ?? 100,
        shield: snap.shield ?? 75,
        maxShield: snap.maxShield ?? 75,
        reviveProgress: 0,
      };

      this.clientConnections.set(peerId, conn);
      this.members.set(peerId, newMember);
      this._ensureAndSyncRemoteAvatar(newMember);

      this._syncGameplayFlags();
      this.statusMessage = `HOSTING ROOM ${this.roomCode} // ${this.getSquadSize()}/${MAX_SQUAD_SIZE} SQUAD`;

      safeConnSend(conn, {
        type: 'WELCOME',
        roomCode: this.roomCode,
        assignedSlot: slotIndex,
        accentColor,
        squad: this._serializeSquadStates(),
        activeRunRoom: this._buildActiveRunPayload(),
      });

      this._broadcastSquadStatesFromHost();
      this._emitStatusChange();
      if (this.onBannerMessage) {
        this.onBannerMessage(`${cleanName} JOINED SQUAD (${this.getSquadSize()}/4)`, accentColor);
      }
      return;
    }

    if (msg.type === 'PEER_LEAVE') {
      this._handleClientDisconnectedFromHost(peerId);
      return;
    }

    const member = this.members.get(peerId);
    if (!member) {
      safeConnSend(conn, { type: 'REQUEST_HELLO' });
      return;
    }
    member.lastSeenAt = performance.now();

    if (msg.type === 'PING' || msg.type === 'PONG') {
      return;
    }

    if (msg.type === 'PLAYER_STATE' && msg.state) {
      const s = msg.state;
      member.x = s.x;
      member.y = s.y;
      member.z = s.z;
      member.vx = s.vx || 0;
      member.vy = s.vy || 0;
      member.vz = s.vz || 0;
      member.yaw = s.yaw;
      member.pitch = s.pitch;
      member.isDashing = Boolean(s.isDashing);
      member.downed = Boolean(s.downed);
      member.isDead = Boolean(s.isDead);
      member.weaponId = s.weaponId || member.weaponId;
      member.elementTint = s.elementTint || member.elementTint;
      member.hp = s.hp;
      member.maxHp = s.maxHp;
      member.shield = s.shield;
      member.maxShield = s.maxShield;
      if (msg.name) member.name = sanitizeCallsign(msg.name, member.name);
      this._ensureAndSyncRemoteAvatar(member);
      return;
    }

    if (msg.type === 'PLAYER_SHOOT' && msg.shot) {
      this._playRemotePeerShot(peerId, msg.shot);
      this._broadcastToClients(
        {
          type: 'PLAYER_SHOOT',
          peerId,
          shot: msg.shot,
        },
        peerId
      );
      return;
    }

    if (msg.type === 'ENEMY_DAMAGE' && msg.claim) {
      this.enemies.applyAuthoritativeDamageClaim(msg.claim);
      return;
    }

    if (msg.type === 'OVERCLOCK_ACTIVATE') {
      if (this.onRemoteOverclock) {
        this.onRemoteOverclock(member.name);
      }
      this._broadcastToClients({ type: 'OVERCLOCK_ACTIVATE', byName: member.name }, peerId);
      return;
    }

    if (msg.type === 'CANISTER_DETONATE' && msg.canisterId) {
      if (this.onRemoteCanisterDetonate) {
        this.onRemoteCanisterDetonate(msg.canisterId);
      }
      this._broadcastToClients({ type: 'CANISTER_DETONATE', canisterId: msg.canisterId }, peerId);
      return;
    }

    if (msg.type === 'SUPPLY_CACHE_CLAIM') {
      if (this.onRemoteSupplyCache) {
        this.onRemoteSupplyCache(member.name);
      }
      this._broadcastToClients({ type: 'SUPPLY_CACHE_CLAIM', byName: member.name }, peerId);
      return;
    }

    if (msg.type === 'DRAFT_READY') {
      member.draftReady = true;
      this._recomputeAndBroadcastForgeSync();
      return;
    }

    if (msg.type === 'PORTAL_REQUEST' && msg.portalId) {
      if (this.onPortalRequestFromClient) {
        this.onPortalRequestFromClient(msg.portalId, member.name);
      }
    }
  }

  _handleClientDisconnectedFromHost(peerId) {
    const member = this.members.get(peerId);
    this.clientConnections.delete(peerId);
    this.members.delete(peerId);
    this._disposeRemoteAvatar(peerId);

    this._syncGameplayFlags();
    if (this.isHost()) {
      this.statusMessage = `HOSTING ROOM ${this.roomCode} // ${this.getSquadSize()}/${MAX_SQUAD_SIZE} SQUAD`;
      this._broadcastSquadStatesFromHost();
      if (this._roomDraftActive) {
        this._recomputeAndBroadcastForgeSync();
      }
      this._emitStatusChange();
      if (member && this.onBannerMessage) {
        this.onBannerMessage(`${member.name} DISCONNECTED`, '#ffb800');
      }
    }
  }

  _handleClientMessageFromHost(msg) {
    switch (msg.type) {
      case 'HOST_PING':
        this._sendToHost({ type: 'PONG' });
        break;
      case 'REQUEST_HELLO':
        this._sendToHost({
          type: 'JOIN_HELLO',
          name: this.localName,
          snapshot: this.combat.getNetworkStateSnapshot(),
        });
        break;
      case 'SQUAD_STATES':
        this._applySquadStates(msg.squad || []);
        break;
      case 'LAUNCH_RUN':
        this._resetDraftTrackingForNewRoom();
        if (this.combat.isDowned) {
          this.combat.reviveFromDowned(0.75, 1.0);
        }
        if (this.onRemoteLaunchRun && msg.room) {
          this.onRemoteLaunchRun(msg.room);
        }
        break;
      case 'RETURN_HUB':
        this._resetDraftTrackingForNewRoom();
        if (this.combat.isDowned) {
          this.combat.reviveFromDowned(1.0, 1.0);
        }
        if (this.onRemoteReturnHub) {
          this.onRemoteReturnHub(msg.summaryOutcome || null);
        }
        break;
      case 'ENEMY_SYNC':
        if (msg.snapshot) {
          this.enemies.applyHostSyncSnapshot(msg.snapshot);
        }
        break;
      case 'ENEMY_ATTACK_FX':
        if (msg.fx) {
          this.enemies.applyRemoteAttackFx(msg.fx);
        }
        break;
      case 'ENEMY_KILLED':
        if (msg.kill) {
          this.enemies.applyRemoteKill(msg.kill);
        }
        break;
      case 'PLAYER_SHOOT':
        if (msg.peerId && msg.peerId !== this.localPeerId && msg.shot) {
          this._playRemotePeerShot(msg.peerId, msg.shot);
        }
        break;
      case 'PLAYER_DIRECT_HIT':
        if (typeof msg.damage === 'number') {
          const src = msg.sourcePos
            ? new THREE.Vector3(msg.sourcePos.x, msg.sourcePos.y, msg.sourcePos.z)
            : null;
          this.combat.takePlayerDamage(msg.damage, src, false);
        }
        break;
      case 'OVERCLOCK_ACTIVATE':
        if (this.onRemoteOverclock) {
          this.onRemoteOverclock(msg.byName || 'SQUADMATE');
        }
        break;
      case 'CANISTER_DETONATE':
        if (msg.canisterId && this.onRemoteCanisterDetonate) {
          this.onRemoteCanisterDetonate(msg.canisterId);
        }
        break;
      case 'SUPPLY_CACHE_CLAIM':
        if (this.onRemoteSupplyCache) {
          this.onRemoteSupplyCache(msg.byName || 'SQUADMATE');
        }
        break;
      case 'ROOM_CLEAR':
        this._beginRoomDraftTracking();
        if (this.combat.isDowned) {
          this.combat.reviveFromDowned(0.5, 0.5);
        }
        if (this.onRemoteRoomClear) {
          this.onRemoteRoomClear(msg.depth);
        }
        break;
      case 'FORGE_SYNC':
        this._draftStatus = {
          active: true,
          readyCount: msg.readyCount || 0,
          totalCount: msg.totalCount || 1,
          allReady: Boolean(msg.allReady),
        };
        if (this.onDraftSyncUpdate) {
          this.onDraftSyncUpdate(this._draftStatus);
        }
        break;
      case 'PLAYER_REVIVED':
        if (msg.targetPeerId === this.localPeerId) {
          this.combat.reviveFromDowned(0.55, 0.5);
          if (this.onBannerMessage) {
            this.onBannerMessage(
              `REVIVED BY ${msg.reviverName || 'SQUADMATE'} — BACK IN THE FIGHT!`,
              '#00ff88'
            );
          }
        } else if (this.onBannerMessage) {
          const revivedMember = this.members.get(msg.targetPeerId);
          if (revivedMember) {
            this.onBannerMessage(
              `${revivedMember.name} REVIVED BY ${msg.reviverName || 'SQUAD'}!`,
              '#00ff88'
            );
          }
        }
        break;
      case 'SQUAD_WIPE':
        if (this.onSquadWipe) {
          this.onSquadWipe();
        } else {
          this.combat.forceSquadWipeDefeat();
        }
        break;
      case 'HOST_CLOSING':
        this.leaveSession(true);
        this.statusMessage = 'HOST ENDED SESSION';
        this._emitStatusChange();
        if (this.onRemoteReturnHub) this.onRemoteReturnHub();
        break;
      default:
        break;
    }
  }

  _playRemotePeerShot(peerId, shot) {
    const avatar = this.remoteAvatars.get(peerId);
    let muzzlePos = null;
    if (avatar) {
      avatar.fireImpulse = 1;
      muzzlePos = avatar.getMuzzleWorldPos();
    }
    this.combat.spawnRemotePeerShotFx(shot, muzzlePos);
  }

  _serializeSquadStates() {
    const out = [];
    for (const m of this.members.values()) {
      out.push({
        peerId: m.peerId,
        name: m.name,
        isHost: Boolean(m.isHost),
        slotIndex: m.slotIndex,
        accentColor: m.accentColor,
        draftReady: Boolean(m.draftReady),
        x: m.x,
        y: m.y,
        z: m.z,
        vx: m.vx || 0,
        vy: m.vy || 0,
        vz: m.vz || 0,
        yaw: m.yaw,
        pitch: m.pitch,
        isDashing: Boolean(m.isDashing),
        downed: Boolean(m.downed),
        isDead: Boolean(m.isDead),
        weaponId: m.weaponId,
        elementTint: m.elementTint,
        hp: m.hp,
        maxHp: m.maxHp,
        shield: m.shield,
        maxShield: m.maxShield,
        reviveProgress: Number((m.reviveProgress || 0).toFixed(2)),
      });
    }
    return out;
  }

  _broadcastSquadStatesFromHost() {
    if (!this.isHost() || this.clientConnections.size === 0) return;
    this._broadcastToClients({
      type: 'SQUAD_STATES',
      squad: this._serializeSquadStates(),
    });
  }

  _applySquadStates(squadList) {
    const seenIds = new Set();
    const prevCount = this.members.size;

    for (const item of squadList) {
      if (!item || !item.peerId) continue;
      seenIds.add(item.peerId);

      const existing = this.members.get(item.peerId);
      if (existing) {
        Object.assign(existing, item);
      } else {
        this.members.set(item.peerId, { ...item });
      }

      if (item.peerId === this.localPeerId) {
        this.combat.reviveProgress = item.reviveProgress || 0;
      } else {
        this._ensureAndSyncRemoteAvatar(item);
      }
    }

    for (const peerId of Array.from(this.members.keys())) {
      if (!seenIds.has(peerId)) {
        this.members.delete(peerId);
        this._disposeRemoteAvatar(peerId);
      }
    }

    this._syncGameplayFlags();
    if (this.members.size !== prevCount) {
      this.statusMessage = `${this.isHost() ? 'HOSTING' : 'LINKED'} ROOM ${this.roomCode} // ${this.getSquadSize()}/${MAX_SQUAD_SIZE} SQUAD`;
      this._emitStatusChange();
    }
  }

  _ensureAndSyncRemoteAvatar(member) {
    let entry = this.remoteAvatars.get(member.peerId);
    if (!entry) {
      const rigCtrl = createPlayerAvatarRig(
        member.accentColor || '#00f2ff',
        member.weaponId || 'PULSE_RIFLE'
      );
      rigCtrl.root.position.set(member.x || 0, member.y || 0, member.z || 0);
      rigCtrl.root.rotation.y = member.yaw || 0;
      this.avatarGroup.add(rigCtrl.root);

      entry = {
        ...rigCtrl,
        targetPos: new THREE.Vector3(member.x || 0, member.y || 0, member.z || 0),
        targetYaw: member.yaw || 0,
        targetPitch: member.pitch || 0,
        fireImpulse: 0,
        lastWeaponId: member.weaponId || 'PULSE_RIFLE',
        lastTint: member.elementTint || member.accentColor,
      };
      this.remoteAvatars.set(member.peerId, entry);
    }

    entry.targetPos.set(member.x || 0, member.y || 0, member.z || 0);
    entry.targetYaw = member.yaw || 0;
    entry.targetPitch = member.pitch || 0;

    if (member.weaponId && member.weaponId !== entry.lastWeaponId) {
      entry.lastWeaponId = member.weaponId;
      entry.setWeapon(member.weaponId);
    }
    if (member.elementTint && member.elementTint !== entry.lastTint) {
      entry.lastTint = member.elementTint;
      entry.setElementTint(member.elementTint);
    }
  }

  _disposeRemoteAvatar(peerId) {
    const entry = this.remoteAvatars.get(peerId);
    if (!entry) return;
    this.avatarGroup.remove(entry.root);
    entry.dispose();
    this.remoteAvatars.delete(peerId);
  }

  // --- Host-Authoritative World, Overclock, Draft & Portal Broadcasts ---

  broadcastLaunchRun(roomDescriptor) {
    if (!this.isHost()) return;
    this._resetDraftTrackingForNewRoom();
    for (const m of this.members.values()) {
      m.downed = false;
      m.reviveTimer = 0;
      m.reviveProgress = 0;
    }
    if (this.combat.isDowned) {
      this.combat.reviveFromDowned(0.75, 1.0);
    }
    this._broadcastToClients({
      type: 'LAUNCH_RUN',
      room: {
        ...roomDescriptor,
        playerCount: this.getSquadSize(),
        enemySnapshot: this.enemies.serializeSyncSnapshot(),
      },
    });
  }

  broadcastReturnToHub(summaryOutcome = null) {
    if (!this.isHost()) return;
    this._resetDraftTrackingForNewRoom();
    if (this.combat.isDowned) {
      this.combat.reviveFromDowned(1.0, 1.0);
    }
    this._broadcastToClients({
      type: 'RETURN_HUB',
      summaryOutcome,
    });
  }

  notifyOverclockActivated() {
    if (!this.isActiveSession()) return;
    if (this.isHost()) {
      this._broadcastToClients({
        type: 'OVERCLOCK_ACTIVATE',
        byName: this.localName,
      });
    } else if (this.isClient()) {
      this._sendToHost({ type: 'OVERCLOCK_ACTIVATE' });
    }
  }

  notifyCanisterDetonated(canisterId) {
    if (!this.isActiveSession() || !canisterId) return;
    if (this.isHost()) {
      this._broadcastToClients({
        type: 'CANISTER_DETONATE',
        canisterId,
      });
    } else if (this.isClient()) {
      this._sendToHost({ type: 'CANISTER_DETONATE', canisterId });
    }
  }

  notifySupplyCacheClaimed() {
    if (!this.isActiveSession()) return;
    if (this.isHost()) {
      this._broadcastToClients({
        type: 'SUPPLY_CACHE_CLAIM',
        byName: this.localName,
      });
    } else if (this.isClient()) {
      this._sendToHost({ type: 'SUPPLY_CACHE_CLAIM' });
    }
  }

  notifyHostRoomCleared(depth) {
    if (!this.isHost()) return;
    this._beginRoomDraftTracking();
    if (this.combat.isDowned) {
      this.combat.reviveFromDowned(0.5, 0.5);
    }
    for (const m of this.members.values()) {
      m.downed = false;
      m.reviveTimer = 0;
      m.reviveProgress = 0;
    }
    this._broadcastToClients({ type: 'ROOM_CLEAR', depth });
    this._recomputeAndBroadcastForgeSync();
  }

  _resetDraftTrackingForNewRoom() {
    this._roomDraftActive = false;
    this._localDraftReady = false;
    for (const m of this.members.values()) {
      m.draftReady = false;
    }
    this._draftStatus = {
      active: false,
      readyCount: 0,
      totalCount: this.getSquadSize(),
      allReady: false,
    };
  }

  _beginRoomDraftTracking() {
    this._roomDraftActive = true;
    this._localDraftReady = false;
    for (const m of this.members.values()) {
      m.draftReady = false;
    }
    this._draftStatus = {
      active: true,
      readyCount: 0,
      totalCount: this.getSquadSize(),
      allReady: false,
    };
  }

  notifyLocalDraftCompleted() {
    this._localDraftReady = true;
    if (!this.isActiveSession() || this.getSquadSize() <= 1) {
      const status = { active: false, readyCount: 1, totalCount: 1, allReady: true };
      this._draftStatus = status;
      return status;
    }

    if (this.isHost()) {
      const me = this.members.get(this.localPeerId);
      if (me) me.draftReady = true;
      return this._recomputeAndBroadcastForgeSync();
    }

    this._sendToHost({ type: 'DRAFT_READY' });
    // Optimistically reflect local pick until Host FORGE_SYNC arrives (~15ms)
    this._draftStatus = {
      active: true,
      readyCount: Math.min(this.getSquadSize(), (this._draftStatus.readyCount || 0) + 1),
      totalCount: this.getSquadSize(),
      allReady: false,
    };
    return this._draftStatus;
  }

  _recomputeAndBroadcastForgeSync() {
    const totalCount = this.getSquadSize();
    let readyCount = 0;
    for (const m of this.members.values()) {
      if (m.draftReady) readyCount += 1;
    }
    const allReady = readyCount >= totalCount;
    this._draftStatus = {
      active: !allReady,
      readyCount,
      totalCount,
      allReady,
    };
    if (allReady) {
      this._roomDraftActive = false;
    }

    this._broadcastToClients({
      type: 'FORGE_SYNC',
      readyCount,
      totalCount,
      allReady,
    });

    if (this.onDraftSyncUpdate) {
      this.onDraftSyncUpdate(this._draftStatus);
    }
    return this._draftStatus;
  }

  requestPortalAction(portalId) {
    if (!this.isClient()) return;
    this._sendToHost({
      type: 'PORTAL_REQUEST',
      portalId,
    });
    if (this.onBannerMessage) {
      this.onBannerMessage('SIGNALED SQUAD LEADER AT RIFT PORTAL!', '#00f2ff');
    }
  }

  // --- Authoritative Co-op Downed / 3m 3.0s Revive & Squad Wipe Evaluation ---

  _updateHostRevivesAndSquadWipe(dt) {
    if (!this.isHost() || this.getSquadSize() < 2) {
      this._squadWipeDebounce = 0;
      return;
    }
    if (!this._isInDungeonRoom()) {
      this._squadWipeDebounce = 0;
      return;
    }

    const squad = Array.from(this.members.values());
    const allDownOrDead = squad.length > 0 && squad.every((m) => m.downed || m.isDead);

    if (allDownOrDead) {
      this._squadWipeDebounce += dt;
      if (this._squadWipeDebounce >= 0.35) {
        this._squadWipeDebounce = -999; // Fire once per room
        this._broadcastToClients({ type: 'SQUAD_WIPE' });
        if (this.onSquadWipe) {
          this.onSquadWipe();
        } else {
          this.combat.forceSquadWipeDefeat();
        }
      }
      return;
    }
    this._squadWipeDebounce = 0;

    for (const downedMember of squad) {
      if (!downedMember.downed || downedMember.isDead) {
        downedMember.reviveTimer = 0;
        downedMember.reviveProgress = 0;
        continue;
      }

      let nearestReviver = null;
      let nearestDist = Infinity;

      for (const helper of squad) {
        if (helper.peerId === downedMember.peerId || helper.downed || helper.isDead) continue;
        const dx = (helper.x || 0) - (downedMember.x || 0);
        const dy = (helper.y || 0) - (downedMember.y || 0);
        const dz = (helper.z || 0) - (downedMember.z || 0);
        const horizDist = Math.hypot(dx, dz);
        if (horizDist <= REVIVE_RADIUS && Math.abs(dy) <= 2.4 && horizDist < nearestDist) {
          nearestDist = horizDist;
          nearestReviver = helper;
        }
      }

      if (nearestReviver) {
        downedMember.reviveTimer = Math.min(
          REVIVE_DURATION,
          (downedMember.reviveTimer || 0) + dt
        );
      } else {
        downedMember.reviveTimer = Math.max(
          0,
          (downedMember.reviveTimer || 0) - dt * 1.35
        );
      }

      downedMember.reviveProgress = Math.min(
        1,
        (downedMember.reviveTimer || 0) / REVIVE_DURATION
      );

      if (downedMember.peerId === this.localPeerId) {
        this.combat.reviveProgress = downedMember.reviveProgress;
      }

      if (downedMember.reviveTimer >= REVIVE_DURATION && nearestReviver) {
        downedMember.downed = false;
        downedMember.reviveTimer = 0;
        downedMember.reviveProgress = 0;

        if (downedMember.peerId === this.localPeerId) {
          this.combat.reviveFromDowned(0.55, 0.5);
          if (this.onBannerMessage) {
            this.onBannerMessage(
              `REVIVED BY ${nearestReviver.name} — BACK IN THE FIGHT!`,
              '#00ff88'
            );
          }
        } else if (this.onBannerMessage) {
          this.onBannerMessage(
            `${downedMember.name} REVIVED BY ${nearestReviver.name}!`,
            '#00ff88'
          );
        }

        this._broadcastToClients({
          type: 'PLAYER_REVIVED',
          targetPeerId: downedMember.peerId,
          reviverName: nearestReviver.name,
        });
      }
    }
  }

  _computeLocalReviveBanner() {
    if (!this.isActiveSession() || this.getSquadSize() < 2) {
      this._reviveBannerState = null;
      return;
    }

    if (this.combat.isDowned) {
      const pct = Math.round((this.combat.reviveProgress || 0) * 100);
      this._reviveBannerState = {
        mode: 'DOWNED',
        label:
          pct > 1
            ? `SQUADMATE REVIVING YOU... ${pct}%`
            : 'HULL DOWNED — CRAWL TO SQUADMATE (3M REVIVE RING)',
        progress: this.combat.reviveProgress || 0,
        color: pct > 1 ? '#00ff88' : '#ff3d57',
      };
      return;
    }

    // Check if local player is standing inside (or near) a downed teammate's 3m revive ring
    let helpingMember = null;
    let distantDownedMember = null;
    let distantDownedMeters = Infinity;

    for (const m of this.members.values()) {
      if (m.peerId === this.localPeerId || !m.downed) continue;
      const horizDist = Math.hypot(
        this.combat.position.x - (m.x || 0),
        this.combat.position.z - (m.z || 0)
      );
      const vertDist = Math.abs(this.combat.position.y - (m.y || 0));
      if (horizDist <= REVIVE_RADIUS && vertDist <= 2.4) {
        helpingMember = m;
        break;
      }
      if (horizDist < distantDownedMeters) {
        distantDownedMeters = horizDist;
        distantDownedMember = m;
      }
    }

    if (helpingMember) {
      const prog = helpingMember.reviveProgress || 0;
      this._reviveBannerState = {
        mode: 'REVIVING',
        label: `REVIVING ${helpingMember.name}... ${Math.round(prog * 100)}%`,
        progress: prog,
        color: '#00ff88',
      };
    } else if (distantDownedMember) {
      this._reviveBannerState = {
        mode: 'ALLY_DOWN',
        label: `${distantDownedMember.name} DOWNED (${Math.round(distantDownedMeters)}M) — STAND IN 3M RING TO REVIVE`,
        progress: distantDownedMember.reviveProgress || 0,
        color: '#ffb800',
      };
    } else {
      this._reviveBannerState = null;
    }
  }

  /**
   * Main per-frame network tick:
   * - Updates local member snapshot & Host revive/squad-wipe checks
   * - Broadcasts 20Hz `PLAYER_STATE` / `SQUAD_STATES` / `ENEMY_SYNC`
   * - Smoothly interpolates all remote 3D Breacher avatars & floating HUD bars
   */
  update(dt, elapsed) {
    if (!this.isActiveSession()) return;

    // 1. Refresh local player's entry in squad map
    const me = this.members.get(this.localPeerId);
    if (me) {
      const snap = this.combat.getNetworkStateSnapshot();
      Object.assign(me, snap);
      me.name = this.localName;
    }

    // 2. Host authoritative downed-revive & squad-wipe check
    if (this.isHost()) {
      this._updateHostRevivesAndSquadWipe(dt);
    }

    // 3. ~20Hz network packet dispatch
    this._syncAccum += dt;
    if (this._syncAccum >= STATE_SYNC_INTERVAL) {
      this._syncAccum = 0;

      if (this.isHost()) {
        this._broadcastSquadStatesFromHost();
        if (this._isInDungeonRoom() && this.clientConnections.size > 0) {
          this._broadcastToClients({
            type: 'ENEMY_SYNC',
            snapshot: this.enemies.serializeSyncSnapshot(),
          });
        }
      } else if (this.isClient()) {
        this._sendToHost({
          type: 'PLAYER_STATE',
          name: this.localName,
          state: this.combat.getNetworkStateSnapshot(),
        });
      }
    }

    // 3.5 Ensure every remote squadmate has a live 3D Breacher avatar on both Host & Clients
    for (const m of this.members.values()) {
      if (m.peerId !== this.localPeerId) {
        this._ensureAndSyncRemoteAvatar(m);
      }
    }
    for (const peerId of Array.from(this.remoteAvatars.keys())) {
      if (!this.members.has(peerId) || peerId === this.localPeerId) {
        this._disposeRemoteAvatar(peerId);
      }
    }

    // 4. Smoothly interpolate 3D Breacher avatars for remote squadmates
    for (const [peerId, avatar] of this.remoteAvatars.entries()) {
      const member = this.members.get(peerId);
      if (!member) continue;

      if (member.peerId !== this.localPeerId) {
        avatar.targetPos.set(member.x || 0, member.y || 0, member.z || 0);
        avatar.targetYaw = member.yaw || 0;
        avatar.targetPitch = member.pitch || 0;
      }

      const prevPos = avatar.root.position.clone();
      if (avatar.root.position.distanceToSquared(avatar.targetPos) > 144) {
        avatar.root.position.copy(avatar.targetPos);
      } else {
        avatar.root.position.lerp(avatar.targetPos, Math.min(1, dt * 15));
      }

      let dyaw = avatar.targetYaw - avatar.root.rotation.y;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      avatar.root.rotation.y += dyaw * Math.min(1, dt * 16);

      const horizSpeed =
        Math.hypot(
          avatar.root.position.x - prevPos.x,
          avatar.root.position.z - prevPos.z
        ) / Math.max(0.001, dt);

      avatar.updateHud({
        name: member.name,
        hp: member.hp ?? 100,
        maxHp: member.maxHp ?? 100,
        shield: member.shield ?? 75,
        maxShield: member.maxShield ?? 75,
        downed: Boolean(member.downed),
        reviveProgress: member.reviveProgress || 0,
        isHost: Boolean(member.isHost),
      });

      avatar.update(
        {
          time: elapsed,
          moveSpeed: Math.min(1.5, horizSpeed / 7.5),
          isDashing: Boolean(member.isDashing),
          aimPitch: avatar.targetPitch || 0,
          downed: Boolean(member.downed),
          reviveProgress: member.reviveProgress || 0,
          fireImpulse: avatar.fireImpulse || 0,
        },
        dt
      );
      avatar.fireImpulse = 0;
    }

    this._computeLocalReviveBanner();
  }

  _sendToHost(payload) {
    if (this.hostConnection && this.hostConnection.open) {
      try {
        this.hostConnection.send(payload);
      } catch (_) {}
    }
  }

  _broadcastToClients(payload, excludePeerId = null) {
    for (const [peerId, conn] of this.clientConnections.entries()) {
      if (peerId === excludePeerId) continue;
      if (conn && conn.open) {
        try {
          conn.send(payload);
        } catch (_) {}
      }
    }
  }

  _emitStatusChange() {
    // Update 3D Hub Squad Co-op Terminal sign if currently in Nexus Station
    if (this.world.hubController && typeof this.world.hubController.setCoopStatusLines === 'function') {
      if (this.isActiveSession()) {
        this.world.hubController.setCoopStatusLines([
          `SQUAD ROOM: ${this.roomCode} (${this.getSquadSize()}/4)`,
          '[E] INVITE LINK / SQUAD ROSTER',
        ]);
      } else {
        this.world.hubController.setCoopStatusLines([
          'SQUAD CO-OP TERMINAL',
          '[E] HOST OR JOIN 2-4P SQUAD',
        ]);
      }
    }
    if (this.onStatusChange) {
      this.onStatusChange({
        role: this.role,
        status: this.status,
        statusMessage: this.statusMessage,
        roomCode: this.roomCode,
        squadSize: this.getSquadSize(),
        squad: this.getSquadList(),
        inviteUrl: this.getInviteUrl(),
      });
    }
  }
}
