import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getElementById } from '../elements/index.js';

export class HUD {
  constructor() {
    this.playerHpBar = document.getElementById('player-hp-bar');
    this.playerHpFrame = this.playerHpBar ? this.playerHpBar.parentElement : null;
    this._darkDrainTimeout = null;
    this.playerEnergyBar = document.getElementById('player-energy-bar');
    this.rivalHpBar = document.getElementById('rival-hp-bar');
    this.rivalEnergyBar = document.getElementById('rival-energy-bar');
    this.rivalNameLabel = document.getElementById('rival-name-label');
    this.multiRosterHud = document.getElementById('multi-roster-hud');
    this._rosterCardKey = '';
    this._rosterCards = new Map();

    this.playerPips = document.querySelectorAll('#player-rounds .pip');
    this.rivalPips = document.querySelectorAll('#rival-rounds .pip');
    this.centerClock = document.getElementById('center-clock');
    this.roundLabel = document.getElementById('round-label');
    this.timerValue = document.getElementById('timer-value');

    this.crosshair = document.getElementById('crosshair');
    this.chargeRingFill = document.getElementById('charge-ring-fill');
    this.airdashPips = document.querySelectorAll('#airdash-pips .dash-pip');
    this.djumpIndicator = document.getElementById('djump-indicator');
    this.hoverMeter = document.getElementById('hover-meter');
    this.hoverMeterFill = document.getElementById('hover-meter-fill');
    this.lightningGuardMeter = document.getElementById('lightning-guard-meter');
    this.beastUltMeter = document.getElementById('beast-ult-meter');
    this.beastUltLabel = document.getElementById('beast-ult-label');
    this.beastUltFill = document.getElementById('beast-ult-fill');
    this.lightningGuardFill = document.getElementById('lightning-guard-fill');
    this.darkAmmoHud = document.getElementById('dark-ammo-hud');
    this.darkAmmoPips = document.querySelectorAll('#dark-ammo-pips .dark-ammo-pip');
    this.darkAmmoText = document.getElementById('dark-ammo-text');
    this.darkReloadBar = document.getElementById('dark-reload-bar');
    this.darkReloadFill = document.getElementById('dark-reload-fill');
    this.hitMarker = document.getElementById('hit-marker');
    this.offscreenIndicator = document.getElementById('offscreen-indicator');
    this.indicatorDist = document.getElementById('indicator-dist');

    // 広大マップ用の画面内遠距離ターゲット枠（提案B）
    this.targetBracket = document.getElementById('target-bracket');
    this.tbDist = document.getElementById('tb-dist');
    this.tbState = document.getElementById('tb-state');

    this.parkourBadge = document.getElementById('parkour-state-badge');
    this.speedReadout = document.getElementById('speed-readout');
    this.movementTelemetry = document.getElementById('movement-telemetry');
    this.skillBar = document.getElementById('skill-bar');

    // 提案A：観戦モード下部バー参照
    this.spectatorBar = document.getElementById('spectator-bar');
    this.specTargetName = document.getElementById('spec-target-name');
    this.specTargetElement = document.getElementById('spec-target-element');
    this.specTargetHpFill = document.getElementById('spec-target-hp-fill');
    this.specTargetHpText = document.getElementById('spec-target-hp-text');

    // 提案B：右上軽量FPSカウンター参照
    this.fpsCounterEl = document.getElementById('fps-counter');
    this.showFps = false;
    this._fpsAccumTime = 0;
    this._fpsFrames = 0;

    this.cdBolt = document.getElementById('cd-bolt');
    this.cdBeam = document.getElementById('cd-beam');
    this.cdHoming = document.getElementById('cd-homing');
    this.cdBarrier = document.getElementById('cd-barrier');
    this.cdDash = document.getElementById('cd-dash');
    this.nameBolt = document.getElementById('name-bolt');
    this.nameBeam = document.getElementById('name-beam');
    this.nameHoming = document.getElementById('name-homing');
    this.nameBarrier = document.getElementById('name-barrier');
    this._currentElementId = null;
    this.dashCountLabel = document.getElementById('dash-count-label');
    this.slotBeam = document.getElementById('slot-beam');
    this.slotHoming = document.getElementById('slot-homing');
    this.slotBarrier = document.getElementById('slot-barrier');
    this.slotSlide = document.getElementById('slot-slide');

    this.centerBanner = document.getElementById('center-banner');
    this.miniHelp = document.getElementById('mini-help');
    this._defaultMiniHelpHtml = this.miniHelp ? this.miniHelp.innerHTML : '';
    this.combatCallout = document.getElementById('combat-callout');

    this.damageVignette = document.getElementById('damage-vignette');
    this.poisonVignette = document.getElementById('poison-vignette');
    this.windVignette = document.getElementById('wind-vignette');
    this.iceStealthVignette = document.getElementById('ice-stealth-vignette');
    this.lightningVignette = document.getElementById('lightning-vignette');
    this.paralyzeVignette = document.getElementById('paralyze-vignette');
    this.darkVignette = document.getElementById('dark-vignette');
    this.fireVignette = document.getElementById('fire-vignette');
    this.beastVignette = document.getElementById('beast-vignette');
    this.parryFlash = document.getElementById('parry-flash');
    this.clashFlash = document.getElementById('clash-flash');

    this.speedCanvas = document.getElementById('speedlines-canvas');
    this.speedCtx = this.speedCanvas.getContext('2d');
    this._resizeSpeedCanvas();
    window.addEventListener('resize', () => this._resizeSpeedCanvas());

    this.screenFlashLineTimer = 0;
    this.screenFlashLineMax = 0.22;
    this.screenFlashAngle = 0.5;

    this._bannerTimeout = null;
    this._calloutTimeout = null;
    this._hitMarkerTimeout = null;
  }

