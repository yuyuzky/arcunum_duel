import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';

export class Fighter {
  constructor(id, name, isLocalPlayer = false) {
    this.id = id;
    this.name = name;
    this.isLocalPlayer = isLocalPlayer;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;

    this.hp = CONFIG.MAX_HP;
    this.energy = CONFIG.MAX_ENERGY;
    this.invincible = false; // トレーニングモード時の無限HPフラグ
    this.roundsWon = 0;

    // パルクール＆超機動状態
    this.onGround = false;
    this.isSliding = false;
    this.isCrouchHeld = false;
    this.isWallRunning = false;
    this.isHovering = false;
    this.hoverTimer = 0;               // 滞空詠唱の消費時間（上限 2.0秒）
    this.doubleJumpAvailable = true;   // 二段ジャンプ権（着地・別壁への壁走り／壁キックで回復）
    this.wallNormal = null;
    this.wallId = -1;
    this.wallGroupId = null;

    // 壁キック＆壁走りの3.0秒タイマー管理（クールタイム無し・他壁飛び移りで即リセット）
    this.activeWallGroup = null;       // 現在カウントダウン中の壁グループID
    this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
    this.sameWallKickCount = 0;        // 案①：同一壁での連続キック回数（2回目以降の上昇力を減衰）

    this.updraftCooldown = 0;
    this.cameraRoll = 0;
    this.cameraRollVel = 0;
    this._wallRollNormal = new THREE.Vector3();
    this._hasWallRollNormal = false;
    this.currentEyeHeight = CONFIG.EYE_OFFSET_STAND;
    this.landingDipOffset = 0;
    this.stepSoundTimer = 0;
    // 走行時の軽いカメラ揺れ（ヘッドボブ）状態
    this.runBobPhase = 0;
    this.runBobWeight = 0;
    this.cameraBobX = 0;
    this.cameraBobY = 0;
    this.cameraBobRoll = 0;

    // 360度エアダッシュ（3スタック制）
    this.airDashCharges = CONFIG.AIR_DASH_MAX_CHARGES;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashSpeedMult = 1.0;
    this.dashDir = new THREE.Vector3();

    // 魔法戦闘状態
    this.boltCooldown = 0;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.chargeReadyNotified = false;
    this.beamCooldown = 0;
    this.homingCooldown = 0;

    // 4色・チーム・属性・オンラインモーション同期シーケンス
    this.theme = isLocalPlayer ? 'blue' : 'red';
    this.team = 'solo';
    this.elementId = 'aether';
    this.boltFiredSeq = 0;
    this.homingFiredSeq = 0;

    // Q：蒼穹は360度純粋防御バリア / 岩は岩壁隆起（barrierCooldown をQスロットCDとして共有）
    this.isBarrierActive = false;
    this.barrierHoldTimer = 0;
    this.barrierCooldown = 0;

    // 岩属性専用状態：空中急降下（キャンセル不可）＆岩拳突撃
    this.isSlamDiving = false;
    this.pendingSlamSkill = null; // 'wall' | 'quake' | null
    this.isRockRushing = false;
    this.rockRushDir = new THREE.Vector3(0, 0, -1);
    this.rockRushRemainingDist = 0;
    this.rockRushRatio = 0;
    this.rockRushHitIds = new Set();
    this.rockRushEndlag = 0;
    this.rockRushSeed = 1;
    this.groundSlamAnimTimer = 0;

    // 森属性＆毒状態（全属性が毒を受ける可能性があるため共通管理）
    this.forestBuffTimer = 0;   // Q三連強化の残り時間（最大2.0秒）
    this._volleySeq = 1;
    this.poisonTimer = 0;       // 毒スリップ残り時間（再ヒットでリセット・重複なし）
    this.poisonTickTimer = 0;
    this.poisonVfxTimer = 0;
    this.poisonAttacker = null;
    this.paralyzeTimer = 0;        // 雷Q麻痺の残り時間（最大3.0秒・移動0.5倍＆ダッシュ0.6倍）
    this.paralyzeVfxTimer = 0;

    // 野獣属性（BEAST）専用状態＆猛毒スリップ（HP1残存・非致死）
    this.venomTicksRemaining = 0;
    this.venomTickTimer = 0;
    this.venomVfxTimer = 0;
    this.venomAttacker = null;
    this.beastBirdFiring = false;
    this.beastBirdSide = 1;
    this.beastBirdSpeciesIdx = 0;
    this.beastSnakeTimer = 0;
    this.isBeastSummonCharging = false;
    this.beastSummonHoldTimer = 0;
    this.beastSummonChargeRatio = 0;
    this._beastSummonBearReadyNotified = false;
    this._beastSummonLockedUntilRelease = false;
    this.isBeastMode = false;
    this.beastModeTimer = 0;
    this.beastDrummingTimer = 0;
    this.isBeastGuarding = false;
    this.isBeastLeaping = false;
    this.beastLeapElapsed = 0;
    this.beastPunchStep = 0;
    this.beastPunchSeq = 0;
    this.beastStepDustTimer = 0;
    this._beastSafeEyeOffset = CONFIG.BEAST_ULT_EYE_OFFSET;

    // 風属性専用：Q神速の追い風バフ残り時間（最大4.0秒）＆風ウィスプ演出タイマー
    this.windBuffTimer = 0;
    this._windStreamTimer = 0;
    this._confirmedHpSeq = 0;
    this._windChargeWispTimer = 0;

    // 氷属性専用：三連斬コンボ・クナイ投げ・氷鎖フック牽引・Qドロン隠密
    this.iceComboStep = 0;
    this.iceComboResetTimer = 0;
    this.iceSlashAnimTimer = 0;
    this.iceSlashAnimStep = 1;
    this.iceSlashSeq = 0;
    this.kunaiThrowAnimTimer = 0;
    this.kunaiThrowSeq = 0;
    this.iceStealthTimer = 0;
    this.isStealthed = false;
    this._stealthStepVfxTimer = 0;
    this.isHookReeling = false;
    this.hookActiveId = null;
    this.isHookAiming = false;
    this.iceHookAimStatus = null;
    this._hookAimCancelledUntilRelease = false;
    this.iceKatanaDrawn = false;
    this.iceKatanaIdleTimer = 0;
    this.iceAirSlashFloatTimer = 0;
    this.iceAirSlashFloatCount = 0;
    this.iceSlashLungeTimer = 0;

    // 雷属性専用（v31）：雷槍所持・ブーメラン回収CD・長押しエイム・独立ガードゲージ・Q無限連投
    this.lightningHasSpear = true;
    this.lightningSpearState = 'held'; // 'held' | 'flying' | 'embedded' | 'returning' | 'striking'
    this.lightningRecallCooldown = 0;
    this.lightningCatchThrowLock = 0;
    this.isLightningAiming = false;
    this._lightningAimCancelledUntilRelease = false;
    this.isLightningGuarding = false;
    this.lightningGuardEnergy = CONFIG.LIGHTNING_GUARD_MAX_ENERGY;
    this.lightningGuardRegenDelay = 0;
    this.lightningGuardBreakLock = 0;
    this.lightningGuardSparkSeq = 0;
    this.lightningBuffTimer = 0;
    this._lightningBuffSparkTimer = 0;

    // 闇属性（DARK）専用状態
    this.darkBuffTimer = 0;
    this._darkBuffSparkTimer = 0;
    this.darkBlackHoleTimer = 0;
    this.darkComboStep = 0;
    this.darkComboResetTimer = 0;
    this.darkSlashAnimTimer = 0;
    this.darkSlashAnimStep = 1;
    this.darkScytheHoldTimer = 0; // RMB斬撃後に大鎌を構える余韻タイマー（0でピストルへ自動収納）
    this.darkPistolAmmo = CONFIG.DARK_PISTOL_MAG_SIZE;
    this.darkReloadTimer = 0;

    // 炎属性（FIRE）専用状態
    this.fireComboStep = 0;
    this.fireComboResetTimer = 0;
    this.fireKickAnimTimer = 0;
    this.fireKickAnimStep = 1;
    this.isFireRushing = false;
    this.fireRushDir = new THREE.Vector3(0, 0, -1);
    this.fireRushRemainingDist = 0;
    this.fireRushRatio = 0;
    this.fireRushHitIds = new Set();
    this.fireRushVel = new THREE.Vector3(0, 0, -1);
    this.fireRushElapsed = 0;
    this.fireRushEndlag = 0;
    this.fireRecoveryTimer = 0;
    this.fireRushSeed = 1;
    this._fireTrailTimer = 0;
    this._fireBackstepTrailTimer = 0;
    this.isFireFlying = false;
    this.fireFlightTimer = 0;
    this.fireFlightDebrisImmuneTimer = 0; // E飛行終了直後0.35sの崩落瓦礫ダメージ無効猶予
    this.fireFlightDir = new THREE.Vector3(0, 0, -1);
    this.fireFlightHitIds = new Set();
    this.fireFlightSeed = 1;
    this.fireBackstepTimer = 0;
    this.fireRushBuffTimer = 0;        // Q「焔跳び」直後のRMB火力強化バフ残時間（2.5秒・1発消費）
    this.fireRushEmpowered = false;    // 現在のRMB突撃蹴りがQ強化済みか

    // 爆裂属性（BLAST）専用状態
    this.isBlastAiming = false;
    this.isBlastAccelAiming = false;
    this.isBlastScatterAiming = false;
    this._blastAimLockedUntilRelease = false;
    this._blastAccelLockedUntilRelease = false;
    this._blastScatterLockedUntilRelease = false;
    this.blastCastFlashTimer = 0;
    this.blastCastHand = 'left'; // 'left' (LMB/E) | 'right' (RMB)
    this.isBlastUltChanneling = false;
    this.blastUltTimer = 0;
    this.blastUltProgress = 0;

    this.fpRig = null;
    this.tpMesh = null;
  }

  resetForRound(spawnPosition, spawnYaw) {
    this.position.copy(spawnPosition);
    this.velocity.set(0, 0, 0);
    this.yaw = spawnYaw;
    this.pitch = 0;
    this.hp = CONFIG.MAX_HP;
    this.energy = CONFIG.MAX_ENERGY;
    this.onGround = false;
    this.isSliding = false;
    this.isCrouchHeld = false;
    this.isWallRunning = false;
    this.isHovering = false;
    this.hoverTimer = 0;
    this.doubleJumpAvailable = true;
    this.iceAirSlashFloatCount = 0;
    this.wallNormal = null;
    this.wallId = -1;
    this.wallGroupId = null;
    this.activeWallGroup = null;
    this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
    this.sameWallKickCount = 0;
    this.updraftCooldown = 0;
    this.cameraRoll = 0;
    this.cameraRollVel = 0;
    this._hasWallRollNormal = false;
    this.landingDipOffset = 0;
    this.runBobPhase = 0;
    this.runBobWeight = 0;
    this.cameraBobX = 0;
    this.cameraBobY = 0;
    this.cameraBobRoll = 0;
    this.airDashCharges = CONFIG.AIR_DASH_MAX_CHARGES;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashSpeedMult = 1.0;
    this.boltCooldown = 0;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.chargeReadyNotified = false;
    this.beamCooldown = 0;
    this.homingCooldown = 0;
    this.isBarrierActive = false;
    this.barrierHoldTimer = 0;
    this.barrierCooldown = this.elementId === 'blast' ? CONFIG.BLAST_ULT_COOLDOWN : (this.elementId === 'beast' ? CONFIG.BEAST_ULT_COOLDOWN : 0);
    this.isBlastAiming = false;
    this.isBlastAccelAiming = false;
    this.isBlastScatterAiming = false;
    this._blastAimLockedUntilRelease = false;
    this._blastAccelLockedUntilRelease = false;
    this._blastScatterLockedUntilRelease = false;
    this.blastCastFlashTimer = 0;
    this.blastCastHand = 'left';
    this.isBlastUltChanneling = false;
    this.blastUltTimer = 0;
    this.blastUltProgress = 0;
    this.boltFiredSeq = 0;
    this.homingFiredSeq = 0;
    this.isSlamDiving = false;
    this.pendingSlamSkill = null;
    this.isRockRushing = false;
    this.rockRushRemainingDist = 0;
    this.rockRushRatio = 0;
    this.rockRushHitIds.clear();
    this.rockRushEndlag = 0;
    this.groundSlamAnimTimer = 0;
    this.forestBuffTimer = 0;
    this.poisonTimer = 0;
    this.poisonTickTimer = 0;
    this.poisonVfxTimer = 0;
    this.poisonAttacker = null;
    this.paralyzeTimer = 0;
    this.paralyzeVfxTimer = 0;
    this.venomTicksRemaining = 0;
    this.venomTickTimer = 0;
    this.venomVfxTimer = 0;
    this.venomAttacker = null;
    this.beastBirdFiring = false;
    this.beastBirdSide = 1;
    this.beastBirdSpeciesIdx = 0;
    this.beastSnakeTimer = 0;
    this.isBeastSummonCharging = false;
    this.beastSummonHoldTimer = 0;
    this.beastSummonChargeRatio = 0;
    this._beastSummonBearReadyNotified = false;
    this._beastSummonLockedUntilRelease = false;
    this.isBeastMode = false;
    this.beastModeTimer = 0;
    this.beastDrummingTimer = 0;
    this.isBeastGuarding = false;
    this.isBeastLeaping = false;
    this.beastLeapElapsed = 0;
    this.beastPunchStep = 0;
    this.beastPunchSeq = 0;
    this.beastStepDustTimer = 0;
    this._beastSafeEyeOffset = CONFIG.BEAST_ULT_EYE_OFFSET;
    this.windBuffTimer = 0;
    this._confirmedHpSeq = 0;
    this.iceComboStep = 0;
    this.iceComboResetTimer = 0;
    this.iceSlashAnimTimer = 0;
    this.iceSlashAnimStep = 1;
    this.iceSlashSeq = 0;
    this.kunaiThrowAnimTimer = 0;
    this.kunaiThrowSeq = 0;
    this.iceStealthTimer = 0;
    this.isStealthed = false;
    this._stealthStepVfxTimer = 0;
    this.isHookReeling = false;
    this.hookActiveId = null;
    this.isHookAiming = false;
    this.iceHookAimStatus = null;
    this._hookAimCancelledUntilRelease = false;
    this.iceKatanaDrawn = false;
    this.iceKatanaIdleTimer = 0;
    this.iceAirSlashFloatTimer = 0;
    this.iceAirSlashFloatCount = 0;
    this.iceSlashLungeTimer = 0;
    this.lightningHasSpear = true;
    this.lightningSpearState = 'held';
    this.lightningRecallCooldown = 0;
    this.lightningCatchThrowLock = 0;
    this.isLightningAiming = false;
    this._lightningAimCancelledUntilRelease = false;
    this.isLightningGuarding = false;
    this.lightningGuardEnergy = CONFIG.LIGHTNING_GUARD_MAX_ENERGY;
    this.lightningGuardRegenDelay = 0;
    this.lightningGuardBreakLock = 0;
    this.lightningGuardSparkSeq = 0;
    this.lightningBuffTimer = 0;
    this._lightningBuffSparkTimer = 0;
    this.darkBuffTimer = 0;
    this._darkBuffSparkTimer = 0;
    this.darkBlackHoleTimer = 0;
    this.darkComboStep = 0;
    this.darkComboResetTimer = 0;
    this.darkSlashAnimTimer = 0;
    this.darkSlashAnimStep = 1;
    this.darkScytheHoldTimer = 0;
    this.darkPistolAmmo = CONFIG.DARK_PISTOL_MAG_SIZE;
    this.darkReloadTimer = 0;
    this.fireComboStep = 0;
    this.fireComboResetTimer = 0;
    this.fireKickAnimTimer = 0;
    this.fireKickAnimStep = 1;
    this.isFireRushing = false;
    this.fireRushRemainingDist = 0;
    this.fireRushRatio = 0;
    this.fireRushHitIds.clear();
    this.fireRushVel.set(0, 0, -1);
    this.fireRushElapsed = 0;
    this.fireRushEndlag = 0;
    this.fireRecoveryTimer = 0;
    this._fireTrailTimer = 0;
    this._fireBackstepTrailTimer = 0;
    this.isFireFlying = false;
    this.fireFlightTimer = 0;
    this.fireFlightDebrisImmuneTimer = 0;
    this.fireFlightHitIds.clear();
    this.fireBackstepTimer = 0;
    this.fireRushBuffTimer = 0;
    this.fireRushEmpowered = false;
  }

