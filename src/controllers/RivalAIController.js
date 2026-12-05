import * as THREE from 'three';
import { CONFIG } from '../config.js';

const DIFFICULTY_PRESETS = {
  training: {
    name: 'TRAINING DUMMY',
    aimJitter: 0.15,
    aimLerp: 5.2,
    leadFactor: 0.2,
    guardChance: 0.14,
    evadeChance: 0.24,
    clashChance: 0.24,
    airDashRate: 0.42,
    beamFreq: 0.014,
    homingFreq: 0.011,
    burstMin: 3,
    burstMax: 5,
    pauseMin: 0.85,
    pauseMax: 1.45,
    chargeHoldExtra: 0.2,
  },
  normal: {
    name: 'ARCANE DISCIPLE',
    aimJitter: 0.24,
    aimLerp: 3.6,
    leadFactor: 0.1,
    guardChance: 0.06,
    evadeChance: 0.12,
    clashChance: 0.12,
    airDashRate: 0.24,
    beamFreq: 0.008,
    homingFreq: 0.007,
    burstMin: 2,
    burstMax: 4,
    pauseMin: 1.15,
    pauseMax: 1.85,
    chargeHoldExtra: 0.28,
  },
  rival: {
    name: 'CRIMSON ARCHMAGE',
    aimJitter: 0.15,
    aimLerp: 5.2,
    leadFactor: 0.2,
    guardChance: 0.14,
    evadeChance: 0.24,
    clashChance: 0.24,
    airDashRate: 0.42,
    beamFreq: 0.014,
    homingFreq: 0.011,
    burstMin: 3,
    burstMax: 5,
    pauseMin: 0.85,
    pauseMax: 1.45,
    chargeHoldExtra: 0.2,
  },
  master: {
    name: 'ECLIPSE SOVEREIGN',
    aimJitter: 0.08,
    aimLerp: 7.4,
    leadFactor: 0.34,
    guardChance: 0.28,
    evadeChance: 0.42,
    clashChance: 0.44,
    airDashRate: 0.68,
    beamFreq: 0.024,
    homingFreq: 0.017,
    burstMin: 4,
    burstMax: 6,
    pauseMin: 0.55,
    pauseMax: 0.95,
    chargeHoldExtra: 0.1,
  },
};

/**
 * 人間らしい隙と反応速度に再調整したライバルAI
 * - 飛来弾1発につき1回だけ（WeakSet）回避／反射を抽選し、毎フレーム抽選による超反応バグを根絶
 * - プレイヤーのチャージに対しても1詠唱につき1回だけリアクション抽選を行う
 * - 通常攻撃はバースト射撃＋小休止を挟み、プレイヤーが攻め込みやすいリズムを作る
 */
export class RivalAIController {
  constructor(difficulty = 'rival') {
    this.setDifficulty(difficulty);
    this.strafeDir = 1;
    this.strafeTimer = 0;
    this.jumpCooldown = 0;
    this.aiChargeGoal = 0;
    this.aiChargeReleaseDelay = 0;
    this.aiHoldingCharge = false;
    this.barrierHoldTimer = 0;
    this.aiLightningGuardTimer = 0;
    this.currentYaw = Math.PI;
    this.currentPitch = 0;

    // 毎フレーム超反応バグを防ぐ1回限り評価トラッカー
    this.evaluatedProjectiles = new WeakSet();
    this.reactedToOpponentCharge = false;

    // バースト射撃＆人間らしい休止タイマー
    this.burstTimer = 0.65;
    this.burstPauseTimer = 0.45;
    this.diffKey = difficulty;
    this.trainingAttackActive = false; // TRAININGモード時: false=完全停止 / true=攻撃モード(Iキー切替)
  }

  setDifficulty(diffKey) {
    this.diffKey = diffKey;
    this.profile = DIFFICULTY_PRESETS[diffKey] || DIFFICULTY_PRESETS.rival;
    if (diffKey === 'training') {
      this.trainingAttackActive = false;
    }
  }

  setTrainingAttackActive(flag) {
    this.trainingAttackActive = !!flag;
    if (!this.trainingAttackActive) {
      this.aiHoldingCharge = false;
      this.barrierHoldTimer = 0;
      this.burstTimer = 0;
      this.burstPauseTimer = 0.45;
    }
  }

  getDisplayName() {
    return this.profile.name;
  }

  reset(yaw) {
    this.currentYaw = yaw;
    this.currentPitch = 0;
    this.strafeTimer = 1.0;
    this.jumpCooldown = 0.4;
    this.aiChargeGoal = 0;
    this.aiChargeReleaseDelay = 0;
    this.aiHoldingCharge = false;
    this.barrierHoldTimer = 0;
    this.aiLightningGuardTimer = 0;
    this.evaluatedProjectiles = new WeakSet();
    this.reactedToOpponentCharge = false;
    this.burstTimer = 0;
    this.burstPauseTimer = 0.75; // 開幕直後に即撃ちしない自然な間合い
  }