  _resizeSpeedCanvas() {
    this.speedCanvas.width = window.innerWidth;
    this.speedCanvas.height = window.innerHeight;
  }

  setElementUI(elementId) {
    const el = getElementById(elementId);
    if (!el || this._currentElementId === el.id) return;
    this._currentElementId = el.id;
    if (this.nameBolt) this.nameBolt.textContent = el.skills.primary.name;
    if (this.nameBeam) this.nameBeam.textContent = el.skills.heavy.name;
    if (this.nameHoming) this.nameHoming.textContent = el.skills.special.name;
    if (this.nameBarrier) this.nameBarrier.textContent = el.skills.defense.name;
  }


  setShowFps(flag) {
    this.showFps = Boolean(flag);
    if (this.fpsCounterEl) {
      this.fpsCounterEl.classList.toggle('hidden', !this.showFps);
    }
  }

  updateFps(rawDt) {
    if (!this.showFps || !this.fpsCounterEl) return;
    this._fpsAccumTime += rawDt;
    this._fpsFrames += 1;
    if (this._fpsAccumTime >= 0.25) {
      const fps = Math.round(this._fpsFrames / this._fpsAccumTime);
      this.fpsCounterEl.textContent = `${fps} FPS`;
      this.fpsCounterEl.classList.toggle('fps-warn', fps >= 30 && fps < 48);
      this.fpsCounterEl.classList.toggle('fps-low', fps < 30);
      this._fpsAccumTime = 0;
      this._fpsFrames = 0;
    }
  }

  _updateSpectatorUI(player, spectateTarget, onlineMeta) {
    const isSpec = Boolean(spectateTarget);
    if (this.spectatorBar) {
      this.spectatorBar.classList.toggle('hidden', !isSpec);
    }
    if (this.crosshair) this.crosshair.classList.toggle('hidden', isSpec);
    if (this.skillBar) this.skillBar.classList.toggle('hidden', isSpec);
    if (this.movementTelemetry) this.movementTelemetry.classList.toggle('hidden', isSpec);

    if (!isSpec || !this.spectatorBar) return;

    const theme = ['blue', 'red', 'green', 'yellow'].includes(spectateTarget.theme) ? spectateTarget.theme : 'blue';
    this.spectatorBar.classList.remove('theme-blue', 'theme-red', 'theme-green', 'theme-yellow');
    this.spectatorBar.classList.add(`theme-${theme}`);

    const isAlly = Boolean(player && player.team && player.team !== 'solo' && spectateTarget.team === player.team);
    const prefix = isAlly ? '[ALLY] ' : (onlineMeta && onlineMeta.mode === '2v2' ? '[ENEMY] ' : '');
    if (this.specTargetName) {
      this.specTargetName.textContent = `${prefix}${spectateTarget.name}`;
    }
    if (this.specTargetElement) {
      const el = getElementById(spectateTarget.elementId);
      this.specTargetElement.textContent = el ? el.name : '蒼穹';
    }
    const hp = Math.max(0, Math.round(spectateTarget.hp));
    const pct = THREE.MathUtils.clamp((hp / CONFIG.MAX_HP) * 100, 0, 100);
    if (this.specTargetHpFill) this.specTargetHpFill.style.width = `${pct}%`;
    if (this.specTargetHpText) this.specTargetHpText.textContent = `${hp} / ${CONFIG.MAX_HP}`;
  }

  setRivalName(name) {
    this.rivalNameLabel.textContent = name;
  }

  setTrainingModeUI(isTraining, isDummyActive = false) {
    if (!this.miniHelp) return;
    if (isTraining) {
      const modeText = isDummyActive ? '攻撃中' : '停止中';
      this.miniHelp.innerHTML =
        `<span>I キー</span> 敵AI切替（現在: ${modeText}） &nbsp;|&nbsp; ` +
        `<span>O キー</span> マップ＆自機・敵を完全リセット &nbsp;|&nbsp; ` +
        `<span>自機HP</span> 無限 &nbsp;|&nbsp; <span>ESC</span> 一時停止`;
    } else {
      this.miniHelp.innerHTML = this._defaultMiniHelpHtml;
    }
  }

  triggerScreenFlashLine(angle = 0.5) {
    this.screenFlashLineTimer = this.screenFlashLineMax;
    this.screenFlashAngle = angle;
  }

