import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors, createDynamicLightningSpearRig } from './FighterVisuals.js';
import { mergeOrientedBoxesToGeometry } from '../stages/VoxelSculptor.js';

// 毎フレームのGCスパイクを防ぐモジュール共有スクラッチベクタ
const _vDelta = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _vUpRef = new THREE.Vector3();
const _vSideA = new THREE.Vector3();
const _vSideB = new THREE.Vector3();
const _vSegAB = new THREE.Vector3();
const _vSegAP = new THREE.Vector3();
const _vUpY = new THREE.Vector3(0, 1, 0);
const _vDownY = new THREE.Vector3(0, -1, 0);
const _vAxisX = new THREE.Vector3(1, 0, 0);
const _vAxisZ = new THREE.Vector3(0, 0, 1);

// 落雷ヒット判定＆段差・壁刺さりアース落ち用定数
const STRIKE_BELOW_REACH = 6.5;       // 段差・壁中腹刺さりでも下に届く縦幅
const STRIKE_ABOVE_PAD = 1.0;         // 雷雲上端の縦余白
const STRIKE_ACTIVE_HIT_WINDOW = 0.16; // 着弾直後の持続ヒット判定窓（秒・重複なし）
const STRIKE_EARTH_MIN_DROP = 0.75;   // この高さ以上の段差・壁上着弾で地表アース落ち演出を発火

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

function distancePointToSegment(point, segStart, segEnd) {
  _vSegAB.subVectors(segEnd, segStart);
  const lenSq = _vSegAB.lengthSq();
  if (lenSq < 1e-6) return { dist: point.distanceTo(segStart), closest: segStart.clone() };
  _vSegAP.subVectors(point, segStart);
  const t = THREE.MathUtils.clamp(_vSegAP.dot(_vSegAB) / lenSq, 0, 1);
  const closest = segStart.clone().addScaledVector(_vSegAB, t);
  return { dist: point.distanceTo(closest), closest };
}

/**
 * 2点間を結ぶ極細ジグザグ稲妻リボン（交差2枚メッシュ）のジオメトリ生成
 */
function buildLightningRibbonGeometry(segs = 12) {
  const vertCount = (segs + 1) * 4;
  const positions = new Float32Array(vertCount * 3);
  const indices = [];
  for (let p = 0; p < 2; p++) {
    const base = p * (segs + 1) * 2;
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * 任意の2点（startPt → endPt）を結ぶジグザグ稲妻リボン頂点をゼロアロケーションで更新
 */
function updateWorldBoltRibbon(geo, segs, startPt, endPt, halfWidth, jitterAmp, seedPhase, taperBothEnds = false) {
  const pos = geo.attributes.position.array;
  _vDelta.subVectors(endPt, startPt);
  const len = Math.max(0.05, _vDelta.length());
  _vFwd.copy(_vDelta).divideScalar(len);
  if (Math.abs(_vFwd.y) > 0.9) _vUpRef.set(1, 0, 0);
  else _vUpRef.set(0, 1, 0);
  _vSideA.crossVectors(_vFwd, _vUpRef).normalize();
  _vSideB.crossVectors(_vFwd, _vSideA).normalize();

  const ax = _vSideA.x, ay = _vSideA.y, az = _vSideA.z;
  const bx = _vSideB.x, by = _vSideB.y, bz = _vSideB.z;
  const sx = startPt.x, sy = startPt.y, sz = startPt.z;
  const dx = _vDelta.x, dy = _vDelta.y, dz = _vDelta.z;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const env = Math.sin(t * Math.PI);
    const jA = (Math.sin(i * 15.73 + seedPhase * 8.1) * 0.65 + Math.cos(i * 6.31 - seedPhase * 12.7) * 0.35) * jitterAmp * env;
    const jB = (Math.cos(i * 11.41 + seedPhase * 10.3) * 0.65 + Math.sin(i * 7.89 + seedPhase * 9.1) * 0.35) * jitterAmp * env;

    const px = sx + dx * t + ax * jA + bx * jB;
    const py = sy + dy * t + ay * jA + by * jB;
    const pz = sz + dz * t + az * jA + bz * jB;

    const w = taperBothEnds ? halfWidth * (0.16 + env * 0.84) : halfWidth * (0.72 + env * 0.35);

    const r0 = (i * 2) * 3;
    pos[r0]     = px - ax * w; pos[r0 + 1] = py - ay * w; pos[r0 + 2] = pz - az * w;
    pos[r0 + 3] = px + ax * w; pos[r0 + 4] = py + ay * w; pos[r0 + 5] = pz + az * w;

    const r1 = ((segs + 1) * 2 + i * 2) * 3;
    pos[r1]     = px - bx * w; pos[r1 + 1] = py - by * w; pos[r1 + 2] = pz - bz * w;
    pos[r1 + 3] = px + bx * w; pos[r1 + 4] = py + by * w; pos[r1 + 5] = pz + bz * w;
  }
  geo.attributes.position.needsUpdate = true;
}

/**
 * 閉じたジグザグ放電アークリング（刺さり槍の周囲・E落雷予測範囲の動的放電表現）
 */
function updateJaggedElectricRing(geo, segs, center, axisA, axisB, normal, radius, halfWidth, radialJitter, heightJitter, seedPhase) {
  const pos = geo.attributes.position.array;
  const cx = center.x, cy = center.y, cz = center.z;
  const nx = normal.x, ny = normal.y, nz = normal.z;
  const ax = axisA.x, ay = axisA.y, az = axisA.z;
  const bx = axisB.x, by = axisB.y, bz = axisB.z;

  for (let i = 0; i <= segs; i++) {
    const idx = i % segs;
    const ang = (idx / segs) * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const jR = (Math.sin(idx * 17.31 + seedPhase * 9.1) * 0.62 + Math.cos(idx * 7.73 - seedPhase * 13.7) * 0.38) * radialJitter;
    const jH = Math.abs(Math.sin(idx * 11.97 + seedPhase * 11.3)) * heightJitter;
    const r = Math.max(0.15, radius + jR);

    const radX = ax * cosA + bx * sinA;
    const radY = ay * cosA + by * sinA;
    const radZ = az * cosA + bz * sinA;

    const px = cx + radX * r + nx * jH;
    const py = cy + radY * r + ny * jH;
    const pz = cz + radZ * r + nz * jH;

    const r0 = (i * 2) * 3;
    pos[r0]     = px - radX * halfWidth; pos[r0 + 1] = py - radY * halfWidth; pos[r0 + 2] = pz - radZ * halfWidth;
    pos[r0 + 3] = px + radX * halfWidth; pos[r0 + 4] = py + radY * halfWidth; pos[r0 + 5] = pz + radZ * halfWidth;

    const r1 = ((segs + 1) * 2 + i * 2) * 3;
    pos[r1]     = px - nx * halfWidth; pos[r1 + 1] = py - ny * halfWidth; pos[r1 + 2] = pz - nz * halfWidth;
    pos[r1 + 3] = px + nx * halfWidth; pos[r1 + 4] = py + ny * halfWidth; pos[r1 + 5] = pz + nz * halfWidth;
  }
  geo.attributes.position.needsUpdate = true;
}

function getPlaneBasis(normal) {
  const n = normal.clone().normalize();
  const ref = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const axisA = new THREE.Vector3().crossVectors(n, ref).normalize();
  const axisB = new THREE.Vector3().crossVectors(n, axisA).normalize();
  return { normal: n, axisA, axisB };
}

// =============================================================================
// 共有キャッシュジオメトリ（落雷ごとのジオメトリ乱造・破棄コストをゼロ化）
// =============================================================================
const CLOUD_MERGED_BODY_GEO = mergeOrientedBoxesToGeometry([
  { x:  0.0, y:  0.0, z:  0.0, w: 6.4, h: 2.5, d: 6.4, color: 0x161c2b, ao: 0.92 },
  { x: -3.4, y: -0.2, z:  1.3, w: 4.4, h: 2.0, d: 4.2, color: 0x2b364d, ao: 0.98 },
  { x:  3.5, y: -0.1, z: -1.1, w: 4.6, h: 2.1, d: 4.4, color: 0x2b364d, ao: 0.98 },
  { x:  0.7, y:  0.7, z:  3.1, w: 4.2, h: 2.0, d: 4.0, color: 0x161c2b, ao: 0.94 },
  { x: -1.4, y:  0.6, z: -3.2, w: 4.4, h: 2.1, d: 4.1, color: 0x161c2b, ao: 0.94 },
  { x: -2.8, y:  0.5, z: -2.2, w: 3.6, h: 1.7, d: 3.4, color: 0x2b364d, ao: 1.00 },
  { x:  2.9, y:  0.5, z:  2.3, w: 3.6, h: 1.7, d: 3.5, color: 0x161c2b, ao: 0.94 },
  { x:  0.0, y:  1.7, z:  0.0, w: 4.4, h: 1.6, d: 4.4, color: 0x334155, ao: 1.04 },
]);
const CLOUD_FLASH_GEO = new THREE.BoxGeometry(4.2, 0.9, 4.2);
const SHOCK_DOME_GEO = new THREE.SphereGeometry(1.0, 14, 10);
const SHOCK_WIRE_GEO = new THREE.IcosahedronGeometry(1.06, 1);

/**
 * Eキー「雷雲招来」用：2メッシュ統合の軽量大型ボクセル暗雲（共有ジオメトリ使用）
 */
function createVoxelThundercloudVisual(themeCols) {
  const group = new THREE.Group();

  const cloudBodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    emissive: themeCols.deep,
    emissiveIntensity: 0.28,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
    transparent: true,
    opacity: 0.94,
  });
  const innerFlashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const bodyMesh = new THREE.Mesh(CLOUD_MERGED_BODY_GEO, cloudBodyMat);
  const flashMesh = new THREE.Mesh(CLOUD_FLASH_GEO, innerFlashMat);
  flashMesh.position.set(0, -1.05, 0);
  group.add(bodyMesh, flashMesh);

  return { group, cloudBodyMat, innerFlashMat, mats: [cloudBodyMat, innerFlashMat] };
}