  sampleCommand(self, opponent, dt, projectiles, physics, stage = null) {
    const cmd = {
      moveForward: 0,
      moveRight: 0,
      yaw: this.currentYaw,
      pitch: this.currentPitch,
      jump: false,
      jumpPressed: false,
      dashPressed: false,
      slide: false,
      fireHeld: false,
      firePressed: false,
      chargeHeld: false,
      chargePressed: false,
      skill1Pressed: false,
      barrierHeld: false,
      barrierPressed: false,
    };

    if (!opponent || opponent.hp <= 0 || self.hp <= 0) return cmd;

    // トレーニングモードの停止状態（Iキーで攻撃状態と切替可能）：その場で一切動かず待機
    if (this.diffKey === 'training' && !this.trainingAttackActive) {
      cmd.yaw = this.currentYaw;
      cmd.pitch = 0;
      return cmd;
    }

    this.strafeTimer -= dt;
    this.jumpCooldown -= dt;
    if (this.barrierHoldTimer > 0) this.barrierHoldTimer -= dt;

    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.1 + Math.random() * 1.4;
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    // 相手がQ「ドロン」で透明中はAIも視認を失い、周囲を警戒しながら移動する（狙い撃ち防止）
    if (opponent.isStealthed) {
      this.aiHoldingCharge = false;
      this.currentYaw = this._lerpAngle(this.currentYaw, this.currentYaw + this.strafeDir * 1.45 * dt, 1.0);
      this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, 0, Math.min(1, 5 * dt));
      cmd.yaw = this.currentYaw;
      cmd.pitch = this.currentPitch;
      cmd.moveRight = this.strafeDir * 0.75;
      cmd.moveForward = 0.25;
      return cmd;
    }

    // エイム計算（追従速度と偏差を抑え、適度にブレる人間味のある狙い）
    const myEye = self.getEyePosition();
    const oppCenter = opponent.getCenterPosition();
    const dist = myEye.distanceTo(oppCenter);
    const leadTime = Math.min(0.32, dist / 64.0);
    const aimTarget = oppCenter.clone().addScaledVector(opponent.velocity, leadTime * this.profile.leadFactor);
    const toTarget = new THREE.Vector3().subVectors(aimTarget, myEye);
    const horizDist = Math.hypot(toTarget.x, toTarget.z);

    const tSec = performance.now() * 0.0022;
    const jitterYaw = (Math.sin(tSec * 1.3) * 0.65 + Math.cos(tSec * 2.1) * 0.35) * this.profile.aimJitter;
    const jitterPitch = Math.sin(tSec * 1.7 + 1.2) * this.profile.aimJitter * 0.55;
    const targetYaw = Math.atan2(-toTarget.x, -toTarget.z) + jitterYaw;
    let targetPitch = Math.atan2(toTarget.y, Math.max(0.1, horizDist)) + jitterPitch;
    // 岩属性・森属性の重力ドロップ仰角補正
    if (self.elementId === 'earth' && !this.aiHoldingCharge) {
      const arcLift = THREE.MathUtils.clamp(dist * 0.0068, 0, 0.28);
      targetPitch = THREE.MathUtils.clamp(targetPitch + arcLift, -0.78, 0.78);
    } else if (self.elementId === 'forest' && !this.aiHoldingCharge) {
      const arrowLift = THREE.MathUtils.clamp(dist * 0.0014, 0, 0.11);
      targetPitch = THREE.MathUtils.clamp(targetPitch + arrowLift, -0.78, 0.78);
    } else if (self.elementId === 'lightning') {
      const spearLift = THREE.MathUtils.clamp(dist * 0.00095, 0, 0.08);
      targetPitch = THREE.MathUtils.clamp(targetPitch + spearLift, -0.78, 0.78);
    }