  showBanner(text, durationMs = 1500) {
    this.centerBanner.textContent = text;
    this.centerBanner.classList.add('show');
    clearTimeout(this._bannerTimeout);
    this._bannerTimeout = setTimeout(() => {
      this.centerBanner.classList.remove('show');
    }, durationMs);
  }

  showCallout(text, isGold = false, durationMs = 800) {
    this.combatCallout.textContent = text;
    this.combatCallout.classList.toggle('gold', isGold);
    this.combatCallout.classList.add('show');
    clearTimeout(this._calloutTimeout);
    this._calloutTimeout = setTimeout(() => {
      this.combatCallout.classList.remove('show');
    }, durationMs);
  }

  triggerHitMarker() {
    this.hitMarker.classList.add('active');
    clearTimeout(this._hitMarkerTimeout);
    this._hitMarkerTimeout = setTimeout(() => {
      this.hitMarker.classList.remove('active');
    }, 110);
  }

  triggerDamageFlash() {
    this.damageVignette.style.opacity = '1';
    setTimeout(() => {
      this.damageVignette.style.opacity = '0';
    }, 160);
  }

  // 提案A：闇Qの命削り専用・HPバー＆画面端の濃紫パルス演出（赤被弾フラッシュと明確に分離）
  triggerDarkDrainPulse(isActivation = false) {
    if (this._darkDrainTimeout) clearTimeout(this._darkDrainTimeout);
    if (this.playerHpBar) this.playerHpBar.classList.add('dark-drain-flash');
    if (this.playerHpFrame) this.playerHpFrame.classList.add('dark-drain-flash');
    if (this.darkVignette) this.darkVignette.classList.add('drain-pulse');
    this._darkDrainTimeout = setTimeout(() => {
      if (this.playerHpBar) this.playerHpBar.classList.remove('dark-drain-flash');
      if (this.playerHpFrame) this.playerHpFrame.classList.remove('dark-drain-flash');
      if (this.darkVignette) this.darkVignette.classList.remove('drain-pulse');
      this._darkDrainTimeout = null;
    }, isActivation ? 260 : 190);
  }

  triggerParryFlash() {
    this.parryFlash.style.opacity = '1';
    setTimeout(() => {
      this.parryFlash.style.opacity = '0';
    }, 220);
  }

  triggerClashFlash() {
    this.clashFlash.style.opacity = '1';
    setTimeout(() => {
      this.clashFlash.style.opacity = '0';
    }, 260);
  }

