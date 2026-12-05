import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

// 闇属性 統一5色パレット（黒・濃紫・紫・薄紫・白紫）
const DARK_C_VOID  = 0x080310;
const DARK_C_DEEP  = 0x2b0a52;
const DARK_C_MAIN  = 0x7e22ce;
const DARK_C_LIGHT = 0xc084fc;
const DARK_C_WHITE = 0xf5e8ff;

const UNIT_CUBE_GEO = new THREE.BoxGeometry(1, 1, 1);

/**
 * 闇属性Eキー「虚無の特異点（ブラックホール）」管理クラス（v38 抽象虚無デザイン＆強力吸引）
 * - 規則的なリング軌道を廃止し、中心で不規則に歪み重なる半透明の黒・濃紫の虚無コアと、
 *   空間から不定形に引き裂かれながら中心へ吸い込まれる微細キューブ断片で「抽象的な深淵」を表現
 * - 地上摩擦を切る初動リフト＋高加速引力＋直接引き寄せ補正により、敵を確実に鎌の間合い（前方3.4m）へ吸い込む
 */
export class DarkConstructManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<object>} */
    this.blackHoles = [];
    this._seq = 1;
    this._elapsed = 0;
  }

  clear() {
    for (let i = this.blackHoles.length - 1; i >= 0; i--) {
      this._disposeHole(this.blackHoles[i]);
    }
    this.blackHoles.length = 0;
  }

  _disposeHole(bh) {
    if (!bh) return;
    bh.destroyed = true;
    if (bh.group) this.scene.remove(bh.group);
    if (bh.mats) {
      for (let i = 0; i < bh.mats.length; i++) bh.mats[i].dispose();
    }
  }

  _computeHandHolePos(owner) {
    const dir = owner.getLookDirection();
    const right = owner.getRightVector();
    return owner.getEyePosition()
      .addScaledVector(dir, 1.95)
      .addScaledVector(right, -0.54)
      .add(new THREE.Vector3(0, -0.24, 0));
  }

  spawnBlackHole(owner, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    const isRemote = Boolean(opts.isRemote);
    const holeId = opts.holeId || `dbh_${owner.id}_${this._seq++}`;

    for (let i = this.blackHoles.length - 1; i >= 0; i--) {
      if (this.blackHoles[i].owner === owner) {
        this._disposeHole(this.blackHoles[i]);
        this.blackHoles.splice(i, 1);
      }
    }

    const cols = getThemeColors(owner.theme || 'blue');
    const group = new THREE.Group();
    const pos = this._computeHandHolePos(owner);
    group.position.copy(pos);

    const matVoidSolid = new THREE.MeshBasicMaterial({ color: DARK_C_VOID });
    const matVoidMist = new THREE.MeshBasicMaterial({
      color: DARK_C_VOID, transparent: true, opacity: 0.44, depthWrite: false,
    });
    const matDeepMist = new THREE.MeshBasicMaterial({
      color: DARK_C_DEEP, transparent: true, opacity: 0.38, depthWrite: false,
    });
    const matMain = new THREE.MeshBasicMaterial({
      color: DARK_C_MAIN, transparent: true, opacity: 0.64, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const matLight = new THREE.MeshBasicMaterial({
      color: DARK_C_LIGHT, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const matWhite = new THREE.MeshBasicMaterial({
      color: DARK_C_WHITE, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false,
    });

    // 1. 不規則に歪み重なる抽象的な虚無コア（内芯の黒塊＋空間へ滲む半透明の黒・濃紫・紫の不定形シェル）
    const coreNodes = [];
    for (let i = 0; i < 12; i++) {
      const isInner = i < 4;
      const mat = isInner ? matVoidSolid : (i % 3 === 0 ? matVoidMist : (i % 3 === 1 ? matDeepMist : matMain));
      const m = new THREE.Mesh(UNIT_CUBE_GEO, mat);
      group.add(m);
      coreNodes.push({
        mesh: m,
        isInner,
        baseScale: isInner ? (0.34 + (i % 2) * 0.08) : (0.52 + (i % 4) * 0.14),
        rxSpeed: (i % 2 === 0 ? 1 : -1) * (1.8 + (i % 5) * 0.7),
        rySpeed: (i % 3 === 0 ? 1 : -1) * (2.1 + (i % 4) * 0.8),
        rzSpeed: (i % 2 === 0 ? -1 : 1) * (1.4 + (i % 3) * 0.6),
        phase: i * 1.13,
      });
    }

    // 2. 周囲の空間から不定形に引き裂かれながら中心へ落ち込む抽象キューブ断片（最大48個）
    //    規則的なリングを廃し、3D空間のあらゆる方向から細長く引き伸ばされつつ収束する不気味な虚無感
    const voidShards = [];
    const shardCount = (vfx && vfx.quality === 'low') ? 22 : 48;
    const matPalette = [matVoidMist, matDeepMist, matMain, matLight, matWhite];
    for (let i = 0; i < shardCount; i++) {
      const tier = i % 5;
      const m = new THREE.Mesh(UNIT_CUBE_GEO, matPalette[tier]);
      group.add(m);
      // 黄金角フィボナッチ球面分布で全方向へ偏りなく散らす
      const u = ((i + 0.5) / shardCount) * 2 - 1;
      const theta = i * 2.3999632;
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      const dir = new THREE.Vector3(Math.cos(theta) * sinPhi, u, Math.sin(theta) * sinPhi).normalize();

      voidShards.push({
        mesh: m,
        dir,
        swirlAxis: new THREE.Vector3(Math.sin(theta * 1.7), Math.cos(theta * 0.9), Math.cos(theta * 1.3)).normalize(),
        phase: (i * 0.131) % 1.0,
        speed: 0.72 + (i % 7) * 0.21,
        maxRadius: tier <= 1 ? 3.2 : 4.6,
        baseSize: tier === 0 ? 0.14 : (tier === 1 ? 0.11 : (tier === 2 ? 0.08 : (tier === 3 ? 0.055 : 0.036))),
        stretch: 1.8 + (i % 4) * 0.85,
      });
    }

    this.scene.add(group);

    const bh = {
      holeId,
      owner,
      isRemote,
      cols,
      group,
      coreNodes,
      voidShards,
      mats: [matVoidSolid, matVoidMist, matDeepMist, matMain, matLight, matWhite],
      life: CONFIG.DARK_BLACKHOLE_DURATION,
      maxLife: CONFIG.DARK_BLACKHOLE_DURATION,
      vfxTimer: 0,
      destroyed: false,
    };
    this.blackHoles.push(bh);

    if (sound && sound.playDarkBlackHole) sound.playDarkBlackHole();
    if (vfx) {
      vfx.spawnSparks(pos, DARK_C_VOID, 12, 7, 0.12, -1.0);
      vfx.spawnSparks(pos, DARK_C_LIGHT, 10, 8, 0.08, 0);
    }

    if (!isRemote && callbacks && callbacks.onDarkBlackHoleStart) {
      callbacks.onDarkBlackHoleStart({ holeId });
    }
    return bh;
  }

  update(dt, physics, fighters, vfx, sound) {
    this._elapsed += dt;
    const tmpPos = new THREE.Vector3();

    for (let i = this.blackHoles.length - 1; i >= 0; i--) {
      const bh = this.blackHoles[i];
      if (bh.destroyed || !bh.owner || bh.owner.hp <= 0) {
        this._disposeHole(bh);
        this.blackHoles.splice(i, 1);
        continue;
      }

      bh.life -= dt;
      if (bh.life <= 0) {
        this._disposeHole(bh);
        this.blackHoles.splice(i, 1);
        continue;
      }

      const holePos = this._computeHandHolePos(bh.owner);
      bh.group.position.copy(holePos);

      const elapsed = bh.maxLife - bh.life;
      const inScale = Math.min(1, elapsed / 0.12);
      const outScale = Math.min(1, bh.life / 0.22);
      const pulse = 0.94 + 0.09 * Math.sin(this._elapsed * 16.0);
      bh.group.scale.setScalar(Math.max(0.01, inScale * outScale * pulse));

      // 抽象虚無コアの不定形な歪み脈動
      for (let k = 0; k < bh.coreNodes.length; k++) {
        const cn = bh.coreNodes[k];
        cn.mesh.rotation.x += dt * cn.rxSpeed;
        cn.mesh.rotation.y += dt * cn.rySpeed;
        cn.mesh.rotation.z += dt * cn.rzSpeed;
        const sx = cn.baseScale * (0.86 + 0.22 * Math.sin(this._elapsed * 6.5 + cn.phase));
        const sy = cn.baseScale * (0.86 + 0.22 * Math.cos(this._elapsed * 5.8 + cn.phase * 1.3));
        const sz = cn.baseScale * (0.86 + 0.22 * Math.sin(this._elapsed * 7.2 - cn.phase));
        cn.mesh.scale.set(sx, sy, sz);
      }

      // 全方向から細長く引き裂かれつつ中心の虚無へ落ち込む抽象断片
      for (let c = 0; c < bh.voidShards.length; c++) {
        const vs = bh.voidShards[c];
        vs.phase = (vs.phase + dt * vs.speed) % 1.0;
        const r = THREE.MathUtils.lerp(vs.maxRadius, 0.12, Math.pow(vs.phase, 1.35));
        tmpPos.copy(vs.dir).applyAxisAngle(vs.swirlAxis, vs.phase * 2.4).multiplyScalar(r);
        vs.mesh.position.copy(tmpPos);
        vs.mesh.lookAt(holePos);
        const env = Math.sin(vs.phase * Math.PI);
        const s = Math.max(0.004, vs.baseSize * (0.35 + env * 1.1));
        // 中心へ近づくほど重力で細長く引き伸ばされる（スパゲッティ化）
        const stretchZ = s * (1.0 + vs.phase * vs.stretch * 2.2);
        vs.mesh.scale.set(s * 0.72, s * 0.72, stretchZ);
      }

      bh.vfxTimer -= dt;
      if (bh.vfxTimer <= 0 && vfx) {
        bh.vfxTimer = 0.16;
        vfx.spawnSparks(holePos, DARK_C_MAIN, 4, 4.2, 0.085, -1.5);
      }

      // 敵吸引処理（地上摩擦を切る初動リフト＋高加速引力＋直接引き寄せ補正で確実に鎌の間合いへ！）
      if (fighters && fighters.length > 0) {
        const ownerFwd = bh.owner.getLookDirection();
        const pullAnchor = bh.owner.getCenterPosition().addScaledVector(ownerFwd, CONFIG.DARK_BLACKHOLE_STOP_DIST);
        const maxR = CONFIG.DARK_BLACKHOLE_RANGE;

        for (let fi = 0; fi < fighters.length; fi++) {
          const target = fighters[fi];
          if (!target || target.hp <= 0 || isSameTeam(bh.owner, target)) continue;
          if (!target.isLocalPlayer && bh.isRemote) continue;

          const tCenter = target.getCenterPosition();
          const toHole = new THREE.Vector3().subVectors(holePos, tCenter);
          const distToHole = toHole.length();
          if (distToHole > maxR || distToHole < 0.2) continue;

          if (physics && distToHole > 1.8) {
            const occ = physics.raycast(tCenter, toHole.clone().divideScalar(distToHole), distToHole - 0.5);
            if (occ && occ.distance < distToHole - 0.65) continue;
          }

          const toAnchor = new THREE.Vector3().subVectors(pullAnchor, tCenter);
          const distToAnchor = toAnchor.length();
          if (distToAnchor <= 1.15) continue;

          const pullDir = toAnchor.divideScalar(distToAnchor);
          const distFactor = THREE.MathUtils.clamp(1.15 - (distToHole / maxR) * 0.45, 0.62, 1.15);
          const dashResist = target.dashTimer > 0 ? 0.25 : 1.0;

          if (target.onGround && dashResist > 0.5) {
            target.onGround = false;
            target.velocity.y = Math.max(target.velocity.y, 4.4);
          }

          const accel = CONFIG.DARK_BLACKHOLE_PULL_ACCEL * distFactor * dashResist;
          const curProj = target.velocity.dot(pullDir);
          if (curProj < CONFIG.DARK_BLACKHOLE_MAX_PULL_SPEED) {
            const addV = Math.min(accel * dt, CONFIG.DARK_BLACKHOLE_MAX_PULL_SPEED - curProj);
            target.velocity.x += pullDir.x * addV;
            target.velocity.z += pullDir.z * addV;
            target.velocity.y += Math.max(0.12, pullDir.y) * addV * 0.48;
          }

          if (dashResist > 0.5) {
            const directStep = Math.min(distToAnchor - 1.0, 5.2 * distFactor * dt);
            if (directStep > 0) {
              target.position.x += pullDir.x * directStep;
              target.position.z += pullDir.z * directStep;
            }
          }
        }
      }
    }
  }
}
