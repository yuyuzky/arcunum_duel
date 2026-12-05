import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';
import { getIceCrystalTexture, getIceSnowflakeTexture } from '../core/TextureFactory.js';

// 毎フレームのGCスパイクを防ぐモジュール共有スクラッチベクタ
const _segAB = new THREE.Vector3();
const _segAP = new THREE.Vector3();
const _segClosest = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpUpRef = new THREE.Vector3();
const _tmpLookTarget = new THREE.Vector3();
const _tmpPrevTip = new THREE.Vector3();
const _tmpNextTip = new THREE.Vector3();
const _tmpHand = new THREE.Vector3();
const _tmpToAnchor = new THREE.Vector3();
const _tmpReelVel = new THREE.Vector3();
const _tmpBackVec = new THREE.Vector3();
const _tmpPull = new THREE.Vector3();
const _tmpFlow = new THREE.Vector3();
const _tmpLerpPt = new THREE.Vector3();
const _tmpAimSegEnd = new THREE.Vector3();
const _tmpMarkerPos = new THREE.Vector3();
const _tmpNegDir = new THREE.Vector3();
const _tmpZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

function distancePointToSegment(point, segStart, segEnd, outClosest = null) {
  _segAB.subVectors(segEnd, segStart);
  const lenSq = _segAB.lengthSq();
  const target = outClosest || _segClosest;
  if (lenSq < 1e-6) {
    target.copy(segStart);
    return { dist: point.distanceTo(segStart), closest: target };
  }
  _segAP.subVectors(point, segStart);
  const t = THREE.MathUtils.clamp(_segAP.dot(_segAB) / lenSq, 0, 1);
  target.copy(segStart).addScaledVector(_segAB, t);
  return { dist: point.distanceTo(target), closest: target };
}

const CHAIN_NODES = 26;
const CHAIN_LINK_COUNT = 14;
const HOOK_POOL_SIZE = 4; // 最大4人戦まで新規生成ゼロで即再利用

// 氷鎖に連なる透き通った氷結晶リンク＆先端の氷鉤クナイジオメトリ（全フック共有）
const HOOK_LINK_GEO = new THREE.OctahedronGeometry(0.11, 0);
HOOK_LINK_GEO.scale(0.55, 0.55, 1.55);

const HOOK_TIP_CORE_GEO = new THREE.ConeGeometry(0.14, 0.72, 4);
HOOK_TIP_CORE_GEO.rotateX(Math.PI * 0.5);

const HOOK_TIP_BARB_GEO = new THREE.ConeGeometry(0.08, 0.36, 4);
HOOK_TIP_BARB_GEO.rotateX(-Math.PI * 0.35);

/**
 * 氷鎖フックショット 1 本分の再利用可能ビジュアルリグを生成
 * - 14個の氷結晶リンクを THREE.InstancedMesh（1ドローコール）へ統合
 * - プール常駐（visible切替）により、発射ごとの new / scene.add / dispose を完全廃止
 */