    const lerpRate = Math.min(1, this.profile.aimLerp * dt);
    this.currentYaw = this._lerpAngle(this.currentYaw, targetYaw, lerpRate);
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, targetPitch, lerpRate);
    cmd.yaw = this.currentYaw;
    cmd.pitch = this.currentPitch;

    const losHit = physics.raycast(myEye, toTarget.clone().normalize(), dist);
    const blockedByDestructible = losHit && losHit.collider.blockRef !== null;
    const blockedBySolid = losHit && losHit.collider.blockRef === null;

    // 1. 飛来する弾幕への防御・回避（★弾1発につき1回だけ抽選し、超反応を防止！）
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (p.owner === self || this.evaluatedProjectiles.has(p)) continue;
      const toSelf = new THREE.Vector3().subVectors(self.getCenterPosition(), p.mesh.position);
      const pDist = toSelf.length();
      const approaching = p.velocity.clone().normalize().dot(toSelf.clone().normalize()) > 0.8;
      const reactRange = p.kind === 'beam' ? 26.0 : 11.5;
      if (approaching && pDist < reactRange) {
        this.evaluatedProjectiles.add(p); // この弾は二度と抽選しない
        const roll = Math.random();
        if (self.elementId === 'lightning' && roll < this.profile.guardChance * 1.25) {
          // 雷RMBガードは独立ゲージ制のため Q の barrierCooldown とは無関係に発動＋0.45〜0.70秒持続
          if (self.lightningHasSpear && self.lightningGuardBreakLock <= 0 && self.lightningGuardEnergy >= 0.45) {
            this.aiLightningGuardTimer = 0.45 + Math.random() * 0.25;
            cmd.chargePressed = true;
            cmd.chargeHeld = true;
            this.aiHoldingCharge = false;
            return cmd;
          }
        } else if (self.elementId !== 'lightning' && self.barrierCooldown <= 0 && !self.isBarrierActive && roll < this.profile.guardChance) {
          // 風属性は敵の通常弾に対してE竜巻での弾き返しを狙う／森は回避に使わない／岩は地上のみQ岩壁
          if (self.elementId === 'wind') {
            if (p.kind !== 'beam' && self.homingCooldown <= 0 && self.energy >= CONFIG.WIND_TORNADO_COST) {
              cmd.skill1Pressed = true;
              this.aiHoldingCharge = false;
              return cmd;
            }
          } else if (self.elementId !== 'forest' && self.elementId !== 'ice' && (self.elementId !== 'earth' || self.onGround)) {
            cmd.barrierPressed = true;
            this.aiHoldingCharge = false;
            return cmd;
          }
        } else if (
          self.airDashCharges >= 1.0 &&
          self.dashCooldown <= 0 &&
          roll < this.profile.guardChance + this.profile.evadeChance
        ) {
          cmd.moveRight = this.strafeDir;
          cmd.dashPressed = true;
          return cmd;
        }
      }
    }

    // 2. プレイヤーのチャージ砲に対するリアクション（★1回のチャージにつき1回だけ抽選）
    if (!opponent.isCharging) {
      this.reactedToOpponentCharge = false;
    } else if (opponent.chargeRatio > 0.45 && !this.reactedToOpponentCharge && !blockedBySolid) {
      this.reactedToOpponentCharge = true;
      const roll = Math.random();
      if (self.elementId !== 'lightning' && self.elementId !== 'ice' && !this.aiHoldingCharge && self.beamCooldown <= 0 && self.energy >= 26 && roll < this.profile.clashChance) {
        this.aiHoldingCharge = true;
        this.aiChargeGoal = Math.min(0.95, Math.max(0.6, opponent.chargeRatio));
        this.aiChargeReleaseDelay = this.profile.chargeHoldExtra * 0.5;
      } else if (self.elementId === 'lightning' && roll < this.profile.clashChance + this.profile.guardChance) {
        if (self.lightningHasSpear && self.lightningGuardBreakLock <= 0 && self.lightningGuardEnergy >= 0.45) {
          this.aiLightningGuardTimer = 0.55 + Math.random() * 0.25;
          cmd.chargePressed = true;
          cmd.chargeHeld = true;
          return cmd;
        }
      } else if (self.elementId !== 'lightning' && self.barrierCooldown <= 0 && !self.isBarrierActive && roll < this.profile.clashChance + this.profile.guardChance) {
        if (self.elementId !== 'forest' && self.elementId !== 'wind' && self.elementId !== 'ice' && (self.elementId !== 'earth' || self.onGround)) {
          cmd.barrierPressed = true;
          this.aiHoldingCharge = false;
          return cmd;
        }
      }
    }

    if (self.isBarrierActive) {
      cmd.moveRight = this.strafeDir;
      return cmd;
    }

    // 雷RMB雷槍ガードの持続保持（独立ゲージが残っている間は横構えでしっかり受け止める）
    if (this.aiLightningGuardTimer > 0) {
      this.aiLightningGuardTimer = Math.max(0, this.aiLightningGuardTimer - dt);
      if (
        self.elementId === 'lightning' &&
        self.lightningHasSpear &&
        self.lightningGuardBreakLock <= 0 &&
        self.lightningGuardEnergy > 0.12
      ) {
        cmd.chargeHeld = true;
        cmd.moveRight = this.strafeDir * 0.7;
        return cmd;
      }
      this.aiLightningGuardTimer = 0;
    }

    // 3. 滞空チャージ砲の継続＆解放（満タン後にわずかな狙い溜めを入れて対処しやすくする）
    if (this.aiHoldingCharge) {
      cmd.chargeHeld = true;
      cmd.moveRight = this.strafeDir * 0.35;
      if (self.chargeRatio >= this.aiChargeGoal) {
        this.aiChargeReleaseDelay -= dt;
      }
      const shouldRelease =
        (self.chargeRatio >= this.aiChargeGoal && this.aiChargeReleaseDelay <= 0) ||
        (opponent.beamCooldown > 0.35 && self.chargeRatio >= 0.45);
      if (shouldRelease) {
        this.aiHoldingCharge = false;
        cmd.chargeHeld = false;
        // 発射後は少し息継ぎの間を作る
        this.burstTimer = 0;
        this.burstPauseTimer = this.profile.pauseMin + Math.random() * 0.5;
      }
      return cmd;
    }

    // 4. パルクール＆緊急復帰
    if (!self.onGround && self.wallNormal && this.jumpCooldown <= 0) {
      cmd.jumpPressed = true;
      cmd.moveForward = 1;
      this.jumpCooldown = 0.55;
    }

    if (dist < 14.0) {
      cmd.moveForward = -0.8;
      cmd.moveRight = this.strafeDir;
    } else if (dist > 38.0 || blockedBySolid) {
      cmd.moveForward = 0.9;
      cmd.moveRight = this.strafeDir * 0.55;
    } else {
      cmd.moveForward = 0.45;
      cmd.moveRight = this.strafeDir * 0.85;
    }

    // 谷底への落下緊急回避
    if (!self.onGround && self.position.y < -1.5 && self.velocity.y < -2.0 && self.airDashCharges >= 1.0 && self.dashCooldown <= 0) {
      const safePt = stage && stage.getNearestRecoveryPoint
        ? stage.getNearestRecoveryPoint(self.position)
        : new THREE.Vector3(0, 7.0, 0);
      const escapeVec = new THREE.Vector3(
        safePt.x - self.position.x,
        11.0,
        safePt.z - self.position.z
      ).normalize();
      cmd.yaw = Math.atan2(-escapeVec.x, -escapeVec.z);
      cmd.pitch = Math.asin(THREE.MathUtils.clamp(escapeVec.y, -0.8, 0.8));
      cmd.moveForward = 1;
      cmd.moveRight = 0;
      cmd.dashPressed = true;
      return cmd;
    }

    // 崖縁での落下回避
    if (self.onGround) {
      const fwd = self.getForwardHorizontal();
      const probeX = self.position.x + fwd.x * 2.2;
      const probeZ = self.position.z + fwd.z * 2.2;
      const aheadFloor = physics.getSurfaceHeightUnder(probeX, self.position.y + 0.6, probeZ);
      if (aheadFloor < self.position.y - 6.0 && cmd.moveForward > 0) {
        if (Math.random() < 0.28 && this.jumpCooldown <= 0) {
          cmd.jumpPressed = true;
          this.jumpCooldown = 0.95;
        } else {
          cmd.moveForward = -0.2;
          cmd.moveRight = this.strafeDir;
        }
      }
    }

    // 控えめな立体機動（以前より落ち着いて狙いやすい頻度に調整）
    const opponentMuchHigher = opponent.position.y > self.position.y + 5.5;
    if (self.onGround && this.jumpCooldown <= 0 && Math.random() < (opponentMuchHigher ? 0.04 : 0.02) * this.profile.airDashRate) {
      cmd.jumpPressed = true;
      this.jumpCooldown = 0.95;
    } else if (!self.onGround && self.doubleJumpAvailable && self.velocity.y < 0.5 && this.jumpCooldown <= 0 && (opponentMuchHigher || Math.random() < 0.02)) {
      cmd.jumpPressed = true;
      this.jumpCooldown = 0.85;
    } else if (!self.onGround && self.airDashCharges >= 1.5 && self.dashCooldown <= 0 && Math.random() < (opponentMuchHigher ? 0.03 : 0.015) * this.profile.airDashRate) {
      if (self.position.y < opponent.position.y + 5.0 && Math.random() < 0.5) {
        cmd.pitch = 0.7;
        cmd.moveForward = 1;
        cmd.moveRight = 0;
      } else {
        cmd.moveRight = this.strafeDir;
      }
      cmd.dashPressed = true;
    }

    // 5. 雷属性AI専用の攻撃判断（雷槍投擲→刺さったらE雷雲落雷 or LMBブーメラン回収・Q無限連投・RMBガード）
        // =========================================================================
    // 炎属性（FIRE）専用AI思考：近距離二連蹴り → Qバックステップ → RMB爆炎突撃蹴り＆E紅蓮彗星飛行
    // =========================================================================
    // =========================================================================
    // 爆裂属性（BLAST）専用AI思考：LMB時限爆弾牽制 → RMB加速弾狙撃 → E5連拡散 → Q極大爆裂
    // =========================================================================
    // =========================================================================
    // 野獣属性（BEAST）専用AI思考：群鳥牽制 → 大蛇ムチ → 双狼/巨熊召喚 → Qビーストモード
    // =========================================================================
    if (self.elementId === 'beast') {
      if (self.isBeastMode) {
        cmd.moveForward = dist > 3.8 ? 1.0 : 0.25;
        cmd.moveRight = this.strafeDir * 0.55;
        if (self.homingCooldown <= 0 && dist >= 7.0 && dist <= 26.0 && !self.isBeastLeaping && Math.random() < 0.09) {
          cmd.skill1Pressed = true;
          return cmd;
        }
        if (dist <= 6.4 && self.boltCooldown <= 0) {
          cmd.firePressed = true;
          cmd.fireHeld = true;
          return cmd;
        }
        return cmd;
      }
      if (self.barrierCooldown <= 0 && dist <= 22.0 && Math.random() < 0.04) {
        cmd.barrierPressed = true;
        return cmd;
      }
      if (self.homingCooldown <= 0 && self.energy >= CONFIG.BEAST_WOLF_COST + 4 && dist <= 32.0 && Math.random() < 0.03) {
        cmd.skill1Pressed = true;
        cmd.aiWantBear = self.energy >= CONFIG.BEAST_BEAR_COST && Math.random() < 0.45;
        return cmd;
      }
      if (self.beamCooldown <= 0 && self.beastSnakeTimer <= 0 && self.energy >= CONFIG.BEAST_SNAKE_COST && dist <= 11.2 && !blockedBySolid && Math.random() < 0.11) {
        cmd.chargePressed = true;
        return cmd;
      }
      if (self.beastSnakeTimer <= 0 && self.boltCooldown <= 0 && self.energy >= CONFIG.BEAST_BIRD_COST && dist <= 38.0 && !blockedBySolid && Math.random() < 0.18) {
        cmd.firePressed = true;
        cmd.fireHeld = true;
      }
      return cmd;
    }

    if (self.elementId === 'blast') {
      if (self.isBlastUltChanneling) return cmd;
      if (self.barrierCooldown <= 0 && dist <= 22.0 && self.hp >= 35 && Math.random() < 0.04) {
        cmd.barrierPressed = true;
        return cmd;
      }
      if (self.homingCooldown <= 0 && self.energy >= CONFIG.BLAST_SCATTER_COST && dist >= 7.0 && dist <= 22.0 && Math.random() < 0.06) {
        cmd.skill1Pressed = true;
      }
      if (self.beamCooldown <= 0 && self.energy >= CONFIG.BLAST_ACCEL_COST && dist >= 10.0 && dist <= 45.0 && !blockedBySolid && Math.random() < 0.08) {
        cmd.chargePressed = true;
      }
      if (self.boltCooldown <= 0 && self.energy >= CONFIG.BLAST_BOMB_COST && dist >= 6.0 && dist <= 36.0 && Math.random() < 0.14) {
        cmd.firePressed = true;
      }
      return cmd;
    }

    if (self.elementId === 'fire') {
      if (
        self.barrierCooldown <= 0 &&
        self.energy >= CONFIG.FIRE_BACKSTEP_COST &&
        dist < 5.5 &&
        !this.aiHoldingCharge &&
        Math.random() < 0.055
      ) {
        cmd.barrierPressed = true;
      }

      if (
        self.homingCooldown <= 0 &&
        self.energy >= CONFIG.FIRE_FLIGHT_COST &&
        self.hp > 30 &&
        dist >= 12.0 &&
        dist <= 34.0 &&
        !this.aiHoldingCharge &&
        Math.random() < 0.032
      ) {
        cmd.skill1Pressed = true;
      }

      if (this.aiHoldingCharge) {
        cmd.chargeHeld = true;
        if (self.chargeRatio >= 0.72 || (dist <= 13.0 && self.chargeRatio >= 0.35)) {
          cmd.chargeHeld = false;
          this.aiHoldingCharge = false;
        }
      } else if (
        self.beamCooldown <= 0 &&
        self.energy >= CONFIG.FIRE_RUSH_COST &&
        dist >= 6.0 &&
        dist <= 21.0 &&
        !blockedBySolid &&
        Math.random() < 0.12
      ) {
        cmd.chargePressed = true;
        cmd.chargeHeld = true;
        this.aiHoldingCharge = true;
      }

      if (
        !this.aiHoldingCharge &&
        self.boltCooldown <= 0 &&
        self.energy >= CONFIG.FIRE_KICK_COST &&
        dist <= CONFIG.FIRE_KICK_REACH + 0.4
      ) {
        cmd.firePressed = true;
        cmd.fireHeld = true;
      }
      return cmd;
    }

    // =========================================================================
    // 闇属性（DARK）専用AI思考：単発ピストル牽制 → Eブラックホール吸引 → RMB鎌薙ぎ払い＆Q覚醒連撃
    // =========================================================================
    if (self.elementId === 'dark') {
      const isAwk = (self.darkBuffTimer || 0) > 0;

      // Q深淵解放：HPに余裕があるとき(HP>35)のみ発動。覚醒中に瀕死かつ遠距離になったらQ再押しで任意解除
      if (
        !isAwk &&
        self.hp > 35 &&
        self.barrierCooldown <= 0 &&
        self.energy >= CONFIG.DARK_BUFF_COST + 10 &&
        dist < 22.0 &&
        !blockedBySolid &&
        Math.random() < 0.06
      ) {
        cmd.barrierPressed = true;
      } else if (isAwk && self.hp <= 15 && dist > 14.0 && Math.random() < 0.15) {
        cmd.barrierPressed = true;
      }

      // Eブラックホール：中距離（5.5〜16.5m）で敵を鎌の間合いへ引き寄せる
      if (
        self.homingCooldown <= 0 &&
        self.energy >= CONFIG.DARK_BLACKHOLE_COST &&
        dist >= 5.5 &&
        dist <= CONFIG.DARK_BLACKHOLE_RANGE - 1.0 &&
        !blockedBySolid &&
        Math.random() < 0.08
      ) {
        cmd.skill1Pressed = true;
      }

      // RMB大鎌チャージ薙ぎ払い：間合い内（〜8.5m）またはブラックホール吸引中にチャージ→解放
      const scytheReach = CONFIG.DARK_SCYTHE_REACH + (isAwk ? CONFIG.DARK_SCYTHE_AWAKENED_REACH_BONUS : 0);
      if (this.aiHoldingCharge) {
        cmd.chargeHeld = true;
        if (self.chargeRatio >= 0.65 || (dist <= scytheReach * 0.9 && self.chargeRatio >= 0.32)) {
          cmd.chargeHeld = false;
          this.aiHoldingCharge = false;
        }
      } else if (
        self.beamCooldown <= 0 &&
        self.energy >= CONFIG.DARK_SCYTHE_COST &&
        (dist <= scytheReach + 1.5 || (self.darkBlackHoleTimer || 0) > 0.3) &&
        !blockedBySolid &&
        Math.random() < 0.14
      ) {
        cmd.chargePressed = true;
        cmd.chargeHeld = true;
        this.aiHoldingCharge = true;
      }

      // LMB：Q覚醒中は近距離で鎌三連撃、通常時は9発マガジン制ピストル牽制＆0発リロード
      if (isAwk) {
        if (dist <= CONFIG.DARK_COMBO_REACH + 1.4 && !this.aiHoldingCharge && self.boltCooldown <= 0 && self.energy >= CONFIG.DARK_COMBO_COST) {
          cmd.firePressed = true;
          cmd.fireHeld = true;
        }
      } else {
        const curAmmo = self.darkPistolAmmo ?? CONFIG.DARK_PISTOL_MAG_SIZE;
        if (curAmmo <= 0 && (self.darkReloadTimer || 0) <= 0 && (self.darkBlackHoleTimer || 0) <= 0 && !this.aiHoldingCharge) {
          cmd.reloadPressed = true;
        } else if (
          curAmmo > 0 &&
          (self.darkReloadTimer || 0) <= 0 &&
          (self.darkBlackHoleTimer || 0) <= 0 &&
          !this.aiHoldingCharge &&
          self.boltCooldown <= 0 &&
          self.energy >= CONFIG.DARK_PISTOL_COST &&
          !blockedBySolid &&
          dist <= 65.0 &&
          Math.random() < 0.42
        ) {
          cmd.firePressed = true;
        }
      }
      return cmd;
    }