  update(player, rival, roundNum, roundTimer, camera, dt = 0.016, isTraining = false, dummyActive = false, onlineMeta = null, allFighters = null, spectateTarget = null) {
    this.playerHpBar.style.width = `${(player.hp / CONFIG.MAX_HP) * 100}%`;
    this.playerEnergyBar.style.width = `${(player.energy / CONFIG.MAX_ENERGY) * 100}%`;
    this.rivalHpBar.style.width = `${(rival.hp / CONFIG.MAX_HP) * 100}%`;
    this.rivalEnergyBar.style.width = `${(rival.energy / CONFIG.MAX_ENERGY) * 100}%`;

    this.playerPips.forEach((el, idx) => el.classList.toggle('won', idx < player.roundsWon));
    this.rivalPips.forEach((el, idx) => el.classList.toggle('won', idx < rival.roundsWon));
    const displaySec = Math.ceil(Math.max(0, roundTimer));
    if (isTraining) {
      this.roundLabel.textContent = dummyActive ? 'TRAIN: ACTIVE' : 'TRAIN: IDLE';
      this.timerValue.textContent = '∞';
    } else if (onlineMeta && onlineMeta.label) {
      this.roundLabel.textContent = onlineMeta.label;
      this.timerValue.textContent = String(displaySec).padStart(2, '0');
    } else {
      this.roundLabel.textContent = `ROUND ${roundNum}`;
      this.timerValue.textContent = String(displaySec).padStart(2, '0');
    }

    // 提案A：残り30秒以下でタイマーを赤く脈打たせて終盤のスパートを視覚通知
    const isTimeWarning = !isTraining && roundTimer > 0 && displaySec <= CONFIG.ROUND_TIME_WARN_SEC;
    if (this.centerClock) this.centerClock.classList.toggle('time-warning', isTimeWarning);
    if (this.timerValue) this.timerValue.classList.toggle('time-warning', isTimeWarning);

    this.setElementUI(player.elementId);
    const isEarth = player.elementId === 'earth';
    const isForest = player.elementId === 'forest';
    const isWind = player.elementId === 'wind';
    const isIce = player.elementId === 'ice';
    const isLightning = player.elementId === 'lightning';
    const isDark = player.elementId === 'dark';
    const isFire = player.elementId === 'fire';
    const isBlast = player.elementId === 'blast';
    const isBeast = player.elementId === 'beast';
    const isBeastMode = isBeast && Boolean(player.isBeastMode);
    const darkBuffActive = isDark && (player.darkBuffTimer || 0) > 0;
    const maxBoltCd = isBeast
      ? (isBeastMode ? CONFIG.BEAST_ULT_PUNCH_INTERVAL : CONFIG.BEAST_BIRD_INTERVAL)
      : isBlast
      ? CONFIG.BLAST_BOMB_COOLDOWN
      : isFire
      ? (player.fireComboStep === 2 ? CONFIG.FIRE_KICK_END_CD : CONFIG.FIRE_KICK_INTERVAL_1)
      : isDark
      ? (darkBuffActive ? (player.darkComboStep === 3 ? CONFIG.DARK_COMBO_END_CD : CONFIG.DARK_COMBO_INTERVAL) : CONFIG.DARK_PISTOL_INTERVAL)
      : isLightning
        ? ((player.lightningBuffTimer || 0) > 0 ? CONFIG.LIGHTNING_BUFF_THROW_INTERVAL : CONFIG.LIGHTNING_SPEAR_RECALL_CD)
        : isIce
          ? (player.iceComboStep === 3 ? CONFIG.ICE_SLASH_COMBO_END_CD : CONFIG.ICE_SLASH_INTERVAL)
          : isWind
            ? CONFIG.WIND_SHOT_INTERVAL
            : isForest
              ? CONFIG.FOREST_ARROW_INTERVAL
              : (isEarth ? CONFIG.EARTH_BOULDER_INTERVAL : CONFIG.BOLT_INTERVAL);
    const maxBeamCd = isBeast
      ? CONFIG.BEAST_SNAKE_COOLDOWN
      : isBlast
      ? CONFIG.BLAST_ACCEL_COOLDOWN
      : isFire
      ? CONFIG.FIRE_RUSH_COOLDOWN
      : isDark
      ? CONFIG.DARK_SCYTHE_COOLDOWN
      : isIce
        ? CONFIG.ICE_KUNAI_INTERVAL
        : isWind
          ? CONFIG.WIND_CUTTER_COOLDOWN
          : isForest
            ? CONFIG.FOREST_SNIPE_COOLDOWN
            : (isEarth ? CONFIG.EARTH_RUSH_COOLDOWN : CONFIG.BEAM_COOLDOWN);
    const maxSpecialCd = isBeast
      ? (isBeastMode ? CONFIG.BEAST_ULT_LEAP_COOLDOWN : CONFIG.BEAST_BEAR_COOLDOWN)
      : isBlast
      ? CONFIG.BLAST_SCATTER_COOLDOWN
      : isFire
      ? CONFIG.FIRE_FLIGHT_COOLDOWN
      : isDark
      ? CONFIG.DARK_BLACKHOLE_COOLDOWN
      : isLightning
        ? CONFIG.LIGHTNING_STRIKE_COOLDOWN
        : isIce
          ? CONFIG.ICE_HOOK_COOLDOWN
          : isWind
            ? CONFIG.WIND_TORNADO_COOLDOWN
            : isForest
              ? CONFIG.FOREST_POISON_COOLDOWN
              : (isEarth ? CONFIG.EARTH_QUAKE_COOLDOWN : CONFIG.HOMING_COOLDOWN);
    const maxDefenseCd = isBeast
      ? CONFIG.BEAST_ULT_COOLDOWN
      : isBlast
      ? CONFIG.BLAST_ULT_COOLDOWN
      : isFire
      ? CONFIG.FIRE_BACKSTEP_COOLDOWN
      : isDark
      ? CONFIG.DARK_BUFF_COOLDOWN
      : isLightning
        ? CONFIG.LIGHTNING_BUFF_COOLDOWN
        : isIce
          ? CONFIG.ICE_STEALTH_COOLDOWN
          : isWind
            ? CONFIG.WIND_BUFF_COOLDOWN
            : isForest
              ? CONFIG.FOREST_BUFF_COOLDOWN
              : (isEarth ? CONFIG.EARTH_WALL_COOLDOWN : CONFIG.BARRIER_COOLDOWN);

    if (isDark && this.nameBolt) {
      if (darkBuffActive) {
        this.nameBolt.textContent = '大鎌三連撃';
      } else if ((player.darkReloadTimer || 0) > 0) {
        this.nameBolt.textContent = 'リロード中';
      } else {
        const curA = player.darkPistolAmmo ?? CONFIG.DARK_PISTOL_MAG_SIZE;
        this.nameBolt.textContent = `闇のピストル (${curA})`;
      }
    }
    if (isDark && this.nameBarrier) {
      this.nameBarrier.textContent = darkBuffActive ? '深淵解除' : '深淵解放';
    }
    // 提案B：野獣属性・ビーストモード中は全スキル枠の名称を専用技へ動的切替！
    if (isBeast) {
      if (this.nameBolt) this.nameBolt.textContent = isBeastMode ? '剛腕薙ぎ払い' : '群鳥召喚';
      if (this.nameBeam) this.nameBeam.textContent = isBeastMode ? '剛腕ガード(90%)' : '大蛇の鞭';
      if (this.nameHoming) this.nameHoming.textContent = isBeastMode ? '獣跳躍衝撃波' : (player.isBeastSummonCharging && (player.beastSummonHoldTimer || 0) >= CONFIG.BEAST_SUMMON_HOLD_TIME ? '巨熊召喚!' : '獣召喚(狼/熊)');
      if (this.nameBarrier) this.nameBarrier.textContent = isBeastMode ? `変身中 ${(player.beastModeTimer || 0).toFixed(1)}s` : 'ビーストモード';
    }

    if (this.cdBolt) {
      if (isLightning) {
        const lCd = player.lightningRecallCooldown || 0;
        this.cdBolt.style.height = `${Math.min(100, (lCd / maxBoltCd) * 100)}%`;
      } else if (isDark && !darkBuffActive && (player.darkReloadTimer || 0) > 0) {
        this.cdBolt.style.height = `${Math.min(100, (player.darkReloadTimer / CONFIG.DARK_PISTOL_RELOAD_TIME) * 100)}%`;
      } else {
        this.cdBolt.style.height = (isEarth || isForest || isIce || isDark || isFire || isBeast)
          ? `${Math.min(100, (player.boltCooldown / maxBoltCd) * 100)}%`
          : '0%';
      }
    }
    if (isLightning) {
      // 雷RMBスロット：独立ガードゲージ消費量（ブレイクロック中または槍なし時は100%暗転）
      const guardRatio = THREE.MathUtils.clamp((player.lightningGuardEnergy ?? CONFIG.LIGHTNING_GUARD_MAX_ENERGY) / CONFIG.LIGHTNING_GUARD_MAX_ENERGY, 0, 1);
      const guardBlocked = !player.lightningHasSpear || (player.lightningGuardBreakLock || 0) > 0;
      this.cdBeam.style.height = guardBlocked ? '100%' : `${(1 - guardRatio) * 100}%`;
    } else {
      this.cdBeam.style.height = `${Math.min(100, (player.beamCooldown / maxBeamCd) * 100)}%`;
    }
    this.cdHoming.style.height = `${Math.min(100, (player.homingCooldown / maxSpecialCd) * 100)}%`;
    this.cdBarrier.style.height = `${Math.min(100, (player.barrierCooldown / maxDefenseCd) * 100)}%`;

    const wholeDashes = Math.floor(player.airDashCharges);
    const dashFrac = player.airDashCharges - wholeDashes;
    this.dashCountLabel.textContent = `3D跳躍 ×${wholeDashes}`;
    this.cdDash.style.height = wholeDashes >= CONFIG.AIR_DASH_MAX_CHARGES ? '0%' : `${(1 - dashFrac) * 100}%`;

    this.airdashPips.forEach((pip, i) => {
      pip.classList.toggle('ready', i < wholeDashes);
    });

    // 提案A：二段ジャンプ残数アイコン＆ホバー残り時間（最大2.0秒）ゲージ更新
    if (this.djumpIndicator) {
      this.djumpIndicator.classList.toggle('ready', player.doubleJumpAvailable);
    }
    if (this.hoverMeter && this.hoverMeterFill) {
      const hoverRem = player.getHoverRemainingRatio();
      this.hoverMeterFill.style.height = `${hoverRem * 100}%`;
      this.hoverMeter.classList.toggle('active', player.isHovering || hoverRem < 0.99);
      this.hoverMeter.classList.toggle('low', hoverRem <= 0.28);
    }

    // 雷属性専用：照準下の独立ガードゲージ表示＆更新
    // 提案B：照準下のビーストモード残り変身時間バー＆E巨熊チャージゲージ
    if (this.beastUltMeter && this.beastUltFill && this.beastUltLabel) {
      const showUltBar = isBeastMode && player.hp > 0;
      const showBearCh = isBeast && !isBeastMode && Boolean(player.isBeastSummonCharging) && player.hp > 0;
      this.beastUltMeter.classList.toggle('hidden', !showUltBar && !showBearCh);
      this.beastUltMeter.classList.toggle('summon-charge', showBearCh);
      if (showUltBar) {
        const rem = THREE.MathUtils.clamp((player.beastModeTimer || 0) / CONFIG.BEAST_ULT_DURATION, 0, 1);
        this.beastUltLabel.textContent = `BEAST MODE ${(player.beastModeTimer || 0).toFixed(1)}s`;
        this.beastUltFill.style.width = `${rem * 100}%`;
      } else if (showBearCh) {
        const chR = THREE.MathUtils.clamp(player.beastSummonChargeRatio || 0, 0, 1);
        this.beastUltLabel.textContent = chR >= 1 ? 'BEAR READY!' : 'CHARGING BEAR...';
        this.beastUltFill.style.width = `${chR * 100}%`;
      }
    }

    if (this.lightningGuardMeter && this.lightningGuardFill) {
      const showLGuard = isLightning && player.hp > 0;
      this.lightningGuardMeter.classList.toggle('hidden', !showLGuard);
      if (showLGuard) {
        const gRatio = THREE.MathUtils.clamp((player.lightningGuardEnergy ?? CONFIG.LIGHTNING_GUARD_MAX_ENERGY) / CONFIG.LIGHTNING_GUARD_MAX_ENERGY, 0, 1);
        const isBroken = (player.lightningGuardBreakLock || 0) > 0;
        this.lightningGuardFill.style.width = `${gRatio * 100}%`;
        this.lightningGuardMeter.classList.toggle('active', Boolean(player.isLightningGuarding) || gRatio < 0.99 || isBroken);
        this.lightningGuardMeter.classList.toggle('low', !isBroken && gRatio <= 0.32);
        this.lightningGuardMeter.classList.toggle('broken', isBroken);
      }
    }

    // 闇属性専用（提案A＋数字表記）：照準下の9発ピップ＆数値＆リロードバー更新
    if (this.darkAmmoHud) {
      const showDarkAmmo = isDark && player.hp > 0 && !darkBuffActive;
      this.darkAmmoHud.classList.toggle('hidden', !showDarkAmmo);
      if (showDarkAmmo) {
        const maxAmmo = CONFIG.DARK_PISTOL_MAG_SIZE;
        const curAmmo = Math.max(0, Math.min(maxAmmo, player.darkPistolAmmo ?? maxAmmo));
        const reloadRem = player.darkReloadTimer || 0;
        const isReloading = reloadRem > 0;
        this.darkAmmoHud.classList.toggle('reloading', isReloading);
        this.darkAmmoHud.classList.toggle('low', !isReloading && curAmmo <= 2);

        if (this.darkAmmoPips) {
          this.darkAmmoPips.forEach((pip, idx) => {
            pip.classList.toggle('loaded', !isReloading && idx < curAmmo);
          });
        }
        if (this.darkReloadBar && this.darkReloadFill) {
          this.darkReloadBar.classList.toggle('hidden', !isReloading);
          if (isReloading) {
            const prog = THREE.MathUtils.clamp(1 - reloadRem / CONFIG.DARK_PISTOL_RELOAD_TIME, 0, 1);
            this.darkReloadFill.style.width = `${prog * 100}%`;
          }
        }
        if (this.darkAmmoText) {
          this.darkAmmoText.textContent = isReloading
            ? `RELOAD ${reloadRem.toFixed(1)}s`
            : `${curAmmo} / ${maxAmmo}`;
        }
      }
    }

    const lightningBuffActive = (player.lightningBuffTimer || 0) > 0;
    const lightningStrikeReady = isLightning && player.lightningSpearState === 'embedded' && player.homingCooldown <= 0;
    const fireRushBuffActive = isFire && ((player.fireRushBuffTimer || 0) > 0 || (player.isFireRushing && player.fireRushEmpowered));
    if (this.slotBolt) this.slotBolt.classList.toggle('lightning-charge-glow', isLightning && lightningBuffActive);
    this.slotBeam.classList.toggle('active-glow', Boolean(player.isCharging || player.isLightningGuarding || player.isFireRushing || player.isBeastGuarding || (player.beastSnakeTimer || 0) > 0));
    this.slotBeam.classList.toggle('fire-empower-glow', fireRushBuffActive);
    if (this.slotHoming) this.slotHoming.classList.toggle('active-glow', Boolean(player.isHookAiming || player.isHookReeling || lightningStrikeReady || (player.darkBlackHoleTimer || 0) > 0 || player.isFireFlying));
    const forestBuffActive = (player.forestBuffTimer || 0) > 0;
    const windBuffActive = (player.windBuffTimer || 0) > 0;
    const iceStealthActive = Boolean(player.isStealthed);
    this.slotBarrier.classList.toggle('active-glow', player.isBarrierActive || forestBuffActive || windBuffActive || iceStealthActive || lightningBuffActive || darkBuffActive || isBeastMode);
    this.slotSlide.classList.toggle('active-glow', player.isSliding);

    const circ = 150.8;
    this.chargeRingFill.style.strokeDashoffset = String(circ * (1 - player.chargeRatio));
    this.crosshair.classList.toggle('charging', player.isCharging);
    this.crosshair.classList.toggle('charge-full', player.chargeRatio >= 0.98);
    this.crosshair.classList.toggle('guarding', player.isBarrierActive);
    this.crosshair.classList.toggle('triple-buff', forestBuffActive);
    if (this.poisonVignette) this.poisonVignette.classList.toggle('active', (player.poisonTimer || 0) > 0 && player.hp > 0);
    if (this.windVignette) this.windVignette.classList.toggle('active', windBuffActive && player.hp > 0);
    if (this.iceStealthVignette) this.iceStealthVignette.classList.toggle('active', iceStealthActive && player.hp > 0);
    if (this.lightningVignette) this.lightningVignette.classList.toggle('active', lightningBuffActive && player.hp > 0);
    if (this.paralyzeVignette) this.paralyzeVignette.classList.toggle('active', (player.paralyzeTimer || 0) > 0 && player.hp > 0);
    if (this.darkVignette) this.darkVignette.classList.toggle('active', darkBuffActive && player.hp > 0);
    if (this.fireVignette) this.fireVignette.classList.toggle('active', Boolean(player.isFireFlying) && player.hp > 0);
    if (this.beastVignette) this.beastVignette.classList.toggle('active', isBeastMode && player.hp > 0);

    const dist = player.getCenterPosition().distanceTo(rival.getCenterPosition());
    const toRival = new THREE.Vector3()
      .subVectors(rival.getCenterPosition(), player.getEyePosition())
      .normalize();
    const aimed = player.getLookDirection().dot(toRival) > 0.975;
    this.crosshair.classList.toggle('locked-on', aimed);

    const speed = player.velocity.length();
    const label = player.getParkourStateLabel();
    this.parkourBadge.textContent = label;
    this.parkourBadge.classList.toggle(
      'hot',
      label === 'AIR DASH' || label === 'WALL RUN' || label === 'HOVER CAST' || label === 'SLIDING' || label === 'ROCK RUSH' || label === 'SLAM DIVE' || label === 'WIND BOOST' || label === 'ICE HOOK' || label === 'HOOK AIM' || label === 'AIR SLASH' || label === 'STEALTH' || label === 'SPARK GUARD' || label === 'SPEAR AIM' || label === 'OVERCHARGE'
    );
    this.speedReadout.innerHTML = `${speed.toFixed(1)} <span>m/s</span>`;

    this._updateMultiRoster(player, allFighters, spectateTarget || rival, onlineMeta);
    this._updateSpectatorUI(player, spectateTarget, onlineMeta);
    if (spectateTarget) {
      if (this.targetBracket) this.targetBracket.classList.add('hidden');
      if (this.offscreenIndicator) this.offscreenIndicator.classList.add('hidden');
      this._drawOverlayEffects(0, false, dt);
    } else {
      if (rival && rival.isStealthed) {
        if (this.targetBracket) this.targetBracket.classList.add('hidden');
        if (this.offscreenIndicator) this.offscreenIndicator.classList.add('hidden');
      } else {
        this._updateTargetTracking(rival, camera, dist);
      }
      this._drawOverlayEffects(speed, player.dashTimer > 0 || player.isRockRushing || player.isFireFlying || player.isFireRushing || player.isSlamDiving || windBuffActive || player.isHookReeling || lightningBuffActive, dt);
    }
  }