function createPooledIceHookVisual(theme = 'blue') {
  const cols = getThemeColors(theme);
  const crystalTex = getIceCrystalTexture();
  const root = new THREE.Group();
  root.visible = false;
  const geometries = [];
  const materials = [];

  // 1. 中心を貫く高輝度白銀フロスト芯線（26節のダイナミック折れ線）
  const linePos = new Float32Array(CHAIN_NODES * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreLine = new THREE.Line(lineGeo, lineMat);
  coreLine.frustumCulled = false;
  root.add(coreLine);
  geometries.push(lineGeo);
  materials.push(lineMat);

  // 2. 鎖を包む極薄の透き通る氷気流シースリボン（交差2枚リボン）
  const ribbonVertCount = CHAIN_NODES * 2 * 2;
  const ribbonPos = new Float32Array(ribbonVertCount * 3);
  const ribbonIndices = [];
  for (let p = 0; p < 2; p++) {
    const base = p * CHAIN_NODES * 2;
    for (let i = 0; i < CHAIN_NODES - 1; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      ribbonIndices.push(a, c, b, b, c, d);
    }
  }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonPos, 3));
  ribbonGeo.setIndex(ribbonIndices);
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: cols.mid,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sheathMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  sheathMesh.frustumCulled = false;
  root.add(sheathMesh);
  geometries.push(ribbonGeo);
  materials.push(ribbonMat);

  // 3. 14個の氷結晶リンクを InstancedMesh 1ドローコールへ統合！
  const linkMat = new THREE.MeshStandardMaterial({
    color: 0xd8f3ff,
    map: crystalTex,
    emissive: cols.mid,
    emissiveIntensity: 0.55,
    roughness: 0.10,
    metalness: 0.18,
    transparent: true,
    opacity: 0.84,
  });
  materials.push(linkMat);
  const linksMesh = new THREE.InstancedMesh(HOOK_LINK_GEO, linkMat, CHAIN_LINK_COUNT);
  linksMesh.frustumCulled = false;
  for (let i = 0; i < CHAIN_LINK_COUNT; i++) {
    linksMesh.setMatrixAt(i, _tmpZeroMat);
  }
  linksMesh.instanceMatrix.needsUpdate = true;
  root.add(linksMesh);

  // 4. 先端の氷鉤アンカー（三叉の鋭利な氷結晶フック）
  const tipGroup = new THREE.Group();
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    map: crystalTex,
    emissive: 0x7dd3fc,
    emissiveIntensity: 0.75,
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.92,
  });
  const tipEdgeMat = new THREE.MeshBasicMaterial({
    color: cols.core,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(tipMat, tipEdgeMat);

  const mainSpike = new THREE.Mesh(HOOK_TIP_CORE_GEO, tipMat);
  tipGroup.add(mainSpike);
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI * 2;
    const barb = new THREE.Mesh(HOOK_TIP_BARB_GEO, tipMat);
    barb.position.set(Math.cos(ang) * 0.14, Math.sin(ang) * 0.14, -0.14);
    barb.rotation.z = ang;
    tipGroup.add(barb);
  }
  const tipGlow = new THREE.Mesh(HOOK_TIP_CORE_GEO, tipEdgeMat);
  tipGlow.scale.set(1.22, 1.22, 1.08);
  tipGroup.add(tipGlow);
  root.add(tipGroup);

  return {
    root,
    lineGeo,
    linePos,
    ribbonGeo,
    ribbonPos,
    ribbonMat,
    linkMat,
    linksMesh,
    tipGroup,
    tipEdgeMat,
    geometries,
    materials,
    inUse: false,
    pooled: true,
  };
}