  getForwardHorizontal() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  getRightVector() {
    return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  getLookDirection() {
    const cosP = Math.cos(this.pitch);
    return new THREE.Vector3(
      -Math.sin(this.yaw) * cosP,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosP
    ).normalize();
  }

  getEyePosition() {
    return new THREE.Vector3(
      this.position.x,
      this.position.y + this.currentEyeHeight + this.landingDipOffset,
      this.position.z
    );
  }

  getCenterPosition() {
    const cy = this.isBeastMode ? 2.05 : (this.isSliding ? 0.55 : 1.05);
    return new THREE.Vector3(
      this.position.x,
      this.position.y + cy,
      this.position.z
    );
  }

  getHoverRemainingRatio() {
    return THREE.MathUtils.clamp(1.0 - this.hoverTimer / CONFIG.HOVER_MAX_TIME, 0, 1);
  }

  getParkourStateLabel() {
    if (this.isRockRushing) return 'ROCK RUSH';
    if (this.isSlamDiving) return 'SLAM DIVE';
    if (this.dashTimer > 0) return 'AIR DASH';
    if (this.isHookReeling) return 'ICE HOOK';
    if (this.isHookAiming) return 'HOOK AIM';
    if (this.iceAirSlashFloatTimer > 0 && !this.onGround) return 'AIR SLASH';
    if (this.isStealthed) return 'STEALTH';
    if (this.isLightningGuarding) return 'SPARK GUARD';
    if (this.isBeastMode) {
      if (this.beastDrummingTimer > 0) return 'BEAST ROAR!';
      if (this.isBeastGuarding) return 'BEAST GUARD';
      if (this.isBeastLeaping) return 'BEAST LEAP';
      return 'BEAST MODE';
    }
    if (this.beastSnakeTimer > 0) return 'SNAKE WHIP';
    if (this.isBeastSummonCharging) return this.beastSummonHoldTimer >= CONFIG.BEAST_SUMMON_HOLD_TIME ? 'SUMMON BEAR!' : 'SUMMONING...';
    if (this.isBlastUltChanneling) return 'EXPLOSION!';
    if (this.isBlastAiming || this.isBlastAccelAiming || this.isBlastScatterAiming) return 'BLAST AIM';
    if (this.isLightningAiming) return 'SPEAR AIM';
    if (this.paralyzeTimer > 0) return 'PARALYZED';
    if (this.lightningBuffTimer > 0) return 'SHOCK READY';
    if (this.windBuffTimer > 0) return 'WIND BOOST';
    if (this.isHovering) return 'HOVER CAST';
    if (this.isWallRunning) return 'WALL RUN';
    if (this.isSliding) return 'SLIDING';
    if (!this.onGround) return 'AIRBORNE';
    return 'GROUND';
  }

  /**
   * 対象の壁グループに対して「壁走り／壁キックが許可されるか」を判定
   * - 別の壁（wallGroupId !== activeWallGroup）なら常にOK（3.0秒タイマー即リセット）
   * - 同じ壁でも3.0秒以内ならクールタイム無しでOK
   */
  _canUseWallGroup(groupId) {
    if (groupId === null || groupId === undefined) return false;
    if (groupId !== this.activeWallGroup) return true;
    return this.wallTimeRemaining > 0;
  }

  update(cmd, dt, context) {
    const { physics, stage, opponent, allFighters, projectiles, earthConstructs, windConstructs, iceConstructs, lightningConstructs, darkConstructs, blastConstructs, beastConstructs, vfx, sound, callbacks, canAct } = context;

    this.yaw = cmd.yaw;
    this.pitch = THREE.MathUtils.clamp(cmd.pitch, -Math.PI * 0.46, Math.PI * 0.46);
    this.isCrouchHeld = Boolean(cmd && cmd.slide);

    // 一定のエネルギー回復＆スタック回復（スピードと火力・回復は完全に無関係）
    this.energy = Math.min(CONFIG.MAX_ENERGY, this.energy + CONFIG.ENERGY_REGEN * dt);
    if (this.airDashCharges < CONFIG.AIR_DASH_MAX_CHARGES) {
      const dashRegenMult = this.windBuffTimer > 0 ? CONFIG.WIND_BUFF_DASH_RECHARGE_MULT : 1.0;
      this.airDashCharges = Math.min(
        CONFIG.AIR_DASH_MAX_CHARGES,
        this.airDashCharges + (dt * dashRegenMult) / CONFIG.AIR_DASH_RECHARGE_SEC
      );
    }

    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.darkBlackHoleTimer > 0) this.darkBlackHoleTimer = Math.max(0, this.darkBlackHoleTimer - dt);
    if (this.darkSlashAnimTimer > 0) this.darkSlashAnimTimer = Math.max(0, this.darkSlashAnimTimer - dt);
    if (this.darkScytheHoldTimer > 0) this.darkScytheHoldTimer = Math.max(0, this.darkScytheHoldTimer - dt);
    if (this.darkReloadTimer > 0) {
      this.darkReloadTimer = Math.max(0, this.darkReloadTimer - dt);
      if (this.darkReloadTimer <= 0) {
        this.darkPistolAmmo = CONFIG.DARK_PISTOL_MAG_SIZE;
        if (this.isLocalPlayer && sound && sound.playDarkReloadComplete) sound.playDarkReloadComplete();
      }
    }
    if (this.fireKickAnimTimer > 0) this.fireKickAnimTimer = Math.max(0, this.fireKickAnimTimer - dt);
    if (this.fireRushEndlag > 0) this.fireRushEndlag = Math.max(0, this.fireRushEndlag - dt);
    if (this.fireRecoveryTimer > 0) this.fireRecoveryTimer = Math.max(0, this.fireRecoveryTimer - dt);
    if (this.fireRushBuffTimer > 0) {
      this.fireRushBuffTimer = Math.max(0, this.fireRushBuffTimer - dt);
    }
    if (this.fireFlightDebrisImmuneTimer > 0) {
      this.fireFlightDebrisImmuneTimer = Math.max(0, this.fireFlightDebrisImmuneTimer - dt);
    }
    if (this.fireBackstepTimer > 0) {
      this.fireBackstepTimer = Math.max(0, this.fireBackstepTimer - dt);
      // 提案A：Qバックステップ上昇中の足元5色ボクセル炎ジェットトレイル
      if (this.velocity.y > 0.5 && vfx && vfx.spawnFireVoxelTrail) {
        this._fireBackstepTrailTimer -= dt;
        if (this._fireBackstepTrailTimer <= 0) {
          this._fireBackstepTrailTimer = 0.032;
          vfx.spawnFireVoxelTrail(this.position.clone().add(new THREE.Vector3(0, 0.22, 0)), 3);
        }
      }
    }
    if (this.fireComboResetTimer > 0) {
      this.fireComboResetTimer = Math.max(0, this.fireComboResetTimer - dt);
      if (this.fireComboResetTimer <= 0) this.fireComboStep = 0;
    }
    if (this.darkComboResetTimer > 0) {
      this.darkComboResetTimer = Math.max(0, this.darkComboResetTimer - dt);
      if (this.darkComboResetTimer <= 0) this.darkComboStep = 0;
    }
    if (this.boltCooldown > 0) this.boltCooldown = Math.max(0, this.boltCooldown - dt);
    if (this.blastCastFlashTimer > 0) this.blastCastFlashTimer = Math.max(0, this.blastCastFlashTimer - dt);
    if (this.beamCooldown > 0) this.beamCooldown = Math.max(0, this.beamCooldown - dt);
    if (this.homingCooldown > 0) this.homingCooldown = Math.max(0, this.homingCooldown - dt);
    // Qスキルのクールタイムは展開／強化終了後にのみ減少する
    if (!this.isBarrierActive && this.forestBuffTimer <= 0 && this.windBuffTimer <= 0 && this.iceStealthTimer <= 0 && this.lightningBuffTimer <= 0 && this.darkBuffTimer <= 0 && this.barrierCooldown > 0) {
      this.barrierCooldown = Math.max(0, this.barrierCooldown - dt);
    }
    if (this.updraftCooldown > 0) this.updraftCooldown = Math.max(0, this.updraftCooldown - dt);
    if (this.rockRushEndlag > 0) this.rockRushEndlag = Math.max(0, this.rockRushEndlag - dt);
    if (this.groundSlamAnimTimer > 0) this.groundSlamAnimTimer = Math.max(0, this.groundSlamAnimTimer - dt);
    if (this.iceSlashAnimTimer > 0) this.iceSlashAnimTimer = Math.max(0, this.iceSlashAnimTimer - dt);
    if (this.lightningRecallCooldown > 0) this.lightningRecallCooldown = Math.max(0, this.lightningRecallCooldown - dt);
    if (this.lightningCatchThrowLock > 0) this.lightningCatchThrowLock = Math.max(0, this.lightningCatchThrowLock - dt);
    if (this.lightningGuardBreakLock > 0) this.lightningGuardBreakLock = Math.max(0, this.lightningGuardBreakLock - dt);
    if (this.kunaiThrowAnimTimer > 0) this.kunaiThrowAnimTimer = Math.max(0, this.kunaiThrowAnimTimer - dt);
    if (this.iceComboResetTimer > 0) {
      this.iceComboResetTimer = Math.max(0, this.iceComboResetTimer - dt);
      if (this.iceComboResetTimer <= 0) this.iceComboStep = 0;
    }
    if (this.iceAirSlashFloatTimer > 0) {
      this.iceAirSlashFloatTimer = Math.max(0, this.iceAirSlashFloatTimer - dt);
    }
    if (this.iceSlashLungeTimer > 0) {
      this.iceSlashLungeTimer = Math.max(0, this.iceSlashLungeTimer - dt);
      // 踏み込み直後の終わり際に余剰速度を滑らかに抑え、LMB連打がダッシュより速くならないよう調整
      if (this.iceSlashLungeTimer <= 0 && this.dashTimer <= 0 && !this.isHookReeling && !this.isSliding) {
        const hSpd = Math.hypot(this.velocity.x, this.velocity.z);
        if (hSpd > CONFIG.GROUND_SPEED) {
          const damped = THREE.MathUtils.lerp(CONFIG.GROUND_SPEED, hSpd, 0.58);
          const sc = damped / hSpd;
          this.velocity.x *= sc;
          this.velocity.z *= sc;
        }
      }
    }
    // 刀の自動納刀（振ってから1.6秒未使用で鞘へ収める＋提案A鯉口SE）
    if (this.elementId === 'ice' && this.iceKatanaDrawn && this.iceSlashAnimTimer <= 0) {
      this.iceKatanaIdleTimer = Math.max(0, this.iceKatanaIdleTimer - dt);
      if (this.iceKatanaIdleTimer <= 0) {
        this._sheatheIceKatana(sound);
      }
    }

    // 空中で一度でも壁を使った場合、その壁に対する3.0秒タイマーを減算（別壁へ移れば即リセット）
    if (!this.onGround && this.activeWallGroup !== null && this.wallTimeRemaining > 0) {
      this.wallTimeRemaining = Math.max(0, this.wallTimeRemaining - dt);
    }

    this.landingDipOffset = THREE.MathUtils.lerp(this.landingDipOffset, 0, Math.min(1, 14 * dt));

    // 毒スリップダメージ＆毒粒子演出（非致死：HP 1 までしか減らない）
    if (this.poisonTimer > 0 && this.hp > 0) {
      this.poisonTimer = Math.max(0, this.poisonTimer - dt);
      this.poisonVfxTimer -= dt;
      if (this.poisonVfxTimer <= 0) {
        this.poisonVfxTimer = 0.22;
        if (vfx && vfx.spawnPoisonBubble) {
          vfx.spawnPoisonBubble(this.getCenterPosition());
        }
      }
      if (canAct) {
        this.poisonTickTimer -= dt;
        if (this.poisonTickTimer <= 0) {
          this.poisonTickTimer = CONFIG.FOREST_POISON_TICK_INTERVAL;
          const deferRemote = Boolean(callbacks && callbacks.isOnlineMatch && !this.isLocalPlayer);
          if (!deferRemote && !this.invincible && this.hp > 1) {
            const actualDmg = Math.min(CONFIG.FOREST_POISON_TICK_DAMAGE, this.hp - 1);
            if (actualDmg > 0) {
              this.hp = Math.max(1, this.hp - actualDmg);
              if (this.isLocalPlayer && sound && sound.playPoisonTick) sound.playPoisonTick();
              if (this.tpMesh) this.tpMesh.triggerHurtFlash();
              if (callbacks && callbacks.onPoisonTick) {
                callbacks.onPoisonTick(this, this.poisonAttacker, actualDmg);
              }
            }
          }
        }
      }
      if (this.poisonTimer <= 0) {
        this.poisonAttacker = null;
      }
    }

    // 野獣RMB（大蛇の鞭）猛毒スリップ（非致死：HP 1 までしか削らない）
    if (this.venomTicksRemaining > 0 && this.hp > 0) {
      this.venomVfxTimer -= dt;
      if (this.venomVfxTimer <= 0 && vfx) {
        this.venomVfxTimer = 0.24;
        if (vfx.spawnPoisonBubble) vfx.spawnPoisonBubble(this.getCenterPosition());
        else vfx.spawnSparks(this.getCenterPosition(), 0x4ade80, 2, 4, 0.09, -1);
      }
      if (canAct) {
        this.venomTickTimer -= dt;
        if (this.venomTickTimer <= 0) {
          this.venomTickTimer = CONFIG.BEAST_VENOM_TICK_INTERVAL;
          this.venomTicksRemaining -= 1;
          const deferRemote = Boolean(callbacks && callbacks.isOnlineMatch && !this.isLocalPlayer);
          if (!deferRemote && !this.invincible && this.hp > 1) {
            const actualDmg = Math.min(CONFIG.BEAST_VENOM_TICK_DAMAGE, this.hp - 1);
            if (actualDmg > 0) {
              this.hp = Math.max(1, this.hp - actualDmg);
              if (this.isLocalPlayer && sound && sound.playPoisonTick) sound.playPoisonTick();
              if (this.tpMesh) this.tpMesh.triggerHurtFlash();
              if (callbacks && callbacks.onPoisonTick) {
                callbacks.onPoisonTick(this, this.venomAttacker, actualDmg);
              }
            }
          }
        }
      }
      if (this.venomTicksRemaining <= 0) {
        this.venomAttacker = null;
      }
    }

    if (this.beastSnakeTimer > 0) this.beastSnakeTimer = Math.max(0, this.beastSnakeTimer - dt);
    if (this.beastDrummingTimer > 0) this.beastDrummingTimer = Math.max(0, this.beastDrummingTimer - dt);

    // 雷Q麻痺デバフの進行＆プレイヤー周囲のパチパチ電気スパーク演出
    if (this.paralyzeTimer > 0 && this.hp > 0) {
      this.paralyzeTimer = Math.max(0, this.paralyzeTimer - dt);
      this.paralyzeVfxTimer -= dt;
      if (this.paralyzeVfxTimer <= 0 && vfx) {
        this.paralyzeVfxTimer = 0.14;
        const cPos = this.getCenterPosition();
        const jitterPos = new THREE.Vector3(
          cPos.x + (Math.random() - 0.5) * 0.9,
          cPos.y + (Math.random() - 0.5) * 1.1,
          cPos.z + (Math.random() - 0.5) * 0.9
        );
        vfx.spawnSparks(jitterPos, Math.random() < 0.6 ? 0xfef08a : 0x38bdf8, 2, 5.5, 0.09, 2.0);
      }
    }

    if (!canAct || this.hp <= 0) {
      this.velocity.x *= Math.max(0, 1 - 12 * dt);
      this.velocity.z *= Math.max(0, 1 - 12 * dt);
      this.velocity.y -= CONFIG.GRAVITY_DOWN * dt;
      const col = physics.moveAndSlide(this.position, this.velocity, CONFIG.FIGHTER_RADIUS, CONFIG.STAND_HEIGHT, dt);
      this.onGround = col.onGround;
      return;
    }

    const isEarth = this.elementId === 'earth';
    const isForest = this.elementId === 'forest';
    const isWind = this.elementId === 'wind';
    const isIce = this.elementId === 'ice';
    const isLightning = this.elementId === 'lightning';
    const isDark = this.elementId === 'dark';
    const isFire = this.elementId === 'fire';
    const isBlast = this.elementId === 'blast';
    const isBeast = this.elementId === 'beast';

    // 爆裂属性 Q（アルティメット）4.0秒詠唱硬直：発動場所に体を広げて固定（空中はその場に浮く）
    if (isBlast && this.isBlastUltChanneling) {
      this.isBlastAiming = false;
      this.isBlastAccelAiming = false;
      this.isBlastScatterAiming = false;
      this.isCharging = false;
      this.chargeRatio = 0;
      this.isSliding = false;
      this.isWallRunning = false;
      this.dashTimer = 0;
      this.velocity.set(0, 0, 0);
      this.blastUltTimer += dt;
      this.blastUltProgress = THREE.MathUtils.clamp(this.blastUltTimer / Math.max(0.1, CONFIG.BLAST_ULT_CHARGE_TIME), 0, 1);
      this._updateCameraAux(dt, this.getRightVector(), cmd);
      return;
    }

    // 氷属性 E 長押しフックエイム中の全アクションキャンセル判定（押した操作をそのまま即時実行・CD消費なし）
    if (isIce && this.isHookAiming) {
      const anyCancelAction =
        Boolean(cmd.firePressed || cmd.fireHeld) ||
        Boolean(cmd.chargePressed || cmd.chargeHeld) ||
        Boolean(cmd.dashPressed) ||
        Boolean(cmd.slide) ||
        Boolean(cmd.barrierPressed) ||
        Boolean(cmd.jumpPressed);
      const invalidNow =
        this.homingCooldown > 0 ||
        this.energy < CONFIG.ICE_HOOK_COST ||
        this.isHookReeling;
      if (anyCancelAction || invalidNow) {
        this.isHookAiming = false;
        this.iceHookAimStatus = null;
        if (anyCancelAction && cmd.skill1Held) {
          this._hookAimCancelledUntilRelease = true;
        }
      }
    }
    if (!cmd.skill1Held) {
      this._hookAimCancelledUntilRelease = false;
    }

    // --- 0. 岩属性：空中急降下（Q / E 予約中：キャンセル不可で真下へ叩き落とす！） ---
    if (this.isSlamDiving) {
      this.isCharging = false;
      this.chargeRatio = 0;
      this.isHovering = false;
      this.isWallRunning = false;
      this.isSliding = false;
      this.dashTimer = 0;

      this.velocity.x *= Math.max(0, 1 - 10 * dt);
      this.velocity.z *= Math.max(0, 1 - 10 * dt);
      this.velocity.y = -CONFIG.EARTH_SLAM_SPEED;

      const col = physics.moveAndSlide(this.position, this.velocity, CONFIG.FIGHTER_RADIUS, CONFIG.STAND_HEIGHT, dt);
      this.onGround = col.onGround;

      if (col.onGround) {
        const pending = this.pendingSlamSkill;
        this.isSlamDiving = false;
        this.pendingSlamSkill = null;
        this.landingDipOffset = -0.32;
        this.hoverTimer = 0;
        this.doubleJumpAvailable = true;
        this.activeWallGroup = null;
        this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
        this.sameWallKickCount = 0;

        sound.playHeavyImpact(1.0);
        const slamCols = getThemeColors(this.theme);
        vfx.spawnShockRing(this.position.clone().add(new THREE.Vector3(0, 0.2, 0)), new THREE.Vector3(0, 1, 0), slamCols.mid, 0.45, 4.4, 0.32);
        if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.36);
        if (callbacks && callbacks.onSlamLand) callbacks.onSlamLand(this, this.position);

        if (pending === 'wall') {
          this._executeEarthWall(physics, allFighters, earthConstructs, vfx, sound, callbacks, true);
        } else if (pending === 'quake') {
          this._executeEarthQuake(earthConstructs, vfx, sound, callbacks, true);
        }
      } else if (this.position.y < CONFIG.UPDRAFT_TRIGGER_Y) {
        // 下が奈落だった場合：技は不発！押した技のクールタイムは普通に発生させて上昇気流復帰へ
        const failed = this.pendingSlamSkill;
        this.isSlamDiving = false;
        this.pendingSlamSkill = null;
        if (failed === 'wall') {
          this.barrierCooldown = CONFIG.EARTH_WALL_COOLDOWN;
        } else if (failed === 'quake') {
          this.homingCooldown = CONFIG.EARTH_QUAKE_COOLDOWN;
        }
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('ABYSS MISFIRE! (CD)', false);
        }
        this._triggerUpdraftRecovery(stage, vfx, sound, callbacks);
      }