export class LightningConstructManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<object>} */
    this.spears = [];
    /** @type {Array<object>} */
    this.strikes = [];
    /** @type {Array<object>} */
    this.tethers = [];
    /** @type {Array<object>} */
    this.shockBursts = [];
    this._triggeredShockIds = new Set();
    this._seq = 1;
    this._elapsed = 0;

    // 負荷軽減①：常駐PointLight 1灯（シーン追加/削除を行わず WebGL シェーダー再コンパイルを完全ゼロ化！）
    this.flashLight = new THREE.PointLight(0xeef6ff, 0, 34, 1.5);
    this.flashLight.position.set(0, -100, 0);
    this.scene.add(this.flashLight);
  }

  clear() {
    for (let i = this.spears.length - 1; i >= 0; i--) {
      this._disposeSpear(this.spears[i]);
    }
    this.spears.length = 0;

    for (let i = this.strikes.length - 1; i >= 0; i--) {
      this._disposeStrike(this.strikes[i]);
    }
    this.strikes.length = 0;

    for (let i = this.tethers.length - 1; i >= 0; i--) {
      this._disposeTether(this.tethers[i]);
    }
    this.tethers.length = 0;

    for (let i = this.shockBursts.length - 1; i >= 0; i--) {
      this._disposeShockBurst(this.shockBursts[i]);
    }
    this.shockBursts.length = 0;
    this._triggeredShockIds.clear();

    if (this.flashLight) {
      this.flashLight.intensity = 0;
    }
  }

  _disposeEmbedVfx(sp) {
    if (!sp || !sp.embedVfx) return;
    sp.embedVfx.meshes.forEach((item) => {
      this.scene.remove(item.mesh);
      item.geo.dispose();
      item.mat.dispose();
    });
    sp.embedVfx = null;
  }

  _disposeSpear(sp) {
    if (!sp) return;
    sp.destroyed = true;
    if (sp.root) this.scene.remove(sp.root);
    if (sp.spearRig && sp.spearRig.userData.dispose) sp.spearRig.userData.dispose();
    this._disposeEmbedVfx(sp);
  }

  _disposeStrike(st) {
    if (!st) return;
    st.destroyed = true;
    if (st.cloud && st.cloud.group) this.scene.remove(st.cloud.group);
    if (st.cloud && st.cloud.mats) {
      st.cloud.mats.forEach((m) => m.dispose());
    }
    if (st.precursors) {
      st.precursors.forEach((p) => {
        this.scene.remove(p.mesh);
        p.geo.dispose();
        p.mat.dispose();
      });
    }
    if (st.warnVfx) {
      st.warnVfx.forEach((item) => {
        this.scene.remove(item.mesh);
        item.geo.dispose();
        item.mat.dispose();
      });
    }
    if (st.bolts) {
      st.bolts.forEach((b) => {
        this.scene.remove(b.mesh);
        b.geo.dispose();
        b.mat.dispose();
      });
    }
    if (st.groundArcs) {
      st.groundArcs.forEach((a) => {
        this.scene.remove(a.mesh);
        a.geo.dispose();
        a.mat.dispose();
      });
    }
    if (st.shockDome) {
      // SHOCK_DOME_GEO / SHOCK_WIRE_GEO はモジュール共有のためマテリアルのみ破棄
      this.scene.remove(st.shockDome.mesh);
      st.shockDome.mat.dispose();
      this.scene.remove(st.shockDome.wireMesh);
      st.shockDome.wireMat.dispose();
    }
    st.pendingBlockHits = [];
  }

  _disposeTether(t) {
    if (!t) return;
    if (t.mesh) {
      this.scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mesh.material.dispose();
    }
  }

  _disposeShockBurst(sb) {
    if (!sb) return;
    if (sb.group) this.scene.remove(sb.group);
    if (sb.geos) sb.geos.forEach((g) => g.dispose());
    if (sb.mats) sb.mats.forEach((m) => m.dispose());
  }

  /**
   * 案①：帯電強化槍の着弾地点に「一周ビリっとエリア」（半径5.0m・約0.48秒の単発放電バースト）を生成！
   * - 外周を繋ぐ10本のジグザグ放電リング＋中心から放射する8本のジグザグ電撃アーク＋瞬間プラズマ球
   * - ローカル術者側で範囲内の敵へ 5ダメ＆3.0秒麻痺を付与（オンライン時は damage_hit + lightning_shock 同期）
   */
  _triggerShockBurst(centerPos, owner, vfx, sound, callbacks, fighters = [], opts = {}) {
    const isRemote = Boolean(opts.isRemote);
    const shockId = opts.shockId || `lshk_${owner?.id || 'x'}_${this._seq++}_${Math.floor(Math.random() * 9999)}`;
    if (this._triggeredShockIds.has(shockId)) return;
    this._triggeredShockIds.add(shockId);
    if (this._triggeredShockIds.size > 120) {
      const oldest = this._triggeredShockIds.values().next().value;
      this._triggeredShockIds.delete(oldest);
    }

    const radius = Number(opts.radius) || CONFIG.LIGHTNING_SHOCK_RADIUS;
    const dur = CONFIG.LIGHTNING_SHOCK_VISUAL_DUR || 0.48;
    const cols = getThemeColors(opts.theme || owner?.theme || 'blue');

    const group = new THREE.Group();
    const geos = [];
    const mats = [];

    // 1. 着弾点の周囲を一周繋ぐ10辺ジグザグ放電リング（ビリビリ感の主役）
    const ringCount = 10;
    const ringBolts = [];
    for (let k = 0; k < ringCount; k++) {
      const a0 = (k / ringCount) * Math.PI * 2;
      const a1 = ((k + 1) / ringCount) * Math.PI * 2;
      const geo = buildLightningRibbonGeometry(8);
      const mat = new THREE.MeshBasicMaterial({
        color: k % 2 === 0 ? 0xfef08a : cols.spark,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      group.add(mesh);
      geos.push(geo);
      mats.push(mat);
      ringBolts.push({ geo, mat, segs: 8, a0, a1 });
    }

    // 2. 爆心から四方へ走る8本の放射ジグザグ放電アーク
    const spokeCount = 8;
    const spokeBolts = [];
    for (let k = 0; k < spokeCount; k++) {
      const ang = (k / spokeCount) * Math.PI * 2 + 0.18;
      const elev = (k % 3 - 1) * 0.24;
      const dir = new THREE.Vector3(Math.cos(ang), elev, Math.sin(ang)).normalize();
      const geo = buildLightningRibbonGeometry(7);
      const mat = new THREE.MeshBasicMaterial({
        color: k % 2 === 0 ? 0xffffff : 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      group.add(mesh);
      geos.push(geo);
      mats.push(mat);
      spokeBolts.push({ geo, mat, segs: 7, dir });
    }

    // 3. 瞬間プラズマ放電ドーム（範囲5.0mの視認性をくっきり補助）
    const domeGeo = new THREE.IcosahedronGeometry(1.0, 1);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.position.copy(centerPos);
    domeMesh.scale.setScalar(radius * 0.3);
    group.add(domeMesh);
    geos.push(domeGeo);
    mats.push(domeMat);

    this.scene.add(group);
    this.shockBursts.push({
      shockId,
      center: centerPos.clone(),
      radius,
      group,
      ringBolts,
      spokeBolts,
      domeMesh,
      domeMat,
      geos,
      mats,
      timer: dur,
      maxDur: dur,
      jitterTimer: 99,
    });

    if (vfx) {
      vfx.spawnShockRing(centerPos, _vUpY, 0xfef08a, 0.4, radius * 1.06, 0.34);
      vfx.spawnShockRing(centerPos, _vUpY, cols.spark, 0.3, radius * 0.92, 0.42, 0.65);
      vfx.spawnSparks(centerPos, 0xfef08a, 16, 14, 0.13, 6);
      vfx.spawnSparks(centerPos, 0x38bdf8, 12, 12, 0.11, 4);
    }
    if (sound && sound.playLightningShockBurst) {
      sound.playLightningShockBurst();
    }

    if (!isRemote && callbacks && callbacks.onLightningShock) {
      callbacks.onLightningShock({
        shockId,
        px: Number(centerPos.x.toFixed(3)),
        py: Number(centerPos.y.toFixed(3)),
        pz: Number(centerPos.z.toFixed(3)),
        radius,
        theme: owner?.theme || 'blue',
      });
    }

    // ローカル術者側でのダメージ(5)＆麻痺(3.0s)判定（敵のみ対象・味方/自傷なし）
    if (!isRemote && fighters && fighters.length > 0) {
      const effRad = radius + (CONFIG.FIGHTER_RADIUS || 0.5) + 0.15;
      for (let fi = 0; fi < fighters.length; fi++) {
        const target = fighters[fi];
        if (!target || target.hp <= 0 || isSameTeam(owner, target)) continue;
        const tCenter = target.getCenterPosition();
        const diff = new THREE.Vector3().subVectors(tCenter, centerPos);
        if (diff.length() <= effRad) {
          const push = diff.lengthSq() > 0.01 ? diff.normalize().multiplyScalar(4.2) : new THREE.Vector3(0, 2.5, 0);
          push.y = Math.max(push.y, 2.2);
          target.receiveMagicDamage(owner, CONFIG.LIGHTNING_SHOCK_DAMAGE, push, tCenter, vfx, sound, callbacks, false, {
            applyParalyze: true,
          });
        }
      }
    }
  }

  applyRemoteShockBurst(ev, vfx, sound) {
    if (!ev) return;
    const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
    this._triggerShockBurst(pos, null, vfx, sound, null, [], {
      isRemote: true,
      shockId: ev.shockId,
      radius: Number(ev.radius) || CONFIG.LIGHTNING_SHOCK_RADIUS,
      theme: ev.theme || 'red',
    });
  }

  getActivePrimarySpear(owner) {
    if (!owner) return null;
    for (let i = 0; i < this.spears.length; i++) {
      const sp = this.spears[i];
      if (!sp.destroyed && !sp.isInfinite && sp.owner === owner) {
        return sp;
      }
    }
    return null;
  }

  hasEmbeddedPrimarySpear(owner) {
    const sp = this.getActivePrimarySpear(owner);
    return Boolean(sp && sp.state === 'embedded');
  }

  /**
   * Qバフ発動時：場に出ている通常槍を消去して手元へ新槍を生成（E落雷の併用を確実に遮断）
   */
  clearPrimarySpearsForOwner(owner) {
    if (!owner) return;
    for (let i = this.spears.length - 1; i >= 0; i--) {
      const sp = this.spears[i];
      if (!sp.isInfinite && sp.owner === owner) {
        this._disposeSpear(sp);
        this.spears.splice(i, 1);
      }
    }
    owner.lightningHasSpear = true;
    owner.lightningSpearState = 'held';
  }

  /**
   * 提案A：回収時に自分と槍を一瞬だけ電撃の糸で繋ぐ視覚演出
   */
  _spawnRecallTether(fromPos, toPos, theme) {
    const cols = getThemeColors(theme);
    const geo = buildLightningRibbonGeometry(10);
    updateWorldBoltRibbon(geo, 10, fromPos, toPos, 0.048, 0.24, Math.random() * 50, true);
    const mat = new THREE.MeshBasicMaterial({
      color: cols.core,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.tethers.push({ mesh, geo, mat, life: 0.18, maxLife: 0.18 });
  }

  /**
   * LMB：雷槍の投擲（通常ロング雷槍 3.45m & Qバフ無限ショート槍 1.95m の両対応）
   */
  throwSpear(owner, origin, direction, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    const isInfinite = Boolean(opts.isInfinite);
    const isCharged = Boolean(opts.isCharged);
    const isRemote = Boolean(opts.isRemote);
    const dir = direction.clone().normalize();
    const spearId = opts.spearId || `lsp_${owner.id}_${this._seq++}_${Math.floor(Math.random() * 9999)}`;
    const theme = owner.theme || 'blue';
    const cols = getThemeColors(theme);

    if (!isInfinite) {
      for (let i = this.spears.length - 1; i >= 0; i--) {
        if (!this.spears[i].isInfinite && this.spears[i].owner === owner) {
          this._disposeSpear(this.spears[i]);
          this.spears.splice(i, 1);
        }
      }
      owner.lightningHasSpear = false;
      owner.lightningSpearState = 'flying';
    }

    const root = new THREE.Group();
    root.position.copy(origin);
    root.lookAt(origin.clone().add(dir));
    // 通常槍は堂々たるロングスピア(3.45m)、Qバフ無限連投時はショートサイズ(1.95m)
    const spearRig = createDynamicLightningSpearRig(theme, {
      length: isInfinite ? 1.95 : 3.45,
      thicknessScale: isInfinite ? 0.95 : 1.24,
      segs: isInfinite ? 10 : 12,
    });
    root.add(spearRig);
    this.scene.add(root);

    const spear = {
      spearId,
      owner,
      theme,
      cols,
      isInfinite,
      isCharged,
      shockTriggered: false,
      isRemote,
      state: 'flying', // 'flying' | 'embedded' | 'returning' | 'striking'
      pos: origin.clone(),
      surfacePos: origin.clone(),
      vel: dir.clone().multiplyScalar(CONFIG.LIGHTNING_SPEAR_SPEED),
      dir: dir.clone(),
      damage: isInfinite ? CONFIG.LIGHTNING_BUFF_SPEAR_DAMAGE : CONFIG.LIGHTNING_SPEAR_DAMAGE,
      traveled: 0,
      age: 0,
      trailTimer: 0,
      hitIds: new Set(),
      returnHitIds: new Set(),
      embeddedBlock: null,
      embeddedNormal: new THREE.Vector3(0, 1, 0),
      embedVfx: null,
      root,
      spearRig,
      destroyed: false,
    };

    this.spears.push(spear);

    if (sound && sound.playLightningThrow) sound.playLightningThrow(isInfinite);
    if (vfx) {
      vfx.spawnShockRing(origin, dir, 0xfef08a, 0.16, 1.3, 0.16);
      vfx.spawnSparks(origin, cols.spark, 8, 9, 0.09, 6);
    }

    if (!isRemote && callbacks && callbacks.onLightningThrow) {
      callbacks.onLightningThrow({
        spearId,
        isInfinite,
        isCharged,
        ox: Number(origin.x.toFixed(3)),
        oy: Number(origin.y.toFixed(3)),
        oz: Number(origin.z.toFixed(3)),
        dx: Number(dir.x.toFixed(4)),
        dy: Number(dir.y.toFixed(4)),
        dz: Number(dir.z.toFixed(4)),
      });
    }

    return spear;
  }

  /**
   * LMB 再押下：投げた／刺さった通常槍をブーメランのように手元へ呼び戻す
   */
  recallSpear(owner, vfx, sound, callbacks, opts = {}) {
    if (!owner) return false;
    const sp = opts.spearId
      ? this.spears.find((s) => !s.destroyed && s.spearId === opts.spearId)
      : this.getActivePrimarySpear(owner);
    if (!sp || sp.isInfinite) return false;
    if (sp.state === 'returning' || sp.state === 'striking') return false;

    sp.state = 'returning';
    sp.embeddedBlock = null;
    sp.returnHitIds.clear();
    owner.lightningSpearState = 'returning';
    this._disposeEmbedVfx(sp);

    const handPos = owner.getEyePosition().addScaledVector(owner.getRightVector(), 0.35).add(new THREE.Vector3(0, -0.2, 0));
    this._spawnRecallTether(handPos, sp.pos, sp.theme);

    if (sound && sound.playLightningRecall) sound.playLightningRecall();
    if (vfx) {
      vfx.spawnShockRing(sp.pos, new THREE.Vector3().subVectors(handPos, sp.pos).normalize(), sp.cols.mid, 0.22, 1.8, 0.2);
      vfx.spawnSparks(sp.pos, 0xfef08a, 10, 10, 0.1, 4);
    }

    if (!opts.isRemote && callbacks && callbacks.onLightningRecall) {
      callbacks.onLightningRecall({ spearId: sp.spearId });
    }
    return true;
  }

  /**
   * Eキー：壁・床に刺さっている槍の頭上へ大型ボクセル雷雲を召喚し、
   *        動的ジグザグ放電予兆（0.42秒）ののち超派手・高破壊＆軽量な落雷を叩き込む！
   */
  triggerCloudStrike(owner, physics, vfx, sound, callbacks, opts = {}) {
    if (!owner) return false;
    const isRemote = Boolean(opts.isRemote);

    let targetPos = opts.targetPos ? opts.targetPos.clone() : null;
    let sp = opts.spearId
      ? this.spears.find((s) => !s.destroyed && s.spearId === opts.spearId)
      : this.getActivePrimarySpear(owner);

    if (!isRemote) {
      if (!sp || sp.state !== 'embedded') return false;
      targetPos = (sp.surfacePos || sp.pos).clone();
    } else if (!targetPos && sp) {
      targetPos = (sp.surfacePos || sp.pos).clone();
    }
    if (!targetPos) return false;

    if (sp) {
      sp.state = 'striking';
      owner.lightningSpearState = 'striking';
    }

    const theme = owner.theme || 'blue';
    const cols = getThemeColors(theme);
    const quality = (vfx && vfx.quality) || 'high';

    // 刺さり面法線方向へ 0.6m 逃がしてから真上へ天井チェック（壁面刺さり時の壁自身への誤衝突を防止）
    const embedNormal = (sp && sp.embeddedNormal && sp.embeddedNormal.lengthSq() > 0.01)
      ? sp.embeddedNormal.clone().normalize()
      : new THREE.Vector3(0, 1, 0);
    let cloudHeight = CONFIG.LIGHTNING_STRIKE_CLOUD_HEIGHT;
    if (physics) {
      const ceilOrigin = targetPos.clone()
        .addScaledVector(embedNormal, 0.6)
        .add(new THREE.Vector3(0, 0.4, 0));
      const ceilHit = physics.raycast(ceilOrigin, _vUpY, cloudHeight);
      if (ceilHit && ceilHit.distance > 4.5) {
        cloudHeight = Math.max(4.5, ceilHit.distance - 1.2);
      }
    }
    const cloudPos = targetPos.clone().add(new THREE.Vector3(0, cloudHeight, 0));

    const cloud = createVoxelThundercloudVisual(cols);
    cloud.group.position.copy(cloudPos);
    cloud.group.scale.setScalar(0.2);
    this.scene.add(cloud.group);

    // 先行放電ボルト（雲 → 刺さった槍）
    const precursors = [];
    const preDefs = quality === 'low'
      ? [{ color: 0xfef08a, w: 0.09, jitter: 0.75, op: 0.85 }]
      : [
          { color: 0xffffff, w: 0.06, jitter: 0.55, op: 0.85 },
          { color: 0xfef08a, w: 0.11, jitter: 0.95, op: 0.72 },
        ];
    preDefs.forEach((pc, idx) => {
      const geo = buildLightningRibbonGeometry(12);
      updateWorldBoltRibbon(geo, 12, cloudPos, targetPos, pc.w, pc.jitter, Math.random() * 60 + idx * 17, false);
      const mat = new THREE.MeshBasicMaterial({
        color: pc.color,
        transparent: true,
        opacity: pc.op,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      precursors.push({ mesh, geo, mat, baseW: pc.w, jitter: pc.jitter, baseOp: pc.op });
    });

    // 2重の動的ジグザグ放電リング＋放射帯電亀裂で落雷範囲(半径5.8m)を雷らしく表現
    const warnVfx = [];
    const ringCenter = targetPos.clone().add(new THREE.Vector3(0, 0.16, 0));
    const R = CONFIG.LIGHTNING_STRIKE_RADIUS;
    const ringSegs = quality === 'low' ? 22 : 28;

    [
      { color: 0xfef08a, w: 0.085, rJit: 0.34, hJit: 0.24, op: 0.88, segs: ringSegs, blend: THREE.AdditiveBlending },
      { color: cols.mid, w: 0.145, rJit: 0.52, hJit: 0.32, op: 0.72, segs: ringSegs, blend: THREE.NormalBlending },
    ].forEach((rc, idx) => {
      const geo = buildLightningRibbonGeometry(rc.segs);
      updateJaggedElectricRing(geo, rc.segs, ringCenter, _vAxisX, _vAxisZ, _vUpY, R, rc.w, rc.rJit, rc.hJit, Math.random() * 50 + idx * 9);
      const mat = new THREE.MeshBasicMaterial({
        color: rc.color,
        transparent: true,
        opacity: rc.op,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: rc.blend,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      warnVfx.push({ kind: 'ring', mesh, geo, mat, segs: rc.segs, w: rc.w, rJit: rc.rJit, hJit: rc.hJit, baseOp: rc.op });
    });

    const spokeCount = quality === 'low' ? 4 : 6;
    for (let k = 0; k < spokeCount; k++) {
      const ang = (k / spokeCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const endPt = ringCenter.clone().add(new THREE.Vector3(Math.cos(ang) * R * 0.96, 0, Math.sin(ang) * R * 0.96));
      const geo = buildLightningRibbonGeometry(8);
      updateWorldBoltRibbon(geo, 8, ringCenter, endPt, 0.055, 0.38, Math.random() * 50 + k * 7, true);
      const mat = new THREE.MeshBasicMaterial({
        color: k % 2 === 0 ? 0xfef08a : cols.core,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      warnVfx.push({ kind: 'spoke', mesh, geo, mat, endPt, baseOp: 0.78 });
    }

    const strikeId = opts.strikeId || `lst_${owner.id}_${this._seq++}`;
    const strike = {
      strikeId,
      owner,
      spear: sp || null,
      theme,
      cols,
      quality,
      isRemote,
      embedNormal,
      targetPos,
      earthGroundPos: null,
      ringCenter,
      cloudPos,
      hitIds: new Set(),
      cloud,
      precursors,
      warnVfx,
      bolts: [],
      groundArcs: [],
      shockDome: null,
      pendingBlockHits: [],
      phase: 'charging', // 'charging' (0.42s) -> 'impact' (0.64s)
      timer: CONFIG.LIGHTNING_STRIKE_DELAY,
      impactDuration: 0.64,
      wave2Fired: false,
      wave3Fired: false,
      jitterTimer: 0,
      destroyed: false,
    };

    this.strikes.push(strike);

    if (sound && sound.playLightningCloudWarn) sound.playLightningCloudWarn();
    if (!isRemote && callbacks && callbacks.onLightningStrike) {
      callbacks.onLightningStrike({
        strikeId,
        spearId: sp ? sp.spearId : null,
        tx: Number(targetPos.x.toFixed(3)),
        ty: Number(targetPos.y.toFixed(3)),
        tz: Number(targetPos.z.toFixed(3)),
      });
    }

    return true;
  }

  _restoreSpearToOwner(sp, vfx, sound, reason = 'recovered') {
    const owner = sp.owner;
    this._disposeSpear(sp);
    if (!owner || sp.isInfinite) return;

    owner.lightningHasSpear = true;
    owner.lightningSpearState = 'held';
    if (reason === 'caught') {
      owner.lightningCatchThrowLock = CONFIG.LIGHTNING_SPEAR_CATCH_LOCK;
    }
    if (owner.fpRig && owner.fpRig.triggerLightningCatch) {
      owner.fpRig.triggerLightningCatch();
    }
    if (owner.isLocalPlayer && sound && sound.playLightningRecall && reason !== 'silent') {
      sound.playLightningRecall();
    }
    if (vfx && owner.hp > 0) {
      const handPos = owner.getEyePosition().addScaledVector(owner.getRightVector(), 0.35).add(new THREE.Vector3(0, -0.2, 0));
      vfx.spawnSparks(handPos, 0xfef08a, 8, 6, 0.08, 2);
    }
  }

  /**
   * 壁・床への突き刺さり：窪みに埋まらないよう手前へ引き出し、周囲に動的ジグザグ放電リング＋枝放電を展開
   */
  _embedSpear(sp, hitPoint, hitNormal, blockRef, vfx, sound) {
    sp.state = 'embedded';
    sp.surfacePos.copy(hitPoint).addScaledVector(hitNormal, 0.06);
    sp.pos.copy(hitPoint).addScaledVector(sp.dir, -0.78).addScaledVector(hitNormal, 0.12);
    sp.vel.set(0, 0, 0);
    sp.embeddedBlock = blockRef || null;
    sp.embeddedNormal.copy(hitNormal);
    sp.root.position.copy(sp.pos);
    sp.root.lookAt(sp.pos.clone().add(sp.dir));

    if (sp.owner && !sp.isInfinite) {
      sp.owner.lightningSpearState = 'embedded';
    }

    if (!sp.isInfinite && !sp.embedVfx) {
      const basis = getPlaneBasis(hitNormal);
      const center = sp.surfacePos.clone().addScaledVector(basis.normal, 0.08);
      const meshes = [];

      [
        { color: 0xfef08a, w: 0.042, rad: 0.72, rJit: 0.18, hJit: 0.10, op: 0.88, segs: 16, blend: THREE.AdditiveBlending },
        { color: sp.cols.mid, w: 0.068, rad: 0.86, rJit: 0.24, hJit: 0.14, op: 0.68, segs: 16, blend: THREE.NormalBlending },
      ].forEach((rc, idx) => {
        const geo = buildLightningRibbonGeometry(rc.segs);
        updateJaggedElectricRing(geo, rc.segs, center, basis.axisA, basis.axisB, basis.normal, rc.rad, rc.w, rc.rJit, rc.hJit, Math.random() * 50 + idx * 7);
        const mat = new THREE.MeshBasicMaterial({
          color: rc.color,
          transparent: true,
          opacity: rc.op,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: rc.blend,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        meshes.push({ kind: 'ring', mesh, geo, mat, segs: rc.segs, w: rc.w, rad: rc.rad, rJit: rc.rJit, hJit: rc.hJit });
      });

      for (let b = 0; b < 4; b++) {
        const ang = (b / 4) * Math.PI * 2 + 0.35;
        const tipPt = center.clone()
          .addScaledVector(basis.axisA, Math.cos(ang) * 1.15)
          .addScaledVector(basis.axisB, Math.sin(ang) * 1.15)
          .addScaledVector(basis.normal, 0.06);
        const geo = buildLightningRibbonGeometry(6);
        updateWorldBoltRibbon(geo, 6, center, tipPt, 0.032, 0.16, Math.random() * 40 + b * 5, true);
        const mat = new THREE.MeshBasicMaterial({
          color: b % 2 === 0 ? 0xffffff : sp.cols.spark,
          transparent: true,
          opacity: 0.82,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        meshes.push({ kind: 'branch', mesh, geo, mat, ang, len: 1.15, tipPt });
      }

      sp.embedVfx = { center, basis, meshes, jitterAccum: 0 };
    }

    if (vfx) {
      vfx.spawnShockRing(hitPoint, hitNormal, 0xfef08a, 0.2, 1.8, 0.22);
      vfx.spawnSparks(hitPoint, sp.cols.spark, 12, 10, 0.1, 10);
    }
    if (sound && sound.playLightningHit) sound.playLightningHit(false);
  }

  /**
   * 負荷軽減②：キューに積んだ破壊対象ブロックを1フレームあたり最大2個ずつ連鎖爆砕する
   */
  _processPendingBlockHits(st, maxPerTick, stage, physics, vfx, sound, callbacks) {
    if (!stage || !st.pendingBlockHits || st.pendingBlockHits.length === 0) return;
    let processed = 0;
    while (processed < maxPerTick && st.pendingBlockHits.length > 0) {
      const item = st.pendingBlockHits.shift();
      if (!item || !item.block || item.block.destroyed) continue;
      stage.damageBlock(
        item.block,
        CONFIG.LIGHTNING_STRIKE_WALL_DAMAGE,
        item.closest,
        item.blastDir,
        vfx,
        sound,
        physics,
        st.owner,
        {
          isBeam: true,
          radius: CONFIG.LIGHTNING_STRIKE_CARVE_RADIUS,
          seed: item.seed,
          isRemote: false,
          callbacks,
        }
      );
      processed += 1;
    }
  }

  /**
   * 落雷ダメージ判定（着弾時＋着弾直後0.16秒の持続窓で呼び出し・hitIdsで1人1ヒットに制限）
   * - 水平：落雷半径 5.8m + ファイター体格半径 0.5m = 実効 6.3m
   * - 垂直：敵の足元〜頭頂と [targetPos.y - 6.5m, cloudPos.y + 1.0m] の上下オーバーラップ判定
   */
  _applyStrikeDamage(st, fighters, vfx, sound, callbacks, beastConstructs = null) {
    if (st.isRemote || !fighters || fighters.length === 0) return;
    const effRadius = CONFIG.LIGHTNING_STRIKE_RADIUS + (CONFIG.FIGHTER_RADIUS || 0.5);
    const rSq = effRadius * effRadius;
    const strikeMinY = st.targetPos.y - STRIKE_BELOW_REACH;
    const strikeMaxY = st.cloudPos.y + STRIKE_ABOVE_PAD;

    for (let i = 0; i < fighters.length; i++) {
      const target = fighters[i];
      if (!target || target.hp <= 0 || isSameTeam(st.owner, target)) continue;
      if (st.hitIds.has(target.id)) continue;

      const tCenter = target.getCenterPosition();
      const dx = tCenter.x - st.targetPos.x;
      const dz = tCenter.z - st.targetPos.z;
      const horizDistSq = dx * dx + dz * dz;
      if (horizDistSq > rSq) continue;

      const fMinY = target.position.y;
      const fMaxY = target.position.y + (target.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT);
      if (fMaxY < strikeMinY || fMinY > strikeMaxY) continue;

      st.hitIds.add(target.id);
      const push = new THREE.Vector3(dx, 0, dz);
      if (push.lengthSq() < 0.01) push.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      push.normalize().multiplyScalar(CONFIG.LIGHTNING_STRIKE_KNOCKBACK);
      push.y = 8.5;
      target.receiveMagicDamage(st.owner, CONFIG.LIGHTNING_STRIKE_DAMAGE, push, tCenter, vfx, sound, callbacks, true);
    }
    if (beastConstructs && !st.isRemote) {
      beastConstructs.damageSummonsInRadius(st.targetPos, CONFIG.LIGHTNING_STRIKE_RADIUS, CONFIG.LIGHTNING_STRIKE_DAMAGE, st.owner, vfx, sound, callbacks);
    }
  }

  /**
   * E落雷の着弾爆発（軽量化＋段差アース落ち＋体格＆上下オーバーラップ判定）：
   * - 4層極太雷柱＋分岐サブ落雷＋常駐PointLight瞬間フラッシュ（再コンパイルゼロ）
   * - 共有ジオメトリ3D電撃衝撃ドーム＋放射地表ジグザグ放電＋3重衝撃波＋瓦礫飛散
   * - 半径5.8m内の敵へ28ダメージ＆強ノックバック＋最大6ブロックを2個/フレームで連鎖爆砕！
   */
  _executeStrikeImpact(st, physics, stage, fighters, earthConstructs, vfx, sound, callbacks, beastConstructs = null) {
    st.phase = 'impact';
    st.timer = st.impactDuration;
    const q = (vfx && vfx.quality) || st.quality || 'high';
    st.quality = q;

    if (st.precursors) {
      st.precursors.forEach((p) => {
        this.scene.remove(p.mesh);
        p.geo.dispose();
        p.mat.dispose();
      });
      st.precursors = [];
    }

    // 1. 極太メイン雷柱＋周囲へ枝分かれする分岐サブ落雷（画質設定に合わせて最適密度化）
    const boltSegs = q === 'low' ? 10 : 14;
    const boltConfigs = [
      { w: 0.78, jitter: 0.92, color: 0xffffff,    op: 1.00, off: new THREE.Vector3(0, 0, 0), blend: THREE.AdditiveBlending },
      { w: 1.34, jitter: 1.25, color: st.cols.mid, op: 0.84, off: new THREE.Vector3(0, 0, 0), blend: THREE.NormalBlending },
    ];
    if (q !== 'low') {
      boltConfigs.push({ w: 1.02, jitter: 1.35, color: 0xfef08a, op: 0.92, off: new THREE.Vector3(0, 0, 0), blend: THREE.AdditiveBlending });
    }
    if (q === 'high') {
      boltConfigs.push({ w: 1.95, jitter: 0.65, color: st.cols.core, op: 0.42, off: new THREE.Vector3(0, 0, 0), blend: THREE.AdditiveBlending });
    }
    const branchCount = q === 'low' ? 3 : (q === 'medium' ? 4 : 6);
    for (let b = 0; b < branchCount; b++) {
      const ang = (b / branchCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const dist = 2.0 + Math.random() * 3.4;
      boltConfigs.push({
        w: 0.24 + Math.random() * 0.14,
        jitter: 2.1,
        color: b % 2 === 0 ? 0xfef08a : st.cols.mid,
        op: 0.92,
        off: new THREE.Vector3(Math.cos(ang) * dist, 0, Math.sin(ang) * dist),
        blend: THREE.AdditiveBlending,
      });
    }
    boltConfigs.forEach((bc, idx) => {
      const geo = buildLightningRibbonGeometry(boltSegs);
      const endP = st.targetPos.clone().add(bc.off);
      updateWorldBoltRibbon(geo, boltSegs, st.cloudPos, endP, bc.w, bc.jitter, Math.random() * 100 + idx * 13, false);
      const mat = new THREE.MeshBasicMaterial({
        color: bc.color,
        transparent: true,
        opacity: bc.op,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: bc.blend,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      st.bolts.push({ mesh, geo, mat, segs: boltSegs, baseOp: bc.op, startP: st.cloudPos, endP, w: bc.w, jitter: bc.jitter });
    });

    // 提案A：段差や壁中腹に刺さった落雷では、着弾点から真下の地面（最大6.5m下）へ太いアース落雷を貫通させる
    st.earthGroundPos = null;
    if (physics) {
      const probeOrigin = st.targetPos.clone();
      // 壁面に刺さっている場合は法線の水平成分側へ少し逃がして真下の床を確実に捉える
      const hnx = st.embedNormal ? st.embedNormal.x : 0;
      const hnz = st.embedNormal ? st.embedNormal.z : 0;
      const hLen = Math.hypot(hnx, hnz);
      if (hLen > 0.25) {
        probeOrigin.x += (hnx / hLen) * 0.48;
        probeOrigin.z += (hnz / hLen) * 0.48;
      }
      probeOrigin.y -= 0.08;
      const groundHit = physics.raycast(probeOrigin, _vDownY, STRIKE_BELOW_REACH);
      if (groundHit && (st.targetPos.y - groundHit.point.y) >= STRIKE_EARTH_MIN_DROP) {
        st.earthGroundPos = groundHit.point.clone();
        const earthSegs = q === 'low' ? 8 : 10;
        const earthBolts = [
          { w: 0.56, jitter: 0.62, color: 0xffffff,    op: 0.98, blend: THREE.AdditiveBlending },
          { w: 0.96, jitter: 0.88, color: st.cols.mid, op: 0.84, blend: THREE.NormalBlending },
        ];
        if (q !== 'low') {
          earthBolts.push({ w: 0.72, jitter: 0.95, color: 0xfef08a, op: 0.90, blend: THREE.AdditiveBlending });
        }
        earthBolts.forEach((eb, idx) => {
          const geo = buildLightningRibbonGeometry(earthSegs);
          updateWorldBoltRibbon(geo, earthSegs, st.targetPos, st.earthGroundPos, eb.w, eb.jitter, Math.random() * 100 + idx * 19, false);
          const mat = new THREE.MeshBasicMaterial({
            color: eb.color,
            transparent: true,
            opacity: eb.op,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: eb.blend,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.frustumCulled = false;
          this.scene.add(mesh);
          st.bolts.push({
            mesh, geo, mat,
            segs: earthSegs,
            baseOp: eb.op,
            startP: st.targetPos,
            endP: st.earthGroundPos,
            w: eb.w,
            jitter: eb.jitter,
          });
        });
      }
    }

    // 2. 着弾点から周囲6.6mまで地面を這い裂く放射状・地表ジグザグ放電アーク
    const groundOrigin = st.targetPos.clone().add(new THREE.Vector3(0, 0.24, 0));
    const groundArcCount = q === 'low' ? 4 : (q === 'medium' ? 6 : 8);
    const groundArcSegs = q === 'low' ? 8 : 10;
    for (let g = 0; g < groundArcCount; g++) {
      const ang = (g / groundArcCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const len = 5.4 + Math.random() * 1.4;
      const endP = groundOrigin.clone().add(new THREE.Vector3(Math.cos(ang) * len, 0.05, Math.sin(ang) * len));
      const geo = buildLightningRibbonGeometry(groundArcSegs);
      updateWorldBoltRibbon(geo, groundArcSegs, groundOrigin, endP, 0.16, 0.65, Math.random() * 90 + g * 11, true);
      const mat = new THREE.MeshBasicMaterial({
        color: g % 2 === 0 ? 0xffffff : 0xfef08a,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      st.groundArcs.push({ mesh, geo, mat, segs: groundArcSegs, origin: groundOrigin, endP });
    }
    if (st.earthGroundPos) {
      const lowerOrigin = st.earthGroundPos.clone().add(new THREE.Vector3(0, 0.20, 0));
      const lowerArcCount = q === 'low' ? 2 : 4;
      for (let g = 0; g < lowerArcCount; g++) {
        const ang = (g / lowerArcCount) * Math.PI * 2 + 0.35 + (Math.random() - 0.5) * 0.25;
        const len = 4.6 + Math.random() * 1.4;
        const endP = lowerOrigin.clone().add(new THREE.Vector3(Math.cos(ang) * len, 0.04, Math.sin(ang) * len));
        const geo = buildLightningRibbonGeometry(groundArcSegs);
        updateWorldBoltRibbon(geo, groundArcSegs, lowerOrigin, endP, 0.14, 0.58, Math.random() * 90 + g * 15, true);
        const mat = new THREE.MeshBasicMaterial({
          color: g % 2 === 0 ? 0xfef08a : st.cols.mid,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        st.groundArcs.push({ mesh, geo, mat, segs: groundArcSegs, origin: lowerOrigin, endP });
      }
    }

    // 3. 着弾点から急膨張する3D電撃衝撃ドーム（共有ジオメトリ再利用）
    const domeMat = new THREE.MeshBasicMaterial({
      color: st.cols.mid,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const domeMesh = new THREE.Mesh(SHOCK_DOME_GEO, domeMat);
    domeMesh.position.copy(st.targetPos);
    domeMesh.scale.setScalar(0.9);
    this.scene.add(domeMesh);

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wireMesh = new THREE.Mesh(SHOCK_WIRE_GEO, wireMat);
    wireMesh.position.copy(st.targetPos);
    wireMesh.scale.setScalar(0.95);
    this.scene.add(wireMesh);
    st.shockDome = { mesh: domeMesh, mat: domeMat, wireMesh, wireMat };

    // 4. 落雷着弾と同時に刺さっていた槍は消滅し、手元へ新しい雷槍を即生成！
    if (st.spear && !st.spear.destroyed) {
      const idx = this.spears.indexOf(st.spear);
      this._disposeSpear(st.spear);
      if (idx !== -1) this.spears.splice(idx, 1);
    }
    if (st.owner && st.owner.hp > 0) {
      st.owner.lightningHasSpear = true;
      st.owner.lightningSpearState = 'held';
      if (st.owner.fpRig && st.owner.fpRig.triggerLightningCatch) {
        st.owner.fpRig.triggerLightningCatch();
      }
    }

    // 5. 轟音SE・第1波衝撃リング・高圧スパーク＆焦げ跡＆瓦礫飛散
    if (sound && sound.playLightningStrike) sound.playLightningStrike();
    if (sound && sound.playHeavyImpact) sound.playHeavyImpact(1.0);
    if (vfx) {
      const sparkMult = q === 'low' ? 0.45 : (q === 'medium' ? 0.72 : 1.0);
      vfx.spawnShockRing(st.targetPos, _vUpY, 0xffffff, 0.75, CONFIG.LIGHTNING_STRIKE_RADIUS * 1.45, 0.36);
      vfx.spawnShockRing(st.targetPos, _vUpY, 0xfef08a, 0.55, CONFIG.LIGHTNING_STRIKE_RADIUS * 1.75, 0.46);
      vfx.spawnSparks(st.targetPos, 0xffffff, Math.round(18 * sparkMult), 22, 0.18, 14);
      vfx.spawnSparks(st.targetPos, 0xfef08a, Math.round(24 * sparkMult), 20, 0.17, 14);
      vfx.spawnSparks(st.targetPos, st.cols.spark, Math.round(20 * sparkMult), 17, 0.15, 12);
      // 修正：VFXManager の正式メソッド名 spawnSurfaceCrater を安全呼び出し！
      if (vfx.spawnSurfaceCrater) {
        vfx.spawnSurfaceCrater(st.targetPos, _vUpY, 3.4);
      }
      // 提案A：段差・壁下のアース落着点にも衝撃波リング・スパーク・焦げ跡を展開
      if (st.earthGroundPos) {
        vfx.spawnShockRing(st.earthGroundPos, _vUpY, 0xfef08a, 0.65, CONFIG.LIGHTNING_STRIKE_RADIUS * 1.35, 0.38);
        vfx.spawnSparks(st.earthGroundPos, 0xfef08a, Math.round(14 * sparkMult), 16, 0.14, 10);
        if (vfx.spawnSurfaceCrater) {
          vfx.spawnSurfaceCrater(st.earthGroundPos, _vUpY, 2.8);
        }
      }
      if (vfx.spawnPersistentDebris) {
        vfx.spawnPersistentDebris(
          st.targetPos.clone().add(new THREE.Vector3(0, 0.5, 0)),
          new THREE.Vector3(2.4, 1.4, 2.4),
          0x4b5563,
          _vUpY,
          q === 'low' ? 4 : 8
        );
      }
    }

    // 6. 距離減衰カメラシェイク（発動者本人＋落雷の近くにいるローカルプレイヤーへ衝撃を伝える）
    if (callbacks && callbacks.onGroundThud) {
      let shakeAmt = (st.owner && st.owner.isLocalPlayer) ? 0.34 : 0;
      if (fighters && fighters.length > 0) {
        for (let i = 0; i < fighters.length; i++) {
          const f = fighters[i];
          if (f && f.isLocalPlayer) {
            const d = f.getCenterPosition().distanceTo(st.targetPos);
            if (d < 34.0) {
              const proxShake = Math.max(0.14, (1 - d / 34.0) * 0.56);
              shakeAmt = Math.max(shakeAmt, proxShake);
            }
            break;
          }
        }
      }
      if (shakeAmt > 0) callbacks.onGroundThud(shakeAmt);
    }

    // 7. 広範囲落雷ダメージ（段差-6.5m対応＋敵体格半径加算＋着弾0.16s持続窓の初フレーム判定）
    this._applyStrikeDamage(st, fighters, vfx, sound, callbacks, beastConstructs);

    // 8. 高破壊・建物連鎖爆砕：範囲内の岩壁は即粉砕、ステージブロックは近い順最大6個を2個/フレームで分散穿孔！
    if (!st.isRemote) {
      const blastReach = CONFIG.LIGHTNING_STRIKE_RADIUS + 1.4;
      const blastReachSq = blastReach * blastReach;

      if (earthConstructs && Array.isArray(earthConstructs.walls)) {
        for (let wi = 0; wi < earthConstructs.walls.length; wi++) {
          const wall = earthConstructs.walls[wi];
          if (!wall || wall.destroyed || !wall.baseCenter) continue;
          if (wall.baseCenter.distanceToSquared(st.targetPos) <= blastReachSq) {
            const pushDir = new THREE.Vector3().subVectors(wall.baseCenter, st.targetPos).normalize();
            earthConstructs.damageEarthWall(wall, true, st.targetPos, pushDir, physics, vfx, sound, {
              isRemote: false,
              callbacks,
            });
          }
        }
      }

      if (stage && Array.isArray(stage.destructibles)) {
        const hits = [];
        for (let bi = 0; bi < stage.destructibles.length; bi++) {
          const block = stage.destructibles[bi];
          if (!block || block.destroyed || !block.basePos || !block.size) continue;
          const hx = block.size.x * 0.5;
          const hy = block.size.y * 0.5;
          const hz = block.size.z * 0.5;
          const cx = THREE.MathUtils.clamp(st.targetPos.x, block.basePos.x - hx, block.basePos.x + hx);
          const cy = THREE.MathUtils.clamp(st.targetPos.y, block.basePos.y - hy, block.basePos.y + hy);
          const cz = THREE.MathUtils.clamp(st.targetPos.z, block.basePos.z - hz, block.basePos.z + hz);
          const dSq = (cx - st.targetPos.x) ** 2 + (cy - st.targetPos.y) ** 2 + (cz - st.targetPos.z) ** 2;
          if (dSq <= blastReachSq) {
            hits.push({ block, dSq, closest: new THREE.Vector3(cx, cy, cz) });
          }
        }
        hits.sort((a, b) => a.dSq - b.dSq);
        const maxBlocks = CONFIG.LIGHTNING_STRIKE_MAX_BLOCKS || 6;
        st.pendingBlockHits = [];
        for (let hi = 0; hi < Math.min(maxBlocks, hits.length); hi++) {
          const item = hits[hi];
          const blastDir = new THREE.Vector3().subVectors(item.closest, st.targetPos);
          if (blastDir.lengthSq() < 0.01) blastDir.set(0, -1, 0);
          else blastDir.normalize();
          st.pendingBlockHits.push({
            block: item.block,
            closest: item.closest,
            blastDir,
            seed: Math.floor(Math.random() * 999999) + 1 + hi * 31,
          });
        }
        // 着弾フレームで最も近い2ブロックを即爆砕、残りは次フレーム以降2個ずつ連鎖爆砕してCPUスパイクを劇的に抑制
        this._processPendingBlockHits(st, 2, stage, physics, vfx, sound, callbacks);
      }
    }
  }

  update(dt, physics, stage, fighters, earthConstructs, vfx, sound, callbacks, beastConstructs = null) {
    this._elapsed += dt;

    // 1. 回収電撃ワイヤーのフェード更新
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      const t = this.tethers[i];
      t.life -= dt;
      t.mat.opacity = Math.max(0, t.life / t.maxLife) * 0.92;
      if (t.life <= 0) {
        this._disposeTether(t);
        this.tethers.splice(i, 1);
      }
    }

    // 2. 雷槍（飛翔・刺さり・ブーメラン帰還）の更新
    for (let i = this.spears.length - 1; i >= 0; i--) {
      const sp = this.spears[i];
      if (sp.destroyed || !sp.owner || sp.owner.hp <= 0) {
        this._disposeSpear(sp);
        this.spears.splice(i, 1);
        continue;
      }

      sp.age += dt;
      const intensity = sp.state === 'striking' ? 2.2 : (sp.isCharged && !sp.shockTriggered ? 2.25 : (sp.state === 'returning' ? 1.55 : 1.15));
      sp.spearRig.userData.updateSpearVisual(dt, this._elapsed, intensity, null);

      if (sp.state === 'flying') {
        sp.vel.y -= CONFIG.LIGHTNING_SPEAR_GRAVITY * dt;
        const prevPos = sp.pos.clone();
        const stepVec = sp.vel.clone().multiplyScalar(dt);
        const stepDist = stepVec.length();
        const nextPos = prevPos.clone().add(stepVec);
        const moveDir = stepDist > 1e-5 ? stepVec.clone().divideScalar(stepDist) : sp.dir.clone();
        sp.dir.copy(moveDir);

        // 敵への貫通ヒット判定（敵に当たっても止まらず後ろの壁／床へ刺さる！）
        if (fighters && fighters.length > 0) {
          for (let fi = 0; fi < fighters.length; fi++) {
            const target = fighters[fi];
            if (!target || target.hp <= 0 || isSameTeam(sp.owner, target)) continue;
            if (sp.hitIds.has(target.id)) continue;
            const seg = distancePointToSegment(target.getCenterPosition(), prevPos, nextPos);
            if (seg.dist <= CONFIG.LIGHTNING_SPEAR_HIT_RADIUS) {
              sp.hitIds.add(target.id);
              const push = moveDir.clone().multiplyScalar(CONFIG.LIGHTNING_SPEAR_KNOCKBACK);
              push.y = Math.max(push.y, 2.8);
              target.receiveMagicDamage(sp.owner, sp.damage, push, seg.closest, vfx, sound, callbacks, false);
              if (vfx) {
                vfx.spawnShockRing(seg.closest, moveDir.clone().negate(), 0xfef08a, 0.22, 1.9, 0.22);
                vfx.spawnSparks(seg.closest, sp.cols.spark, 14, 12, 0.11, 8);
              }
              if (sound && sound.playLightningHit) sound.playLightningHit(false);
              // Q帯電強化槍：敵直撃地点で単発ビリビリ放電エリアを1回だけ展開（槍26＋放電5＋3秒麻痺）
              if (sp.isCharged && !sp.shockTriggered) {
                sp.shockTriggered = true;
                this._triggerShockBurst(seg.closest, sp.owner, vfx, sound, callbacks, fighters, {
                  isRemote: sp.isRemote,
                  shockId: `${sp.spearId}_shock`,
                  theme: sp.theme,
                });
              }
            }
          }
        }

        if (beastConstructs && !sp.isRemote) {
          beastConstructs.checkSegmentHitSummons(prevPos, nextPos, CONFIG.LIGHTNING_SPEAR_HIT_RADIUS, sp.owner, sp.damage, moveDir, vfx, sound, callbacks);
        }

        // 壁・床への衝突判定
        const wallHit = physics ? physics.raycast(prevPos, moveDir, stepDist + 0.35) : null;
        if (wallHit) {
          const block = wallHit.collider.blockRef;
          if (!sp.isRemote) {
            if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
              earthConstructs.damageEarthWall(block, false, wallHit.point, moveDir, physics, vfx, sound, {
                isRemote: false,
                callbacks,
              });
            } else if (block && !block.destroyed && stage) {
              stage.damageBlock(block, CONFIG.LIGHTNING_SPEAR_WALL_DAMAGE, wallHit.point, moveDir, vfx, sound, physics, sp.owner, {
                isBeam: false,
                radius: 1.15,
                seed: Math.floor(Math.random() * 999999) + 1,
                isRemote: false,
                callbacks,
              });
            }
          }

          if (sp.isInfinite) {
            if (vfx) {
              vfx.spawnShockRing(wallHit.point, wallHit.normal, 0xfef08a, 0.18, 1.5, 0.18);
              vfx.spawnSparks(wallHit.point, sp.cols.spark, 10, 9, 0.1, 8);
            }
            if (sound && sound.playLightningHit) sound.playLightningHit(false);
            this._disposeSpear(sp);
            this.spears.splice(i, 1);
            continue;
          } else {
            if (sp.isCharged && !sp.shockTriggered) {
              sp.shockTriggered = true;
              const burstPt = wallHit.point.clone().addScaledVector(wallHit.normal, 0.25);
              this._triggerShockBurst(burstPt, sp.owner, vfx, sound, callbacks, fighters, {
                isRemote: sp.isRemote,
                shockId: `${sp.spearId}_shock`,
                theme: sp.theme,
              });
            }
            this._embedSpear(sp, wallHit.point, wallHit.normal, block, vfx, sound);
            continue;
          }
        }

        sp.pos.copy(nextPos);
        sp.traveled += stepDist;
        sp.root.position.copy(sp.pos);
        sp.root.lookAt(sp.pos.clone().add(sp.dir));

        sp.trailTimer -= dt;
        if (sp.trailTimer <= 0 && vfx) {
          sp.trailTimer = 0.04;
          vfx.spawnSparks(sp.pos, Math.random() < 0.5 ? 0xfef08a : sp.cols.mid, 1, 3.5, 0.08, 2);
        }

        const outOfBounds =
          sp.pos.y < CONFIG.UPDRAFT_TRIGGER_Y - 2.0 ||
          sp.traveled >= CONFIG.LIGHTNING_SPEAR_MAX_DIST ||
          sp.age >= CONFIG.LIGHTNING_SPEAR_MAX_FLIGHT_TIME;
        if (outOfBounds) {
          if (sp.isInfinite) {
            this._disposeSpear(sp);
          } else {
            this._restoreSpearToOwner(sp, vfx, sound, 'lost');
          }
          this.spears.splice(i, 1);
          continue;
        }
      } else if (sp.state === 'embedded' || sp.state === 'striking') {
        if (sp.state === 'embedded' && sp.embeddedBlock && sp.embeddedBlock.destroyed) {
          this._restoreSpearToOwner(sp, vfx, sound, 'block_broken');
          this.spears.splice(i, 1);
          continue;
        }

        if (sp.embedVfx) {
          sp.embedVfx.jitterAccum += dt;
          if (sp.embedVfx.jitterAccum >= 0.048) {
            sp.embedVfx.jitterAccum = 0;
            const ev = sp.embedVfx;
            const pulse = 0.85 + 0.25 * Math.sin(this._elapsed * 14.0);
            const seedBase = this._elapsed * 25.0 + Math.random() * 10;
            ev.meshes.forEach((item, idx) => {
              if (item.kind === 'ring') {
                updateJaggedElectricRing(
                  item.geo, item.segs, ev.center, ev.basis.axisA, ev.basis.axisB, ev.basis.normal,
                  item.rad * pulse, item.w, item.rJit, item.hJit, seedBase + idx * 9
                );
              } else {
                const a = item.ang + Math.sin(this._elapsed * 8.0 + idx) * 0.4;
                const l = item.len * (0.75 + Math.random() * 0.45);
                item.tipPt.copy(ev.center)
                  .addScaledVector(ev.basis.axisA, Math.cos(a) * l)
                  .addScaledVector(ev.basis.axisB, Math.sin(a) * l)
                  .addScaledVector(ev.basis.normal, 0.05 + Math.random() * 0.14);
                updateWorldBoltRibbon(item.geo, 6, ev.center, item.tipPt, 0.032, 0.18, seedBase + idx * 5, true);
              }
            });
          }
        }

        sp.trailTimer -= dt;
        if (sp.trailTimer <= 0 && vfx) {
          sp.trailTimer = 0.14;
          vfx.spawnSparks(sp.surfacePos || sp.pos, 0xfef08a, 1, 4.5, 0.08, 2);
        }
      } else if (sp.state === 'returning') {
        const targetHand = sp.owner.getEyePosition()
          .addScaledVector(sp.owner.getRightVector(), 0.25)
          .add(new THREE.Vector3(0, -0.18, 0));
        const prevPos = sp.pos.clone();
        const toOwner = new THREE.Vector3().subVectors(targetHand, prevPos);
        const remDist = toOwner.length();
        const step = CONFIG.LIGHTNING_SPEAR_RETURN_SPEED * dt;

        if (remDist <= step + 0.9 || sp.age > 12.0) {
          this._restoreSpearToOwner(sp, vfx, sound, 'caught');
          this.spears.splice(i, 1);
          continue;
        }

        const retDir = toOwner.divideScalar(remDist);
        const nextPos = prevPos.clone().addScaledVector(retDir, step);

        if (fighters && fighters.length > 0) {
          for (let fi = 0; fi < fighters.length; fi++) {
            const target = fighters[fi];
            if (!target || target.hp <= 0 || isSameTeam(sp.owner, target)) continue;
            if (sp.returnHitIds.has(target.id)) continue;
            const seg = distancePointToSegment(target.getCenterPosition(), prevPos, nextPos);
            if (seg.dist <= CONFIG.LIGHTNING_SPEAR_HIT_RADIUS + 0.15) {
              sp.returnHitIds.add(target.id);
              const push = retDir.clone().multiplyScalar(CONFIG.LIGHTNING_SPEAR_KNOCKBACK * 0.85);
              push.y = Math.max(push.y, 3.0);
              target.receiveMagicDamage(sp.owner, CONFIG.LIGHTNING_SPEAR_RETURN_DAMAGE, push, seg.closest, vfx, sound, callbacks, true);
              if (vfx) {
                vfx.spawnShockRing(seg.closest, retDir.clone().negate(), 0xfef08a, 0.26, 2.3, 0.24);
                vfx.spawnSparks(seg.closest, 0xfef08a, 18, 13, 0.12, 6);
              }
              if (sound && sound.playLightningHit) sound.playLightningHit(true);
            }
          }
        }

        sp.pos.copy(nextPos);
        sp.dir.copy(retDir);
        sp.root.position.copy(sp.pos);
        sp.root.lookAt(sp.pos.clone().add(sp.dir));

        sp.trailTimer -= dt;
        if (sp.trailTimer <= 0 && vfx) {
          sp.trailTimer = 0.03;
          vfx.spawnSparks(sp.pos, 0xfef08a, 2, 4.5, 0.08, 1);
        }
      }
    }

    // 3. E「雷雲招来・落雷」の予兆＆着弾フェード更新＋常駐PointLight輝度合成
    let bestFlashIntensity = 0;
    let bestFlashPos = null;

    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const st = this.strikes[i];
      if (st.destroyed) {
        this._disposeStrike(st);
        this.strikes.splice(i, 1);
        continue;
      }

      st.timer -= dt;
      st.jitterTimer += dt;

      if (st.phase === 'charging') {
        const prog = 1 - Math.max(0, st.timer / CONFIG.LIGHTNING_STRIKE_DELAY);
        const cloudScale = 0.25 + (1 - Math.pow(1 - prog, 2)) * 0.95;
        st.cloud.group.scale.setScalar(cloudScale);
        st.cloud.innerFlashMat.opacity = 0.45 + Math.abs(Math.sin(this._elapsed * 38.0)) * 0.55;

        if (st.jitterTimer >= 0.036) {
          st.jitterTimer = 0;
          const seed = this._elapsed * 30 + Math.random() * 20;
          if (st.precursors) {
            st.precursors.forEach((p, idx) => {
              updateWorldBoltRibbon(p.geo, 12, st.cloudPos, st.targetPos, p.baseW * (0.85 + prog * 1.15), p.jitter, seed + idx * 17, false);
            });
          }
          if (st.warnVfx) {
            const R = CONFIG.LIGHTNING_STRIKE_RADIUS;
            st.warnVfx.forEach((item, idx) => {
              item.mat.opacity = item.baseOp * (0.55 + prog * 0.45);
              if (item.kind === 'ring') {
                updateJaggedElectricRing(item.geo, item.segs, st.ringCenter, _vAxisX, _vAxisZ, _vUpY, R, item.w * (0.9 + prog * 0.4), item.rJit, item.hJit, seed + idx * 11);
              } else {
                updateWorldBoltRibbon(item.geo, 8, st.ringCenter, item.endPt, 0.05 + prog * 0.06, 0.42, seed + idx * 7, true);
              }
            });
          }
        }

        if (st.timer <= 0) {
          this._executeStrikeImpact(st, physics, stage, fighters, earthConstructs, vfx, sound, callbacks, beastConstructs);
        }
      } else if (st.phase === 'impact') {
        const elapsedImp = st.impactDuration - st.timer;
        const remRatio = Math.max(0, st.timer / st.impactDuration);

        // 着弾直後 0.16秒間の持続ヒット判定窓（1フレームズレの素通りを防止・重複ヒットなし）
        if (elapsedImp <= STRIKE_ACTIVE_HIT_WINDOW) {
          this._applyStrikeDamage(st, fighters, vfx, sound, callbacks, beastConstructs);
        }

        // 負荷軽減②：未処理の周囲ブロックを2個/フレームずつ連鎖爆砕
        if (st.pendingBlockHits && st.pendingBlockHits.length > 0) {
          this._processPendingBlockHits(st, 2, stage, physics, vfx, sound, callbacks);
        }

        // 時間差で第2波・第3波の衝撃波リングを地表へ放つ（段差アース落ち時は下の地面にも第2波を展開）
        if (!st.wave2Fired && elapsedImp >= 0.075 && vfx) {
          st.wave2Fired = true;
          vfx.spawnShockRing(st.targetPos, _vUpY, st.cols.mid, 0.55, CONFIG.LIGHTNING_STRIKE_RADIUS * 2.05, 0.42);
          if (st.earthGroundPos) {
            vfx.spawnShockRing(st.earthGroundPos, _vUpY, st.cols.mid, 0.55, CONFIG.LIGHTNING_STRIKE_RADIUS * 1.85, 0.40);
          }
        }
        if (!st.wave3Fired && elapsedImp >= 0.16 && vfx) {
          st.wave3Fired = true;
          vfx.spawnShockRing(st.targetPos, _vUpY, 0xfef08a, 0.45, CONFIG.LIGHTNING_STRIKE_RADIUS * 2.35, 0.48);
        }

        // 常駐PointLightの瞬間フラッシュ計算（low画質ではライト計算も省略）
        if (st.quality !== 'low') {
          const lightRem = Math.max(0, 1 - elapsedImp / 0.36);
          const fInt = 16.0 * lightRem * lightRem;
          if (fInt > bestFlashIntensity) {
            bestFlashIntensity = fInt;
            bestFlashPos = st.targetPos;
          }
        }

        // 3D電撃衝撃ドームの急膨張＆フェード
        if (st.shockDome) {
          const domeProg = Math.min(1, elapsedImp / 0.42);
          const domeEase = 1 - Math.pow(1 - domeProg, 3);
          const rad = THREE.MathUtils.lerp(0.9, CONFIG.LIGHTNING_STRIKE_RADIUS * 1.18, domeEase);
          st.shockDome.mesh.scale.setScalar(rad);
          st.shockDome.wireMesh.scale.setScalar(rad * 1.05);
          st.shockDome.wireMesh.rotation.y += dt * 3.5;
          const domeAlpha = Math.max(0, 1 - domeProg);
          st.shockDome.mat.opacity = 0.46 * domeAlpha * domeAlpha;
          st.shockDome.wireMat.opacity = 0.85 * domeAlpha;
        }

        st.cloud.cloudBodyMat.opacity = Math.min(0.94, remRatio * 1.5);
        st.cloud.innerFlashMat.opacity = remRatio * 0.95;

        const shouldJitter = st.jitterTimer >= 0.038;
        if (shouldJitter) st.jitterTimer = 0;

        if (st.warnVfx) {
          st.warnVfx.forEach((item) => {
            item.mat.opacity = item.baseOp * Math.pow(remRatio, 1.5);
          });
        }
        for (let b = 0; b < st.bolts.length; b++) {
          const bolt = st.bolts[b];
          bolt.mat.opacity = bolt.baseOp * Math.pow(remRatio, 1.25);
          if (shouldJitter && remRatio > 0.14) {
            updateWorldBoltRibbon(bolt.geo, bolt.segs, bolt.startP || st.cloudPos, bolt.endP, bolt.w * (0.45 + remRatio * 0.65), bolt.jitter, Math.random() * 100 + b * 17, false);
          }
        }
        for (let g = 0; g < st.groundArcs.length; g++) {
          const arc = st.groundArcs[g];
          arc.mat.opacity = 0.96 * Math.pow(remRatio, 1.3);
          if (shouldJitter && remRatio > 0.12) {
            updateWorldBoltRibbon(arc.geo, arc.segs, arc.origin, arc.endP, 0.16 * (0.35 + remRatio * 0.75), 0.72, Math.random() * 100 + g * 13, true);
          }
        }

        if (st.timer <= 0) {
          // 念のため未消化の破壊キューがあれば完了させてから破棄
          if (st.pendingBlockHits && st.pendingBlockHits.length > 0) {
            this._processPendingBlockHits(st, 6, stage, physics, vfx, sound, callbacks);
          }
          this._disposeStrike(st);
          this.strikes.splice(i, 1);
        }
      }
    }


    // 4. 帯電強化槍の着弾「一周ビリビリ放電バースト」（0.48秒間ジグザグ稲妻リング＆放射アーク更新）
    for (let i = this.shockBursts.length - 1; i >= 0; i--) {
      const sb = this.shockBursts[i];
      sb.timer -= dt;
      sb.jitterTimer += dt;
      const prog = THREE.MathUtils.clamp(1 - sb.timer / Math.max(0.01, sb.maxDur), 0, 1);
      const easeOut = 1 - Math.pow(1 - prog, 3);
      const fade = Math.pow(Math.max(0, 1 - prog), 1.25);
      const curR = sb.radius * (0.35 + easeOut * 0.68);

      sb.domeMesh.scale.setScalar(curR);
      sb.domeMesh.rotation.y += dt * 4.5;
      sb.domeMat.opacity = 0.36 * fade;

      if (prog < 0.35 && bestFlashIntensity < 6.0 * (1 - prog * 2.5)) {
        bestFlashIntensity = 6.0 * (1 - prog * 2.5);
        bestFlashPos = sb.center;
      }

      const doJitter = sb.jitterTimer >= 0.04;
      if (doJitter) sb.jitterTimer = 0;

      for (let k = 0; k < sb.ringBolts.length; k++) {
        const rb = sb.ringBolts[k];
        rb.mat.opacity = 0.96 * fade;
        if (doJitter) {
          const yOff0 = (Math.random() - 0.5) * 0.65;
          const yOff1 = (Math.random() - 0.5) * 0.65;
          const p0 = new THREE.Vector3(sb.center.x + Math.cos(rb.a0) * curR, sb.center.y + yOff0, sb.center.z + Math.sin(rb.a0) * curR);
          const p1 = new THREE.Vector3(sb.center.x + Math.cos(rb.a1) * curR, sb.center.y + yOff1, sb.center.z + Math.sin(rb.a1) * curR);
          updateWorldBoltRibbon(rb.geo, rb.segs, p0, p1, 0.14 * (0.4 + fade * 0.7), 0.55, Math.random() * 100 + k * 19, false);
        }
      }

      for (let k = 0; k < sb.spokeBolts.length; k++) {
        const spk = sb.spokeBolts[k];
        spk.mat.opacity = 0.90 * fade;
        if (doJitter) {
          const endP = sb.center.clone().addScaledVector(spk.dir, curR * (0.88 + Math.random() * 0.18));
          updateWorldBoltRibbon(spk.geo, spk.segs, sb.center, endP, 0.11 * (0.4 + fade * 0.7), 0.62, Math.random() * 100 + k * 29, true);
        }
      }

      if (sb.timer <= 0) {
        this._disposeShockBurst(sb);
        this.shockBursts.splice(i, 1);
      }
    }

    // 常駐PointLightの更新（シェーダー再コンパイルなし）
    if (this.flashLight) {
      this.flashLight.intensity = bestFlashIntensity;
      if (bestFlashPos && bestFlashIntensity > 0.05) {
        this.flashLight.position.set(bestFlashPos.x, bestFlashPos.y + 3.6, bestFlashPos.z);
      }
    }
  }
}
