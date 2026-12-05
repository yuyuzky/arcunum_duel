import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  getDatabase,
  ref,
  set,
  update,
  remove,
  push,
  get,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onDisconnect,
  runTransaction,
  query,
  limitToLast,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-database.js';
import { FIREBASE_CONFIG, isFirebaseConfigured, sanitizePlayerName } from './firebaseConfig.js';
import { CONFIG } from '../config.js';
import { normalizeElementId, getDefaultElementId } from '../elements/index.js';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return `p_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

// 決定論的プレイヤー順（joinedAt昇順、同値ならID昇順）
export function sortPlayersDeterministically(playersObj) {
  return Object.values(playersObj || {}).sort((a, b) => {
    const timeDiff = (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0);
    if (timeDiff !== 0) return timeDiff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

// GM観戦者を除外した対戦プレイヤー一覧を取得
export function getCombatPlayers(playersObj) {
  return sortPlayersDeterministically(playersObj).filter((p) => (p.role || 'player') !== 'gm');
}

// GM観戦者一覧を取得
export function getGmSpectators(playersObj) {
  return sortPlayersDeterministically(playersObj).filter((p) => (p.role || 'player') === 'gm');
}

// 対戦プレイヤーのみを対象にチーム割り当て（GMは常に 'spectator'）
export function computeTeamsForRoster(players, mode) {
  const sorted = sortPlayersDeterministically(players);
  const assignments = {};
  let combatIdx = 0;

  sorted.forEach((p) => {
    if ((p.role || 'player') === 'gm') {
      assignments[p.id] = 'spectator';
      return;
    }
    if (mode === '2v2') {
      assignments[p.id] = combatIdx % 2 === 0 ? 'A' : 'B';
    } else {
      assignments[p.id] = 'solo';
    }
    combatIdx += 1;
  });

  return assignments;
}

export class MultiplayerManager {
  constructor() {
    this.clientId = generateClientId();
    this.onlineEnabled = isFirebaseConfigured(FIREBASE_CONFIG);
    this.db = null;

    this.currentRoomCode = null;
    this.roomData = null;
    this.roomUnsubscribe = null;
    this.roomListUnsubscribe = null;
    this._roomListCallback = null;
    this._roomListPaused = false;

    // roomLive/{code} の差分リスナー解除ハンドル群
    this.statesUnsubs = [];
    this.eventsUnsubscribe = null;
    this.offsetUnsubscribe = null;
    this.disconnectPlayerRef = null;
    this.disconnectStateRef = null;

    // Firebaseサーバー時刻とローカル時計の差分（ms）
    this.serverTimeOffsetMs = 0;

    this.remoteStates = new Map();
    this.appliedEventIds = new Set();
    this._localStateSeq = 0;
    this.lastAcceptedStateSeq = new Map();
    this.lastStateSendAt = 0;
    this.activeMatchRevision = 0;
    this.activeRoundNum = 1;
    this._prevPlayerIds = new Set();
    this._prevHostId = null;
    this._migratingHost = false;

    this.localRoom = null;

    this.onRoomChange = null;
    this.onRoomListChange = null;
    this.onRemoteStateUpdate = null;
    this.onCombatEvent = null;
    this.onPlayerDisconnected = null;
    this.onHostMigrated = null;
    this.onError = null;

    if (this.onlineEnabled) {
      const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
      this.db = getDatabase(app);
      this._subscribeServerTimeOffset();
    }
  }

  _subscribeServerTimeOffset() {
    if (!this.db) return;
    const offsetRef = ref(this.db, '.info/serverTimeOffset');
    this.offsetUnsubscribe = onValue(offsetRef, (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && Number.isFinite(val)) {
        this.serverTimeOffsetMs = val;
      }
    });
  }

  // 全端末共通の推定サーバー時刻（ms）
  getServerTimeMs() {
    return Date.now() + this.serverTimeOffsetMs;
  }

  isHost() {
    const room = this._getActiveRoom();
    return Boolean(room && room.hostId && String(room.hostId) === String(this.clientId));
  }

  isLocalGmSpectator() {
    const room = this._getActiveRoom();
    const me = room?.players?.[this.clientId];
    return Boolean(me && (me.role || 'player') === 'gm');
  }

  isOnlineMatchActive() {
    const room = this._getActiveRoom();
    if (!this.onlineEnabled || !this.currentRoomCode || !room) return false;
    return room.status === 'playing';
  }

  getActiveRoom() {
    return this._getActiveRoom();
  }

  _getActiveRoom() {
    return this.onlineEnabled ? this.roomData : this.localRoom;
  }

  _emitError(msg) {
    if (typeof this.onError === 'function') {
      this.onError(msg);
    }
  }

  _emitRoomChange() {
    if (typeof this.onRoomChange === 'function') {
      this.onRoomChange(this._getActiveRoom());
    }
  }

  resetMatchSyncCache(revision = null, roundNum = 1) {
    this.appliedEventIds.clear();
    this.remoteStates.clear();
    this.lastAcceptedStateSeq.clear();
    this.lastStateSendAt = 0;
    if (typeof revision === 'number') {
      this.activeMatchRevision = revision;
    }
    if (typeof roundNum === 'number') {
      this.activeRoundNum = roundNum;
    }
  }

  /**
   * 試合中はロビー一覧購読を止めて不要な通信と裏DOM再描画をゼロにする
   */
  pauseRoomListSubscription() {
    this._roomListPaused = true;
    if (this.roomListUnsubscribe) {
      this.roomListUnsubscribe();
      this.roomListUnsubscribe = null;
    }
  }

  resumeRoomListSubscription() {
    this._roomListPaused = false;
    if (this._roomListCallback && !this.roomListUnsubscribe) {
      this.subscribeRoomList(this._roomListCallback);
    }
  }

  subscribeRoomList(callback) {
    this.onRoomListChange = callback;
    this._roomListCallback = callback;
    if (!this.onlineEnabled) {
      callback([]);
      return () => {};
    }
    if (this._roomListPaused) {
      return () => {};
    }
    if (this.roomListUnsubscribe) {
      this.roomListUnsubscribe();
      this.roomListUnsubscribe = null;
    }

    const roomsQuery = query(ref(this.db, 'rooms'), limitToLast(20));
    this.roomListUnsubscribe = onValue(
      roomsQuery,
      (snapshot) => {
        const raw = snapshot.val() || {};
        const list = Object.entries(raw)
          .map(([code, data]) => {
            const playersObj = data?.players || {};
            const combatCount = getCombatPlayers(playersObj).length;
            const gmCount = getGmSpectators(playersObj).length;
            const totalCount = Object.keys(playersObj).length;
            const maxCombat = Math.min(
              CONFIG.MAX_COMBAT_PLAYERS,
              Math.max(CONFIG.MIN_PLAYERS, Number(data?.maxPlayers) || CONFIG.MAX_COMBAT_PLAYERS)
            );
            return {
              code,
              status: data?.status || 'lobby',
              mode: data?.mode || '1v1',
              stageId: data?.stageId || 'canyon_sanctuary',
              combatCount,
              gmCount,
              playerCount: totalCount,
              maxPlayers: maxCombat,
              hostName: data?.hostName || 'HOST',
            };
          })
          .filter(
            (r) =>
              r.status === 'lobby' &&
              r.playerCount > 0 &&
              (r.combatCount < r.maxPlayers || r.gmCount < CONFIG.MAX_GM_SPECTATORS)
          );
        if (typeof this.onRoomListChange === 'function') {
          this.onRoomListChange(list);
        }
      },
      (err) => {
        this._emitError(`ルーム一覧の取得に失敗しました: ${err.message}`);
      }
    );

    return () => {
      if (this.roomListUnsubscribe) {
        this.roomListUnsubscribe();
        this.roomListUnsubscribe = null;
      }
    };
  }

  async createRoom({ playerName, stageId, mode, maxPlayers, elementId, role = 'player' }) {
    const safeName = sanitizePlayerName(playerName);
    const safeElement = normalizeElementId(elementId || getDefaultElementId());
    const safeRole = role === 'gm' ? 'gm' : 'player';
    const clampedMax = Math.min(
      CONFIG.MAX_COMBAT_PLAYERS,
      Math.max(CONFIG.MIN_PLAYERS, Number(maxPlayers) || CONFIG.MAX_COMBAT_PLAYERS)
    );
    const safeMode = ['1v1', 'ffa', '2v2'].includes(mode) ? mode : '1v1';
    const code = generateRoomCode();
    const nowServer = this.getServerTimeMs();

    const initialPlayers = {
      [this.clientId]: {
        id: this.clientId,
        name: safeName,
        role: safeRole,
        ready: true,
        team: safeRole === 'gm' ? 'spectator' : safeMode === '2v2' ? 'A' : 'solo',
        elementId: safeElement,
        joinedAt: nowServer,
      },
    };

    const roomPayload = {
      code,
      hostId: this.clientId,
      hostName: safeName,
      status: 'lobby',
      stageId,
      mode: safeMode,
      maxPlayers: clampedMax,
      matchRevision: 0,
      matchState: null,
      players: initialPlayers,
      createdAt: nowServer,
    };

    await this.leaveRoom();
    this.currentRoomCode = code;
    this._prevPlayerIds = new Set([this.clientId]);
    this._prevHostId = this.clientId;
    this.resetMatchSyncCache(0, 1);

    if (!this.onlineEnabled) {
      this.localRoom = roomPayload;
      this._emitRoomChange();
      return roomPayload;
    }

    const roomRef = ref(this.db, `rooms/${code}`);
    const playerRef = ref(this.db, `rooms/${code}/players/${this.clientId}`);
    const stateRef = ref(this.db, `roomLive/${code}/states/${this.clientId}`);

    await set(roomRef, roomPayload);

    // ホスト切断で部屋を強制終了せず、自ノードのみ削除して最古参へ自動移譲
    this.disconnectPlayerRef = onDisconnect(playerRef);
    this.disconnectStateRef = onDisconnect(stateRef);
    await this.disconnectPlayerRef.remove();
    await this.disconnectStateRef.remove();

    this._attachRoomListener(code);
    this._attachMatchChannels(code);
    return roomPayload;
  }

  async joinRoom(roomCode, { playerName, elementId }) {
    const normalizedCode = String(roomCode || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);

    if (!normalizedCode) {
      this._emitError('ルームコードを入力してください。');
      return null;
    }

    if (!this.onlineEnabled) {
      this._emitError('Firebase未設定のため、新規ルーム作成またはローカル対戦をご利用ください。');
      return null;
    }

    const roomRef = ref(this.db, `rooms/${normalizedCode}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
      this._emitError(`ルーム「${normalizedCode}」が見つかりません。`);
      return null;
    }

    const room = snap.val();
    const players = room.players || {};
    const maxCombat = Math.min(
      CONFIG.MAX_COMBAT_PLAYERS,
      Math.max(CONFIG.MIN_PLAYERS, Number(room.maxPlayers) || CONFIG.MAX_COMBAT_PLAYERS)
    );
    const combatCount = getCombatPlayers(players).length;
    const gmCount = getGmSpectators(players).length;

    if (room.status !== 'lobby') {
      this._emitError('このルームはすでに試合中または終了しています。');
      return null;
    }
    if (!players[this.clientId] && combatCount >= maxCombat && gmCount >= CONFIG.MAX_GM_SPECTATORS) {
      this._emitError(`ルームが満員（対戦${maxCombat}人＋GM${CONFIG.MAX_GM_SPECTATORS}人）です。`);
      return null;
    }

    // 対戦枠が空いていれば 'player'、満員でGM枠が空いていれば 'gm' で自動入室
    const assignedRole = combatCount < maxCombat ? 'player' : 'gm';

    await this.leaveRoom();
    this.currentRoomCode = normalizedCode;
    this.resetMatchSyncCache(room.matchRevision || 0, 1);

    const safeName = sanitizePlayerName(playerName);
    const safeElement = normalizeElementId(elementId || getDefaultElementId());
    const nextPlayers = {
      ...players,
      [this.clientId]: {
        id: this.clientId,
        name: safeName,
        role: assignedRole,
        ready: assignedRole === 'gm',
        team: assignedRole === 'gm' ? 'spectator' : 'solo',
        elementId: safeElement,
        joinedAt: this.getServerTimeMs(),
      },
    };
    const teams = computeTeamsForRoster(nextPlayers, room.mode || '1v1');
    for (const pid of Object.keys(nextPlayers)) {
      nextPlayers[pid].team = teams[pid] || 'solo';
    }

    this._prevPlayerIds = new Set(Object.keys(nextPlayers));
    this._prevHostId = room.hostId || null;

    const playerRef = ref(this.db, `rooms/${normalizedCode}/players/${this.clientId}`);
    const stateRef = ref(this.db, `roomLive/${normalizedCode}/states/${this.clientId}`);
    await update(roomRef, { players: nextPlayers });

    this.disconnectPlayerRef = onDisconnect(playerRef);
    this.disconnectStateRef = onDisconnect(stateRef);
    await this.disconnectPlayerRef.remove();
    await this.disconnectStateRef.remove();

    this._attachRoomListener(normalizedCode);
    this._attachMatchChannels(normalizedCode);
    return this._getActiveRoom();
  }

  /**
   * ホスト不在を検知したら runTransaction で最古参参加者（GM含む）へホスト権限を安全に自動引き継ぎ
   */
  async _attemptHostMigration(code) {
    if (!this.onlineEnabled || !code || this._migratingHost) return;
    this._migratingHost = true;
    try {
      const roomRef = ref(this.db, `rooms/${code}`);
      await runTransaction(roomRef, (current) => {
        if (!current) return current;
        const players = current.players || {};
        const sorted = sortPlayersDeterministically(players);
        if (sorted.length === 0) return null;
        if (current.hostId && players[current.hostId]) return current;
        const newHost = sorted[0];
        current.hostId = newHost.id;
        current.hostName = sanitizePlayerName(newHost.name, 'HOST');
        if (current.players[newHost.id]) {
          current.players[newHost.id].ready = true;
        }
        return current;
      });
    } catch (_) {
      // 競合時は次の onValue で再判定
    } finally {
      this._migratingHost = false;
    }
  }

  _attachRoomListener(code) {
    if (this.roomUnsubscribe) {
      this.roomUnsubscribe();
      this.roomUnsubscribe = null;
    }
    const roomRef = ref(this.db, `rooms/${code}`);
    this.roomUnsubscribe = onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) {
        this.roomData = null;
        this._emitRoomChange();
        return;
      }
      const data = snapshot.val();
      const players = data.players || {};
      const currentIds = new Set(Object.keys(players));

      // 離脱プレイヤー検知
      if (this.roomData && this.roomData.players) {
        for (const prevId of this._prevPlayerIds) {
          if (!currentIds.has(prevId) && prevId !== this.clientId) {
            const departed = this.roomData.players[prevId];
            this.remoteStates.delete(prevId);
            if (typeof this.onPlayerDisconnected === 'function') {
              this.onPlayerDisconnected(prevId, departed, { ...data, code });
            }
          }
        }
      }

      // ホストが消えていたら即自動マイグレーション
      if (!players[data.hostId] && currentIds.size > 0) {
        this._attemptHostMigration(code);
      }

      if (this._prevHostId && data.hostId && this._prevHostId !== data.hostId && players[data.hostId]) {
        if (typeof this.onHostMigrated === 'function') {
          this.onHostMigrated(data.hostId, players[data.hostId], { ...data, code });
        }
      }

      this._prevPlayerIds = currentIds;
      this._prevHostId = data.hostId || null;
      this.roomData = { ...data, code };
      this._emitRoomChange();
    });
  }

  /**
   * オンライン軽量化の要：
   * - 高頻度座標・イベントを rooms/{code} から完全分離した roomLive/{code} で購読
   * - states は onChildAdded / onChildChanged / onChildRemoved で更新されたプレイヤー単体のみ反映
   *   （他人の移動で別プレイヤーの _recvPerf や補間がリセット・巻き戻りする現象を根絶）
   */
  _attachMatchChannels(code) {
    this._detachMatchChannels();
    this.remoteStates.clear();
    this.appliedEventIds.clear();
    this.lastAcceptedStateSeq.clear();

    const statesRef = ref(this.db, `roomLive/${code}/states`);

    const handleChildState = (snapshot) => {
      const pid = snapshot.key;
      const st = snapshot.val();
      if (!pid || pid === this.clientId || !st) return;
      if (st.role === 'gm') return;
      if (typeof st.matchRevision === 'number' && st.matchRevision !== this.activeMatchRevision) {
        return;
      }
      if (typeof st.roundNum === 'number' && st.roundNum !== this.activeRoundNum) {
        return;
      }
      const incomingSeq = typeof st.stateSeq === 'number' ? st.stateSeq : 0;
      const prevSeq = this.lastAcceptedStateSeq.get(pid) || 0;
      if (incomingSeq > 0 && incomingSeq < prevSeq) {
        return;
      }
      if (incomingSeq > 0) this.lastAcceptedStateSeq.set(pid, incomingSeq);
      this.remoteStates.set(pid, { ...st, _recvPerf: performance.now() });
      if (typeof this.onRemoteStateUpdate === 'function') {
        this.onRemoteStateUpdate(this.remoteStates);
      }
    };

    const unsubAdd = onChildAdded(statesRef, handleChildState);
    const unsubChg = onChildChanged(statesRef, handleChildState);
    const unsubRem = onChildRemoved(statesRef, (snapshot) => {
      const pid = snapshot.key;
      if (pid) {
        this.remoteStates.delete(pid);
        this.lastAcceptedStateSeq.delete(pid);
      }
    });
    this.statesUnsubs = [unsubAdd, unsubChg, unsubRem];

    // 時計ズレ耐性：Date.now() のクロス端末比較は一切行わず、matchRevision + roundNum + eventId で厳密フィルタ
    const eventsRef = ref(this.db, `roomLive/${code}/events`);
    this.eventsUnsubscribe = onChildAdded(eventsRef, (snapshot) => {
      const ev = snapshot.val();
      if (!ev || !ev.eventId) return;
      if (ev.senderId === this.clientId) return;
      if (typeof ev.matchRevision === 'number' && ev.matchRevision !== this.activeMatchRevision) return;
      if (typeof ev.roundNum === 'number' && ev.roundNum !== this.activeRoundNum) return;
      if (this.appliedEventIds.has(ev.eventId)) return;

      this.appliedEventIds.add(ev.eventId);
      if (typeof this.onCombatEvent === 'function') {
        this.onCombatEvent(ev);
      }
    });
  }

  _detachMatchChannels() {
    if (this.statesUnsubs.length > 0) {
      this.statesUnsubs.forEach((fn) => {
        try { fn(); } catch (_) {}
      });
      this.statesUnsubs = [];
    }
    if (this.eventsUnsubscribe) {
      this.eventsUnsubscribe();
      this.eventsUnsubscribe = null;
    }
    this.remoteStates.clear();
    this.appliedEventIds.clear();
    this.lastAcceptedStateSeq.clear();
  }

  // 30Hz（33ms間隔）で自機状態を roomLive/{code}/states/{id} へ送信（GM観戦者は一切送信しない）
  sendLocalFighterState(fighter, force = false) {
    if (!this.onlineEnabled || !this.currentRoomCode || !fighter) return 0;
    if (this.isLocalGmSpectator()) return 0;

    const now = performance.now();
    if (!force && now - this.lastStateSendAt < 33) return this._localStateSeq;
    this.lastStateSendAt = now;
    const seq = ++this._localStateSeq;

    const wn = fighter.wallNormal;
    const payload = {
      id: this.clientId,
      stateSeq: seq,
      name: fighter.name,
      team: fighter.team || 'solo',
      theme: fighter.theme || 'blue',
      elementId: normalizeElementId(fighter.elementId),
      matchRevision: this.activeMatchRevision,
      roundNum: this.activeRoundNum,
      px: Number(fighter.position.x.toFixed(3)),
      py: Number(fighter.position.y.toFixed(3)),
      pz: Number(fighter.position.z.toFixed(3)),
      vx: Number(fighter.velocity.x.toFixed(3)),
      vy: Number(fighter.velocity.y.toFixed(3)),
      vz: Number(fighter.velocity.z.toFixed(3)),
      yaw: Number(fighter.yaw.toFixed(4)),
      pitch: Number(fighter.pitch.toFixed(4)),
      hp: Math.max(0, Math.round(fighter.hp)),
      energy: Math.max(0, Math.round(fighter.energy)),
      onGround: Boolean(fighter.onGround),
      isSliding: Boolean(fighter.isSliding),
      isWallRunning: Boolean(fighter.isWallRunning),
      wallNx: wn ? Number(wn.x.toFixed(2)) : 0,
      wallNz: wn ? Number(wn.z.toFixed(2)) : 0,
      isHovering: Boolean(fighter.isHovering),
      isCharging: Boolean(fighter.isCharging),
      chargeRatio: Number((fighter.chargeRatio || 0).toFixed(2)),
      isBarrierActive: Boolean(fighter.isBarrierActive),
      isSlamDiving: Boolean(fighter.isSlamDiving),
      isRockRushing: Boolean(fighter.isRockRushing),
      forestBuffTimer: Number((fighter.forestBuffTimer || 0).toFixed(2)),
      windBuffTimer: Number((fighter.windBuffTimer || 0).toFixed(2)),
      isStealthed: Boolean(fighter.isStealthed),
      isHookReeling: Boolean(fighter.isHookReeling),
      isHookAiming: Boolean(fighter.isHookAiming),
      iceKatanaDrawn: Boolean(fighter.iceKatanaDrawn),
      lightningHasSpear: Boolean(fighter.lightningHasSpear),
      lightningSpearState: fighter.lightningSpearState || 'held',
      isLightningAiming: Boolean(fighter.isLightningAiming),
      isLightningGuarding: Boolean(fighter.isLightningGuarding),
      lightningBuffTimer: Number((fighter.lightningBuffTimer || 0).toFixed(2)),
      darkBuffTimer: Number((fighter.darkBuffTimer || 0).toFixed(2)),
      darkBlackHoleTimer: Number((fighter.darkBlackHoleTimer || 0).toFixed(2)),
      darkScytheHoldTimer: Number((fighter.darkScytheHoldTimer || 0).toFixed(2)),
      darkReloadTimer: Number((fighter.darkReloadTimer || 0).toFixed(2)),
      isFireRushing: Boolean(fighter.isFireRushing),
      fireRushEmpowered: Boolean(fighter.fireRushEmpowered),
      fireRushBuffTimer: Number((fighter.fireRushBuffTimer || 0).toFixed(2)),
      isFireFlying: Boolean(fighter.isFireFlying),
      isBlastAiming: Boolean(fighter.isBlastAiming || fighter.isBlastScatterAiming),
      isBlastAccelAiming: Boolean(fighter.isBlastAccelAiming),
      blastCastHand: fighter.blastCastHand || 'left',
      isBlastUltChanneling: Boolean(fighter.isBlastUltChanneling),
      blastUltProgress: Number((fighter.blastUltProgress || 0).toFixed(2)),
      fireBackstepTimer: Number((fighter.fireBackstepTimer || 0).toFixed(2)),
      iceComboStep: fighter.iceComboStep || 1,
      iceSlashSeq: fighter.iceSlashSeq || 0,
      kunaiThrowSeq: fighter.kunaiThrowSeq || 0,
      isPoisoned: Boolean((fighter.poisonTimer || 0) > 0),
      isParalyzed: Boolean((fighter.paralyzeTimer || 0) > 0),
      isVenomed: Boolean((fighter.venomTicksRemaining || 0) > 0),
      isBeastMode: Boolean(fighter.isBeastMode),
      beastDrummingTimer: Number((fighter.beastDrummingTimer || 0).toFixed(2)),
      isBeastGuarding: Boolean(fighter.isBeastGuarding),
      isBeastLeaping: Boolean(fighter.isBeastLeaping),
      beastBirdFiring: Boolean(fighter.beastBirdFiring),
      beastSnakeTimer: Number((fighter.beastSnakeTimer || 0).toFixed(2)),
      beastPunchSeq: fighter.beastPunchSeq || 0,
      beastPunchStep: fighter.beastPunchStep || 0,
      dashTimer: Number((fighter.dashTimer || 0).toFixed(2)),
      boltSeq: fighter.boltFiredSeq || 0,
      homingSeq: fighter.homingFiredSeq || 0,
      ts: this.getServerTimeMs(),
    };

    set(ref(this.db, `roomLive/${this.currentRoomCode}/states/${this.clientId}`), payload).catch(() => {});
    return seq;
  }

  // GM観戦者は戦闘イベントを発行しない
  sendCombatEvent(eventPayload) {
    if (!this.onlineEnabled || !this.currentRoomCode || !eventPayload) return;
    if (this.isLocalGmSpectator()) return;

    const eventId =
      eventPayload.eventId ||
      `${this.clientId}_${this.activeMatchRevision}_${this.activeRoundNum}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.appliedEventIds.add(eventId);

    const eventsRef = ref(this.db, `roomLive/${this.currentRoomCode}/events`);
    push(eventsRef, {
      ...eventPayload,
      eventId,
      senderId: this.clientId,
      matchRevision: this.activeMatchRevision,
      roundNum: this.activeRoundNum,
      serverTs: this.getServerTimeMs(),
    }).catch(() => {});
  }

  async updateMatchState(patch) {
    const room = this._getActiveRoom();
    if (!room || !this.isHost()) return;
    if (!this.onlineEnabled) {
      this.localRoom = {
        ...room,
        matchState: { ...(room.matchState || {}), ...patch },
      };
      this._emitRoomChange();
      return;
    }
    await update(ref(this.db, `rooms/${this.currentRoomCode}/matchState`), patch).catch(() => {});
  }

  async clearMatchEvents() {
    if (!this.onlineEnabled || !this.currentRoomCode || !this.isHost()) return;
    await remove(ref(this.db, `roomLive/${this.currentRoomCode}/events`)).catch(() => {});
  }

  async updateRoomSettings({ stageId, mode, maxPlayers }) {
    const room = this._getActiveRoom();
    if (!room || !this.isHost()) return;

    const nextStageId = stageId || room.stageId;
    const nextMode = ['1v1', 'ffa', '2v2'].includes(mode) ? mode : room.mode;
    const nextMax =
      typeof maxPlayers === 'number'
        ? Math.min(CONFIG.MAX_COMBAT_PLAYERS, Math.max(CONFIG.MIN_PLAYERS, maxPlayers))
        : room.maxPlayers;

    const players = { ...(room.players || {}) };
    const teams = computeTeamsForRoster(players, nextMode);
    for (const pid of Object.keys(players)) {
      players[pid] = { ...players[pid], team: teams[pid] || 'solo' };
    }

    if (!this.onlineEnabled) {
      this.localRoom = {
        ...room,
        stageId: nextStageId,
        mode: nextMode,
        maxPlayers: nextMax,
        players,
      };
      this._emitRoomChange();
      return;
    }

    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      stageId: nextStageId,
      mode: nextMode,
      maxPlayers: nextMax,
      players,
    });
  }

  async updateSelfState({ name, ready, elementId, team, role }) {
    const room = this._getActiveRoom();
    if (!room) return;
    const currentPlayer = room.players?.[this.clientId];
    if (!currentPlayer) return;

    let nextRole = currentPlayer.role || 'player';
    let roleChanged = false;
    if (role === 'gm' || role === 'player') {
      if (role !== nextRole) {
        const playersObj = room.players || {};
        if (role === 'gm') {
          const gmCount = getGmSpectators(playersObj).length;
          if (gmCount >= CONFIG.MAX_GM_SPECTATORS) {
            this._emitError(`GM観戦枠は最大${CONFIG.MAX_GM_SPECTATORS}人までです。`);
            return;
          }
        } else {
          const maxCombat = Math.min(
            CONFIG.MAX_COMBAT_PLAYERS,
            Math.max(CONFIG.MIN_PLAYERS, Number(room.maxPlayers) || CONFIG.MAX_COMBAT_PLAYERS)
          );
          const combatCount = getCombatPlayers(playersObj).length;
          if (combatCount >= maxCombat) {
            this._emitError(`対戦プレイヤー枠（最大${maxCombat}人）が満員です。`);
            return;
          }
        }
        nextRole = role;
        roleChanged = true;
      }
    }

    const nextReady = nextRole === 'gm'
      ? true
      : typeof ready === 'boolean'
        ? ready
        : roleChanged
          ? (room.hostId === this.clientId)
          : currentPlayer.ready;

    const updatedPlayer = {
      ...currentPlayer,
      name: name !== undefined ? sanitizePlayerName(name, currentPlayer.name) : currentPlayer.name,
      role: nextRole,
      ready: nextReady,
      elementId: elementId ? normalizeElementId(elementId) : normalizeElementId(currentPlayer.elementId),
      team: nextRole === 'gm' ? 'spectator' : (team || currentPlayer.team),
    };

    const nextPlayers = {
      ...room.players,
      [this.clientId]: updatedPlayer,
    };
    const teams = computeTeamsForRoster(nextPlayers, room.mode || '1v1');
    for (const pid of Object.keys(nextPlayers)) {
      nextPlayers[pid] = { ...nextPlayers[pid], team: teams[pid] || 'solo' };
    }

    if (!this.onlineEnabled) {
      this.localRoom = {
        ...room,
        hostName: room.hostId === this.clientId ? nextPlayers[this.clientId].name : room.hostName,
        players: nextPlayers,
      };
      this._emitRoomChange();
      return;
    }

    const updates = roleChanged
      ? { players: nextPlayers }
      : { [`players/${this.clientId}`]: nextPlayers[this.clientId] };
    if (room.hostId === this.clientId && name !== undefined) {
      updates.hostName = nextPlayers[this.clientId].name;
    }
    await update(ref(this.db, `rooms/${this.currentRoomCode}`), updates);
  }

  // 対戦プレイヤーのみを対象にラウンド・勝数マップを初期化して試合開始（GMホストでも開始可能）
  async beginMatchFromLobby() {
    const room = this._getActiveRoom();
    if (!room || !this.isHost()) return null;

    const combatPlayers = getCombatPlayers(room.players);
    if (this.onlineEnabled && combatPlayers.length < CONFIG.MIN_PLAYERS) {
      this._emitError('試合開始には対戦プレイヤーが2人以上必要です。');
      return null;
    }

    const nextRev = (Number(room.matchRevision) || 0) + 1;
    const nowServer = this.getServerTimeMs();
    const countdownMs = 1650;
    const roundMs = CONFIG.ROUND_TIME_SEC * 1000;

    const initialWins = {};
    combatPlayers.forEach((p) => {
      initialWins[p.id] = 0;
    });

    const matchState = {
      phase: 'countdown',
      roundNum: 1,
      countdownEndAt: nowServer + countdownMs,
      roundEndAt: nowServer + countdownMs + roundMs,
      roundBanner: 'ONLINE ROUND 1',
      roundWinnerId: null,
      roundWinnerTeam: null,
      matchWinnerId: null,
      matchWinnerTeam: null,
      forfeitReason: null,
      wins: initialWins,
      teamWins: { A: 0, B: 0 },
    };

    this.resetMatchSyncCache(nextRev, 1);

    if (!this.onlineEnabled) {
      this.localRoom = {
        ...room,
        status: 'playing',
        matchRevision: nextRev,
        matchState,
      };
      this._emitRoomChange();
      return nextRev;
    }

    await remove(ref(this.db, `roomLive/${this.currentRoomCode}`)).catch(() => {});
    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      status: 'playing',
      matchRevision: nextRev,
      matchState,
    });
    return nextRev;
  }

  async returnRoomToLobby() {
    const room = this._getActiveRoom();
    if (!room || !this.isHost()) return;

    const resetPlayers = {};
    for (const [pid, p] of Object.entries(room.players || {})) {
      const isGm = (p.role || 'player') === 'gm';
      resetPlayers[pid] = {
        ...p,
        ready: pid === room.hostId || isGm,
      };
    }

    if (!this.onlineEnabled) {
      this.localRoom = {
        ...room,
        status: 'lobby',
        matchState: null,
        players: resetPlayers,
      };
      this._emitRoomChange();
      return;
    }

    await remove(ref(this.db, `roomLive/${this.currentRoomCode}`)).catch(() => {});
    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      status: 'lobby',
      matchState: null,
      players: resetPlayers,
    });
  }

  async leaveRoom() {
    this._detachMatchChannels();

    if (this.roomUnsubscribe) {
      this.roomUnsubscribe();
      this.roomUnsubscribe = null;
    }

    const code = this.currentRoomCode;
    const wasHost = this.isHost();
    this.currentRoomCode = null;
    this.roomData = null;
    this._prevPlayerIds.clear();
    this._prevHostId = null;
    this.resetMatchSyncCache(0, 1);

    if (!this.onlineEnabled) {
      this.localRoom = null;
      this._emitRoomChange();
      return;
    }

    if (this.disconnectPlayerRef) {
      await this.disconnectPlayerRef.cancel().catch(() => {});
      this.disconnectPlayerRef = null;
    }
    if (this.disconnectStateRef) {
      await this.disconnectStateRef.cancel().catch(() => {});
      this.disconnectStateRef = null;
    }

    if (code) {
      await remove(ref(this.db, `rooms/${code}/players/${this.clientId}`)).catch(() => {});
      await remove(ref(this.db, `roomLive/${code}/states/${this.clientId}`)).catch(() => {});

      const snap = await get(ref(this.db, `rooms/${code}/players`)).catch(() => null);
      if (!snap || !snap.exists() || Object.keys(snap.val() || {}).length === 0) {
        await remove(ref(this.db, `rooms/${code}`)).catch(() => {});
        await remove(ref(this.db, `roomLive/${code}`)).catch(() => {});
      } else if (wasHost) {
        await this._attemptHostMigration(code);
      }
    }

    this._emitRoomChange();
  }
}
