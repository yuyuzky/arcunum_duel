import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Engine } from './core/Engine.js';
import { PhysicsWorld } from './core/Physics.js';
import { SoundEngine } from './core/SoundEngine.js';
import { TextureFactory, advanceWindTextures, advanceIceTextures } from './core/TextureFactory.js';
import { Fighter } from './entities/Fighter.js';
import { FirstPersonMagicRig, ThirdPersonFighterMesh, getThemeColors } from './entities/FighterVisuals.js';
import { ProjectileManager } from './entities/Projectile.js';
import { EarthConstructManager } from './entities/EarthConstructs.js';
import { WindConstructManager } from './entities/WindConstructs.js';
import { IceConstructManager } from './entities/IceConstructs.js';
import { LightningConstructManager } from './entities/LightningConstructs.js';
import { DarkConstructManager } from './entities/DarkConstructs.js';
import { BlastConstructManager } from './entities/BlastConstructs.js';
import { BeastConstructManager } from './entities/BeastConstructs.js';
import { VFXManager } from './entities/VFXManager.js';
import { LocalPlayerController } from './controllers/LocalPlayerController.js';
import { RivalAIController } from './controllers/RivalAIController.js';
import { STAGE_REGISTRY, createStageById } from './stages/index.js';
import { HUD } from './ui/HUD.js';
import { NameplateManager } from './ui/NameplateManager.js';
import {
  MultiplayerManager,
  sortPlayersDeterministically,
  getCombatPlayers,
} from './net/MultiplayerManager.js';
import { sanitizePlayerName } from './net/firebaseConfig.js';
import { ELEMENT_LIST, getDefaultElementId, normalizeElementId, getElementById } from './elements/index.js';

// 1P青 / 2P赤 / 3P緑 / 4P黄 の4色割当
const ROSTER_THEMES = ['blue', 'red', 'green', 'yellow'];
const GM_VIEW_MODES = ['shoulder', 'fps', 'overview'];
const GM_VIEW_LABELS = {
  shoulder: '肩越し追従',
  fps: '一人称視点',
  overview: '上空俯瞰',
};