  /**
   * オンライン3〜4人戦時のみ、自分以外の全参加プレイヤー（2P〜4P）のHP＆勝数カードを表示する
   * 1v1・ソロ戦では非表示のまま維持し、既存レイアウトに影響を与えない
   */
  _updateMultiRoster(player, allFighters, trackedEnemy, onlineMeta) {
    if (!this.multiRosterHud) return;
    const isMulti3Plus = Boolean(onlineMeta && Array.isArray(allFighters) && allFighters.length >= 3);
    if (!isMulti3Plus) {
      if (!this.multiRosterHud.classList.contains('hidden')) {
        this.multiRosterHud.classList.add('hidden');
      }
      return;
    }

    const others = allFighters.filter((f) => f && f.id !== player.id);
    if (others.length < 2) {
      this.multiRosterHud.classList.add('hidden');
      return;
    }

    this.multiRosterHud.classList.remove('hidden');
    const key = others.map((f) => `${f.id}:${f.theme || 'red'}:${f.team || 'solo'}`).join('|');
    if (key !== this._rosterCardKey) {
      this._rosterCardKey = key;
      this._rosterCards.clear();
      this.multiRosterHud.innerHTML = '';

      others.forEach((f) => {
        const theme = ['blue', 'red', 'green', 'yellow'].includes(f.theme) ? f.theme : 'red';
        const card = document.createElement('div');
        card.className = `roster-hp-card theme-${theme}`;

        const top = document.createElement('div');
        top.className = 'roster-hp-top';

        const nameEl = document.createElement('span');
        nameEl.className = 'roster-hp-name';

        const meta = document.createElement('div');
        meta.className = 'roster-hp-meta';

        const valEl = document.createElement('span');
        valEl.className = 'roster-hp-val';

        const pipsEl = document.createElement('div');
        pipsEl.className = 'roster-hp-pips';
        const pipEls = [];
        for (let p = 0; p < CONFIG.ROUNDS_TO_WIN; p++) {
          const pip = document.createElement('span');
          pip.className = 'mini-pip';
          pipsEl.appendChild(pip);
          pipEls.push(pip);
        }

        meta.appendChild(valEl);
        meta.appendChild(pipsEl);
        top.appendChild(nameEl);
        top.appendChild(meta);

        const track = document.createElement('div');
        track.className = 'roster-hp-track';
        const fill = document.createElement('div');
        fill.className = 'roster-hp-fill';
        track.appendChild(fill);

        card.appendChild(top);
        card.appendChild(track);
        this.multiRosterHud.appendChild(card);

        this._rosterCards.set(f.id, { card, nameEl, valEl, fill, pipEls });
      });
    }

    const discSet = onlineMeta && onlineMeta.disconnectedIds ? onlineMeta.disconnectedIds : null;
    others.forEach((f) => {
      const refs = this._rosterCards.get(f.id);
      if (!refs) return;
      const isDisc = Boolean(discSet && discSet.has(f.id));
      const isAlly = Boolean(player.team && player.team !== 'solo' && f.team === player.team);
      const hpClamped = isDisc ? 0 : Math.max(0, Math.round(f.hp));
      const pct = THREE.MathUtils.clamp((hpClamped / CONFIG.MAX_HP) * 100, 0, 100);

      const prefix = isAlly ? '[ALLY] ' : (onlineMeta.mode === '2v2' ? '[ENEMY] ' : '');
      refs.nameEl.textContent = `${prefix}${f.name}`;
      refs.valEl.textContent = isDisc ? 'LEFT' : (hpClamped <= 0 ? 'K.O.' : `${hpClamped}`);
      refs.fill.style.width = `${pct}%`;
      refs.card.classList.toggle('is-ko', isDisc || hpClamped <= 0);
      refs.card.classList.toggle('is-tracked', Boolean(trackedEnemy && trackedEnemy.id === f.id && hpClamped > 0));
      refs.pipEls.forEach((pip, idx) => {
        pip.classList.toggle('won', idx < (f.roundsWon || 0));
      });
    });
  }