      this._updateCameraAux(dt, this.getRightVector(), cmd);
      return;
    }

    // --- 0-B. 岩属性：岩拳突撃（RMB高速飛びつき殴打ステップ） ---
    if (this.isRockRushing) {
      this._stepRockRush(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks);
      this._updateCameraAux(dt, this.getRightVector(), cmd);
      return;
    }

    // --- 0-C. 炎属性：紅蓮彗星飛行（Eスーパーマン飛行：重い旋回慣性・破壊可能貫通・不壊壁沿い滑走） ---
    if (this.isFireFlying) {
      this._stepFireFlight(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks);
      this._updateCameraAux(dt, this.getRightVector(), cmd);
      return;
    }

    // --- 0-D. 炎属性：爆炎突撃蹴り（RMB高速飛び蹴り突撃ステップ） ---
    if (this.isFireRushing) {
      this._stepFireRush(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks);
      this._updateCameraAux(dt, this.getRightVector(), cmd);
      return;
    }

    // --- 1. Qキー：蒼穹＝防御障壁 / 岩＝岩壁 / 森＝三連強化 / 風＝神速 / 氷＝ドロン / 雷＝4.0秒無限連投 / 爆裂＝極大爆裂 ---
    if (isBeast) {
      this.isBarrierActive = false;

      if (this.isBeastMode) {
        this.beastModeTimer = Math.max(0, this.beastModeTimer - dt);
        if (this.beastModeTimer <= 0) {
          // ビーストモード解除
          this.isBeastMode = false;
          this.isBeastGuarding = false;
          this.isBeastLeaping = false;
          this.beastDrummingTimer = 0;
          if (vfx) {
            vfx.spawnShockRing(this.getCenterPosition(), new THREE.Vector3(0, 1, 0), getThemeColors(this.theme).mid, 0.5, 4.2, 0.30, 0.72);
          }
          if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
            callbacks.onCallout('BEAST MODE ENDED', false, 900);
          }
        }
      } else if (cmd.barrierPressed && this.barrierCooldown <= 0) {
        // 巨大ゴリラへ変身！（地形スタック防止の頭上クリアランス補正付き）
        this.isBeastMode = true;
        this.beastModeTimer = CONFIG.BEAST_ULT_DURATION;
        this.beastDrummingTimer = CONFIG.BEAST_ULT_DRUM_DURATION;
        this.barrierCooldown = CONFIG.BEAST_ULT_COOLDOWN;
        this.isBeastGuarding = false;
        this.isBeastLeaping = false;
        this.beastBirdFiring = false;
        this.beastSnakeTimer = 0;
        this.isBeastSummonCharging = false;
        this.beastSummonHoldTimer = 0;
        this.beastSummonChargeRatio = 0;
        this.isSliding = false;
        this.isWallRunning = false;
        this.isHovering = false;
        this.dashTimer = 0;
        this.doubleJumpAvailable = false;
        this.homingCooldown = 0; // 変身直後に即E飛びかかりが使える快適設計

        const center = this.getCenterPosition();
        const cols = getThemeColors(this.theme);
        if (sound && sound.playGorillaTransformRoar) sound.playGorillaTransformRoar();
        if (vfx && vfx.spawnBeastSeismicWave) vfx.spawnBeastSeismicWave(this.position.clone().add(new THREE.Vector3(0, 0.3, 0)), 7.2, cols.mid);
        if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.45);
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('BEAST MODE!! (12.0s)', true, 1200);
        }

        // 提案A：変身咆哮による周囲敵の軽いノックバック衝撃（至近距離での安全な変身成立）
        if (allFighters && allFighters.length > 0) {
          for (let fi = 0; fi < allFighters.length; fi++) {
            const target = allFighters[fi];
            if (!target || target === this || target.hp <= 0) continue;
            if (this.team && this.team !== 'solo' && target.team === this.team) continue;
            const diff = new THREE.Vector3().subVectors(target.getCenterPosition(), center);
            const d = diff.length();
            if (d <= 7.2) {
              const push = d > 0.05 ? diff.divideScalar(d).multiplyScalar(14.5) : new THREE.Vector3(0, 5, 0);
              push.y = Math.max(push.y, 6.2);
              target.receiveMagicDamage(this, 6, push, target.getCenterPosition(), vfx, sound, callbacks, false);
            }
          }
        }
        if (beastConstructs) {
          beastConstructs.damageSummonsInRadius(center, 7.2, 16, this, vfx, sound, callbacks);
        }
        if (callbacks && callbacks.onBeastUltStart) {
          callbacks.onBeastUltStart(this, this.position.clone());
        }
      }
    } else if (isBlast) {
      this.isBarrierActive = false;
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && !this.isBlastUltChanneling && blastConstructs) {
        if (!this.invincible && this.hp > 1) {
          const halfCost = Math.floor(this.hp * 0.5);
          this.hp = Math.max(1, this.hp - halfCost);
        }
        this.barrierCooldown = CONFIG.BLAST_ULT_COOLDOWN;
        this.isBlastUltChanneling = true;
        this.blastUltTimer = 0;
        this.blastUltProgress = 0;
        this.isBlastAiming = false;
        this.isBlastAccelAiming = false;
        this.isBlastScatterAiming = false;
        this.velocity.set(0, 0, 0);

        const ultCenter = this.getCenterPosition();
        const ultObj = blastConstructs.startUltChannel(this, ultCenter, vfx, sound, callbacks, { isRemote: false });
        if (sound && sound.playBlastUltStart) sound.playBlastUltStart();
        if (vfx) {
          vfx.spawnShockRing(ultCenter, new THREE.Vector3(0, 1, 0), 0xfef08a, 0.5, 8.5, 0.45);
        }
        if (callbacks && callbacks.onBlastUltStart && ultObj) {
          callbacks.onBlastUltStart(this, ultObj.id, ultCenter);
        }
        this._updateCameraAux(dt, this.getRightVector(), cmd);
        return;
      }
    } else if (isFire) {
      this.isBarrierActive = false;

      if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.fireRecoveryTimer <= 0 && this.energy >= CONFIG.FIRE_BACKSTEP_COST) {
        this.energy = Math.max(0, this.energy - CONFIG.FIRE_BACKSTEP_COST);
        this.barrierCooldown = CONFIG.FIRE_BACKSTEP_COOLDOWN;
        this.fireBackstepTimer = CONFIG.FIRE_BACKSTEP_DURATION;
        this.fireRushBuffTimer = CONFIG.FIRE_BACKSTEP_BUFF_DURATION;
        this._fireBackstepTrailTimer = 0;
        this.isSliding = false;
        this.isWallRunning = false;
        this.onGround = false;

        // 視線の水平逆方向（後ろ）＋斜め上へ炎を噴いて素早くバックステップ跳躍！
        const fwdH = this.getForwardHorizontal();
        this.velocity.x = -fwdH.x * CONFIG.FIRE_BACKSTEP_BACK_SPEED;
        this.velocity.z = -fwdH.z * CONFIG.FIRE_BACKSTEP_BACK_SPEED;
        this.velocity.y = CONFIG.FIRE_BACKSTEP_UP_SPEED;
        // 空中からそのままRMBチャージ蹴りへ気持ちよく繋げられるよう、ホバー残量に余裕を戻す
        this.hoverTimer = Math.min(this.hoverTimer, CONFIG.HOVER_MAX_TIME * 0.45);

        const footPos = this.position.clone().add(new THREE.Vector3(0, 0.25, 0));
        if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(footPos, fwdH, 0.85);
        if (sound && sound.playFireBackstep) sound.playFireBackstep();
        if (callbacks && callbacks.onFireBackstep) {
          callbacks.onFireBackstep(this, footPos, fwdH);
        }
      }
    } else if (isDark) {
      this.isBarrierActive = false;

      if (this.darkBuffTimer > 0) {
        if (cmd.barrierPressed) {
          // Qキー再押し：好きなタイミングで任意解除（通常CD開始＆自動フル装填）
          this._endDarkAwaken('manual', sound, callbacks);
        } else {
          this.darkBuffTimer = Math.max(0, this.darkBuffTimer - dt);
          this._darkBuffSparkTimer -= dt;
          if (this._darkBuffSparkTimer <= 0 && vfx) {
            this._darkBuffSparkTimer = 0.085;
            vfx.spawnSparks(
              this.getCenterPosition(),
              Math.random() < 0.42 ? 0x080310 : (Math.random() < 0.55 ? 0x7e22ce : 0xc084fc),
              2,
              5.8,
              0.10,
              -2.0
            );
          }
          if (this.darkBuffTimer <= 0) {
            this._endDarkAwaken('expire', sound, callbacks);
          }
        }
      } else if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.energy >= CONFIG.DARK_BUFF_COST) {
        // 案①：HP7以下（発動コスト6で即HP1になる状態）はQ発動不可（無敵時は許可）
        if (!this.invincible && this.hp < CONFIG.DARK_BUFF_MIN_HP_TO_ACTIVATE) {
          if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
            callbacks.onCallout(`LOW HP! (NEED ${CONFIG.DARK_BUFF_MIN_HP_TO_ACTIVATE}+ HP)`, false, 850);
          }
        } else {
          this.energy = Math.max(0, this.energy - CONFIG.DARK_BUFF_COST);
          this.darkBuffTimer = CONFIG.DARK_BUFF_DURATION;
          this.darkComboStep = 0;
          this.darkReloadTimer = 0;
          const burstPos = this.getCenterPosition();
          if (vfx && vfx.spawnDarkAwakenBurst) vfx.spawnDarkAwakenBurst(burstPos);
          if (sound && sound.playDarkAwaken) sound.playDarkAwaken();
          if (this.fpRig && this.fpRig.triggerDarkAwakenAbsorb) this.fpRig.triggerDarkAwakenAbsorb();
          if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
            callbacks.onCallout('ABYSS AWAKENED! (4.0s / Q:解除)', true, 1200);
          }
          if (callbacks && callbacks.onDarkAwaken) {
            callbacks.onDarkAwaken(this, burstPos);
          }
          // 発動時HP消費（6HP）＋提案A専用紫フィードバック
          this._consumeDarkSoulHp(CONFIG.DARK_BUFF_ACTIVATION_HP_COST, true, sound, callbacks);
        }
      }
    } else if (isLightning) {
      this.isBarrierActive = false;

      // Q「帯電装填」保持タイマー進行（未発射のまま6.0秒経過で自然解除→9.5秒CD開始）
      if (this.lightningBuffTimer > 0) {
        this.lightningBuffTimer = Math.max(0, this.lightningBuffTimer - dt);
        this._lightningBuffSparkTimer -= dt;
        if (this._lightningBuffSparkTimer <= 0 && vfx) {
          this._lightningBuffSparkTimer = 0.085;
          const lCols = getThemeColors(this.theme);
          vfx.spawnSparks(this.getCenterPosition(), Math.random() < 0.6 ? 0xfef08a : lCols.spark, 2, 5.5, 0.08, 1);
        }
        if (this.lightningBuffTimer <= 0) {
          this.barrierCooldown = CONFIG.LIGHTNING_BUFF_COOLDOWN;
        }
      }

      // Q発動：帯電装填（槍未所持なら自動再生成して手元へ即装填・次の1発の着弾で一周ビリビリ放電＆3秒麻痺）
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.lightningBuffTimer <= 0 && this.energy >= CONFIG.LIGHTNING_BUFF_COST) {
        this.energy = Math.max(0, this.energy - CONFIG.LIGHTNING_BUFF_COST);
        this.lightningBuffTimer = CONFIG.LIGHTNING_BUFF_DURATION;
        if (!this.lightningHasSpear) {
          if (lightningConstructs) {
            lightningConstructs.clearPrimarySpearsForOwner(this);
          } else {
            this.lightningHasSpear = true;
            this.lightningSpearState = 'held';
          }
        }
        const lCols = getThemeColors(this.theme);
        if (sound && sound.playLightningBuff) sound.playLightningBuff();
        vfx.spawnShockRing(this.getCenterPosition(), new THREE.Vector3(0, 1, 0), 0xfef08a, 0.4, 3.6, 0.28);
        vfx.spawnSparks(this.getCenterPosition(), lCols.spark, 18, 11, 0.11, 3);
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('SHOCK SPEAR READY! (NEXT SHOT)', true, 1000);
        }
        if (callbacks && callbacks.onLightningBuff) {
          callbacks.onLightningBuff(this, this.getCenterPosition());
        }
      }

      // RMB：独立ゲージ式「雷槍ガード」（手元に槍がある時のみ・帯電装填中も使用可・75%カット・空中浮遊可）
      const canGuardBase =
        this.lightningHasSpear &&
        this.lightningGuardBreakLock <= 0;
      const wantsGuard = Boolean(cmd.chargeHeld || cmd.chargePressed) && canGuardBase;

      if (wantsGuard) {
        const canEnterOrKeep = this.isLightningGuarding
          ? this.lightningGuardEnergy > 0
          : this.lightningGuardEnergy >= CONFIG.LIGHTNING_GUARD_MIN_TO_USE;
        if (canEnterOrKeep) {
          if (this.isLightningAiming) {
            this.isLightningAiming = false;
            if (cmd.fireHeld) this._lightningAimCancelledUntilRelease = true;
          }
          this.isLightningGuarding = true;
          this.lightningGuardRegenDelay = CONFIG.LIGHTNING_GUARD_REGEN_DELAY;
          this.lightningGuardEnergy = Math.max(0, this.lightningGuardEnergy - dt);
          if (this.lightningGuardEnergy <= 0) {
            // 完全に0まで使い切った時のみ1.5秒のガードブレイクロック
            this.isLightningGuarding = false;
            this.lightningGuardBreakLock = CONFIG.LIGHTNING_GUARD_BREAK_LOCK;
            if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
              callbacks.onCallout('GUARD OVERLOAD! (1.5s)', false, 700);
            }
          }
        } else {
          this.isLightningGuarding = false;
        }
      } else {
        this.isLightningGuarding = false;
      }

      // 独立ガードゲージ回復（解除後0.5秒遅延 → 0.75/s で4.0秒満タン・途中から再使用可）
      if (!this.isLightningGuarding && this.lightningGuardBreakLock <= 0) {
        if (this.lightningGuardRegenDelay > 0) {
          this.lightningGuardRegenDelay = Math.max(0, this.lightningGuardRegenDelay - dt);
        } else if (this.lightningGuardEnergy < CONFIG.LIGHTNING_GUARD_MAX_ENERGY) {
          this.lightningGuardEnergy = Math.min(
            CONFIG.LIGHTNING_GUARD_MAX_ENERGY,
            this.lightningGuardEnergy + CONFIG.LIGHTNING_GUARD_REGEN_RATE * dt
          );
        }
      }
    } else if (isIce) {
      this.isBarrierActive = false;
      if (this.iceStealthTimer > 0) {
        this.iceStealthTimer = Math.max(0, this.iceStealthTimer - dt);
        if (this.iceStealthTimer <= 0) {
          // 時間切れ時は isStealthed を先に倒さず _breakIceStealth('expire') へ委譲して8.0秒CD・解除煙幕・SE・同期を確実に発火
          this._breakIceStealth('expire', vfx, sound, callbacks);
        } else {
          this.isStealthed = true;
          // 移動時のごく微かな足元冷気粒（熟練プレイヤーが気配を読める駆け引き要素）
          const mvSpd = Math.hypot(this.velocity.x, this.velocity.z);
          if (mvSpd > 3.5 && vfx && vfx.spawnIceSnowflake) {
            this._stealthStepVfxTimer -= dt;
            if (this._stealthStepVfxTimer <= 0) {
              this._stealthStepVfxTimer = 0.24;
              const footPos = this.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.16, (Math.random() - 0.5) * 0.4));
              vfx.spawnIceSnowflake(footPos, new THREE.Vector3(0, 0.65, 0), 0xbae6fd, 0.17, 0.34);
            }
          }
        }
      } else {
        this.isStealthed = false;
      }

      if (cmd.barrierPressed && this.barrierCooldown <= 0 && !this.isStealthed && this.energy >= CONFIG.ICE_STEALTH_COST) {
        this.energy = Math.max(0, this.energy - CONFIG.ICE_STEALTH_COST);
        this.iceStealthTimer = CONFIG.ICE_STEALTH_DURATION;
        this.isStealthed = true;
        const iCols = getThemeColors(this.theme);
        if (vfx && vfx.spawnIceDronSmoke) vfx.spawnIceDronSmoke(this.getCenterPosition(), iCols);
        if (sound && sound.playIceDron) sound.playIceDron(true);
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('DRON! (STEALTH 3.5s)', true, 900);
        }
        if (callbacks && callbacks.onIceStealth) {
          callbacks.onIceStealth(this, true, this.getCenterPosition());
        }
      }
    } else if (isWind) {
      this.isBarrierActive = false;
      if (this.windBuffTimer > 0) {
        this.windBuffTimer = Math.max(0, this.windBuffTimer - dt);
        this._windStreamTimer -= dt;
        const moveSpd = this.velocity.length();
        if (this._windStreamTimer <= 0 && moveSpd > 4.0 && vfx && vfx.spawnWindWisp) {
          this._windStreamTimer = 0.065;
          const backFlow = this.velocity.clone().normalize().negate();
          const wCols = getThemeColors(this.theme);
          vfx.spawnWindWisp(this.getCenterPosition(), backFlow, Math.random() < 0.5 ? 0xd1fae5 : wCols.mid, {
            length: 1.45 + Math.min(1.0, moveSpd * 0.04),
            width: 0.13,
            speed: 5.0,
            life: 0.17,
            jitter: 0.85,
            opacity: 0.56,
          });
        }
        if (this.windBuffTimer <= 0) {
          this.barrierCooldown = CONFIG.WIND_BUFF_COOLDOWN;
        }
      }
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.windBuffTimer <= 0 && this.energy >= CONFIG.WIND_BUFF_COST) {
        this.energy = Math.max(0, this.energy - CONFIG.WIND_BUFF_COST);
        this.windBuffTimer = CONFIG.WIND_BUFF_DURATION;
        const wCols = getThemeColors(this.theme);
        sound.playWindBuff();
        vfx.spawnShockRing(this.getCenterPosition(), new THREE.Vector3(0, 1, 0), 0x6ee7b7, 0.35, 3.2, 0.26);
        if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(this.getCenterPosition(), new THREE.Vector3(0, 1, 0), wCols.mid, 10, 1.35);
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('WIND BOOST! (SPD & ATK UP)', true);
        }
        if (callbacks && callbacks.onWindBuff) {
          callbacks.onWindBuff(this, this.getCenterPosition());
        }
      }
    } else if (isForest) {
      this.isBarrierActive = false;
      if (this.forestBuffTimer > 0) {
        this.forestBuffTimer = Math.max(0, this.forestBuffTimer - dt);
        if (this.forestBuffTimer <= 0) {
          this.barrierCooldown = CONFIG.FOREST_BUFF_COOLDOWN;
        }
      }
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.forestBuffTimer <= 0 && this.energy >= CONFIG.FOREST_BUFF_COST) {
        this.energy = Math.max(0, this.energy - CONFIG.FOREST_BUFF_COST);
        this.forestBuffTimer = CONFIG.FOREST_BUFF_DURATION;
        const fCols = getThemeColors(this.theme);
        sound.playForestBuff();
        vfx.spawnShockRing(this.getCenterPosition(), new THREE.Vector3(0, 1, 0), fCols.mid, 0.35, 2.8, 0.28);
        vfx.spawnSparks(this.getCenterPosition(), fCols.spark, 14, 7, 0.11, 2);
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('TRIPLE SHOT ACTIVE! (2.0s)', true);
        }
        if (callbacks && callbacks.onForestBuff) {
          callbacks.onForestBuff(this, this.getCenterPosition());
        }
      }
    } else if (!isEarth) {
      let barrierJustActivated = false;
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && !this.isBarrierActive) {
        this.isBarrierActive = true;
        this.barrierHoldTimer = 0;
        this.isCharging = false;
        this.chargeRatio = 0;
        barrierJustActivated = true;
      }
      if (this.isBarrierActive) {
        const attackCancel =
          !barrierJustActivated &&
          Boolean(cmd.firePressed || cmd.chargePressed || cmd.skill1Pressed);
        if (attackCancel) {
          this.isBarrierActive = false;
          this.barrierHoldTimer = 0;
          this.barrierCooldown = CONFIG.BARRIER_COOLDOWN;
        } else {
          this.barrierHoldTimer += dt;
          if (this.barrierHoldTimer >= CONFIG.BARRIER_HOLD_MAX) {
            this.isBarrierActive = false;
            this.barrierHoldTimer = 0;
            this.barrierCooldown = CONFIG.BARRIER_COOLDOWN;
          }
        }
      }
    } else {
      this.isBarrierActive = false;
      // 岩属性 Q：岩壁隆起（地上なら即発動、空中ならキャンセル不可急降下へ）
      if (cmd.barrierPressed && this.barrierCooldown <= 0 && this.rockRushEndlag <= 0 && this.energy >= CONFIG.EARTH_WALL_COST) {
        if (this.onGround) {
          this._executeEarthWall(physics, allFighters, earthConstructs, vfx, sound, callbacks);
        } else {
          this._startSlamDive('wall', sound);
          this._updateCameraAux(dt, this.getRightVector(), cmd);
          return;
        }
      }
      // 岩属性 E：地割れ岩棘（地上なら即発動、空中ならキャンセル不可急降下へ）
      if (cmd.skill1Pressed && this.homingCooldown <= 0 && this.rockRushEndlag <= 0 && this.energy >= CONFIG.EARTH_QUAKE_COST) {
        if (this.onGround) {
          this._executeEarthQuake(earthConstructs, vfx, sound, callbacks);
        } else {
          this._startSlamDive('quake', sound);
          this._updateCameraAux(dt, this.getRightVector(), cmd);
          return;
        }
      }
    }

    // --- 2. 移動＆360度エアダッシュ＆滞空詠唱 ---
    const forward = this.getForwardHorizontal();
    const right = this.getRightVector();
    const lookDir = this.getLookDirection();
    const wishDir = new THREE.Vector3()
      .addScaledVector(forward, cmd.moveForward)
      .addScaledVector(right, cmd.moveRight);
    if (wishDir.lengthSq() > 0.001) wishDir.normalize();

    // SHIFT：360度ハイブリッド・エアダッシュ（3スタック制・短距離高キレ）
    if (cmd.dashPressed && !this.isBeastMode && this.fireRecoveryTimer <= 0 && this.airDashCharges >= 1.0 && this.dashCooldown <= 0) {
      this.airDashCharges -= 1.0;
      this.dashCooldown = CONFIG.AIR_DASH_COOLDOWN;
      this.dashTimer = CONFIG.AIR_DASH_DURATION;
      this.isSliding = false;
      this.isWallRunning = false;

      if (cmd.moveRight !== 0 || cmd.moveForward < 0) {
        this.dashDir.copy(wishDir);
        if (!this.onGround) {
          this.dashDir.y = 0.14;
          this.dashDir.normalize();
        }
      } else {
        this.dashDir.copy(lookDir);
      }

      this.dashSpeedMult = this.paralyzeTimer > 0 ? CONFIG.LIGHTNING_PARALYZE_DASH_MULT : 1.0;
      this.velocity.copy(this.dashDir).multiplyScalar(CONFIG.AIR_DASH_SPEED * this.dashSpeedMult);
      this.onGround = false;

      sound.playAirDash();
      const dashCols = getThemeColors(this.theme);
      vfx.spawnShockRing(
        this.getCenterPosition(),
        this.dashDir,
        dashCols.mid,
        0.25,
        1.9,
        0.2
      );
      vfx.spawnSparks(this.getCenterPosition(), dashCols.spark, 10, 7, 0.1, 4);
      if (callbacks && callbacks.onDash) {
        callbacks.onDash(this, this.getCenterPosition(), this.dashDir);
      }
    }

    // スライディング（C / Ctrl）
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.onGround && cmd.slide) {
      if (!this.isSliding && horizSpeed >= CONFIG.SLIDE_MIN_SPEED) {
        this.isSliding = true;
        const slideDir = horizSpeed > 1 ? new THREE.Vector3(this.velocity.x, 0, this.velocity.z).normalize() : forward;
        const boost = Math.max(horizSpeed + 4.0, CONFIG.SLIDE_BOOST_SPEED);
        this.velocity.x = slideDir.x * boost;
        this.velocity.z = slideDir.z * boost;
        sound.playAirDash();
        vfx.spawnSparks(this.position.clone().add(new THREE.Vector3(0, 0.15, 0)), 0xe2e8f0, 8, 5, 0.1);
      }
    } else {
      this.isSliding = false;
    }

    // 滞空詠唱＆氷フック長押しエイムホバー：空中かつ2.0秒上限内なら浮遊（既存ホバーゲージ共有）
    const wantsHover =
      !this.onGround &&
      !this.isWallRunning &&
      this.dashTimer <= 0 &&
      !this.isHookReeling &&
      !this.isBeastMode && (this.isCharging || this.isHookAiming || this.isLightningAiming || this.isLightningGuarding || (this.isBlastAiming && this.boltCooldown <= 0) || (this.isBlastAccelAiming && this.beamCooldown <= 0) || (this.isBlastScatterAiming && this.homingCooldown <= 0) || (this.beastBirdFiring && this.beastSnakeTimer <= 0)) &&
      this.hoverTimer < CONFIG.HOVER_MAX_TIME;

    this.isHovering = wantsHover;
    if (this.isHovering) {
      this.hoverTimer = Math.min(CONFIG.HOVER_MAX_TIME, this.hoverTimer + dt);
      if (this.hoverTimer >= CONFIG.HOVER_MAX_TIME) {
        this.isHovering = false;
      }
    }

    // 速度更新
    const paralyzeMoveMult = this.paralyzeTimer > 0 ? CONFIG.LIGHTNING_PARALYZE_MOVE_MULT : 1.0;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      const dSpd = CONFIG.AIR_DASH_SPEED * (this.dashSpeedMult || 1.0);
      if (this.dashTimer <= 0) {
        this.dashTimer = 0;
        this.velocity.copy(this.dashDir).multiplyScalar(dSpd * CONFIG.AIR_DASH_END_DAMP);
      } else {
        this.velocity.copy(this.dashDir).multiplyScalar(dSpd);
      }
    } else if (this.isWallRunning && this.wallNormal) {
      const windMoveMult = (this.windBuffTimer > 0 ? CONFIG.WIND_BUFF_MOVE_MULT : 1.0) * paralyzeMoveMult;
      const wallTangent = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), this.wallNormal).normalize();
      if (wallTangent.dot(forward) < 0) wallTangent.negate();
      const targetSpeed = this.paralyzeTimer > 0
        ? Math.min(Math.max(horizSpeed, CONFIG.WALL_RUN_SPEED * windMoveMult), CONFIG.WALL_RUN_SPEED * windMoveMult)
        : Math.max(horizSpeed, CONFIG.WALL_RUN_SPEED * windMoveMult);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wallTangent.x * targetSpeed, 10 * dt);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wallTangent.z * targetSpeed, 10 * dt);
      this.velocity.y = Math.max(this.velocity.y - CONFIG.WALL_RUN_GRAVITY * dt, -1.2);

      this.stepSoundTimer -= dt;
      if (this.stepSoundTimer <= 0) {
        this.stepSoundTimer = 0.17;
        if (this.isLocalPlayer) sound.playStep();
        vfx.spawnSparks(this.getCenterPosition().addScaledVector(this.wallNormal, -0.35), 0xfde68a, 2, 3, 0.08);
      }
    } else if (this.isHovering) {
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishDir.x * 5.2, 6.5 * dt);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishDir.z * 5.2, 6.5 * dt);
      this.velocity.y = Math.max(CONFIG.HOVER_MAX_FALL_SPEED, this.velocity.y - CONFIG.HOVER_GRAVITY * dt);
      if (this.velocity.y > 1.8) {
        this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, 0.2, 8 * dt);
      }
    } else if (this.isSliding) {
      const friction = Math.max(0, 1 - CONFIG.SLIDE_FRICTION * dt);
      this.velocity.x *= friction;
      this.velocity.z *= friction;
      this.velocity.x += wishDir.x * 5.0 * dt;
      this.velocity.z += wishDir.z * 5.0 * dt;
      if (Math.hypot(this.velocity.x, this.velocity.z) < 3.6) {
        this.isSliding = false;
      }
    } else if (this.onGround) {
      const windMoveMult = (this.windBuffTimer > 0 ? CONFIG.WIND_BUFF_MOVE_MULT : 1.0) * paralyzeMoveMult;
      const fireRecMult = this.fireRecoveryTimer > 0 ? 0.22 : 1.0;
      const speedMult = (this.isBarrierActive ? 0.65 : 1.0) * windMoveMult * fireRecMult;
      const targetVx = wishDir.x * CONFIG.GROUND_SPEED * speedMult;
      const targetVz = wishDir.z * CONFIG.GROUND_SPEED * speedMult;
      const accel = wishDir.lengthSq() > 0 ? CONFIG.GROUND_ACCEL * windMoveMult : CONFIG.GROUND_FRICTION * 4.2;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, Math.min(1, accel * 0.18 * dt));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, Math.min(1, accel * 0.18 * dt));
    } else {
      const windMoveMult = (this.windBuffTimer > 0 ? CONFIG.WIND_BUFF_MOVE_MULT : 1.0) * paralyzeMoveMult;
      const fireRecAirMult = this.fireRecoveryTimer > 0 ? 0.25 : 1.0;
      const maxAirSpd = CONFIG.MAX_NORMAL_AIR_SPEED * windMoveMult;
      if (horizSpeed > maxAirSpd) {
        const drag = Math.max(0, 1 - CONFIG.AIR_DRAG * dt);
        this.velocity.x *= drag;
        this.velocity.z *= drag;
      }
      if (wishDir.lengthSq() > 0) {
        const curProj = this.velocity.x * wishDir.x + this.velocity.z * wishDir.z;
        if (curProj < maxAirSpd) {
          const addSpeed = Math.min(CONFIG.AIR_ACCEL * windMoveMult * fireRecAirMult * dt, maxAirSpd - curProj);
          this.velocity.x += wishDir.x * addSpeed;
          this.velocity.z += wishDir.z * addSpeed;
        }
      }
    }

    // SPACE 優先順位：⓪氷フック牽引中の慣性ジャンプ離脱 → ①地上ジャンプ → ②壁キック → ③二段ジャンプ
    if (cmd.jumpPressed && this.isHookReeling && iceConstructs) {
      iceConstructs.cancelHook(this, 'jump', callbacks);
      if (this.isLocalPlayer) sound.playDoubleJump();
      const feetPos = this.position.clone().add(new THREE.Vector3(0, 0.2, 0));
      vfx.spawnShockRing(feetPos, new THREE.Vector3(0, 1, 0), 0xbae6fd, 0.28, 2.2, 0.22);
    } else if (cmd.jumpPressed && this.fireRecoveryTimer <= 0) {
      if (this.onGround) {
        this.velocity.y = CONFIG.JUMP_FORCE;
        this.onGround = false;
        if (this.isSliding) {
          this.velocity.x *= CONFIG.SLIDE_JUMP_BOOST;
          this.velocity.z *= CONFIG.SLIDE_JUMP_BOOST;
          this.isSliding = false;
        }
        if (this.isLocalPlayer) sound.playWallKick();
      } else {
        let kickNormal = this.wallNormal;
        let kickGroupId = this.wallGroupId;
        if (!kickNormal) {
          const liveProbe = physics.detectNearbyWall(
            this.position,
            CONFIG.FIGHTER_RADIUS + CONFIG.WALL_DETECT_MARGIN,
            this.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT
          );
          if (liveProbe) {
            kickNormal = liveProbe.normal;
            kickGroupId = liveProbe.wallGroupId;
          }
        }

        const canWallKick = kickNormal !== null && this._canUseWallGroup(kickGroupId);

        if (canWallKick) {
          const isNewWall = kickGroupId !== this.activeWallGroup;
          if (isNewWall) {
            // 別の壁へ飛び移った瞬間：3.0秒タイマー＆連続カウント＆空中リソースを即座に全リセット！
            this.activeWallGroup = kickGroupId;
            this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
            this.sameWallKickCount = 0;
            this.hoverTimer = 0;
            this.doubleJumpAvailable = true;
            this.iceAirSlashFloatCount = 0;
          }

          // 案①：初回（別壁飛び移り含む）はフル上昇力、同一壁での連続キック2回目以降は上昇力を減衰させて横飛び移りを促す
          const upForce =
            this.sameWallKickCount === 0
              ? CONFIG.WALL_KICK_UP
              : Math.max(
                  CONFIG.WALL_KICK_SAME_WALL_MIN_UP,
                  CONFIG.WALL_KICK_UP * Math.pow(CONFIG.WALL_KICK_SAME_WALL_UP_DECAY, this.sameWallKickCount)
                );

          this.sameWallKickCount += 1;
          this.isWallRunning = false;
          this.isHovering = false;

          this.velocity.x =
            kickNormal.x * CONFIG.WALL_KICK_NORMAL_PUSH +
            forward.x * CONFIG.WALL_KICK_FORWARD_BOOST;
          this.velocity.z =
            kickNormal.z * CONFIG.WALL_KICK_NORMAL_PUSH +
            forward.z * CONFIG.WALL_KICK_FORWARD_BOOST;
          this.velocity.y = upForce;

          sound.playWallKick();
          const kickPoint = this.getCenterPosition().addScaledVector(kickNormal, -0.45);
          vfx.spawnShockRing(kickPoint, kickNormal, 0xfef08a, 0.28, 2.0, 0.24);
          vfx.spawnSparks(kickPoint, 0xfffbeb, 12, 9, 0.11);
          // 壁キック時は中央テキストを表示せず、SEと衝撃リングのみで手触りを伝える
        } else if (this.doubleJumpAvailable && !this.isBeastMode) {
          // ③二段ジャンプ発動（壁がない空中、または壁の3秒制限切れ時の緊急離脱）
          this.doubleJumpAvailable = false;
          this.isWallRunning = false;
          this.isHovering = false;
          this.velocity.y = CONFIG.DOUBLE_JUMP_FORCE;

          if (wishDir.lengthSq() > 0.01) {
            const targetH = Math.max(Math.hypot(this.velocity.x, this.velocity.z), CONFIG.GROUND_SPEED * 0.92);
            this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishDir.x * targetH, 0.65);
            this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishDir.z * targetH, 0.65);
          }

          sound.playDoubleJump();
          const feetPos = this.position.clone().add(new THREE.Vector3(0, 0.15, 0));
          vfx.spawnShockRing(feetPos, new THREE.Vector3(0, 1, 0), 0x7dd3fc, 0.25, 1.9, 0.22);
          vfx.spawnSparks(feetPos, 0xe0f2fe, 9, 6, 0.09, 6);
          // 二段ジャンプ時も中央テキストを表示せず、SEと足元リングのみで手触りを伝える
        }
      }
    }

    // 非対称重力（氷鎖フック牽引中は除外、空中斬撃浮遊中は超低重力でコンボを綺麗に繋ぐ）
    if (!this.isWallRunning && !this.isHovering && this.dashTimer <= 0 && !this.isHookReeling) {
      const grav = this.velocity.y > 0 ? CONFIG.GRAVITY_UP : CONFIG.GRAVITY_DOWN;
      const airSlashMult = this.iceAirSlashFloatTimer > 0 ? 0.14 : 1.0;
      this.velocity.y -= grav * airSlashMult * dt;
    }

    const wasOnGround = this.onGround;
    const preLandVelY = this.velocity.y;
    const colliderHeight = this.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT;

    const effRadius = this.isBeastMode ? CONFIG.FIGHTER_RADIUS * 1.24 : CONFIG.FIGHTER_RADIUS;
    let effHeight = colliderHeight;
    if (this.isBeastMode && !this.isSliding) {
      // 狭いトンネル・天井でのスタックを防ぐため、地形衝突コライダーは安全サイズを維持
      const desiredH = CONFIG.STAND_HEIGHT * 1.22;
      const headProbe = physics.raycast(
        new THREE.Vector3(this.position.x, this.position.y + CONFIG.STAND_HEIGHT * 0.8, this.position.z),
        new THREE.Vector3(0, 1, 0),
        desiredH - CONFIG.STAND_HEIGHT * 0.8 + 0.15
      );
      effHeight = headProbe ? CONFIG.STAND_HEIGHT : desiredH;

      // 一人称の巨人視点(最大3.85m)：低い天井の下だけめり込み防止で自然に高さを調整
      const eyeProbe = physics.raycast(
        new THREE.Vector3(this.position.x, this.position.y + 1.2, this.position.z),
        new THREE.Vector3(0, 1, 0),
        CONFIG.BEAST_ULT_EYE_OFFSET - 1.2 + 0.35
      );
      if (eyeProbe) {
        this._beastSafeEyeOffset = THREE.MathUtils.clamp(eyeProbe.point.y - this.position.y - 0.35, CONFIG.EYE_OFFSET_STAND, CONFIG.BEAST_ULT_EYE_OFFSET);
      } else {
        this._beastSafeEyeOffset = CONFIG.BEAST_ULT_EYE_OFFSET;
      }
    }

    const col = physics.moveAndSlide(
      this.position,
      this.velocity,
      effRadius,
      effHeight,
      dt,
      {
        isWallRunning: this.isWallRunning,
        preferredWallNormal: this.isWallRunning ? this.wallNormal : null,
        preferredWallGroupId: this.isWallRunning ? this.wallGroupId : null,
      }
    );

    this.onGround = col.onGround;
    if (!wasOnGround && this.onGround && preLandVelY < -4.5) {
      const impact = THREE.MathUtils.clamp((-preLandVelY - 4.5) / 14.0, 0.15, 1.0);
      this.landingDipOffset = -(this.isBeastMode ? 0.36 : 0.22) * impact;
      if (this.isLocalPlayer) sound.playLand(impact);
      if (this.isBeastMode && vfx && vfx.spawnHeavyDust) {
        vfx.spawnHeavyDust(this.position, 1.32 + impact * 0.55);
        if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.15 * impact);
      } else if (impact > 0.35) {
        vfx.spawnSparks(this.position.clone().add(new THREE.Vector3(0, 0.1, 0)), 0xe2e8f0, 6, 4, 0.08);
      }
    }

    // 提案B：超巨大ゴリラの歩行リズム連動の重量土煙＆地響き感
    if (this.isBeastMode && this.onGround && !this.isSliding) {
      const gHorizSpd = Math.hypot(this.velocity.x, this.velocity.z);
      if (gHorizSpd > 2.4) {
        this.beastStepDustTimer -= dt;
        if (this.beastStepDustTimer <= 0) {
          this.beastStepDustTimer = THREE.MathUtils.clamp(0.46 - gHorizSpd * 0.012, 0.26, 0.44);
          if (vfx && vfx.spawnHeavyDust) vfx.spawnHeavyDust(this.position, 0.96);
          if (this.isLocalPlayer && sound && sound.playLand) sound.playLand(0.24);
          if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.055);
        }
      }
    }

    if (this.isBeastLeaping) {
      this.beastLeapElapsed += dt;
      if (this.onGround && this.beastLeapElapsed >= 0.12) {
        // ビーストE：着地地点に広範囲衝撃波を炸裂！
        this.isBeastLeaping = false;
        this.beastLeapElapsed = 0;
        this.landingDipOffset = -0.34;
        const slamPos = this.position.clone().add(new THREE.Vector3(0, 0.28, 0));
        const cols = getThemeColors(this.theme);
        if (sound && sound.playGorillaLeapSlam) sound.playGorillaLeapSlam();
        if (vfx && vfx.spawnBeastSeismicWave) vfx.spawnBeastSeismicWave(slamPos, CONFIG.BEAST_ULT_LEAP_RADIUS, cols.mid);
        if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.46);

        if (stage && stage.damageBlocksInRadius) {
          stage.damageBlocksInRadius(slamPos, CONFIG.BEAST_ULT_LEAP_RADIUS * 0.78, CONFIG.BEAST_ULT_LEAP_WALL_DAMAGE, vfx, null, physics, this, {
            isBeam: true,
            carveRadius: 2.8,
            seed: Math.floor(Math.random() * 999999) + 1,
            isRemote: false,
            callbacks,
          });
        }
        if (earthConstructs && earthConstructs.earthWalls) {
          for (let wi = earthConstructs.earthWalls.length - 1; wi >= 0; wi--) {
            const ew = earthConstructs.earthWalls[wi];
            if (!ew || ew.destroyed || !ew.collider) continue;
            if (ew.basePos.distanceTo(slamPos) <= CONFIG.BEAST_ULT_LEAP_RADIUS + 1.5) {
              const pd = new THREE.Vector3().subVectors(ew.basePos, slamPos).setY(0.35).normalize();
              earthConstructs.damageEarthWall(ew, true, slamPos, pd, physics, vfx, null, { isRemote: false, callbacks });
            }
          }
        }
        if (allFighters && allFighters.length > 0) {
          for (let fi = 0; fi < allFighters.length; fi++) {
            const target = allFighters[fi];
            if (!target || target === this || target.hp <= 0) continue;
            if (this.team && this.team !== 'solo' && target.team === this.team) continue;
            const tc = target.getCenterPosition();
            const diff = new THREE.Vector3().subVectors(tc, slamPos);
            const dist = diff.length();
            if (dist <= CONFIG.BEAST_ULT_LEAP_RADIUS + (target.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0)) {
              const frac = THREE.MathUtils.clamp(dist / CONFIG.BEAST_ULT_LEAP_RADIUS, 0, 1);
              const dmg = Math.max(10, Math.round(CONFIG.BEAST_ULT_LEAP_DAMAGE * (1 - frac * 0.35)));
              const push = dist > 0.05 ? diff.divideScalar(dist).multiplyScalar(CONFIG.BEAST_ULT_LEAP_KNOCKBACK) : new THREE.Vector3(0, 8, 0);
              push.y = Math.max(push.y, 10.5);
              target.receiveMagicDamage(this, dmg, push, tc, vfx, sound, callbacks, true);
            }
          }
        }
        if (beastConstructs) {
          beastConstructs.damageSummonsInRadius(slamPos, CONFIG.BEAST_ULT_LEAP_RADIUS, CONFIG.BEAST_ULT_LEAP_DAMAGE + 8, this, vfx, sound, callbacks);
        }
        if (callbacks && callbacks.onBeastLeapSlam) {
          callbacks.onBeastLeapSlam(this, slamPos);
        }
      }
    }

    if (this.onGround) {
      this.isWallRunning = false;
      this.isHovering = false;
      this.hoverTimer = 0;
      this.doubleJumpAvailable = true;
      this.iceAirSlashFloatCount = 0;
      this.wallNormal = null;
      this.wallId = -1;
      this.wallGroupId = null;
      this.activeWallGroup = null;
      this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
      this.sameWallKickCount = 0;
    } else {
      this.wallNormal = col.wallNormal;
      this.wallId = col.wallId;
      this.wallGroupId = col.wallGroupId;

      const nowSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const canRunThisWall = this._canUseWallGroup(this.wallGroupId);
      // 正面衝突角度ガード：壁に対してほぼ真正面から突っ込む角度（法線逆向き約38°以内）では壁走りを強制維持しない
      const facingDotWall = this.wallNormal ? forward.dot(this.wallNormal) : 0;
      const notHeadOnWall = facingDotWall > -0.78;
      const wantsWallRun =
        this.wallNormal !== null &&
        cmd.moveForward > 0.1 &&
        nowSpeed >= CONFIG.WALL_RUN_MIN_SPEED &&
        notHeadOnWall &&
        canRunThisWall &&
        this.dashTimer <= 0 &&
        !this.isHovering;

      if (wantsWallRun) {
        // 別の壁へ壁走りで飛び移った瞬間に3.0秒タイマー・連続カウント・空中リソースを即リセット！
        if (this.wallGroupId !== this.activeWallGroup) {
          this.activeWallGroup = this.wallGroupId;
          this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
          this.sameWallKickCount = 0;
          this.hoverTimer = 0;
          this.doubleJumpAvailable = true;
          this.iceAirSlashFloatCount = 0;
        }
        if (!this.isWallRunning) {
          this.isWallRunning = true;
          if (this.velocity.y < 2.2) this.velocity.y = 2.2;
        }
      } else {
        this.isWallRunning = false;
      }
    }

    if (this.position.y < CONFIG.UPDRAFT_TRIGGER_Y && this.updraftCooldown <= 0) {
      this._triggerUpdraftRecovery(stage, vfx, sound, callbacks);
    }

    const maxBound = (stage && typeof stage.maxBound === 'number') ? stage.maxBound : 80.0;
    if (Math.abs(this.position.x) > maxBound) {
      this.position.x = Math.sign(this.position.x) * maxBound;
      this.velocity.x *= -0.3;
    }
    if (Math.abs(this.position.z) > maxBound) {
      this.position.z = Math.sign(this.position.z) * maxBound;
      this.velocity.z *= -0.3;
    }

    this._updateCameraAux(dt, right, cmd);

    // --- 3. 魔法アクション更新 ---
    this._updateMagicCombat(cmd, dt, physics, stage, opponent, allFighters, projectiles, earthConstructs, windConstructs, iceConstructs, lightningConstructs, darkConstructs, blastConstructs, beastConstructs, vfx, sound, callbacks);
  }

  _triggerUpdraftRecovery(stage, vfx, sound, callbacks) {
    this.updraftCooldown = CONFIG.UPDRAFT_COOLDOWN;
    this.position.y = CONFIG.UPDRAFT_TRIGGER_Y + 0.4;

    const updraftDmg = this.invincible ? 0 : CONFIG.UPDRAFT_DAMAGE;
    this.hp = Math.max(0, this.hp - updraftDmg);
    this.velocity.y = CONFIG.UPDRAFT_LAUNCH_VY;

    const recoveryTarget = stage && stage.getNearestRecoveryPoint
      ? stage.getNearestRecoveryPoint(this.position)
      : new THREE.Vector3(0, 7.0, 0);
    const toSafe = new THREE.Vector3(
      recoveryTarget.x - this.position.x,
      0,
      recoveryTarget.z - this.position.z
    );
    if (toSafe.lengthSq() > 0.1) {
      toSafe.normalize();
      this.velocity.x = toSafe.x * 15.0;
      this.velocity.z = toSafe.z * 15.0;
    }

    this.airDashCharges = Math.min(CONFIG.AIR_DASH_MAX_CHARGES, this.airDashCharges + 1.0);
    this.hoverTimer = 0;
    this.doubleJumpAvailable = true;
    this.activeWallGroup = null;
    this.wallTimeRemaining = CONFIG.WALL_INTERACT_MAX_TIME;
    this.sameWallKickCount = 0;
    this.onGround = false;

    sound.playUpdraft();
    vfx.spawnUpdraftBurst(this.position.clone());
    if (callbacks && callbacks.onUpdraft) callbacks.onUpdraft(this, updraftDmg);
  }

  _updateCameraAux(dt, right, cmd) {
    const targetEye = this.isBeastMode ? (this._beastSafeEyeOffset || CONFIG.BEAST_ULT_EYE_OFFSET) : (this.isSliding ? CONFIG.EYE_OFFSET_SLIDE : CONFIG.EYE_OFFSET_STAND);
    this.currentEyeHeight = THREE.MathUtils.lerp(this.currentEyeHeight, targetEye, 16 * dt);

    let targetRoll = 0;
    if (this.isWallRunning && this.wallNormal) {
      // 提案B：壁面切替時のロール暴れ防止（法線を滑らかに追従＋0付近の急反転チャタリングを抑止）
      if (!this._hasWallRollNormal) {
        this._wallRollNormal.copy(this.wallNormal);
        this._hasWallRollNormal = true;
      } else {
        this._wallRollNormal.lerp(this.wallNormal, Math.min(1, 12.0 * dt));
        if (this._wallRollNormal.lengthSq() > 1e-4) this._wallRollNormal.normalize();
      }
      const sideFactor = THREE.MathUtils.clamp(this._wallRollNormal.dot(right) * 2.4, -1, 1);
      targetRoll = -sideFactor * CONFIG.WALL_RUN_CAMERA_TILT;
    } else {
      this._hasWallRollNormal = false;
      if (this.isSliding) {
        targetRoll = -cmd.moveRight * 0.08;
      }
    }
    // 臨界減衰ダンパー＆最大角速度制限で角通過・壁乗移り時のガクつきを完全吸収
    const omega = 13.5;
    const rollDiff = targetRoll - this.cameraRoll;
    this.cameraRollVel += (rollDiff * omega * omega - this.cameraRollVel * 2.0 * omega) * dt;
    const maxRollSpeed = 2.6;
    this.cameraRollVel = THREE.MathUtils.clamp(this.cameraRollVel, -maxRollSpeed, maxRollSpeed);
    this.cameraRoll += this.cameraRollVel * dt;

    const moveHorizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const shouldBob =
      (this.onGround || this.isWallRunning) &&
      !this.isSliding &&
      !this.isCharging &&
      !this.isSlamDiving &&
      !this.isRockRushing &&
      this.dashTimer <= 0 &&
      moveHorizSpeed > 2.2;

    const targetBobWeight = shouldBob
      ? THREE.MathUtils.clamp((moveHorizSpeed - 2.0) / (CONFIG.GROUND_SPEED - 2.0), 0.15, 1.0)
      : 0;
    this.runBobWeight = THREE.MathUtils.lerp(this.runBobWeight, targetBobWeight, Math.min(1, 10 * dt));

    if (this.runBobWeight > 0.005) {
      const freqScale = this.isWallRunning ? 1.25 : THREE.MathUtils.clamp(moveHorizSpeed / CONFIG.GROUND_SPEED, 0.7, 1.25);
      this.runBobPhase += dt * CONFIG.RUN_BOB_FREQ * freqScale;
      this.cameraBobX = Math.cos(this.runBobPhase) * CONFIG.RUN_BOB_AMP_X * this.runBobWeight;
      this.cameraBobY = Math.sin(this.runBobPhase * 2.0) * CONFIG.RUN_BOB_AMP_Y * this.runBobWeight;
      this.cameraBobRoll = Math.sin(this.runBobPhase) * CONFIG.RUN_BOB_AMP_ROLL * this.runBobWeight;
    } else {
      this.cameraBobX = 0;
      this.cameraBobY = 0;
      this.cameraBobRoll = 0;
    }
  }

  _startSlamDive(skillKind, sound) {
    this.isSlamDiving = true;
    this.pendingSlamSkill = skillKind;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.isHovering = false;
    this.isWallRunning = false;
    this.isSliding = false;
    this.dashTimer = 0;
    this.velocity.set(0, -CONFIG.EARTH_SLAM_SPEED, 0);
    if (sound) sound.playSlamDive();
  }

  _executeEarthWall(physics, allFighters, earthConstructs, vfx, sound, callbacks, fromSlam = false) {
    if (!earthConstructs) return;
    this.energy = Math.max(0, this.energy - CONFIG.EARTH_WALL_COST);
    this.barrierCooldown = CONFIG.EARTH_WALL_COOLDOWN;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.groundSlamAnimTimer = 0.24;

    // 地上発動の重量感：一瞬の縦沈み込み＆瞬間踏み込み減速（操作ロック・硬直は入れない）
    this.landingDipOffset = Math.min(this.landingDipOffset, fromSlam ? -0.32 : -0.20);
    if (!fromSlam) {
      this.velocity.x *= 0.45;
      this.velocity.z *= 0.45;
    }

    const fwd = this.getForwardHorizontal();
    earthConstructs.spawnEarthWall(this, this.position.clone(), fwd, physics, allFighters, vfx, sound, callbacks);
    if (sound && !fromSlam) sound.playHeavyImpact(0.76);
    if (this.fpRig && this.fpRig.triggerGroundSlamRecoil) {
      this.fpRig.triggerGroundSlamRecoil(fromSlam ? 1.15 : 0.95);
    }
    if (callbacks && callbacks.onEarthGroundCast) {
      callbacks.onEarthGroundCast(this, 'wall', fromSlam);
    }
  }

  _executeEarthQuake(earthConstructs, vfx, sound, callbacks, fromSlam = false) {
    if (!earthConstructs) return;
    this.energy = Math.max(0, this.energy - CONFIG.EARTH_QUAKE_COST);
    this.homingCooldown = CONFIG.EARTH_QUAKE_COOLDOWN;
    this.homingFiredSeq += 1;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.groundSlamAnimTimer = 0.26;

    // 地上発動の重量感：強めの縦沈み込み＆瞬間踏み込み減速
    this.landingDipOffset = Math.min(this.landingDipOffset, fromSlam ? -0.34 : -0.26);
    if (!fromSlam) {
      this.velocity.x *= 0.45;
      this.velocity.z *= 0.45;
    }

    const fwd = this.getForwardHorizontal();
    earthConstructs.spawnQuakeFissure(this, this.position.clone(), fwd, vfx, sound, callbacks);
    if (sound && !fromSlam) sound.playHeavyImpact(0.92);
    if (this.fpRig && this.fpRig.triggerGroundSlamRecoil) {
      this.fpRig.triggerGroundSlamRecoil(fromSlam ? 1.25 : 1.12);
    }
    if (callbacks && callbacks.onEarthGroundCast) {
      callbacks.onEarthGroundCast(this, 'quake', fromSlam);
    }
  }

  _stepRockRush(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks) {
    const step = Math.min(this.rockRushRemainingDist, CONFIG.EARTH_RUSH_SPEED * dt);
    const prevCenter = this.getCenterPosition();
    const cols = getThemeColors(this.theme);

    this.velocity.copy(this.rockRushDir).multiplyScalar(CONFIG.EARTH_RUSH_SPEED);
    const col = physics.moveAndSlide(this.position, this.velocity, CONFIG.FIGHTER_RADIUS, CONFIG.STAND_HEIGHT, dt);
    this.onGround = col.onGround;
    this.rockRushRemainingDist -= step;

    const curCenter = this.getCenterPosition();
    let hitSomething = false;

    const list = Array.isArray(allFighters) ? allFighters : [];
    for (let i = 0; i < list.length; i++) {
      const target = list[i];
      if (!this._isHostileTarget(target) || this.rockRushHitIds.has(target.id)) continue;
      const tCenter = target.getCenterPosition();
      const segVec = new THREE.Vector3().subVectors(curCenter, prevCenter);
      const lenSq = segVec.lengthSq();
      let closest = curCenter;
      if (lenSq > 1e-6) {
        const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(tCenter, prevCenter).dot(segVec) / lenSq, 0, 1);
        closest = prevCenter.clone().addScaledVector(segVec, t);
      }
      if (closest.distanceTo(tCenter) <= 1.75) {
        this.rockRushHitIds.add(target.id);
        const dmg = Math.round(
          THREE.MathUtils.lerp(CONFIG.EARTH_RUSH_MIN_DAMAGE, CONFIG.EARTH_RUSH_MAX_DAMAGE, this.rockRushRatio)
        );
        const push = this.rockRushDir.clone().multiplyScalar(16.0 + this.rockRushRatio * 10.0);
        push.y = Math.max(push.y, 7.5 + this.rockRushRatio * 4.0);
        target.receiveMagicDamage(this, dmg, push, tCenter, vfx, sound, callbacks, true, { skipOnlineHitEmit: true });
        if (callbacks && callbacks.onRockRushHit) {
          callbacks.onRockRushHit(this, target, dmg, push, tCenter);
        }

        vfx.spawnShockRing(tCenter, this.rockRushDir.clone().negate(), cols.mid, 0.45, 4.2, 0.32);
        vfx.spawnSparks(tCenter, cols.spark, 24, 15, 0.15);
        vfx.spawnPersistentDebris(tCenter, new THREE.Vector3(1.5, 1.5, 1.5), 0x5c554e, this.rockRushDir, 8);
        sound.playHeavyImpact(1.0);
        hitSomething = true;
        break;
      }
    }

    if (!hitSomething && physics) {
      const wallHit = physics.raycast(curCenter, this.rockRushDir, 1.15);
      if (wallHit) {
        const block = wallHit.collider.blockRef;
        if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
          earthConstructs.damageEarthWall(block, true, wallHit.point, this.rockRushDir, physics, vfx, sound, {
            isRemote: false,
            callbacks,
          });
        } else if (block && !block.destroyed && stage) {
          stage.damageBlock(block, CONFIG.EARTH_RUSH_WALL_DAMAGE, wallHit.point, this.rockRushDir, vfx, sound, physics, this, {
            isBeam: true,
            radius: 2.1 + this.rockRushRatio * 1.0,
            seed: this.rockRushSeed,
            isRemote: false,
            callbacks,
          });
        }
        vfx.spawnShockRing(wallHit.point, wallHit.normal, cols.mid, 0.4, 3.6, 0.28);
        sound.playHeavyImpact(0.85);
        hitSomething = true;
      }
    }

    if (hitSomething || this.rockRushRemainingDist <= 0) {
      this.isRockRushing = false;
      this.rockRushRemainingDist = 0;
      this.velocity.multiplyScalar(0.22);
      if (this.velocity.y > 4.0) this.velocity.y = 4.0;
      this.rockRushEndlag = hitSomething ? 0.08 : CONFIG.EARTH_RUSH_ENDLAG;
      if (this.fpRig) this.fpRig.triggerRightRecoil();
    }
  }

  _isHostileTarget(target) {
    if (!target || target === this || target.hp <= 0) return false;
    if (this.team && this.team !== 'solo' && target.team === this.team) return false;
    return true;
  }

  _pickBestTarget(lookDir, opponent, allFighters) {
    const candidates = Array.isArray(allFighters) && allFighters.length > 0 ? allFighters : (opponent ? [opponent] : []);
    const eye = this.getEyePosition();
    let best = null;
    let bestScore = -Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const f = candidates[i];
      if (!this._isHostileTarget(f) || f.isStealthed) continue;
      const toF = new THREE.Vector3().subVectors(f.getCenterPosition(), eye);
      const dist = Math.max(0.5, toF.length());
      const dot = lookDir.dot(toF.divideScalar(dist));
      const score = dot * 3.0 - dist * 0.015;
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  _pickRockRushTarget(lookDir, opponent, allFighters, maxDist) {
    const candidates = Array.isArray(allFighters) && allFighters.length > 0 ? allFighters : (opponent ? [opponent] : []);
    const eye = this.getEyePosition();
    let best = null;
    let bestScore = -Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const f = candidates[i];
      if (!this._isHostileTarget(f) || f.isStealthed) continue;
      const toF = new THREE.Vector3().subVectors(f.getCenterPosition(), eye);
      const dist = toF.length();
      if (dist < 0.8 || dist > maxDist) continue;
      const dot = lookDir.dot(toF.divideScalar(dist));
      if (dot < CONFIG.EARTH_RUSH_LOCK_COS) continue;
      const score = dot * 4.0 - dist * 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  /**
   * 炎属性RMB：爆炎突撃蹴りの毎フレーム進行（v40：重力落下・斜め着地即停止・衝突自傷・重い後隙）
   */
  _stepFireRush(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks) {
    const prevCenter = this.getCenterPosition();

    // 重力ドロップ適用（放物線軌道で落下し、遠距離の雑な水平当てを難しくする）
    this.fireRushVel.y -= CONFIG.FIRE_RUSH_GRAVITY * dt;
    this.fireRushElapsed += dt;
    const rushSpeed = this.fireRushVel.length();
    const rushDir = rushSpeed > 0.01 ? this.fireRushVel.clone().divideScalar(rushSpeed) : this.fireRushDir.clone();
    this.fireRushDir.copy(rushDir);

    const step = Math.min(this.fireRushRemainingDist, rushSpeed * dt);
    this.velocity.copy(this.fireRushVel);
    const col = physics.moveAndSlide(this.position, this.velocity, CONFIG.FIGHTER_RADIUS, CONFIG.STAND_HEIGHT, dt);
    this.onGround = col.onGround;
    this.fireRushRemainingDist -= step;

    const curCenter = this.getCenterPosition();
    this._fireTrailTimer -= dt;
    if (this._fireTrailTimer <= 0 && vfx && vfx.spawnFireVoxelTrail) {
      this._fireTrailTimer = 0.025;
      vfx.spawnFireVoxelTrail(curCenter.clone().add(new THREE.Vector3(0, -0.35, 0)), 4);
    }



    let hitEnemy = false;
    let hitFloor = false;
    let hitWall = false;

    // 1. 敵直撃判定
    const list = Array.isArray(allFighters) ? allFighters : [];
    for (let i = 0; i < list.length; i++) {
      const target = list[i];
      if (!this._isHostileTarget(target) || this.fireRushHitIds.has(target.id)) continue;
      const tCenter = target.getCenterPosition();
      const segVec = new THREE.Vector3().subVectors(curCenter, prevCenter);
      const lenSq = segVec.lengthSq();
      let closest = curCenter;
      if (lenSq > 1e-6) {
        const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(tCenter, prevCenter).dot(segVec) / lenSq, 0, 1);
        closest = prevCenter.clone().addScaledVector(segVec, t);
      }
      if (closest.distanceTo(tCenter) <= 1.85) {
        this.fireRushHitIds.add(target.id);
        const empowered = Boolean(this.fireRushEmpowered);
        const minDmg = empowered ? CONFIG.FIRE_RUSH_BUFF_MIN_DAMAGE : CONFIG.FIRE_RUSH_MIN_DAMAGE;
        const maxDmg = empowered ? CONFIG.FIRE_RUSH_BUFF_MAX_DAMAGE : CONFIG.FIRE_RUSH_MAX_DAMAGE;
        const dmg = Math.round(THREE.MathUtils.lerp(minDmg, maxDmg, this.fireRushRatio));
        const kbMag = THREE.MathUtils.lerp(CONFIG.FIRE_RUSH_KNOCKBACK_MIN, CONFIG.FIRE_RUSH_KNOCKBACK_MAX, this.fireRushRatio);
        const push = rushDir.clone().multiplyScalar(kbMag);
        push.y = Math.max(push.y, 7.2 + this.fireRushRatio * 3.8);
        target.receiveMagicDamage(this, dmg, push, tCenter, vfx, sound, callbacks, true);

        // 提案A：強化RMB命中時は通常より一段大きな白熱爆炎バースト＆衝撃波リングで手応えを強調！
        if (vfx && vfx.spawnFireVoxelBurst) {
          vfx.spawnFireVoxelBurst(tCenter, rushDir.clone().negate(), empowered ? 1.58 : 1.15);
        }
        if (empowered) {
          if (vfx) {
            vfx.spawnShockRing(tCenter, rushDir.clone().negate(), 0xfffbeb, 0.35, 4.6, 0.32);
            vfx.spawnSparks(tCenter, 0xfffbeb, 14, 15, 0.14, 4);
          }
          if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
            callbacks.onCallout(`EMPOWERED KICK! (${dmg})`, true, 900);
          }
          if (callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.28);
        }
        if (sound && sound.playHeavyImpact) sound.playHeavyImpact(empowered ? 1.0 : 0.95);
        hitEnemy = true;
        break;
      }
    }

    // 2. 斜め着地時の滑り完全廃止：発進0.08秒以降に地面へ接触した瞬間にその場でピタッと停止＋爆炎＋自傷6！
    if (!hitEnemy && col.onGround && this.fireRushElapsed >= 0.08 && this.fireRushVel.y <= 0.5) {
      hitFloor = true;
      const footPos = this.position.clone().add(new THREE.Vector3(0, 0.15, 0));
      if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(footPos, new THREE.Vector3(0, 1, 0), 1.05);
      if (sound && sound.playHeavyImpact) sound.playHeavyImpact(0.82);
      if (callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.22);
    }

    // 3. 壁激突判定（破壊可能壁へ大ダメージ＋自傷6）
    if (!hitEnemy && !hitFloor && physics) {
      const wallHit = physics.raycast(curCenter, rushDir, 1.25);
      if (wallHit) {
        const block = wallHit.collider.blockRef;
        if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
          earthConstructs.damageEarthWall(block, true, wallHit.point, rushDir, physics, vfx, sound, {
            isRemote: false,
            callbacks,
          });
        } else if (block && !block.destroyed && stage) {
          stage.damageBlock(block, CONFIG.FIRE_RUSH_WALL_DAMAGE, wallHit.point, rushDir, vfx, sound, physics, this, {
            isBeam: true,
            radius: 1.9 + this.fireRushRatio * 0.9,
            seed: this.fireRushSeed,
            isRemote: false,
            callbacks,
          });
        }
        if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(wallHit.point, wallHit.normal, 0.95);
        if (sound && sound.playHeavyImpact) sound.playHeavyImpact(0.85);
        if (callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.18);
        hitWall = true;
      }
    }

    // 4. 終了＆重い後隙（敵命中: 0.26s / 空振り・壁・床激突: 0.52s）
    if (hitEnemy || hitFloor || hitWall || this.fireRushRemainingDist <= 0) {
      this.isFireRushing = false;
      this.fireRushEmpowered = false;
      this.fireRushRemainingDist = 0;
      const recoveryDur = hitEnemy ? CONFIG.FIRE_RUSH_ENDLAG_HIT : CONFIG.FIRE_RUSH_ENDLAG_MISS;
      this.fireRushEndlag = recoveryDur;
      this.fireRecoveryTimer = Math.max(this.fireRecoveryTimer, recoveryDur);

      if (hitFloor) {
        // 斜め着地時は滑りをゼロにして地面へドスンと突き刺さって停止！
        this.velocity.set(0, 0, 0);
      } else if (hitWall) {
        this.velocity.set(0, Math.min(0, this.velocity.y * 0.2), 0);
      } else if (hitEnemy) {
        this.velocity.multiplyScalar(0.28);
        this.velocity.y = Math.max(this.velocity.y, 4.0);
      } else {
        // 空中終端（無衝突）：自傷0・慣性減衰＋重い後隙
        this.velocity.multiplyScalar(0.26);
      }
    }
  }

  /**
   * 炎属性E：紅蓮彗星飛行（スーパーマン飛行）の毎フレーム進行
   * - 重い旋回慣性で向いている方向へ自動高速前進（制御の難しさとジェット感）
   * - 破壊可能な建物＆岩壁は止まらずにすべて貫通爆砕（提案B：微シェイク＆爆砕音）
   * - 不壊の外周壁・地面へ接触した場合は壁沿いに滑って飛び続ける
   * - 敵直撃で48ダメ＆特大ノックバックを与え、自分も18ダメ自傷（最低HP 1 で踏みとどまる）して飛行終了
   */
  _stepFireFlight(dt, physics, stage, allFighters, earthConstructs, vfx, sound, callbacks) {
    this.fireFlightTimer -= dt;
    const prevCenter = this.getCenterPosition();

    // 重い旋回慣性：マウス視線方向へゆっくり追従（急旋回できず大回りする操作感）
    const desiredDir = this.getLookDirection();
    const turnAlpha = Math.min(1, CONFIG.FIRE_FLIGHT_TURN_RATE * dt);
    this.fireFlightDir.lerp(desiredDir, turnAlpha);
    if (this.fireFlightDir.lengthSq() < 1e-4) {
      this.fireFlightDir.copy(desiredDir);
    } else {
      this.fireFlightDir.normalize();
    }

    // 1. 先読みレイキャストで前方の「破壊可能な建物・岩壁」を止まらずに貫通爆砕！
    if (physics) {
      const lookAhead = Math.max(2.6, CONFIG.FIRE_FLIGHT_SPEED * dt * 1.45);
      const hits = physics.raycastAll ? physics.raycastAll(prevCenter, this.fireFlightDir, lookAhead) : [];
      let piercedAny = false;
      for (let hi = 0; hi < hits.length; hi++) {
        const h = hits[hi];
        const block = h.collider && h.collider.blockRef;
        if (!block) break; // 不壊地形に到達したら先読み終了（下の moveAndSlide で壁沿いに滑走）
        if (block.destroyed) continue;
        if (block.isEarthWall && earthConstructs) {
          earthConstructs.damageEarthWall(block, true, h.point, this.fireFlightDir, physics, vfx, sound, {
            isRemote: false,
            callbacks,
          });
          piercedAny = true;
        } else if (stage) {
          stage.damageBlock(block, CONFIG.FIRE_FLIGHT_WALL_DAMAGE, h.point, this.fireFlightDir, vfx, sound, physics, this, {
            isBeam: true,
            radius: 2.35,
            seed: (this.fireFlightSeed++ * 31) >>> 0,
            isRemote: false,
            callbacks,
          });
          piercedAny = true;
        }
        if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(h.point, h.normal, 0.9);
      }
      if (piercedAny) {
        // 提案B：建物貫通時の極小シェイク＆爆砕衝撃音
        if (sound && sound.playHeavyImpact) sound.playHeavyImpact(0.75);
        if (callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.18);
        // 提案A：貫通直後に生成された瓦礫を前方斜め外へ豪快に弾き飛ばす
        if (vfx && vfx.scatterChunksFromFireFlight) {
          vfx.scatterChunksFromFireFlight(this, prevCenter, this.fireFlightDir, physics, 4.2);
        }
      }
    }

    // 2. 高速移動＆不壊壁・地面への滑走追従（壁沿いに滑って飛び続ける！）
    const prevPos = this.position.clone();
    this.velocity.copy(this.fireFlightDir).multiplyScalar(CONFIG.FIRE_FLIGHT_SPEED);
    const col = physics.moveAndSlide(this.position, this.velocity, CONFIG.FIGHTER_RADIUS, CONFIG.STAND_HEIGHT, dt);
    this.onGround = col.onGround;

    // 不壊壁・床で押し出されて進路が曲がった場合、実移動方向へ fireFlightDir を滑らかに沿わせる
    const actualMove = new THREE.Vector3().subVectors(this.position, prevPos);
    const actualDist = actualMove.length();
    if (actualDist > 0.05) {
      actualMove.divideScalar(actualDist);
      if (actualMove.dot(this.fireFlightDir) < 0.92) {
        this.fireFlightDir.lerp(actualMove, Math.min(1, 14 * dt)).normalize();
      }
    }

    // 3. 提案A：全身＆足元からの5色ボクセル炎ジェットトレイル＋進路上の瓦礫を左右へ弾き飛ばし
    const curCenter = this.getCenterPosition();
    if (vfx && vfx.scatterChunksFromFireFlight) {
      vfx.scatterChunksFromFireFlight(this, curCenter, this.fireFlightDir, physics, 3.2);
    }
    this._fireTrailTimer -= dt;
    if (this._fireTrailTimer <= 0 && vfx && vfx.spawnFireVoxelTrail) {
      this._fireTrailTimer = 0.020;
      const tailPos = curCenter.clone().addScaledVector(this.fireFlightDir, -0.85);
      vfx.spawnFireVoxelTrail(tailPos, 5);
    }

    // 4. 敵直撃判定：48ダメ＋特大爆発ノックバック＋自分18ダメ（最低HP 1 で踏みとどまる）で飛行終了
    let hitEnemy = false;
    const list = Array.isArray(allFighters) ? allFighters : [];
    for (let i = 0; i < list.length; i++) {
      const target = list[i];
      if (!this._isHostileTarget(target) || this.fireFlightHitIds.has(target.id)) continue;
      const tCenter = target.getCenterPosition();
      const segVec = new THREE.Vector3().subVectors(curCenter, prevCenter);
      const lenSq = segVec.lengthSq();
      let closest = curCenter;
      if (lenSq > 1e-6) {
        const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(tCenter, prevCenter).dot(segVec) / lenSq, 0, 1);
        closest = prevCenter.clone().addScaledVector(segVec, t);
      }
      if (closest.distanceTo(tCenter) <= 2.05) {
        this.fireFlightHitIds.add(target.id);
        const push = this.fireFlightDir.clone().multiplyScalar(CONFIG.FIRE_FLIGHT_KNOCKBACK);
        push.y = Math.max(push.y, 10.5);
        target.receiveMagicDamage(this, CONFIG.FIRE_FLIGHT_DAMAGE, push, tCenter, vfx, sound, callbacks, true);

        // 自傷ダメージ（18ダメ）：ただし自爆KOせず最低 HP 1 で必ず踏みとどまる！
        if (!this.invincible && this.hp > 1) {
          const selfDmg = Math.min(this.hp - 1, CONFIG.FIRE_FLIGHT_SELF_DAMAGE);
          this.hp = Math.max(1, this.hp - selfDmg);
          if (callbacks && callbacks.onDamage && selfDmg > 0) {
            callbacks.onDamage(this, this, selfDmg, true);
          }
          if (this.isLocalPlayer && callbacks && callbacks.onCallout && selfDmg > 0) {
            callbacks.onCallout(`METEOR IMPACT! (RECOIL -${selfDmg})`, true, 1100);
          }
        }

        if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(tCenter, this.fireFlightDir.clone().negate(), 1.65);
        if (sound && sound.playHeavyImpact) sound.playHeavyImpact(1.0);
        if (callbacks && callbacks.onGroundThud) callbacks.onGroundThud(0.35);
        hitEnemy = true;
        break;
      }
    }

    if (hitEnemy || this.fireFlightTimer <= 0) {
      this.isFireFlying = false;
      this.fireFlightTimer = 0;
      // 飛行終了直後に頭上から落ちてくる崩落瓦礫で自傷しないよう0.35秒の猶予を付与
      this.fireFlightDebrisImmuneTimer = 0.35;
      this.velocity.multiplyScalar(hitEnemy ? 0.25 : 0.45);
      if (hitEnemy) {
        // 直撃時の反動で少し後ろ上へ跳ね返る
        this.velocity.addScaledVector(this.fireFlightDir, -9.0);
        this.velocity.y = Math.max(this.velocity.y, 6.5);
      }
    }
  }

  _updateMagicCombat(cmd, dt, physics, stage, opponent, allFighters, projectiles, earthConstructs, windConstructs, iceConstructs, lightningConstructs, darkConstructs, blastConstructs, beastConstructs, vfx, sound, callbacks) {
    const dir = this.getLookDirection();
    const right = this.getRightVector();
    const bestTarget = this._pickBestTarget(dir, opponent, allFighters);

    // =========================================================================
    // 炎属性（FIRE）v39：
    // - LMB：烈火二連蹴り（遅いが超高火力・1段目右下→左上22ダメ / 2段目足裏押し出し26ダメ＋強ノックバック・空中浮遊あり）
    // - RMB：爆炎突撃蹴り（標準チャージ・チャージ中浮遊あり・12〜22m突撃・22〜38ダメ・強ノックバック＆壁破壊）
    // - E  ：紅蓮彗星飛行（2.6sスーパーマン自動飛行・建物貫通・不壊壁滑走・直撃48ダメ＆自傷18ダメHP1残存・CD13s）
    // =========================================================================
    if (this.elementId === 'beast') {
      // =====================================================================
      // A. ビーストモード（巨大ゴリラ変身中）：LMB交互ぶん殴り / RMB右手90%ガード(浮遊なし) / E飛びかかり衝撃波
      // =====================================================================
      if (this.isBeastMode) {
        this.beastBirdFiring = false;
        this.isBeastSummonCharging = false;
        this.beastSummonHoldTimer = 0;
        this.beastSummonChargeRatio = 0;

        // ドラミング直後は0.22sだけ演出余韻、以降は即行動可能
        if (this.beastDrummingTimer > 0.22) {
          this.isBeastGuarding = false;
          return;
        }

        // RMB長押し：右手で前方からの攻撃を90%カットガード（浮遊なし）
        this.isBeastGuarding = Boolean(cmd.chargeHeld || cmd.chargePressed) && !this.isBeastLeaping;
        if (this.isBeastGuarding) {
          return;
        }

        // Eキー：大跳躍飛びかかり＆着地衝撃波（短CT 3.8s・ビースト中のメイン移動＆回避手段）
        if (cmd.skill1Pressed && this.homingCooldown <= 0 && !this.isBeastLeaping) {
          this.homingCooldown = CONFIG.BEAST_ULT_LEAP_COOLDOWN;
          this.isBeastLeaping = true;
          this.beastLeapElapsed = 0;
          this.onGround = false;
          this.isSliding = false;
          this.isWallRunning = false;

          const leapDir = dir.clone();
          leapDir.y = Math.max(0.18, leapDir.y * 0.72 + 0.24);
          leapDir.normalize();
          this.velocity.x = leapDir.x * CONFIG.BEAST_ULT_LEAP_SPEED;
          this.velocity.z = leapDir.z * CONFIG.BEAST_ULT_LEAP_SPEED;
          this.velocity.y = Math.max(CONFIG.BEAST_ULT_LEAP_UP, leapDir.y * CONFIG.BEAST_ULT_LEAP_SPEED + 4.5);

          if (sound && sound.playGorillaPunch) sound.playGorillaPunch();
          if (vfx) {
            vfx.spawnShockRing(this.position.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Vector3(0, 1, 0), getThemeColors(this.theme).mid, 0.5, 4.5, 0.28, 0.8);
          }
          if (callbacks && callbacks.onBeastLeapStart) {
            callbacks.onBeastLeapStart(this, this.position.clone());
          }
        }

        // LMB：両腕を交互に横へ大きく振り抜く「剛腕薙ぎ払い」（前方160°超ワイド判定＋提案A横吹き飛ばし＋提案B風切り音）
        if ((cmd.firePressed || cmd.fireHeld) && this.boltCooldown <= 0) {
          this.boltCooldown = CONFIG.BEAST_ULT_PUNCH_INTERVAL;
          const handSide = (this.beastPunchStep % 2 === 0) ? 'left' : 'right';
          this.beastPunchStep += 1;
          this.beastPunchSeq += 1;
          this.boltFiredSeq += 1;

          if (this.fpRig && this.fpRig.triggerBeastPunch) {
            this.fpRig.triggerBeastPunch(handSide);
          }
          // 提案B：巨腕が空気を裂く重低音風切りスウィープSE
          if (sound && sound.playGorillaSwipe) sound.playGorillaSwipe();
          else if (sound && sound.playGorillaPunch) sound.playGorillaPunch();

          const swipeOrigin = this.getCenterPosition();
          const fwdH = this.getForwardHorizontal();
          const rightH = new THREE.Vector3().crossVectors(fwdH, new THREE.Vector3(0, 1, 0)).normalize();
          const cols = getThemeColors(this.theme);
          const reach = CONFIG.BEAST_ULT_PUNCH_REACH;

          if (vfx && vfx.spawnBeastSwipeArc) {
            vfx.spawnBeastSwipeArc(swipeOrigin, dir, handSide, cols.mid, reach);
          }

          // 提案A：振り方向連動の横吹き飛ばしベクトル（左腕振り→右斜め前へ／右腕振り→左斜め前へ豪快に弾き飛ばす！）
          const sideSign = handSide === 'left' ? 1 : -1;
          const swipePushDir = new THREE.Vector3()
            .addScaledVector(rightH, sideSign * 0.78)
            .addScaledVector(fwdH, 0.62)
            .normalize();

          // 胴体中心起点の水平160°扇状＋上下の厚み判定（足元の小柄な敵もジャンプ中の敵も漏れなく薙ぎ払う！）
          const aimYShift = THREE.MathUtils.clamp(dir.y * 2.1, -1.5, 1.5);
          const sweepMidY = swipeOrigin.y + aimYShift;
          const arcCos = CONFIG.BEAST_ULT_PUNCH_ARC_COS ?? 0.1736;

          let hitAny = false;
          if (allFighters && allFighters.length > 0) {
            for (let fi = 0; fi < allFighters.length; fi++) {
              const target = allFighters[fi];
              if (!target || target === this || target.hp <= 0) continue;
              if (this.team && this.team !== 'solo' && target.team === this.team) continue;
              const tc = target.getCenterPosition();
              const dx = tc.x - swipeOrigin.x;
              const dz = tc.z - swipeOrigin.z;
              const hDist = Math.hypot(dx, dz);
              const maxR = reach + (target.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0);
              const dy = Math.abs(tc.y - sweepMidY);
              const hDot = hDist > 0.001 ? ((dx * fwdH.x + dz * fwdH.z) / hDist) : 1.0;

              if (hDist <= maxR && dy <= 2.85 && (hDist < 2.2 || hDot >= arcCos)) {
                const push = swipePushDir.clone().multiplyScalar(CONFIG.BEAST_ULT_PUNCH_KNOCKBACK);
                push.y = 7.4;
                target.receiveMagicDamage(this, CONFIG.BEAST_ULT_PUNCH_DAMAGE, push, tc, vfx, sound, callbacks, true);
                hitAny = true;
              }
            }
          }

          // 敵召喚獣も横広の薙ぎ払いで一掃！
          if (beastConstructs) {
            const sumCenter = swipeOrigin.clone().addScaledVector(fwdH, reach * 0.45);
            beastConstructs.damageSummonsInRadius(sumCenter, reach * 0.72, CONFIG.BEAST_ULT_PUNCH_DAMAGE + 6, this, vfx, sound, callbacks);
          }

          // 破壊可能壁・柱への3方向扇状レイキャスト（左-42°・中央0°・右+42°でまとめてなぎ倒す！）
          if (physics) {
            const hitBlocks = new Set();
            const fanAngles = [-0.73, 0, 0.73];
            for (let ai = 0; ai < fanAngles.length; ai++) {
              const ang = fanAngles[ai];
              const rayDir = new THREE.Vector3()
                .addScaledVector(fwdH, Math.cos(ang))
                .addScaledVector(rightH, Math.sin(ang));
              rayDir.y = THREE.MathUtils.clamp(dir.y * 0.65, -0.45, 0.45);
              rayDir.normalize();

              const wh = physics.raycast(swipeOrigin, rayDir, reach);
              if (wh && wh.collider.blockRef && !hitBlocks.has(wh.collider.blockRef)) {
                const blk = wh.collider.blockRef;
                hitBlocks.add(blk);
                if (blk.isEarthWall && !blk.destroyed && earthConstructs) {
                  earthConstructs.damageEarthWall(blk, true, wh.point, rayDir, physics, vfx, sound, { isRemote: false, callbacks });
                } else if (!blk.destroyed && stage) {
                  stage.damageBlock(blk, CONFIG.BEAST_ULT_PUNCH_WALL_DAMAGE, wh.point, rayDir, vfx, sound, physics, this, {
                    isBeam: true,
                    radius: 2.2,
                    seed: Math.floor(Math.random() * 999999) + 1 + ai * 31,
                    isRemote: false,
                    callbacks,
                  });
                }
                hitAny = true;
              }
            }
          }

          if (hitAny) {
            if (sound && sound.playGorillaSwipeHit) sound.playGorillaSwipeHit();
            if (this.isLocalPlayer && callbacks && callbacks.onGroundThud) {
              callbacks.onGroundThud(0.28);
            }
          }
          if (callbacks && callbacks.onBeastPunch) {
            callbacks.onBeastPunch(this, swipeOrigin, dir, handSide);
          }
        }
        return;
      }

      // =====================================================================
      // B. 通常野獣モード：LMB群鳥召喚 / RMB大蛇の鞭(振り中LMB不可) / E短押し双狼・長押し巨熊
      // =====================================================================
      this.isBeastGuarding = false;
      this.isBeastLeaping = false;

      // 1. RMB：大蛇の鞭（チャージ不要・振り長め・振り中LMB不可）
      if ((cmd.chargePressed || (cmd.chargeHeld && this.beamCooldown <= 0)) && this.beamCooldown <= 0 && this.beastSnakeTimer <= 0 && this.energy >= CONFIG.BEAST_SNAKE_COST && beastConstructs) {
        this.energy = Math.max(0, this.energy - CONFIG.BEAST_SNAKE_COST);
        this.beamCooldown = CONFIG.BEAST_SNAKE_COOLDOWN;
        this.beastSnakeTimer = CONFIG.BEAST_SNAKE_DURATION;
        this.beastBirdFiring = false;

        const whip = beastConstructs.spawnSnakeWhip(this, dir, vfx, sound, callbacks, { isRemote: false });
        if (sound && sound.playSnakeWhip) sound.playSnakeWhip();
        if (this.fpRig) this.fpRig.triggerRightRecoil();
        if (callbacks && callbacks.onBeastSnakeWhip && whip) {
          callbacks.onBeastSnakeWhip(this, whip.id, dir);
        }
      }

      // 2. LMB：群鳥召喚（長押し連射＆長押し中浮遊あり・左右交互出現・ヘビ振り中は不可）
      const wantsBirds = Boolean(cmd.fireHeld || cmd.firePressed) && this.beastSnakeTimer <= 0;
      this.beastBirdFiring = wantsBirds && this.energy >= CONFIG.BEAST_BIRD_COST;
      if (wantsBirds && this.boltCooldown <= 0 && this.energy >= CONFIG.BEAST_BIRD_COST && beastConstructs) {
        this.energy = Math.max(0, this.energy - CONFIG.BEAST_BIRD_COST);
        this.boltCooldown = CONFIG.BEAST_BIRD_INTERVAL;
        this.boltFiredSeq += 1;

        this.beastBirdSide = -this.beastBirdSide; // 左右交互に出現
        const spIdx = this.beastBirdSpeciesIdx % 3;
        this.beastBirdSpeciesIdx = (this.beastBirdSpeciesIdx + 1) % 3;

        const origin = this.getEyePosition()
          .addScaledVector(dir, 1.15)
          .addScaledVector(right, this.beastBirdSide * 0.58)
          .add(new THREE.Vector3(0, 0.08, 0));

        const bird = beastConstructs.spawnBird(this, origin, dir, vfx, sound, callbacks, {
          speciesIdx: spIdx,
          isRemote: false,
        });
        if (sound && sound.playBirdSummon) sound.playBirdSummon(spIdx);
        if (this.fpRig) this.fpRig.triggerLeftRecoil();
        if (callbacks && callbacks.onBeastBirdFire && bird) {
          callbacks.onBeastBirdFire(this, bird.id, origin, dir, spIdx);
        }
      }

      // 3. Eキー：動物召喚（短押し<0.75sで双狼×2・CT11s ／ 長押し>=0.75sで巨熊×1・CT18s）
      const isAiSummon = cmd.skill1Pressed && cmd.skill1Released === undefined;
      if (isAiSummon) {
        const wantBear = Boolean(cmd.aiWantBear) && this.energy >= CONFIG.BEAST_BEAR_COST;
        const canSummonAi = this.homingCooldown <= 0 && this.energy >= (wantBear ? CONFIG.BEAST_BEAR_COST : CONFIG.BEAST_WOLF_COST) && Boolean(beastConstructs);
        if (canSummonAi) {
          const kind = wantBear ? 'bear' : 'wolf';
          this.energy = Math.max(0, this.energy - (wantBear ? CONFIG.BEAST_BEAR_COST : CONFIG.BEAST_WOLF_COST));
          this.homingCooldown = wantBear ? CONFIG.BEAST_BEAR_COOLDOWN : CONFIG.BEAST_WOLF_COOLDOWN;
          this.homingFiredSeq += 1;
          const list = beastConstructs.spawnSummonSet(this, kind, this.position, dir, physics, vfx, sound, callbacks, { isRemote: false });
          if (wantBear && sound && sound.playBearRoar) sound.playBearRoar(false);
          else if (sound && sound.playWolfBark) sound.playWolfBark();
          if (callbacks && callbacks.onBeastSummon && list.length > 0) {
            callbacks.onBeastSummon(this, kind, this.position, dir, list.map((x) => x.id));
          }
        }
      } else if (cmd.skill1Released !== undefined) {
        if (!cmd.skill1Held && !cmd.skill1Pressed) {
          this._beastSummonLockedUntilRelease = false;
        }
        const canStartSummon = this.homingCooldown <= 0 && this.energy >= CONFIG.BEAST_WOLF_COST && Boolean(beastConstructs);
        if (!canStartSummon && !this.isBeastSummonCharging) {
          if (cmd.skill1Pressed || cmd.skill1Held) this._beastSummonLockedUntilRelease = true;
        } else {
          if (cmd.skill1Pressed && !this._beastSummonLockedUntilRelease && !this.isBeastSummonCharging && canStartSummon) {
            this.isBeastSummonCharging = true;
            this.beastSummonHoldTimer = 0;
            this.beastSummonChargeRatio = 0;
            this._beastSummonBearReadyNotified = false;
          }
          if (this.isBeastSummonCharging && cmd.skill1Held) {
            this.beastSummonHoldTimer += dt;
            this.beastSummonChargeRatio = THREE.MathUtils.clamp(this.beastSummonHoldTimer / CONFIG.BEAST_SUMMON_HOLD_TIME, 0, 1);
            if (this.beastSummonHoldTimer >= CONFIG.BEAST_SUMMON_HOLD_TIME && !this._beastSummonBearReadyNotified) {
              this._beastSummonBearReadyNotified = true;
              if (this.isLocalPlayer && sound && sound.playChargeReady) sound.playChargeReady();
              if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
                callbacks.onCallout('BEAR SUMMON READY!', true, 750);
              }
            }
          }
          if (cmd.skill1Released || (!cmd.skill1Held && this.isBeastSummonCharging)) {
            if (this.isBeastSummonCharging && beastConstructs) {
              const wantsBear = this.beastSummonHoldTimer >= CONFIG.BEAST_SUMMON_HOLD_TIME && this.energy >= CONFIG.BEAST_BEAR_COST;
              const kind = wantsBear ? 'bear' : 'wolf';
              const cost = wantsBear ? CONFIG.BEAST_BEAR_COST : CONFIG.BEAST_WOLF_COST;
              if (this.energy >= cost) {
                this.energy = Math.max(0, this.energy - cost);
                this.homingCooldown = wantsBear ? CONFIG.BEAST_BEAR_COOLDOWN : CONFIG.BEAST_WOLF_COOLDOWN;
                this.homingFiredSeq += 1;
                const list = beastConstructs.spawnSummonSet(this, kind, this.position, dir, physics, vfx, sound, callbacks, { isRemote: false });
                if (wantsBear && sound && sound.playBearRoar) sound.playBearRoar(false);
                else if (sound && sound.playWolfBark) sound.playWolfBark();
                if (this.fpRig) this.fpRig.triggerLeftRecoil();
                if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
                  callbacks.onCallout(wantsBear ? 'SUMMON: GIANT BEAR!' : 'SUMMON: TWIN WOLVES!', true, 900);
                }
                if (callbacks && callbacks.onBeastSummon && list.length > 0) {
                  callbacks.onBeastSummon(this, kind, this.position, dir, list.map((x) => x.id));
                }
              }
            }
            this.isBeastSummonCharging = false;
            this.beastSummonHoldTimer = 0;
            this.beastSummonChargeRatio = 0;
            this._beastSummonBearReadyNotified = false;
            this._beastSummonLockedUntilRelease = false;
          }
        }
      }
      return;
    }

    if (this.elementId === 'blast') {

      // 1. LMB（左手）：時限爆裂弾（CT中・EN不足中の狙い＆浮遊を完全禁止・RMB狙い中とは排他）
      const canThrowBomb = this.boltCooldown <= 0 && this.energy >= CONFIG.BLAST_BOMB_COST && Boolean(blastConstructs);
      const isAiLmb = cmd.firePressed && cmd.fireReleased === undefined;
      let fireBombNow = false;
      if (isAiLmb && canThrowBomb) {
        fireBombNow = true;
      } else if (cmd.fireReleased !== undefined) {
        if (!cmd.fireHeld && !cmd.firePressed) {
          this._blastAimLockedUntilRelease = false;
        }
        if (!canThrowBomb) {
          this.isBlastAiming = false;
          if (cmd.firePressed || cmd.fireHeld) {
            this._blastAimLockedUntilRelease = true;
          }
        } else {
          if (cmd.firePressed && !this._blastAimLockedUntilRelease && !this.isBlastAiming && !this.isBlastAccelAiming) {
            this.isBlastAiming = true;
          }
          if (cmd.fireReleased) {
            if (this.isBlastAiming) fireBombNow = true;
            this.isBlastAiming = false;
            this._blastAimLockedUntilRelease = false;
          } else if (!cmd.fireHeld) {
            this.isBlastAiming = false;
          }
        }
      }
      if (fireBombNow) {
        this.isBlastAiming = false;
        this.energy = Math.max(0, this.energy - CONFIG.BLAST_BOMB_COST);
        this.boltCooldown = CONFIG.BLAST_BOMB_COOLDOWN;
        this.boltFiredSeq += 1;
        this.blastCastHand = 'left';
        this.blastCastFlashTimer = 0.38;
        const origin = this.getEyePosition()
          .addScaledVector(dir, 1.05)
          .add(new THREE.Vector3(0, -0.04, 0));
        const bomb = blastConstructs.spawnStickyBomb(this, origin, dir, vfx, sound, callbacks, { isScatter: false });
        if (sound && sound.playBlastThrow) sound.playBlastThrow(false);
        if (this.fpRig) {
          this.fpRig.triggerLeftRecoil();
          if (this.fpRig.triggerBlastCastFlash) this.fpRig.triggerBlastCastFlash(1.0, 'left');
        }
        if (callbacks && callbacks.onBlastBombFire && bomb) {
          callbacks.onBlastBombFire(this, bomb.id, origin, dir, false);
        }
      }

      // 2. RMB（右手）：加速爆裂弾（LMBと同様に長押しホバー狙い→離して発射／短押し即射対応・CT中狙い禁止）
      const canFireAccel = this.beamCooldown <= 0 && this.energy >= CONFIG.BLAST_ACCEL_COST && Boolean(blastConstructs);
      const isAiRmb = cmd.chargePressed && cmd.chargeReleased === undefined;
      let fireAccelNow = false;
      if (isAiRmb && canFireAccel) {
        fireAccelNow = true;
      } else if (cmd.chargeReleased !== undefined) {
        if (!cmd.chargeHeld && !cmd.chargePressed) {
          this._blastAccelLockedUntilRelease = false;
        }
        if (!canFireAccel) {
          this.isBlastAccelAiming = false;
          if (cmd.chargePressed || cmd.chargeHeld) {
            this._blastAccelLockedUntilRelease = true;
          }
        } else {
          if (cmd.chargePressed && !this._blastAccelLockedUntilRelease && !this.isBlastAccelAiming && !this.isBlastAiming && !this.isBlastScatterAiming) {
            this.isBlastAccelAiming = true;
          }
          if (cmd.chargeReleased) {
            if (this.isBlastAccelAiming) fireAccelNow = true;
            this.isBlastAccelAiming = false;
            this._blastAccelLockedUntilRelease = false;
          } else if (!cmd.chargeHeld) {
            this.isBlastAccelAiming = false;
          }
        }
      }
      if (fireAccelNow) {
        this.isBlastAccelAiming = false;
        this.energy = Math.max(0, this.energy - CONFIG.BLAST_ACCEL_COST);
        this.beamCooldown = CONFIG.BLAST_ACCEL_COOLDOWN;
        this.blastCastHand = 'right';
        this.blastCastFlashTimer = 0.42;
        const origin = this.getEyePosition()
          .addScaledVector(dir, 1.08)
          .add(new THREE.Vector3(0, -0.04, 0));
        const orb = blastConstructs.spawnAccelOrb(this, origin, dir, vfx, sound, callbacks, {});
        if (sound && sound.playBlastAccelFire) sound.playBlastAccelFire();
        if (this.fpRig) {
          this.fpRig.triggerRightRecoil();
          if (this.fpRig.triggerBlastCastFlash) this.fpRig.triggerBlastCastFlash(1.25, 'right');
        }
        if (callbacks && callbacks.onBlastAccelFire && orb) {
          callbacks.onBlastAccelFire(this, orb.id, origin, dir);
        }
      }

      // 3. Eキー（左手・案2）：前方5方向拡散・重力落下時限爆弾（CT中の狙い＆浮遊禁止・RMB狙い中とは排他）
      const canScatter = this.homingCooldown <= 0 && this.energy >= CONFIG.BLAST_SCATTER_COST && Boolean(blastConstructs);
      const isAiE = cmd.skill1Pressed && cmd.skill1Released === undefined;
      let fireScatterNow = false;
      if (isAiE && canScatter) {
        fireScatterNow = true;
      } else if (cmd.skill1Released !== undefined) {
        if (!cmd.skill1Held && !cmd.skill1Pressed) {
          this._blastScatterLockedUntilRelease = false;
        }
        if (!canScatter) {
          this.isBlastScatterAiming = false;
          if (cmd.skill1Pressed || cmd.skill1Held) {
            this._blastScatterLockedUntilRelease = true;
          }
        } else {
          if (cmd.skill1Pressed && !this._blastScatterLockedUntilRelease && !this.isBlastScatterAiming && !this.isBlastAccelAiming) {
            this.isBlastScatterAiming = true;
          }
          if (cmd.skill1Released) {
            if (this.isBlastScatterAiming) fireScatterNow = true;
            this.isBlastScatterAiming = false;
            this._blastScatterLockedUntilRelease = false;
          } else if (!cmd.skill1Held) {
            this.isBlastScatterAiming = false;
          }
        }
      }
      if (fireScatterNow) {
        this.isBlastScatterAiming = false;
        this.energy = Math.max(0, this.energy - CONFIG.BLAST_SCATTER_COST);
        this.homingCooldown = CONFIG.BLAST_SCATTER_COOLDOWN;
        this.homingFiredSeq += 1;
        this.blastCastHand = 'left';
        this.blastCastFlashTimer = 0.44;
        const upAxis = new THREE.Vector3(0, 1, 0);
        const count = CONFIG.BLAST_SCATTER_COUNT;
        const spread = CONFIG.BLAST_SCATTER_SPREAD_YAW;
        const scatterItems = [];
        for (let k = 0; k < count; k++) {
          const frac = (k / (count - 1)) * 2 - 1;
          const shotDir = dir.clone().applyAxisAngle(upAxis, frac * spread).normalize();
          const origin = this.getEyePosition()
            .addScaledVector(shotDir, 1.05)
            .addScaledVector(right, frac * 0.14)
            .add(new THREE.Vector3(0, -0.04, 0));
          const sb = blastConstructs.spawnStickyBomb(this, origin, shotDir, vfx, sound, callbacks, { isScatter: true });
          if (sb) scatterItems.push({ id: sb.id, origin, dir: shotDir });
        }
        if (sound && sound.playBlastThrow) sound.playBlastThrow(true);
        if (this.fpRig) {
          this.fpRig.triggerLeftRecoil();
          if (this.fpRig.triggerBlastCastFlash) this.fpRig.triggerBlastCastFlash(1.3, 'left');
        }
        if (callbacks && callbacks.onBlastScatterFire && scatterItems.length > 0) {
          callbacks.onBlastScatterFire(this, scatterItems);
        }
      }
      return;
    }

    if (this.elementId === 'fire') {
      const upVec = new THREE.Vector3(0, 1, 0);

      // 1. Eキー：紅蓮彗星飛行（スーパーマン飛行発動）
      if (cmd.skill1Pressed && !this.isCharging && this.fireRecoveryTimer <= 0 && this.homingCooldown <= 0 && this.energy >= CONFIG.FIRE_FLIGHT_COST) {
        this.energy -= CONFIG.FIRE_FLIGHT_COST;
        this.homingCooldown = CONFIG.FIRE_FLIGHT_COOLDOWN;
        this.homingFiredSeq += 1;
        this.isFireFlying = true;
        this.fireFlightTimer = CONFIG.FIRE_FLIGHT_DURATION;
        this.fireFlightDir.copy(dir).normalize();
        this.fireFlightHitIds.clear();
        this.fireFlightSeed = Math.floor(Math.random() * 999999) + 1;
        this.isSliding = false;
        this.isWallRunning = false;
        this.onGround = false;

        const startPos = this.getCenterPosition();
        if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(startPos, dir.clone().negate(), 1.25);
        if (sound && sound.playFireFlightStart) sound.playFireFlightStart();
        if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('CRIMSON METEOR FLIGHT!', true, 1050);
        }
        if (callbacks && callbacks.onFireFlightStart) {
          callbacks.onFireFlightStart(this, startPos, dir);
        }
        return;
      }

      // 2. LMB：烈火二連蹴り（その場で蹴る二段攻撃・空中浮遊あり・2段目は強ノックバック＆0.85s硬直）
      if (
        (cmd.firePressed || cmd.fireHeld) &&
        !this.isCharging &&
        this.fireRushEndlag <= 0 &&
        this.fireRecoveryTimer <= 0 &&
        this.boltCooldown <= 0 &&
        this.energy >= CONFIG.FIRE_KICK_COST
      ) {
        this.energy -= CONFIG.FIRE_KICK_COST;
        this.boltFiredSeq += 1;
        this.fireComboStep = (this.fireComboStep % 2) + 1;
        const step = this.fireComboStep;
        this.fireComboResetTimer = step === 1 ? CONFIG.FIRE_KICK_COMBO_WINDOW : 0;
        // 攻撃速度は遅め。2段目後は0.85秒硬直で通常攻撃ループを完全に防ぐ
        this.boltCooldown = step === 2 ? CONFIG.FIRE_KICK_END_CD : CONFIG.FIRE_KICK_INTERVAL_1;
        this.fireRecoveryTimer = Math.max(
          this.fireRecoveryTimer,
          step === 2 ? CONFIG.FIRE_KICK_RECOVERY_2 : CONFIG.FIRE_KICK_RECOVERY_1
        );
        this.fireKickAnimStep = step;
        this.fireKickAnimTimer = step === 2 ? 0.42 : 0.36;

        // キック中の空中浮遊（1滞空につき最大2回まで低重力ホバー）
        if (!this.onGround && !this.isWallRunning && this.iceAirSlashFloatCount < CONFIG.FIRE_KICK_AIR_FLOAT_MAX) {
          const boostY = this.iceAirSlashFloatCount === 0 ? 3.2 : 2.0;
          this.velocity.y = Math.max(boostY, this.velocity.y * 0.25 + boostY * 0.65);
          this.iceAirSlashFloatTimer = CONFIG.FIRE_KICK_AIR_FLOAT_TIME;
          this.iceAirSlashFloatCount += 1;
        }

        // 1段目は右→左へのカメラロール、2段目は後ろへ反る重厚な蹴り込み演出
        if (this.isLocalPlayer) {
          this.cameraRoll = THREE.MathUtils.clamp(this.cameraRoll + (step === 1 ? -0.075 : 0.0), -0.22, 0.22);
        }

        const kickOrigin = this.getEyePosition().addScaledVector(dir, 0.85).add(new THREE.Vector3(0, -0.24, 0));
        if (vfx && vfx.spawnFireKickArc) vfx.spawnFireKickArc(kickOrigin, dir, right, upVec, step);
        if (sound && sound.playFireKick) sound.playFireKick(step);
        if (this.fpRig && this.fpRig.triggerFireKick) this.fpRig.triggerFireKick(step);
        if (callbacks && callbacks.onFireKick) {
          callbacks.onFireKick(this, kickOrigin, dir, right, step);
        }

        const dmg = step === 2 ? CONFIG.FIRE_KICK_DAMAGE_2 : CONFIG.FIRE_KICK_DAMAGE_1;
        const candidates = Array.isArray(allFighters) && allFighters.length > 0 ? allFighters : (opponent ? [opponent] : []);
        const eyePos = this.getEyePosition();
        for (let fi = 0; fi < candidates.length; fi++) {
          const target = candidates[fi];
          if (!this._isHostileTarget(target)) continue;
          const tCenter = target.getCenterPosition();
          const toT = new THREE.Vector3().subVectors(tCenter, eyePos);
          const dist = toT.length();
          if (dist > CONFIG.FIRE_KICK_REACH) continue;
          const dot = dist > 0.01 ? dir.dot(toT.clone().divideScalar(dist)) : 1.0;
          if (dist > 1.75 && dot < CONFIG.FIRE_KICK_CONE_COS) continue;

          if (physics && dist > 1.55) {
            const occ = physics.raycast(eyePos, toT.clone().divideScalar(dist), dist - 0.35);
            if (occ && occ.distance < dist - 0.45) continue;
          }

          const kbMag = step === 2 ? CONFIG.FIRE_KICK_KNOCKBACK_2 : CONFIG.FIRE_KICK_KNOCKBACK_1;
          const push = dir.clone().setY(0);
          if (push.lengthSq() < 0.01) push.set(1, 0, 0);
          push.normalize().multiplyScalar(kbMag);
          push.y = step === 2 ? 7.2 : 8.2; // 1段目：打ち上げ / 2段目：強烈な突き放し

          target.receiveMagicDamage(this, dmg, push, tCenter, vfx, sound, callbacks, step === 2);
          if (vfx && vfx.spawnFireVoxelBurst) vfx.spawnFireVoxelBurst(tCenter, dir.clone().negate(), step === 2 ? 1.05 : 0.78);
        }

        // 前方地形＆岩壁の破壊
        if (physics) {
          const wallHit = physics.raycast(eyePos, dir, CONFIG.FIRE_KICK_REACH * 0.82);
          if (wallHit) {
            const block = wallHit.collider.blockRef;
            if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
              earthConstructs.damageEarthWall(block, step === 2, wallHit.point, dir, physics, vfx, sound, {
                isRemote: false,
                callbacks,
              });
            } else if (block && !block.destroyed && stage) {
              stage.damageBlock(block, CONFIG.FIRE_KICK_WALL_DAMAGE, wallHit.point, dir, vfx, sound, physics, this, {
                isBeam: false,
                radius: step === 2 ? 1.45 : 1.15,
                seed: Math.floor(Math.random() * 999999) + 1,
                isRemote: false,
                callbacks,
              });
            }
          }
        }
      }

      // 3. RMB（チャージ）：足に烈火を纏って突撃キック（チャージ中浮遊あり・標準チャージ速度）
      if (cmd.chargeHeld && (this.isCharging || this.fireRecoveryTimer <= 0) && this.beamCooldown <= 0 && this.energy >= CONFIG.FIRE_RUSH_COST) {
        if (!this.isCharging) {
          this.isCharging = true;
          this.chargeTime = 0;
          this.chargeRatio = 0;
          this.chargeReadyNotified = false;
          if (sound && sound.playChargeStart) sound.playChargeStart();
        }
        this.chargeTime = Math.min(CONFIG.FIRE_RUSH_CHARGE_TIME, this.chargeTime + dt);
        this.chargeRatio = this.chargeTime / CONFIG.FIRE_RUSH_CHARGE_TIME;
        // 提案A：フルチャージ到達（95%以上）の瞬間に蹴り足フラッシュ＆完了SEを発火！
        if (this.chargeRatio >= 0.95 && !this.chargeReadyNotified) {
          this.chargeReadyNotified = true;
          if (this.isLocalPlayer && sound && sound.playChargeReady) sound.playChargeReady();
          if (vfx && vfx.spawnFireFullChargeFlash) {
            const flashPos = this.getCenterPosition().addScaledVector(dir, 0.45).add(new THREE.Vector3(0, -0.20, 0));
            vfx.spawnFireFullChargeFlash(flashPos, dir);
          }
        }
      } else if (this.isCharging) {
        const ratio = this.chargeRatio;
        this.isCharging = false;
        this.chargeTime = 0;
        this.chargeRatio = 0;
        this.chargeReadyNotified = false;
        if (ratio >= CONFIG.FIRE_RUSH_MIN_CHARGE && this.energy >= CONFIG.FIRE_RUSH_COST) {
          const empowered = this.fireRushBuffTimer > 0;
          if (empowered) this.fireRushBuffTimer = 0; // 1発消費で強化確定（飛行中の時間切れなし）
          this.energy -= CONFIG.FIRE_RUSH_COST;
          this.beamCooldown = CONFIG.FIRE_RUSH_COOLDOWN;
          this.isFireRushing = true;
          this.fireRushEmpowered = empowered;
          this.fireRushRatio = ratio;
          this.fireRushRemainingDist = THREE.MathUtils.lerp(CONFIG.FIRE_RUSH_MIN_DIST, CONFIG.FIRE_RUSH_MAX_DIST, ratio);
          this.fireRushDir.copy(dir).normalize();
          this.fireRushVel.copy(this.fireRushDir).multiplyScalar(CONFIG.FIRE_RUSH_SPEED);
          // 地上発進時のみ即着地を防ぐ軽い初速リフト(+3.2m/s)を付与
          if (this.onGround && this.fireRushVel.y < CONFIG.FIRE_RUSH_GROUND_LIFT) {
            this.fireRushVel.y = CONFIG.FIRE_RUSH_GROUND_LIFT;
            this.onGround = false;
          }
          this.fireRushElapsed = 0;
          this.fireRushHitIds.clear();
          this.fireRushSeed = Math.floor(Math.random() * 999999) + 1;
          this.isSliding = false;
          this.isWallRunning = false;

          const startPos = this.getCenterPosition();
          if (vfx && vfx.spawnFireVoxelBurst) {
            vfx.spawnFireVoxelBurst(startPos, dir.clone().negate(), (empowered ? 1.32 : 1.0) + ratio * 0.38);
          }
          if (empowered && vfx) {
            vfx.spawnShockRing(startPos, dir, 0xfffbeb, 0.32, 3.6, 0.28);
            vfx.spawnSparks(startPos, 0xfffbeb, 10, 12, 0.12, -1);
          }
          if (sound && sound.playFireRush) sound.playFireRush(empowered ? Math.min(1.0, ratio + 0.25) : ratio);
          if (callbacks && callbacks.onFireRushStart) {
            callbacks.onFireRushStart(this, startPos, dir, ratio, empowered);
          }
        }
      }

      return;
    }

    // =========================================================================
    // 闇属性（DARK）v35：
    // - LMB（左手）：通常時は単発ピストル（長押し不可・155m/s小弾・E中はロック）、Q覚醒中は鎌三連撃
    // - RMB（右手）：チャージ浮遊あり・左→右の横広鎌斬撃（覚醒時は火力＆リーチ強化）
    // - E（左手追従）：ブラックホール展開（1.6s・ダメージなし・鎌の間合いへ引き寄せ）
    // =========================================================================
    if (this.elementId === 'dark') {
      const isAwakened = this.darkBuffTimer > 0;
      const upVec = new THREE.Vector3(0, 1, 0);

      const executeDarkScytheHit = (step, isCharge, chargeRatio = 1.0) => {
        const reach = isCharge
          ? CONFIG.DARK_SCYTHE_REACH + (isAwakened ? CONFIG.DARK_SCYTHE_AWAKENED_REACH_BONUS : 0)
          : CONFIG.DARK_COMBO_REACH + (step === 3 ? 0.9 : 0);
        const coneCos = isCharge ? CONFIG.DARK_SCYTHE_CONE_COS : CONFIG.DARK_COMBO_CONE_COS;
        const dmg = isCharge
          ? Math.round(THREE.MathUtils.lerp(
              CONFIG.DARK_SCYTHE_MIN_DAMAGE,
              isAwakened ? CONFIG.DARK_SCYTHE_AWAKENED_MAX_DAMAGE : CONFIG.DARK_SCYTHE_MAX_DAMAGE,
              chargeRatio
            ))
          : (step === 3 ? CONFIG.DARK_COMBO_DAMAGE_3 : (step === 2 ? CONFIG.DARK_COMBO_DAMAGE_2 : CONFIG.DARK_COMBO_DAMAGE_1));
        const isHeavy = isCharge ? (chargeRatio >= 0.55 || isAwakened) : (step === 3);

        const slashOrigin = this.getEyePosition().addScaledVector(dir, 0.85).add(new THREE.Vector3(0, -0.14, 0));
        if (vfx && vfx.spawnDarkSlashArc) {
          vfx.spawnDarkSlashArc(slashOrigin, dir, right, upVec, step, isAwakened, isCharge);
        }
        if (sound && sound.playDarkScytheSlash) {
          sound.playDarkScytheSlash(step, isAwakened, isCharge);
        }
        this.darkSlashAnimStep = step;
        this.darkSlashAnimTimer = isCharge ? 0.34 : (step === 3 ? 0.36 : 0.26);
        // RMB斬撃後は0.85秒だけ大鎌を構える余韻を残し、その後ピストルへ自動収納（LMB入力で即キャンセル可能）
        this.darkScytheHoldTimer = isCharge ? 0.85 : 0.55;
        if (this.isLocalPlayer) {
          const rollSign = (!isCharge && step === 2) ? -1 : 1;
          this.cameraRoll = THREE.MathUtils.clamp(this.cameraRoll + rollSign * (isCharge || step === 3 ? 0.085 : 0.055), -0.22, 0.22);
        }
        if (this.fpRig && this.fpRig.triggerDarkScytheSlash) {
          this.fpRig.triggerDarkScytheSlash(step, isAwakened, isCharge);
        }
        if (callbacks && callbacks.onDarkScytheSlash) {
          callbacks.onDarkScytheSlash(this, slashOrigin, dir, right, step, isAwakened, isCharge);
        }

        const candidates = Array.isArray(allFighters) && allFighters.length > 0 ? allFighters : (opponent ? [opponent] : []);
        const eyePos = this.getEyePosition();
        for (let fi = 0; fi < candidates.length; fi++) {
          const target = candidates[fi];
          if (!this._isHostileTarget(target)) continue;
          const tCenter = target.getCenterPosition();
          const toT = new THREE.Vector3().subVectors(tCenter, eyePos);
          const dist = toT.length();
          if (dist > reach) continue;
          const dot = dist > 0.01 ? dir.dot(toT.clone().divideScalar(dist)) : 1.0;
          if (dist > 1.75 && dot < coneCos) continue;

          if (physics && dist > 1.55) {
            const occ = physics.raycast(eyePos, toT.clone().divideScalar(dist), dist - 0.35);
            if (occ && occ.distance < dist - 0.45) continue;
          }

          const pushMag = isCharge ? (CONFIG.DARK_SCYTHE_KNOCKBACK * (0.65 + chargeRatio * 0.45)) : (step === 3 ? 13.0 : 6.2);
          const push = dir.clone().setY(0);
          if (push.lengthSq() < 0.01) push.set(1, 0, 0);
          push.normalize().multiplyScalar(pushMag);
          if (isCharge || step === 3) push.y = isCharge ? 5.2 : 6.5;

          target.receiveMagicDamage(this, dmg, push, tCenter, vfx, sound, callbacks, isHeavy);
          if (vfx) {
            vfx.spawnShockRing(tCenter, dir.clone().negate(), isAwakened ? 0xf5e8ff : 0xc084fc, 0.25, isHeavy ? 2.8 : 1.9, 0.22);
            vfx.spawnSparks(tCenter, isAwakened ? 0x080310 : 0x2b0a52, isHeavy ? 9 : 6, 10, 0.14, -1);
            vfx.spawnSparks(tCenter, isAwakened ? 0xf5e8ff : 0xc084fc, isHeavy ? 9 : 6, 12, 0.10, 4);
          }
        }

        if (physics) {
          const wallHit = physics.raycast(eyePos, dir, reach * 0.85);
          if (wallHit) {
            const block = wallHit.collider.blockRef;
            const wDmg = isCharge ? CONFIG.DARK_SCYTHE_WALL_DAMAGE : CONFIG.DARK_COMBO_WALL_DAMAGE;
            if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
              earthConstructs.damageEarthWall(block, isCharge || step === 3, wallHit.point, dir, physics, vfx, sound, {
                isRemote: false,
                callbacks,
              });
            } else if (block && !block.destroyed && stage) {
              stage.damageBlock(block, wDmg, wallHit.point, dir, vfx, sound, physics, this, {
                isBeam: false,
                radius: isCharge ? 1.55 : 1.15,
                seed: Math.floor(Math.random() * 999999) + 1,
                isRemote: false,
                callbacks,
              });
            }
          }
        }

        // Q覚醒中の一振りごとのHP消費（LMB: 3HP / RMB: 5HP・空振りでも消費・HP1到達で強制終了）
        if (isAwakened) {
          const swingHpCost = isCharge ? CONFIG.DARK_SCYTHE_AWAKENED_HP_COST : CONFIG.DARK_COMBO_HP_COST;
          this._consumeDarkSoulHp(swingHpCost, false, sound, callbacks);
        }
      };

      const startDarkReload = () => {
        if (isAwakened || this.isCharging || this.darkBlackHoleTimer > 0) return;
        if (this.darkReloadTimer > 0 || this.darkPistolAmmo >= CONFIG.DARK_PISTOL_MAG_SIZE) return;
        this.darkScytheHoldTimer = 0;
        this.darkSlashAnimTimer = 0;
        this.darkReloadTimer = CONFIG.DARK_PISTOL_RELOAD_TIME;
        if (this.isLocalPlayer && sound && sound.playDarkReloadStart) sound.playDarkReloadStart();
        if (callbacks && callbacks.onDarkReloadStart) callbacks.onDarkReloadStart(this);
      };

      // 0. Rキー：任意リロード（残弾が満タン未満のとき）
      if (cmd.reloadPressed && !isAwakened && !this.isCharging && this.darkBlackHoleTimer <= 0) {
        startDarkReload();
      }

      // 1. Eキー：左手追従ブラックホール（リロード中でも即キャンセルして展開可）
      if (cmd.skill1Pressed && this.homingCooldown <= 0 && this.energy >= CONFIG.DARK_BLACKHOLE_COST && darkConstructs) {
        this.darkReloadTimer = 0;
        this.energy -= CONFIG.DARK_BLACKHOLE_COST;
        this.homingCooldown = CONFIG.DARK_BLACKHOLE_COOLDOWN;
        this.homingFiredSeq += 1;
        this.darkBlackHoleTimer = CONFIG.DARK_BLACKHOLE_DURATION;
        darkConstructs.spawnBlackHole(this, vfx, sound, callbacks, { isRemote: false });
      }

      // 2. LMB：Q覚醒中は「鎌の三連撃」、通常時は「左手単発ピストル（長押し不可・E展開中はロック）」
      if (isAwakened) {
        if ((cmd.firePressed || cmd.fireHeld) && !this.isCharging && this.boltCooldown <= 0 && this.energy >= CONFIG.DARK_COMBO_COST) {
          this.energy -= CONFIG.DARK_COMBO_COST;
          this.boltFiredSeq += 1;
          this.darkComboStep = (this.darkComboStep % 3) + 1;
          this.darkComboResetTimer = CONFIG.DARK_COMBO_WINDOW;
          const step = this.darkComboStep;
          this.boltCooldown = step === 3 ? CONFIG.DARK_COMBO_END_CD : CONFIG.DARK_COMBO_INTERVAL;

          const fwdHoriz = this.getForwardHorizontal();
          const curFwdProj = this.velocity.x * fwdHoriz.x + this.velocity.z * fwdHoriz.z;
          const targetLunge = step === 3 ? CONFIG.DARK_COMBO_LUNGE_SPEED + 1.5 : CONFIG.DARK_COMBO_LUNGE_SPEED;
          if (curFwdProj < targetLunge) {
            const addSpd = Math.min(CONFIG.DARK_COMBO_LUNGE_MAX_ADD, targetLunge - curFwdProj);
            this.velocity.x += fwdHoriz.x * addSpd;
            this.velocity.z += fwdHoriz.z * addSpd;
          }
          this.iceSlashLungeTimer = CONFIG.ICE_SLASH_LUNGE_DAMP_TIME;

          if (!this.onGround && !this.isWallRunning && this.iceAirSlashFloatCount < CONFIG.ICE_SLASH_AIR_FLOAT_MAX) {
            const floatBoosts = [3.0, 2.0, 0.9];
            const boostY = floatBoosts[this.iceAirSlashFloatCount] ?? 0;
            this.velocity.y = Math.max(boostY, this.velocity.y * 0.22 + boostY * 0.65);
            this.iceAirSlashFloatTimer = CONFIG.ICE_SLASH_AIR_FLOAT_TIME;
            this.iceAirSlashFloatCount += 1;
          }

          executeDarkScytheHit(step, false, 1.0);
        }
      } else {
        if (cmd.firePressed && !this.isCharging && this.darkBlackHoleTimer <= 0) {
          if (this.darkReloadTimer > 0) {
            // リロード中は射撃不可（RMB/E/Qでキャンセル可）
          } else if (this.darkPistolAmmo <= 0) {
            // 0発時にLMBを押したら自動でリロード開始！
            startDarkReload();
          } else if (this.boltCooldown <= 0 && this.energy >= CONFIG.DARK_PISTOL_COST) {
            // 大鎌の余韻中であっても待ち時間ゼロで即座に大鎌をしまいピストル発射へ切替！
            this.darkScytheHoldTimer = 0;
            this.darkSlashAnimTimer = 0;
            this.darkPistolAmmo = Math.max(0, this.darkPistolAmmo - 1);
            this.energy -= CONFIG.DARK_PISTOL_COST;
            this.boltCooldown = CONFIG.DARK_PISTOL_INTERVAL;
            this.boltFiredSeq += 1;

            const origin = this.getEyePosition()
              .addScaledVector(dir, 0.95)
              .addScaledVector(right, -0.30)
              .add(new THREE.Vector3(0, -0.10, 0));
            const seed = Math.floor(Math.random() * 999999) + 1;
            projectiles.spawnDarkPistolBullet(this, origin, dir, { seed });
            // 提案A：残り2発以下で軽い高音警告クリックを混ぜる
            const isLowAmmo = this.darkPistolAmmo <= 2;
            if (sound && sound.playDarkPistol) sound.playDarkPistol(isLowAmmo);
            if (this.fpRig && this.fpRig.triggerDarkPistolRecoil) this.fpRig.triggerDarkPistolRecoil();
            if (this.isLocalPlayer) {
              this.pitch = THREE.MathUtils.clamp(this.pitch + 0.011, -Math.PI * 0.46, Math.PI * 0.46);
            }
            if (callbacks && callbacks.onDarkPistolFire) {
              callbacks.onDarkPistolFire(this, origin, dir, seed);
            }
          }
        }
      }

      // 3. RMB（チャージ）：左→右のやや斜め横広鎌斬撃（リロード中でも即キャンセルして大鎌展開！）
      if (cmd.chargeHeld && this.beamCooldown <= 0 && this.energy >= CONFIG.DARK_SCYTHE_COST) {
        if (!this.isCharging) {
          this.darkReloadTimer = 0;
          this.isCharging = true;
          this.chargeTime = 0;
          this.chargeRatio = 0;
          if (sound && sound.playChargeStart) sound.playChargeStart();
        }
        this.chargeTime = Math.min(CONFIG.DARK_SCYTHE_CHARGE_TIME, this.chargeTime + dt);
        this.chargeRatio = this.chargeTime / CONFIG.DARK_SCYTHE_CHARGE_TIME;
      } else if (this.isCharging) {
        const ratio = this.chargeRatio;
        this.isCharging = false;
        this.chargeTime = 0;
        this.chargeRatio = 0;
        if (ratio >= CONFIG.DARK_SCYTHE_MIN_CHARGE && this.energy >= CONFIG.DARK_SCYTHE_COST) {
          this.energy -= CONFIG.DARK_SCYTHE_COST;
          this.beamCooldown = CONFIG.DARK_SCYTHE_COOLDOWN;
          executeDarkScytheHit(1, true, ratio);
        } else {
          this.darkScytheHoldTimer = 0;
        }
      }

      return;
    }

    // =========================================================================
    // 雷属性（LIGHTNING）v31：LMB（長押しホバー投擲＆ブーメラン回収 / Q中無限連投） / E（雷雲落雷）
    // =========================================================================
    if (this.elementId === 'lightning') {
      if (!cmd.fireHeld) {
        this._lightningAimCancelledUntilRelease = false;
      }

      // 1. LMB：槍が手元にあれば「長押しホバー狙い→離して投擲（Q帯電装填中なら強化1発消費＆CT9.5s開始）」、無ければブーメラン回収
      if (!this.isLightningGuarding && lightningConstructs) {
        if (this.lightningHasSpear) {
          const canThrow = this.energy >= CONFIG.LIGHTNING_SPEAR_COST && this.lightningCatchThrowLock <= 0;
          const isAiImmediate = cmd.firePressed && cmd.fireHeld === undefined;
          let shouldThrow = false;

          if (isAiImmediate && canThrow) {
            shouldThrow = true;
          } else if (cmd.fireHeld !== undefined) {
            // 新たな左クリック押下、またはキャンセル解除後のホールドのみ投擲エイムを開始する
            if (cmd.firePressed && canThrow && !this._lightningAimCancelledUntilRelease) {
              this.isLightningAiming = true;
            } else if (cmd.fireHeld && canThrow && !this._lightningAimCancelledUntilRelease && !this.isLightningAiming) {
              this.isLightningAiming = true;
            }

            if (cmd.fireReleased) {
              if (this.isLightningAiming && canThrow) {
                shouldThrow = true;
              }
              this.isLightningAiming = false;
              this._lightningAimCancelledUntilRelease = false;
            } else if (!cmd.fireHeld && this.isLightningAiming) {
              this.isLightningAiming = false;
            }
          }

          if (shouldThrow) {
            const isChargedShot = this.lightningBuffTimer > 0;
            if (isChargedShot) {
              this.lightningBuffTimer = 0;
              this.barrierCooldown = CONFIG.LIGHTNING_BUFF_COOLDOWN;
            }
            this.isLightningAiming = false;
            this.energy -= CONFIG.LIGHTNING_SPEAR_COST;
            this.lightningRecallCooldown = CONFIG.LIGHTNING_SPEAR_RECALL_CD;
            this.boltCooldown = CONFIG.LIGHTNING_SPEAR_RECALL_CD;
            this.boltFiredSeq += 1;

            const origin = this.getEyePosition()
              .addScaledVector(dir, 1.08)
              .addScaledVector(right, 0.24)
              .add(new THREE.Vector3(0, -0.08, 0));
            lightningConstructs.throwSpear(this, origin, dir, vfx, sound, callbacks, {
              isInfinite: false,
              isCharged: isChargedShot,
            });
            if (this.fpRig && this.fpRig.triggerLightningThrow) this.fpRig.triggerLightningThrow(isChargedShot);
          }
        } else {
          // 槍を投げている状態：再回収クールタイム（0.38s）経過後のLMB押下でブーメラン帰還！
          this.isLightningAiming = false;
          // 槍が手元に無い状態でLMBを押している間は、至近距離で即回収してもそのクリックを離すまで絶対に再投擲しない
          if (cmd.firePressed || cmd.fireHeld) {
            this._lightningAimCancelledUntilRelease = true;
          }
          if (cmd.firePressed && this.lightningRecallCooldown <= 0) {
            const recalled = lightningConstructs.recallSpear(this, vfx, sound, callbacks);
            if (recalled) {
              this.lightningRecallCooldown = 0.25;
              this._lightningAimCancelledUntilRelease = true;
              if (this.fpRig) this.fpRig.triggerLeftRecoil();
            }
          }
        }
      } else {
        this.isLightningAiming = false;
      }

      // 2. Eキー：壁／床に刺さっている槍がある時だけ雷雲招来→広範囲落雷（帯電槍の着弾直後にもシームレス接続可）
      if (
        cmd.skill1Pressed &&
        this.homingCooldown <= 0 &&
        this.energy >= CONFIG.LIGHTNING_STRIKE_COST &&
        lightningConstructs &&
        lightningConstructs.hasEmbeddedPrimarySpear(this)
      ) {
        const started = lightningConstructs.triggerCloudStrike(this, physics, vfx, sound, callbacks);
        if (started) {
          this.energy -= CONFIG.LIGHTNING_STRIKE_COST;
          this.homingCooldown = CONFIG.LIGHTNING_STRIKE_COOLDOWN;
          this.homingFiredSeq += 1;
          if (this.fpRig) this.fpRig.triggerLeftRecoil();
        }
      }

      return;
    }

    // =========================================================================
    // 氷属性（ICE）v30：LMB（踏み込み＆空中浮遊・居合両手三連斬） / RMB（クナイ9ダメ） / E（長押しホバーフック）
    // =========================================================================
    if (this.elementId === 'ice') {
      const iCols = getThemeColors(this.theme);
      const upVec = new THREE.Vector3(0, 1, 0);

      // LMB：氷刀・三連斬（牽引中に押すとフックを即解除して斬り抜く！）
      if ((cmd.firePressed || cmd.fireHeld) && this.boltCooldown <= 0 && this.energy >= CONFIG.ICE_SLASH_COST) {
        if (this.isHookReeling && iceConstructs) {
          iceConstructs.cancelHook(this, 'slash', callbacks);
        }

        // Qドロン状態からの初撃なら不意打ちボーナス（+6ダメ）＆即解除！
        const isAmbush = this.isStealthed;
        if (isAmbush) {
          this._breakIceStealth('attack', vfx, sound, callbacks);
        }

        // 納刀状態からの一撃なら「居合抜刀」として1段目から鮮やかに抜き放つ！
        const wasSheathed = !this.iceKatanaDrawn;
        this.iceKatanaDrawn = true;
        this.iceKatanaIdleTimer = CONFIG.ICE_SLASH_SHEATHE_DELAY;
        if (wasSheathed) {
          this.iceComboStep = 0;
        }

        this.energy -= CONFIG.ICE_SLASH_COST;
        this.boltFiredSeq += 1;

        this.iceComboStep = (this.iceComboStep % 3) + 1;
        this.iceComboResetTimer = CONFIG.ICE_SLASH_COMBO_WINDOW;
        const step = this.iceComboStep;

        // ハイブリッド無限浮遊対策①：3段目完走後は0.55秒の残心クールタイム
        this.boltCooldown = step === 3 ? CONFIG.ICE_SLASH_COMBO_END_CD : CONFIG.ICE_SLASH_INTERVAL;
        this.iceSlashAnimStep = step;
        this.iceSlashAnimTimer = step === 3 ? 0.42 : 0.28;
        this.iceSlashSeq += 1;

        const baseDmg = step === 3
          ? CONFIG.ICE_SLASH_DAMAGE_3
          : (step === 2 ? CONFIG.ICE_SLASH_DAMAGE_2 : CONFIG.ICE_SLASH_DAMAGE_1);
        const totalDmg = baseDmg + (isAmbush ? CONFIG.ICE_SLASH_AMBUSH_BONUS : 0);
        const isHeavySlash = step === 3 || isAmbush;

        // 動作改善①：通常走行をしっかり上回る鋭い前方踏み込み前進（15.5m/s）
        const fwdHoriz = this.getForwardHorizontal();
        const curFwdProj = this.velocity.x * fwdHoriz.x + this.velocity.z * fwdHoriz.z;
        const targetLunge = step === 3 ? CONFIG.ICE_SLASH_LUNGE_SPEED + 1.5 : CONFIG.ICE_SLASH_LUNGE_SPEED;
        if (curFwdProj < targetLunge) {
          const addSpd = Math.min(CONFIG.ICE_SLASH_LUNGE_MAX_ADD, targetLunge - curFwdProj);
          this.velocity.x += fwdHoriz.x * addSpd;
          this.velocity.z += fwdHoriz.z * addSpd;
        }
        this.iceSlashLungeTimer = CONFIG.ICE_SLASH_LUNGE_DAMP_TIME;

        // 動作改善②：空中斬撃浮遊＋ハイブリッド無限浮遊対策②（1滞空最大3回・減衰浮力）
        if (!this.onGround && !this.isWallRunning && !this.isHookReeling && this.iceAirSlashFloatCount < CONFIG.ICE_SLASH_AIR_FLOAT_MAX) {
          const floatBoosts = [3.0, 2.0, 0.9];
          const boostY = floatBoosts[this.iceAirSlashFloatCount] ?? 0;
          this.velocity.y = Math.max(boostY, this.velocity.y * 0.22 + boostY * 0.65);
          this.iceAirSlashFloatTimer = CONFIG.ICE_SLASH_AIR_FLOAT_TIME;
          this.iceAirSlashFloatCount += 1;
        }

        const slashOrigin = this.getEyePosition().addScaledVector(dir, 0.72).add(new THREE.Vector3(0, -0.14, 0));
        if (vfx && vfx.spawnIceSlashArc) {
          vfx.spawnIceSlashArc(slashOrigin, dir, right, upVec, step, iCols, isAmbush || wasSheathed);
        }
        if (wasSheathed && sound && sound.playIceUnsheathe) {
          sound.playIceUnsheathe();
        }
        if (sound && sound.playIceSlash) sound.playIceSlash(step, isAmbush);
        if (this.fpRig && this.fpRig.triggerIceSlash) {
          this.fpRig.triggerIceSlash(step, wasSheathed);
        }
        if (callbacks && callbacks.onIceSlash) {
          callbacks.onIceSlash(this, slashOrigin, dir, right, step, isAmbush);
        }

        // 前方扇状（リーチ 5.4m）の敵ヒット判定
        const candidates = Array.isArray(allFighters) && allFighters.length > 0 ? allFighters : (opponent ? [opponent] : []);
        const eyePos = this.getEyePosition();
        let hitAnyEnemy = false;
        for (let fi = 0; fi < candidates.length; fi++) {
          const target = candidates[fi];
          if (!this._isHostileTarget(target)) continue;
          const tCenter = target.getCenterPosition();
          const toT = new THREE.Vector3().subVectors(tCenter, eyePos);
          const dist = toT.length();
          if (dist > CONFIG.ICE_SLASH_REACH) continue;
          const dot = dist > 0.01 ? dir.dot(toT.clone().divideScalar(dist)) : 1.0;
          if (dist > 1.55 && dot < CONFIG.ICE_SLASH_CONE_COS) continue;

          if (physics && dist > 1.45) {
            const occ = physics.raycast(eyePos, toT.clone().divideScalar(dist), dist - 0.35);
            if (occ && occ.distance < dist - 0.45) continue;
          }

          hitAnyEnemy = true;
          const pushMag = step === 3 ? 13.5 : (isAmbush ? 10.5 : 5.5);
          const push = dir.clone().setY(0).normalize().multiplyScalar(pushMag);
          if (step === 3) push.y = 6.2;

          target.receiveMagicDamage(this, totalDmg, push, tCenter, vfx, sound, callbacks, isHeavySlash);
          if (vfx && vfx.spawnIceShatter) {
            vfx.spawnIceShatter(tCenter, dir.clone().negate(), iCols, isHeavySlash);
          }
          if (sound && sound.playIceShatter) sound.playIceShatter(isHeavySlash);
        }

        if (hitAnyEnemy && isAmbush && this.isLocalPlayer && callbacks && callbacks.onCallout) {
          callbacks.onCallout('AMBUSH SLASH! (+6 DMG)', true, 950);
        }

        // 前方の地形＆岩壁への斬撃ダメージ
        if (physics) {
          const wallHit = physics.raycast(eyePos, dir, CONFIG.ICE_SLASH_REACH * 0.85);
          if (wallHit) {
            const block = wallHit.collider.blockRef;
            if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
              earthConstructs.damageEarthWall(block, step === 3, wallHit.point, dir, physics, vfx, sound, {
                isRemote: false,
                callbacks,
              });
            } else if (block && !block.destroyed && stage) {
              stage.damageBlock(block, CONFIG.ICE_SLASH_WALL_DAMAGE, wallHit.point, dir, vfx, sound, physics, this, {
                isBeam: false,
                radius: 1.05,
                seed: Math.floor(Math.random() * 999999) + 1,
                isRemote: false,
                callbacks,
              });
            }
            if (vfx && vfx.spawnIceShatter) {
              vfx.spawnIceShatter(wallHit.point, wallHit.normal, iCols, false);
            }
          }
        }
      }

      // RMB：氷のクナイ（チャージなし・長押し連射可・9ダメ・投擲時は自動納刀して両手スッキリ）
      if ((cmd.chargeHeld || cmd.chargePressed) && this.beamCooldown <= 0 && this.energy >= CONFIG.ICE_KUNAI_COST) {
        if (this.isStealthed) {
          this._breakIceStealth('attack', vfx, sound, callbacks);
        }
        if (this.iceKatanaDrawn && this.iceSlashAnimTimer <= 0) {
          this._sheatheIceKatana(sound);
        }
        this.energy -= CONFIG.ICE_KUNAI_COST;
        this.beamCooldown = CONFIG.ICE_KUNAI_INTERVAL;
        this.kunaiThrowAnimTimer = 0.19;
        this.kunaiThrowSeq += 1;

        const spawnPos = this.getEyePosition()
          .addScaledVector(dir, 1.02)
          .addScaledVector(right, -0.22)
          .add(new THREE.Vector3(0, -0.10, 0));
        const kSeed = Math.floor(Math.random() * 999999) + 1;
        projectiles.spawnIceKunai(this, spawnPos, dir, { seed: kSeed, isRemote: false });
        if (sound && sound.playIceKunai) sound.playIceKunai();
        if (this.fpRig && this.fpRig.triggerKunaiThrow) {
          this.fpRig.triggerKunaiThrow();
        }
        if (callbacks && callbacks.onIceKunaiFire) {
          callbacks.onIceKunaiFire(this, spawnPos, dir, kSeed);
        }
      }

      // E：氷鎖フックショット（長押しで着弾予測＆空中ホバーエイム → 離した瞬間に射出！AI・単発押しも即対応）
      if (iceConstructs && !this.isHookReeling) {
        const canUseHook = this.homingCooldown <= 0 && this.energy >= CONFIG.ICE_HOOK_COST;
        const isAiImmediate = cmd.skill1Pressed && cmd.skill1Held === undefined;
        let shouldFireHook = false;

        if (isAiImmediate && canUseHook) {
          shouldFireHook = true;
        } else if (cmd.skill1Held !== undefined) {
          if (cmd.skill1Pressed && canUseHook && !this._hookAimCancelledUntilRelease) {
            this.isHookAiming = true;
            if (this.iceKatanaDrawn && this.iceSlashAnimTimer <= 0) {
              this._sheatheIceKatana(sound);
            }
          } else if (cmd.skill1Held && canUseHook && !this._hookAimCancelledUntilRelease && !this.isHookAiming) {
            this.isHookAiming = true;
          }

          if (cmd.skill1Released) {
            if (this.isHookAiming && canUseHook) {
              shouldFireHook = true;
            }
            this.isHookAiming = false;
            this.iceHookAimStatus = null;
            this._hookAimCancelledUntilRelease = false;
          } else if (!cmd.skill1Held && this.isHookAiming) {
            // フォーカス喪失等で keyup を取りこぼした場合の安全解除
            this.isHookAiming = false;
            this.iceHookAimStatus = null;
          }
        }

        if (shouldFireHook) {
          if (this.isStealthed) {
            this._breakIceStealth('attack', vfx, sound, callbacks);
          }
          if (this.iceKatanaDrawn && this.iceSlashAnimTimer <= 0) {
            this._sheatheIceKatana(sound);
          }
          this.isHookAiming = false;
          this.iceHookAimStatus = null;
          this.energy -= CONFIG.ICE_HOOK_COST;
          this.homingCooldown = CONFIG.ICE_HOOK_COOLDOWN;
          this.homingFiredSeq += 1;

          const origin = this.getEyePosition()
            .addScaledVector(dir, 0.85)
            .addScaledVector(right, -0.32)
            .add(new THREE.Vector3(0, -0.16, 0));
          iceConstructs.launchHook(this, origin, dir, vfx, sound, callbacks);
        }
      }

      return;
    }

    // =========================================================================
    // 風属性（WIND）の LMB（超連射疾風弾） / RMB（横広三日月風刃） / E（旋風竜巻）
    // =========================================================================
    if (this.elementId === 'wind') {
      const isBoosted = this.windBuffTimer > 0;
      const atkSpdMult = isBoosted ? CONFIG.WIND_BUFF_ATTACK_SPEED_MULT : 1.0;

      // LMB: 超連射・低火力・低破壊力の疾風弾（バフ中は 1.4倍速連射！）
      if ((cmd.fireHeld || cmd.firePressed) && !this.isCharging && this.boltCooldown <= 0 && this.energy >= CONFIG.WIND_SHOT_COST) {
        this.energy -= CONFIG.WIND_SHOT_COST;
        this.boltCooldown = CONFIG.WIND_SHOT_INTERVAL / atkSpdMult;
        this.boltFiredSeq += 1;

        const spawnPos = this.getEyePosition()
          .addScaledVector(dir, 0.98)
          .addScaledVector(right, -0.20)
          .add(new THREE.Vector3(0, -0.12, 0));
        const wSeed = Math.floor(Math.random() * 999999) + 1;
        projectiles.spawnWindShot(this, spawnPos, dir, bestTarget, { seed: wSeed, isRemote: false });
        sound.playWindShot(isBoosted);
        if (this.fpRig) this.fpRig.triggerLeftRecoil();
        if (callbacks && callbacks.onWindShotFire) {
          callbacks.onWindShotFire(this, spawnPos, dir, wSeed, bestTarget);
        }
      }

      // RMB: 横方向に弧を描く三日月風刃（Qバフ中はチャージ速度も 1.4倍速！）
      if ((cmd.chargeHeld || cmd.chargePressed) && this.beamCooldown <= 0) {
        if (!this.isCharging && this.energy >= CONFIG.WIND_CUTTER_COST * 0.5) {
          this.isCharging = true;
          this.chargeRatio = 0;
          this.chargeReadyNotified = false;
        }
        if (this.isCharging) {
          this.chargeRatio = Math.min(1.0, this.chargeRatio + (dt * atkSpdMult) / CONFIG.WIND_CUTTER_CHARGE_TIME);
          this._windChargeWispTimer -= dt;
          if (this._windChargeWispTimer <= 0 && vfx && vfx.spawnWindWisp) {
            this._windChargeWispTimer = 0.075;
            const gatherCenter = this.getEyePosition().addScaledVector(dir, 1.15).add(new THREE.Vector3(0, -0.14, 0));
            const randAng = Math.random() * Math.PI * 2;
            const spread = 0.95 + this.chargeRatio * 0.75;
            const startPt = gatherCenter.clone()
              .addScaledVector(right, Math.cos(randAng) * spread)
              .add(new THREE.Vector3(0, Math.sin(randAng) * 0.45, 0));
            const inDir = new THREE.Vector3().subVectors(gatherCenter, startPt).normalize();
            const wCols = getThemeColors(this.theme);
            vfx.spawnWindWisp(startPt, inDir, Math.random() < 0.5 ? 0xd1fae5 : wCols.mid, {
              length: 0.75,
              width: 0.09,
              speed: 7.5,
              life: 0.14,
              jitter: 0.08,
              opacity: 0.52,
            });
          }
          if (this.chargeRatio >= 1.0 && !this.chargeReadyNotified) {
            this.chargeReadyNotified = true;
            if (this.isLocalPlayer) sound.playChargeReady();
          }
        }
      } else if (this.isCharging) {
        const ratio = this.chargeRatio;
        this.isCharging = false;
        this.chargeRatio = 0;
        this.chargeReadyNotified = false;

        if (ratio >= CONFIG.WIND_CUTTER_MIN_CHARGE && this.energy >= CONFIG.WIND_CUTTER_COST * ratio) {
          this.energy = Math.max(0, this.energy - CONFIG.WIND_CUTTER_COST * ratio);
          this.beamCooldown = CONFIG.WIND_CUTTER_COOLDOWN;

          const spawnPos = this.getEyePosition()
            .addScaledVector(dir, 1.15)
            .add(new THREE.Vector3(0, -0.08, 0));
          const cSeed = Math.floor(Math.random() * 999999) + 1;
          projectiles.spawnWindCutter(this, spawnPos, dir, ratio, { seed: cSeed, isRemote: false });
          sound.playWindCutter(ratio);
          if (this.fpRig) this.fpRig.triggerRightRecoil();
          if (callbacks && callbacks.onWindCutterFire) {
            callbacks.onWindCutterFire(this, spawnPos, dir, ratio, cSeed);
          }
        }
      }

      // E: 旋風発生（前方へ進む竜巻：敵の通常攻撃をランダム方向へ弾き返し＋接触10ダメ＆浮かせ）
      if (cmd.skill1Pressed && !this.isCharging && this.homingCooldown <= 0 && this.energy >= CONFIG.WIND_TORNADO_COST && windConstructs) {
        this.energy -= CONFIG.WIND_TORNADO_COST;
        this.homingCooldown = CONFIG.WIND_TORNADO_COOLDOWN;
        this.homingFiredSeq += 1;

        const fwd = this.getForwardHorizontal();
        windConstructs.spawnTornado(this, this.position.clone(), fwd, physics, vfx, sound, callbacks);
        if (this.fpRig) this.fpRig.triggerLeftRecoil();
      }
      return;
    }

    // =========================================================================
    // 森属性（FOREST）の LMB（完全セミオート） / RMB（ズーム強弓） / E（毒矢）
    // =========================================================================
    if (this.elementId === 'forest') {
      const upVec = new THREE.Vector3(0, 1, 0);

      // LMB: 溜めなし速射矢（長押し連射不可：cmd.firePressed のみ受付・最小CD 0.26s で連打ツール対策）
      if (cmd.firePressed && !this.isCharging && this.boltCooldown <= 0 && this.energy >= CONFIG.FOREST_ARROW_COST) {
        this.energy -= CONFIG.FOREST_ARROW_COST;
        this.boltCooldown = CONFIG.FOREST_ARROW_INTERVAL;
        this.boltFiredSeq += 1;

        const isTriple = this.forestBuffTimer > 0;
        const spawnPos = this.getEyePosition()
          .addScaledVector(dir, 1.08)
          .addScaledVector(right, 0.16)
          .add(new THREE.Vector3(0, -0.10, 0));
        const baseSeed = Math.floor(Math.random() * 999999) + 1;
        const volleyId = isTriple ? `v_${this.id}_${this._volleySeq++}_${baseSeed}` : null;
        const spreadAngles = isTriple ? [-CONFIG.FOREST_BUFF_SPREAD_RAD, 0, CONFIG.FOREST_BUFF_SPREAD_RAD] : [0];

        for (let sIdx = 0; sIdx < spreadAngles.length; sIdx++) {
          const ang = spreadAngles[sIdx];
          const shotDir = ang === 0 ? dir.clone() : dir.clone().applyAxisAngle(upVec, ang).normalize();
          const aSeed = ((baseSeed + sIdx * 37) >>> 0);
          projectiles.spawnForestArrow(this, spawnPos, shotDir, {
            mode: 'quick',
            seed: aSeed,
            volleyId,
            isRemote: false,
          });
          if (callbacks && callbacks.onForestArrowFire) {
            callbacks.onForestArrowFire(this, 'quick', spawnPos, shotDir, 1.0, aSeed, volleyId);
          }
        }
        sound.playBowShot(isTriple);
        if (this.fpRig) {
          if (this.fpRig.triggerBowSnapShot) this.fpRig.triggerBowSnapShot(false);
          else this.fpRig.triggerLeftRecoil();
        }
      }

      // RMB: 強弓狙撃（長押しチャージ中ズーム＆空中ホバー対応・高弾速高火力）
      if ((cmd.chargeHeld || cmd.chargePressed) && this.beamCooldown <= 0) {
        if (!this.isCharging && this.energy >= CONFIG.FOREST_SNIPE_COST * 0.5) {
          this.isCharging = true;
          this.chargeRatio = 0;
          this.chargeReadyNotified = false;
        }
        if (this.isCharging) {
          this.chargeRatio = Math.min(1.0, this.chargeRatio + dt / CONFIG.FOREST_SNIPE_CHARGE_TIME);
          if (this.chargeRatio >= 1.0 && !this.chargeReadyNotified) {
            this.chargeReadyNotified = true;
            if (this.isLocalPlayer) sound.playChargeReady();
          }
        }
      } else if (this.isCharging) {
        const ratio = this.chargeRatio;
        this.isCharging = false;
        this.chargeRatio = 0;
        this.chargeReadyNotified = false;

        if (ratio >= CONFIG.FOREST_SNIPE_MIN_CHARGE && this.energy >= CONFIG.FOREST_SNIPE_COST * ratio) {
          this.energy = Math.max(0, this.energy - CONFIG.FOREST_SNIPE_COST * ratio);
          this.beamCooldown = CONFIG.FOREST_SNIPE_COOLDOWN;

          const spawnPos = this.getEyePosition()
            .addScaledVector(dir, 1.12)
            .addScaledVector(right, 0.14)
            .add(new THREE.Vector3(0, -0.08, 0));
          const sSeed = Math.floor(Math.random() * 999999) + 1;
          projectiles.spawnForestArrow(this, spawnPos, dir, {
            mode: 'snipe',
            chargeRatio: ratio,
            seed: sSeed,
            isRemote: false,
          });
          sound.playSnipeArrow(ratio);
          if (this.fpRig) {
            if (this.fpRig.triggerBowRelease) this.fpRig.triggerBowRelease(ratio);
            else this.fpRig.triggerRightRecoil();
          }
          if (callbacks && callbacks.onForestArrowFire) {
            callbacks.onForestArrowFire(this, 'snipe', spawnPos, dir, ratio, sSeed, null);
          }
        }
      }

      // E: 毒矢（押した瞬間に即発射・直撃8＋スリップ毒24・HP1止め）
      if (cmd.skill1Pressed && !this.isCharging && this.homingCooldown <= 0 && this.energy >= CONFIG.FOREST_POISON_COST) {
        this.energy -= CONFIG.FOREST_POISON_COST;
        this.homingCooldown = CONFIG.FOREST_POISON_COOLDOWN;
        this.homingFiredSeq += 1;

        const spawnPos = this.getEyePosition()
          .addScaledVector(dir, 1.08)
          .addScaledVector(right, 0.16)
          .add(new THREE.Vector3(0, -0.10, 0));
        const pSeed = Math.floor(Math.random() * 999999) + 1;
        projectiles.spawnForestArrow(this, spawnPos, dir, {
          mode: 'poison',
          seed: pSeed,
          isRemote: false,
        });
        sound.playPoisonArrow();
        if (this.fpRig) {
          if (this.fpRig.triggerBowSnapShot) this.fpRig.triggerBowSnapShot(true);
          else this.fpRig.triggerLeftRecoil();
        }
        if (callbacks && callbacks.onForestArrowFire) {
          callbacks.onForestArrowFire(this, 'poison', spawnPos, dir, 1.0, pSeed, null);
        }
      }
      return;
    }

    // =========================================================================
    // 岩属性（EARTH）の LMB / RMB（Q / E はセクション1で処理済み）
    // =========================================================================
    if (this.elementId === 'earth') {
      if (this.rockRushEndlag > 0) return;

      // LMB: 重力付き巨大ボクセル岩投擲（遅いが20ダメ高火力）
      if ((cmd.fireHeld || cmd.firePressed) && !this.isCharging && this.boltCooldown <= 0 && this.energy >= CONFIG.EARTH_BOULDER_COST) {
        this.energy -= CONFIG.EARTH_BOULDER_COST;
        this.boltCooldown = CONFIG.EARTH_BOULDER_INTERVAL;
        this.boltFiredSeq += 1;
        const spawnPos = this.getEyePosition()
          .addScaledVector(dir, 1.35)
          .addScaledVector(right, -0.2)
          .add(new THREE.Vector3(0, -0.06, 0));
        const bSeed = Math.floor(Math.random() * 999999) + 1;
        projectiles.spawnEarthBoulder(this, spawnPos, dir, { seed: bSeed, isRemote: false });
        sound.playBoulderThrow();
        if (this.fpRig) this.fpRig.triggerLeftRecoil();
        if (callbacks && callbacks.onBoulderFire) {
          callbacks.onBoulderFire(this, spawnPos, dir, bSeed);
        }
      }

      // RMB: 長押しチャージ式・岩グローブ飛びつき殴打（空中ターゲットもロックオン追撃！）
      if ((cmd.chargeHeld || cmd.chargePressed) && this.beamCooldown <= 0) {
        if (!this.isCharging && this.energy >= CONFIG.EARTH_RUSH_COST * 0.5) {
          this.isCharging = true;
          this.chargeRatio = 0;
          this.chargeReadyNotified = false;
        }
        if (this.isCharging) {
          this.chargeRatio = Math.min(1.0, this.chargeRatio + dt / CONFIG.EARTH_RUSH_CHARGE_TIME);
          if (this.chargeRatio >= 1.0 && !this.chargeReadyNotified) {
            this.chargeReadyNotified = true;
            if (this.isLocalPlayer) sound.playChargeReady();
          }
        }
      } else if (this.isCharging) {
        const ratio = this.chargeRatio;
        this.isCharging = false;
        this.chargeRatio = 0;
        this.chargeReadyNotified = false;

        if (ratio >= CONFIG.EARTH_RUSH_MIN_CHARGE && this.energy >= CONFIG.EARTH_RUSH_COST * ratio) {
          this.energy = Math.max(0, this.energy - CONFIG.EARTH_RUSH_COST * ratio);
          this.beamCooldown = CONFIG.EARTH_RUSH_COOLDOWN;

          const maxDist = THREE.MathUtils.lerp(CONFIG.EARTH_RUSH_MIN_DIST, CONFIG.EARTH_RUSH_MAX_DIST, ratio);
          const lockTarget = this._pickRockRushTarget(dir, opponent, allFighters, Math.min(CONFIG.EARTH_RUSH_LOCK_RANGE, maxDist + 4.0));
          const rushDir = lockTarget
            ? new THREE.Vector3().subVectors(lockTarget.getCenterPosition(), this.getCenterPosition()).normalize()
            : dir.clone().normalize();

          this.isRockRushing = true;
          this.isHovering = false;
          this.isWallRunning = false;
          this.isSliding = false;
          this.onGround = false;
          this.rockRushDir.copy(rushDir);
          this.rockRushRemainingDist = maxDist;
          this.rockRushRatio = ratio;
          this.rockRushHitIds.clear();
          this.rockRushSeed = Math.floor(Math.random() * 999999) + 1;

          const rushCols = getThemeColors(this.theme);
          vfx.spawnShockRing(this.getCenterPosition(), rushDir, rushCols.mid, 0.35, 3.0, 0.25);
          vfx.spawnSparks(this.getCenterPosition(), rushCols.spark, 16, 11, 0.12);
          sound.playRockRush(ratio);
          if (callbacks && callbacks.onRockRush) {
            callbacks.onRockRush(this, this.getCenterPosition(), rushDir, ratio);
          }
        }
      }
      return;
    }

    // =========================================================================
    // 蒼穹属性（AETHER）の LMB / RMB / E（v20 と完全同一）
    // =========================================================================
    if ((cmd.fireHeld || cmd.firePressed) && !this.isCharging && !this.isBarrierActive && this.boltCooldown <= 0 && this.energy >= CONFIG.BOLT_COST) {
      this.energy -= CONFIG.BOLT_COST;
      this.boltCooldown = CONFIG.BOLT_INTERVAL;
      this.boltFiredSeq += 1;
      const spawnPos = this.getEyePosition()
        .addScaledVector(dir, 0.95)
        .addScaledVector(right, -0.22)
        .add(new THREE.Vector3(0, -0.14, 0));
      projectiles.spawnMagicBolt(this, spawnPos, dir, bestTarget);
      sound.playMagicBolt(this.isLocalPlayer);
      if (this.fpRig) this.fpRig.triggerLeftRecoil();
      if (callbacks && callbacks.onBoltFire) {
        callbacks.onBoltFire(this, spawnPos, dir, bestTarget);
      }
    }

    if ((cmd.chargeHeld || cmd.chargePressed) && !this.isBarrierActive && this.beamCooldown <= 0) {
      if (!this.isCharging && this.energy >= CONFIG.BEAM_COST * 0.5) {
        this.isCharging = true;
        this.chargeRatio = 0;
        this.chargeReadyNotified = false;
      }
      if (this.isCharging) {
        this.chargeRatio = Math.min(1.0, this.chargeRatio + dt / CONFIG.BEAM_CHARGE_TIME);
        if (this.chargeRatio >= 1.0 && !this.chargeReadyNotified) {
          this.chargeReadyNotified = true;
          if (this.isLocalPlayer) sound.playChargeReady();
        }
      }
    } else if (this.isCharging) {
      const ratio = this.chargeRatio;
      this.isCharging = false;
      this.chargeRatio = 0;
      this.chargeReadyNotified = false;

      if (ratio >= CONFIG.BEAM_MIN_CHARGE && this.energy >= CONFIG.BEAM_COST * ratio) {
        this.energy = Math.max(0, this.energy - CONFIG.BEAM_COST * ratio);
        this.beamCooldown = CONFIG.BEAM_COOLDOWN;

        const muzzlePos = this.getEyePosition()
          .addScaledVector(dir, 1.0)
          .addScaledVector(right, 0.2)
          .add(new THREE.Vector3(0, -0.1, 0));

        const beamSeed = Math.floor(Math.random() * 1000000) + 1;
        projectiles.fireChargeBeam(
          this,
          allFighters || (opponent ? [opponent] : []),
          muzzlePos,
          dir,
          ratio,
          physics,
          stage,
          vfx,
          sound,
          callbacks,
          { seed: beamSeed, isRemote: false }
        );

        this.velocity.addScaledVector(dir, -(4.5 + ratio * 5.0));
        if (this.fpRig) this.fpRig.triggerRightRecoil();
        if (callbacks && callbacks.onBeamFire) {
          callbacks.onBeamFire(ratio, muzzlePos, dir, this, beamSeed);
        }
      }
    }

    if (cmd.skill1Pressed && !this.isBarrierActive && this.homingCooldown <= 0 && this.energy >= CONFIG.HOMING_COST) {
      this.energy -= CONFIG.HOMING_COST;
      this.homingCooldown = CONFIG.HOMING_COOLDOWN;
      this.homingFiredSeq += 1;
      const origin = this.getEyePosition().addScaledVector(dir, 0.7);
      projectiles.spawnHomingVolley(this, bestTarget, origin, dir, right);
      sound.playHomingVolley();
      if (this.fpRig) this.fpRig.triggerLeftRecoil();
      if (callbacks && callbacks.onHomingFire) {
        callbacks.onHomingFire(this, origin, dir, right, bestTarget);
      }
    }
  }

  /**
   * 闇属性Q「深淵解放」の終了処理（時間切れ・Q再押し任意解除・HP1強制終了の共通経路）
   */
  _endDarkAwaken(reason, sound, callbacks) {
    this.darkBuffTimer = 0;
    this.barrierCooldown = CONFIG.DARK_BUFF_COOLDOWN;
    this.darkComboStep = 0;
    this.darkScytheHoldTimer = 0;
    // 提案B：終了時に闇のピストルが自動で9発フル装填で再構築される
    this.darkPistolAmmo = CONFIG.DARK_PISTOL_MAG_SIZE;
    this.darkReloadTimer = 0;

    if (this.isLocalPlayer) {
      if (reason === 'manual') {
        if (sound && sound.playDarkAwakenCancel) sound.playDarkAwakenCancel();
        if (callbacks && callbacks.onCallout) callbacks.onCallout('ABYSS RELEASED', false, 700);
      } else if (reason === 'hp_limit') {
        if (sound && sound.playDarkAwakenCancel) sound.playDarkAwakenCancel();
        if (callbacks && callbacks.onCallout) callbacks.onCallout('SOUL DEPLETED! (AWAKEN END)', false, 1000);
      } else {
        if (sound && sound.playDarkReloadComplete) sound.playDarkReloadComplete();
      }
    }
  }

  /**
   * 闇属性Q「深淵解放」の命削りHP消費（案①：最低HP1で踏みとどまり、HP1到達で覚醒を強制終了）
   * 提案A：通常被弾と混同しない専用の紫黒鼓動SE＆HPバー・画面端紫フラッシュを発火
   */
  _consumeDarkSoulHp(amount, isActivation, sound, callbacks) {
    if (amount <= 0) return;
    if (!this.invincible && this.hp > 1) {
      const actual = Math.min(this.hp - 1, amount);
      this.hp = Math.max(1, this.hp - actual);
    }
    if (this.isLocalPlayer && sound && sound.playDarkSoulDrain) {
      sound.playDarkSoulDrain(isActivation);
    }
    if (callbacks && callbacks.onDarkSoulDrain) {
      callbacks.onDarkSoulDrain(this, amount, isActivation);
    }
    // 案①：HP1に到達した瞬間にQ覚醒を強制終了し、ノーリスク振り放題を防止
    if (!this.invincible && this.hp <= 1 && this.darkBuffTimer > 0) {
      this._endDarkAwaken('hp_limit', sound, callbacks);
    }
  }

  /**
   * 氷刀を鞘へ納刀する（未使用1.6秒経過・クナイ投擲・フックエイム時に自動発動＋提案A鯉口SE）
   */
  _sheatheIceKatana(sound) {
    if (!this.iceKatanaDrawn) return;
    this.iceKatanaDrawn = false;
    this.iceKatanaIdleTimer = 0;
    this.iceComboStep = 0;
    if (this.fpRig && this.fpRig.triggerIceSheathe) {
      this.fpRig.triggerIceSheathe();
    }
    if (this.isLocalPlayer && sound && sound.playIceSheathe) {
      sound.playIceSheathe();
    }
  }

  /**
   * Q「ドロン」（氷霧隠れ）の解除：攻撃・被弾・時間切れのいずれでも確実に解除し、8.0秒CDを開始
   */
  _breakIceStealth(reason, vfx, sound, callbacks) {
    if (reason !== 'expire' && !this.isStealthed && this.iceStealthTimer <= 0) return;
    this.isStealthed = false;
    this.iceStealthTimer = 0;
    this.barrierCooldown = Math.max(this.barrierCooldown, CONFIG.ICE_STEALTH_COOLDOWN);

    const iCols = getThemeColors(this.theme);
    if (vfx && vfx.spawnIceDronSmoke) {
      vfx.spawnIceDronSmoke(this.getCenterPosition(), iCols);
    }
    if (sound && sound.playIceDron) sound.playIceDron(false);
    if (callbacks && callbacks.onIceStealth) {
      callbacks.onIceStealth(this, false, this.getCenterPosition());
    }
  }

  /**
   * 毒状態の付与（効果時間リセット・スタック重複なし・オンライン時は damage_hit 経由で被弾側権威で進行）
   */
  applyPoison(attacker, vfx, sound, callbacks, opts = {}) {
    if (attacker && attacker !== this && this.team && this.team !== 'solo' && attacker.team === this.team) {
      return;
    }
    if (this.hp <= 0) return;

    const isOnline = Boolean(callbacks && callbacks.isOnlineMatch);
    if (isOnline && (!this.isLocalPlayer || !opts.fromDamageHitEvent)) {
      return;
    }

    const wasPoisoned = this.poisonTimer > 0;
    this.poisonTimer = CONFIG.FOREST_POISON_DURATION;
    if (!wasPoisoned) {
      this.poisonTickTimer = CONFIG.FOREST_POISON_TICK_INTERVAL;
    }
    this.poisonAttacker = attacker || null;

    if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
      callbacks.onCallout('POISONED! (SLIP DMG)', false);
    }
    if (callbacks && callbacks.onPoisonApply) {
      callbacks.onPoisonApply(this, attacker);
    }
  }

  /**
   * 雷Q「帯電装填」の麻痺デバフ付与（3.0秒・移動0.5倍＆エアダッシュ飛距離0.6倍・オンライン時はdamage_hit経由で被弾側権威）
   */
  applyParalyze(attacker, vfx, sound, callbacks, opts = {}) {
    if (attacker && attacker !== this && this.team && this.team !== 'solo' && attacker.team === this.team) {
      return;
    }
    if (this.hp <= 0) return;

    const isOnline = Boolean(callbacks && callbacks.isOnlineMatch);
    if (isOnline && (!this.isLocalPlayer || !opts.fromDamageHitEvent)) {
      return;
    }

    this.paralyzeTimer = CONFIG.LIGHTNING_PARALYZE_DURATION;
    this.paralyzeVfxTimer = 0;

    if (this.isLocalPlayer) {
      if (sound && sound.playParalyzeZap) sound.playParalyzeZap();
      if (callbacks && callbacks.onCallout) {
        callbacks.onCallout('PARALYZED! (SLOW)', false, 1100);
      }
    }
    if (vfx) {
      vfx.spawnSparks(this.getCenterPosition(), 0xfef08a, 10, 9.5, 0.11, 2);
      vfx.spawnSparks(this.getCenterPosition(), 0x38bdf8, 8, 8.5, 0.10, 2);
    }
  }

  /**
   * 野獣RMB（大蛇の鞭）の猛毒スリップ付与（2ダメ×5回＝10ダメ・非致死HP1残存・オンライン時は被弾側権威）
   */
  applyVenom(attacker, vfx, sound, callbacks, opts = {}) {
    if (attacker && attacker !== this && this.team && this.team !== 'solo' && attacker.team === this.team) {
      return;
    }
    if (this.hp <= 0) return;

    const isOnline = Boolean(callbacks && callbacks.isOnlineMatch);
    if (isOnline && (!this.isLocalPlayer || !opts.fromDamageHitEvent)) {
      return;
    }

    this.venomTicksRemaining = CONFIG.BEAST_VENOM_TICK_COUNT;
    this.venomTickTimer = CONFIG.BEAST_VENOM_TICK_INTERVAL;
    this.venomVfxTimer = 0;
    this.venomAttacker = attacker || null;

    if (this.isLocalPlayer && callbacks && callbacks.onCallout) {
      callbacks.onCallout('VENOM BITE! (SLIP DMG)', false, 950);
    }
  }

  receiveMagicDamage(attacker, damage, knockbackVec, hitPoint, vfx, sound, callbacks, isHeavy = false, opts = {}) {
    // 2v2 同チーム誤射（フレンドリーファイア）を無効化
    if (attacker && attacker !== this && this.team && this.team !== 'solo' && attacker.team === this.team) {
      return;
    }

    const isOnline = Boolean(callbacks && callbacks.isOnlineMatch);
    const themeCols = getThemeColors(this.theme);

    if (isOnline) {
      // 【ケース1：自端末で「自分の攻撃」がリモート敵に命中】
      // Favor the Shooter（攻撃側ヒット判定）：一意 hitId 付き damage_hit を被弾側へ送信する
      if (!this.isLocalPlayer && attacker && attacker.isLocalPlayer) {
        sound.playMagicHit(isHeavy);
        vfx.spawnSparks(hitPoint, isHeavy ? 0xfef08a : themeCols.spark, isHeavy ? 22 : 12, 11, 0.13);
        if (this.tpMesh) this.tpMesh.triggerHurtFlash();
        if (!opts.skipOnlineHitEmit && callbacks && callbacks.onRemoteDamageHit) {
          callbacks.onRemoteDamageHit(
            this,
            attacker,
            damage,
            knockbackVec,
            hitPoint,
            isHeavy,
            Boolean(opts.applyPoison),
            Boolean(opts.applyParalyze),
            Boolean(opts.applyVenom)
          );
        }
        return;
      }

      // 【ケース2：自端末で「リモート弾」がローカル自機に触れただけ（未確定）】
      // 二重ダメージ・ラグズレ誤被弾を防ぐため、実際のHP減算は攻撃側から届く damage_hit 受信時のみ実行する
      if (this.isLocalPlayer && !opts.fromDamageHitEvent && !opts.isEnvironmental) {
        return;
      }

      // 【ケース3：3〜4人戦でリモート同士の攻撃を傍観しているとき】
      if (!this.isLocalPlayer) {
        sound.playMagicHit(isHeavy);
        vfx.spawnSparks(hitPoint, isHeavy ? 0xfef08a : themeCols.spark, isHeavy ? 18 : 10, 10, 0.12);
        if (this.tpMesh) this.tpMesh.triggerHurtFlash();
        return;
      }
    }

    // 【オフライン戦 / オンラインで自機が damage_hit または環境ダメージを受理】
    // 爆裂Qアルティメット詠唱中：被ダメージ75%カット＆硬直位置を維持
    if (this.isBlastUltChanneling) {
      const reduced = this.invincible ? 0 : Math.max(1, Math.round(damage * CONFIG.BLAST_ULT_DAMAGE_REDUCE_MULT));
      this.hp = Math.max(0, this.hp - reduced);
      sound.playGuardBlock();
      vfx.spawnSparks(hitPoint, 0xfef08a, 14, 10, 0.12);
      if (this.tpMesh) this.tpMesh.triggerHurtFlash();
      if (callbacks && callbacks.onDamage) callbacks.onDamage(this, attacker, reduced, false, hitPoint);
      return;
    }

    // ビーストモードRMB右手ガード：前方からの攻撃を90%カット（背後からの攻撃は貫通！）
    if (this.isBeastMode && this.isBeastGuarding) {
      let fromFront = true;
      if (hitPoint) {
        const toHit = new THREE.Vector3(hitPoint.x - this.position.x, 0, hitPoint.z - this.position.z);
        if (toHit.lengthSq() > 0.01) {
          const fwdH = this.getForwardHorizontal();
          fromFront = toHit.normalize().dot(fwdH) > -0.15;
        }
      }
      if (fromFront) {
        const reduced = this.invincible ? 0 : Math.max(1, Math.round(damage * CONFIG.BEAST_ULT_GUARD_DMG_MULT));
        this.hp = Math.max(0, this.hp - reduced);
        if (knockbackVec) this.velocity.addScaledVector(knockbackVec, 0.25);
        sound.playGuardBlock();
        vfx.spawnSparks(hitPoint, 0xfef08a, 16, 11, 0.12);
        if (this.fpRig && this.fpRig.triggerBeastGuardImpact) this.fpRig.triggerBeastGuardImpact();
        if (callbacks && callbacks.onGuard) callbacks.onGuard(this, attacker, reduced, isHeavy, hitPoint, false);
        return;
      }
    }

    // Q純粋防御バリア（蒼穹：75%カット・ノックバック軽減）
    if (this.isBarrierActive) {
      const reduced = this.invincible ? 0 : Math.max(1, Math.round(damage * CONFIG.BARRIER_GUARD_DAMAGE_MULT));
      this.hp = Math.max(0, this.hp - reduced);
      if (knockbackVec) this.velocity.addScaledVector(knockbackVec, 0.35);
      sound.playGuardBlock();
      vfx.spawnSparks(hitPoint, themeCols.mid, 12, 8.5, 0.11);
      if (callbacks && callbacks.onGuard) callbacks.onGuard(this, attacker, reduced, isHeavy, hitPoint, false);
      return;
    }

    // 雷RMB雷槍ガード（75%カット・ノックバックや衝撃はしっかり受ける・提案B高圧放電スパーク演出）
    if (this.isLightningGuarding) {
      const reduced = this.invincible ? 0 : Math.max(1, Math.round(damage * CONFIG.LIGHTNING_GUARD_DAMAGE_MULT));
      this.hp = Math.max(0, this.hp - reduced);
      if (knockbackVec) this.velocity.add(knockbackVec);
      if (isHeavy) this.velocity.y = Math.max(this.velocity.y, 4.0);
      this.lightningGuardSparkSeq += 1;
      if (sound && sound.playLightningGuardSpark) sound.playLightningGuardSpark();
      else sound.playGuardBlock();
      vfx.spawnSparks(hitPoint, 0xfef08a, 18, 12.5, 0.13);
      vfx.spawnSparks(hitPoint, themeCols.mid, 10, 9.5, 0.11);
      if (this.fpRig && this.fpRig.triggerLightningGuardSpark) {
        this.fpRig.triggerLightningGuardSpark();
      }
      if (callbacks && callbacks.onGuard) callbacks.onGuard(this, attacker, reduced, isHeavy, hitPoint, true);
      return;
    }

    if (this.isStealthed) {
      this._breakIceStealth('damaged', vfx, sound, callbacks);
    }
    const finalDmg = this.isBeastMode ? Math.max(1, Math.round(damage * CONFIG.BEAST_ULT_PASSIVE_DMG_MULT)) : damage;
    if (!this.invincible) {
      this.hp = Math.max(0, this.hp - finalDmg);
      if (knockbackVec) this.velocity.addScaledVector(knockbackVec, this.isBeastMode ? 0.55 : 1.0);
      if (isHeavy) this.velocity.y = Math.max(this.velocity.y, this.isBeastMode ? 2.4 : 4.0);
    }
    sound.playMagicHit(isHeavy);
    vfx.spawnSparks(hitPoint, isHeavy ? 0xfef08a : themeCols.spark, isHeavy ? 22 : 12, 11, 0.13);
    if (this.tpMesh) this.tpMesh.triggerHurtFlash();
    if (opts.applyPoison && this.hp > 0) {
      this.applyPoison(attacker, vfx, sound, callbacks, { fromDamageHitEvent: Boolean(opts.fromDamageHitEvent) });
    }
    if (opts.applyParalyze && this.hp > 0) {
      this.applyParalyze(attacker, vfx, sound, callbacks, { fromDamageHitEvent: Boolean(opts.fromDamageHitEvent) });
    }
    if (opts.applyVenom && this.hp > 0) {
      this.applyVenom(attacker, vfx, sound, callbacks, { fromDamageHitEvent: Boolean(opts.fromDamageHitEvent) });
    }
    if (callbacks && callbacks.onDamage) callbacks.onDamage(this, attacker, finalDmg, isHeavy, hitPoint);
  }

  /**
   * 爆裂属性の自爆ダメージ処理（最低HP 1 で耐える＋提案A：ロケットジャンプ推進！）
   */
  receiveSelfBlastDamage(damage, knockbackVec, hitPoint, vfx, sound, callbacks) {
    if (this.hp <= 0) return;
    if (!this.invincible && damage > 0) {
      this.hp = Math.max(1, this.hp - damage);
    }
    if (knockbackVec) {
      this.onGround = false;
      this.isSliding = false;
      this.velocity.add(knockbackVec);
    }
    if (vfx && hitPoint) {
      vfx.spawnSparks(hitPoint, 0xfb923c, 8, 8, 0.11);
    }
    if (callbacks && callbacks.onDamage && damage > 0) {
      callbacks.onDamage(this, this, damage, false, hitPoint);
    }
  }
}