function lerpAngle(current, target, alpha) {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

class DuelGameApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.engine = new Engine(this.canvas);
    this.physics = new PhysicsWorld();
    this.sound = new SoundEngine();
    this.texFactory = new TextureFactory();
    this.vfx = new VFXManager(this.engine.scene);
    this.projectiles = new ProjectileManager(this.engine.scene);
    this.earthConstructs = new EarthConstructManager(this.engine.scene);
    this.windConstructs = new WindConstructManager(this.engine.scene);
    this.iceConstructs = new IceConstructManager(this.engine.scene);
    this.lightningConstructs = new LightningConstructManager(this.engine.scene);
    this.darkConstructs = new DarkConstructManager(this.engine.scene);
    this.blastConstructs = new BlastConstructManager(this.engine.scene);
    this.beastConstructs = new BeastConstructManager(this.engine.scene);
    this.hud = new HUD();
    this.nameplates = new NameplateManager(this.engine.scene);
    this.net = new MultiplayerManager();

    this.playerName = sanitizePlayerName(localStorage.getItem('aad_player_name') || 'AETHER', 'AETHER');
    this.elementId = normalizeElementId(localStorage.getItem('aad_element_id') || getDefaultElementId());
    this.rivalElementId = normalizeElementId(localStorage.getItem('aad_rival_element_id') || getDefaultElementId());
    const savedQuality = localStorage.getItem('aad_quality');
    this.qualityLevel = ['high', 'medium', 'low'].includes(savedQuality) ? savedQuality : 'high';
    this.showFps = localStorage.getItem('aad_show_fps') === '1';

    // 観戦モード状態（オンライン対戦で自機HP0時に自動移行）
    this.isSpectating = false;
    this.spectateTargetId = null;
    this._spectateCamPos = new THREE.Vector3();
    this._spectateLookAt = new THREE.Vector3();
    this._spectateCamInitialized = false;

    // GM専用 4分割マルチ観戦状態
    this.isGmQuadMode = false;
    this.gmFocusedSlot = null; // null = 4分割グリッド / 0..3 = 指定枠の全画面フォーカス
    this.gmViewModeIndex = 0;  // 0: shoulder / 1: fps / 2: overview
    this._gmSlots = [null, null, null, null];
    this._gmSlotStatus = [
      { state: 'empty', name: '待機中', elementId: 'aether', hp: 0, maxHp: CONFIG.MAX_HP, roundsWon: 0, theme: 'blue', isStealthed: false },
      { state: 'empty', name: '待機中', elementId: 'aether', hp: 0, maxHp: CONFIG.MAX_HP, roundsWon: 0, theme: 'red', isStealthed: false },
      { state: 'empty', name: '待機中', elementId: 'aether', hp: 0, maxHp: CONFIG.MAX_HP, roundsWon: 0, theme: 'green', isStealthed: false },
      { state: 'empty', name: '待機中', elementId: 'aether', hp: 0, maxHp: CONFIG.MAX_HP, roundsWon: 0, theme: 'yellow', isStealthed: false },
    ];
    this._gmCamPos = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._gmCamLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._gmCamInit = [false, false, false, false];
    this._gmTempCamera = new THREE.PerspectiveCamera(CONFIG.BASE_FOV, 1, 0.08, 660);
    this._gmLastOverlaySig = '';

    // オンライン攻撃側ヒット判定（damage_hit）の重複適用防止＆連番
    this._damageHitSeq = 1;
    this._appliedDamageHitIds = new Set();

    this.player = new Fighter('player', this.playerName, true);
    this.rival = new Fighter('rival', 'CRIMSON ARCHMAGE', false);
    this.player.elementId = this.elementId;
    this.rival.elementId = this.rivalElementId;
    this.player.fpRig = new FirstPersonMagicRig(this.engine.camera, 'blue');

    // 4色（青・赤・緑・黄）の30ボクセル立体魔導士メッシュプールを事前生成
    this.tpMeshPool = {
      blue: new ThirdPersonFighterMesh(this.engine.scene, 'blue'),
      red: new ThirdPersonFighterMesh(this.engine.scene, 'red'),
      green: new ThirdPersonFighterMesh(this.engine.scene, 'green'),
      yellow: new ThirdPersonFighterMesh(this.engine.scene, 'yellow'),
    };
    Object.values(this.tpMeshPool).forEach((m) => {
      m.root.visible = false;
    });
    this.player.tpMesh = this.tpMeshPool.blue;
    this.rival.tpMesh = this.tpMeshPool.red;
    this.extraFighters = [];
    this.disconnectedIds = new Set();

    this.playerCtrl = new LocalPlayerController(this.canvas, () => this.togglePause());
    this.rivalCtrl = new RivalAIController('rival');

    this.selectedStageId = STAGE_REGISTRY[0].id;
    this.selectedDifficulty = 'rival';
    this.selectedMode = '1v1';
    this.selectedMaxPlayers = CONFIG.MAX_COMBAT_PLAYERS;
    this.currentStage = null;

    this.mode = 'title';
    this.roundNum = 1;
    this.roundTimer = CONFIG.ROUND_TIME_SEC;
    this.phaseTimer = 0;

    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.ultRumbleTimer = 0;
    this.ultRumbleMaxDur = 0.48;
    this.ultRumbleStrength = 0;
    this.isTrainingMode = false;
    this.isOnlineMatch = false;
    this.currentMatchRevision = 0;
    this._appliedOnlineRoundKey = '';
    this._appliedOnlinePhaseKey = '';
    this._onlineRoundEndLock = false;
    this._onlineNextRoundLock = false;
    this._forfeitResultMeta = null;

    this.dummyRespawnTimer = 0;
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.stats = { guards: 0, clashes: 0, maxSpeed: 0 };

    this._initUI();
    this._initGmQuadUI();
    this._initMultiplayerCallbacks();
    this._applyQuality(this.qualityLevel);
    this._applyShowFps(this.showFps);
    this._loadStage(this.selectedStageId);
    this._loop();
  }

  _isLocalGm() {
    return Boolean(this.isOnlineMatch && this.net.isLocalGmSpectator());
  }

  _getAllActiveFighters() {
    if (this._isLocalGm()) {
      return [this.rival, ...this.extraFighters].filter(
        (f) => f && f.id && !this.disconnectedIds.has(f.id)
      );
    }
    return [this.player, this.rival, ...this.extraFighters].filter((f) => f && !this.disconnectedIds.has(f.id));
  }

  _findFighterById(id) {
    if (!id) return null;
    if (!this._isLocalGm() && (id === 'player' || id === this.net.clientId || id === this.player.id)) {
      return this.player;
    }
    if (id === 'rival' || id === this.rival.id) return this.rival;
    return this.extraFighters.find((f) => f.id === id) || null;
  }

  _isHostile(a, b) {
    if (!a || !b || a === b) return false;
    if (a.team === 'spectator' || b.team === 'spectator') return false;
    if (a.team && a.team !== 'solo' && a.team === b.team) return false;
    return true;
  }

  // HUD右バー・ターゲット枠に表示する最寄りの生存敵ファイターを取得
  _getTrackedEnemyForHUD() {
    const all = this._getAllActiveFighters();
    let best = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < all.length; i++) {
      const f = all[i];
      if (!this._isHostile(this.player, f)) continue;
      if (f.hp <= 0 || f.isStealthed) continue;
      const dSq = this.player.position.distanceToSquared(f.position);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = f;
      }
    }
    if (best) return best;
    const anyEnemy = all.find((f) => f !== this.player && this._isHostile(this.player, f));
    return anyEnemy || this.rival;
  }

  _syncPlayerName(rawName) {
    this.playerName = sanitizePlayerName(rawName, 'AETHER');
    localStorage.setItem('aad_player_name', this.playerName);
    this.player.name = this.playerName;

    const nameInput = document.getElementById('player-name-input');
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = this.playerName;
    }
    const hudPlayerName = document.getElementById('hud-player-name');
    if (hudPlayerName) {
      hudPlayerName.textContent = this.playerName;
    }

    if (this.net.getActiveRoom()) {
      this.net.updateSelfState({ name: this.playerName }).catch(() => {});
    }
  }

  _initGmQuadUI() {
    const panes = document.querySelectorAll('#gm-quad-grid .gm-pane');
    panes.forEach((pane) => {
      const slotIdx = Number(pane.dataset.slot);
      pane.addEventListener('click', () => {
        if (!this.isGmQuadMode || this.mode === 'paused') return;
        this.gmFocusedSlot = this.gmFocusedSlot === slotIdx ? null : slotIdx;
        this._syncGmFocusDom();
      });
    });

    const viewBtn = document.getElementById('gm-view-mode-btn');
    if (viewBtn) {
      viewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.mode === 'paused') return;
        this._cycleGmViewMode();
      });
    }

    const resetBtn = document.getElementById('gm-grid-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.mode === 'paused') return;
        this.gmFocusedSlot = null;
        this._syncGmFocusDom();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.mode === 'paused') {
        e.preventDefault();
        this.resumeGame();
        return;
      }
      if (!this.isGmQuadMode) return;

      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.mode === 'fighting' || this.mode === 'countdown' || this.mode === 'round_end') {
          this.togglePause(true);
        }
        return;
      }

      if (this.mode === 'paused' || this.mode === 'result') return;
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        const idx = Number(e.key) - 1;
        this.gmFocusedSlot = this.gmFocusedSlot === idx ? null : idx;
        this._syncGmFocusDom();
      } else if (e.key === '0') {
        this.gmFocusedSlot = null;
        this._syncGmFocusDom();
      } else if (e.key === 'v' || e.key === 'V') {
        this._cycleGmViewMode();
      }
    });
  }

  _cycleGmViewMode() {
    this.gmViewModeIndex = (this.gmViewModeIndex + 1) % GM_VIEW_MODES.length;
    for (let i = 0; i < 4; i += 1) {
      this._gmCamInit[i] = false;
    }
    const modeKey = GM_VIEW_MODES[this.gmViewModeIndex];
    const btn = document.getElementById('gm-view-mode-btn');
    if (btn) {
      btn.textContent = `視点: ${GM_VIEW_LABELS[modeKey]} [V]`;
    }
    this.hud.showCallout(`GM CAMERA: ${GM_VIEW_LABELS[modeKey]}`, true, 900);
  }

  _syncGmFocusDom() {
    const grid = document.getElementById('gm-quad-grid');
    if (!grid) return;
    const panes = grid.querySelectorAll('.gm-pane');
    if (this.gmFocusedSlot === null) {
      grid.classList.remove('focused-mode');
      panes.forEach((p) => {
        p.classList.remove('is-focused', 'hidden-by-focus');
      });
    } else {
      grid.classList.add('focused-mode');
      panes.forEach((p) => {
        const idx = Number(p.dataset.slot);
        p.classList.toggle('is-focused', idx === this.gmFocusedSlot);
        p.classList.toggle('hidden-by-focus', idx !== this.gmFocusedSlot);
      });
    }
    this._gmLastOverlaySig = '';
  }

  _exitGmQuadMode() {
    if (!this.isGmQuadMode) return;
    this.isGmQuadMode = false;
    this.gmFocusedSlot = null;
    this._gmLastOverlaySig = '';
    for (let i = 0; i < 4; i += 1) {
      this._gmCamInit[i] = false;
    }
    this._syncGmFocusDom();
    const gmHud = document.getElementById('gm-quad-hud');
    if (gmHud) gmHud.classList.add('hidden');
    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.classList.remove('hidden');

    // シャドウマップ自動更新＆全画面ビューポートを確実に復元
    this.engine.renderer.shadowMap.autoUpdate = true;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.engine.renderer.setScissorTest(false);
    this.engine.renderer.setViewport(0, 0, w, h);
    this.engine.renderer.setScissor(0, 0, w, h);
    this.engine.onResize();
  }

  _enterGmQuadMode() {
    this.isGmQuadMode = true;
    this.gmFocusedSlot = null;
    this._gmLastOverlaySig = '';
    for (let i = 0; i < 4; i += 1) {
      this._gmCamInit[i] = false;
    }
    this._syncGmFocusDom();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.classList.add('hidden');
    const gmHud = document.getElementById('gm-quad-hud');
    if (gmHud) gmHud.classList.remove('hidden');
  }

  _refreshGmQuadSlots(room) {
    const combatRoster = room ? getCombatPlayers(room.players) : [];
    const fighterById = new Map();
    [this.player, this.rival, ...this.extraFighters].forEach((f) => {
      if (f && f.id) fighterById.set(f.id, f);
    });

    for (let slot = 0; slot < 4; slot += 1) {
      const pInfo = combatRoster[slot] || null;
      if (!pInfo) {
        this._gmSlots[slot] = null;
        this._gmCamInit[slot] = false;
        this._gmSlotStatus[slot] = {
          state: 'empty',
          name: '待機中',
          elementId: 'aether',
          hp: 0,
          maxHp: CONFIG.MAX_HP,
          roundsWon: 0,
          theme: ROSTER_THEMES[slot % 4],
          isStealthed: false,
        };
        continue;
      }

      const f = fighterById.get(pInfo.id) || null;
      const isDisconnected = this.disconnectedIds.has(pInfo.id);
      if (isDisconnected || !f) {
        this._gmSlots[slot] = null;
        this._gmCamInit[slot] = false;
        this._gmSlotStatus[slot] = {
          state: 'disconnected',
          name: sanitizePlayerName(pInfo.name, `P${slot + 1}`),
          elementId: normalizeElementId(pInfo.elementId),
          hp: 0,
          maxHp: CONFIG.MAX_HP,
          roundsWon: 0,
          theme: ROSTER_THEMES[slot % 4],
          isStealthed: false,
        };
      } else {
        this._gmSlots[slot] = f;
        this._gmSlotStatus[slot] = {
          state: 'active',
          name: sanitizePlayerName(f.name, `P${slot + 1}`),
          elementId: normalizeElementId(f.elementId),
          hp: Math.max(0, Math.round(f.hp)),
          maxHp: f.maxHp || CONFIG.MAX_HP,
          roundsWon: Number(f.roundsWon) || 0,
          theme: f.theme || ROSTER_THEMES[slot % 4],
          isStealthed: Boolean(f.isStealthed),
        };
      }
    }

    this._renderGmQuadOverlays();
  }

  _renderGmQuadOverlays() {
    // 毎フレームの不要なDOM書き換えを避けるため、表示状態シグネチャ変化時のみ更新
    const sig = `${this.gmFocusedSlot}|` + this._gmSlotStatus
      .map((s) => `${s.state}:${s.name}:${s.elementId}:${s.hp}:${s.roundsWon}:${s.theme}:${s.isStealthed ? 1 : 0}`)
      .join('|');
    if (sig === this._gmLastOverlaySig) return;
    this._gmLastOverlaySig = sig;

    const panes = document.querySelectorAll('#gm-quad-grid .gm-pane');
    panes.forEach((pane) => {
      const slot = Number(pane.dataset.slot);
      const st = this._gmSlotStatus[slot];
      if (!st) return;

      pane.classList.remove('theme-blue', 'theme-red', 'theme-green', 'theme-yellow', 'is-ko');
      pane.classList.add(`theme-${st.theme}`);

      const ph = pane.querySelector('.gm-pane-placeholder');
      const overlay = pane.querySelector('.gm-pane-overlay');
      const hint = pane.querySelector('.gm-pane-focus-hint');

      if (st.state !== 'active') {
        if (ph) {
          ph.classList.remove('hidden');
          ph.classList.toggle('is-disconnected', st.state === 'disconnected');
          const titleEl = ph.querySelector('.gm-ph-title');
          const subEl = ph.querySelector('.gm-ph-sub');
          if (st.state === 'disconnected') {
            if (titleEl) titleEl.textContent = '離脱しました';
            if (subEl) subEl.textContent = `${st.name} — DISCONNECTED`;
          } else {
            if (titleEl) titleEl.textContent = '待機中';
            if (subEl) subEl.textContent = 'NO PLAYER ASSIGNED';
          }
        }
        if (overlay) overlay.classList.add('hidden');
        if (hint) hint.classList.add('hidden');
        return;
      }

      if (ph) ph.classList.add('hidden');
      if (overlay) overlay.classList.remove('hidden');
      if (hint) {
        hint.classList.remove('hidden');
        hint.textContent = this.gmFocusedSlot === slot ? 'クリック / [0] 4分割へ' : `クリック / [${slot + 1}] 拡大`;
      }

      pane.classList.toggle('is-ko', st.hp <= 0);
      const nameEl = pane.querySelector('.gm-pane-name');
      const stealthEl = pane.querySelector('.gm-pane-stealth');
      const elemEl = pane.querySelector('.gm-pane-elem');
      const hpFill = pane.querySelector('.gm-pane-hp-fill');
      const hpVal = pane.querySelector('.gm-pane-hp-val');
      const pipsEl = pane.querySelector('.gm-pane-pips');

      if (nameEl) nameEl.textContent = st.name;
      if (stealthEl) stealthEl.classList.toggle('hidden', !st.isStealthed);
      if (elemEl) elemEl.textContent = getElementById(st.elementId).shortName;
      const ratio = Math.max(0, Math.min(1, st.hp / Math.max(1, st.maxHp)));
      if (hpFill) hpFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      if (hpVal) hpVal.textContent = String(st.hp);

      if (pipsEl) {
        pipsEl.innerHTML = '';
        for (let w = 0; w < CONFIG.ROUNDS_TO_WIN; w += 1) {
          const pip = document.createElement('span');
          pip.className = `mini-pip ${w < st.roundsWon ? 'won' : ''}`;
          pipsEl.appendChild(pip);
        }
      }
    });
  }

  _computeGmCameraForFighter(slotIdx, fighter, dt) {
    const viewMode = GM_VIEW_MODES[this.gmViewModeIndex] || 'shoulder';
    const lookDir = fighter.getLookDirection();
    const rightVec = fighter.getRightVector();
    const pivot = fighter.getCenterPosition().add(new THREE.Vector3(0, 0.55, 0));

    let desiredPos;
    let desiredLook;
    let fov = CONFIG.BASE_FOV;

    if (viewMode === 'fps') {
      desiredPos = fighter.getEyePosition();
      desiredLook = desiredPos.clone().addScaledVector(lookDir, 20.0);
    } else if (viewMode === 'overview') {
      desiredPos = pivot.clone().add(new THREE.Vector3(0, 14.5, 0.01)).addScaledVector(lookDir, -3.5);
      desiredLook = pivot.clone().addScaledVector(lookDir, 4.0);
      fov = 84;
    } else {
      const idealPos = pivot.clone()
        .addScaledVector(lookDir, -4.4)
        .addScaledVector(rightVec, 0.9)
        .add(new THREE.Vector3(0, 1.45, 0));

      desiredPos = idealPos;
      if (this.physics) {
        const toCam = new THREE.Vector3().subVectors(idealPos, pivot);
        const camDist = toCam.length();
        if (camDist > 0.2) {
          const hit = this.physics.raycast(pivot, toCam.divideScalar(camDist), camDist + 0.35);
          if (hit && hit.distance < camDist) {
            desiredPos = pivot.clone().addScaledVector(
              new THREE.Vector3().subVectors(idealPos, pivot).normalize(),
              Math.max(0.65, hit.distance - 0.45)
            );
          }
        }
      }
      desiredLook = pivot.clone().addScaledVector(lookDir, 14.0);
    }

    if (!this._gmCamInit[slotIdx]) {
      this._gmCamPos[slotIdx].copy(desiredPos);
      this._gmCamLook[slotIdx].copy(desiredLook);
      this._gmCamInit[slotIdx] = true;
    } else {
      const pRate = Math.min(1, (viewMode === 'fps' ? 22.0 : 11.0) * dt);
      const lRate = Math.min(1, (viewMode === 'fps' ? 24.0 : 13.5) * dt);
      this._gmCamPos[slotIdx].lerp(desiredPos, pRate);
      this._gmCamLook[slotIdx].lerp(desiredLook, lRate);
    }

    this._gmTempCamera.position.copy(this._gmCamPos[slotIdx]);
    this._gmTempCamera.lookAt(this._gmCamLook[slotIdx]);
    this._gmTempCamera.fov = fov;
    this._gmTempCamera.far = this.engine.camera.far;
    this._gmTempCamera.updateProjectionMatrix();
  }

  /**
   * GM 4分割マルチビューポート描画：
   * - シャドウマップを1フレーム先頭の1回だけ焼き直し、残り3枠は使い回してGPU負荷を大幅削減
   * - 一人称視点（fps）時は対象キャラ自身の tpMesh を一時非表示にして頭の内壁映り込みを防止
   */
  _renderGmQuadScene(dt) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const renderer = this.engine.renderer;
    const viewMode = GM_VIEW_MODES[this.gmViewModeIndex] || 'shoulder';

    const rects =
      this.gmFocusedSlot !== null
        ? [{ slot: this.gmFocusedSlot, x: 0, y: 0, width: w, height: h }]
        : [
            { slot: 0, x: 0, y: Math.floor(h / 2), width: Math.floor(w / 2), height: h - Math.floor(h / 2) },
            { slot: 1, x: Math.floor(w / 2), y: Math.floor(h / 2), width: w - Math.floor(w / 2), height: h - Math.floor(h / 2) },
            { slot: 2, x: 0, y: 0, width: Math.floor(w / 2), height: Math.floor(h / 2) },
            { slot: 3, x: Math.floor(w / 2), y: 0, width: w - Math.floor(w / 2), height: Math.floor(h / 2) },
          ];

    // 4分割中はシャドウマップの自動再計算を止め、1フレーム1回だけ更新して使い回す
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    let shadowUpdatedThisFrame = false;

    renderer.setScissorTest(true);
    renderer.setClearColor(0x03050a, 1);

    for (const r of rects) {
      const rectH = Math.max(1, r.height);
      const rectW = Math.max(1, r.width);
      renderer.setViewport(r.x, r.y, rectW, rectH);
      renderer.setScissor(r.x, r.y, rectW, rectH);

      const fighter = this._gmSlots[r.slot];
      const status = this._gmSlotStatus[r.slot];
      if (!fighter || status?.state !== 'active') {
        renderer.clear();
        continue;
      }

      this._gmTempCamera.aspect = rectW / rectH;
      this._computeGmCameraForFighter(r.slot, fighter, dt);

      const prevVis = fighter.tpMesh ? fighter.tpMesh.root.visible : false;
      // 一人称カメラ時は対象本人のメッシュを一時的に隠してフード内壁の映り込みを防ぐ
      if (fighter.tpMesh) {
        fighter.tpMesh.root.visible = fighter.hp > 0 && viewMode !== 'fps';
      }

      if (fighter.hp > 0) {
        if (!shadowUpdatedThisFrame && renderer.shadowMap.enabled) {
          renderer.shadowMap.needsUpdate = true;
          shadowUpdatedThisFrame = true;
        } else {
          renderer.shadowMap.needsUpdate = false;
        }
        renderer.render(this.engine.scene, this._gmTempCamera);
      } else {
        renderer.clear();
      }

      if (fighter.tpMesh) fighter.tpMesh.root.visible = prevVis;
    }

    renderer.shadowMap.autoUpdate = prevAutoUpdate;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
  }


  _initUI() {
    this.titleScreen = document.getElementById('title-screen');
    this.lobbyScreen = document.getElementById('lobby-screen');
    this.pauseScreen = document.getElementById('pause-screen');
    this.resultScreen = document.getElementById('result-screen');

    const nameInput = document.getElementById('player-name-input');
    nameInput.value = this.playerName;
    const hudPlayerName = document.getElementById('hud-player-name');
    if (hudPlayerName) hudPlayerName.textContent = this.playerName;

    nameInput.addEventListener('input', () => this._syncPlayerName(nameInput.value));
    nameInput.addEventListener('blur', () => this._syncPlayerName(nameInput.value));

    const badge = document.getElementById('firebase-status-badge');
    if (this.net.onlineEnabled) {
      badge.textContent = 'FIREBASE: ASIA-SE1 READY';
      badge.classList.add('online');
    } else {
      badge.textContent = 'FIREBASE: LOCAL PREVIEW';
      badge.classList.remove('online');
    }

    const stageSelector = document.getElementById('stage-selector');
    STAGE_REGISTRY.forEach((st, idx) => {
      const btn = document.createElement('button');
      btn.className = `pill-btn ${idx === 0 ? 'active' : ''}`;
      btn.textContent = st.name;
      btn.addEventListener('click', () => {
        stageSelector.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedStageId = st.id;
        this._loadStage(st.id);
        this._renderLobbyStageButtons();
      });
      stageSelector.appendChild(btn);
    });

    const diffSelector = document.getElementById('difficulty-selector');
    diffSelector.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        diffSelector.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedDifficulty = btn.dataset.diff;
      });
    });

    const pElemSel = document.getElementById('player-element-selector');
    const rElemSel = document.getElementById('rival-element-selector');
    ELEMENT_LIST.forEach((el) => {
      const pBtn = document.createElement('button');
      pBtn.className = `pill-btn ${el.id === this.elementId ? 'active' : ''}`;
      pBtn.dataset.elementId = el.id;
      pBtn.textContent = el.name;
      pBtn.title = el.description;
      pBtn.addEventListener('click', () => this._selectPlayerElement(el.id));
      pElemSel.appendChild(pBtn);

      const rBtn = document.createElement('button');
      rBtn.className = `pill-btn ${el.id === this.rivalElementId ? 'active' : ''}`;
      rBtn.dataset.elementId = el.id;
      rBtn.textContent = el.name;
      rBtn.title = el.description;
      rBtn.addEventListener('click', () => {
        this.rivalElementId = el.id;
        localStorage.setItem('aad_rival_element_id', el.id);
        this.rival.elementId = el.id;
        rElemSel.querySelectorAll('.pill-btn').forEach((b) => b.classList.toggle('active', b.dataset.elementId === el.id));
      });
      rElemSel.appendChild(rBtn);
    });

    document.getElementById('open-lobby-btn').addEventListener('click', () => this.openLobby());
    document.getElementById('start-duel-btn').addEventListener('click', () => this.startMatch({ fromLobby: false }));
    document.getElementById('resume-btn').addEventListener('click', () => this.resumeGame());
    document.getElementById('quit-to-title-btn').addEventListener('click', async () => {
      await this.returnToTitle();
    });

    // 再戦ボタン：オンライン時はホストが beginMatchFromLobby() を呼ぶだけ（onRoomChange 側で全員一斉開始→二重起動ゼロ！）
    document.getElementById('rematch-btn').addEventListener('click', async () => {
      const room = this.net.getActiveRoom();
      if (this.isOnlineMatch && room) {
        const combatCount = getCombatPlayers(room.players).length;
        if (this.net.isHost() && combatCount >= CONFIG.MIN_PLAYERS) {
          await this.net.beginMatchFromLobby();
        } else {
          if (this.net.isHost()) {
            await this.net.returnRoomToLobby();
          }
          this.resultScreen.classList.add('hidden');
          this.openLobby();
          if (combatCount < CONFIG.MIN_PLAYERS) {
            this.hud.showCallout('対戦プレイヤーの参加を待っています...', false, 1400);
          } else {
            this.hud.showCallout('ホストの再戦開始を待っています...', false, 1400);
          }
        }
        return;
      }
      this.startMatch({ fromLobby: false });
    });

    document.getElementById('result-title-btn').addEventListener('click', async () => {
      if (this.isOnlineMatch && this.net.getActiveRoom()) {
        if (this.net.isHost()) {
          await this.net.returnRoomToLobby();
        }
        this.resultScreen.classList.add('hidden');
        this.openLobby();
        return;
      }
      await this.returnToTitle();
    });

    this._initLobbyUI();

    const sensSlider = document.getElementById('sens-slider');
    const sensVal = document.getElementById('sens-val');
    sensSlider.addEventListener('input', () => {
      const v = parseFloat(sensSlider.value);
      this.playerCtrl.sensitivity = v;
      sensVal.textContent = v.toFixed(1);
    });

    // 3段階画質プリセット（タイトル画面＆ポーズ画面を相互同期）
    document.querySelectorAll('#title-quality-selector .pill-btn, #pause-quality-selector .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality;
        if (['high', 'medium', 'low'].includes(q)) {
          this._applyQuality(q);
        }
      });
    });

    // 提案B：FPSカウンター表示トグル（ポーズ画面）
    const fpsToggle = document.getElementById('fps-toggle-checkbox');
    if (fpsToggle) {
      fpsToggle.checked = this.showFps;
      fpsToggle.addEventListener('change', () => {
        this._applyShowFps(fpsToggle.checked);
      });
    }

    document.addEventListener('pointerlockchange', () => {
      if (this.isGmQuadMode) return;
      if (performance.now() < (this._resumeLockGraceUntil || 0)) return;
      if (
        document.pointerLockElement !== this.canvas &&
        (this.mode === 'fighting' || this.mode === 'countdown')
      ) {
        this.togglePause(true);
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (this.playerCtrl && this.playerCtrl.clearInputState) {
        this.playerCtrl.clearInputState();
      }
      if (document.hidden) {
        // オンライン戦は別タブ中もリアルタイム進行するため paused へ固定せず、復帰時に再ロックできるようにする
        if (!this.isOnlineMatch && !this.isGmQuadMode && (this.mode === 'fighting' || this.mode === 'countdown')) {
          this.togglePause(true);
        }
      } else if (!this.isGmQuadMode && (this.mode === 'fighting' || this.mode === 'countdown' || this.mode === 'round_end')) {
        // タブ復帰直後のポインターロック再取得猶予を確保し、操作状態を確実に復帰
        this._resumeLockGraceUntil = Math.max(this._resumeLockGraceUntil || 0, performance.now() + 1200);
        if (this.playerCtrl && this.playerCtrl.setActive) {
          this.playerCtrl.setActive(true);
        }
        if (this.playerCtrl && this.playerCtrl.requestPointerLock) {
          this.playerCtrl.requestPointerLock();
        }
      }
    });

    this.engine.canvas.addEventListener('pointerdown', () => {
      if (this.isGmQuadMode) return;
      if (
        (this.mode === 'fighting' || this.mode === 'countdown' || this.mode === 'round_end') &&
        document.pointerLockElement !== this.engine.canvas
      ) {
        this.playerCtrl.requestPointerLock();
      }
    });
  }

  _applyQuality(level) {
    const safe = ['high', 'medium', 'low'].includes(level) ? level : 'high';
    this.qualityLevel = safe;
    localStorage.setItem('aad_quality', safe);
    this.engine.setQuality(safe);
    if (this.vfx && this.vfx.setQuality) this.vfx.setQuality(safe);
    if (this.currentStage && this.currentStage.setQuality) this.currentStage.setQuality(safe);

    document.querySelectorAll('#title-quality-selector .pill-btn, #pause-quality-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === safe);
    });
  }

  _applyShowFps(flag) {
    this.showFps = Boolean(flag);
    localStorage.setItem('aad_show_fps', this.showFps ? '1' : '0');
    this.hud.setShowFps(this.showFps);
    const fpsToggle = document.getElementById('fps-toggle-checkbox');
    if (fpsToggle && fpsToggle.checked !== this.showFps) {
      fpsToggle.checked = this.showFps;
    }
  }

  _exitSpectatorMode() {
    this.isSpectating = false;
    this.spectateTargetId = null;
    this._spectateCamInitialized = false;
    if (this.player && this.player.fpRig) {
      this.player.fpRig.root.visible = !this.isGmQuadMode;
    }
  }

  /**
   * 観戦可能な生存プレイヤー一覧を取得（2v2では同チームの生存味方を優先表示）
   */
  _getSpectateCandidates() {
    const all = this._getAllActiveFighters();
    const aliveOthers = all.filter((f) => f && f.id !== this.player.id && f.hp > 0);
    if (this.player.team && this.player.team !== 'solo' && this.player.team !== 'spectator') {
      aliveOthers.sort((a, b) => {
        const aAlly = a.team === this.player.team ? 0 : 1;
        const bAlly = b.team === this.player.team ? 0 : 1;
        return aAlly - bAlly;
      });
    }
    return aliveOthers;
  }

  _resolveSpectateTarget(pCmd) {
    if (this.isGmQuadMode) return null;
    const canSpectatePhase = this.mode === 'fighting' || this.mode === 'round_end' || this.mode === 'paused';
    if (!this.isOnlineMatch || !canSpectatePhase || this.player.hp > 0) {
      if (this.isSpectating) this._exitSpectatorMode();
      return null;
    }

    const wasSpec = this.isSpectating;
    this.isSpectating = true;
    const candidates = this._getSpectateCandidates();
    if (candidates.length === 0) {
      this.spectateTargetId = null;
      return null;
    }

    let idx = candidates.findIndex((f) => f.id === this.spectateTargetId);
    if (idx === -1) {
      idx = 0;
      this.spectateTargetId = candidates[0].id;
      this._spectateCamInitialized = false;
      if (!wasSpec) {
        this.hud.showCallout(`SPECTATING: ${candidates[0].name}`, true, 1200);
      }
    }

    // 戦闘中のみクリック・A/Dキーで観戦対象を切替可能（ポーズ中・ラウンド決着演出中は誤操作防止）
    if (this.mode === 'fighting' && pCmd && candidates.length > 1) {
      if (pCmd.firePressed || pCmd.spectateNextPressed) {
        idx = (idx + 1) % candidates.length;
        this.spectateTargetId = candidates[idx].id;
        this._spectateCamInitialized = false;
      } else if (pCmd.chargePressed || pCmd.spectatePrevPressed) {
        idx = (idx - 1 + candidates.length) % candidates.length;
        this.spectateTargetId = candidates[idx].id;
        this._spectateCamInitialized = false;
      }
    }

    return candidates[idx];
  }

  /**
   * 案①：肩越し三人称追従カメラ（壁めり込み防止レイキャスト＋滑らかな位置・注視点補間）
   */
  _syncSpectatorCamera(target, dt) {
    if (!target) return;

    const lookDir = target.getLookDirection();
    const rightVec = target.getRightVector();
    const pivot = target.getCenterPosition().add(new THREE.Vector3(0, 0.55, 0));

    // 斜め後方上から肩越しに視界を開く（後方4.2m・右0.85m・高さ+1.35m）
    const idealPos = pivot.clone()
      .addScaledVector(lookDir, -4.2)
      .addScaledVector(rightVec, 0.85)
      .add(new THREE.Vector3(0, 1.35, 0));

    // 壁めり込み防止：対象の目線から理想カメラ位置へレイキャストし、遮蔽物があれば手前へ寄せる
    let desiredPos = idealPos;
    if (this.physics) {
      const toCam = new THREE.Vector3().subVectors(idealPos, pivot);
      const camDist = toCam.length();
      if (camDist > 0.2) {
        const hit = this.physics.raycast(pivot, toCam.divideScalar(camDist), camDist + 0.35);
        if (hit && hit.distance < camDist) {
          desiredPos = pivot.clone().addScaledVector(
            new THREE.Vector3().subVectors(idealPos, pivot).normalize(),
            Math.max(0.65, hit.distance - 0.45)
          );
        }
      }
    }

    const desiredLook = pivot.clone().addScaledVector(lookDir, 14.0);

    if (!this._spectateCamInitialized) {
      this._spectateCamPos.copy(desiredPos);
      this._spectateLookAt.copy(desiredLook);
      this._spectateCamInitialized = true;
    } else {
      const posRate = Math.min(1, 10.5 * dt);
      const lookRate = Math.min(1, 13.0 * dt);
      this._spectateCamPos.lerp(desiredPos, posRate);
      this._spectateLookAt.lerp(desiredLook, lookRate);
    }

    this.engine.camera.position.copy(this._spectateCamPos);
    this.engine.camera.lookAt(this._spectateLookAt);
    this.engine.camera.fov = THREE.MathUtils.lerp(this.engine.camera.fov, CONFIG.BASE_FOV, Math.min(1, 8 * dt));
    this.engine.camera.updateProjectionMatrix();
  }

  _initLobbyUI() {
    const startBtn = document.getElementById('lobby-start-btn');
    if (startBtn) {
      startBtn.classList.add('hidden');
      startBtn.disabled = true;
    }

    const notice = document.getElementById('lobby-notice');
    if (!this.net.onlineEnabled) {
      notice.classList.remove('hidden');
      notice.textContent =
        'Firebase設定が未有効のためローカルプレビューモードです。オンライン対戦するにはFirebase設定を有効化してください。';
    } else {
      notice.classList.add('hidden');
    }

    document.getElementById('lobby-back-btn').addEventListener('click', async () => {
      this._exitGmQuadMode();
      await this.net.leaveRoom();
      this.isOnlineMatch = false;
      this.currentMatchRevision = 0;
      this.mode = 'title';
      this.lobbyScreen.classList.add('hidden');
      this.titleScreen.classList.remove('hidden');
      this._renderLobbyRoom(null);
      this._poseTitleFaceoff();
    });

    document.getElementById('create-room-btn').addEventListener('click', async () => {
      this._syncPlayerName(document.getElementById('player-name-input').value);
      await this.net.createRoom({
        playerName: this.playerName,
        stageId: this.selectedStageId,
        mode: this.selectedMode,
        maxPlayers: this.selectedMaxPlayers,
        elementId: this.elementId,
        role: 'player',
      });
    });

    document.getElementById('join-room-btn').addEventListener('click', async () => {
      this._syncPlayerName(document.getElementById('player-name-input').value);
      const codeInput = document.getElementById('join-code-input');
      await this.net.joinRoom(codeInput.value, {
        playerName: this.playerName,
        elementId: this.elementId,
      });
    });

    document.querySelectorAll('#lobby-role-selector .pill-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextRole = btn.dataset.role === 'gm' ? 'gm' : 'player';
        await this.net.updateSelfState({ role: nextRole });
      });
    });

    document.querySelectorAll('#lobby-mode-selector .pill-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!this.net.isHost()) return;
        const nextMode = btn.dataset.mode;
        const nextMax = nextMode === '2v2' ? 4 : nextMode === '1v1' ? 2 : this.selectedMaxPlayers;
        this.selectedMode = nextMode;
        this.selectedMaxPlayers = nextMax;
        await this.net.updateRoomSettings({ mode: nextMode, maxPlayers: nextMax });
      });
    });

    document.querySelectorAll('#lobby-cap-selector .pill-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!this.net.isHost()) return;
        const cap = Number(btn.dataset.cap);
        this.selectedMaxPlayers = cap;
        await this.net.updateRoomSettings({ maxPlayers: cap });
      });
    });

    const lobbyStageSelector = document.getElementById('lobby-stage-selector');
    STAGE_REGISTRY.forEach((st) => {
      const btn = document.createElement('button');
      btn.className = 'pill-btn';
      btn.dataset.stageId = st.id;
      btn.textContent = st.name;
      btn.addEventListener('click', async () => {
        if (!this.net.isHost()) return;
        this.selectedStageId = st.id;
        this._loadStage(st.id);
        await this.net.updateRoomSettings({ stageId: st.id });
      });
      lobbyStageSelector.appendChild(btn);
    });

    const lobbyElemSelector = document.getElementById('lobby-element-selector');
    if (lobbyElemSelector) {
      ELEMENT_LIST.forEach((el) => {
        const btn = document.createElement('button');
        btn.className = `pill-btn ${el.id === this.elementId ? 'active' : ''}`;
        btn.dataset.elementId = el.id;
        btn.textContent = el.name;
        btn.title = el.description;
        btn.addEventListener('click', () => this._selectPlayerElement(el.id));
        lobbyElemSelector.appendChild(btn);
      });
    }

    document.getElementById('lobby-ready-btn').addEventListener('click', async () => {
      const room = this.net.getActiveRoom();
      const me = room?.players?.[this.net.clientId];
      if (!me || this.net.isHost()) return;
      await this.net.updateSelfState({ ready: !me.ready });
    });

    // ホストの開始ボタン：beginMatchFromLobby() だけ実行し、実際の開始は onRoomChange のリビジョン検知に一本化（二重発火根絶！）
    document.getElementById('lobby-start-btn').addEventListener('click', async () => {
      if (!this.net.isHost()) return;
      const room = this.net.getActiveRoom();
      const combatCount = getCombatPlayers(room?.players).length;
      if (this.net.onlineEnabled && combatCount < CONFIG.MIN_PLAYERS) {
        this.hud.showCallout('オンライン対戦には対戦プレイヤーが2人以上必要です', false, 1500);
        return;
      }
      await this.net.beginMatchFromLobby();
    });
  }

  _selectPlayerElement(rawId) {
    const elId = normalizeElementId(rawId);
    this.elementId = elId;
    this.player.elementId = elId;
    localStorage.setItem('aad_element_id', elId);
    this.hud.setElementUI(elId);

    document.querySelectorAll('#player-element-selector .pill-btn, #lobby-element-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.elementId === elId);
    });

    if (this.net.getActiveRoom()) {
      this.net.updateSelfState({ elementId: elId }).catch(() => {});
    }
  }

  _renderLobbyStageButtons() {
    document.querySelectorAll('#lobby-stage-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.stageId === this.selectedStageId);
    });
  }

  _initMultiplayerCallbacks() {
    this.net.onError = (msg) => {
      this.hud.showCallout(msg, false, 1600);
    };

    this.net.subscribeRoomList((rooms) => {
      const listEl = document.getElementById('open-room-list');
      if (!listEl) return;
      listEl.innerHTML = '';
      for (const r of rooms) {
        const itemBtn = document.createElement('button');
        itemBtn.className = 'room-item-btn';
        const gmSuffix = r.gmCount > 0 ? ` +GM${r.gmCount}` : '';
        itemBtn.textContent = `${r.code} (${r.hostName}) — ${r.mode.toUpperCase()} [${r.combatCount}/${r.maxPlayers}${gmSuffix}]`;
        itemBtn.addEventListener('click', async () => {
          this._syncPlayerName(document.getElementById('player-name-input').value);
          await this.net.joinRoom(r.code, {
            playerName: this.playerName,
            elementId: this.elementId,
          });
        });
        listEl.appendChild(itemBtn);
      }
    });

    // 切断検知（提案B + 1v1不戦勝案①）
    this.net.onPlayerDisconnected = (departedId, departedInfo, room) => {
      const depName = sanitizePlayerName(departedInfo?.name || 'PLAYER', 'PLAYER');
      const wasGm = (departedInfo?.role || 'player') === 'gm';
      if (this.isOnlineMatch && (this.mode === 'fighting' || this.mode === 'countdown' || this.mode === 'round_end' || this.mode === 'paused')) {
        this.disconnectedIds.add(departedId);
        const f = this._findFighterById(departedId);
        if (f && f !== this.player) {
          f.hp = 0;
          if (f.tpMesh) f.tpMesh.root.visible = false;
        }
        this.hud.showCallout(wasGm ? `GM ${depName} が退出しました` : `${depName} が切断しました`, false, 1800);
        if (!wasGm) {
          this._checkDisconnectForfeit(room, depName);
        }
      } else if (this.mode === 'lobby') {
        this.hud.showCallout(`${depName} が退出しました`, false, 1200);
      }
    };

    // 案A：ホスト自動引き継ぎ通知
    this.net.onHostMigrated = (newHostId, newHostInfo) => {
      const hostName = sanitizePlayerName(newHostInfo?.name || 'HOST', 'HOST');
      if (newHostId === this.net.clientId) {
        this.hud.showCallout('ホスト権限を引き継ぎました', true, 1600);
      } else {
        this.hud.showCallout(`ホストが ${hostName} へ引き継がれました`, false, 1500);
      }
    };

    this.net.onRoomChange = (room) => {
      // 試合中の不要なロビーDOM再構築を抑止（ロビー画面表示中のみ描画）
      if (this.mode === 'lobby' || !room || room.status === 'lobby') {
        this._renderLobbyRoom(room);
      }
      if (!room) return;

      const rev = Number(room.matchRevision) || 0;
      if (room.status === 'playing' && rev > 0) {
        if (rev !== this.currentMatchRevision) {
          this.startMatch({ fromLobby: true, matchRevision: rev, room });
          return;
        }
        if (this.isOnlineMatch && room.matchState) {
          this._applyOnlineMatchState(room);
        }
      } else if (room.status === 'lobby' && this.mode === 'result') {
        this._exitGmQuadMode();
        this.resultScreen.classList.add('hidden');
        this.openLobby();
      }
    };

    // 全戦闘＆穿孔破壊イベントの完全同期受信
    this.net.onCombatEvent = (ev) => {
      if (!ev || this.mode === 'title' || this.mode === 'lobby' || this.mode === 'result') return;
      const sender = this._findFighterById(ev.senderId);
      const callbacks = this._createCombatCallbacks();

      if (ev.type === 'bolt') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const target = this._findFighterById(ev.targetId) || this.player;
        this.projectiles.spawnMagicBolt(owner, origin, dir, target, { isRemote: true, seed: ev.seed });
        this.sound.playMagicBolt(false);
        if (owner) owner.boltCooldown = CONFIG.BOLT_INTERVAL;
      } else if (ev.type === 'homing') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const right = new THREE.Vector3(ev.rx ?? 1, ev.ry ?? 0, ev.rz ?? 0).normalize();
        const owner = sender || this.rival;
        const target = this._findFighterById(ev.targetId) || this.player;
        this.projectiles.spawnHomingVolley(owner, target, origin, dir, right, { isRemote: true, seed: ev.seed });
        this.sound.playHomingVolley();
        if (owner) owner.homingCooldown = CONFIG.HOMING_COOLDOWN;
      } else if (ev.type === 'beam') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const ratio = Number(ev.ratio) || 0.65;
        this.projectiles.fireChargeBeam(
          owner,
          this._getAllActiveFighters(),
          origin,
          dir,
          ratio,
          this.physics,
          this.currentStage,
          this.vfx,
          this.sound,
          callbacks,
          { isRemote: true, seed: ev.seed || 777 }
        );
      } else if (ev.type === 'dash') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const cols = getThemeColors(sender?.theme || 'red');
        this.sound.playAirDash();
        this.vfx.spawnShockRing(pos, dir, cols.mid, 0.25, 1.9, 0.2);
        this.vfx.spawnSparks(pos, cols.spark, 10, 7, 0.1, 4);
      } else if (ev.type === 'carve') {
        if (this.currentStage) {
          this.currentStage.applyRemoteCarveEvent(ev, this.vfx, this.sound, this.physics, sender);
        }
      } else if (ev.type === 'chunk_dmg') {
        this.vfx.applyRemoteChunkDamage(ev, this.physics, this.sound);
      } else if (ev.type === 'boulder') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        this.projectiles.spawnEarthBoulder(owner, origin, dir, { isRemote: true, seed: ev.seed });
        this.sound.playBoulderThrow();
      } else if (ev.type === 'rock_rush') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const cols = getThemeColors(sender?.theme || 'red');
        this.vfx.spawnShockRing(pos, dir, cols.mid, 0.35, 3.0, 0.25);
        this.vfx.spawnSparks(pos, cols.spark, 16, 11, 0.12);
        this.sound.playRockRush(Number(ev.ratio) || 0.7);
      } else if (ev.type === 'rock_rush_hit') {
        const victim = this._findFighterById(ev.victimId);
        if (!this._isLocalGm() && victim === this.player && this.player.hp > 0) {
          const hitKey = ev.hitId || ev.eventId;
          if (hitKey && this._appliedDamageHitIds.has(hitKey)) return;
          if (hitKey) this._appliedDamageHitIds.add(hitKey);
          const push = new THREE.Vector3(ev.px || 0, ev.py || 8, ev.pz || 0);
          const hitPt = new THREE.Vector3(ev.hx, ev.hy, ev.hz);
          const cols = getThemeColors(sender?.theme || 'red');
          this.player.receiveMagicDamage(
            sender || this.rival,
            Number(ev.amount) || 24,
            push,
            hitPt,
            this.vfx,
            this.sound,
            callbacks,
            true,
            { fromDamageHitEvent: true }
          );
          this.vfx.spawnShockRing(hitPt, push.clone().negate().normalize(), cols.mid, 0.45, 4.2, 0.32);
          this.sound.playHeavyImpact(1.0);
        }
      } else if (ev.type === 'damage_hit') {
        // 攻撃側ヒット判定（Favor the Shooter）：一意 hitId で重複を防ぎつつ被弾側でQバリア検証して確実にHP減算
        const hitKey = ev.hitId || ev.eventId;
        if (hitKey && this._appliedDamageHitIds.has(hitKey)) return;
        const victim = this._findFighterById(ev.victimId);
        if (this._isLocalGm() || victim !== this.player || this.player.hp <= 0) return;
        if (hitKey) this._appliedDamageHitIds.add(hitKey);

        const push = new THREE.Vector3(ev.px || 0, ev.py || 0, ev.pz || 0);
        const hitPt = (typeof ev.hx === 'number' && typeof ev.hy === 'number' && typeof ev.hz === 'number')
          ? new THREE.Vector3(ev.hx, ev.hy, ev.hz)
          : this.player.getCenterPosition();
        this.player.receiveMagicDamage(
          sender || this.rival,
          Number(ev.amount) || 0,
          push,
          hitPt,
          this.vfx,
          this.sound,
          callbacks,
          Boolean(ev.isHeavy),
          {
            fromDamageHitEvent: true,
            applyPoison: Boolean(ev.applyPoison),
            applyParalyze: Boolean(ev.applyParalyze),
            applyVenom: Boolean(ev.applyVenom),
          }
        );
      } else if (ev.type === 'earth_wall') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, 0, ev.dz).normalize();
        const owner = sender || this.rival;
        if (owner) owner.groundSlamAnimTimer = 0.24;
        this.sound.playHeavyImpact(0.72);
        this.earthConstructs.spawnEarthWall(
          owner,
          origin,
          dir,
          this.physics,
          this._getAllActiveFighters(),
          this.vfx,
          this.sound,
          callbacks,
          { isRemote: true, wallId: ev.wallId, seed: ev.seed }
        );
      } else if (ev.type === 'earth_wall_hit') {
        const wall = this.earthConstructs.findWallById(ev.wallId);
        if (wall && !wall.destroyed) {
          this.earthConstructs.damageEarthWall(
            wall,
            Boolean(ev.isCharge),
            new THREE.Vector3(ev.hx, ev.hy, ev.hz),
            new THREE.Vector3(ev.dx, ev.dy, ev.dz),
            this.physics,
            this.vfx,
            this.sound,
            { isRemote: true, callbacks: null }
          );
        }
      } else if (ev.type === 'quake') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, 0, ev.dz).normalize();
        const owner = sender || this.rival;
        if (owner) owner.groundSlamAnimTimer = 0.26;
        this.sound.playHeavyImpact(0.85);
        this.earthConstructs.spawnQuakeFissure(owner, origin, dir, this.vfx, this.sound, callbacks, {
          isRemote: true,
          seed: ev.seed,
        });
      } else if (ev.type === 'lightning_throw') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        this.lightningConstructs.throwSpear(owner, origin, dir, this.vfx, this.sound, callbacks, {
          isRemote: true,
          isInfinite: Boolean(ev.isInfinite),
          isCharged: Boolean(ev.isCharged),
          spearId: ev.spearId,
        });
      } else if (ev.type === 'lightning_recall') {
        const owner = sender || this.rival;
        this.lightningConstructs.recallSpear(owner, this.vfx, this.sound, callbacks, {
          isRemote: true,
          spearId: ev.spearId,
        });
      } else if (ev.type === 'lightning_shock') {
        this.lightningConstructs.applyRemoteShockBurst(ev, this.vfx, this.sound);
      } else if (ev.type === 'lightning_strike') {
        const owner = sender || this.rival;
        const targetPos = new THREE.Vector3(ev.tx, ev.ty, ev.tz);
        this.lightningConstructs.triggerCloudStrike(owner, this.physics, this.vfx, this.sound, callbacks, {
          isRemote: true,
          strikeId: ev.strikeId,
          spearId: ev.spearId,
          targetPos,
        });
      } else if (ev.type === 'blast_bomb') {
        const owner = sender || this.rival;
        if (owner) {
          owner.blastCastHand = 'left';
          owner.blastCastFlashTimer = 0.38;
        }
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        this.blastConstructs.spawnStickyBomb(owner, origin, dir, this.vfx, this.sound, callbacks, {
          id: ev.projId,
          isScatter: Boolean(ev.isScatter),
          isRemote: true,
        });
        if (this.sound.playBlastThrow) this.sound.playBlastThrow(Boolean(ev.isScatter));
      } else if (ev.type === 'blast_accel') {
        const owner = sender || this.rival;
        if (owner) {
          owner.blastCastHand = 'right';
          owner.blastCastFlashTimer = 0.42;
        }
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        this.blastConstructs.spawnAccelOrb(owner, origin, dir, this.vfx, this.sound, callbacks, {
          id: ev.projId,
          isRemote: true,
        });
        if (this.sound.playBlastAccelFire) this.sound.playBlastAccelFire();
      } else if (ev.type === 'blast_scatter') {
        const owner = sender || this.rival;
        if (owner) {
          owner.blastCastHand = 'left';
          owner.blastCastFlashTimer = 0.44;
        }
        const list = Array.isArray(ev.items) ? ev.items : [];
        for (let k = 0; k < list.length; k++) {
          const it = list[k];
          const origin = new THREE.Vector3(it.ox, it.oy, it.oz);
          const dir = new THREE.Vector3(it.dx, it.dy, it.dz).normalize();
          this.blastConstructs.spawnStickyBomb(owner, origin, dir, this.vfx, this.sound, callbacks, {
            id: it.id,
            isScatter: true,
            isRemote: true,
          });
        }
        if (this.sound.playBlastThrow) this.sound.playBlastThrow(true);
      } else if (ev.type === 'blast_ult') {
        const owner = sender || this.rival;
        const center = new THREE.Vector3(ev.px, ev.py, ev.pz);
        if (owner) {
          owner.isBlastUltChanneling = true;
          owner.blastUltTimer = 0;
          owner.blastUltProgress = 0;
          // 発動直後の古い状態パケット(false)で詠唱状態が上書きされるのを防止
          owner._blastUltRemoteHoldUntil = performance.now() + Math.round((CONFIG.BLAST_ULT_CHARGE_TIME + 0.45) * 1000);
        }
        this.blastConstructs.startUltChannel(owner, center, this.vfx, this.sound, callbacks, {
          id: ev.projId,
          isRemote: true,
        });
        if (this.sound.playBlastUltStart) this.sound.playBlastUltStart();
        if (this.vfx) {
          this.vfx.spawnShockRing(center, new THREE.Vector3(0, 1, 0), 0xfef08a, 0.5, 8.5, 0.45);
        }
      } else if (ev.type === 'blast_detonate') {
        if (ev.isUlt && sender) {
          sender._blastUltRemoteHoldUntil = 0;
          sender.isBlastUltChanneling = false;
          sender.blastUltProgress = 0;
        }
        const evWithTheme = ev.theme ? ev : { ...ev, theme: sender?.theme || 'red' };
        this.blastConstructs.applyRemoteDetonation(evWithTheme, this._getAllActiveFighters(), this.vfx, this.sound, callbacks, this.currentStage, this.physics, this.earthConstructs);
      } else if (ev.type === 'beast_bird') {
        const owner = sender || this.rival;
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const spIdx = Number(ev.speciesIdx) || 0;
        this.beastConstructs.spawnBird(owner, origin, dir, this.vfx, this.sound, callbacks, {
          id: ev.projId,
          speciesIdx: spIdx,
          isRemote: true,
        });
        if (this.sound.playBirdSummon) this.sound.playBirdSummon(spIdx);
      } else if (ev.type === 'beast_snake') {
        const owner = sender || this.rival;
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        if (owner) owner.beastSnakeTimer = CONFIG.BEAST_SNAKE_DURATION;
        this.beastConstructs.spawnSnakeWhip(owner, dir, this.vfx, this.sound, callbacks, {
          id: ev.projId,
          isRemote: true,
        });
        if (this.sound.playSnakeWhip) this.sound.playSnakeWhip();
      } else if (ev.type === 'beast_summon') {
        const owner = sender || this.rival;
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const kind = ev.kind === 'bear' ? 'bear' : 'wolf';
        this.beastConstructs.spawnSummonSet(owner, kind, pos, dir, this.physics, this.vfx, this.sound, callbacks, {
          ids: ev.ids,
          isRemote: true,
        });
        if (kind === 'bear' && this.sound.playBearRoar) this.sound.playBearRoar(false);
        else if (this.sound.playWolfBark) this.sound.playWolfBark();
      } else if (ev.type === 'beast_summon_dmg') {
        const pt = new THREE.Vector3(ev.px, ev.py, ev.pz);
        this.beastConstructs.applyRemoteSummonDamage(ev.summonId, Number(ev.dmg) || 10, pt, this.vfx, this.sound);
      } else if (ev.type === 'beast_ult') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const owner = sender || this.rival;
        if (owner) {
          owner.isBeastMode = true;
          owner.beastDrummingTimer = CONFIG.BEAST_ULT_DRUM_DURATION;
        }
        if (this.sound.playGorillaTransformRoar) this.sound.playGorillaTransformRoar();
        if (this.vfx && this.vfx.spawnBeastSeismicWave) {
          this.vfx.spawnBeastSeismicWave(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 7.2, getThemeColors(owner?.theme || 'red').mid);
        }
      } else if (ev.type === 'beast_punch') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const side = ev.side === 'right' ? 'right' : 'left';
        if (this.sound.playGorillaSwipe) this.sound.playGorillaSwipe();
        else if (this.sound.playGorillaPunch) this.sound.playGorillaPunch();
        if (this.vfx && this.vfx.spawnBeastSwipeArc) {
          this.vfx.spawnBeastSwipeArc(pos, dir, side, getThemeColors(owner?.theme || 'red').mid, CONFIG.BEAST_ULT_PUNCH_REACH);
        }
      } else if (ev.type === 'beast_leap_slam') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const owner = sender || this.rival;
        if (this.sound.playGorillaLeapSlam) this.sound.playGorillaLeapSlam();
        if (this.vfx && this.vfx.spawnBeastSeismicWave) {
          this.vfx.spawnBeastSeismicWave(pos, CONFIG.BEAST_ULT_LEAP_RADIUS, getThemeColors(owner?.theme || 'red').mid);
        }
      } else if (ev.type === 'fire_kick') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const right = new THREE.Vector3(ev.rx ?? 1, ev.ry ?? 0, ev.rz ?? 0).normalize();
        const step = Number(ev.step) || 1;
        if (sender) {
          sender.fireKickAnimStep = step;
          sender.fireKickAnimTimer = step === 2 ? 0.42 : 0.36;
        }
        if (this.vfx.spawnFireKickArc) this.vfx.spawnFireKickArc(origin, dir, right, new THREE.Vector3(0, 1, 0), step);
        if (this.sound.playFireKick) this.sound.playFireKick(step);
      } else if (ev.type === 'fire_rush') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const ratio = Number(ev.ratio) || 0.7;
        const empowered = Boolean(ev.empowered);
        if (this.vfx.spawnFireVoxelBurst) {
          this.vfx.spawnFireVoxelBurst(pos, dir.clone().negate(), (empowered ? 1.32 : 1.0) + ratio * 0.38);
        }
        if (empowered && this.vfx) {
          this.vfx.spawnShockRing(pos, dir, 0xfffbeb, 0.32, 3.6, 0.28);
          this.vfx.spawnSparks(pos, 0xfffbeb, 10, 12, 0.12, -1);
        }
        if (this.sound.playFireRush) this.sound.playFireRush(empowered ? Math.min(1.0, ratio + 0.25) : ratio);
      } else if (ev.type === 'fire_flight') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        if (this.vfx.spawnFireVoxelBurst) this.vfx.spawnFireVoxelBurst(pos, dir.clone().negate(), 1.25);
        if (this.sound.playFireFlightStart) this.sound.playFireFlightStart();
      } else if (ev.type === 'fire_backstep') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const dir = new THREE.Vector3(ev.dx, 0, ev.dz).normalize();
        if (this.vfx.spawnFireVoxelBurst) this.vfx.spawnFireVoxelBurst(pos, dir, 0.85);
        if (this.sound.playFireBackstep) this.sound.playFireBackstep();
      } else if (ev.type === 'dark_pistol') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        this.projectiles.spawnDarkPistolBullet(owner, origin, dir, { seed: ev.seed, isRemote: true });
        if (this.sound.playDarkPistol) this.sound.playDarkPistol();
      } else if (ev.type === 'dark_scythe') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const right = new THREE.Vector3(ev.rx ?? 1, ev.ry ?? 0, ev.rz ?? 0).normalize();
        if (this.vfx.spawnDarkSlashArc) {
          this.vfx.spawnDarkSlashArc(origin, dir, right, new THREE.Vector3(0, 1, 0), Number(ev.step) || 1, Boolean(ev.isAwakened), Boolean(ev.isCharge));
        }
        if (this.sound.playDarkScytheSlash) {
          this.sound.playDarkScytheSlash(Number(ev.step) || 1, Boolean(ev.isAwakened), Boolean(ev.isCharge));
        }
      } else if (ev.type === 'dark_blackhole') {
        const owner = sender || this.rival;
        this.darkConstructs.spawnBlackHole(owner, this.vfx, this.sound, callbacks, {
          isRemote: true,
          holeId: ev.holeId,
        });
      } else if (ev.type === 'dark_reload') {
        if (this.sound.playDarkReloadStart) this.sound.playDarkReloadStart();
      } else if (ev.type === 'dark_awaken') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        if (this.vfx.spawnDarkAwakenBurst) this.vfx.spawnDarkAwakenBurst(pos);
        if (this.sound.playDarkAwaken) this.sound.playDarkAwaken();
      } else if (ev.type === 'lightning_buff') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const owner = sender || this.rival;
        if (owner && !owner.lightningHasSpear) this.lightningConstructs.clearPrimarySpearsForOwner(owner);
        const cols = getThemeColors(owner?.theme || 'red');
        this.vfx.spawnShockRing(pos, new THREE.Vector3(0, 1, 0), 0xfef08a, 0.4, 3.6, 0.28);
        this.vfx.spawnSparks(pos, cols.spark, 16, 10, 0.11, 3);
        if (this.sound.playLightningBuff) this.sound.playLightningBuff();
      } else if (ev.type === 'ice_slash') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const right = new THREE.Vector3(ev.rx ?? 1, ev.ry ?? 0, ev.rz ?? 0).normalize();
        const owner = sender || this.rival;
        const step = Number(ev.step) || 1;
        const isAmbush = Boolean(ev.isAmbush);
        if (owner) {
          owner.iceKatanaDrawn = true;
          owner.iceSlashAnimStep = step;
          owner.iceSlashAnimTimer = step === 3 ? 0.42 : 0.28;
        }
        const cols = getThemeColors(owner?.theme || 'red');
        if (this.vfx.spawnIceSlashArc) {
          this.vfx.spawnIceSlashArc(origin, dir, right, new THREE.Vector3(0, 1, 0), step, cols, isAmbush);
        }
        if (this.sound.playIceSlash) this.sound.playIceSlash(step, isAmbush);
      } else if (ev.type === 'ice_kunai') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        if (owner) owner.kunaiThrowAnimTimer = 0.19;
        this.projectiles.spawnIceKunai(owner, origin, dir, { seed: ev.seed, isRemote: true });
        if (this.sound.playIceKunai) this.sound.playIceKunai();
      } else if (ev.type === 'ice_hook_start') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        this.iceConstructs.launchHook(owner, origin, dir, this.vfx, this.sound, callbacks, {
          isRemote: true,
          hookId: ev.hookId,
        });
      } else if (ev.type === 'ice_hook_latch') {
        const anchor = new THREE.Vector3(ev.ax, ev.ay, ev.az);
        const target = ev.targetId ? this._findFighterById(ev.targetId) : null;
        this.iceConstructs.applyRemoteLatch(ev.hookId, anchor, target, this.vfx, this.sound);
      } else if (ev.type === 'ice_hook_end') {
        this.iceConstructs.applyRemoteEnd(ev.hookId);
      } else if (ev.type === 'ice_stealth') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const cols = getThemeColors(sender?.theme || 'red');
        if (sender) sender.isStealthed = Boolean(ev.active);
        if (this.vfx.spawnIceDronSmoke) this.vfx.spawnIceDronSmoke(pos, cols);
        if (this.sound.playIceDron) this.sound.playIceDron(Boolean(ev.active));
      } else if (ev.type === 'wind_shot') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const target = this._findFighterById(ev.targetId) || this.player;
        this.projectiles.spawnWindShot(owner, origin, dir, target, { seed: ev.seed, isRemote: true });
        this.sound.playWindShot((owner?.windBuffTimer || 0) > 0);
      } else if (ev.type === 'wind_cutter') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const ratio = Number(ev.ratio) || 0.7;
        this.projectiles.spawnWindCutter(owner, origin, dir, ratio, { seed: ev.seed, isRemote: true });
        this.sound.playWindCutter(ratio);
      } else if (ev.type === 'wind_tornado') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, 0, ev.dz).normalize();
        const owner = sender || this.rival;
        this.windConstructs.spawnTornado(owner, origin, dir, this.physics, this.vfx, this.sound, callbacks, {
          isRemote: true,
          tornadoId: ev.tornadoId,
          seed: ev.seed,
        });
      } else if (ev.type === 'wind_buff') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const cols = getThemeColors(sender?.theme || 'red');
        this.vfx.spawnShockRing(pos, new THREE.Vector3(0, 1, 0), 0x6ee7b7, 0.35, 3.2, 0.26);
        if (this.vfx.spawnWindSwirl) this.vfx.spawnWindSwirl(pos, new THREE.Vector3(0, 1, 0), cols.mid, 10, 1.35);
        this.sound.playWindBuff();
      } else if (ev.type === 'forest_arrow') {
        const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
        const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
        const owner = sender || this.rival;
        const mode = ev.mode || 'quick';
        const ratio = Number(ev.ratio) || 1.0;
        this.projectiles.spawnForestArrow(owner, origin, dir, {
          mode,
          chargeRatio: ratio,
          seed: ev.seed,
          volleyId: ev.volleyId || null,
          isRemote: true,
        });
        if (mode === 'snipe') this.sound.playSnipeArrow(ratio);
        else if (mode === 'poison') this.sound.playPoisonArrow();
        else this.sound.playBowShot(Boolean(ev.volleyId));
      } else if (ev.type === 'forest_buff') {
        const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
        const cols = getThemeColors(sender?.theme || 'red');
        this.vfx.spawnShockRing(pos, new THREE.Vector3(0, 1, 0), cols.mid, 0.35, 2.8, 0.28);
        this.vfx.spawnSparks(pos, cols.spark, 14, 7, 0.11, 2);
        this.sound.playForestBuff();
      } else if (ev.type === 'slam_land') {
        const pos = new THREE.Vector3(ev.px, ev.py + 0.2, ev.pz);
        const cols = getThemeColors(sender?.theme || 'red');
        this.vfx.spawnShockRing(pos, new THREE.Vector3(0, 1, 0), cols.mid, 0.4, 3.8, 0.28);
        this.sound.playHeavyImpact(0.85);
      } else if (ev.type === 'hit_confirm') {
        // 被弾側が確定した最新HP＆ガード結果を反映（stateSeq で遅延ステートのHP巻き戻りを防止）
        if (ev.attackerId === this.net.clientId && ev.guarded) {
          this.hud.showCallout('GUARDED (-75%)', false, 420);
        }
        const victim = this._findFighterById(ev.victimId);
        if (victim && victim !== this.player && typeof ev.hpAfter === 'number') {
          const seq = typeof ev.stateSeq === 'number' ? ev.stateSeq : 0;
          if (seq === 0 || seq >= (victim._confirmedHpSeq || 0)) {
            victim.hp = ev.hpAfter;
            if (seq > 0) victim._confirmedHpSeq = seq;
          }
        }
      }
    };
  }

  // 1v1または相手チーム全滅時の切断不戦勝判定（案①）
  _checkDisconnectForfeit(room, departedName) {
    if (!this.isOnlineMatch || !room || this.mode === 'result') return;
    if (this._isLocalGm()) return;
    const remainingCombat = getCombatPlayers(room.players);
    const mode = room.mode || '1v1';

    let opponentsLeft = 0;
    if (mode === '2v2') {
      const myTeam = this.player.team || 'A';
      opponentsLeft = remainingCombat.filter((p) => p.team !== myTeam).length;
    } else {
      opponentsLeft = remainingCombat.filter((p) => p.id !== this.net.clientId).length;
    }

    if (opponentsLeft === 0) {
      const reason = `対戦相手（${departedName}）が切断したため不戦勝となりました`;
      const myTeam = this.player.team || 'solo';
      if (this.net.isHost()) {
        this.net.updateMatchState({
          phase: 'result',
          matchWinnerId: this.net.clientId,
          matchWinnerTeam: mode === '2v2' ? myTeam : null,
          forfeitReason: reason,
        });
      }
      this._forfeitResultMeta = { isWin: true, reason };
      this._showMatchResult();
    }
  }

  /**
   * サーバー時刻ベースでオンライン試合フェーズ（countdown / fighting / round_end / result）を全端末一致させる
   */
  _applyOnlineMatchState(room) {
    const ms = room.matchState;
    if (!ms) return;

    const roundNum = Number(ms.roundNum) || 1;
    const phase = ms.phase || 'countdown';
    const wins = ms.wins || {};
    const teamWins = ms.teamWins || { A: 0, B: 0 };

    // 勝数Pipsを全ファイターへ同期（GM時は対戦者全員分を同期）
    if (this._isLocalGm()) {
      const orderedCombat = getCombatPlayers(room.players);
      if (room.mode === '2v2') {
        const oppTeam = this.rival.team === 'A' ? 'B' : 'A';
        this.rival.roundsWon = Number(teamWins[this.rival.team]) || 0;
        this.extraFighters.forEach((f) => {
          f.roundsWon = Number(teamWins[f.team || oppTeam]) || 0;
        });
      } else {
        orderedCombat.forEach((p, idx) => {
          const f = idx === 0 ? this.rival : this.extraFighters[idx - 1];
          if (f) f.roundsWon = Number(wins[p.id]) || 0;
        });
      }
    } else if (room.mode === '2v2') {
      const myTeam = this.player.team || 'A';
      const oppTeam = myTeam === 'A' ? 'B' : 'A';
      this.player.roundsWon = Number(teamWins[myTeam]) || 0;
      this.rival.roundsWon = Number(teamWins[oppTeam]) || 0;
    } else {
      this.player.roundsWon = Number(wins[this.net.clientId]) || 0;
      this.rival.roundsWon = Number(wins[this.rival.id]) || 0;
      this.extraFighters.forEach((f) => {
        f.roundsWon = Number(wins[f.id]) || 0;
      });
    }

    const roundKey = `${this.currentMatchRevision}_${roundNum}`;
    if (roundKey !== this._appliedOnlineRoundKey && (phase === 'countdown' || phase === 'fighting')) {
      this._appliedOnlineRoundKey = roundKey;
      this.roundNum = roundNum;
      this.net.activeRoundNum = roundNum;
      this._onlineRoundEndLock = false;
      this._onlineNextRoundLock = false;
      this._resetRoundPositions();
      if (!this._isLocalGm()) {
        this.net.sendLocalFighterState(this.player, true);
      }
    }

    const phaseKey = `${roundKey}_${phase}`;
    if (phaseKey !== this._appliedOnlinePhaseKey) {
      this._appliedOnlinePhaseKey = phaseKey;
      const pauseVisible = Boolean(this.pauseScreen && !this.pauseScreen.classList.contains('hidden'));
      if (phase === 'countdown') {
        if (pauseVisible || this.mode === 'paused') {
          this._prePauseMode = 'countdown';
        } else {
          this.mode = 'countdown';
        }
        this.sound.playRoundGong(false);
        this.hud.showBanner(ms.roundBanner || `ONLINE ROUND ${roundNum}`, 1200);
      } else if (phase === 'fighting') {
        if (pauseVisible || this.mode === 'paused') {
          this._prePauseMode = 'fighting';
        } else {
          this.mode = 'fighting';
        }
        this.hud.showBanner('DUEL!', 900);
      } else if (phase === 'round_end') {
        if (pauseVisible || this.mode === 'paused') {
          this._prePauseMode = 'round_end';
        } else {
          this.mode = 'round_end';
        }
        this.hitstopTimer = 0.16;
        this.sound.playRoundGong(true);
        if (this._isLocalGm()) {
          this.hud.showBanner(`ROUND ${roundNum} FINISHED`, 1900);
        } else {
          const iWonRound = room.mode === '2v2'
            ? ms.roundWinnerTeam === this.player.team
            : ms.roundWinnerId === this.net.clientId;
          this.hud.showBanner(iWonRound ? 'K.O. — ROUND WON!' : 'ROUND LOST...', 1900);
        }
      } else if (phase === 'result') {
        if (this._isLocalGm()) {
          this._forfeitResultMeta = {
            isWin: true,
            reason: ms.forfeitReason || 'GM観戦：試合が終了しました',
          };
        } else {
          const iWonMatch = room.mode === '2v2'
            ? ms.matchWinnerTeam === this.player.team
            : ms.matchWinnerId === this.net.clientId;
          this._forfeitResultMeta = ms.forfeitReason
            ? { isWin: iWonMatch, reason: ms.forfeitReason }
            : { isWin: iWonMatch, reason: null };
        }
        if (this.pauseScreen) this.pauseScreen.classList.add('hidden');
        this._prePauseMode = null;
        this._showMatchResult();
      }
    }
  }

  /**
   * 速度予測（デッドレコニング）＋最短角度補間＋全モーション状態反映
   */
  _applyRemoteFighterStates(dt) {
    if (!this.isOnlineMatch || !this.net.remoteStates) return;

    const nowPerf = performance.now();
    const allRemoteTargets = [this.rival, ...this.extraFighters];
    const remoteEntries = Array.from(this.net.remoteStates.entries());

    remoteEntries.forEach(([pid, st], idx) => {
      if (this.disconnectedIds.has(pid)) return;
      let targetFighter = allRemoteTargets.find((f) => f.id === pid);
      if (!targetFighter && allRemoteTargets[idx]) {
        targetFighter = allRemoteTargets[idx];
        targetFighter.id = pid;
      }
      if (!targetFighter) return;

      targetFighter.name = sanitizePlayerName(st.name, targetFighter.name);
      targetFighter.team = st.team || targetFighter.team;

      if (st.role === 'gm') return;
      // 30Hz差分受信に合わせた滑らかな速度スムージング＆指数減衰補間（カクつき＆微震えを抑制）
      const elapsedSec = THREE.MathUtils.clamp((nowPerf - (st._recvPerf || nowPerf)) * 0.001, 0, 0.09);
      const vx = st.vx || 0;
      const vy = st.vy || 0;
      const vz = st.vz || 0;
      const velAlpha = 1 - Math.exp(-16 * dt);
      targetFighter.velocity.x = THREE.MathUtils.lerp(targetFighter.velocity.x, vx, velAlpha);
      targetFighter.velocity.y = THREE.MathUtils.lerp(targetFighter.velocity.y, vy, velAlpha);
      targetFighter.velocity.z = THREE.MathUtils.lerp(targetFighter.velocity.z, vz, velAlpha);

      const predictedPos = new THREE.Vector3(
        st.px + vx * elapsedSec,
        st.py + vy * elapsedSec,
        st.pz + vz * elapsedSec
      );

      const distSq = targetFighter.position.distanceToSquared(predictedPos);
      if (distSq > 100.0) {
        targetFighter.position.copy(predictedPos);
      } else {
        // フレームレート非依存の滑らかな指数補間（近距離の微振動を抑え、高速移動は追従）
        const posAlpha = 1 - Math.exp(-(distSq > 9.0 ? 22 : 16) * dt);
        targetFighter.position.lerp(predictedPos, posAlpha);
      }

      const rotAlpha = 1 - Math.exp(-20 * dt);
      if (typeof st.yaw === 'number') {
        targetFighter.yaw = lerpAngle(targetFighter.yaw, st.yaw, rotAlpha);
      }
      if (typeof st.pitch === 'number') {
        targetFighter.pitch = THREE.MathUtils.lerp(targetFighter.pitch, st.pitch, rotAlpha);
      }

      if (typeof st.hp === 'number') {
        const stSeq = typeof st.stateSeq === 'number' ? st.stateSeq : 0;
        if (stSeq === 0 || stSeq >= (targetFighter._confirmedHpSeq || 0)) {
          targetFighter.hp = st.hp;
          if (stSeq > 0) targetFighter._confirmedHpSeq = stSeq;
        }
      }
      if (typeof st.energy === 'number') targetFighter.energy = st.energy;

      targetFighter.onGround = Boolean(st.onGround);
      targetFighter.isSliding = Boolean(st.isSliding);
      targetFighter.isWallRunning = Boolean(st.isWallRunning);
      targetFighter.wallNormal = (st.wallNx || st.wallNz)
        ? new THREE.Vector3(st.wallNx || 0, 0, st.wallNz || 0)
        : null;
      targetFighter.isHovering = Boolean(st.isHovering);
      targetFighter.isCharging = Boolean(st.isCharging);
      targetFighter.chargeRatio = st.chargeRatio || 0;
      if (st.elementId) targetFighter.elementId = normalizeElementId(st.elementId);
      targetFighter.isBarrierActive = Boolean(st.isBarrierActive);
      targetFighter.isSlamDiving = Boolean(st.isSlamDiving);
      targetFighter.isRockRushing = Boolean(st.isRockRushing);
      targetFighter.forestBuffTimer = Number(st.forestBuffTimer) || 0;
      targetFighter.windBuffTimer = Number(st.windBuffTimer) || 0;
      targetFighter.isStealthed = Boolean(st.isStealthed);
      targetFighter.isHookReeling = Boolean(st.isHookReeling);
      targetFighter.isHookAiming = Boolean(st.isHookAiming);
      targetFighter.iceKatanaDrawn = Boolean(st.iceKatanaDrawn);
      if (typeof st.lightningHasSpear === 'boolean') targetFighter.lightningHasSpear = st.lightningHasSpear;
      if (st.lightningSpearState) targetFighter.lightningSpearState = st.lightningSpearState;
      targetFighter.isLightningAiming = Boolean(st.isLightningAiming);
      targetFighter.isLightningGuarding = Boolean(st.isLightningGuarding);
      targetFighter.lightningBuffTimer = Number(st.lightningBuffTimer) || 0;
      targetFighter.darkBuffTimer = Number(st.darkBuffTimer) || 0;
      targetFighter.darkBlackHoleTimer = Number(st.darkBlackHoleTimer) || 0;
      targetFighter.darkScytheHoldTimer = Number(st.darkScytheHoldTimer) || 0;
      targetFighter.darkReloadTimer = Number(st.darkReloadTimer) || 0;
      targetFighter.isFireRushing = Boolean(st.isFireRushing);
      targetFighter.fireRushEmpowered = Boolean(st.fireRushEmpowered);
      targetFighter.fireRushBuffTimer = Number(st.fireRushBuffTimer) || 0;
      targetFighter.isFireFlying = Boolean(st.isFireFlying);
      targetFighter.isBlastAiming = Boolean(st.isBlastAiming);
      targetFighter.isBlastAccelAiming = Boolean(st.isBlastAccelAiming);
      if (st.blastCastHand) targetFighter.blastCastHand = st.blastCastHand;
      const nowMs = performance.now();
      const ultHeld = (targetFighter._blastUltRemoteHoldUntil || 0) > nowMs && targetFighter.hp > 0;
      if (st.isBlastUltChanneling) {
        targetFighter.isBlastUltChanneling = true;
        targetFighter.blastUltProgress = Math.max(targetFighter.blastUltProgress || 0, Number(st.blastUltProgress) || 0);
      } else if (ultHeld) {
        targetFighter.isBlastUltChanneling = true;
        targetFighter.blastUltTimer = (targetFighter.blastUltTimer || 0) + dt;
        targetFighter.blastUltProgress = THREE.MathUtils.clamp(
          targetFighter.blastUltTimer / Math.max(0.1, CONFIG.BLAST_ULT_CHARGE_TIME),
          0,
          1
        );
      } else {
        targetFighter.isBlastUltChanneling = false;
        targetFighter.blastUltProgress = 0;
      }
      if (targetFighter.blastCastFlashTimer > 0) {
        targetFighter.blastCastFlashTimer = Math.max(0, targetFighter.blastCastFlashTimer - dt);
      }
      targetFighter.fireBackstepTimer = Number(st.fireBackstepTimer) || 0;
      if (targetFighter.fireKickAnimTimer > 0) {
        targetFighter.fireKickAnimTimer = Math.max(0, targetFighter.fireKickAnimTimer - dt);
      }
      if ((targetFighter.isFireFlying || targetFighter.isFireRushing || (targetFighter.fireBackstepTimer || 0) > 0.05) && targetFighter.hp > 0) {
        targetFighter._fireTrailTimer = (targetFighter._fireTrailTimer || 0) - dt;
        if (targetFighter._fireTrailTimer <= 0 && this.vfx.spawnFireVoxelTrail) {
          targetFighter._fireTrailTimer = 0.03;
          this.vfx.spawnFireVoxelTrail(targetFighter.getCenterPosition(), targetFighter.isFireFlying ? 4 : 3);
        }
      }
      if (targetFighter.iceSlashAnimTimer > 0) {
        targetFighter.iceSlashAnimTimer = Math.max(0, targetFighter.iceSlashAnimTimer - dt);
      }
      if (targetFighter.kunaiThrowAnimTimer > 0) {
        targetFighter.kunaiThrowAnimTimer = Math.max(0, targetFighter.kunaiThrowAnimTimer - dt);
      }
      targetFighter.poisonTimer = st.isPoisoned ? 0.5 : 0;
      if (st.isPoisoned && targetFighter.hp > 0) {
        targetFighter.poisonVfxTimer = (targetFighter.poisonVfxTimer || 0) - dt;
        if (targetFighter.poisonVfxTimer <= 0) {
          targetFighter.poisonVfxTimer = 0.24;
          this.vfx.spawnPoisonBubble(targetFighter.getCenterPosition());
        }
      }
      targetFighter.isBeastMode = Boolean(st.isBeastMode);
      targetFighter.beastDrummingTimer = Number(st.beastDrummingTimer) || 0;
      targetFighter.isBeastGuarding = Boolean(st.isBeastGuarding);
      targetFighter.isBeastLeaping = Boolean(st.isBeastLeaping);
      targetFighter.beastBirdFiring = Boolean(st.beastBirdFiring);
      targetFighter.beastSnakeTimer = Number(st.beastSnakeTimer) || 0;
      targetFighter.beastPunchSeq = Number(st.beastPunchSeq) || 0;
      targetFighter.beastPunchStep = Number(st.beastPunchStep) || 0;
      targetFighter.venomTicksRemaining = st.isVenomed ? 1 : 0;
      if (st.isVenomed && targetFighter.hp > 0) {
        targetFighter.venomVfxTimer = (targetFighter.venomVfxTimer || 0) - dt;
        if (targetFighter.venomVfxTimer <= 0) {
          targetFighter.venomVfxTimer = 0.24;
          if (this.vfx.spawnPoisonBubble) this.vfx.spawnPoisonBubble(targetFighter.getCenterPosition());
        }
      }
      targetFighter.paralyzeTimer = st.isParalyzed ? 0.5 : 0;
      if (st.isParalyzed && targetFighter.hp > 0) {
        targetFighter.paralyzeVfxTimer = (targetFighter.paralyzeVfxTimer || 0) - dt;
        if (targetFighter.paralyzeVfxTimer <= 0) {
          targetFighter.paralyzeVfxTimer = 0.14;
          const cp = targetFighter.getCenterPosition();
          this.vfx.spawnSparks(
            new THREE.Vector3(cp.x + (Math.random() - 0.5) * 0.9, cp.y + (Math.random() - 0.5) * 1.1, cp.z + (Math.random() - 0.5) * 0.9),
            Math.random() < 0.6 ? 0xfef08a : 0x38bdf8,
            2,
            5.5,
            0.09,
            2.0
          );
        }
      }
      targetFighter.dashTimer = st.dashTimer || 0;

      // 左手連射・追尾詠唱シーケンスが増えたら三人称の腕振りモーションを再生
      if (typeof st.boltSeq === 'number' && st.boltSeq > (targetFighter.boltFiredSeq || 0)) {
        targetFighter.boltFiredSeq = st.boltSeq;
        targetFighter.boltCooldown = CONFIG.BOLT_INTERVAL;
      }
      if (typeof st.homingSeq === 'number' && st.homingSeq > (targetFighter.homingFiredSeq || 0)) {
        targetFighter.homingFiredSeq = st.homingSeq;
        targetFighter.homingCooldown = CONFIG.HOMING_COOLDOWN;
      }
      if (targetFighter.boltCooldown > 0) targetFighter.boltCooldown = Math.max(0, targetFighter.boltCooldown - dt);
      if (targetFighter.homingCooldown > 0) targetFighter.homingCooldown = Math.max(0, targetFighter.homingCooldown - dt);
      if (targetFighter.groundSlamAnimTimer > 0) targetFighter.groundSlamAnimTimer = Math.max(0, targetFighter.groundSlamAnimTimer - dt);

      if (targetFighter.tpMesh) {
        targetFighter.tpMesh.root.visible = targetFighter.hp > 0;
      }
    });
  }

  _renderLobbyRoom(room) {
    const codeEl = document.getElementById('lobby-room-code');
    const joinPanel = document.getElementById('lobby-join-panel');
    const roomPanel = document.getElementById('lobby-room-panel');
    const readyBtn = document.getElementById('lobby-ready-btn');
    const startBtn = document.getElementById('lobby-start-btn');

    if (!room) {
      codeEl.textContent = '------';
      joinPanel.classList.remove('hidden');
      roomPanel.classList.add('hidden');
      readyBtn.classList.add('hidden');
      startBtn.classList.add('hidden');
      startBtn.disabled = true;
      return;
    }

    codeEl.textContent = room.code;
    joinPanel.classList.add('hidden');
    roomPanel.classList.remove('hidden');

    if (room.stageId && room.stageId !== this.selectedStageId) {
      this.selectedStageId = room.stageId;
      this._loadStage(room.stageId);
    }
    this.selectedMode = room.mode || '1v1';
    this.selectedMaxPlayers = Math.min(
      CONFIG.MAX_COMBAT_PLAYERS,
      Math.max(CONFIG.MIN_PLAYERS, Number(room.maxPlayers) || CONFIG.MAX_COMBAT_PLAYERS)
    );
    this._renderLobbyStageButtons();

    const isHost = Boolean(room.hostId && String(room.hostId) === String(this.net.clientId));
    document.querySelectorAll('#lobby-mode-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === this.selectedMode);
      btn.disabled = !isHost;
    });
    document.querySelectorAll('#lobby-cap-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.cap) === this.selectedMaxPlayers);
      btn.disabled = !isHost;
    });
    document.querySelectorAll('#lobby-stage-selector .pill-btn').forEach((btn) => {
      btn.disabled = !isHost;
    });

    const allSorted = sortPlayersDeterministically(room.players);
    const combatPlayers = allSorted.filter((p) => (p.role || 'player') !== 'gm');
    const gmPlayers = allSorted.filter((p) => (p.role || 'player') === 'gm');

    const combatCountEl = document.getElementById('lobby-combat-count');
    const gmCountEl = document.getElementById('lobby-gm-count');
    if (combatCountEl) combatCountEl.textContent = `${combatPlayers.length}/${this.selectedMaxPlayers}`;
    if (gmCountEl) gmCountEl.textContent = `${gmPlayers.length}/${CONFIG.MAX_GM_SPECTATORS}`;

    const me = room.players?.[this.net.clientId];
    const myRole = me?.role || 'player';
    document.querySelectorAll('#lobby-role-selector .pill-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.role === myRole);
    });
    // GM選択時は属性選択ブロックを非表示にしてUIを簡潔化
    const elemBlock = document.getElementById('lobby-element-block');
    if (elemBlock) elemBlock.classList.toggle('hidden', myRole === 'gm');

    const rosterEl = document.getElementById('lobby-player-list');
    rosterEl.innerHTML = '';

    const colorLabels = ['青', '赤', '緑', '黄'];
    let combatIdx = 0;

    allSorted.forEach((p) => {
      const isGm = (p.role || 'player') === 'gm';
      const li = document.createElement('li');
      li.className = `roster-item ${isGm ? 'gm-role' : (p.team === 'B' ? 'team-b' : '')}`;

      const nameSpan = document.createElement('span');
      const hostMark = p.id === room.hostId ? ' ★HOST' : '';
      if (isGm) {
        nameSpan.textContent = `[GM 4分割観戦] ${sanitizePlayerName(p.name, 'GM')}${hostMark}`;
      } else {
        const teamLabel = this.selectedMode === '2v2' ? `[TEAM ${p.team || 'A'}] ` : `P${combatIdx + 1}(${colorLabels[combatIdx % 4]}) `;
        const elBadge = getElementById(p.elementId).shortName;
        nameSpan.textContent = `${teamLabel}${sanitizePlayerName(p.name, 'MAGE')} [${elBadge}]${hostMark}`;
        combatIdx += 1;
      }

      const tagSpan = document.createElement('span');
      if (isGm) {
        tagSpan.className = 'roster-tag gm';
        tagSpan.textContent = 'GM SPECTATOR';
      } else {
        const isReady = p.id === room.hostId || Boolean(p.ready);
        tagSpan.className = `roster-tag ${isReady ? 'ready' : ''}`;
        tagSpan.textContent = isReady ? 'READY' : 'WAITING';
      }

      li.appendChild(nameSpan);
      li.appendChild(tagSpan);
      rosterEl.appendChild(li);
    });

    if (isHost) {
      readyBtn.classList.add('hidden');
      startBtn.classList.remove('hidden');
      const allCombatReady = combatPlayers.every((p) => p.id === room.hostId || Boolean(p.ready));
      const enoughCombatPlayers = !this.net.onlineEnabled || combatPlayers.length >= CONFIG.MIN_PLAYERS;
      startBtn.disabled = !(allCombatReady && enoughCombatPlayers);
    } else if (myRole === 'gm') {
      // GMは自動READY扱いのためREADYボタン不要
      startBtn.classList.add('hidden');
      startBtn.disabled = true;
      readyBtn.classList.add('hidden');
    } else {
      startBtn.classList.add('hidden');
      startBtn.disabled = true;
      readyBtn.classList.remove('hidden');
      const meReady = Boolean(me?.ready);
      readyBtn.textContent = meReady ? 'READY 解除' : 'READY する';
      readyBtn.classList.toggle('ready-active', meReady);
    }
  }

  openLobby() {
    this.sound.init();
    this._syncPlayerName(document.getElementById('player-name-input').value);
    this._exitGmQuadMode();
    this.net.resumeRoomListSubscription();
    this.mode = 'lobby';
    this.titleScreen.classList.add('hidden');
    this.lobbyScreen.classList.remove('hidden');
    this._renderLobbyRoom(this.net.getActiveRoom());
  }

  _loadStage(stageId) {
    if (this.currentStage) {
      this.currentStage.dispose(this.engine.scene);
    }
    this.earthConstructs.clear(this.physics);
    this.windConstructs.clear();
    this.iceConstructs.clear();
    this.lightningConstructs.clear();
    this.darkConstructs.clear();
    this.blastConstructs.clear();
    this.beastConstructs.clear();
    this.vfx.clear(this.physics);
    this.physics.clear();
    this.projectiles.clear();

    this.currentStage = createStageById(stageId);
    this.currentStage.build(this.engine.scene, this.physics, this.texFactory);
    if (this.currentStage && this.currentStage.setQuality) {
      this.currentStage.setQuality(this.qualityLevel);
    }

    this._resetRoundPositions();
    if (this.mode === 'title') this._poseTitleFaceoff();
  }

  _getTrainingDummySpawn() {
    return {
      position: new THREE.Vector3(0, 6.6, 0),
      yaw: Math.PI,
    };
  }

  _buildSpawnSlots(mode) {
    const baseSpawns = Array.isArray(this.currentStage?.spawns) ? this.currentStage.spawns : [];
    const s0 = baseSpawns[0]
      ? { position: baseSpawns[0].position.clone(), yaw: baseSpawns[0].yaw ?? 0 }
      : { position: new THREE.Vector3(0, 4.6, 52.5), yaw: 0 };
    const s1 = baseSpawns[1]
      ? { position: baseSpawns[1].position.clone(), yaw: baseSpawns[1].yaw ?? Math.PI }
      : { position: new THREE.Vector3(0, 4.6, -52.5), yaw: Math.PI };

    if (mode === '2v2') {
      const slot0 = { position: new THREE.Vector3(s0.position.x - 4.5, s0.position.y, s0.position.z), yaw: s0.yaw };
      const slot2 = { position: new THREE.Vector3(s0.position.x + 4.5, s0.position.y, s0.position.z), yaw: s0.yaw };
      const slot1 = { position: new THREE.Vector3(s1.position.x - 4.5, s1.position.y, s1.position.z), yaw: s1.yaw };
      const slot3 = { position: new THREE.Vector3(s1.position.x + 4.5, s1.position.y, s1.position.z), yaw: s1.yaw };
      return [slot0, slot1, slot2, slot3];
    }

    const slot2 = baseSpawns[2]
      ? { position: baseSpawns[2].position.clone(), yaw: baseSpawns[2].yaw ?? -Math.PI * 0.5 }
      : { position: new THREE.Vector3(-52.5, 4.6, 0), yaw: -Math.PI * 0.5 };
    const slot3 = baseSpawns[3]
      ? { position: baseSpawns[3].position.clone(), yaw: baseSpawns[3].yaw ?? Math.PI * 0.5 }
      : { position: new THREE.Vector3(52.5, 4.6, 0), yaw: Math.PI * 0.5 };

    return [s0, s1, slot2, slot3];
  }

  _syncRosterFightersForMatch() {
    const room = this.net.getActiveRoom();
    this.extraFighters = [];
    Object.values(this.tpMeshPool).forEach((m) => {
      m.root.visible = false;
    });

    this.player.name = this.playerName;
    this.player.team = 'solo';

    if (!this.isOnlineMatch || !room || !room.players) {
      this.player.id = 'player';
      this.player.theme = 'blue';
      this.player.tpMesh = this.tpMeshPool.blue;
      this.player.fpRig.setTheme('blue');

      this.player.elementId = this.elementId;
      this.rival.id = 'rival';
      this.rival.name = this.rivalCtrl.getDisplayName();
      this.rival.team = 'solo';
      this.rival.theme = 'red';
      this.rival.elementId = this.rivalElementId;
      this.rival.tpMesh = this.tpMeshPool.red;
      this.rival.tpMesh.root.visible = true;
      return {
        orderedIds: ['player', 'rival'],
        mode: '1v1',
        localIsGm: false,
      };
    }

    // オンライン対戦：対戦プレイヤーのみを決定論的順で 1P青 / 2P赤 / 3P緑 / 4P黄 へ厳密割り当て
    const combatRoster = getCombatPlayers(room.players);
    const mode = room.mode || '1v1';
    const localIsGm = (room.players?.[this.net.clientId]?.role || 'player') === 'gm';
    const themeByPid = {};
    combatRoster.forEach((p, idx) => {
      themeByPid[p.id] = ROSTER_THEMES[idx % ROSTER_THEMES.length];
    });

    if (localIsGm) {
      this.player.id = this.net.clientId;
      this.player.team = 'spectator';
      this.player.hp = 0;

      if (combatRoster[0]) {
        const p0 = combatRoster[0];
        const t0 = themeByPid[p0.id] || 'blue';
        this.rival.id = p0.id;
        this.rival.name = sanitizePlayerName(p0.name, 'P1');
        this.rival.team = mode === '2v2' ? (p0.team || 'A') : 'solo';
        this.rival.theme = t0;
        this.rival.elementId = normalizeElementId(p0.elementId);
        this.rival.tpMesh = this.tpMeshPool[t0];
        this.rival.tpMesh.root.visible = !this.disconnectedIds.has(p0.id);
      }

      for (let i = 1; i < combatRoster.length; i += 1) {
        const pInfo = combatRoster[i];
        const eTheme = themeByPid[pInfo.id] || ROSTER_THEMES[i % 4];
        const extra = new Fighter(pInfo.id, sanitizePlayerName(pInfo.name, `P${i + 1}`), false);
        extra.team = mode === '2v2' ? (pInfo.team || (i % 2 === 0 ? 'A' : 'B')) : 'solo';
        extra.theme = eTheme;
        extra.elementId = normalizeElementId(pInfo.elementId);
        extra.tpMesh = this.tpMeshPool[eTheme];
        extra.tpMesh.root.visible = !this.disconnectedIds.has(pInfo.id);
        this.extraFighters.push(extra);
      }

      return {
        orderedIds: combatRoster.map((p) => p.id),
        mode,
        localIsGm: true,
      };
    }

    const meData = combatRoster.find((p) => p.id === this.net.clientId);
    const myTheme = themeByPid[this.net.clientId] || 'blue';
    this.player.id = this.net.clientId;
    this.player.theme = myTheme;
    this.player.elementId = normalizeElementId(meData?.elementId || this.elementId);
    this.player.team = mode === '2v2' ? (meData?.team || 'A') : 'solo';
    this.player.tpMesh = this.tpMeshPool[myTheme];
    this.player.fpRig.setTheme(myTheme);

    const others = combatRoster.filter((p) => p.id !== this.net.clientId);
    if (others[0]) {
      const rTheme = themeByPid[others[0].id] || 'red';
      this.rival.id = others[0].id;
      this.rival.name = sanitizePlayerName(others[0].name, 'RIVAL');
      this.rival.team = mode === '2v2' ? (others[0].team || 'B') : 'solo';
      this.rival.theme = rTheme;
      this.rival.elementId = normalizeElementId(others[0].elementId);
      this.rival.tpMesh = this.tpMeshPool[rTheme];
      this.rival.tpMesh.root.visible = !this.disconnectedIds.has(this.rival.id);
    } else {
      this.rival.id = 'rival';
      this.rival.name = 'TRAINING MAGE';
      this.rival.team = mode === '2v2' ? 'B' : 'solo';
      this.rival.theme = 'red';
      this.rival.tpMesh = this.tpMeshPool.red;
      this.rival.tpMesh.root.visible = true;
    }

    for (let i = 1; i < others.length; i += 1) {
      const pInfo = others[i];
      const eTheme = themeByPid[pInfo.id] || ROSTER_THEMES[(i + 1) % 4];
      const extra = new Fighter(pInfo.id, sanitizePlayerName(pInfo.name, `MAGE ${i + 2}`), false);
      extra.team = mode === '2v2' ? (pInfo.team || (i % 2 === 0 ? 'A' : 'B')) : 'solo';
      extra.theme = eTheme;
      extra.elementId = normalizeElementId(pInfo.elementId);
      extra.tpMesh = this.tpMeshPool[eTheme];
      extra.tpMesh.root.visible = !this.disconnectedIds.has(extra.id);
      this.extraFighters.push(extra);
    }

    return {
      orderedIds: combatRoster.map((p) => p.id),
      mode,
      localIsGm: false,
    };
  }

  _resetRoundPositions() {
    this._exitSpectatorMode();
    this._appliedDamageHitIds.clear();
    const syncInfo = this._syncRosterFightersForMatch() || { orderedIds: ['player', 'rival'], mode: '1v1', localIsGm: false };
    const slots = this._buildSpawnSlots(syncInfo.mode);

    if (this.isTrainingMode) {
      const [pSpawn] = this.currentStage.spawns;
      const dummySpawn = this._getTrainingDummySpawn();
      this.player.resetForRound(pSpawn.position, pSpawn.yaw);
      this.player.invincible = true;
      this.rival.resetForRound(dummySpawn.position, dummySpawn.yaw);
      this.rival.invincible = false;
      this.rival.tpMesh.root.visible = true;
      this.playerCtrl.setLook(pSpawn.yaw, 0);
      this.rivalCtrl.reset(dummySpawn.yaw);
    } else if (this.isOnlineMatch && this.net.getActiveRoom()) {
      const orderedIds = syncInfo.orderedIds;
      if (syncInfo.localIsGm) {
        this.player.hp = 0;
        this.player.invincible = true;
        const combatFighters = [this.rival, ...this.extraFighters];
        combatFighters.forEach((cf, idx) => {
          const rIdx = orderedIds.indexOf(cf.id);
          const rSlot = slots[(rIdx >= 0 ? rIdx : idx) % slots.length];
          cf.resetForRound(rSlot.position, rSlot.yaw);
          cf.invincible = false;
          if (this.disconnectedIds.has(cf.id)) {
            cf.hp = 0;
            if (cf.tpMesh) cf.tpMesh.root.visible = false;
          } else if (cf.tpMesh) {
            cf.tpMesh.root.visible = true;
          }
        });
      } else {
        const myIndex = Math.max(0, orderedIds.indexOf(this.net.clientId));
        const mySlot = slots[myIndex % slots.length];
        this.player.resetForRound(mySlot.position, mySlot.yaw);
        this.player.invincible = false;
        this.playerCtrl.setLook(mySlot.yaw, 0);

        const remoteFighters = [this.rival, ...this.extraFighters];
        remoteFighters.forEach((rf) => {
          const rIdx = orderedIds.indexOf(rf.id);
          const rSlot = slots[(rIdx >= 0 ? rIdx : 1) % slots.length];
          rf.resetForRound(rSlot.position, rSlot.yaw);
          rf.invincible = false;
          if (this.disconnectedIds.has(rf.id)) {
            rf.hp = 0;
            if (rf.tpMesh) rf.tpMesh.root.visible = false;
          } else if (rf.tpMesh) {
            rf.tpMesh.root.visible = true;
          }
        });
      }
      this.rivalCtrl.reset(slots[1 % slots.length].yaw);
    } else {
      const [pSpawn, rSpawn] = this.currentStage.spawns;
      this.player.resetForRound(pSpawn.position, pSpawn.yaw);
      this.player.invincible = false;
      this.rival.resetForRound(rSpawn.position, rSpawn.yaw);
      this.rival.invincible = false;
      this.rival.tpMesh.root.visible = true;
      this.playerCtrl.setLook(pSpawn.yaw, 0);
      this.rivalCtrl.reset(rSpawn.yaw);
    }

    this.dummyRespawnTimer = 0;
    this.earthConstructs.clear(this.physics);
    this.windConstructs.clear();
    this.iceConstructs.clear();
    this.lightningConstructs.clear();
    this.darkConstructs.clear();
    this.blastConstructs.clear();
    this.beastConstructs.clear();
    this.projectiles.clear();
    this.vfx.clear(this.physics);
    if (this.currentStage) this.currentStage.resetDestructibles(this.physics);
    if (this.isGmQuadMode) this._refreshGmQuadSlots(this.net.getActiveRoom());
  }

  _poseTitleFaceoff() {
    this._exitGmQuadMode();
    this.extraFighters = [];
    Object.values(this.tpMeshPool).forEach((m) => {
      m.root.visible = false;
    });
    this.player.theme = 'blue';
    this.player.tpMesh = this.tpMeshPool.blue;
    this.player.fpRig.setTheme('blue');
    this.rival.theme = 'red';
    this.rival.tpMesh = this.tpMeshPool.red;
    this.player.tpMesh.root.visible = true;
    this.rival.tpMesh.root.visible = true;

    this.player.name = this.playerName;
    this.player.position.set(-2.6, 6.5, 0.0);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = -Math.PI * 0.5;
    this.player.pitch = 0;
    this.player.onGround = true;
    this.player.isCharging = false;
    this.player.isBarrierActive = false;

    this.rival.id = 'rival';
    this.rival.name = 'CRIMSON ARCHMAGE';
    this.rival.team = 'solo';
    this.rival.position.set(2.6, 6.5, 0.0);
    this.rival.velocity.set(0, 0, 0);
    this.rival.yaw = Math.PI * 0.5;
    this.rival.pitch = 0;
    this.rival.onGround = true;
    this.rival.isCharging = false;
    this.rival.isBarrierActive = false;
  }

  startMatch({ fromLobby = false, matchRevision = null, room = null } = {}) {
    this.sound.init();
    this._syncPlayerName(document.getElementById('player-name-input').value);

    const activeRoom = room || this.net.getActiveRoom();
    const combatCount = getCombatPlayers(activeRoom?.players).length;
    this.isOnlineMatch = Boolean(fromLobby && this.net.onlineEnabled && activeRoom && combatCount >= CONFIG.MIN_PLAYERS);
    // 試合中はロビー一覧のFirebase購読を停止し、不要な通信・裏DOM更新を完全に遮断する
    this.net.pauseRoomListSubscription();
    this.isTrainingMode = !this.isOnlineMatch && !fromLobby && this.selectedDifficulty === 'training';
    this.disconnectedIds.clear();
    this._forfeitResultMeta = null;
    this._appliedOnlineRoundKey = '';
    this._appliedOnlinePhaseKey = '';
    this._onlineRoundEndLock = false;
    this._onlineNextRoundLock = false;

    if (this.isOnlineMatch) {
      const nextRev =
        typeof matchRevision === 'number'
          ? matchRevision
          : Number(activeRoom?.matchRevision) || this.currentMatchRevision + 1;
      this.currentMatchRevision = nextRev;
      this.net.resetMatchSyncCache(nextRev, 1);
    } else {
      this.currentMatchRevision = 0;
    }

    this.rivalCtrl.setDifficulty(this.selectedDifficulty);
    const syncInfo = this._syncRosterFightersForMatch();
    this.hud.setRivalName(this._getTrackedEnemyForHUD().name);
    this.hud.setTrainingModeUI(this.isTrainingMode, false);

    this.player.roundsWon = 0;
    this.rival.roundsWon = 0;
    this.extraFighters.forEach((f) => {
      f.roundsWon = 0;
    });
    this.roundNum = 1;
    this.roundTimer = CONFIG.ROUND_TIME_SEC;
    this.phaseTimer = 0;
    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.ultRumbleTimer = 0;
    this.ultRumbleStrength = 0;
    this.dummyRespawnTimer = 0;
    this._prePauseMode = null;
    this._resumeLockGraceUntil = 0;
    this.stats = { guards: 0, clashes: 0, maxSpeed: 0 };

    this.titleScreen.classList.add('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.pauseScreen.classList.add('hidden');
    this.resultScreen.classList.add('hidden');

    if (this.isOnlineMatch && syncInfo?.localIsGm) {
      this._enterGmQuadMode();
    } else {
      this._exitGmQuadMode();
    }

    if (this.isOnlineMatch && activeRoom?.matchState) {
      this._applyOnlineMatchState(activeRoom);
    } else {
      this._startRound();
    }

    if (this.isGmQuadMode) {
      this.playerCtrl.setActive(false);
    } else {
      this.playerCtrl.setActive(true);
      this.playerCtrl.requestPointerLock();
    }
  }

  _startRound() {
    this._resetRoundPositions();
    this.roundTimer = CONFIG.ROUND_TIME_SEC;
    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.ultRumbleTimer = 0;
    this.ultRumbleStrength = 0;

    if (this.isTrainingMode) {
      this.mode = 'fighting';
      this.phaseTimer = 0;
      this.hud.showBanner('TRAINING MODE', 1100);
    } else {
      this.mode = 'countdown';
      this.phaseTimer = 1.65;
      this.sound.playRoundGong(false);
      this.hud.showBanner(`ROUND ${this.roundNum}`, 1200);
    }
  }

  togglePause(forcePause = false) {
    if (this.mode === 'paused' && !forcePause) {
      this.resumeGame();
      return;
    }
    if (this.mode === 'fighting' || this.mode === 'countdown') {
      this._prePauseMode = this.mode;
      this.mode = 'paused';
      this.playerCtrl.setActive(false);
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock();
      }
      this.pauseScreen.classList.remove('hidden');
    }
  }

  resumeGame() {
    const pauseOpen = Boolean(this.pauseScreen && !this.pauseScreen.classList.contains('hidden'));
    if (this.mode !== 'paused' && !pauseOpen) return;
    this._resumeLockGraceUntil = performance.now() + 1200;
    if (this.pauseScreen) {
      this.pauseScreen.classList.add('hidden');
    }
    const activeRoom = this.isOnlineMatch && this.net ? this.net.getActiveRoom() : null;
    const netPhase = activeRoom && activeRoom.matchState ? activeRoom.matchState.phase : null;
    const restoredMode =
      (netPhase === 'fighting' || netPhase === 'countdown' || netPhase === 'round_end')
        ? netPhase
        : (this._prePauseMode || 'fighting');
    this._prePauseMode = null;
    this.mode = restoredMode;
    if (!this.isGmQuadMode && this.playerCtrl) {
      this.playerCtrl.setActive(true);
      this.playerCtrl.requestPointerLock();
    }
  }

  async returnToTitle() {
    this._exitSpectatorMode();
    this._exitGmQuadMode();
    this._appliedDamageHitIds.clear();
    this.net.resumeRoomListSubscription();
    await this.net.leaveRoom().catch(() => {});
    this.mode = 'title';
    this.isTrainingMode = false;
    this.isOnlineMatch = false;
    this.currentMatchRevision = 0;
    this.disconnectedIds.clear();
    this._forfeitResultMeta = null;
    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.ultRumbleTimer = 0;
    this.ultRumbleStrength = 0;
    this.player.invincible = false;
    this.hud.setTrainingModeUI(false, false);
    this.playerCtrl.setActive(false);
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    this.pauseScreen.classList.add('hidden');
    this.resultScreen.classList.add('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.titleScreen.classList.remove('hidden');
    this._renderLobbyRoom(null);
    this._resetRoundPositions();
    this._poseTitleFaceoff();
  }

  _createCombatCallbacks() {
    return {
      isOnlineMatch: this.isOnlineMatch,
      onCallout: (text, isGold) => this.hud.showCallout(text, isGold),
      onBoltFire: (owner, origin, dir, target) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'bolt',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          targetId: target ? target.id : null,
          seed: Math.floor(Math.random() * 999999) + 1,
        });
      },
      onHomingFire: (owner, origin, dir, right, target) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'homing',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          rx: Number(right.x.toFixed(4)),
          ry: Number(right.y.toFixed(4)),
          rz: Number(right.z.toFixed(4)),
          targetId: target ? target.id : null,
          seed: Math.floor(Math.random() * 999999) + 1,
        });
      },
      onBeamFire: (ratio, origin, dir, owner, seed) => {
        if (owner === this.player && !this._isLocalGm()) {
          this.screenShake = Math.max(this.screenShake, 0.14 + ratio * 0.22);
          if (ratio >= 0.85) {
            this.hud.triggerScreenFlashLine((Math.random() - 0.5) * 0.6);
          }
          if (this.isOnlineMatch && origin && dir) {
            this.net.sendCombatEvent({
              type: 'beam',
              ox: Number(origin.x.toFixed(3)),
              oy: Number(origin.y.toFixed(3)),
              oz: Number(origin.z.toFixed(3)),
              dx: Number(dir.x.toFixed(4)),
              dy: Number(dir.y.toFixed(4)),
              dz: Number(dir.z.toFixed(4)),
              ratio: Number(ratio.toFixed(2)),
              seed: seed || Math.floor(Math.random() * 999999) + 1,
            });
          }
        }
      },
      onLightningThrow: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'lightning_throw', ...payload });
      },
      onLightningRecall: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'lightning_recall', ...payload });
      },
      onLightningStrike: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'lightning_strike', ...payload });
      },
      onLightningShock: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'lightning_shock', ...payload });
      },
      onBeastBirdFire: (owner, projId, origin, dir, speciesIdx) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_bird',
          projId,
          speciesIdx,
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onBeastSnakeWhip: (owner, projId, dir) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_snake',
          projId,
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onBeastSummon: (owner, kind, pos, dir, ids) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_summon',
          kind,
          ids,
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onBeastSummonDamage: (summonId, dmg, pt) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_summon_dmg',
          summonId,
          dmg: Math.round(dmg),
          px: Number(pt.x.toFixed(3)),
          py: Number(pt.y.toFixed(3)),
          pz: Number(pt.z.toFixed(3)),
        });
      },
      onBeastUltStart: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_ult',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onBeastPunch: (owner, pos, dir, side) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_punch',
          side,
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onBeastLeapSlam: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'beast_leap_slam',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onBlastBombFire: (owner, projId, origin, dir, isScatter) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'blast_bomb',
          projId,
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          isScatter: Boolean(isScatter),
        });
      },
      onBlastAccelFire: (owner, projId, origin, dir) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'blast_accel',
          projId,
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onBlastScatterFire: (owner, items) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'blast_scatter',
          items: items.map((it) => ({
            id: it.id,
            ox: Number(it.origin.x.toFixed(3)),
            oy: Number(it.origin.y.toFixed(3)),
            oz: Number(it.origin.z.toFixed(3)),
            dx: Number(it.dir.x.toFixed(4)),
            dy: Number(it.dir.y.toFixed(4)),
            dz: Number(it.dir.z.toFixed(4)),
          })),
        });
      },
      onBlastUltStart: (owner, projId, center) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'blast_ult',
          projId,
          px: Number(center.x.toFixed(3)),
          py: Number(center.y.toFixed(3)),
          pz: Number(center.z.toFixed(3)),
        });
      },
      onBlastDetonate: (owner, projId, pos, radius, isUlt, isScatter = false, seed = 701) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'blast_detonate',
          projId,
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          radius: Number(radius.toFixed(2)),
          isUlt: Boolean(isUlt),
          isScatter: Boolean(isScatter),
          theme: owner?.theme || 'blue',
          seed,
        });
      },
      onFireKick: (owner, origin, dir, right, step) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'fire_kick',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          rx: Number(right.x.toFixed(4)),
          ry: Number(right.y.toFixed(4)),
          rz: Number(right.z.toFixed(4)),
          step,
        });
      },
      onFireRushStart: (owner, pos, dir, ratio, empowered = false) => {
        if (owner === this.player && !this._isLocalGm()) {
          this.screenShake = Math.max(this.screenShake, (empowered ? 0.22 : 0.14) + ratio * 0.14);
        }
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'fire_rush',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          ratio: Number(ratio.toFixed(2)),
          empowered: Boolean(empowered),
        });
      },
      onFireFlightStart: (owner, pos, dir) => {
        if (owner === this.player && !this._isLocalGm()) {
          this.screenShake = Math.max(this.screenShake, 0.24);
        }
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'fire_flight',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onFireBackstep: (owner, pos, dir) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'fire_backstep',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onDarkPistolFire: (owner, origin, dir, seed) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'dark_pistol',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          seed,
        });
      },
      onDarkScytheSlash: (owner, origin, dir, right, step, isAwakened, isCharge) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'dark_scythe',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          rx: Number(right.x.toFixed(4)),
          ry: Number(right.y.toFixed(4)),
          rz: Number(right.z.toFixed(4)),
          step,
          isAwakened: Boolean(isAwakened),
          isCharge: Boolean(isCharge),
        });
      },
      onDarkBlackHoleStart: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'dark_blackhole', ...payload });
      },
      onDarkReloadStart: (owner) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'dark_reload' });
      },
      onDarkSoulDrain: (owner, amount, isActivation) => {
        if (owner === this.player && !this._isLocalGm()) {
          this.hud.triggerDarkDrainPulse(isActivation);
        }
      },
      onDarkAwaken: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'dark_awaken',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onLightningBuff: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'lightning_buff',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onIceSlash: (owner, origin, dir, right, step, isAmbush) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'ice_slash',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          rx: Number(right.x.toFixed(4)),
          ry: Number(right.y.toFixed(4)),
          rz: Number(right.z.toFixed(4)),
          step,
          isAmbush: Boolean(isAmbush),
        });
      },
      onIceKunaiFire: (owner, origin, dir, seed) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'ice_kunai',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          seed,
        });
      },
      onIceHookStart: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'ice_hook_start', ...payload });
      },
      onIceHookLatch: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'ice_hook_latch', ...payload });
      },
      onIceHookEnd: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'ice_hook_end', ...payload });
      },
      onIceStealth: (owner, active, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendLocalFighterState(this.player, true);
        this.net.sendCombatEvent({
          type: 'ice_stealth',
          active: Boolean(active),
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onWindShotFire: (owner, origin, dir, seed, target) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'wind_shot',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          seed,
          targetId: target ? target.id : null,
        });
      },
      onWindCutterFire: (owner, origin, dir, ratio, seed) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'wind_cutter',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          ratio: Number((ratio || 0.7).toFixed(2)),
          seed,
        });
      },
      onWindTornadoSpawn: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'wind_tornado', ...payload });
      },
      onWindBuff: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'wind_buff',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onForestArrowFire: (owner, mode, origin, dir, ratio, seed, volleyId) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'forest_arrow',
          mode,
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          ratio: Number((ratio || 1.0).toFixed(2)),
          seed,
          volleyId: volleyId || null,
        });
      },
      onForestBuff: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'forest_buff',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onPoisonTick: (victim, attacker, dmg) => {
        if (this._isLocalGm()) return;
        if (victim === this.player && this.isOnlineMatch) {
          // 毒スリップによるHP変化を被弾側権威で即時送信
          this.net.sendLocalFighterState(this.player, true);
        } else if (!this.isOnlineMatch && attacker === this.player) {
          this.hud.triggerHitMarker();
        }
      },
      onBoulderFire: (owner, origin, dir, seed) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'boulder',
          ox: Number(origin.x.toFixed(3)),
          oy: Number(origin.y.toFixed(3)),
          oz: Number(origin.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          seed,
        });
      },
      onRockRush: (owner, pos, dir, ratio) => {
        if (owner === this.player && !this._isLocalGm()) {
          this.screenShake = Math.max(this.screenShake, 0.16 + ratio * 0.14);
        }
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'rock_rush',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
          ratio: Number(ratio.toFixed(2)),
        });
      },
      onRockRushHit: (attacker, target, dmg, push, hitPt) => {
        if (this._isLocalGm()) return;
        if (attacker === this.player) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.085);
          this.screenShake = Math.max(this.screenShake, 0.28);
          this.hud.triggerHitMarker();
          if (this.isOnlineMatch && target && target.id) {
            const hitId = `rr_${this.net.clientId}_${this.roundNum}_${this._damageHitSeq++}`;
            this.net.sendCombatEvent({
              type: 'rock_rush_hit',
              hitId,
              victimId: target.id,
              amount: dmg,
              px: Number(push.x.toFixed(3)),
              py: Number(push.y.toFixed(3)),
              pz: Number(push.z.toFixed(3)),
              hx: Number(hitPt.x.toFixed(3)),
              hy: Number(hitPt.y.toFixed(3)),
              hz: Number(hitPt.z.toFixed(3)),
            });
          }
        }
      },
      onEarthWallSpawn: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'earth_wall', ...payload });
      },
      onEarthWallHit: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'earth_wall_hit', ...payload });
      },
      onQuakeSpawn: (payload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({ type: 'quake', ...payload });
      },
      onSlamLand: (owner, pos) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'slam_land',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
        });
      },
      onDash: (owner, pos, dir) => {
        if (!this.isOnlineMatch || owner !== this.player || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'dash',
          px: Number(pos.x.toFixed(3)),
          py: Number(pos.y.toFixed(3)),
          pz: Number(pos.z.toFixed(3)),
          dx: Number(dir.x.toFixed(4)),
          dy: Number(dir.y.toFixed(4)),
          dz: Number(dir.z.toFixed(4)),
        });
      },
      onTerrainCarve: (carvePayload) => {
        if (!this.isOnlineMatch || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'carve',
          ...carvePayload,
        });
      },
      onChunkDamage: (chunkId, amount, hitPoint, impactDir, seed) => {
        if (!this.isOnlineMatch || !chunkId || this._isLocalGm()) return;
        this.net.sendCombatEvent({
          type: 'chunk_dmg',
          chunkId,
          amount: Math.round(amount),
          hx: Number(hitPoint.x.toFixed(3)),
          hy: Number(hitPoint.y.toFixed(3)),
          hz: Number(hitPoint.z.toFixed(3)),
          dx: Number((impactDir ? impactDir.x : 0).toFixed(4)),
          dy: Number((impactDir ? impactDir.y : 1).toFixed(4)),
          dz: Number((impactDir ? impactDir.z : 0).toFixed(4)),
          seed: seed || 101,
        });
      },
      onCrushHit: (victim, attacker, dmg) => {
        if (this._isLocalGm()) return;
        if (victim === this.player) {
          this.screenShake = Math.max(this.screenShake, 0.36);
          this.hud.triggerDamageFlash();
          this.hud.showCallout(`CRUSHED BY DEBRIS! (-${dmg})`, false, 950);
          if (this.isOnlineMatch) {
            this.net.sendLocalFighterState(this.player, true);
          }
        } else if (!this.isOnlineMatch) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.08);
          this.screenShake = Math.max(this.screenShake, 0.2);
          this.hud.triggerHitMarker();
          this.hud.showCallout(`COLLAPSE CRUSH!! (${dmg})`, true, 1050);
        }
      },
      onGroundThud: (shakeAmount) => {
        if (this._isLocalGm()) return;
        this.screenShake = Math.max(this.screenShake, shakeAmount);
      },
      onBlastUltRumble: (proximity = 1.0, duration = 0.48) => {
        if (this._isLocalGm()) return;
        this.ultRumbleMaxDur = Math.max(0.2, duration);
        this.ultRumbleTimer = Math.max(this.ultRumbleTimer, duration);
        this.ultRumbleStrength = Math.max(this.ultRumbleStrength, proximity * 0.28);
      },
      onEarthGroundCast: (caster, kind, fromSlam) => {
        if (this._isLocalGm() || caster !== this.player) return;
        const shake = fromSlam ? 0.36 : (kind === 'quake' ? 0.30 : 0.24);
        this.screenShake = Math.max(this.screenShake, shake);
      },
      onUpdraft: (fighter, dmg) => {
        if (this._isLocalGm()) return;
        if (fighter === this.player) {
          this.screenShake = Math.max(this.screenShake, 0.24);
          this.hud.triggerDamageFlash();
          this.hud.showCallout(dmg > 0 ? `UPDRAFT RECOVERY (-${dmg} HP)` : 'UPDRAFT RECOVERY', false, 950);
          if (this.isOnlineMatch) {
            this.net.sendLocalFighterState(this.player, true);
          }
        }
      },
      onBeamClash: () => {
        if (this._isLocalGm()) return;
        this.stats.clashes += 1;
        this.hitstopTimer = 0.18;
        this.screenShake = 0.48;
        this.hud.triggerClashFlash();
        this.hud.triggerScreenFlashLine(0.32);
        this.hud.showCallout('BEAM CLASH!!', true, 1200);
      },
      onRemoteDamageHit: (victim, attacker, amount, pushVec, hitPt, isHeavy, applyPoison = false, applyParalyze = false, applyVenom = false) => {
        if (this._isLocalGm() || !this.isOnlineMatch || attacker !== this.player || !victim || !victim.id) return;
        // 攻撃側即時ヒットフィードバック（応答性の高いFPS手触り）
        this.hud.triggerHitMarker();
        if (isHeavy) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
          this.screenShake = Math.max(this.screenShake, 0.18);
        }
        const hitId = `dh_${this.net.clientId}_${this.roundNum}_${this._damageHitSeq++}`;
        const push = pushVec || new THREE.Vector3();
        const pt = hitPt || victim.getCenterPosition();
        this.net.sendCombatEvent({
          type: 'damage_hit',
          hitId,
          victimId: victim.id,
          amount: Math.round(amount),
          isHeavy: Boolean(isHeavy),
          applyPoison: Boolean(applyPoison),
          applyParalyze: Boolean(applyParalyze),
          applyVenom: Boolean(applyVenom),
          px: Number(push.x.toFixed(3)),
          py: Number(push.y.toFixed(3)),
          pz: Number(push.z.toFixed(3)),
          hx: Number(pt.x.toFixed(3)),
          hy: Number(pt.y.toFixed(3)),
          hz: Number(pt.z.toFixed(3)),
        });
      },
      onGuard: (defender, attacker, reduced, isHeavy, hitPoint, isLightningGuard = false) => {
        if (this._isLocalGm()) return;
        if (defender === this.player) {
          this.stats.guards += 1;
          // 雷槍ガードはノックバックと衝撃をしっかり感じる揺れ幅にする
          this.screenShake = Math.max(this.screenShake, isLightningGuard ? (isHeavy ? 0.24 : 0.15) : 0.09);
          this.hud.showCallout(isLightningGuard ? 'SPARK GUARD (-75%)' : 'BARRIER GUARD (-75%)', Boolean(isLightningGuard), 520);
          if (this.isOnlineMatch) {
            const seq = this.net.sendLocalFighterState(this.player, true);
            if (attacker && attacker.id) {
              this.net.sendCombatEvent({
                type: 'hit_confirm',
                attackerId: attacker.id,
                victimId: this.player.id,
                amount: reduced,
                isHeavy: Boolean(isHeavy),
                guarded: true,
                hpAfter: Math.round(this.player.hp),
                stateSeq: seq,
              });
            }
          }
        }
      },
      onDamage: (victim, attacker, amount, isHeavy) => {
        if (this._isLocalGm()) return;
        if (!this.isOnlineMatch && attacker === this.player) {
          this.hud.triggerHitMarker();
          if (isHeavy) {
            this.hitstopTimer = 0.065;
            this.screenShake = Math.max(this.screenShake, 0.22);
          }
        }
        if (victim === this.player) {
          this.hud.triggerDamageFlash();
          this.screenShake = Math.max(this.screenShake, isHeavy ? 0.3 : 0.14);
          if (this.isOnlineMatch) {
            // 確定した自分のHPを stateSeq 付きで即時送信し、他端末へ反映
            const seq = this.net.sendLocalFighterState(this.player, true);
            if (attacker && attacker.id) {
              this.net.sendCombatEvent({
                type: 'hit_confirm',
                attackerId: attacker.id,
                victimId: this.player.id,
                amount,
                isHeavy: Boolean(isHeavy),
                guarded: false,
                hpAfter: Math.round(this.player.hp),
                stateSeq: seq,
              });
            }
          }
        }
      },
    };
  }

  // ホスト（自動引き継ぎ後の新ホスト含む）がオンラインのラウンド終了・次ラウンド遷移を統括
  _tickOnlineHostProgression(room) {
    if (!this.isOnlineMatch || !this.net.isHost() || !room || !room.matchState) return;
    const ms = room.matchState;
    const nowServer = this.net.getServerTimeMs();

    if (ms.phase === 'countdown' && nowServer >= (ms.countdownEndAt || 0)) {
      this.net.updateMatchState({ phase: 'fighting' });
      return;
    }

    if (ms.phase === 'fighting' && !this._onlineRoundEndLock) {
      const active = this._getAllActiveFighters().filter((f) => f.team !== 'spectator');
      const timedOut = nowServer >= (ms.roundEndAt || Infinity);
      let roundOver = false;
      let winnerId = null;
      let winnerTeam = null;

      if (room.mode === '2v2') {
        const teamA = active.filter((f) => f.team === 'A');
        const teamB = active.filter((f) => f.team === 'B');
        const aliveA = teamA.filter((f) => f.hp > 0);
        const aliveB = teamB.filter((f) => f.hp > 0);
        if (aliveA.length === 0 || aliveB.length === 0 || timedOut) {
          roundOver = true;
          const hpA = teamA.reduce((acc, f) => acc + Math.max(0, f.hp), 0);
          const hpB = teamB.reduce((acc, f) => acc + Math.max(0, f.hp), 0);
          winnerTeam = aliveB.length === 0 || (timedOut && hpA >= hpB) ? 'A' : 'B';
        }
      } else {
        const alive = active.filter((f) => f.hp > 0);
        if (alive.length <= 1 || timedOut) {
          roundOver = true;
          if (alive.length === 1) {
            winnerId = alive[0].id;
          } else {
            const sorted = [...active].sort((a, b) => b.hp - a.hp);
            winnerId = sorted[0]?.id || this.net.clientId;
          }
        }
      }

      if (roundOver) {
        this._onlineRoundEndLock = true;
        const nextWins = { ...(ms.wins || {}) };
        const nextTeamWins = { A: Number(ms.teamWins?.A) || 0, B: Number(ms.teamWins?.B) || 0 };
        if (room.mode === '2v2' && winnerTeam) {
          nextTeamWins[winnerTeam] = (nextTeamWins[winnerTeam] || 0) + 1;
        } else if (winnerId) {
          nextWins[winnerId] = (Number(nextWins[winnerId]) || 0) + 1;
        }

        this.net.updateMatchState({
          phase: 'round_end',
          roundWinnerId: winnerId,
          roundWinnerTeam: winnerTeam,
          wins: nextWins,
          teamWins: nextTeamWins,
          phaseEndAt: nowServer + 2200,
        });
      }
      return;
    }

    if (ms.phase === 'round_end' && !this._onlineNextRoundLock && nowServer >= (ms.phaseEndAt || 0)) {
      this._onlineNextRoundLock = true;
      const wins = ms.wins || {};
      const teamWins = ms.teamWins || { A: 0, B: 0 };

      if (room.mode === '2v2') {
        if ((teamWins.A || 0) >= CONFIG.ROUNDS_TO_WIN || (teamWins.B || 0) >= CONFIG.ROUNDS_TO_WIN) {
          this.net.updateMatchState({
            phase: 'result',
            matchWinnerTeam: (teamWins.A || 0) >= CONFIG.ROUNDS_TO_WIN ? 'A' : 'B',
          });
          return;
        }
      } else {
        const champ = Object.entries(wins).find(([, w]) => Number(w) >= CONFIG.ROUNDS_TO_WIN);
        if (champ) {
          this.net.updateMatchState({
            phase: 'result',
            matchWinnerId: champ[0],
          });
          return;
        }
      }

      // 次ラウンドへ移行（サーバー時刻基準で全員同時カウントダウン）
      const nextRound = (Number(ms.roundNum) || 1) + 1;
      const countdownMs = 1650;
      const roundMs = CONFIG.ROUND_TIME_SEC * 1000;
      this.net.clearMatchEvents().catch(() => {});
      this.net.updateMatchState({
        phase: 'countdown',
        roundNum: nextRound,
        countdownEndAt: nowServer + countdownMs,
        roundEndAt: nowServer + countdownMs + roundMs,
        roundBanner: `ONLINE ROUND ${nextRound}`,
        roundWinnerId: null,
        roundWinnerTeam: null,
      });
    }
  }

  _checkOfflineRoundEnd() {
    if (this.isTrainingMode) {
      if (this.rival.hp <= 0 && this.dummyRespawnTimer <= 0) {
        this.dummyRespawnTimer = 1.25;
        this.rival.tpMesh.root.visible = false;
        this.vfx.spawnSparks(this.rival.getCenterPosition(), 0xef4444, 28, 12, 0.14, 8);
        this.vfx.spawnShockRing(this.rival.getCenterPosition(), new THREE.Vector3(0, 1, 0), 0xfbbf24, 0.4, 3.6, 0.35);
        this.sound.playRoundGong(true);
        this.hud.showCallout('DUMMY DEFEATED — RESPAWNING', true, 1000);
      }
      return;
    }

    if (this.player.hp <= 0 || this.rival.hp <= 0 || this.roundTimer <= 0) {
      this.mode = 'round_end';
      this.phaseTimer = 2.2;
      this.hitstopTimer = 0.16;
      this.sound.playRoundGong(true);

      const playerWonRound = this.rival.hp <= 0 || (this.roundTimer <= 0 && this.player.hp >= this.rival.hp);
      if (playerWonRound) {
        this.player.roundsWon += 1;
        this.hud.showBanner('K.O. — ROUND WON!', 1900);
      } else {
        this.rival.roundsWon += 1;
        this.hud.showBanner('DEFEATED...', 1900);
      }
    }
  }

  _showMatchResult() {
    this.mode = 'result';
    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.ultRumbleTimer = 0;
    this.ultRumbleStrength = 0;
    this.playerCtrl.setActive(false);
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }

    const isWin = this._forfeitResultMeta
      ? this._forfeitResultMeta.isWin
      : this.player.roundsWon >= CONFIG.ROUNDS_TO_WIN;
    const titleEl = document.getElementById('result-title');
    titleEl.textContent = this._isLocalGm() ? 'MATCH COMPLETE' : (isWin ? 'VICTORY' : 'DEFEAT');
    titleEl.className = `result-title ${isWin ? 'win' : 'lose'}`;

    const rematchBtn = document.getElementById('rematch-btn');
    const resultTitleBtn = document.getElementById('result-title-btn');
    const room = this.net.getActiveRoom();
    if (this.isOnlineMatch && room) {
      const combatCount = getCombatPlayers(room.players).length;
      rematchBtn.textContent = this.net.isHost() && combatCount >= CONFIG.MIN_PLAYERS ? '再戦する (HOST)' : 'ロビーへ戻る';
      resultTitleBtn.textContent = 'ロビーへ';
    } else {
      rematchBtn.textContent = '再戦する';
      resultTitleBtn.textContent = 'ステージ選択へ';
    }

    const reasonLine = this._forfeitResultMeta?.reason
      ? `<span style="color:#fde047;font-weight:800;">${this._forfeitResultMeta.reason}</span><br>`
      : '';

    if (this._isLocalGm()) {
      const scores = [this.rival, ...this.extraFighters]
        .filter((f) => f && f.id)
        .map((f) => `${sanitizePlayerName(f.name, 'P')}: <strong>${f.roundsWon}勝</strong>`)
        .join(' / ');
      document.getElementById('result-summary').innerHTML =
        reasonLine + `ラウンド勝数: ${scores || '-'}`;
    } else {
      document.getElementById('result-summary').innerHTML =
        reasonLine +
        `ラウンドスコア: <strong>${this.player.roundsWon} - ${this.rival.roundsWon}</strong><br>` +
        `障壁ガード成功: <strong>${this.stats.guards}回</strong> / ビーム相殺: <strong>${this.stats.clashes}回</strong><br>` +
        `最高移動速度: <strong>${this.stats.maxSpeed.toFixed(1)} m/s</strong>`;
    }

    this.resultScreen.classList.remove('hidden');
  }

  _syncCamera(dt) {
    const eye = this.player.getEyePosition();
    const rightVec = this.player.getRightVector();
    this.engine.camera.position.copy(eye);
    this.engine.camera.position.addScaledVector(rightVec, this.player.cameraBobX);
    this.engine.camera.position.y += this.player.cameraBobY;

    const speed = this.player.velocity.length();
    if (speed > this.stats.maxSpeed && this.mode === 'fighting') {
      this.stats.maxSpeed = speed;
    }

    const speedRatio = THREE.MathUtils.clamp((speed - CONFIG.GROUND_SPEED) / 14.0, 0, 1);
    const zoomMag = this.player.elementId === 'forest' ? CONFIG.FOREST_SNIPE_ZOOM_FOV : 5.0;
    const chargeZoom = this.player.isCharging ? -this.player.chargeRatio * zoomMag : 0;
    const targetFov =
      CONFIG.BASE_FOV +
      speedRatio * (CONFIG.MAX_SPEED_FOV - CONFIG.BASE_FOV) +
      (this.player.isFireFlying ? 16 : (this.player.isFireRushing ? 10 : ((this.player.dashTimer > 0 || this.player.isRockRushing || this.player.isSlamDiving || this.player.isHookReeling) ? 9 : 0))) +
      ((this.player.windBuffTimer || 0) > 0 ? 4.5 : 0) +
      chargeZoom;
    this.engine.camera.fov = THREE.MathUtils.lerp(this.engine.camera.fov, targetFov, Math.min(1, 11 * dt));
    this.engine.camera.updateProjectionMatrix();

    this.engine.camera.rotation.set(this.player.pitch, this.player.yaw, this.player.cameraRoll + this.player.cameraBobRoll, 'YXZ');

    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 1.95);
      this.engine.camera.position.x += (Math.random() - 0.5) * this.screenShake;
      this.engine.camera.position.y += (Math.random() - 0.5) * this.screenShake;
    }
    if (this.ultRumbleTimer > 0) {
      this.ultRumbleTimer = Math.max(0, this.ultRumbleTimer - dt);
      const frac = this.ultRumbleTimer / Math.max(0.01, this.ultRumbleMaxDur);
      const amp = this.ultRumbleStrength * frac;
      const tR = this.elapsed * 38.0;
      this.engine.camera.position.x += Math.sin(tR) * amp * 0.55 + (Math.random() - 0.5) * amp * 0.45;
      this.engine.camera.position.y += Math.cos(tR * 1.35) * amp * 0.65 + (Math.random() - 0.5) * amp * 0.35;
      if (this.ultRumbleTimer <= 0) this.ultRumbleStrength = 0;
    }
  }

  _loop() {
    requestAnimationFrame(() => this._loop());

    const rawDt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += rawDt;
    this.hud.updateFps(rawDt);

    const allFighters = this._getAllActiveFighters();

    if (this.currentStage) {
      this.currentStage.update(rawDt, this.elapsed, this.physics, allFighters, this.vfx, this.sound);
    }

    if (this.mode === 'title' || this.mode === 'lobby') {
      this._exitGmQuadMode();
      const sway = Math.sin(this.elapsed * 0.34);
      this.engine.camera.position.set(
        sway * 3.6,
        8.35 + Math.cos(this.elapsed * 0.45) * 0.35,
        7.6 + Math.cos(this.elapsed * 0.28) * 1.1
      );
      this.engine.camera.lookAt(0, 7.65, 0);
      this.player.fpRig.root.visible = false;
      this.player.tpMesh.root.visible = true;
      this.player.tpMesh.update(this.player, rawDt, this.engine.camera.position);
      this.rival.tpMesh.update(this.rival, rawDt, this.engine.camera.position);
      this.nameplates.update([this.player, this.rival], this.engine.camera, {
        hideLocal: false,
        localFighter: this.player,
      });
      this.engine.render();
      return;
    }

    this.player.tpMesh.root.visible = false;
    this.player.fpRig.root.visible = !this.isSpectating && !this.isGmQuadMode;

    if (this.mode === 'result') {
      if (this.isGmQuadMode) {
        this._refreshGmQuadSlots(this.net.getActiveRoom());
        this._renderGmQuadScene(rawDt);
      } else {
        this._exitGmQuadMode();
        this.engine.render();
      }
      return;
    }

    // オンライン対戦中（GM含む）はポーズ画面を開いていてもホスト進行・リモート更新・サーバー時計を止めない！
    const isOfflinePaused = this.mode === 'paused' && !this.isOnlineMatch;
    if (isOfflinePaused) {
      this._exitGmQuadMode();
      this.engine.render();
      return;
    }

    let dt = rawDt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      dt = rawDt * 0.08;
    }

    const activeRoom = this.isOnlineMatch ? this.net.getActiveRoom() : null;

    if (this.isOnlineMatch && activeRoom?.matchState) {
      // 案A：サーバー時刻基準の共通カウントダウン（ホストが落ちても止まらない＆ズレない！）
      const ms = activeRoom.matchState;
      const nowServer = this.net.getServerTimeMs();
      if (ms.phase === 'fighting') {
        this.roundTimer = Math.max(0, ((ms.roundEndAt || nowServer) - nowServer) / 1000);
      } else if (ms.phase === 'countdown') {
        this.roundTimer = CONFIG.ROUND_TIME_SEC;
      }
      this._tickOnlineHostProgression(activeRoom);
    } else if (this.mode === 'countdown') {
      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0) {
        this.mode = 'fighting';
        this.hud.showBanner('DUEL!', 900);
      }
    } else if (this.mode === 'round_end') {
      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0) {
        if (
          this.player.roundsWon >= CONFIG.ROUNDS_TO_WIN ||
          this.rival.roundsWon >= CONFIG.ROUNDS_TO_WIN
        ) {
          this._showMatchResult();
          return;
        }
        this.roundNum += 1;
        this._startRound();
      }
    } else if (this.mode === 'fighting') {
      if (!this.isTrainingMode) {
        this.roundTimer -= dt;
      } else if (this.dummyRespawnTimer > 0) {
        this.dummyRespawnTimer -= rawDt;
        if (this.dummyRespawnTimer <= 0) {
          this.dummyRespawnTimer = 0;
          const dSpawn = this._getTrainingDummySpawn();
          this.rival.resetForRound(dSpawn.position, dSpawn.yaw);
          this.rivalCtrl.reset(dSpawn.yaw);
          this.rival.tpMesh.root.visible = true;
          this.vfx.spawnShockRing(dSpawn.position.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3(0, 1, 0), 0xef4444, 0.3, 3.2, 0.35);
          this.vfx.spawnSparks(dSpawn.position.clone().add(new THREE.Vector3(0, 1.0, 0)), 0xfca5a5, 16, 7, 0.11, 2);
        }
      }
    }

    const localIsGm = this._isLocalGm();
    const canAct = this.mode === 'fighting' && this.player.hp > 0 && !localIsGm;
    const callbacks = this._createCombatCallbacks();
    const pCmd = localIsGm ? {} : this.playerCtrl.sampleCommand();

    if (this.isTrainingMode && this.mode === 'fighting') {
      if (pCmd.toggleDummyPressed) {
        const nextActive = !this.rivalCtrl.trainingAttackActive;
        this.rivalCtrl.setTrainingAttackActive(nextActive);
        if (!nextActive) {
          this.rival.isCharging = false;
          this.rival.chargeRatio = 0;
          this.rival.isBarrierActive = false;
        }
        this.hud.setTrainingModeUI(true, nextActive);
        this.hud.showCallout(nextActive ? 'DUMMY: ATTACKING' : 'DUMMY: IDLE', nextActive, 900);
      }
      if (pCmd.trainingResetPressed) {
        this._resetRoundPositions();
        this.hud.showCallout('TRAINING FULL RESET', true, 850);
      }
    }

    const trackedEnemy = this._getTrackedEnemyForHUD();

    if (!localIsGm) {
      this.player.update(pCmd, dt, {
        physics: this.physics,
        stage: this.currentStage,
        opponent: trackedEnemy,
        allFighters,
        projectiles: this.projectiles,
        earthConstructs: this.earthConstructs,
        windConstructs: this.windConstructs,
        iceConstructs: this.iceConstructs,
        lightningConstructs: this.lightningConstructs,
        darkConstructs: this.darkConstructs,
        blastConstructs: this.blastConstructs,
        beastConstructs: this.beastConstructs,
        vfx: this.vfx,
        sound: this.sound,
        callbacks,
        canAct,
      });
    }

    if (this.isOnlineMatch) {
      if (!localIsGm) {
        this.net.sendLocalFighterState(this.player, false);
      }
      this._applyRemoteFighterStates(rawDt);
    } else {
      const rCmd = this.rivalCtrl.sampleCommand(
        this.rival,
        this.player,
        dt,
        this.projectiles.projectiles,
        this.physics,
        this.currentStage
      );

      this.rival.update(rCmd, dt, {
        physics: this.physics,
        stage: this.currentStage,
        opponent: this.player,
        allFighters,
        projectiles: this.projectiles,
        earthConstructs: this.earthConstructs,
        windConstructs: this.windConstructs,
        iceConstructs: this.iceConstructs,
        lightningConstructs: this.lightningConstructs,
        darkConstructs: this.darkConstructs,
        blastConstructs: this.blastConstructs,
        beastConstructs: this.beastConstructs,
        vfx: this.vfx,
        sound: this.sound,
        callbacks,
        canAct: this.mode === 'fighting',
      });
    }

    this.projectiles.update(dt, this.physics, this.currentStage, allFighters, this.vfx, this.sound, callbacks, this.earthConstructs, this.beastConstructs);
    this.earthConstructs.update(dt, this.physics, allFighters, this.vfx, this.sound, callbacks);
    advanceWindTextures(dt);
    advanceIceTextures(dt);
    this.windConstructs.update(dt, this.physics, allFighters, this.projectiles, this.vfx, this.sound, callbacks);
    this.iceConstructs.update(dt, this.physics, allFighters, this.vfx, this.sound, callbacks);
    this.lightningConstructs.update(dt, this.physics, this.currentStage, allFighters, this.earthConstructs, this.vfx, this.sound, callbacks, this.beastConstructs);
    this.darkConstructs.update(dt, this.physics, allFighters, this.vfx, this.sound);
    this.blastConstructs.update(dt, this.physics, this.currentStage, allFighters, this.earthConstructs, this.vfx, this.sound, this.engine.camera.position, this.beastConstructs);
    this.beastConstructs.update(dt, this.physics, this.currentStage, allFighters, this.earthConstructs, this.vfx, this.sound, this.engine.camera.position);
    this.vfx.update(dt, this.physics, allFighters, this.sound, callbacks);

    const spectateTarget = this._resolveSpectateTarget(pCmd);
    this.player.fpRig.root.visible = !this.isSpectating && !this.isGmQuadMode;

    const isVisibleFighter = (f) => {
      if (!f || f.hp <= 0) return false;
      if (!f.isStealthed) return true;
      // GM観戦中は氷ドロン透明中のプレイヤーも追従可視化（通常対戦時は敵から完全透明を維持）
      if (this.isGmQuadMode) return true;
      if (spectateTarget && spectateTarget.id === f.id) return true;
      return !this._isHostile(this.player, f);
    };
    if (!this.disconnectedIds.has(this.rival.id)) {
      const showRival = isVisibleFighter(this.rival);
      this.rival.tpMesh.root.visible = showRival;
      if (showRival) {
        this.rival.tpMesh.update(this.rival, dt, this.engine.camera.position);
      }
    }
    this.extraFighters.forEach((extra) => {
      if (extra.tpMesh && !this.disconnectedIds.has(extra.id)) {
        const showExtra = isVisibleFighter(extra);
        extra.tpMesh.root.visible = showExtra;
        if (showExtra) {
          extra.tpMesh.update(extra, dt, this.engine.camera.position);
        }
      }
    });

    if (this.isGmQuadMode) {
      this.iceConstructs.hideAimPreview();
      this._refreshGmQuadSlots(activeRoom);
      // GMツールバーのラウンド数＆残りタイマーを更新
      const gmRoundEl = document.getElementById('gm-round-label');
      const gmTimerEl = document.getElementById('gm-timer-value');
      if (gmRoundEl) gmRoundEl.textContent = `ONLINE R${this.roundNum}`;
      if (gmTimerEl) gmTimerEl.textContent = String(Math.ceil(Math.max(0, this.roundTimer))).padStart(2, '0');
      this._renderGmQuadScene(rawDt);
      return;
    }

    this._exitGmQuadMode();

    if (this.isSpectating && spectateTarget) {
      this.iceConstructs.hideAimPreview();
      this._syncSpectatorCamera(spectateTarget, rawDt);
    } else {
      this._syncCamera(rawDt);
      this.player.fpRig.update(this.player, rawDt);
      // 提案B：氷E長押しフックエイム中の3D着弾予測ロックマーカー更新
      this.iceConstructs.updateAimPreview(this.player, this.physics, allFighters, this.engine.camera, rawDt);
    }

    this.nameplates.update(allFighters, this.engine.camera, {
      hideLocal: true,
      localFighter: this.player,
      hideFighterId: spectateTarget ? spectateTarget.id : null,
    });

    const hudTarget = this._getTrackedEnemyForHUD();
    this.hud.setRivalName(hudTarget.name);
    const rosterForHud = [this.player, this.rival, ...this.extraFighters].filter(Boolean);
    const onlineMeta = this.isOnlineMatch
      ? {
          label: `ONLINE R${this.roundNum}`,
          mode: activeRoom?.mode || this.selectedMode || '1v1',
          disconnectedIds: this.disconnectedIds,
        }
      : null;

    this.hud.update(
      this.player,
      hudTarget,
      this.roundNum,
      this.roundTimer,
      this.engine.camera,
      rawDt,
      this.isTrainingMode,
      this.rivalCtrl.trainingAttackActive,
      onlineMeta,
      rosterForHud,
      spectateTarget
    );

    if (!this.isOnlineMatch && this.mode === 'fighting') {
      this._checkOfflineRoundEnd();
    }

    this.engine.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DuelGameApp();
});