  /**
   * 画面内（遠距離16m以上）のターゲット補助枠＋画面外360度矢印インジケーター
   */
  _updateTargetTracking(rival, camera, dist) {
    if (rival.hp <= 0) {
      this.offscreenIndicator.classList.add('hidden');
      this.targetBracket.classList.add('hidden');
      return;
    }

    const rivalPos = rival.getCenterPosition();
    const projected = rivalPos.clone().project(camera);
    const isBehind = projected.z > 1;
    const isOnScreen = !isBehind && Math.abs(projected.x) <= 0.92 && Math.abs(projected.y) <= 0.88;

    if (isOnScreen) {
      this.offscreenIndicator.classList.add('hidden');

      // 16m以上離れている時（または敵がチャージ砲を構えた時）にスタイリッシュなターゲット枠を表示
      if (dist >= 16.0 || rival.isCharging) {
        const px = (projected.x * 0.5 + 0.5) * window.innerWidth;
        const py = (-projected.y * 0.5 + 0.5) * window.innerHeight;
        const boxSize = THREE.MathUtils.clamp(1250 / Math.max(12, dist), 38, 72);

        this.targetBracket.classList.remove('hidden');
        this.targetBracket.classList.toggle('charging-alert', rival.isCharging);
        this.targetBracket.style.width = `${boxSize}px`;
        this.targetBracket.style.height = `${boxSize}px`;
        this.targetBracket.style.marginLeft = `${-boxSize * 0.5}px`;
        this.targetBracket.style.marginTop = `${-boxSize * 0.5}px`;
        this.targetBracket.style.transform = `translate(${px}px, ${py}px)`;

        this.tbDist.textContent = `${Math.round(dist)}m`;
        this.tbState.textContent = rival.isCharging ? '⚠ CHARGING' : '';
      } else {
        this.targetBracket.classList.add('hidden');
      }
      return;
    }

    // 画面外：360度方向矢印を表示
    this.targetBracket.classList.add('hidden');
    this.offscreenIndicator.classList.remove('hidden');

    let sx = projected.x;
    let sy = projected.y;
    if (isBehind) {
      sx = -sx;
      sy = -sy;
    }

    const angle = Math.atan2(-sy, sx);
    const tx = Math.cos(angle) * (window.innerWidth * 0.36);
    const ty = Math.sin(angle) * (window.innerHeight * 0.34);

    this.offscreenIndicator.style.transform = `translate(${tx}px, ${ty}px)`;
    this.offscreenIndicator.querySelector('.indicator-arrow').style.transform = `rotate(${angle + Math.PI * 0.5}rad)`;
    this.indicatorDist.textContent = `${Math.round(dist)}m`;
  }

