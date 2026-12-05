import * as THREE from 'three';
import { getWindWispTexture, getIceSlashTexture, getIceSnowflakeTexture, getIceCrystalTexture } from '../core/TextureFactory.js';
import { CONFIG } from '../config.js';
import {
  getMicroStoneNormalMap,
  getRubbleChunkGeometry,
} from '../stages/VoxelSculptor.js';

export function createMagicCircleGroup(colorHex, radius = 1.0) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const outerRing = new THREE.Mesh(new THREE.RingGeometry(radius * 0.88, radius, 24), mat);
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(radius * 0.56, radius * 0.64, 18), mat);
  const hex1 = new THREE.Mesh(new THREE.RingGeometry(radius * 0.66, radius * 0.74, 3), mat);
  const hex2 = new THREE.Mesh(new THREE.RingGeometry(radius * 0.66, radius * 0.74, 3), mat);
  hex2.rotation.z = Math.PI;

  group.add(outerRing, innerRing, hex1, hex2);
  group.userData.mat = mat;
  return group;
}

const MAX_PERSISTENT_DEBRIS = 720;
const MAX_FALLING_CHUNKS = 68;
const MAX_CRATERS = 80;

// 炎トレイル＆オーラ粒子用の共有ジオメトリ
const FLAME_PARTICLE_GEO = new THREE.OctahedronGeometry(0.14, 0);
// 提案A：どの角度から見ても細い流線型に見える2枚交差の極薄風ウィスプジオメトリ（+Zが進行方向）
function buildWindWispGeo() {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([
    // 水平面（XZ）
    -0.5, 0, -0.5,  0.5, 0, -0.5,  0.5, 0,  0.5,  -0.5, 0,  0.5,
    // 垂直面（YZ）
    0, -0.5, -0.5,  0,  0.5, -0.5,  0,  0.5,  0.5,  0, -0.5,  0.5,
  ]);
  // U軸がZ（前後方向：0..1）、V軸が横幅（0..1）になるようにマップ
  const uvs = new Float32Array([
    0, 0,  0, 1,  1, 1,  1, 0,
    0, 0,  0, 1,  1, 1,  1, 0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2,  0, 2, 3,
    4, 5, 6,  4, 6, 7,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}
const WIND_WISP_GEO = buildWindWispGeo();

// 氷刀3D斬撃アーク用の極薄カーブ扇ジオメトリ（RGBA 4成分端フェードで透明感＆キレを両立）
function buildIceSlashArcGeometry(innerR = 0.85, outerR = 2.65, arcRad = Math.PI * 0.92, segs = 28) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0 = 振り始め（尾）, 1 = 斬撃先端（鋭く光る）
    const ang = -arcRad * 0.5 + u * arcRad;
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);

    // 斬撃の始端は細く、先端側75%が最も幅広＆鮮明で先端は鋭く尖る
    const widthEnv = Math.sin(Math.pow(u, 0.72) * Math.PI);
    const curInner = THREE.MathUtils.lerp(outerR * 0.92, innerR, widthEnv);
    const curOuter = outerR * (0.94 + 0.08 * Math.sin(u * Math.PI));
    const longAlpha = Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.48);

    // 3行構成（内縁=0, 中央刃面=longAlpha, 最外刃先=longAlpha*0.92）
    const rSteps = [curInner, THREE.MathUtils.lerp(curInner, curOuter, 0.72), curOuter];
    const vSteps = [0.0, 0.78, 1.0];
    const aSteps = [0.0, longAlpha, longAlpha * 0.95];

    for (let r = 0; r < 3; r++) {
      const rad = rSteps[r];
      // わずかに立体的なねじれを与えて平面ポリゴン感を消す
      const yTwist = (r === 1 ? 0.04 : 0) * Math.sin(u * Math.PI);
      // 前方 -Z を正面として水平弧を配置
      positions.push(sinA * rad, yTwist, -cosA * rad);
      uvs.push(u * 1.6, vSteps[r]);
      colors.push(1.0, 1.0, 1.0, aSteps[r]);
    }
  }

  for (let i = 0; i < segs; i++) {
    const b0 = i * 3;
    const b1 = (i + 1) * 3;
    indices.push(b0, b1, b0 + 1, b0 + 1, b1, b1 + 1);
    indices.push(b0 + 1, b1 + 1, b0 + 2, b0 + 2, b1 + 1, b1 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

const ICE_SLASH_ARC_GEO = buildIceSlashArcGeometry(0.95, 2.75, Math.PI * 0.95, 28);
const ICE_SLASH_EDGE_GEO = buildIceSlashArcGeometry(2.38, 2.86, Math.PI * 0.92, 28);
const ICE_SHARD_GEO = new THREE.OctahedronGeometry(0.16, 0);
ICE_SHARD_GEO.scale(0.55, 1.65, 0.55);
const ICE_SNOW_PLANE_GEO = new THREE.PlaneGeometry(1, 1);
const LIBRARY_PAGE_GEO = new THREE.PlaneGeometry(0.32, 0.42);
const LIBRARY_PAGE_MATS = [
  new THREE.MeshLambertMaterial({ color: 0xfef9e7, emissive: 0x3b3528, emissiveIntensity: 0.22, side: THREE.DoubleSide }),
  new THREE.MeshLambertMaterial({ color: 0xf5ebd2, emissive: 0x332d20, emissiveIntensity: 0.18, side: THREE.DoubleSide }),
  new THREE.MeshLambertMaterial({ color: 0xe8f1ff, emissive: 0x2a3b5c, emissiveIntensity: 0.24, side: THREE.DoubleSide }),
];



/**
 * 魔法・剛体崩落（横倒し物理＆浮き防止再落下）・炎オーラエフェクト・永続小瓦礫の統合管理
 */
function makeSeededRng(seed) {
  let a = ((Number(seed) || 1) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class VFXManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.rings = [];
    this.lasers = [];
    this.magicBursts = [];
    this.clashSpheres = [];
    this.iceSlashes = [];
    this.blastArts = [];
    this.blastAfterglows = [];

    // v32軽量化：氷破片シャード＆雪結晶スプライトの共有マテリアルキャッシュ＋テクスチャ事前ウォームアップ
    this._iceShardMatCache = new Map();
    this._iceSnowMatCache = new Map();
    this._sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this._blastDomeGeo = new THREE.IcosahedronGeometry(1.0, 1);
    this._blastDomeHiGeo = new THREE.IcosahedronGeometry(1.0, 2);
    this._blastRayGeo = new THREE.ConeGeometry(0.11, 2.2, 5);
    this._blastRayGeo.translate(0, 1.1, 0);
    this._blastPillarGeo = new THREE.CylinderGeometry(0.45, 1.0, 1.0, 14, 1, true);
    this._blastPillarGeo.translate(0, 0.5, 0);
    this._sharedSparkMats = new Map();
    this._sharedWaterMats = [
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.84, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: 0xdff8ff, transparent: true, opacity: 0.82, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.76, depthWrite: false }),
    ];
    getIceSnowflakeTexture();
    getIceCrystalTexture();

    // 3段階画質プリセット連動（high=100% / medium=55% / low=30%）
    this.quality = 'high';
    this.particleScale = 1.0;
    this.debrisScale = 1.0;
    this.maxParticles = 360;
    this.maxChunks = MAX_FALLING_CHUNKS;
    this.maxCraters = MAX_CRATERS;

    // 1. 形を保った倒壊柱＆大きな壁塊プール
    this.fallingChunks = [];
    this._tmpBox = new THREE.Box3();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._chunkVariantCursor = 0;

    // 2. InstancedMesh による軽量＆永続残存の小石瓦礫プール（最大720個）
    const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    const debrisMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.05 });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_PERSISTENT_DEBRIS);
    this.debrisMesh.castShadow = true;
    this.debrisMesh.receiveShadow = true;
    this.debrisMesh.frustumCulled = false;
    this.scene.add(this.debrisMesh);

    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this.debrisSlots = [];
    this.debrisCursor = 0;
    this._debrisSupportCursor = 0;

    for (let i = 0; i < MAX_PERSISTENT_DEBRIS; i++) {
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.0001, 0.0001, 0.0001);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
      this.debrisMesh.setColorAt(i, this._tmpColor.setHex(0x525d61));

      this.debrisSlots.push({
        active: false,
        sleeping: true,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(0.4, 0.3, 0.4),
        halfH: 0.15,
        bounces: 0,
      });
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;

    // 3. 表面削れクレーターの永続プール
    this.craters = [];
    this.craterCursor = 0;
  }


  /**
   * 画質プリセットに応じて瓦礫・パーティクル・クレーター・チャンク影負荷を動的に調整
   */
  setQuality(level = 'high') {
    this.quality = level;
    if (level === 'low') {
      this.particleScale = 0.30;
      this.debrisScale = 0.30;
      this.maxParticles = 85;
      this.maxChunks = 16;
      this.maxCraters = 20;
      if (this.debrisMesh) {
        this.debrisMesh.castShadow = false;
        this.debrisMesh.receiveShadow = false;
      }
    } else if (level === 'medium') {
      this.particleScale = 0.55;
      this.debrisScale = 0.55;
      this.maxParticles = 180;
      this.maxChunks = 44;
      this.maxCraters = 45;
      if (this.debrisMesh) {
        this.debrisMesh.castShadow = false;
        this.debrisMesh.receiveShadow = true;
      }
    } else {
      this.particleScale = 1.0;
      this.debrisScale = 1.0;
      this.maxParticles = 360;
      this.maxChunks = MAX_FALLING_CHUNKS;
      this.maxCraters = MAX_CRATERS;
      if (this.debrisMesh) {
        this.debrisMesh.castShadow = true;
        this.debrisMesh.receiveShadow = true;
      }
    }

    for (let i = 0; i < this.fallingChunks.length; i++) {
      const m = this.fallingChunks[i].mesh;
      if (m) {
        m.castShadow = level === 'high';
        m.receiveShadow = level !== 'low';
      }
    }
  }

  clear(physics = null) {
    this.particles.forEach((p) => { this.scene.remove(p.mesh); if (p.mat && !p.sharedMat) p.mat.dispose(); });
    this.rings.forEach((r) => this.scene.remove(r.mesh));
    this.lasers.forEach((l) => this.scene.remove(l.group));
    this.magicBursts.forEach((m) => this.scene.remove(m.group));
    this.clashSpheres.forEach((c) => this.scene.remove(c.group));
    this.iceSlashes.forEach((s) => { this.scene.remove(s.group); s.mats.forEach((m) => m.dispose()); if (s.geos) s.geos.forEach((g) => g.dispose()); });
    this.blastArts.forEach((a) => { this.scene.remove(a.group); a.mats.forEach((m) => m.dispose()); });
    this.blastAfterglows.forEach((g) => { this.scene.remove(g.group); g.mats.forEach((m) => m.dispose()); g.geos.forEach((geo) => geo.dispose()); });
    this.particles.length = 0;
    this.rings.length = 0;
    this.lasers.length = 0;
    this.magicBursts.length = 0;
    this.clashSpheres.length = 0;
    this.iceSlashes.length = 0;
    this.blastArts.length = 0;
    this.blastAfterglows.length = 0;

    for (let i = 0; i < this.fallingChunks.length; i++) {
      const ch = this.fallingChunks[i];
      this.scene.remove(ch.mesh);
      if (ch.collider && physics) physics.removeBox(ch.collider);
      if (ch.ownGeometry && ch.mesh.geometry) ch.mesh.geometry.dispose();
      if (ch.mat) ch.mat.dispose();
    }
    this.fallingChunks.length = 0;

    for (let i = 0; i < MAX_PERSISTENT_DEBRIS; i++) {
      const slot = this.debrisSlots[i];
      slot.active = false;
      slot.sleeping = true;
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.set(0.0001, 0.0001, 0.0001);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisCursor = 0;

    this.craters.forEach((c) => this.scene.remove(c));
    this.craters.length = 0;
    this.craterCursor = 0;
  }

  _enforceChunkLimit(physics) {
    while (this.fallingChunks.length >= this.maxChunks) {
      let removeIdx = this.fallingChunks.findIndex((c) => c.settled);
      if (removeIdx === -1) removeIdx = 0;
      const old = this.fallingChunks.splice(removeIdx, 1)[0];
      this.scene.remove(old.mesh);
      if (old.collider && physics) physics.removeBox(old.collider);
      if (old.ownGeometry && old.mesh.geometry) old.mesh.geometry.dispose();
      if (old.mat) old.mat.dispose();
    }
  }

  /**
   * 系統1：支えを失った柱・石梁・壁を「形を保ったまま」強い横倒し回転付きで倒れ落とす
   */
  spawnFallingStructure(geometry, pos, sizeVec, impactDir, opts = {}, physics = null) {
    const {
      isColumn = false,
      ownGeometry = false,
      hp = CONFIG.FALLING_COLUMN_HP,
      debrisColor = 0x525d61,
      canSplitFurther = true,
      shatterOnImpact = false,
      shatterToRubble = false,
      rubbleCount = 7,
      crushDamage = null,
      dropStraight = false,
      rotationY = 0,
      attacker = null,
      chunkId = null,
      seed = null,
    } = opts;
    const rng = seed !== null ? makeSeededRng(seed) : Math.random;

    this._enforceChunkLimit(physics);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.08,
    });

    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.copy(pos);
    if (rotationY) mesh.rotation.y = rotationY;
    mesh.castShadow = this.quality === 'high';
    mesh.receiveShadow = this.quality !== 'low';
    this.scene.add(mesh);

    // 薄い壁や縦長の柱が「一番倒れやすい方向（薄い面の向き or 衝撃方向）」へしっかり横倒しになる軸を決定
    let fallDir;
    const isTallWallX = !isColumn && sizeVec.z < sizeVec.x * 0.55 && sizeVec.y > sizeVec.z * 1.1;
    const isTallWallZ = !isColumn && sizeVec.x < sizeVec.z * 0.55 && sizeVec.y > sizeVec.x * 1.1;

    if (isTallWallX) {
      const s = impactDir && Math.abs(impactDir.z) > 0.1 ? Math.sign(impactDir.z) : (rng() < 0.5 ? 1 : -1);
      fallDir = new THREE.Vector3((rng() - 0.5) * 0.25, 0, s).normalize();
    } else if (isTallWallZ) {
      const s = impactDir && Math.abs(impactDir.x) > 0.1 ? Math.sign(impactDir.x) : (rng() < 0.5 ? 1 : -1);
      fallDir = new THREE.Vector3(s, 0, (rng() - 0.5) * 0.25).normalize();
    } else {
      fallDir = impactDir && impactDir.lengthSq() > 0.001
        ? new THREE.Vector3(impactDir.x, 0, impactDir.z)
        : new THREE.Vector3(rng() - 0.5, 0, rng() - 0.5);
      if (fallDir.lengthSq() < 0.01) fallDir.set(1, 0, 0);
      fallDir.normalize();
    }

    const tiltAxis = new THREE.Vector3(0, 1, 0).cross(fallDir).normalize();
    const isTall = isColumn || sizeVec.y > Math.min(sizeVec.x, sizeVec.z) * 1.15;
    const tiltSpeed = isTall ? 2.15 + rng() * 0.85 : 1.35 + rng() * 0.8;

    const vel = dropStraight
      ? fallDir.clone().multiplyScalar(0.55)
      : fallDir.clone().multiplyScalar(isTall ? 3.4 : 3.0);
    vel.y = dropStraight ? -14.5 : (isColumn ? -0.8 : 0.4);

    const chunk = {
      chunkId: chunkId || `fs_${++this._chunkVariantCursor}`,
      seed: seed !== null ? seed : Math.floor(rng() * 999999),
      isChunk: true,
      isStructure: true,
      isColumn,
      isTall,
      ownGeometry,
      canSplitFurther,
      shatterOnImpact: Boolean(shatterOnImpact),
      shatterToRubble: Boolean(shatterToRubble),
      rubbleCount,
      rotationY,
      attacker,
      mesh,
      mat,
      basePos: pos.clone(),
      size: sizeVec.clone(),
      vel,
      fallDir,
      rotVel: dropStraight
        ? new THREE.Vector3(tiltAxis.x * 0.45, (rng() - 0.5) * 0.6, tiltAxis.z * 0.45)
        : new THREE.Vector3(tiltAxis.x * tiltSpeed, (rng() - 0.5) * 0.45, tiltAxis.z * tiltSpeed),
      hp,
      maxHp: hp,
      crushDamage: typeof crushDamage === 'number' ? crushDamage : null,
      debrisColor,
      destroyed: false,
      settled: false,
      toppleTimer: 0,
      supportCheckTimer: 0.25,
      bounces: 0,
      age: 0,
      shakeTimer: 0,
      collider: null,
      hitFighters: new Set(),
      crushRadius: dropStraight ? (Math.max(sizeVec.x, sizeVec.z) * 0.65 + 0.85) : (Math.max(sizeVec.x, sizeVec.z) * 0.58 + 0.55),
      heavyWeight: Math.min(1.0, (sizeVec.x * sizeVec.y * sizeVec.z) / 18.0),
    };

    this.fallingChunks.push(chunk);
    return chunk;
  }

  /**
   * 系統2：壁・橋などを直接破壊した際、元の壁を2〜4個に割った「大きさのある石積み塊」をバラバラに飛散させる
   */
  spawnWallChunks(center, sizeVec, impactDir, count = 3, opts = {}, physics = null) {
    const {
      debrisColor = 0x525d61,
      hp = CONFIG.WALL_CHUNK_HP,
      canSplitFurther = false,
      minScale = 0.78,
      maxScale = 1.55,
      velScale = 1.0,
      rotationY = 0,
      attacker = null,
      chunkIdPrefix = null,
      seed = null,
    } = opts;
    const rng = seed !== null ? makeSeededRng(seed) : Math.random;

    const dir = impactDir && impactDir.lengthSq() > 0.001
      ? impactDir.clone().normalize()
      : new THREE.Vector3(0, 1, 0);

    const cosY = rotationY ? Math.cos(rotationY) : 1;
    const sinY = rotationY ? Math.sin(rotationY) : 0;

    for (let i = 0; i < count; i++) {
      this._enforceChunkLimit(physics);

      const variant = (seed !== null ? Math.floor(rng() * 4) : this._chunkVariantCursor++) % 4;
      const geo = getRubbleChunkGeometry(variant);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.74,
        metalness: 0.07,
      });

      const mesh = new THREE.Mesh(geo, mat);
      const sx = THREE.MathUtils.clamp(
        sizeVec.x * (0.42 + rng() * 0.24),
        minScale,
        maxScale
      );
      const sy = THREE.MathUtils.clamp(
        sizeVec.y * (0.40 + rng() * 0.22),
        Math.max(0.75, minScale * 0.86),
        Math.max(1.45, maxScale * 0.88)
      );
      const sz = THREE.MathUtils.clamp(
        sizeVec.z * (0.42 + rng() * 0.24),
        minScale,
        maxScale
      );
      mesh.scale.set(sx, sy, sz);

      // 長大な橋スパンなどでは回転向きに沿って破片を自然に配置
      const localOx = (rng() - 0.5) * sizeVec.x * 0.72;
      const localOy = (rng() - 0.5) * Math.min(sizeVec.y * 0.45, 2.2);
      const localOz = (rng() - 0.5) * sizeVec.z * 0.72;
      const spawnPos = new THREE.Vector3(
        center.x + localOx * cosY + localOz * sinY,
        Math.max(0.75, center.y + localOy),
        center.z - localOx * sinY + localOz * cosY
      );
      mesh.position.copy(spawnPos);
      mesh.rotation.set(rng() * 3.14, rng() * 3.14, rng() * 3.14);
      mesh.castShadow = this.quality === 'high';
      mesh.receiveShadow = this.quality !== 'low';
      this.scene.add(mesh);

      const spread = new THREE.Vector3(
        (rng() - 0.5) * 2.0,
        0.55 + rng() * 0.95,
        (rng() - 0.5) * 2.0
      ).normalize();

      const vel = dir
        .clone()
        .multiplyScalar((5.5 + rng() * 6.5) * velScale)
        .addScaledVector(spread, (4.0 + rng() * 4.5) * velScale);

      const chunk = {
        chunkId: chunkIdPrefix ? `${chunkIdPrefix}_${i}` : `wc_${++this._chunkVariantCursor}`,
        seed: seed !== null ? ((seed + i * 53) >>> 0) : Math.floor(rng() * 999999),
        isChunk: true,
        isStructure: false,
        isColumn: false,
        isTall: false,
        ownGeometry: false,
        canSplitFurther,
        attacker,
        mesh,
        mat,
        basePos: spawnPos.clone(),
        size: new THREE.Vector3(sx, sy, sz),
        vel,
        fallDir: dir.clone().setY(0).normalize(),
        rotVel: new THREE.Vector3(
          (rng() - 0.5) * 7.5,
          (rng() - 0.5) * 7.5,
          (rng() - 0.5) * 7.5
        ),
        hp,
        maxHp: hp,
        debrisColor,
        destroyed: false,
        settled: false,
        toppleTimer: 0,
        supportCheckTimer: 0.25,
        bounces: 0,
        age: 0,
        shakeTimer: 0,
        collider: null,
        hitFighters: new Set(),
        crushRadius: Math.max(sx, sz) * 0.52 + 0.35,
        heavyWeight: 0.45,
      };

      this.fallingChunks.push(chunk);
    }

    this.spawnPersistentDebris(center, sizeVec, debrisColor, dir, 6);
  }

  /**
   * 下のブロックや床・橋が破壊された際、その上に乗っていた静止チャンク＆永続小石瓦礫をすべて起こして再落下させる（浮きバグ根絶）
   */
  wakeChunksAbove(brokenBox, physics) {
    if (!brokenBox || !physics) return;
    const pad = 1.8;
    for (let i = 0; i < this.fallingChunks.length; i++) {
      const ch = this.fallingChunks[i];
      if (!ch.settled || ch.destroyed) continue;
      const p = ch.mesh.position;
      if (
        p.x >= brokenBox.minX - pad &&
        p.x <= brokenBox.maxX + pad &&
        p.z >= brokenBox.minZ - pad &&
        p.z <= brokenBox.maxZ + pad &&
        p.y >= brokenBox.minY - 0.6
      ) {
        this._wakeSingleChunk(ch, physics);
      }
    }

    // 永続小石瓦礫（debrisSlots）も下の支えを失ったら即座に起床して再落下させる！
    for (let i = 0; i < MAX_PERSISTENT_DEBRIS; i++) {
      const s = this.debrisSlots[i];
      if (!s.active || !s.sleeping) continue;
      const p = s.pos;
      if (
        p.x >= brokenBox.minX - pad &&
        p.x <= brokenBox.maxX + pad &&
        p.z >= brokenBox.minZ - pad &&
        p.z <= brokenBox.maxZ + pad &&
        p.y >= brokenBox.minY - 0.6
      ) {
        s.sleeping = false;
        s.bounces = 0;
        s.vel.set((Math.random() - 0.5) * 1.4, -1.2, (Math.random() - 0.5) * 1.4);
        s.rotVel.set((Math.random() - 0.5) * 5.0, (Math.random() - 0.5) * 5.0, (Math.random() - 0.5) * 5.0);
      }
    }
  }

  /**
   * 提案A：炎E（紅蓮彗星飛行）の体当たりで進路上の瓦礫（落下中・静止済み両方）を前方斜め外へ豪快に弾き飛ばす
   */
  scatterChunksFromFireFlight(owner, origin, flightDir, physics, radius = 3.4) {
    if (!origin || !flightDir || !this.fallingChunks || this.fallingChunks.length === 0) return;
    const fwd = flightDir.clone().normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const sideAxis = new THREE.Vector3().crossVectors(fwd, up);
    if (sideAxis.lengthSq() < 0.001) sideAxis.set(1, 0, 0);
    else sideAxis.normalize();

    for (let i = 0; i < this.fallingChunks.length; i++) {
      const ch = this.fallingChunks[i];
      if (!ch || ch.destroyed) continue;
      const toChunk = new THREE.Vector3().subVectors(ch.mesh.position, origin);
      const dist = toChunk.length();
      const hitRad = radius + (ch.crushRadius || 0.9) * 0.45;
      if (dist > hitRad) continue;

      // 静止済み瓦礫も起こして体当たりで吹き飛ばす
      if (ch.settled) {
        this._wakeSingleChunk(ch, physics);
      }

      // 前方中心に留まって視界を塞がないよう、左右斜め外へ鋭く散らすベクトルを構築
      const lateral = toChunk.clone().addScaledVector(fwd, -toChunk.dot(fwd));
      if (lateral.lengthSq() < 0.04) {
        lateral.copy(sideAxis).multiplyScalar((i % 2 === 0 ? 1 : -1));
      } else {
        lateral.normalize();
      }

      const scatterVel = new THREE.Vector3()
        .addScaledVector(fwd, 13.0 + (i % 3) * 2.5)
        .addScaledVector(lateral, 14.5 + (i % 4) * 2.2);
      scatterVel.y = Math.max(scatterVel.y, 5.5 + (i % 4) * 1.6);

      ch.vel.copy(scatterVel);
      ch.rotVel.set(
        ((i % 2 === 0 ? 1 : -1) * (5.0 + (i % 3) * 1.8)),
        ((i % 3 === 0 ? -1 : 1) * (4.5 + (i % 4) * 1.4)),
        ((i % 2 === 0 ? -1 : 1) * (5.2 + (i % 3) * 1.6))
      );
      if (owner && ch.hitFighters) {
        ch.hitFighters.add(owner);
      }
    }
  }

  _wakeSingleChunk(ch, physics) {
    if (!ch.settled) return;
    if (ch.collider && physics) {
      physics.removeBox(ch.collider);
      ch.collider = null;
    }
    ch.settled = false;
    ch.bounces = 0;
    ch.toppleTimer = 0;
    ch.vel.set((Math.random() - 0.5) * 1.8, -1.2, (Math.random() - 0.5) * 1.8);
    ch.rotVel.set((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 2.2);
  }

  /**
   * 剛体チャンク底面の複数点（中心＋4隅）をサンプリングして、支え高さと崖側への偏りを計測する
   */
  _sampleChunkSupport(ch, physics) {
    ch.mesh.updateMatrixWorld(true);
    this._tmpBox.setFromObject(ch.mesh);

    const minX = this._tmpBox.min.x;
    const maxX = this._tmpBox.max.x;
    const minY = this._tmpBox.min.y;
    const minZ = this._tmpBox.min.z;
    const maxZ = this._tmpBox.max.z;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const hx = (maxX - minX) * 0.36;
    const hz = (maxZ - minZ) * 0.36;
    const probeY = minY + 0.55;

    const pts = [
      [cx, cz],
      [cx - hx, cz - hz],
      [cx + hx, cz - hz],
      [cx - hx, cz + hz],
      [cx + hx, cz + hz],
    ];

    let maxFloor = -28.0;
    let supportedCount = 0;
    let unsupportedDirX = 0;
    let unsupportedDirZ = 0;
    const heights = [];

    for (let i = 0; i < pts.length; i++) {
      const fy = physics ? physics.getSurfaceHeightUnder(pts[i][0], probeY, pts[i][1], ch) : -28.0;
      heights.push(fy);
      if (fy > maxFloor) maxFloor = fy;
    }

    const supportThreshold = maxFloor - 0.85;
    for (let i = 0; i < pts.length; i++) {
      if (heights[i] > -24.0 && heights[i] >= supportThreshold) {
        supportedCount += 1;
      } else {
        unsupportedDirX += pts[i][0] - cx;
        unsupportedDirZ += pts[i][1] - cz;
      }
    }

    return {
      minY,
      bottomOffset: ch.mesh.position.y - minY,
      maxFloor,
      supportedCount,
      centerSupported: heights[0] > -24.0 && heights[0] >= supportThreshold,
      unsupportedDirX,
      unsupportedDirZ,
    };
  }

  findChunkById(chunkId) {
    if (!chunkId) return null;
    for (let i = 0; i < this.fallingChunks.length; i++) {
      if (this.fallingChunks[i].chunkId === chunkId) return this.fallingChunks[i];
    }
    return null;
  }

  applyRemoteChunkDamage(ev, physics, sound) {
    const ch = this.findChunkById(ev.chunkId);
    if (!ch || ch.destroyed) return false;
    const hitPt = new THREE.Vector3(ev.hx, ev.hy, ev.hz);
    const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz);
    return this.damageChunk(ch, ev.amount, hitPt, dir, physics, sound, { isRemote: true, seed: ev.seed });
  }

  damageChunk(chunk, amount, hitPoint, impactDir, physics, sound, opts = {}) {
    if (!chunk || chunk.destroyed) return false;

    chunk.hp -= amount;
    chunk.shakeTimer = 0.13;

    if (chunk.hp <= 0) {
      chunk.hp = 0;
      chunk.destroyed = true;
      const pos = chunk.mesh.position.clone();
      const size = chunk.size.clone();
      const oldBox = chunk.collider ? { ...chunk.collider } : null;

      if (chunk.collider && physics) {
        physics.removeBox(chunk.collider);
        chunk.collider = null;
      }
      this.scene.remove(chunk.mesh);
      if (chunk.ownGeometry && chunk.mesh.geometry) chunk.mesh.geometry.dispose();
      if (chunk.mat) chunk.mat.dispose();

      const idx = this.fallingChunks.indexOf(chunk);
      if (idx !== -1) this.fallingChunks.splice(idx, 1);

      // 自分が壊れたことで上に乗っていた他の塊があれば再落下させる
      if (oldBox) this.wakeChunksAbove(oldBox, physics);

      if (chunk.canSplitFurther) {
        this.spawnWallChunks(pos, size, impactDir, 2, {
          debrisColor: chunk.debrisColor,
          hp: CONFIG.WALL_CHUNK_HP * 0.75,
          canSplitFurther: false,
          chunkIdPrefix: `${chunk.chunkId}_sub`,
          seed: opts.seed || chunk.seed || 101,
        }, physics);
      } else {
        this.spawnPersistentDebris(pos, size, chunk.debrisColor, impactDir, 10);
      }

      this.spawnShockRing(
        hitPoint || pos,
        impactDir ? impactDir.clone().negate() : new THREE.Vector3(0, 1, 0),
        0xfde68a,
        0.25,
        2.2,
        0.22
      );
      if (sound) sound.playWallShatter();
      if (!opts.isRemote && opts.callbacks && opts.callbacks.onChunkDamage) {
        opts.callbacks.onChunkDamage(chunk.chunkId, amount, hitPoint || pos, impactDir, opts.seed || chunk.seed || 101);
      }
      return true;
    } else {
      const dmgRatio = 1 - chunk.hp / chunk.maxHp;
      const shade = 1.0 - dmgRatio * 0.45;
      chunk.mat.color.setRGB(shade, shade * (1 - dmgRatio * 0.1), shade * (1 - dmgRatio * 0.14));
      if (hitPoint) {
        this.spawnSparks(hitPoint, chunk.debrisColor, 5, 7, 0.12);
      }
      if (!opts.isRemote && opts.callbacks && opts.callbacks.onChunkDamage) {
        opts.callbacks.onChunkDamage(chunk.chunkId, amount, hitPoint || chunk.mesh.position, impactDir, opts.seed || chunk.seed || 101);
      }
      return false;
    }
  }

  /**
   * 豪華な炎＆オーラの飛翔トレイル（通常攻撃用：揺らめく火の粉＋オーラ粒子）
   */
  spawnFlameTrail(pos, moveDir, glowHex, outerHex) {
    if (this.particles.length >= this.maxParticles) return;
    const n = this.quality === 'low' ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const isOuter = i === 1;
      const mat = new THREE.MeshBasicMaterial({
        color: isOuter ? outerHex : glowHex,
        transparent: true,
        opacity: isOuter ? 0.65 : 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(FLAME_PARTICLE_GEO, mat);
      const jitter = 0.24;
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * jitter,
        pos.y + (Math.random() - 0.5) * jitter,
        pos.z + (Math.random() - 0.5) * jitter
      );
      const sc = isOuter ? 1.15 + Math.random() * 0.65 : 0.7 + Math.random() * 0.45;
      mesh.scale.setScalar(sc);

      // 炎らしくわずかに上昇しながら後方へたなびく
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2.6 - moveDir.x * 2.2,
        1.2 + Math.random() * 2.2 - moveDir.y * 1.4,
        (Math.random() - 0.5) * 2.6 - moveDir.z * 2.2
      );

      this.scene.add(mesh);
      const maxLife = isOuter ? 0.24 + Math.random() * 0.14 : 0.16 + Math.random() * 0.1;
      this.particles.push({
        mesh,
        mat,
        vel,
        life: maxLife,
        maxLife,
        gravity: -4.2, // 負の重力で火の粉とオーラがふわっと立ち昇る
        baseScale: sc,
      });
    }
  }

  /**
   * 通常攻撃（炎魔導弾）の着弾火炎バースト演出
   */
  spawnFlameImpact(pos, normalDir, coreHex, glowHex) {
    this.spawnShockRing(pos, normalDir, glowHex, 0.22, 1.9, 0.22);
    this.spawnSparks(pos, coreHex, 7, 9.5, 0.11, 8);
    this.spawnSparks(pos, glowHex, 9, 7.5, 0.14, -3.5);
  }

  spawnSparks(pos, colorHex, count = 14, speed = 9, size = 0.12, gravity = 16) {
    if (this.particles.length >= this.maxParticles) return;
    const scaledCount = count <= 1
      ? (Math.random() <= this.particleScale ? 1 : 0)
      : Math.max(1, Math.round(count * this.particleScale));
    if (scaledCount <= 0) return;
    let mat = this._sharedSparkMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this._sharedSparkMats.set(colorHex, mat);
    }
    for (let i = 0; i < scaledCount; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const mesh = new THREE.Mesh(this._sharedBoxGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(size);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.15) * 2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed * (0.45 + Math.random() * 0.85));

      this.scene.add(mesh);
      const maxLife = 0.25 + Math.random() * 0.25;
      this.particles.push({ mesh, mat: null, sharedMat: true, vel, life: maxLife, maxLife, gravity, baseScale: size });
    }
  }

  spawnPersistentDebris(center, sizeVec, colorHex, impactDir, count = 10) {
    count = Math.max(1, Math.round(count * this.debrisScale));
    const baseColor = new THREE.Color(colorHex);
    const dir = impactDir && impactDir.lengthSq() > 0.001
      ? impactDir.clone().normalize()
      : new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % MAX_PERSISTENT_DEBRIS;
      const slot = this.debrisSlots[idx];

      const sx = 0.24 + Math.random() * 0.42;
      const sy = 0.18 + Math.random() * 0.3;
      const sz = 0.24 + Math.random() * 0.42;

      slot.active = true;
      slot.sleeping = false;
      slot.bounces = 0;
      slot.scale.set(sx, sy, sz);
      slot.halfH = sy * 0.5;

      slot.pos.set(
        center.x + (Math.random() - 0.5) * sizeVec.x * 0.85,
        center.y + (Math.random() - 0.5) * sizeVec.y * 0.85,
        center.z + (Math.random() - 0.5) * sizeVec.z * 0.85
      );

      const spread = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.3 + 0.35,
        (Math.random() - 0.5) * 2
      ).normalize();

      slot.vel
        .copy(dir)
        .multiplyScalar(8.0 + Math.random() * 10.0)
        .addScaledVector(spread, 4.5 + Math.random() * 6.0);

      slot.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      slot.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );

      const shade = (Math.random() - 0.5) * 0.14;
      this._tmpColor.copy(baseColor).offsetHSL(0, 0, shade);
      this.debrisMesh.setColorAt(idx, this._tmpColor);

      this._dummy.position.copy(slot.pos);
      this._dummy.rotation.copy(slot.rot);
      this._dummy.scale.copy(slot.scale);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(idx, this._dummy.matrix);
    }

    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  spawnSurfaceCrater(pos, normalDir, radius = 1.6) {
    const group = new THREE.Group();
    const n = normalDir && normalDir.lengthSq() > 0.001
      ? normalDir.clone().normalize()
      : new THREE.Vector3(0, 1, 0);

    group.position.copy(pos).addScaledVector(n, 0.03);
    group.lookAt(group.position.clone().add(n));

    const scorch = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.72, 10),
      new THREE.MeshBasicMaterial({
        color: 0x1c1917,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    group.add(scorch);

    const rim = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.65, radius * 1.08, 10),
      new THREE.MeshBasicMaterial({
        color: 0x57534e,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    rim.position.z = 0.01;
    group.add(rim);

    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b645c, roughness: 0.92 });
    const count = 6;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const chunk = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 0.28, radius * 0.22, 0.14),
        rockMat
      );
      chunk.position.set(Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.86, 0.05);
      chunk.rotation.z = a;
      group.add(chunk);
    }

    if (this.craters.length >= this.maxCraters) {
      const old = this.craters[this.craterCursor];
      this.scene.remove(old);
      this.craters[this.craterCursor] = group;
      this.craterCursor = (this.craterCursor + 1) % Math.max(1, this.maxCraters);
    } else {
      this.craters.push(group);
    }
    this.scene.add(group);
  }

  spawnShockRing(pos, normalDir, colorHex, startRadius = 0.3, endRadius = 2.6, duration = 0.24, baseOpacity = 0.9) {
    const geo = new THREE.RingGeometry(0.84, 1.0, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    if (normalDir && normalDir.lengthSq() > 0.001) {
      mesh.lookAt(pos.clone().add(normalDir));
    }
    mesh.scale.setScalar(startRadius);
    this.scene.add(mesh);
    this.rings.push({ mesh, mat, life: duration, maxLife: duration, startRadius, endRadius, baseOpacity });
  }

  spawnMagicCircleBurst(pos, normalDir, colorHex, radius = 1.25, duration = 0.36) {
    const group = createMagicCircleGroup(colorHex, radius);
    group.position.copy(pos);
    if (normalDir && normalDir.lengthSq() > 0.001) {
      group.lookAt(pos.clone().add(normalDir));
    }
    group.scale.setScalar(0.35);
    this.scene.add(group);
    this.magicBursts.push({ group, mat: group.userData.mat, life: duration, maxLife: duration });
  }

  spawnLaserBeam(start, end, coreColor = 0xffffff, glowColor = 0x38bdf8, radius = 0.34, duration = 0.38) {
    const diff = new THREE.Vector3().subVectors(end, start);
    const len = diff.length();
    if (len < 0.05) return;

    const group = new THREE.Group();
    const mid = start.clone().addScaledVector(diff, 0.5);
    group.position.copy(mid);
    group.lookAt(end);

    const coreGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, len, 10, 1, true);
    coreGeo.rotateX(Math.PI * 0.5);
    const coreMat = new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    group.add(new THREE.Mesh(coreGeo, coreMat));

    const auraGeo = new THREE.CylinderGeometry(radius * 1.18, radius * 1.18, len, 12, 1, true);
    auraGeo.rotateX(Math.PI * 0.5);
    const auraMat = new THREE.MeshBasicMaterial({
      color: glowColor,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    group.add(new THREE.Mesh(auraGeo, auraMat));

    this.scene.add(group);
    this.lasers.push({ group, coreMat, auraMat, life: duration, maxLife: duration });

    const dir = diff.clone().normalize();
    this.spawnMagicCircleBurst(start, dir, glowColor, 0.9 + radius * 1.4, 0.34);
    this.spawnShockRing(end, dir.clone().negate(), glowColor, 0.3, 3.2, 0.3);
    this.spawnSparks(end, glowColor, 16, 12, 0.14);
  }

  spawnBeamClash(clashPoint, axisDir) {
    const group = new THREE.Group();
    group.position.copy(clashPoint);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 1), coreMat));

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 1), outerMat));

    this.scene.add(group);
    this.clashSpheres.push({ group, coreMat, outerMat, life: 0.58, maxLife: 0.58 });

    this.spawnShockRing(clashPoint, axisDir, 0xffffff, 0.5, 8.5, 0.45);
    this.spawnShockRing(clashPoint, axisDir, 0x38bdf8, 0.4, 7.0, 0.38);
    this.spawnShockRing(clashPoint, new THREE.Vector3(0, 1, 0), 0xef4444, 0.5, 7.8, 0.44);
    this.spawnSparks(clashPoint, 0xff8c24, 38, 20, 0.18, 7);
    this.spawnSparks(clashPoint, 0x38bdf8, 26, 17, 0.15, 6);
    this.spawnSparks(clashPoint, 0xef4444, 26, 17, 0.15, 6);
  }

  spawnUpdraftBurst(pos) {
    const up = new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, up, 0xe0f2fe, 0.6, 5.2, 0.45);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 1.8, 0)), up, 0x7dd3fc, 0.4, 4.2, 0.38);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 3.6, 0)), up, 0xffffff, 0.3, 3.4, 0.34);
    this.spawnSparks(pos, 0xe0f2fe, 24, 15, 0.16, -12);
  }


  // 提案B：毒状態のファイターから立ち昇る紫緑の毒ボクセル粒子
  spawnPoisonBubble(pos) {
    const jitterPos = new THREE.Vector3(
      pos.x + (Math.random() - 0.5) * 0.9,
      pos.y + (Math.random() - 0.5) * 0.9,
      pos.z + (Math.random() - 0.5) * 0.9
    );
    const col = Math.random() < 0.5 ? 0xa855f7 : 0x4ade80;
    this.spawnSparks(jitterPos, col, 2, 2.2, 0.11, -3.5);
  }

  // 毒矢着弾時の紫緑スプラッシュ演出
  spawnPoisonImpact(pos, normal) {
    this.spawnShockRing(pos, normal, 0xa855f7, 0.22, 2.1, 0.24);
    this.spawnSparks(pos, 0x4ade80, 12, 8.5, 0.12, 4.0);
    this.spawnSparks(pos, 0xc084fc, 10, 7.5, 0.11, 2.0);
  }


  /**
   * 提案A：進行方向へ細長く引き伸ばされてシュッと消える流線型の風切りパーティクル
   */
  spawnWindWisp(pos, flowDir, colorHex = 0xa7f3d0, opts = {}) {
    if (this.particles.length >= this.maxParticles) return;
    if (this.quality === 'low' && Math.random() > 0.45) return;
    const length = opts.length !== undefined ? opts.length : (1.25 + Math.random() * 1.05);
    const width = opts.width !== undefined ? opts.width : (0.19 + Math.random() * 0.14);
    const speed = opts.speed !== undefined ? opts.speed : (6.5 + Math.random() * 5.5);
    const maxLife = opts.life !== undefined ? opts.life : (0.18 + Math.random() * 0.12);
    const jitter = opts.jitter !== undefined ? opts.jitter : 0.22;
    const opacity = opts.opacity !== undefined ? opts.opacity : 0.88;
    const blending = opts.normalBlend ? THREE.NormalBlending : THREE.AdditiveBlending;

    const dir = flowDir && flowDir.lengthSq() > 1e-5
      ? flowDir.clone().normalize()
      : new THREE.Vector3(Math.random() - 0.5, 0.2, Math.random() - 0.5).normalize();

    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      map: getWindWispTexture(),
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending,
    });
    const mesh = new THREE.Mesh(WIND_WISP_GEO, mat);
    mesh.position.set(
      pos.x + (Math.random() - 0.5) * jitter,
      pos.y + (Math.random() - 0.5) * jitter,
      pos.z + (Math.random() - 0.5) * jitter
    );
    mesh.lookAt(mesh.position.clone().add(dir));
    mesh.scale.set(width, width, length);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      mat,
      isWindWisp: true,
      baseWidth: width,
      baseLength: length,
      baseOpacity: opacity,
      vel: dir.multiplyScalar(speed),
      life: maxLife,
      maxLife,
      gravity: opts.gravity !== undefined ? opts.gravity : -0.6,
    });
  }

  /**
   * 風の着弾・弾き返し時に空気の渦が四方へシュッと散る流線バースト
   */
  spawnWindSwirl(pos, normal, colorHex = 0x6ee7b7, count = 6, scale = 1.0) {
    const n = normal && normal.lengthSq() > 1e-5 ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const upRef = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tanA = new THREE.Vector3().crossVectors(n, upRef).normalize();
    const tanB = new THREE.Vector3().crossVectors(n, tanA).normalize();

    const scaledSwirl = Math.max(2, Math.round(count * this.particleScale));
    for (let i = 0; i < scaledSwirl; i++) {
      const ang = (i / scaledSwirl) * Math.PI * 2 + Math.random() * 0.5;
      const outDir = tanA.clone().multiplyScalar(Math.cos(ang))
        .addScaledVector(tanB, Math.sin(ang))
        .addScaledVector(n, 0.28 + Math.random() * 0.35)
        .normalize();
      const useNormal = i % 3 === 1;
      this.spawnWindWisp(pos, outDir, useNormal ? colorHex : (i % 2 === 0 ? 0xd1fae5 : colorHex), {
        length: (0.95 + Math.random() * 0.85) * scale,
        width: (0.18 + Math.random() * 0.12) * scale,
        speed: (7.0 + Math.random() * 6.0) * scale,
        life: 0.17 + Math.random() * 0.11,
        jitter: 0.18 * scale,
        opacity: useNormal ? 0.82 : 0.90,
        normalBlend: useNormal,
      });
    }
  }


  /**
   * 提案A：氷刀の3D斬撃アーク（1段目右袈裟・2段目左逆袈裟・3段目横薙ぎ払い）
   * 透明感のある氷河ブルー層＋白銀結晶エッジ層＋舞い散る雪結晶＆ダイヤモンドダスト
   */
  spawnIceSlashArc(origin, forwardDir, rightDir, upDir, comboStep = 1, themeCols = null, isAmbush = false) {
    const slashTex = getIceSlashTexture();
    const midHex = themeCols ? themeCols.mid : 0x38bdf8;
    const coreHex = isAmbush ? 0xffffff : (themeCols ? themeCols.core : 0xe0f2fe);
    const deepHex = themeCols ? themeCols.deep : 0x0284c7;

    const group = new THREE.Group();
    group.position.copy(origin);

    // 攻撃者の向き（forward = -Z, right = +X, up = +Y）を基準行列として回転させる
    const fwd = forwardDir.clone().normalize();
    const rgt = rightDir.clone().normalize();
    const up = new THREE.Vector3().crossVectors(rgt, fwd).normalize();
    const basis = new THREE.Matrix4().makeBasis(rgt, up, fwd.clone().negate());
    group.quaternion.setFromRotationMatrix(basis);

    // コンボ段数に応じた斬撃軌道（ロール角＆振り方向）
    const pivot = new THREE.Group();
    let rollZ = -0.68;      // 1段目：右袈裟斬り（右上→左下）
    let startYaw = -0.35;
    let sweepDir = 1.0;
    let scaleMul = 1.0;
    if (comboStep === 2) {
      rollZ = 0.68;         // 2段目：左逆袈裟斬り（左下→右上）
      startYaw = 0.35;
      sweepDir = -1.0;
      scaleMul = 1.04;
    } else if (comboStep === 3) {
      rollZ = 0.06;         // 3段目：大振りの横薙ぎ払い
      startYaw = -0.52;
      sweepDir = 1.25;
      scaleMul = 1.26;
    }
    if (isAmbush) scaleMul *= 1.18;

    pivot.rotation.z = rollZ;
    pivot.rotation.y = startYaw;
    pivot.scale.setScalar(scaleMul);
    group.add(pivot);

    // 層1：NormalBlending の澄んだ氷河ブルー結晶ボディ（明るい背景でも透明感を残してくっきり見える）
    const baseMat = new THREE.MeshBasicMaterial({
      color: deepHex,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.66,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const baseMesh = new THREE.Mesh(ICE_SLASH_ARC_GEO, baseMat);
    pivot.add(baseMesh);

    // 層2：AdditiveBlending の氷結晶シマー（透き通る輝き）
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowMesh = new THREE.Mesh(ICE_SLASH_ARC_GEO, glowMat);
    glowMesh.position.y = 0.02;
    pivot.add(glowMesh);

    // 層3：最外刃先を走る白銀＆プレイヤー色の鋭い結晶エッジ
    const edgeMat = new THREE.MeshBasicMaterial({
      color: isAmbush ? 0xffffff : midHex,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const edgeMesh = new THREE.Mesh(ICE_SLASH_EDGE_GEO, edgeMat);
    edgeMesh.position.y = 0.03;
    pivot.add(edgeMesh);

    const coreEdgeMat = new THREE.MeshBasicMaterial({
      color: coreHex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreEdgeMesh = new THREE.Mesh(ICE_SLASH_EDGE_GEO, coreEdgeMat);
    coreEdgeMesh.scale.set(1.01, 1.0, 1.01);
    pivot.add(coreEdgeMesh);

    this.scene.add(group);
    const maxLife = comboStep === 3 || isAmbush ? 0.28 : 0.21;
    this.iceSlashes.push({
      group,
      pivot,
      mats: [baseMat, glowMat, edgeMat, coreEdgeMat],
      baseOps: [0.66, 0.88, 0.96, 0.95],
      sweepDir,
      scaleMul,
      life: maxLife,
      maxLife,
    });

    // 斬撃軌道に沿って雪結晶＆ダイヤモンドダストを散らす
    const flakeCount = Math.max(2, Math.round((comboStep === 3 || isAmbush ? 8 : 5) * this.particleScale));
    for (let i = 0; i < flakeCount; i++) {
      const ang = -0.9 + (i / Math.max(1, flakeCount - 1)) * 1.8;
      const localPt = new THREE.Vector3(Math.sin(ang) * 2.4 * scaleMul, 0, -Math.cos(ang) * 2.4 * scaleMul);
      localPt.applyAxisAngle(new THREE.Vector3(0, 0, 1), rollZ);
      localPt.applyQuaternion(group.quaternion).add(origin);
      this.spawnIceSnowflake(localPt, fwd.clone().multiplyScalar(3.5).add(new THREE.Vector3((Math.random() - 0.5) * 4, 1.2 + Math.random() * 2, (Math.random() - 0.5) * 4)), i % 2 === 0 ? 0xffffff : midHex, 0.22 + Math.random() * 0.16, 0.34);
    }
  }

  _getSharedIceSnowMat(colorHex) {
    let mat = this._iceSnowMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.SpriteMaterial({
        color: colorHex,
        map: getIceSnowflakeTexture(),
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this._iceSnowMatCache.set(colorHex, mat);
    }
    return mat;
  }

  _getSharedIceShardMat(colorHex, emissiveHex) {
    const key = `${colorHex}_${emissiveHex}`;
    let mat = this._iceShardMatCache.get(key);
    if (!mat) {
      // 軽量な MeshLambertMaterial をパレット単位で共有し、フック着弾・斬撃時のマテリアル乱造をゼロ化
      mat = new THREE.MeshLambertMaterial({
        color: colorHex,
        emissive: emissiveHex,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.84,
      });
      this._iceShardMatCache.set(key, mat);
    }
    return mat;
  }

  /**
   * 氷の六角雪結晶パーティクル（共有SpriteMaterialでGC・コンパイル負荷を削減）
   */
  /**
   * 提案A：本棚・積み本破壊時に舞い散るひらひらページ紙吹雪（共有マテリアルで超軽量）
   */
  spawnLibraryPages(pos, impactDir = null, count = 7) {
    const n = Math.max(1, Math.round(count * this.particleScale));
    const dir = impactDir && impactDir.lengthSq() > 0.001
      ? impactDir.clone().normalize()
      : new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < n; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const mat = LIBRARY_PAGE_MATS[i % LIBRARY_PAGE_MATS.length];
      const mesh = new THREE.Mesh(LIBRARY_PAGE_GEO, mat);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 1.1,
        pos.y + (Math.random() - 0.3) * 0.9,
        pos.z + (Math.random() - 0.5) * 1.1
      );
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      const sc = 0.72 + Math.random() * 0.55;
      mesh.scale.setScalar(sc);
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        dir.x * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 7.5,
        Math.max(1.2, dir.y * 2.5) + 1.8 + Math.random() * 3.8,
        dir.z * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 7.5
      );
      const maxLife = 1.05 + Math.random() * 0.75;
      this.particles.push({
        mesh,
        mat,
        sharedMat: true,
        isLibraryPage: true,
        baseScale: sc,
        swayPhase: Math.random() * Math.PI * 2,
        swayFreq: 5.5 + Math.random() * 4.5,
        swayAmp: 1.8 + Math.random() * 1.6,
        vel,
        life: maxLife,
        maxLife,
        gravity: 2.35,
      });
    }
  }

  spawnIceSnowflake(pos, velVec, colorHex = 0xe0f2fe, size = 0.26, maxLife = 0.42) {
    if (this.particles.length >= this.maxParticles) return;
    const mat = this._getSharedIceSnowMat(colorHex);
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);

    this.particles.push({
      mesh: sprite,
      mat,
      sharedMat: true,
      isSprite: true,
      baseScale: size,
      baseOpacity: 0.88,
      vel: velVec ? velVec.clone() : new THREE.Vector3(0, 0.8, 0),
      life: maxLife,
      maxLife,
      gravity: 1.4,
    });
  }

  /**
   * 氷のダイヤモンドダスト＆結晶破砕バースト（共有マテリアルで着弾スパイクを解消）
   */
  spawnIceShatter(pos, normal, themeCols = null, isHeavy = false) {
    const midHex = themeCols ? themeCols.mid : 0x38bdf8;
    const n = normal && normal.lengthSq() > 1e-4 ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);

    // 衝撃氷リング
    this.spawnShockRing(pos, n, 0xbae6fd, isHeavy ? 0.32 : 0.16, isHeavy ? 2.9 : 1.5, isHeavy ? 0.26 : 0.18);
    if (isHeavy) {
      this.spawnShockRing(pos, n, midHex, 0.24, 3.6, 0.32);
    }

    // 透き通る氷結晶の破片（八面体シャード）を共有マテリアルで四方へ飛ばす
    const shardCount = Math.max(2, Math.round((isHeavy ? 14 : 6) * this.particleScale));
    for (let i = 0; i < shardCount; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const cHex = i % 3 === 0 ? 0xffffff : (i % 3 === 1 ? 0xbae6fd : midHex);
      const eHex = i % 2 === 0 ? 0x38bdf8 : midHex;
      const mat = this._getSharedIceShardMat(cHex, eHex);
      const mesh = new THREE.Mesh(ICE_SHARD_GEO, mat);
      mesh.position.copy(pos);
      const sc = (isHeavy ? 1.1 : 0.72) * (0.65 + Math.random() * 0.75);
      mesh.scale.setScalar(sc);
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * (isHeavy ? 14 : 9) + n.x * 4.0,
        (Math.random() * 0.8 + 0.2) * (isHeavy ? 10 : 6) + n.y * 3.0,
        (Math.random() - 0.5) * (isHeavy ? 14 : 9) + n.z * 4.0
      );
      const maxLife = 0.26 + Math.random() * 0.24;
      this.particles.push({
        mesh,
        mat,
        sharedMat: true,
        baseScale: sc,
        vel,
        life: maxLife,
        maxLife,
        gravity: 16.0,
      });
    }

    // キラッと舞う雪結晶
    const flakes = Math.max(1, Math.round((isHeavy ? 6 : 3) * this.particleScale));
    for (let i = 0; i < flakes; i++) {
      const fVel = new THREE.Vector3(
        (Math.random() - 0.5) * 6.5 + n.x * 2.5,
        1.5 + Math.random() * 3.5,
        (Math.random() - 0.5) * 6.5 + n.z * 2.5
      );
      this.spawnIceSnowflake(pos, fVel, i % 2 === 0 ? 0xffffff : 0xbae6fd, isHeavy ? 0.34 : 0.22, 0.42);
    }
  }

  /**
   * Q「ドロン」（氷霧隠れ）発動＆解除時の「ポンッ！」氷霧スモーク＋六角雪結晶バースト
   */
  spawnIceDronSmoke(pos, themeCols = null) {
    const midHex = themeCols ? themeCols.mid : 0x38bdf8;
    const up = new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, up, 0xe0f2fe, 0.35, 3.2, 0.32);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 0.35, 0)), up, midHex, 0.22, 2.3, 0.24);

    // ふわっと膨らんで溶け消える冷たい氷霧クラウド
    const puffCount = Math.max(4, Math.round(12 * this.particleScale));
    for (let i = 0; i < puffCount; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const ang = (i / puffCount) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 0.25 + Math.random() * 0.55;
      const pPos = new THREE.Vector3(
        pos.x + Math.cos(ang) * rad,
        pos.y + (Math.random() - 0.3) * 1.1,
        pos.z + Math.sin(ang) * rad
      );
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xe0f2fe : 0xbae6fd,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(FLAME_PARTICLE_GEO, mat);
      mesh.position.copy(pPos);
      const baseScale = 2.6 + Math.random() * 2.0;
      mesh.scale.setScalar(baseScale);
      this.scene.add(mesh);

      const vel = new THREE.Vector3(Math.cos(ang) * 3.8, 0.8 + Math.random() * 2.4, Math.sin(ang) * 3.8);
      const maxLife = 0.48 + Math.random() * 0.24;
      this.particles.push({
        mesh,
        mat,
        baseScale,
        vel,
        life: maxLife,
        maxLife,
        gravity: -1.4,
      });
    }

    // 放射状に舞い散る繊細な六角雪結晶
    const flakeCount = Math.max(4, Math.round(10 * this.particleScale));
    for (let i = 0; i < flakeCount; i++) {
      const ang = (i / flakeCount) * Math.PI * 2;
      const fVel = new THREE.Vector3(Math.cos(ang) * (3.2 + Math.random() * 2.5), 1.4 + Math.random() * 2.5, Math.sin(ang) * (3.2 + Math.random() * 2.5));
      this.spawnIceSnowflake(pos, fVel, i % 2 === 0 ? 0xffffff : midHex, 0.32 + Math.random() * 0.16, 0.65);
    }
  }


  /**
   * 闇の大鎌3D斬撃アーク（v37：深紅を廃し、黒・濃紫・紫・薄紫・白紫の5色コントラスト＆ボクセル崩壊粒子へ統一）
   */
  spawnDarkSlashArc(origin, forwardDir, rightDir, upDir, step = 1, isAwakened = false, isCharge = false) {
    const slashTex = getIceSlashTexture();
    const group = new THREE.Group();
    group.position.copy(origin);

    const fwd = forwardDir.clone().normalize();
    const rgt = rightDir.clone().normalize();
    const up = new THREE.Vector3().crossVectors(rgt, fwd).normalize();
    const basis = new THREE.Matrix4().makeBasis(rgt, up, fwd.clone().negate());
    group.quaternion.setFromRotationMatrix(basis);

    const pivot = new THREE.Group();
    let rollZ = 0.22;
    let startYaw = 0.55;
    let sweepDir = -1.35;
    let scaleMul = isCharge ? 1.54 : 1.26;

    if (!isCharge) {
      if (step === 1) {
        rollZ = 0.26;
        startYaw = 0.48;
        sweepDir = -1.25;
      } else if (step === 2) {
        rollZ = -0.34;
        startYaw = -0.48;
        sweepDir = 1.25;
      } else {
        rollZ = 0.08;
        startYaw = 0.68;
        sweepDir = -1.65;
        scaleMul = 1.58;
      }
    }
    if (isAwakened) scaleMul *= 1.24;

    pivot.rotation.z = rollZ;
    pivot.rotation.y = startYaw;
    pivot.scale.setScalar(scaleMul);
    group.add(pivot);

    // 層1：黒（闇の本体・空洞）
    const voidMat = new THREE.MeshBasicMaterial({
      color: 0x080310,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: isAwakened ? 0.90 : 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    pivot.add(new THREE.Mesh(ICE_SLASH_ARC_GEO, voidMat));

    // 層2：紫（発光・魔力）
    const purpleMat = new THREE.MeshBasicMaterial({
      color: isAwakened ? 0x9333ea : 0x7e22ce,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: isAwakened ? 0.94 : 0.80,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const purpleMesh = new THREE.Mesh(ICE_SLASH_ARC_GEO, purpleMat);
    purpleMesh.position.y = 0.025;
    pivot.add(purpleMesh);

    // 層3：白紫（最も強いエネルギー刃先）
    const edgeMat = new THREE.MeshBasicMaterial({
      color: 0xf5e8ff,
      map: slashTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const edgeMesh = new THREE.Mesh(ICE_SLASH_EDGE_GEO, edgeMat);
    edgeMesh.position.y = 0.04;
    pivot.add(edgeMesh);

    const mats = [voidMat, purpleMat, edgeMat];
    const baseOps = [voidMat.opacity, purpleMat.opacity, edgeMat.opacity];

    // Q覚醒時：制御を失い外側へ侵食する薄紫＆濃紫の二重残像エッジ
    if (isAwakened) {
      const outerArcMat = new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const outerArcMesh = new THREE.Mesh(ICE_SLASH_EDGE_GEO, outerArcMat);
      outerArcMesh.scale.set(1.08, 1.0, 1.08);
      outerArcMesh.position.y = -0.03;
      pivot.add(outerArcMesh);
      mats.push(outerArcMat);
      baseOps.push(0.88);
    }

    this.scene.add(group);
    const maxLife = isCharge || step === 3 ? 0.30 : 0.23;
    this.iceSlashes.push({
      group,
      pivot,
      mats,
      baseOps,
      sweepDir,
      scaleMul,
      life: maxLife,
      maxLife,
    });

    // 斬撃軌道へ大小の黒・濃紫・紫・薄紫・白紫のボクセル粒子を散らす
    const pCols = [0x080310, 0x2b0a52, 0x7e22ce, 0xc084fc, 0xf5e8ff];
    const pCount = Math.max(4, Math.round((isAwakened ? 14 : 7) * this.particleScale));
    for (let i = 0; i < pCount; i++) {
      const ang = -1.08 + (i / Math.max(1, pCount - 1)) * 2.16;
      const lp = new THREE.Vector3(Math.sin(ang) * 2.55 * scaleMul, 0, -Math.cos(ang) * 2.55 * scaleMul);
      lp.applyAxisAngle(new THREE.Vector3(0, 0, 1), rollZ);
      lp.applyQuaternion(group.quaternion).add(origin);
      const col = pCols[i % pCols.length];
      const sz = (i % 3 === 0) ? 0.18 : 0.11;
      this.spawnSparks(lp, col, 1, 5.8, sz, -1.6);
    }
  }

  spawnDarkPistolImpact(pos, normal) {
    this.spawnShockRing(pos, normal, 0xc084fc, 0.10, 0.92, 0.14);
    this.spawnSparks(pos, 0xf5e8ff, 4, 8.2, 0.075, 5);
    this.spawnSparks(pos, 0x2b0a52, 4, 5.2, 0.11, -1.0);
    this.spawnSparks(pos, 0x080310, 3, 4.2, 0.13, -1.4);
  }

  /**
   * 提案A：闇のピストル発射時の「極細・黒紫スモーク弾道トレイル」（0.12秒でスッと消える）
   */
  spawnDarkPistolTracer(startPos, endPos) {
    if (!startPos || !endPos) return;
    const diff = new THREE.Vector3().subVectors(endPos, startPos);
    const len = diff.length();
    if (len < 0.25) return;

    // 魔法陣や余計な衝撃波を一切発生させない、純粋な極細黒紫スモーク弾道ライン専用描画
    const mid = startPos.clone().add(endPos).multiplyScalar(0.5);
    const group = new THREE.Group();
    group.position.copy(mid);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.clone().divideScalar(len));

    const coreGeo = new THREE.CylinderGeometry(0.014, 0.014, len, 6, 1, true);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x080310,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(coreGeo, coreMat));

    const auraGeo = new THREE.CylinderGeometry(0.034, 0.034, len, 6, 1, true);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    group.add(new THREE.Mesh(auraGeo, auraMat));

    this.scene.add(group);
    this.lasers.push({ group, coreMat, auraMat, life: 0.12, maxLife: 0.12 });
    this.spawnSparks(startPos, 0x080310, 3, 2.8, 0.09, -1.8);
  }

  spawnDarkAwakenBurst(pos) {
    const up = new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, up, 0x7e22ce, 0.45, 5.6, 0.38);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 0.4, 0)), up, 0xf5e8ff, 0.3, 4.0, 0.30);
    this.spawnSparks(pos, 0x080310, 20, 11, 0.19, -2.5);
    this.spawnSparks(pos, 0x2b0a52, 16, 12, 0.16, -2.0);
    this.spawnSparks(pos, 0xc084fc, 16, 13, 0.12, -1.2);
  }


  /**
   * 提案A：炎属性「5色ボクセル炎パレット」（白黄→明橙→朱赤→深紅→黒煙）の蹴り衝撃弧
   * - step=1: 右下→左上へ斜めに蹴り上げる烈火アーク
   * - step=2: 中央で足裏から前へ爆炎リング＆火柱を突き出す押し出し衝撃波
   */
  spawnFireKickArc(origin, forwardDir, rightDir, upDir, step = 1) {
    const firePalette = [0xfffbeb, 0xfb923c, 0xef4444, 0x991b1b, 0x1a0d0a];
    const fwd = forwardDir.clone().normalize();
    const rgt = rightDir.clone().normalize();

    if (step === 1) {
      // 1段目：右下 → 左上へ斜めに蹴り上げる炎三日月アーク
      const slashTex = getIceSlashTexture();
      const group = new THREE.Group();
      group.position.copy(origin);
      const up = new THREE.Vector3().crossVectors(rgt, fwd).normalize();
      const basis = new THREE.Matrix4().makeBasis(rgt, up, fwd.clone().negate());
      group.quaternion.setFromRotationMatrix(basis);

      const pivot = new THREE.Group();
      const rollZ = -0.92; // 右下 → 左上の鋭い斜め蹴り上げ角
      pivot.rotation.z = rollZ;
      pivot.rotation.y = -0.58;
      pivot.scale.setScalar(1.38);
      group.add(pivot);

      const crimsonMat = new THREE.MeshBasicMaterial({
        color: 0x991b1b, map: slashTex, vertexColors: true, transparent: true, opacity: 0.84,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.NormalBlending,
      });
      pivot.add(new THREE.Mesh(ICE_SLASH_ARC_GEO, crimsonMat));

      const orangeMat = new THREE.MeshBasicMaterial({
        color: 0xfb923c, map: slashTex, vertexColors: true, transparent: true, opacity: 0.94,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const orangeMesh = new THREE.Mesh(ICE_SLASH_ARC_GEO, orangeMat);
      orangeMesh.position.y = 0.025;
      pivot.add(orangeMesh);

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xfffbeb, map: slashTex, vertexColors: true, transparent: true, opacity: 0.96,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const coreMesh = new THREE.Mesh(ICE_SLASH_EDGE_GEO, coreMat);
      coreMesh.position.y = 0.04;
      pivot.add(coreMesh);

      this.scene.add(group);
      this.iceSlashes.push({
        group, pivot,
        mats: [crimsonMat, orangeMat, coreMat],
        baseOps: [0.84, 0.94, 0.96],
        sweepDir: 1.48,
        scaleMul: 1.38,
        life: 0.28,
        maxLife: 0.28,
      });

      // 蹴り上げ弧に沿った5色ボクセル炎キューブ群
      const pCount = Math.max(6, Math.round(14 * this.particleScale));
      for (let i = 0; i < pCount; i++) {
        const ang = -1.0 + (i / Math.max(1, pCount - 1)) * 2.0;
        const lp = new THREE.Vector3(Math.sin(ang) * 2.55, 0, -Math.cos(ang) * 2.55);
        lp.applyAxisAngle(new THREE.Vector3(0, 0, 1), rollZ);
        lp.applyQuaternion(group.quaternion).add(origin);
        const col = firePalette[i % firePalette.length];
        this.spawnSparks(lp, col, 1, 6.5, (i % 5 === 4) ? 0.19 : 0.13, -1.8);
      }
    } else {
      // 2段目：足裏押し出しの爆炎リング二重波＋前方噴出ボクセル炎柱
      const frontPos = origin.clone().addScaledVector(fwd, 0.9);
      this.spawnShockRing(frontPos, fwd, 0xfffbeb, 0.22, 3.2, 0.22);
      this.spawnShockRing(frontPos.clone().addScaledVector(fwd, 0.65), fwd, 0xef4444, 0.35, 4.4, 0.28);
      const burstCount = Math.max(8, Math.round(18 * this.particleScale));
      for (let i = 0; i < burstCount; i++) {
        const col = firePalette[i % firePalette.length];
        const pt = frontPos.clone().addScaledVector(fwd, (i / burstCount) * 2.6);
        this.spawnSparks(pt, col, 1, 10.5, (i % 5 === 4) ? 0.20 : 0.14, -1.5);
      }
    }
  }

  /**
   * 提案A：炎属性の5色ボクセル炎ジェット＆爆発バースト（RMB突撃・Eスーパーマン飛行・Qバックステップ共通）
   */
  spawnFireVoxelBurst(pos, normalDir, scale = 1.0) {
    const dir = (normalDir && normalDir.lengthSq() > 0.01) ? normalDir.clone().normalize() : new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, dir, 0xfffbeb, 0.22 * scale, 2.8 * scale, 0.22);
    this.spawnShockRing(pos, dir, 0xef4444, 0.35 * scale, 4.4 * scale, 0.30);
    this.spawnSparks(pos, 0xfffbeb, Math.round(8 * scale), 12 * scale, 0.11 * scale, -1.5);
    this.spawnSparks(pos, 0xfb923c, Math.round(10 * scale), 13 * scale, 0.14 * scale, -2.0);
    this.spawnSparks(pos, 0xef4444, Math.round(10 * scale), 11 * scale, 0.16 * scale, -2.2);
    this.spawnSparks(pos, 0x991b1b, Math.round(8 * scale), 9 * scale, 0.18 * scale, -2.4);
    this.spawnSparks(pos, 0x1a0d0a, Math.round(8 * scale), 7 * scale, 0.21 * scale, -2.8);
  }


  /**
   * 爆裂属性専用：芸術的な5層アート爆発エフェクト（色彩遷移3重ドーム＋爆心紅蓮魔法陣＋スターバースト光条＋Q火柱＆上空ドーム＋多重衝撃波＆爆炎）
   */
  spawnBlastExplosion(pos, radius = 5.0, isUlt = false, isScatter = false, accentHex = null) {
    const up = new THREE.Vector3(0, 1, 0);
    const sc = THREE.MathUtils.clamp(radius / 5.0, 0.65, 11.2);
    const artGroup = new THREE.Group();
    artGroup.position.copy(pos);
    const mats = [];

    const domeGeo = isUlt ? this._blastDomeHiGeo : this._blastDomeGeo;

    // 1. 色彩遷移する3重熱膨張ドーム（白金→黄金→灼熱橙→深紅へ滑らかに変化）
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreDome = new THREE.Mesh(domeGeo, coreMat);
    artGroup.add(coreDome);
    mats.push(coreMat);

    const midMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const midDome = new THREE.Mesh(domeGeo, midMat);
    artGroup.add(midDome);
    mats.push(midMat);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerDome = new THREE.Mesh(domeGeo, outerMat);
    artGroup.add(outerDome);
    mats.push(outerMat);

    // 2. 爆心地に花開く紅蓮＆黄金の幾何学魔法陣（通常2枚、Q極大爆裂は立体3枚交差！）
    const magicCircles = [];
    const mc1 = createMagicCircleGroup(0xff1e38, 1.0);
    mc1.rotation.x = -Math.PI * 0.5;
    artGroup.add(mc1);
    mats.push(mc1.userData.mat);
    magicCircles.push({ group: mc1, mat: mc1.userData.mat, spin: 4.5, maxScale: isUlt ? radius * 0.78 : radius * 0.95 });

    const mc2 = createMagicCircleGroup(0xfef08a, 0.78);
    mc2.rotation.set(Math.PI * 0.35, 0.4, 0);
    artGroup.add(mc2);
    mats.push(mc2.userData.mat);
    magicCircles.push({ group: mc2, mat: mc2.userData.mat, spin: -6.2, maxScale: isUlt ? radius * 0.62 : radius * 0.76 });

    if (isUlt) {
      const mc3 = createMagicCircleGroup(0xf97316, 0.92);
      mc3.rotation.set(-Math.PI * 0.35, -0.7, 0);
      artGroup.add(mc3);
      mats.push(mc3.userData.mat);
      magicCircles.push({ group: mc3, mat: mc3.userData.mat, spin: 5.4, maxScale: radius * 0.70 });
    }
    // 術者の色（チーム／プレイヤーカラー）を薄く添える補助魔法陣（誰の爆発か一目で判別）
    if (accentHex !== null && accentHex !== undefined) {
      const mcAccent = createMagicCircleGroup(accentHex, 1.08);
      mcAccent.rotation.x = -Math.PI * 0.5;
      mcAccent.position.y = 0.08;
      artGroup.add(mcAccent);
      mats.push(mcAccent.userData.mat);
      magicCircles.push({
        group: mcAccent,
        mat: mcAccent.userData.mat,
        spin: -3.8,
        maxScale: isUlt ? radius * 0.88 : radius * 1.04,
        baseOpacity: 0.36,
      });
    }

    // 3. 放射線状のスターバースト光条スパイク（四方八方へ突き抜ける鋭い光の針）
    const raysGroup = new THREE.Group();
    const rayCount = isUlt ? 20 : (isScatter ? 6 : 10);
    const rayMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    mats.push(rayMat);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let r = 0; r < rayCount; r++) {
      const yDir = 1 - (r / Math.max(1, rayCount - 1)) * 2;
      const radXY = Math.sqrt(Math.max(0, 1 - yDir * yDir));
      const th = goldenAngle * r + (isScatter ? 0.5 : 0);
      const rDir = new THREE.Vector3(Math.cos(th) * radXY, yDir, Math.sin(th) * radXY).normalize();
      const rayMesh = new THREE.Mesh(this._blastRayGeo, rayMat);
      rayMesh.quaternion.setFromUnitVectors(up, rDir);
      const lenMul = 0.75 + (r % 3) * 0.24;
      rayMesh.scale.set(isUlt ? 1.5 : 0.85, lenMul, isUlt ? 1.5 : 0.85);
      raysGroup.add(rayMesh);
    }
    artGroup.add(raysGroup);

    // 4. Q極大爆裂専用：天へ貫く灼熱火柱＆上空に花開く紅蓮キノコ雲ドーム
    let pillar = null;
    let pillarMat = null;
    let crownDome = null;
    let crownMat = null;
    if (isUlt) {
      pillarMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      pillar = new THREE.Mesh(this._blastPillarGeo, pillarMat);
      pillar.position.y = -radius * 0.12;
      artGroup.add(pillar);
      mats.push(pillarMat);

      crownMat = new THREE.MeshBasicMaterial({
        color: 0xff3300,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      crownDome = new THREE.Mesh(this._blastDomeHiGeo, crownMat);
      crownDome.position.y = radius * 0.58;
      artGroup.add(crownDome);
      mats.push(crownMat);
    }

    this.scene.add(artGroup);
    const maxLife = isUlt ? 1.65 : (isScatter ? 0.48 : 0.62);
    this.blastArts.push({
      group: artGroup,
      coreDome,
      midDome,
      outerDome,
      coreMat,
      midMat,
      outerMat,
      magicCircles,
      raysGroup,
      rayMat,
      pillar,
      pillarMat,
      crownDome,
      crownMat,
      mats,
      radius,
      isUlt,
      life: maxLife,
      maxLife,
    });

    // 5. 立体交差する多重衝撃波リング（通常3重、Q極大爆裂6重＋上空キノコ雲リング！）
    this.spawnShockRing(pos, up, 0xfffbeb, 0.45 * sc, radius * 1.24, isUlt ? 0.88 : 0.36);
    this.spawnShockRing(pos, new THREE.Vector3(0.48, 0.80, 0.35).normalize(), 0xf97316, 0.38 * sc, radius * 1.12, isUlt ? 1.05 : 0.44);
    if (!isScatter) {
      this.spawnShockRing(pos, new THREE.Vector3(-0.52, 0.76, -0.38).normalize(), 0xff1e38, 0.32 * sc, radius * 1.02, isUlt ? 1.18 : 0.50);
    }
    if (isUlt) {
      this.spawnShockRing(pos, new THREE.Vector3(1, 0, 0), 0xfef08a, 1.2, radius * 1.15, 0.95);
      this.spawnShockRing(pos, new THREE.Vector3(0, 0, 1), 0xfb923c, 1.2, radius * 1.15, 0.95);
      // 上空のキノコ雲リング（爆心地の真上へ広がる光輪）
      this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, radius * 0.55, 0)), up, 0xfef08a, 1.8, radius * 1.08, 1.35);
      this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, radius * 0.32, 0)), up, 0xef4444, 1.2, radius * 0.82, 1.15);
    }

    // 6. 多層ボクセル爆炎＆上昇火の粉＆黒煙クラウド（5連弾時は粒子密度を自動最適化して60fps死守）
    const palette = [0xfffbeb, 0xfef08a, 0xfb923c, 0xef4444, 0x991b1b, 0x1f1614];
    const densityMul = isScatter ? 0.52 : 1.0;
    const baseCount = isUlt ? 96 : Math.round(30 * Math.min(1.45, sc) * densityMul);
    const count = Math.max(8, Math.round(baseCount * this.particleScale));
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const isSmoke = i >= count * 0.70;
      const isEmber = !isSmoke && i % 5 === 0;
      const colHex = isSmoke
        ? (i % 2 === 0 ? 0x221614 : 0x451610)
        : (isEmber ? 0xfffbeb : palette[i % 5]);
      let mat = this._sharedSparkMats.get(colHex);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({ color: colHex });
        this._sharedSparkMats.set(colHex, mat);
      }
      const mesh = new THREE.Mesh(this._sharedBoxGeo, mat);
      const theta = Math.random() * Math.PI * 2;
      const cosPhi = Math.random() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const dir = new THREE.Vector3(sinPhi * Math.cos(theta), cosPhi, sinPhi * Math.sin(theta));

      const spawnR = Math.random() * (isUlt ? 3.5 : 0.85);
      mesh.position.copy(pos).addScaledVector(dir, spawnR);

      const sz = isUlt
        ? (isSmoke ? 1.55 + Math.random() * 1.85 : (isEmber ? 0.35 + Math.random() * 0.35 : 0.75 + Math.random() * 1.15))
        : (isSmoke ? 0.38 + Math.random() * 0.42 : (isEmber ? 0.14 + Math.random() * 0.12 : 0.24 + Math.random() * 0.34));
      mesh.scale.setScalar(sz);

      const spd = (isUlt ? (18.0 + Math.random() * 34.0) : (7.0 + Math.random() * 13.0)) * (isSmoke ? 0.55 : (isEmber ? 1.25 : 1.0));
      const vel = dir.multiplyScalar(spd);
      if (isSmoke || isEmber) vel.y += isUlt ? 11.5 : 4.2;

      this.scene.add(mesh);
      const life = isUlt ? (0.85 + Math.random() * 0.90) : (0.34 + Math.random() * 0.42);
      this.particles.push({
        mesh,
        mat: null,
        sharedMat: true,
        vel,
        life,
        maxLife: life,
        gravity: (isSmoke || isEmber) ? -4.2 : (isUlt ? 7.5 : 11.5),
        baseScale: sz,
      });
    }

    // 7. 煌めく白金＆紅蓮の火の粉スパーク＋術者カラーの薄いアクセント衝撃波＆火の粉
    if (!isScatter) {
      this.spawnSparks(pos, 0xfffbeb, isUlt ? 34 : 12, isUlt ? 32 : 16, isUlt ? 0.22 : 0.11, 12);
      this.spawnSparks(pos, 0xff4500, isUlt ? 28 : 12, isUlt ? 26 : 13, isUlt ? 0.24 : 0.13, 14);
    } else {
      this.spawnSparks(pos, 0xfef08a, 6, 12, 0.10, 12);
    }
    if (accentHex !== null && accentHex !== undefined) {
      this.spawnShockRing(pos, up, accentHex, 0.55 * sc, radius * 1.32, isUlt ? 1.15 : 0.48, 0.38);
      if (isUlt) {
        this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, radius * 0.55, 0)), up, accentHex, 2.0, radius * 1.18, 1.40, 0.34);
      }
      this.spawnSparks(pos, accentHex, isUlt ? 16 : (isScatter ? 3 : 6), isUlt ? 24 : 12, isUlt ? 0.18 : 0.10, 10);
    }

    // 提案A（採用）：Q極大爆裂の爆心地へ数秒間くすぶる焦げ残光＆漂う赤熱パーティクルを展開
    if (isUlt) {
      this.spawnBlastAfterglow(pos, radius, accentHex);
    }
  }

  /**
   * 提案A：爆裂Q発動後の「更地にした余韻」を演出する爆心地の焦げ残光＆くすぶる赤熱残り火
   */

  spawnClawSlash(pos, forwardDir, accentHex = 0xf59e0b, isVertical = false) {
    const dir = (forwardDir && forwardDir.lengthSq() > 0.001) ? forwardDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
    const group = new THREE.Group();
    group.position.copy(pos);
    group.lookAt(pos.clone().add(dir));
    if (isVertical) group.rotation.z = Math.PI * 0.44;
    else group.rotation.z = -0.26;

    const pivot = new THREE.Group();
    group.add(pivot);
    const mats = [];
    const baseOps = [];
    const geos = [];

    // 鋭い3連爪痕光弧（中央を白金、上下を暖橙〜自色アクセントで鮮烈に）
    for (let k = -1; k <= 1; k++) {
      const baseOp = k === 0 ? 0.95 : 0.78;
      const mat = new THREE.MeshBasicMaterial({
        color: k === 0 ? 0xfffbeb : (k < 0 ? 0xf59e0b : accentHex),
        transparent: true,
        opacity: baseOp,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      mats.push(mat);
      baseOps.push(baseOp);

      const innerR = 1.18 + Math.abs(k) * 0.10;
      const outerR = innerR + (k === 0 ? 0.16 : 0.12);
      const geo = new THREE.RingGeometry(innerR, outerR, 18, 1, -Math.PI * 0.40, Math.PI * 0.80);
      geos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, k * 0.28, 0);
      mesh.rotation.x = Math.PI * 0.5;
      pivot.add(mesh);
    }
    this.scene.add(group);
    this.iceSlashes.push({
      group,
      pivot,
      mats,
      baseOps,
      geos,
      sweepDir: isVertical ? 1 : -1,
      scaleMul: 1.24,
      life: 0.24,
      maxLife: 0.24,
    });
  }

  /**
   * 提案B：巨熊＆超巨大ゴリラの歩行リズム・着地連動の控えめな重量土煙パーティクル
   */
  spawnHeavyDust(pos, scale = 1.0) {
    if (this.particles.length >= this.maxParticles) return;
    const count = Math.max(2, Math.round((this.quality === 'low' ? 3 : 6) * scale * this.particleScale));
    const dustPalette = [0x6b5b4b, 0x574a3e, 0x7c6f63, 0x4b4239];
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const col = dustPalette[i % dustPalette.length];
      let mat = this._sharedSparkMats.get(col);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.68, depthWrite: false });
        this._sharedSparkMats.set(col, mat);
      }
      const m = new THREE.Mesh(this._sharedBoxGeo, mat);
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const rad = (0.35 + Math.random() * 0.65) * scale;
      m.position.set(pos.x + Math.cos(ang) * rad, pos.y + 0.12 + Math.random() * 0.18, pos.z + Math.sin(ang) * rad);
      const sz = (0.18 + Math.random() * 0.18) * scale;
      m.scale.setScalar(sz);
      this.scene.add(m);
      const life = 0.42 + Math.random() * 0.30;
      const outSpd = (1.6 + Math.random() * 2.2) * scale;
      this.particles.push({
        mesh: m,
        mat: null,
        sharedMat: true,
        vel: new THREE.Vector3(Math.cos(ang) * outSpd, 0.85 + Math.random() * 1.15 * scale, Math.sin(ang) * outSpd),
        life,
        maxLife: life,
        gravity: 2.2,
        baseScale: sz,
      });
    }
  }

  /**
   * ビーストモードLMB（剛腕薙ぎ払い）：腕の振り方向と同期して前方160°へ広がる巨大な横薙ぎ風圧アーク
   */
  spawnBeastSwipeArc(origin, forwardDir, side = 'left', accentHex = 0xf59e0b, reach = 6.6) {
    const dir = (forwardDir && forwardDir.lengthSq() > 0.001) ? forwardDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
    const flatFwd = new THREE.Vector3(dir.x, 0, dir.z);
    if (flatFwd.lengthSq() < 1e-4) flatFwd.set(0, 0, -1);
    else flatFwd.normalize();

    const group = new THREE.Group();
    group.position.copy(origin);
    // 水平面を主軸に、視線の上下角度を軽く反映して立体的に薙ぎ払う
    const clampedPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), -0.45, 0.45);
    const yaw = Math.atan2(flatFwd.x, flatFwd.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = yaw;
    group.rotation.x = -clampedPitch * 0.65;
    // 左腕振り(左→右)と右腕振り(右→左)でアークに微妙な斜め傾きをつけて立体感を演出
    const isLeft = side === 'left';
    group.rotation.z = isLeft ? 0.14 : -0.14;

    const pivot = new THREE.Group();
    // 開始角度を振り出し側へ少しオフセットし、updateのpivot.rotation.y回転で豪快に横切る！
    pivot.rotation.y = isLeft ? 0.48 : -0.48;
    group.add(pivot);

    const mats = [];
    const baseOps = [];
    const geos = [];
    const arcSpan = Math.PI * 0.88; // 約158°の超ワイド水平扇弧
    const arcStart = Math.PI * 0.5 - arcSpan * 0.5; // +Z前方を中心にした円弧

    const layers = [
      { inR: reach * 0.72, outR: reach * 0.96, col: 0xfffbeb, op: 0.92, y: 0.04 },
      { inR: reach * 0.50, outR: reach * 0.84, col: 0xf59e0b, op: 0.56, y: 0.0 },
      { inR: reach * 0.34, outR: reach * 0.68, col: accentHex, op: 0.38, y: -0.05 },
    ];
    for (let i = 0; i < layers.length; i++) {
      const ly = layers[i];
      const mat = new THREE.MeshBasicMaterial({
        color: ly.col,
        transparent: true,
        opacity: ly.op,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      mats.push(mat);
      baseOps.push(ly.op);

      const geo = new THREE.RingGeometry(ly.inR, ly.outR, 28, 1, arcStart, arcSpan);
      geos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = ly.y;
      // RingGeometry(XY平面, +Yが角度PI/2)を rotation.x = PI/2 でXZ平面へ倒すと +Y が +Z(前方) に一致！
      mesh.rotation.x = Math.PI * 0.5;
      pivot.add(mesh);
    }

    this.scene.add(group);
    const maxLife = 0.28;
    this.iceSlashes.push({
      group,
      pivot,
      mats,
      baseOps,
      geos,
      sweepDir: isLeft ? -1.35 : 1.35, // 左腕は左→右(-Y回転)、右腕は右→左(+Y回転)
      scaleMul: 1.0,
      life: maxLife,
      maxLife,
    });

    // 横薙ぎの軌跡に沿って風圧スパーク＆土煙粒子を扇状に散らす
    const rightVec = new THREE.Vector3().crossVectors(flatFwd, new THREE.Vector3(0, 1, 0)).normalize();
    const sparkCount = this.quality === 'low' ? 5 : 9;
    for (let k = 0; k < sparkCount; k++) {
      const ang = THREE.MathUtils.lerp(-1.25, 1.25, k / Math.max(1, sparkCount - 1));
      const rDist = reach * (0.62 + (k % 3) * 0.14);
      const spPos = origin.clone()
        .addScaledVector(flatFwd, Math.cos(ang) * rDist)
        .addScaledVector(rightVec, Math.sin(ang) * rDist)
        .add(new THREE.Vector3(0, (Math.random() - 0.5) * 0.5, 0));
      this.spawnSparks(spPos, k % 2 === 0 ? 0xfef08a : accentHex, 2, 10, 0.12, 2);
    }
  }

  spawnBeastSeismicWave(pos, radius = 6.4, accentHex = 0xf59e0b) {
    const up = new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, up, 0xfffbeb, 0.5, radius * 1.15, 0.40, 0.92);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 0.18, 0)), up, accentHex, 0.35, radius * 1.0, 0.48, 0.78);
    this.spawnShockRing(pos.clone().add(new THREE.Vector3(0, 0.42, 0)), up, 0xb45309, 0.25, radius * 0.82, 0.52, 0.62);
    this.spawnSparks(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 0xfef08a, 18, 16, 0.16, 14);
    this.spawnSparks(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 0x78350f, 16, 13, 0.22, 18);
  }

  spawnBlastAfterglow(pos, radius = 52.0, accentHex = null) {
    const group = new THREE.Group();
    group.position.copy(pos);
    const mats = [];
    const geos = [];

    // 爆心に漂う淡い赤熱の余韻グロー球
    const coreGeo = new THREE.IcosahedronGeometry(Math.min(7.5, radius * 0.15), 1);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xff3b1f,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    group.add(coreMesh);
    mats.push(coreMat);
    geos.push(coreGeo);

    // 地面／水面付近に赤黒くくすぶる熱輪リング
    const ringR = Math.min(18.0, radius * 0.34);
    const ringGeo = new THREE.RingGeometry(ringR * 0.35, ringR, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xb91c1c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI * 0.5;
    ringMesh.position.y = Math.max(-pos.y + 0.35, -1.8);
    group.add(ringMesh);
    mats.push(ringMat);
    geos.push(ringGeo);

    // 術者カラーの極薄アクセント残光リング
    let accMat = null;
    if (accentHex !== null && accentHex !== undefined) {
      const accGeo = new THREE.RingGeometry(ringR * 0.72, ringR * 1.05, 32);
      accMat = new THREE.MeshBasicMaterial({
        color: accentHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const accMesh = new THREE.Mesh(accGeo, accMat);
      accMesh.rotation.x = -Math.PI * 0.5;
      accMesh.position.y = ringMesh.position.y + 0.04;
      group.add(accMesh);
      mats.push(accMat);
      geos.push(accGeo);
    }

    this.scene.add(group);
    const maxLife = 4.6;
    this.blastAfterglows.push({
      group,
      pos: pos.clone(),
      coreMesh,
      ringMesh,
      coreMat,
      ringMat,
      accMat,
      mats,
      geos,
      radius,
      accentHex,
      life: maxLife,
      maxLife,
      emberTimer: 0.05,
    });
  }

  /**
   * 提案A：鍾乳石・天井岩盤・空中足場が水面へ落下粉砕した際の「高さ7〜9m級 大水柱スプラッシュ」演出
   */
  spawnWaterSplashColumn(pos, scale = 1.0) {
    const up = new THREE.Vector3(0, 1, 0);
    const sc = THREE.MathUtils.clamp(scale, 0.7, 1.8);
    const waterPos = new THREE.Vector3(pos.x, Math.max(0.45, pos.y + 0.15), pos.z);

    // 水面に広がる2重の白波＆シアン波紋リング
    this.spawnShockRing(waterPos, up, 0xf0fbff, 0.75 * sc, 7.8 * sc, 0.48);
    this.spawnShockRing(waterPos.clone().add(new THREE.Vector3(0, 0.08, 0)), up, 0x38bdf8, 0.50 * sc, 10.2 * sc, 0.62);

    // 高さ7〜9mへ勢いよく噴き上がる白い水柱＆飛沫ボクセル群（共有ジオメトリ＆キャッシュマテリアル・particles上限厳守）
    if (this.particles.length >= this.maxParticles) return;
    const columnCount = this.quality === 'low' ? 10 : (this.quality === 'medium' ? 16 : 24);
    for (let i = 0; i < columnCount; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const isCrown = i >= columnCount * 0.55;
      const ang = (i / columnCount) * Math.PI * 2 + Math.random() * 0.6;
      const rad = isCrown ? (0.8 + Math.random() * 1.9) * sc : Math.random() * 0.85 * sc;
      const p = waterPos.clone().add(new THREE.Vector3(Math.cos(ang) * rad, Math.random() * 0.6, Math.sin(ang) * rad));
      const spdOut = isCrown ? (4.5 + Math.random() * 5.8) * sc : (0.8 + Math.random() * 2.2) * sc;
      const spdUp = isCrown ? (8.5 + Math.random() * 6.5) * sc : (15.5 + Math.random() * 7.5) * sc;
      const sz = isCrown ? (0.24 + Math.random() * 0.24) * sc : (0.34 + Math.random() * 0.36) * sc;
      const scaleYRatio = isCrown ? 1.2 : 2.1;

      const m = new THREE.Mesh(this._sharedBoxGeo, this._sharedWaterMats[i % this._sharedWaterMats.length]);
      m.position.copy(p);
      m.scale.set(sz, sz * scaleYRatio, sz);
      this.scene.add(m);
      const maxLife = 0.58 + Math.random() * 0.32;
      this.particles.push({
        mesh: m,
        mat: null,
        sharedMat: true,
        vel: new THREE.Vector3(Math.cos(ang) * spdOut, spdUp, Math.sin(ang) * spdOut),
        life: maxLife,
        maxLife,
        gravity: 26.0,
        baseScale: sz,
        scaleYRatio,
      });
    }
  }

  /**
   * 提案A：炎RMBフルチャージ到達時の「蹴り足白黄フラッシュ＆5色ボクセル閃光」
   */
  spawnFireFullChargeFlash(pos, forwardDir) {
    const dir = (forwardDir && forwardDir.lengthSq() > 0.01) ? forwardDir.clone().normalize() : new THREE.Vector3(0, 1, 0);
    this.spawnShockRing(pos, dir, 0xfffbeb, 0.18, 2.35, 0.22);
    this.spawnShockRing(pos, new THREE.Vector3(0, 1, 0), 0xfb923c, 0.24, 2.85, 0.26);
    this.spawnSparks(pos, 0xfffbeb, 8, 9.5, 0.10, -1.2);
    this.spawnSparks(pos, 0xfb923c, 8, 10.5, 0.12, -1.5);
    this.spawnSparks(pos, 0xef4444, 6, 8.5, 0.13, -1.8);
  }

  spawnFireVoxelTrail(pos, count = 3) {
    const firePalette = [0xfffbeb, 0xfb923c, 0xef4444, 0x991b1b, 0x1a0d0a];
    const n = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < n; i++) {
      const col = firePalette[Math.floor(Math.random() * firePalette.length)];
      const sz = col === 0x1a0d0a ? 0.19 : (col === 0xfffbeb ? 0.10 : 0.14);
      this.spawnSparks(pos, col, 1, 4.2, sz, -2.6);
    }
  }

  spawnParryBurst(pos, normal) {
    this.spawnMagicCircleBurst(pos, normal, 0xfef08a, 1.4, 0.38);
    this.spawnShockRing(pos, normal, 0xf59e0b, 0.25, 3.0, 0.25);
    this.spawnSparks(pos, 0xfef08a, 24, 14, 0.13, 10);
    this.spawnSparks(pos, 0x38bdf8, 10, 11, 0.1, 10);
  }

  update(dt, physics = null, fighters = [], sound = null, callbacks = null) {
    // 1. 剛体崩落チャンク（底面5点接地＋崖外への滑り落ち＋自然な横倒し＋支え喪失時の再落下）
    for (let i = this.fallingChunks.length - 1; i >= 0; i--) {
      const ch = this.fallingChunks[i];

      if (ch.settled) {
        // 被弾シェイク
        if (ch.shakeTimer > 0) {
          ch.shakeTimer = Math.max(0, ch.shakeTimer - dt);
          const mag = ch.shakeTimer * 0.7;
          ch.mesh.position.set(
            ch.basePos.x + (Math.random() - 0.5) * mag,
            ch.basePos.y + (Math.random() - 0.5) * mag,
            ch.basePos.z + (Math.random() - 0.5) * mag
          );
          if (ch.shakeTimer === 0) ch.mesh.position.copy(ch.basePos);
        }

        // 0.25秒ごとに足元の支えを再検証し、下の床やブロックが消えていたら即再落下させる（浮きゼロ保証）
        ch.supportCheckTimer -= dt;
        if (ch.supportCheckTimer <= 0 && physics) {
          ch.supportCheckTimer = 0.25;
          const sup = this._sampleChunkSupport(ch, physics);
          if (sup.maxFloor < sup.minY - 0.35 || (!sup.centerSupported && sup.supportedCount < 3)) {
            this._wakeSingleChunk(ch, physics);
          }
        }
        continue;
      }

      ch.age += dt;
      ch.vel.y -= 28.0 * dt;
      ch.mesh.position.addScaledVector(ch.vel, dt);
      ch.mesh.rotation.x += ch.rotVel.x * dt;
      ch.mesh.rotation.y += ch.rotVel.y * dt;
      ch.mesh.rotation.z += ch.rotVel.z * dt;

      // 谷底の奥へ落ちた塊はクリーンアップ
      if (ch.mesh.position.y < -26.0) {
        this.scene.remove(ch.mesh);
        if (ch.ownGeometry && ch.mesh.geometry) ch.mesh.geometry.dispose();
        if (ch.mat) ch.mat.dispose();
        this.fallingChunks.splice(i, 1);
        continue;
      }

      // 落下中の落石直撃判定（炎E飛行中＆終了直後0.35秒は自分の貫通瓦礫で自傷しないよう完全免除）
      const speedSq = ch.vel.lengthSq();
      if (speedSq > 20.0 && fighters && fighters.length > 0) {
        for (let fIdx = 0; fIdx < fighters.length; fIdx++) {
          const f = fighters[fIdx];
          if (f.hp <= 0 || ch.hitFighters.has(f)) continue;
          if (f.isFireFlying || (f.fireFlightDebrisImmuneTimer || 0) > 0) {
            ch.hitFighters.add(f);
            continue;
          }
          const dist = ch.mesh.position.distanceTo(f.getCenterPosition());
          if (dist <= ch.crushRadius) {
            ch.hitFighters.add(f);
            const kbDir = new THREE.Vector3(
              f.position.x - ch.mesh.position.x,
              0.25,
              f.position.z - ch.mesh.position.z
            );
            if (kbDir.lengthSq() < 0.01) kbDir.set(1, 0.25, 0);
            kbDir.normalize().multiplyScalar(CONFIG.COLLAPSE_CRUSH_KNOCKBACK);

            const dmg = typeof ch.crushDamage === 'number'
              ? ch.crushDamage
              : (ch.isStructure ? CONFIG.COLLAPSE_CRUSH_DAMAGE : Math.round(CONFIG.COLLAPSE_CRUSH_DAMAGE * 0.65));

            f.receiveMagicDamage(
              ch.attacker || null,
              dmg,
              kbDir,
              f.getCenterPosition(),
              this,
              sound,
              callbacks || {},
              true,
              { isEnvironmental: true }
            );
            if (callbacks && callbacks.onCrushHit) {
              callbacks.onCrushHit(f, ch.attacker, dmg);
            }
          }
        }
      }

      // 底面5点サンプリングによる接地・転倒・崖滑り判定
      const sup = this._sampleChunkSupport(ch, physics);

      if (sup.maxFloor > -24.0 && sup.minY <= sup.maxFloor) {
        // 崖の縁からはみ出して支えが不足している場合は静止させず、支えのない崖側へ傾けて滑り落とす！
        if (!sup.centerSupported && sup.supportedCount < 3) {
          const slipX = sup.unsupportedDirX;
          const slipZ = sup.unsupportedDirZ;
          const slipLen = Math.hypot(slipX, slipZ);
          if (slipLen > 0.01) {
            const nx = slipX / slipLen;
            const nz = slipZ / slipLen;
            ch.vel.x += nx * 16.0 * dt;
            ch.vel.z += nz * 16.0 * dt;
            ch.rotVel.x += nz * 5.0 * dt;
            ch.rotVel.z -= nx * 5.0 * dt;
          }
          // 縁で少しだけ跳ねつつそのまま谷へ落ちる
          if (ch.vel.y < -1.0) ch.vel.y *= 0.72;
          continue;
        }

        // 有効な床に接地：底面を床高さへ密着させる
        ch.mesh.position.y = sup.maxFloor + sup.bottomOffset;
        const impactVel = Math.abs(ch.vel.y);
        const hitWaterFloor = sup.maxFloor <= 0.65 && sup.maxFloor >= -0.6;

        // 鍾乳石・天井岩盤・空中浮遊足場・橋スパン：着地した瞬間に砕け散る！
        // 橋スパン（shatterToRubble）は大きさ1.3〜2.4m級の立体瓦礫ブロック群へ分裂してマップ上に残存！
        if (ch.shatterOnImpact) {
          const impactPos = new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.35, ch.mesh.position.z);
          const volScale = THREE.MathUtils.clamp(Math.cbrt(ch.size.x * ch.size.y * ch.size.z) * 0.24, 0.85, 1.65);
          const spawnRubbleAfter = Boolean(ch.shatterToRubble);
          const rubbleN = ch.rubbleCount || 7;
          const rubbleSizeVec = ch.size.clone();
          const rubbleRotY = ch.rotationY || 0;
          const rubbleColor = ch.debrisColor;
          const rubbleAttacker = ch.attacker;
          const rubbleSeed = ch.seed;
          const rubblePrefix = `${ch.chunkId}_rbl`;

          // 細かい岩破片を周囲へ豪快に飛散＆蒼晶スパーク
          this.spawnPersistentDebris(
            impactPos,
            ch.size.clone().multiplyScalar(0.55),
            ch.debrisColor,
            new THREE.Vector3(0, 1, 0),
            spawnRubbleAfter ? 20 : 16
          );
          this.spawnShockRing(impactPos, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.6, 5.4 * volScale, 0.38);
          this.spawnSparks(impactPos, ch.debrisColor, 16, 11.5, 0.18, 14);
          this.spawnSparks(impactPos, 0x67e8f9, 10, 10.5, 0.13, 12);

          if (hitWaterFloor) {
            this.spawnWaterSplashColumn(impactPos, volScale);
          }

          let playerDist = 24;
          if (fighters && fighters.length > 0) {
            const localPlayer = fighters.find((ft) => ft.isLocalPlayer);
            if (localPlayer) playerDist = localPlayer.position.distanceTo(impactPos);
          }
          const proximity = THREE.MathUtils.clamp(1.0 - playerDist / 72.0, 0.16, 1.0);
          if (sound) {
            sound.playHeavyImpact(proximity * 0.95);
            sound.playWallShatter();
          }
          if (callbacks && callbacks.onGroundThud) {
            callbacks.onGroundThud(proximity * 0.28);
          }

          if (ch.collider && physics) {
            physics.removeBox(ch.collider);
            ch.collider = null;
          }
          this.scene.remove(ch.mesh);
          if (ch.ownGeometry && ch.mesh.geometry) ch.mesh.geometry.dispose();
          if (ch.mat) ch.mat.dispose();
          this.fallingChunks.splice(i, 1);

          // 橋スパン崩落時：大きさ1.3〜2.4m級の立体瓦礫ブロック（6〜8個）をマップ上へ残し、乗れる遮蔽・足場にする！
          if (spawnRubbleAfter) {
            const adjCount = this.quality === 'low' ? Math.max(4, Math.round(rubbleN * 0.55)) : rubbleN;
            this.spawnWallChunks(
              impactPos.clone().add(new THREE.Vector3(0, 1.1, 0)),
              new THREE.Vector3(Math.min(20.0, rubbleSizeVec.x * 0.85), Math.min(3.5, rubbleSizeVec.y), Math.min(10.0, rubbleSizeVec.z * 0.85)),
              new THREE.Vector3(0, 1, 0),
              adjCount,
              {
                debrisColor: rubbleColor,
                hp: CONFIG.WALL_CHUNK_HP + 30,
                canSplitFurther: true,
                minScale: 1.32,
                maxScale: 2.38,
                velScale: 0.62,
                rotationY: rubbleRotY,
                attacker: rubbleAttacker,
                chunkIdPrefix: rubblePrefix,
                seed: ((rubbleSeed + 97) >>> 0),
              },
              physics
            );
          }
          continue;
        }

        // 通常の破壊構造物・大きめ橋破片も水面へ初回着地時は爽快な水柱スプラッシュを上げる
        if (ch.bounces === 0 && hitWaterFloor) {
          if (impactVel > 5.0 && ch.isStructure) {
            this.spawnWaterSplashColumn(new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.2, ch.mesh.position.z), 0.95);
          } else if (impactVel > 6.5 && !ch.isStructure && ch.size && ch.size.x >= 0.98) {
            this.spawnWaterSplashColumn(new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.2, ch.mesh.position.z), 0.58);
          }
        }

        // 初回着地インパクト演出
        if (ch.bounces === 0 && impactVel > 4.0) {
          const dustRadius = ch.isStructure ? 4.4 : 2.5;
          this.spawnShockRing(
            new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.12, ch.mesh.position.z),
            new THREE.Vector3(0, 1, 0),
            0x94a3b8,
            0.5,
            dustRadius,
            0.34
          );
          this.spawnSparks(
            new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.2, ch.mesh.position.z),
            0x64748b,
            ch.isStructure ? 12 : 6,
            7,
            0.16,
            10
          );

          let playerDist = 20;
          if (fighters && fighters.length > 0) {
            const localPlayer = fighters.find((ft) => ft.isLocalPlayer);
            if (localPlayer) playerDist = localPlayer.position.distanceTo(ch.mesh.position);
          }
          const proximity = THREE.MathUtils.clamp(1.0 - playerDist / 48.0, 0.12, 1.0);
          if (sound) sound.playHeavyImpact(proximity * (0.55 + ch.heavyWeight * 0.45));
          if (callbacks && callbacks.onGroundThud) {
            callbacks.onGroundThud(proximity * (0.14 + ch.heavyWeight * 0.22));
          }
        }

        // 縦長の柱・壁が直立や中途半端な斜めのまま止まりそうな場合、重力トルクで自然に横倒し（寝た姿勢）へ倒す！
        let stillToppling = false;
        if (ch.isTall && ch.toppleTimer < 1.35) {
          this._tmpVecA.set(0, 1, 0).applyQuaternion(ch.mesh.quaternion);
          const uprightness = Math.abs(this._tmpVecA.y); // 1.0 = 直立, 0.0 = 完全横倒し
          if (uprightness > 0.22) {
            stillToppling = true;
            ch.toppleTimer += dt;
            // 既に傾いている水平方向へさらに倒れ込む（真上なら fallDir へ倒す）
            let dirX = this._tmpVecA.x;
            let dirZ = this._tmpVecA.z;
            if (Math.hypot(dirX, dirZ) < 0.08) {
              dirX = ch.fallDir.x;
              dirZ = ch.fallDir.z;
            }
            this._tmpVecB.set(dirX, 0, dirZ).normalize();
            // 倒れる回転軸 = up × dir
            const axX = -this._tmpVecB.z;
            const axZ = this._tmpVecB.x;
            const sign = this._tmpVecA.y >= 0 ? 1 : -1;
            const angularStep = (2.6 + (1.0 - uprightness) * 3.8) * dt * sign;
            this._tmpQuat.setFromAxisAngle(this._tmpVecB.set(axX, 0, axZ).normalize(), angularStep);
            ch.mesh.quaternion.premultiply(this._tmpQuat);
            ch.mesh.rotation.setFromQuaternion(ch.mesh.quaternion);

            // 横倒しに伴う接地高さの再密着（バタンと倒れていく）
            ch.mesh.updateMatrixWorld(true);
            this._tmpBox.setFromObject(ch.mesh);
            ch.mesh.position.y = sup.maxFloor + (ch.mesh.position.y - this._tmpBox.min.y);
            ch.vel.y = 0;
            ch.vel.x *= Math.max(0, 1 - 5.0 * dt);
            ch.vel.z *= Math.max(0, 1 - 5.0 * dt);
            ch.rotVel.multiplyScalar(0.82);

            // 完全に横倒しになった瞬間にドンッと二度目の着地音＆土煙！
            this._tmpVecA.set(0, 1, 0).applyQuaternion(ch.mesh.quaternion);
            if (Math.abs(this._tmpVecA.y) <= 0.24) {
              this.spawnShockRing(
                new THREE.Vector3(ch.mesh.position.x, sup.maxFloor + 0.1, ch.mesh.position.z),
                new THREE.Vector3(0, 1, 0),
                0x94a3b8,
                0.4,
                3.6,
                0.28
              );
              if (sound) sound.playHeavyImpact(0.42);
            }
            continue;
          }
        }

        if (!stillToppling && impactVel > 3.5 && ch.bounces < 2) {
          ch.vel.y = impactVel * 0.22;
          ch.vel.x *= 0.52;
          ch.vel.z *= 0.52;
          ch.rotVel.multiplyScalar(0.5);
          ch.bounces += 1;
        } else if (!stillToppling) {
          // 静止確定：最終的な底面を床へピタッと密着させてからコライダーを登録（浮きゼロ）
          ch.vel.set(0, 0, 0);
          ch.rotVel.set(0, 0, 0);
          ch.settled = true;
          ch.supportCheckTimer = 0.25;

          ch.mesh.updateMatrixWorld(true);
          this._tmpBox.setFromObject(ch.mesh);
          const finalOffset = ch.mesh.position.y - this._tmpBox.min.y;
          ch.mesh.position.y = sup.maxFloor + finalOffset - 0.02;
          ch.basePos.copy(ch.mesh.position);

          ch.mesh.updateMatrixWorld(true);
          this._tmpBox.setFromObject(ch.mesh);

          if (physics) {
            const bxSize = this._tmpBox.max.x - this._tmpBox.min.x;
            const bzSize = this._tmpBox.max.z - this._tmpBox.min.z;
            const padX = Math.min(0.18, bxSize * 0.08);
            const padZ = Math.min(0.18, bzSize * 0.08);
            ch.collider = physics.addBoxFromBounds(
              this._tmpBox.min.x + padX,
              this._tmpBox.max.x - padX,
              this._tmpBox.min.y,
              this._tmpBox.max.y,
              this._tmpBox.min.z + padZ,
              this._tmpBox.max.z - padZ,
              false,
              ch
            );
            physics.pushFightersOutOfBox(ch.collider, fighters);
          }
        }
      }
    }

    // 2. 通常＆炎オーラパーティクル
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const ratio = Math.max(0.001, p.life / p.maxLife);
      if (p.isWindWisp) {
        // 風切り粒子は回転せず進行方向へ引き伸ばされながら透明へ溶け消える
        const stretch = 1.0 + (1.0 - ratio) * 0.65;
        const wNow = Math.max(0.01, p.baseWidth * (0.45 + ratio * 0.55));
        p.mesh.scale.set(wNow, wNow, p.baseLength * stretch);
        if (p.mat) p.mat.opacity = Math.pow(ratio, 1.35) * (p.baseOpacity || 0.88);
      } else if (p.isLibraryPage) {
        // ページ紙吹雪：空気抵抗で減速しつつ左右にひらひら揺れながら舞い降りる
        const drag = Math.max(0, 1 - 2.6 * dt);
        p.vel.x *= drag;
        p.vel.z *= drag;
        if (p.vel.y < -2.6) p.vel.y = THREE.MathUtils.lerp(p.vel.y, -2.6, Math.min(1, 6 * dt));
        p.swayPhase += dt * p.swayFreq;
        p.mesh.position.x += Math.cos(p.swayPhase) * p.swayAmp * dt;
        p.mesh.position.z += Math.sin(p.swayPhase * 0.85) * p.swayAmp * dt;
        p.mesh.rotation.x += Math.sin(p.swayPhase) * 4.8 * dt;
        p.mesh.rotation.y += 2.6 * dt;
        p.mesh.rotation.z += Math.cos(p.swayPhase) * 4.2 * dt;
        const pageSc = ratio < 0.28 ? (ratio / 0.28) : 1.0;
        p.mesh.scale.setScalar(Math.max(0.01, (p.baseScale || 1.0) * pageSc));
      } else if (p.isSprite) {
        const sc = Math.max(0.01, (p.baseScale || 0.25) * (p.sharedMat ? ratio * 1.15 : (0.4 + ratio * 0.85)));
        p.mesh.scale.setScalar(sc);
        if (p.mat && !p.sharedMat) {
          p.mat.rotation += dt * 2.8;
          p.mat.opacity = ratio * (p.baseOpacity || 0.9);
        }
      } else {
        p.mesh.rotation.x += dt * 8;
        p.mesh.rotation.y += dt * 6;
        const sc = Math.max(0.005, ratio * (p.baseScale || 1.0));
        if (p.scaleYRatio) {
          p.mesh.scale.set(sc, sc * p.scaleYRatio, sc);
        } else {
          p.mesh.scale.setScalar(sc);
        }
        if (p.mat && !p.sharedMat) p.mat.opacity = ratio * 0.85;
      }
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        if (p.mat && !p.sharedMat) p.mat.dispose();
        this.particles.splice(i, 1);
      }
    }

    // 3. 永続小石瓦礫（InstancedMesh）
    // 1フレームあたり24個ずつ静止済み小石の足元を軽量再検査し、下が空洞なら自動起床させる安全網
    if (physics) {
      const checkBudget = 24;
      for (let c = 0; c < checkBudget; c++) {
        const idx = this._debrisSupportCursor;
        this._debrisSupportCursor = (this._debrisSupportCursor + 1) % MAX_PERSISTENT_DEBRIS;
        const s = this.debrisSlots[idx];
        if (!s.active || !s.sleeping) continue;
        const floorY = physics.getSurfaceHeightUnder(s.pos.x, s.pos.y, s.pos.z);
        if (floorY < s.pos.y - s.halfH - 0.28) {
          s.sleeping = false;
          s.bounces = 0;
          s.vel.set((Math.random() - 0.5) * 0.8, -0.9, (Math.random() - 0.5) * 0.8);
          s.rotVel.set((Math.random() - 0.5) * 4.0, (Math.random() - 0.5) * 4.0, (Math.random() - 0.5) * 4.0);
        }
      }
    }

    let debrisDirty = false;
    for (let i = 0; i < MAX_PERSISTENT_DEBRIS; i++) {
      const s = this.debrisSlots[i];
      if (!s.active || s.sleeping) continue;

      s.vel.y -= 30.0 * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.rot.x += s.rotVel.x * dt;
      s.rot.y += s.rotVel.y * dt;
      s.rot.z += s.rotVel.z * dt;

      const floorY = physics ? physics.getSurfaceHeightUnder(s.pos.x, s.pos.y, s.pos.z) : -28;
      if (s.pos.y < -26.0) {
        s.sleeping = true;
        s.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0.0001, 0.0001, 0.0001);
        this._dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
        debrisDirty = true;
        continue;
      }

      const minY = floorY + s.halfH;
      if (floorY > -24.0 && s.pos.y <= minY) {
        s.pos.y = minY;
        if (Math.abs(s.vel.y) > 2.4 && s.bounces < 3) {
          s.vel.y = Math.abs(s.vel.y) * 0.34;
          s.vel.x *= 0.65;
          s.vel.z *= 0.65;
          s.rotVel.multiplyScalar(0.6);
          s.bounces += 1;
        } else {
          s.vel.set(0, 0, 0);
          s.rotVel.set(0, 0, 0);
          s.sleeping = true;
        }
      }

      this._dummy.position.copy(s.pos);
      this._dummy.rotation.copy(s.rot);
      this._dummy.scale.copy(s.scale);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
      debrisDirty = true;
    }
    if (debrisDirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. 衝撃波リング・レーザー・魔法陣・相殺球
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - Math.max(0, r.life / r.maxLife);
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.startRadius + (r.endRadius - r.startRadius) * ease);
      r.mat.opacity = (1 - t) * (r.baseOpacity ?? 0.9);
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.life -= dt;
      const ratio = Math.max(0, l.life / l.maxLife);
      const widthScale = Math.pow(ratio, 0.55);
      l.group.scale.set(widthScale, widthScale, 1);
      l.coreMat.opacity = ratio;
      l.auraMat.opacity = ratio * 0.72;
      if (l.life <= 0) {
        this.scene.remove(l.group);
        this.lasers.splice(i, 1);
      }
    }

    for (let i = this.magicBursts.length - 1; i >= 0; i--) {
      const m = this.magicBursts[i];
      m.life -= dt;
      const t = 1 - Math.max(0, m.life / m.maxLife);
      const ease = 1 - Math.pow(1 - t, 3);
      m.group.scale.setScalar(0.35 + ease * 1.1);
      m.group.rotation.z += dt * 4.2;
      m.mat.opacity = (1 - t) * 0.92;
      if (m.life <= 0) {
        this.scene.remove(m.group);
        this.magicBursts.splice(i, 1);
      }
    }

    for (let i = this.clashSpheres.length - 1; i >= 0; i--) {
      const c = this.clashSpheres[i];
      c.life -= dt;
      const t = 1 - Math.max(0, c.life / c.maxLife);
      const pulse = c.baseScale
        ? c.baseScale * (0.32 + Math.sin(t * Math.PI * 0.85) * 0.92)
        : (1.0 + Math.sin(t * Math.PI) * 1.4);
      c.group.scale.setScalar(pulse);
      c.group.rotation.y += dt * 8;
      c.group.rotation.x += dt * 5;
      if (c.coreMat) c.coreMat.opacity = 1 - t;
      if (c.outerMat) c.outerMat.opacity = (1 - t) * 0.75;
      if (c.ringMat) c.ringMat.opacity = (1 - t) * 0.85;
      if (c.life <= 0) {
        this.scene.remove(c.group);
        if (c.geos) c.geos.forEach((g) => g.dispose());
        if (c.mats) c.mats.forEach((m) => m.dispose());
        this.clashSpheres.splice(i, 1);
      }
    }


    // 4-B. 爆裂属性：芸術的5層アート爆発（色彩遷移3重ドーム＋爆心紅蓮魔法陣＋スターバースト光条＋Q火柱＆上空ドーム）
    for (let i = this.blastArts.length - 1; i >= 0; i--) {
      const a = this.blastArts[i];
      a.life -= dt;
      const t = THREE.MathUtils.clamp(1 - a.life / Math.max(0.01, a.maxLife), 0, 1);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const fastOut = 1 - Math.pow(1 - t, 4);

      // 3重熱膨張ドーム：時間経過で白金→黄金→灼熱橙→深紅へ色彩遷移
      const rCore = a.radius * (a.isUlt ? 0.56 : 0.50) * (0.25 + fastOut * 0.85);
      const rMid  = a.radius * (a.isUlt ? 0.80 : 0.74) * (0.20 + easeOut * 0.92);
      const rOut  = a.radius * (a.isUlt ? 1.00 : 0.92) * (0.15 + easeOut * 0.98);
      a.coreDome.scale.setScalar(rCore);
      a.midDome.scale.setScalar(rMid);
      a.outerDome.scale.setScalar(rOut);
      a.coreDome.rotation.y += dt * 4.0;
      a.midDome.rotation.y -= dt * 3.2;
      a.outerDome.rotation.x += dt * 2.2;

      a.coreMat.color.setHex(t < 0.22 ? 0xffffff : (t < 0.52 ? 0xfef08a : 0xf97316));
      a.midMat.color.setHex(t < 0.30 ? 0xfef08a : (t < 0.65 ? 0xff4500 : 0x991b1b));
      a.outerMat.color.setHex(t < 0.45 ? 0xef4444 : 0x7f1d1d);

      a.coreMat.opacity = Math.pow(Math.max(0, 1 - t * 1.25), 1.4) * 0.95;
      a.midMat.opacity  = Math.pow(Math.max(0, 1 - t), 1.35) * 0.74;
      a.outerMat.opacity = Math.pow(Math.max(0, 1 - t), 1.15) * 0.52;

      // 爆心地に花開く紅蓮魔法陣の展開・回転・昇華
      for (let m = 0; m < a.magicCircles.length; m++) {
        const mc = a.magicCircles[m];
        mc.group.scale.setScalar(0.18 + fastOut * mc.maxScale);
        mc.group.rotation.z += dt * mc.spin * (1 - t * 0.5);
        mc.mat.opacity = Math.pow(Math.max(0, 1 - t), 1.25) * (mc.baseOpacity ?? 0.92);
      }

      // 放射線状スターバースト光条の一閃
      const rayScale = a.radius * (a.isUlt ? 0.62 : 0.66) * (0.15 + fastOut * 1.08);
      a.raysGroup.scale.setScalar(rayScale);
      a.raysGroup.rotation.y += dt * 1.4;
      a.rayMat.color.setHex(t < 0.25 ? 0xffffff : (t < 0.55 ? 0xfef08a : 0xf97316));
      a.rayMat.opacity = Math.pow(Math.max(0, 1 - t * 1.35), 1.3) * 0.92;

      // Q極大爆裂専用：天へ突き抜ける灼熱火柱＆上空キノコ雲ドーム
      if (a.isUlt && a.pillar && a.crownDome) {
        const pH = a.radius * 1.05 * Math.min(1, fastOut * 1.25);
        const pR = a.radius * 0.26 * (0.45 + easeOut * 0.72) * (1 - t * 0.35);
        a.pillar.scale.set(Math.max(0.1, pR), Math.max(0.1, pH), Math.max(0.1, pR));
        a.pillar.rotation.y += dt * 3.5;
        a.pillarMat.color.setHex(t < 0.35 ? 0xfef08a : 0xf97316);
        a.pillarMat.opacity = Math.pow(Math.max(0, 1 - t), 1.2) * 0.72;

        const cR = a.radius * 0.64 * (0.18 + easeOut * 0.98);
        a.crownDome.position.y = a.radius * (0.46 + easeOut * 0.36);
        a.crownDome.scale.set(cR * 1.22, cR * 0.68, cR * 1.22);
        a.crownDome.rotation.y -= dt * 1.8;
        a.crownMat.color.setHex(t < 0.32 ? 0xfb923c : (t < 0.68 ? 0xef4444 : 0x7f1d1d));
        a.crownMat.opacity = Math.pow(Math.max(0, 1 - t), 1.15) * 0.68;
      }

      if (a.life <= 0) {
        this.scene.remove(a.group);
        a.mats.forEach((m) => m.dispose());
        this.blastArts.splice(i, 1);
      }
    }


    // 4-C. 提案A：爆裂Q後の爆心地焦げ残光＆漂う赤熱残り火パーティクル
    for (let i = this.blastAfterglows.length - 1; i >= 0; i--) {
      const g = this.blastAfterglows[i];
      g.life -= dt;
      const frac = THREE.MathUtils.clamp(g.life / g.maxLife, 0, 1);
      const pulse = 0.88 + Math.sin(g.life * 6.5) * 0.12;
      g.coreMesh.rotation.y += dt * 0.9;
      g.coreMesh.scale.setScalar(pulse * (0.75 + frac * 0.35));
      g.coreMat.opacity = frac * frac * 0.28 * pulse;
      g.ringMesh.rotation.z += dt * 0.35;
      g.ringMat.opacity = frac * 0.34 * pulse;
      if (g.accMat) g.accMat.opacity = frac * 0.16 * pulse;

      // 爆心地周辺からゆっくり立ち昇る赤熱・黄金・薄い自色の残り火
      g.emberTimer -= dt;
      if (g.emberTimer <= 0 && frac > 0.12 && this.particles.length < this.maxParticles) {
        g.emberTimer = this.quality === 'low' ? 0.16 : 0.075;
        const nEmbers = this.quality === 'low' ? 1 : 2;
        const spreadR = Math.min(22.0, g.radius * 0.42);
        for (let k = 0; k < nEmbers; k++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * spreadR;
          const ePos = new THREE.Vector3(
            g.pos.x + Math.cos(a) * r,
            Math.max(0.4, g.pos.y + (Math.random() - 0.45) * 5.0),
            g.pos.z + Math.sin(a) * r
          );
          const pickRoll = Math.random();
          const eCol = pickRoll < 0.45 ? 0xff4500 : (pickRoll < 0.78 ? 0xfef08a : (g.accentHex || 0xef4444));
          let mat = this._sharedSparkMats.get(eCol);
          if (!mat) {
            mat = new THREE.MeshBasicMaterial({ color: eCol });
            this._sharedSparkMats.set(eCol, mat);
          }
          const m = new THREE.Mesh(this._sharedBoxGeo, mat);
          m.position.copy(ePos);
          const sz = 0.14 + Math.random() * 0.16;
          m.scale.setScalar(sz);
          this.scene.add(m);
          const life = 0.9 + Math.random() * 0.85;
          this.particles.push({
            mesh: m,
            mat: null,
            sharedMat: true,
            vel: new THREE.Vector3((Math.random() - 0.5) * 1.8, 2.2 + Math.random() * 3.0, (Math.random() - 0.5) * 1.8),
            life,
            maxLife: life,
            gravity: -1.4,
            baseScale: sz,
          });
        }
      }

      if (g.life <= 0) {
        this.scene.remove(g.group);
        g.mats.forEach((m) => m.dispose());
        g.geos.forEach((geo) => geo.dispose());
        this.blastAfterglows.splice(i, 1);
      }
    }

    // 提案A：氷刀3D斬撃アークの鋭いスウィープ＆フェード更新
    for (let i = this.iceSlashes.length - 1; i >= 0; i--) {
      const s = this.iceSlashes[i];
      s.life -= dt;
      const t = 1 - Math.max(0, s.life / s.maxLife);
      const easeOut = 1 - Math.pow(1 - t, 3);
      s.pivot.rotation.y += s.sweepDir * dt * (4.6 - t * 2.8);
      const sc = s.scaleMul * (0.86 + easeOut * 0.34);
      s.pivot.scale.setScalar(sc);
      const alphaMul = Math.pow(Math.max(0, 1 - t), 1.25);
      for (let m = 0; m < s.mats.length; m++) {
        const bOp = (s.baseOps && typeof s.baseOps[m] === 'number') ? s.baseOps[m] : 0.85;
        s.mats[m].opacity = bOp * alphaMul;
      }
      if (s.life <= 0) {
        this.scene.remove(s.group);
        s.mats.forEach((m) => m.dispose());
        if (s.geos) s.geos.forEach((g) => g.dispose());
        this.iceSlashes.splice(i, 1);
      }
    }
  }
}