export class IceConstructManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<object>} */
    this.hooks = [];
    this._seq = 1;
    this._tmpDir = new THREE.Vector3();
    this._tmpSideA = new THREE.Vector3();
    this._tmpSideB = new THREE.Vector3();
    this._tmpPt = new THREE.Vector3();
    this._tmpPrevPt = new THREE.Vector3();
    this._linkDummy = new THREE.Object3D();

    // v32軽量化：初回発射時のCanvas生成スパイクを防ぐテクスチャ事前ウォームアップ
    getIceCrystalTexture();
    getIceSnowflakeTexture();

    // v32軽量化：氷鎖ビジュアルのオブジェクトプール（4本常駐・発射ごとのnew/add/dispose撤廃）
    this._visualPool = [];
    for (let i = 0; i < HOOK_POOL_SIZE; i++) {
      const vis = createPooledIceHookVisual('blue');
      this.scene.add(vis.root);
      this._visualPool.push(vis);
    }

    // 提案B：E長押しフックエイム中の3D着弾予測マーカー（敵ロック=金 / 地形=氷青 / 射程外=赤灰）
    this.aimMarkerGroup = this._createAimMarkerVisual();
    this.aimMarkerGroup.visible = false;
    this.scene.add(this.aimMarkerGroup);
    this._aimSpin = 0;
  }

  _acquireVisual(theme) {
    const cols = getThemeColors(theme);
    let vis = null;
    for (let i = 0; i < this._visualPool.length; i++) {
      if (!this._visualPool[i].inUse) {
        vis = this._visualPool[i];
        break;
      }
    }
    if (!vis) {
      vis = createPooledIceHookVisual(theme);
      vis.pooled = false;
      this.scene.add(vis.root);
    }
    vis.inUse = true;
    vis.ribbonMat.color.setHex(cols.mid);
    vis.linkMat.emissive.setHex(cols.mid);
    vis.tipEdgeMat.color.setHex(cols.core);
    vis.root.visible = true;
    return vis;
  }

  _releaseVisual(vis) {
    if (!vis) return;
    if (vis.pooled) {
      vis.inUse = false;
      vis.root.visible = false;
      vis.linksMesh.count = 0;
    } else {
      this.scene.remove(vis.root);
      if (vis.geometries) {
        for (let i = 0; i < vis.geometries.length; i++) vis.geometries[i].dispose();
      }
      if (vis.materials) {
        for (let i = 0; i < vis.materials.length; i++) vis.materials[i].dispose();
      }
    }
  }

  _createAimMarkerVisual() {
    const group = new THREE.Group();

    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 6), outerRingMat);
    outerRing.renderOrder = 999;

    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.25, 4), innerRingMat);
    innerRing.renderOrder = 999;

    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      depthWrite: false,
    });
    const centerDot = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), dotMat);
    centerDot.renderOrder = 999;

    group.add(outerRing, innerRing, centerDot);
    group.userData = { outerRing, innerRing, centerDot, outerRingMat, innerRingMat, dotMat };
    return group;
  }

  hideAimPreview() {
    if (this.aimMarkerGroup) this.aimMarkerGroup.visible = false;
  }

  /**
   * 提案B：E長押し中のリアルタイム着弾予測（敵優先ロック＝金色 / 地形＝氷青 / 射程36m外＝赤灰）
   */
  updateAimPreview(owner, physics, fighters, camera, dt) {
    if (!this.aimMarkerGroup) return;
    if (!owner || owner.hp <= 0 || owner.elementId !== 'ice' || !owner.isHookAiming) {
      this.aimMarkerGroup.visible = false;
      return;
    }

    const dir = owner.getLookDirection();
    const eye = owner.getEyePosition();
    const maxR = CONFIG.ICE_HOOK_MAX_RANGE;
    const wallHit = physics ? physics.raycast(eye, dir, maxR) : null;
    const maxSegDist = wallHit ? wallHit.distance : maxR;
    _tmpAimSegEnd.copy(eye).addScaledVector(dir, maxSegDist);

    let lockedEnemy = null;
    let bestDistSq = Infinity;
    if (fighters && fighters.length > 0) {
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f || f.hp <= 0 || isSameTeam(owner, f) || f.isStealthed) continue;
        const center = f.getCenterPosition();
        const seg = distancePointToSegment(center, eye, _tmpAimSegEnd);
        if (seg.dist <= 1.45) {
          const dSq = eye.distanceToSquared(center);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            lockedEnemy = f;
            _tmpMarkerPos.copy(center);
          }
        }
      }
    }

    this._aimSpin += dt * (lockedEnemy ? 6.5 : 3.2);
    const ud = this.aimMarkerGroup.userData;
    let status = 'miss';

    if (lockedEnemy) {
      status = 'enemy';
      ud.outerRingMat.color.setHex(0xfacc15);
      ud.innerRingMat.color.setHex(0xfef08a);
      ud.dotMat.color.setHex(0xffffff);
      ud.outerRingMat.opacity = 0.96;
      ud.innerRingMat.opacity = 0.96;
    } else if (wallHit) {
      status = 'terrain';
      _tmpMarkerPos.copy(wallHit.point).addScaledVector(wallHit.normal, 0.08);
      ud.outerRingMat.color.setHex(0x38bdf8);
      ud.innerRingMat.color.setHex(0xe0f2fe);
      ud.dotMat.color.setHex(0xffffff);
      ud.outerRingMat.opacity = 0.92;
      ud.innerRingMat.opacity = 0.92;
    } else {
      status = 'miss';
      _tmpMarkerPos.copy(eye).addScaledVector(dir, maxR);
      ud.outerRingMat.color.setHex(0xf87171);
      ud.innerRingMat.color.setHex(0x94a3b8);
      ud.dotMat.color.setHex(0xfca5a5);
      ud.outerRingMat.opacity = 0.48;
      ud.innerRingMat.opacity = 0.45;
    }

    owner.iceHookAimStatus = status;
    this.aimMarkerGroup.visible = true;
    this.aimMarkerGroup.position.copy(_tmpMarkerPos);
    if (camera) {
      this.aimMarkerGroup.quaternion.copy(camera.quaternion);
      const camDist = camera.position.distanceTo(_tmpMarkerPos);
      const distScale = THREE.MathUtils.clamp(camDist * 0.055, 0.55, 2.35) * (status === 'enemy' ? 1.18 : 1.0);
      const pulse = status === 'enemy' ? (1.0 + Math.sin(this._aimSpin * 2.5) * 0.14) : 1.0;
      this.aimMarkerGroup.scale.setScalar(distScale * pulse);
    }
    ud.outerRing.rotation.z = this._aimSpin;
    ud.innerRing.rotation.z = -this._aimSpin * 1.45;
  }

  clear() {
    for (let i = this.hooks.length - 1; i >= 0; i--) {
      this._disposeHook(this.hooks[i]);
    }
    this.hooks.length = 0;
    this.hideAimPreview();
  }

  _disposeHook(hook) {
    if (!hook) return;
    hook.destroyed = true;
    if (hook.owner && hook.owner.hookActiveId === hook.hookId) {
      hook.owner.isHookReeling = false;
      hook.owner.hookActiveId = null;
    }
    if (hook.vis) {
      this._releaseVisual(hook.vis);
      hook.vis = null;
    }
  }

  getActiveHookForOwner(owner) {
    if (!owner) return null;
    for (let i = 0; i < this.hooks.length; i++) {
      const h = this.hooks[i];
      if (!h.destroyed && h.owner === owner && (h.state === 'extending' || h.state === 'reeling')) {
        return h;
      }
    }
    return null;
  }

  /**
   * 発動者の左手（氷鎖の射出口）ワールド座標をスクラッチベクタへ書き出し
   */
  _writeOwnerHandOrigin(owner, outVec) {
    if (!owner) return outVec.set(0, 0, 0);
    const dir = owner.getLookDirection();
    const right = owner.getRightVector();
    const eye = owner.getEyePosition();
    outVec.copy(eye)
      .addScaledVector(dir, 0.72)
      .addScaledVector(right, -0.34);
    outVec.y -= 0.22;
    return outVec;
  }

  /**
   * Eキー：氷鎖フックショット射出（プール再利用で発射フレームのスパイクをゼロ化）
   */
  launchHook(owner, origin, direction, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;

    const existing = this.getActiveHookForOwner(owner);
    if (existing) {
      this.cancelHook(owner, 'replace', callbacks);
    }

    const dir = direction.clone().normalize();
    const hookId = opts.hookId || `ihk_${owner.id}_${this._seq++}_${Math.floor(Math.random() * 9999)}`;
    const theme = owner.theme || 'blue';
    const vis = this._acquireVisual(theme);

    const hook = {
      hookId,
      owner,
      theme,
      isRemote: Boolean(opts.isRemote),
      state: 'extending', // 'extending' | 'reeling' | 'retracting'
      startPos: origin.clone(),
      tipPos: origin.clone(),
      dir,
      traveled: 0,
      age: 0,
      reelAge: 0,
      tensionTimer: 0,
      streamTimer: 0,
      targetFighter: null,
      anchorPoint: origin.clone(),
      destroyed: false,
      vis,
    };

    owner.hookActiveId = hookId;
    owner.isHookReeling = false;
    this.hooks.push(hook);

    // 発射フレームに即時ジオメトリ初期化して1フレーム目のゴミ座標表示を防止
    this._writeOwnerHandOrigin(owner, _tmpHand);
    this._updateHookGeometry(hook, _tmpHand);

    if (sound) sound.playIceHookLaunch();
    if (vfx) {
      const cols = getThemeColors(theme);
      vfx.spawnShockRing(origin, dir, 0xbae6fd, 0.14, 1.15, 0.16);
      vfx.spawnIceSnowflake(origin, _tmpFlow.copy(dir).multiplyScalar(6.0), cols.core, 0.24, 0.30);
    }

    if (!opts.isRemote && callbacks && callbacks.onIceHookStart) {
      callbacks.onIceHookStart({
        hookId,
        ox: Number(origin.x.toFixed(3)),
        oy: Number(origin.y.toFixed(3)),
        oz: Number(origin.z.toFixed(3)),
        dx: Number(dir.x.toFixed(4)),
        dy: Number(dir.y.toFixed(4)),
        dz: Number(dir.z.toFixed(4)),
      });
    }

    return hook;
  }

  /**
   * オンライン受信：リモートプレイヤーのフック着弾（地形 or 敵）を同期
   */
  applyRemoteLatch(hookId, anchorPos, targetFighter, vfx, sound) {
    const h = this.hooks.find((item) => !item.destroyed && item.hookId === hookId);
    if (!h) return;
    h.state = 'reeling';
    h.reelAge = 0;
    h.tensionTimer = 0.26;
    h.targetFighter = targetFighter || null;
    if (anchorPos) {
      h.anchorPoint.copy(anchorPos);
      h.tipPos.copy(anchorPos);
    }
    if (h.owner) h.owner.isHookReeling = true;
    const cols = getThemeColors(h.theme);
    if (vfx) vfx.spawnIceShatter(h.tipPos, _tmpNegDir.copy(h.dir).negate(), cols, Boolean(targetFighter));
    if (sound) sound.playIceHookLatch(Boolean(targetFighter));
  }

  /**
   * オンライン受信：リモートプレイヤーのフック終了を同期
   */
  applyRemoteEnd(hookId) {
    const h = this.hooks.find((item) => !item.destroyed && item.hookId === hookId);
    if (!h) return;
    h.state = 'retracting';
    if (h.owner && h.owner.hookActiveId === h.hookId) {
      h.owner.isHookReeling = false;
    }
  }

  /**
   * 牽引中の SPACE（慣性ジャンプ離脱）または LMB（即斬り離脱）キャンセル
   */
  cancelHook(owner, reason = 'cancel', callbacks = null) {
    const h = this.getActiveHookForOwner(owner);
    if (!h) return false;

    const wasReeling = h.state === 'reeling';
    h.state = 'retracting';
    if (owner) {
      owner.isHookReeling = false;
      owner.hookActiveId = null;
      if (wasReeling && reason === 'jump') {
        owner.velocity.y = Math.max(owner.velocity.y + 4.5, CONFIG.JUMP_FORCE * 1.05);
        owner.onGround = false;
      } else if (wasReeling && reason === 'slash') {
        owner.velocity.multiplyScalar(0.58);
      }
    }

    if (!h.isRemote && callbacks && callbacks.onIceHookEnd) {
      callbacks.onIceHookEnd({ hookId: h.hookId, reason });
    }
    return true;
  }

  /**
   * ヒモ（氷鎖）の見た目更新（ゼロアロケーション＋InstancedMesh 1ドローコール）
   */
  _updateHookGeometry(h, handOrigin) {
    const vis = h.vis;
    if (!vis) return;
    const tip = h.tipPos;
    const delta = this._tmpDir.subVectors(tip, handOrigin);
    const totalLen = Math.max(0.05, delta.length());
    _tmpFwd.copy(delta).divideScalar(totalLen);

    if (Math.abs(_tmpFwd.y) > 0.9) _tmpUpRef.set(1, 0, 0);
    else _tmpUpRef.set(0, 1, 0);
    const sideA = this._tmpSideA.crossVectors(_tmpFwd, _tmpUpRef).normalize();
    const sideB = this._tmpSideB.crossVectors(_tmpFwd, sideA).normalize();

    let waveAmp = 0;
    let waveFreq = 14.0;
    let waveSpeed = 42.0;
    let sag = 0;

    if (h.state === 'extending') {
      waveAmp = Math.min(0.46, 0.16 + totalLen * 0.018);
      sag = Math.min(0.45, totalLen * 0.015);
    } else if (h.state === 'reeling') {
      if (h.tensionTimer > 0) {
        const decay = h.tensionTimer / 0.26;
        waveAmp = 0.22 * decay * decay;
        waveFreq = 6.28;
        waveSpeed = 76.0;
      } else {
        waveAmp = 0.012;
      }
      sag = 0.02;
    } else {
      waveAmp = 0.18;
      waveFreq = 11.0;
      waveSpeed = 30.0;
    }

    const linePos = vis.linePos;
    const ribPos = vis.ribbonPos;
    const ribHalfW = h.state === 'reeling' ? 0.052 : 0.042;
    const hx = handOrigin.x, hy = handOrigin.y, hz = handOrigin.z;
    const dx = delta.x, dy = delta.y, dz = delta.z;
    const sax = sideA.x, say = sideA.y, saz = sideA.z;
    const sbx = sideB.x, sby = sideB.y, sbz = sideB.z;

    for (let i = 0; i < CHAIN_NODES; i++) {
      const t = i / (CHAIN_NODES - 1);
      const env = Math.sin(t * Math.PI);
      const oscA = Math.sin(t * waveFreq - h.age * waveSpeed) * waveAmp * env;
      const oscB = Math.cos(t * waveFreq * 0.72 - h.age * waveSpeed * 0.85) * waveAmp * 0.45 * env;
      const sagY = -sag * env;

      const px = hx + dx * t + sax * oscA + sbx * oscB;
      const py = hy + dy * t + say * oscA + sby * oscB + sagY;
      const pz = hz + dz * t + saz * oscA + sbz * oscB;

      const lIdx = i * 3;
      linePos[lIdx] = px;
      linePos[lIdx + 1] = py;
      linePos[lIdx + 2] = pz;

      const wScale = ribHalfW * (0.45 + env * 0.65);
      const r0 = (i * 2) * 3;
      ribPos[r0]     = px - sax * wScale;
      ribPos[r0 + 1] = py - say * wScale;
      ribPos[r0 + 2] = pz - saz * wScale;
      ribPos[r0 + 3] = px + sax * wScale;
      ribPos[r0 + 4] = py + say * wScale;
      ribPos[r0 + 5] = pz + saz * wScale;

      const r1 = (CHAIN_NODES * 2 + i * 2) * 3;
      ribPos[r1]     = px - sbx * wScale;
      ribPos[r1 + 1] = py - sby * wScale;
      ribPos[r1 + 2] = pz - sbz * wScale;
      ribPos[r1 + 3] = px + sbx * wScale;
      ribPos[r1 + 4] = py + sby * wScale;
      ribPos[r1 + 5] = pz + sbz * wScale;
    }

    vis.lineGeo.attributes.position.needsUpdate = true;
    vis.ribbonGeo.attributes.position.needsUpdate = true;

    // 14個の氷結晶リンクを InstancedMesh 1ドローコールで更新
    if (totalLen > 1.2) {
      vis.linksMesh.count = CHAIN_LINK_COUNT;
      const dummy = this._linkDummy;
      for (let k = 0; k < CHAIN_LINK_COUNT; k++) {
        const frac = (k + 0.5) / CHAIN_LINK_COUNT;
        const fIdx = frac * (CHAIN_NODES - 1);
        const i0 = Math.min(CHAIN_NODES - 2, Math.floor(fIdx));
        const alpha = fIdx - i0;
        const p0 = i0 * 3;
        const p1 = (i0 + 1) * 3;

        const lx = THREE.MathUtils.lerp(linePos[p0], linePos[p1], alpha);
        const ly = THREE.MathUtils.lerp(linePos[p0 + 1], linePos[p1 + 1], alpha);
        const lz = THREE.MathUtils.lerp(linePos[p0 + 2], linePos[p1 + 2], alpha);

        dummy.position.set(lx, ly, lz);
        dummy.scale.set(1, 1, 1);
        dummy.lookAt(linePos[p1], linePos[p1 + 1], linePos[p1 + 2]);
        dummy.rotateZ(k * 0.78 + h.age * 6.5);
        dummy.updateMatrix();
        vis.linksMesh.setMatrixAt(k, dummy.matrix);
      }
      vis.linksMesh.instanceMatrix.needsUpdate = true;
    } else {
      vis.linksMesh.count = 0;
    }

    // 先端の氷鉤アンカー
    vis.tipGroup.position.copy(tip);
    const prevIdx = (CHAIN_NODES - 2) * 3;
    this._tmpPrevPt.set(linePos[prevIdx], linePos[prevIdx + 1], linePos[prevIdx + 2]);
    if (this._tmpPrevPt.distanceToSquared(tip) > 1e-5) {
      _tmpLookTarget.copy(tip).sub(this._tmpPrevPt).add(tip);
      vis.tipGroup.lookAt(_tmpLookTarget);
    }
  }

  update(dt, physics, fighters, vfx, sound, callbacks) {
    for (let i = this.hooks.length - 1; i >= 0; i--) {
      const h = this.hooks[i];
      if (h.destroyed || !h.owner || h.owner.hp <= 0) {
        this._disposeHook(h);
        this.hooks.splice(i, 1);
        continue;
      }

      h.age += dt;
      if (h.tensionTimer > 0) h.tensionTimer = Math.max(0, h.tensionTimer - dt);

      this._writeOwnerHandOrigin(h.owner, _tmpHand);
      const cols = getThemeColors(h.theme);

      if (h.state === 'extending') {
        const step = CONFIG.ICE_HOOK_LAUNCH_SPEED * dt;
        _tmpPrevTip.copy(h.tipPos);
        _tmpNextTip.copy(_tmpPrevTip).addScaledVector(h.dir, step);

        if (!h.isRemote) {
          const wallHit = physics ? physics.raycast(_tmpPrevTip, h.dir, step + 0.45) : null;
          const segEnd = wallHit ? wallHit.point : _tmpNextTip;

          let hitEnemy = null;
          let enemyHitPt = null;
          if (fighters && fighters.length > 0) {
            for (let fi = 0; fi < fighters.length; fi++) {
              const target = fighters[fi];
              if (!target || target.hp <= 0 || isSameTeam(h.owner, target)) continue;
              if (target.isStealthed) continue;
              const seg = distancePointToSegment(target.getCenterPosition(), _tmpPrevTip, segEnd);
              if (seg.dist <= 1.25) {
                hitEnemy = target;
                enemyHitPt = seg.closest.clone();
                break;
              }
            }
          }

          if (hitEnemy) {
            h.state = 'reeling';
            h.reelAge = 0;
            h.tensionTimer = 0.26;
            h.targetFighter = hitEnemy;
            h.anchorPoint.copy(enemyHitPt);
            h.tipPos.copy(enemyHitPt);
            h.owner.isHookReeling = true;
            h.owner.iceAirSlashFloatCount = 0;
            h.owner.hoverTimer = 0;

            _tmpPull
              .subVectors(h.owner.getCenterPosition(), hitEnemy.getCenterPosition())
              .normalize()
              .multiplyScalar(CONFIG.ICE_HOOK_ENEMY_PULL_SPEED);
            _tmpPull.y = Math.max(_tmpPull.y, 4.2);

            hitEnemy.receiveMagicDamage(
              h.owner,
              CONFIG.ICE_HOOK_ENEMY_DAMAGE,
              _tmpPull.clone(),
              enemyHitPt,
              vfx,
              sound,
              callbacks,
              false
            );
            if (vfx) vfx.spawnIceShatter(enemyHitPt, _tmpNegDir.copy(h.dir).negate(), cols, true);
            if (sound) sound.playIceHookLatch(true);
            if (h.owner.isLocalPlayer && callbacks && callbacks.onCallout) {
              callbacks.onCallout('ICE HOOK LATCHED!', true, 650);
            }
            if (callbacks && callbacks.onIceHookLatch) {
              callbacks.onIceHookLatch({
                hookId: h.hookId,
                ax: Number(enemyHitPt.x.toFixed(3)),
                ay: Number(enemyHitPt.y.toFixed(3)),
                az: Number(enemyHitPt.z.toFixed(3)),
                targetId: hitEnemy.id,
              });
            }
          } else if (wallHit) {
            h.state = 'reeling';
            h.reelAge = 0;
            h.tensionTimer = 0.26;
            h.targetFighter = null;
            h.anchorPoint.copy(wallHit.point);
            h.tipPos.copy(wallHit.point);
            h.owner.isHookReeling = true;
            h.owner.iceAirSlashFloatCount = 0;
            h.owner.hoverTimer = 0;

            if (vfx) vfx.spawnIceShatter(wallHit.point, wallHit.normal, cols, false);
            if (sound) sound.playIceHookLatch(false);
            if (callbacks && callbacks.onIceHookLatch) {
              callbacks.onIceHookLatch({
                hookId: h.hookId,
                ax: Number(wallHit.point.x.toFixed(3)),
                ay: Number(wallHit.point.y.toFixed(3)),
                az: Number(wallHit.point.z.toFixed(3)),
                targetId: null,
              });
            }
          } else {
            h.tipPos.copy(_tmpNextTip);
            h.traveled += step;
            if (h.traveled >= CONFIG.ICE_HOOK_MAX_RANGE) {
              h.state = 'retracting';
              if (callbacks && callbacks.onIceHookEnd) {
                callbacks.onIceHookEnd({ hookId: h.hookId, reason: 'miss' });
              }
            }
          }
        } else {
          h.tipPos.copy(_tmpNextTip);
          h.traveled += step;
          if (h.traveled >= CONFIG.ICE_HOOK_MAX_RANGE + 2.0) {
            h.state = 'retracting';
          }
        }
      } else if (h.state === 'reeling') {
        h.reelAge += dt;

        if (h.targetFighter) {
          if (h.targetFighter.hp <= 0) {
            h.state = 'retracting';
            if (h.owner) h.owner.isHookReeling = false;
            if (!h.isRemote && callbacks && callbacks.onIceHookEnd) {
              callbacks.onIceHookEnd({ hookId: h.hookId, reason: 'target_ko' });
            }
          } else {
            h.anchorPoint.copy(h.targetFighter.getCenterPosition());
            h.tipPos.copy(h.anchorPoint);
          }
        }

        if (!h.isRemote && h.state === 'reeling') {
          const ownerCenter = h.owner.getCenterPosition();
          _tmpToAnchor.subVectors(h.anchorPoint, ownerCenter);
          const dist = _tmpToAnchor.length();

          if (dist <= CONFIG.ICE_HOOK_STOP_DIST || h.reelAge >= CONFIG.ICE_HOOK_MAX_REEL_TIME) {
            h.state = 'retracting';
            h.owner.isHookReeling = false;
            h.owner.hookActiveId = null;
            h.owner.velocity.multiplyScalar(0.42);
            h.owner.velocity.y = Math.max(h.owner.velocity.y, 4.8);
            if (callbacks && callbacks.onIceHookEnd) {
              callbacks.onIceHookEnd({ hookId: h.hookId, reason: 'arrived' });
            }
          } else {
            _tmpReelVel.copy(_tmpToAnchor).divideScalar(dist).multiplyScalar(CONFIG.ICE_HOOK_REEL_SPEED);
            _tmpReelVel.y += 2.2;
            h.owner.velocity.lerp(_tmpReelVel, Math.min(1, 18 * dt));
            h.owner.onGround = false;
            h.owner.isSliding = false;
            h.owner.isWallRunning = false;
            h.owner.isHovering = false;
            h.owner.doubleJumpAvailable = true;
          }
        } else if (h.isRemote && h.reelAge >= CONFIG.ICE_HOOK_MAX_REEL_TIME + 0.25) {
          h.state = 'retracting';
        }

        if (vfx && vfx.spawnIceSnowflake) {
          h.streamTimer -= dt;
          if (h.streamTimer <= 0) {
            h.streamTimer = 0.045;
            const frac = 0.15 + Math.random() * 0.75;
            _tmpLerpPt.copy(_tmpHand).lerp(h.tipPos, frac);
            _tmpFlow.subVectors(_tmpHand, h.tipPos).normalize().multiplyScalar(14.0);
            vfx.spawnIceSnowflake(_tmpLerpPt, _tmpFlow, Math.random() < 0.5 ? 0xffffff : cols.mid, 0.20, 0.24);
          }
        }
      } else if (h.state === 'retracting') {
        _tmpBackVec.subVectors(_tmpHand, h.tipPos);
        const rem = _tmpBackVec.length();
        const pullStep = 145.0 * dt;
        if (rem <= pullStep + 0.65 || h.age > 3.2) {
          this._disposeHook(h);
          this.hooks.splice(i, 1);
          continue;
        }
        h.tipPos.addScaledVector(_tmpBackVec.divideScalar(rem), pullStep);
      }

      this._updateHookGeometry(h, _tmpHand);
    }
  }
}