  _drawOverlayEffects(speed, isDashing, dt) {
    const ctx = this.speedCtx;
    const w = this.speedCanvas.width;
    const h = this.speedCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const intensity = isDashing
      ? 0.9
      : THREE.MathUtils.clamp((speed - CONFIG.SPEEDLINE_THRESHOLD) / 14.0, 0, 0.72);

    if (intensity > 0.02) {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(cx, cy);
      const lineCount = Math.floor(28 * intensity);

      ctx.save();
      ctx.strokeStyle = `rgba(224, 242, 254, ${0.28 * intensity})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < lineCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const innerR = maxR * (0.62 + Math.random() * 0.18 - intensity * 0.12);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
        ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.screenFlashLineTimer > 0) {
      this.screenFlashLineTimer = Math.max(0, this.screenFlashLineTimer - dt);
      const alpha = this.screenFlashLineTimer / this.screenFlashLineMax;
      const len = Math.hypot(w, h) * 0.9;

      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(this.screenFlashAngle);

      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.quadraticCurveTo(0, -18 * alpha, len * 0.5, 0);
      ctx.quadraticCurveTo(0, 18 * alpha, -len * 0.5, 0);
      ctx.fillStyle = `rgba(253, 224, 71, ${0.48 * alpha})`;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-len * 0.48, 0);
      ctx.quadraticCurveTo(0, -6 * alpha, len * 0.48, 0);
      ctx.quadraticCurveTo(0, 6 * alpha, -len * 0.48, 0);
      ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * alpha})`;
      ctx.fill();

      ctx.restore();
    }
  }
}