if (self.elementId === 'lightning') {
      // 中距離（12〜32m）を維持しながら横ストレイフで槍と落雷を狙う
      if (dist > 30) {
        cmd.moveForward = 0.85;
      } else if (dist < 10) {
        cmd.moveForward = -0.55;
      } else {
        cmd.moveForward = 0.2;
      }
      cmd.moveRight = this.strafeDir * 0.85;

      // Q雷神覚醒（無限連投）：中距離でエネルギー十分なら積極的に発動！
      if (
        !blockedBySolid &&
        dist >= 8.0 &&
        dist <= 38.0 &&
        self.barrierCooldown <= 0 &&
        self.lightningBuffTimer <= 0 &&
        self.energy >= CONFIG.LIGHTNING_BUFF_COST + 15 &&
        Math.random() < 0.015
      ) {
        cmd.barrierPressed = true;
        return cmd;
      }

      // Q帯電装填中：視線が通っていれば帯電強化槍を即投擲して麻痺コンボへ繋げる！
      if (self.lightningBuffTimer > 0 && self.lightningHasSpear) {
        if (!blockedBySolid && self.lightningCatchThrowLock <= 0 && self.energy >= CONFIG.LIGHTNING_SPEAR_COST) {
          cmd.firePressed = true;
          cmd.fireHeld = undefined;
        }
        return cmd;
      }

      // 通常時：槍が手元にあれば投擲、刺さっていればE落雷またはLMBブーメラン回収
      if (self.lightningHasSpear) {
        // 難易度プリセットの beamFreq に連動した投擲頻度（normal≒0.052 / training・rival≒0.091 / master≒0.156）
        const throwProb = (this.profile.beamFreq || 0.014) * 6.5;
        if (self.lightningCatchThrowLock <= 0 && self.energy >= CONFIG.LIGHTNING_SPEAR_COST + 4) {
          if (!blockedBySolid && Math.random() < throwProb) {
            cmd.firePressed = true;
            cmd.fireHeld = undefined; // AI即投げ経路
          } else if (blockedByDestructible && Math.random() < throwProb * 0.45) {
            // 破壊可能壁の向こうでも槍を突き立てて壁割り＆E落雷を狙う
            cmd.firePressed = true;
            cmd.fireHeld = undefined;
          }
        }
      } else {
        if (
          self.lightningSpearState === 'embedded' &&
          self.homingCooldown <= 0 &&
          self.energy >= CONFIG.LIGHTNING_STRIKE_COST &&
          Math.random() < this.profile.homingFreq * 2.6
        ) {
          cmd.skill1Pressed = true;
          return cmd;
        }
        if (self.lightningRecallCooldown <= 0 && self.lightningSpearState !== 'returning' && self.lightningSpearState !== 'striking' && Math.random() < 0.09) {
          cmd.firePressed = true;
        }
      }
      return cmd;
    }

    // 5. 氷属性AI専用の攻撃判断（忍者接近戦：Qドロン裏取り・E氷鎖フック突入・LMB氷刀三連斬・RMBクナイ牽制）
    if (self.elementId === 'ice') {
      if (self.isHookReeling) {
        // フック牽引で十分近づいたら即座に氷刀で斬り抜く！
        if (dist <= 4.4 && self.boltCooldown <= 0 && self.energy >= CONFIG.ICE_SLASH_COST) {
          cmd.firePressed = true;
          cmd.fireHeld = true;
        }
        return cmd;
      }

      // 忍者らしく間合いを積極的に詰める
      if (dist > 4.2) {
        cmd.moveForward = 0.96;
        cmd.moveRight = this.strafeDir * 0.55;
      } else {
        cmd.moveForward = 0.35;
        cmd.moveRight = this.strafeDir * 0.9;
      }

      // 近距離（4.8m以内）：氷刀三連斬を積極的に叩き込む！（ドロン中なら不意打ち！）
      if (dist <= 4.8 && !blockedBySolid && self.boltCooldown <= 0 && self.energy >= CONFIG.ICE_SLASH_COST) {
        cmd.firePressed = true;
        cmd.fireHeld = true;
        return cmd;
      }

      // ドロン隠密中は中遠距離からクナイを撃って自ら姿を晒さず、懐まで詰め切る
      if (self.isStealthed) {
        return cmd;
      }

      // Qドロン：中距離（10〜28m）で奇襲隠密を発動して距離を詰める
      if (
        dist >= 10.0 &&
        dist <= 28.0 &&
        self.barrierCooldown <= 0 &&
        self.energy >= CONFIG.ICE_STEALTH_COST + 12 &&
        Math.random() < 0.018
      ) {
        cmd.barrierPressed = true;
        return cmd;
      }

      if (!blockedBySolid) {
        // E氷鎖フックショット：10〜32mの中距離で敵へ一気に飛び込む！
        if (
          dist >= 9.5 &&
          dist <= 32.0 &&
          self.homingCooldown <= 0 &&
          self.energy >= CONFIG.ICE_HOOK_COST + 6 &&
          Math.random() < this.profile.homingFreq * 1.45
        ) {
          cmd.skill1Pressed = true;
          return cmd;
        }

        // RMB氷のクナイ：中距離での素早い牽制投擲（チャージなし・長押し連射）
        if (dist > 6.5 && self.beamCooldown <= 0 && self.energy >= CONFIG.ICE_KUNAI_COST + 12 && Math.random() < 0.14) {
          cmd.chargePressed = true;
          cmd.chargeHeld = true;
        }
      }
      return cmd;
    }

    // 5. 風属性AI専用の攻撃判断（高速ストレイフ・Q神速バフ→横広三日月風刃＆超連射・中距離E竜巻）
    if (self.elementId === 'wind') {
      // スピード型らしく中近距離（12〜28m）を素早く横移動しながらプレッシャーをかける
      if (dist < 11.0) {
        cmd.moveForward = -0.65;
        cmd.moveRight = this.strafeDir;
      } else if (dist > 30.0 || blockedBySolid) {
        cmd.moveForward = 0.95;
        cmd.moveRight = this.strafeDir * 0.7;
      } else {
        cmd.moveForward = 0.35;
        cmd.moveRight = this.strafeDir;
      }

      // Q神速の追い風：クールタイムが上がっていれば積極的に発動してスピード＆手数で押す
      if (
        dist <= 38.0 &&
        self.barrierCooldown <= 0 &&
        (self.windBuffTimer || 0) <= 0 &&
        self.energy >= CONFIG.WIND_BUFF_COST + 12 &&
        Math.random() < 0.028
      ) {
        cmd.barrierPressed = true;
        return cmd;
      }

      if (!blockedBySolid) {
        // E旋風発生（竜巻）：中近距離（8〜28m）で前方に押し出して敵弾封じ＋打ち上げを狙う
        if (
          dist >= 7.0 &&
          dist <= 28.0 &&
          self.homingCooldown <= 0 &&
          self.energy >= CONFIG.WIND_TORNADO_COST &&
          Math.random() < this.profile.homingFreq * 1.25
        ) {
          cmd.skill1Pressed = true;
          return cmd;
        }

        // RMB三日月風刃：横幅が広く中距離で当てやすい主力牽制（Qバフ中はチャージも速く積極使用）
        const buffBonus = (self.windBuffTimer || 0) > 0 ? 1.55 : 1.0;
        if (
          self.beamCooldown <= 0 &&
          self.energy >= CONFIG.WIND_CUTTER_COST + 6 &&
          Math.random() < this.profile.beamFreq * 1.4 * buffBonus
        ) {
          this.aiHoldingCharge = true;
          this.aiChargeGoal = 0.60 + Math.random() * 0.38;
          this.aiChargeReleaseDelay = this.profile.chargeHoldExtra * 0.45;
          cmd.chargeHeld = true;
          return cmd;
        }

        // LMB疾風弾：高連射バースト
        if (this.burstPauseTimer > 0) {
          this.burstPauseTimer -= dt * ((self.windBuffTimer || 0) > 0 ? 1.45 : 1.0);
          if (this.burstPauseTimer <= 0) {
            this.burstTimer = 0.55 + Math.random() * 0.55;
          }
        } else if (this.burstTimer > 0) {
          this.burstTimer -= dt;
          if (self.energy >= 10) {
            cmd.fireHeld = true;
          }
          if (this.burstTimer <= 0) {
            this.burstPauseTimer = this.profile.pauseMin * 0.75 + Math.random() * 0.45;
          }
        }
      }
      return cmd;
    }

    // 5. 森属性AI専用の攻撃判断（中遠距離維持・Q三連強化→セミオート速射・RMB強弓狙撃・E毒矢）
    if (self.elementId === 'forest') {
      // 弓使いらしく近すぎる場合は距離を取り、中遠距離で撃ち合う
      if (dist < 18.0) {
        cmd.moveForward = -0.85;
        cmd.moveRight = this.strafeDir;
      } else if (dist > 44.0 || blockedBySolid) {
        cmd.moveForward = 0.85;
        cmd.moveRight = this.strafeDir * 0.5;
      }

      if (!blockedBySolid) {
        // 相手がまだ毒状態でないならE毒矢を優先的に狙う
        if (
          (opponent.poisonTimer || 0) <= 0.6 &&
          self.homingCooldown <= 0 &&
          self.energy >= CONFIG.FOREST_POISON_COST &&
          Math.random() < this.profile.homingFreq * 1.4
        ) {
          cmd.skill1Pressed = true;
          return cmd;
        }

        // 中距離（12〜38m）でQ三連強化を発動
        if (
          dist >= 10.0 &&
          dist <= 38.0 &&
          self.barrierCooldown <= 0 &&
          (self.forestBuffTimer || 0) <= 0 &&
          self.energy >= CONFIG.FOREST_BUFF_COST + 15 &&
          Math.random() < 0.022
        ) {
          cmd.barrierPressed = true;
          return cmd;
        }

        // Q三連強化中はセミオートLMBを集中的に撃ち込む
        if ((self.forestBuffTimer || 0) > 0) {
          if (self.boltCooldown <= 0 && self.energy >= CONFIG.FOREST_ARROW_COST) {
            cmd.firePressed = true;
          }
          return cmd;
        }

        // RMB強弓狙撃（中遠距離で高確率チャージ）
        if (
          dist >= 14.0 &&
          self.beamCooldown <= 0 &&
          self.energy >= CONFIG.FOREST_SNIPE_COST &&
          Math.random() < this.profile.beamFreq * 1.35
        ) {
          this.aiHoldingCharge = true;
          this.aiChargeGoal = 0.72 + Math.random() * 0.26;
          this.aiChargeReleaseDelay = this.profile.chargeHoldExtra * 0.8;
          cmd.chargeHeld = true;
          return cmd;
        }

        // LMB速射矢（セミオート1クリック発射）
        if (self.boltCooldown <= 0 && self.energy >= CONFIG.FOREST_ARROW_COST + 8 && Math.random() < 0.14) {
          cmd.firePressed = true;
        }
      } else if (blockedByDestructible && self.boltCooldown <= 0 && self.energy >= CONFIG.FOREST_ARROW_COST && Math.random() < 0.09) {
        cmd.firePressed = true;
      }
      return cmd;
    }

    // 5. 岩属性AI専用の攻撃判断（中近距離チャージ岩拳突撃・地上地割れ岩棘・地上岩壁・放物線岩投擲）
    if (self.elementId === 'earth') {
      if (self.isSlamDiving || self.isRockRushing) return cmd;
      if (dist > 22.0) {
        cmd.moveForward = 0.95;
        cmd.moveRight = this.strafeDir * 0.4;
      }
      if (!blockedBySolid) {
        const heightDiff = Math.abs(opponent.position.y - self.position.y);
        if (self.onGround && dist <= 22.0 && heightDiff <= 4.0 && self.homingCooldown <= 0 && self.energy >= CONFIG.EARTH_QUAKE_COST && Math.random() < this.profile.homingFreq * 1.45) {
          cmd.skill1Pressed = true;
          return cmd;
        }
        if (self.onGround && dist <= 7.5 && self.barrierCooldown <= 0 && self.energy >= CONFIG.EARTH_WALL_COST && Math.random() < 0.035) {
          cmd.barrierPressed = true;
          return cmd;
        }
        if (dist <= 26.0 && self.beamCooldown <= 0 && self.energy >= CONFIG.EARTH_RUSH_COST && Math.random() < this.profile.beamFreq * 1.5) {
          this.aiHoldingCharge = true;
          this.aiChargeGoal = 0.55 + Math.random() * 0.42;
          this.aiChargeReleaseDelay = this.profile.chargeHoldExtra * 0.6;
          cmd.chargeHeld = true;
          return cmd;
        }
        if (self.boltCooldown <= 0 && self.energy >= CONFIG.EARTH_BOULDER_COST && Math.random() < 0.09) {
          cmd.fireHeld = true;
          cmd.firePressed = true;
        }
      } else if (blockedByDestructible && self.boltCooldown <= 0 && self.energy >= CONFIG.EARTH_BOULDER_COST && Math.random() < 0.08) {
        cmd.fireHeld = true;
        cmd.firePressed = true;
      }
      return cmd;
    }

    // 5. 蒼穹属性：魔法攻撃（バースト射撃＋休止時間でメリハリと隙を作る）
    if (blockedByDestructible) {
      if (self.beamCooldown <= 0 && self.energy >= 30 && Math.random() < 0.04) {
        this.aiHoldingCharge = true;
        this.aiChargeGoal = 0.85;
        this.aiChargeReleaseDelay = this.profile.chargeHoldExtra;
        cmd.chargeHeld = true;
        return cmd;
      } else if (self.homingCooldown <= 0 && self.energy >= 28 && Math.random() < 0.025) {
        cmd.skill1Pressed = true;
        return cmd;
      }
    }

    if (!blockedBySolid) {
      const airBeamBonus = !self.onGround ? 1.35 : 1.0;
      if (self.beamCooldown <= 0 && self.energy >= 34 && Math.random() < this.profile.beamFreq * airBeamBonus) {
        this.aiHoldingCharge = true;
        this.aiChargeGoal = 0.78 + Math.random() * 0.22;
        this.aiChargeReleaseDelay = this.profile.chargeHoldExtra;
        cmd.chargeHeld = true;
      } else if (self.homingCooldown <= 0 && self.energy >= 30 && Math.random() < this.profile.homingFreq) {
        cmd.skill1Pressed = true;
        this.burstTimer = 0;
        this.burstPauseTimer = this.profile.pauseMin;
      } else {
        // 通常攻撃は「数発バースト撃ち → 休止」を繰り返す
        if (this.burstPauseTimer > 0) {
          this.burstPauseTimer -= dt;
          if (this.burstPauseTimer <= 0) {
            const shots = this.profile.burstMin + Math.random() * (this.profile.burstMax - this.profile.burstMin);
            this.burstTimer = shots * 0.18;
          }
        } else if (this.burstTimer > 0) {
          this.burstTimer -= dt;
          if (self.energy >= 14) {
            cmd.fireHeld = true;
          }
          if (this.burstTimer <= 0) {
            this.burstPauseTimer =
              this.profile.pauseMin + Math.random() * (this.profile.pauseMax - this.profile.pauseMin);
          }
        }
      }
    }

    return cmd;
  }

  _lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }
}
