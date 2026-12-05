import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { mergeOrientedBoxesToGeometry, appendCrackSegments } from '../stages/VoxelSculptor.js';
import { createMagicCircleGroup } from './VFXManager.js';
import { getWindStreakTexture, getWindVortexTexture, getIceCrystalTexture, getIceHamonTexture } from '../core/TextureFactory.js';

// 抽象的で可愛いボクセルアート粒度（1マス = 5.8cm、全高約30マス ≒ 1.74m）
const U = 0.058;

const FACE_DEFS = [
  // +X
  {
    dir: [1, 0, 0],
    shade: 0.94,
    verts: [
      { p: [1, 0, 1], t1: [0, -1, 0], t2: [0, 0, 1] },
      { p: [1, 0, 0], t1: [0, -1, 0], t2: [0, 0, -1] },
      { p: [1, 1, 0], t1: [0, 1, 0],  t2: [0, 0, -1] },
      { p: [1, 1, 1], t1: [0, 1, 0],  t2: [0, 0, 1] },
    ],
  },
  // -X
  {
    dir: [-1, 0, 0],
    shade: 0.87,
    verts: [
      { p: [0, 0, 0], t1: [0, -1, 0], t2: [0, 0, -1] },
      { p: [0, 0, 1], t1: [0, -1, 0], t2: [0, 0, 1] },
      { p: [0, 1, 1], t1: [0, 1, 0],  t2: [0, 0, 1] },
      { p: [0, 1, 0], t1: [0, 1, 0],  t2: [0, 0, -1] },
    ],
  },
  // +Y
  {
    dir: [0, 1, 0],
    shade: 1.05,
    verts: [
      { p: [0, 1, 1], t1: [-1, 0, 0], t2: [0, 0, 1] },
      { p: [1, 1, 1], t1: [1, 0, 0],  t2: [0, 0, 1] },
      { p: [1, 1, 0], t1: [1, 0, 0],  t2: [0, 0, -1] },
      { p: [0, 1, 0], t1: [-1, 0, 0], t2: [0, 0, -1] },
    ],
  },
  // -Y
  {
    dir: [0, -1, 0],
    shade: 0.72,
    verts: [
      { p: [0, 0, 0], t1: [-1, 0, 0], t2: [0, 0, -1] },
      { p: [1, 0, 0], t1: [1, 0, 0],  t2: [0, 0, -1] },
      { p: [1, 0, 1], t1: [1, 0, 0],  t2: [0, 0, 1] },
      { p: [0, 0, 1], t1: [-1, 0, 0], t2: [0, 0, 1] },
    ],
  },
  // +Z
  {
    dir: [0, 0, 1],
    shade: 0.91,
    verts: [
      { p: [0, 0, 1], t1: [-1, 0, 0], t2: [0, -1, 0] },
      { p: [1, 0, 1], t1: [1, 0, 0],  t2: [0, -1, 0] },
      { p: [1, 1, 1], t1: [1, 0, 0],  t2: [0, 1, 0] },
      { p: [0, 1, 1], t1: [-1, 0, 0], t2: [0, 1, 0] },
    ],
  },
  // -Z（キャラ正面）
  {
    dir: [0, 0, -1],
    shade: 0.98,
    verts: [
      { p: [1, 0, 0], t1: [1, 0, 0],  t2: [0, -1, 0] },
      { p: [0, 0, 0], t1: [-1, 0, 0], t2: [0, -1, 0] },
      { p: [0, 1, 0], t1: [-1, 0, 0], t2: [0, 1, 0] },
      { p: [1, 1, 0], t1: [1, 0, 0],  t2: [0, 1, 0] },
    ],
  },
];

// 清潔で柔らかい3D頂点AO（ザラつきを出さずに凹みとフード奥だけ自然に落とす）
const VERTEX_AO_TABLE = [1.0, 0.9, 0.78, 0.65];

/**
 * クリーンな整数3Dグリッド彫刻エンジン（内面カリング＋3D頂点AO）
 * ランダム色ノイズや石目法線マップを使わず、パキッと可愛いボクセルアート面を生成する
 */
class VoxelGridBuilder {
  constructor(unit = U) {
    this.unit = unit;
    /** @type {Map<string, {x:number, y:number, z:number, color:number, bright:number}>} */
    this.voxels = new Map();
  }

  _key(x, y, z) {
    return `${x},${y},${z}`;
  }

  set(x, y, z, color, bright = 1.0) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    this.voxels.set(this._key(ix, iy, iz), { x: ix, y: iy, z: iz, color, bright });
  }

  setSym(x, y, z, color, bright = 1.0) {
    const ix = Math.round(x);
    this.set(ix, y, z, color, bright);
    if (ix !== 0) this.set(-ix, y, z, color, bright);
  }

  clear(x, y, z) {
    this.voxels.delete(this._key(Math.round(x), Math.round(y), Math.round(z)));
  }

  has(x, y, z) {
    return this.voxels.has(this._key(x, y, z));
  }

  fillBox(x0, y0, z0, x1, y1, z1, colorOrFn, bright = 1.0) {
    const isFn = typeof colorOrFn === 'function';
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const col = isFn ? colorOrFn(x, y, z) : colorOrFn;
          if (col !== null && col !== undefined) {
            this.set(x, y, z, col, bright);
          }
        }
      }
    }
  }

  buildGeometry() {
    const positions = [];
    const normals = [];
    const colors = [];
    const indices = [];

    const tmpCol = new THREE.Color();
    const u = this.unit;
    let vCount = 0;

    for (const v of this.voxels.values()) {
      const { x, y, z, color, bright } = v;
      tmpCol.setHex(color);

      for (let f = 0; f < 6; f++) {
        const face = FACE_DEFS[f];
        const nx = face.dir[0];
        const ny = face.dir[1];
        const nz = face.dir[2];

        // 隣接ボクセルに塞がれている内面はスキップ
        if (this.has(x + nx, y + ny, z + nz)) continue;

        const baseVertex = vCount;
        const aoVals = [1, 1, 1, 1];

        for (let k = 0; k < 4; k++) {
          const vd = face.verts[k];
          const fx = x + nx;
          const fy = y + ny;
          const fz = z + nz;
          const s1 = this.has(fx + vd.t1[0], fy + vd.t1[1], fz + vd.t1[2]) ? 1 : 0;
          const s2 = this.has(fx + vd.t2[0], fy + vd.t2[1], fz + vd.t2[2]) ? 1 : 0;
          const c = (s1 && s2)
            ? 1
            : (this.has(fx + vd.t1[0] + vd.t2[0], fy + vd.t1[1] + vd.t2[1], fz + vd.t1[2] + vd.t2[2]) ? 1 : 0);
          const ao = VERTEX_AO_TABLE[s1 + s2 + c];
          aoVals[k] = ao;

          const mul = bright * face.shade * ao;
          positions.push(
            (x + vd.p[0] - 0.5) * u,
            (y + vd.p[1] - 0.5) * u,
            (z + vd.p[2] - 0.5) * u
          );
          normals.push(nx, ny, nz);
          colors.push(
            Math.min(1, tmpCol.r * mul),
            Math.min(1, tmpCol.g * mul),
            Math.min(1, tmpCol.b * mul)
          );
          vCount++;
        }

        if (aoVals[0] + aoVals[2] > aoVals[1] + aoVals[3]) {
          indices.push(baseVertex, baseVertex + 1, baseVertex + 2);
          indices.push(baseVertex, baseVertex + 2, baseVertex + 3);
        } else {
          indices.push(baseVertex + 1, baseVertex + 2, baseVertex + 3);
          indices.push(baseVertex + 1, baseVertex + 3, baseVertex);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  }
}

/**
 * 青魔導士（自分側）と赤魔導士（敵側）のパキッとしたボクセルカラーパレット
 */
export const MAGE_PALETTES = {
  blue: {
    robeHi: 0x5696f5,
    robeMain: 0x3572d6,
    robeMid: 0x285ab5,
    robeDark: 0x1d438a,
    hoodInner: 0x122754,
    trimMain: 0xe8f3ff,
    trimSub: 0x93c5fd,
    innerLight: 0x82bafc,
    innerMain: 0x4f8ce8,
    innerDark: 0x2c59ad,
    belt: 0x5c3c28,
    buckle: 0xf1f5f9,
    tights: 0x4b3123,
    bootLight: 0x734930,
    bootMain: 0x593723,
    bootSole: 0x2e1c12,
    skin: 0xfadac2,
    skinShadow: 0xe6b89a,
    blush: 0xf6a3a9,
    hairHi: 0xfbe28e,
    hairMain: 0xe8be5a,
    hairDark: 0xc49236,
    eyeTop: 0x1d4ed8,
    eyeBot: 0x38bdf8,
    magicCore: 0xe0f2fe,
    magicMid: 0x38bdf8,
    magicDeep: 0x0284c7,
    sparkHex: 0x7dd3fc,
  },
  red: {
    robeHi: 0xd63646,
    robeMain: 0xb32231,
    robeMid: 0x911a26,
    robeDark: 0x6b121c,
    hoodInner: 0x3b0b12,
    trimMain: 0xebb84e,
    trimSub: 0xbd8626,
    innerLight: 0x573a32,
    innerMain: 0x3f2924,
    innerDark: 0x2b1a17,
    belt: 0x4c3022,
    buckle: 0xf5cf64,
    tights: 0x36221e,
    bootLight: 0x613c2a,
    bootMain: 0x492c1e,
    bootSole: 0x24140e,
    skin: 0xfcdecb,
    skinShadow: 0xe7baa0,
    blush: 0xf4a3ad,
    hairHi: 0xf5f8fc,
    hairMain: 0xdce2ed,
    hairDark: 0xb4bfd0,
    eyeTop: 0x5b21b6,
    eyeBot: 0xa78bfa,
    magicCore: 0xfff1f2,
    magicMid: 0xef4444,
    magicDeep: 0x991b1b,
    sparkHex: 0xf87171,
  },
  green: {
    robeHi: 0x34c76b,
    robeMain: 0x1f9d52,
    robeMid: 0x177c40,
    robeDark: 0x115c30,
    hoodInner: 0x0a381d,
    trimMain: 0xdcfce7,
    trimSub: 0x86efac,
    innerLight: 0x65d48a,
    innerMain: 0x37a861,
    innerDark: 0x1f6e3c,
    belt: 0x593a24,
    buckle: 0xe2f8e9,
    tights: 0x3b2c20,
    bootLight: 0x6b472d,
    bootMain: 0x523520,
    bootSole: 0x26180f,
    skin: 0xfbdac2,
    skinShadow: 0xe6b99c,
    blush: 0xf5a3a8,
    hairHi: 0xb8764a,
    hairMain: 0x945935,
    hairDark: 0x6e3f23,
    eyeTop: 0x15803d,
    eyeBot: 0x4ade80,
    magicCore: 0xecfdf5,
    magicMid: 0x22c55e,
    magicDeep: 0x15803d,
    sparkHex: 0x86efac,
  },
  yellow: {
    robeHi: 0xfde047,
    robeMain: 0xeab308,
    robeMid: 0xca8a04,
    robeDark: 0xa16207,
    hoodInner: 0x5c3605,
    trimMain: 0xfefce8,
    trimSub: 0xfef08a,
    innerLight: 0x475569,
    innerMain: 0x334155,
    innerDark: 0x1e293b,
    belt: 0x4a3121,
    buckle: 0xfef9c3,
    tights: 0x272a36,
    bootLight: 0x5e3e28,
    bootMain: 0x472e1d,
    bootSole: 0x21150d,
    skin: 0xfcdcc6,
    skinShadow: 0xe7b99e,
    blush: 0xf6a3a9,
    hairHi: 0x475569,
    hairMain: 0x2b3547,
    hairDark: 0x181f2c,
    eyeTop: 0xb45309,
    eyeBot: 0xfacc15,
    magicCore: 0xfefce8,
    magicMid: 0xfacc15,
    magicDeep: 0xb45309,
    sparkHex: 0xfef08a,
  },
};

export function getThemeColors(theme = 'blue') {
  const pal = MAGE_PALETTES[theme] || MAGE_PALETTES.blue;
  return {
    core: pal.magicCore,
    mid: pal.magicMid,
    deep: pal.magicDeep,
    spark: pal.sparkHex,
  };
}

const _partGeoCache = new Map();
function getCachedVoxelMesh(cacheKey, buildFn, roughness = 0.8, metalness = 0.04) {
  let geo = _partGeoCache.get(cacheKey);
  if (!geo) {
    const gb = buildFn();
    geo = gb.buildGeometry();
    _partGeoCache.set(cacheKey, geo);
  }
  // ノイズ・石目法線マップ無しのクリーンなボクセル質感
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness,
    metalness,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 一人称視点の青魔導士リグ（両手とも「青いローブの袖＋ボクセル手」に統一）
 * - 左手：左クリック（蒼炎通常弾）で前へ押し出し発射＋Qバリア展開
 * - 右手：右クリック（チャージ＆極太レーザー）でスタイリッシュに片手詠唱＆二重魔法陣収束
 */

// 岩属性RMB：案② 角度付きゴツゴツロックガントレット（約26パーツ）＋稲妻状ジグザグ分岐亀裂
function buildJaggedRockGloveGeometries() {
  const stoneBoxes = [
    // 暗めのコア塊（割れ目の奥から立体的な影を見せる）
    { x: 0, y: 0, z: 0.01, w: 0.27, h: 0.25, d: 0.30, color: 0x2c2825, ao: 0.80, rx: 0.06, ry: -0.05, rz: 0.04 },
    // 手甲を覆う斜め多層ロック装甲プレート
    { x: -0.04, y: 0.10, z: -0.04, w: 0.22, h: 0.13, d: 0.24, color: 0x5c554e, ao: 1.04, rx: 0.18, ry: 0.16, rz: -0.14 },
    { x: 0.08, y: 0.09, z: -0.02, w: 0.19, h: 0.14, d: 0.22, color: 0x4c4743, ao: 0.98, rx: 0.12, ry: -0.22, rz: 0.18 },
    { x: 0.01, y: 0.13, z: 0.07, w: 0.24, h: 0.11, d: 0.17, color: 0x675f57, ao: 1.06, rx: -0.24, ry: 0.08, rz: -0.08 },
    // 側面の荒々しい張り出し岩プレート（左右・下）
    { x: -0.14, y: 0.02, z: -0.02, w: 0.14, h: 0.18, d: 0.23, color: 0x3e3a37, ao: 0.90, rx: 0.15, ry: 0.28, rz: 0.24 },
    { x: 0.15, y: 0.01, z: -0.03, w: 0.14, h: 0.19, d: 0.24, color: 0x554f49, ao: 0.94, rx: -0.12, ry: -0.26, rz: -0.22 },
    { x: -0.11, y: -0.08, z: 0.05, w: 0.16, h: 0.13, d: 0.20, color: 0x363230, ao: 0.82, rx: -0.20, ry: 0.22, rz: 0.30 },
    { x: 0.10, y: -0.09, z: 0.04, w: 0.17, h: 0.13, d: 0.21, color: 0x45403c, ao: 0.84, rx: 0.22, ry: -0.18, rz: -0.26 },
    { x: 0.0, y: -0.12, z: -0.05, w: 0.22, h: 0.11, d: 0.22, color: 0x3b3633, ao: 0.78, rx: -0.16, ry: 0.06, rz: 0.10 },
    // 4連の鋭利な角度付き岩ナックル（前傾・大小不揃い）
    { x: -0.11, y: 0.05, z: -0.18, w: 0.09, h: 0.14, d: 0.13, color: 0x675f57, ao: 1.08, rx: 0.30, ry: 0.22, rz: -0.18 },
    { x: -0.03, y: 0.08, z: -0.21, w: 0.10, h: 0.16, d: 0.15, color: 0x5c554e, ao: 1.10, rx: 0.24, ry: 0.06, rz: -0.06 },
    { x: 0.05, y: 0.08, z: -0.21, w: 0.10, h: 0.17, d: 0.15, color: 0x686058, ao: 1.10, rx: 0.26, ry: -0.10, rz: 0.08 },
    { x: 0.12, y: 0.04, z: -0.18, w: 0.09, h: 0.13, d: 0.13, color: 0x524c46, ao: 1.04, rx: 0.34, ry: -0.26, rz: 0.20 },
    // 握り込んだ下部指節岩ブロック
    { x: -0.07, y: -0.07, z: -0.16, w: 0.13, h: 0.11, d: 0.12, color: 0x45403c, ao: 0.86, rx: -0.28, ry: 0.14, rz: 0.12 },
    { x: 0.06, y: -0.07, z: -0.16, w: 0.14, h: 0.11, d: 0.12, color: 0x3e3a37, ao: 0.86, rx: -0.26, ry: -0.16, rz: -0.10 },
    // 親指ガードの張り出し岩塊
    { x: -0.16, y: -0.04, z: -0.11, w: 0.11, h: 0.12, d: 0.16, color: 0x5c554e, ao: 0.96, rx: 0.22, ry: 0.42, rz: -0.28 },
    // 手首を囲うギザギザ岩カフス装甲（6片の斜め岩）
    { x: 0.0, y: 0.12, z: 0.16, w: 0.18, h: 0.10, d: 0.14, color: 0x4c4743, ao: 0.94, rx: -0.35, ry: 0.10, rz: 0.08 },
    { x: -0.14, y: 0.08, z: 0.15, w: 0.12, h: 0.13, d: 0.14, color: 0x3e3a37, ao: 0.88, rx: -0.24, ry: 0.34, rz: 0.36 },
    { x: 0.14, y: 0.07, z: 0.15, w: 0.12, h: 0.14, d: 0.14, color: 0x554f49, ao: 0.90, rx: -0.22, ry: -0.32, rz: -0.34 },
    { x: -0.13, y: -0.08, z: 0.15, w: 0.12, h: 0.12, d: 0.13, color: 0x363230, ao: 0.82, rx: 0.25, ry: 0.28, rz: -0.30 },
    { x: 0.13, y: -0.08, z: 0.15, w: 0.12, h: 0.12, d: 0.13, color: 0x45403c, ao: 0.82, rx: 0.24, ry: -0.30, rz: 0.28 },
    { x: 0.0, y: -0.12, z: 0.16, w: 0.17, h: 0.09, d: 0.13, color: 0x322e2b, ao: 0.78, rx: 0.32, ry: -0.08, rz: -0.06 },
    // 背面の鋭角スパイク岩
    { x: 0.09, y: 0.14, z: 0.01, w: 0.08, h: 0.12, d: 0.11, color: 0x675f57, ao: 1.06, rx: -0.38, ry: -0.25, rz: -0.32 },
    { x: -0.09, y: 0.13, z: 0.03, w: 0.09, h: 0.11, d: 0.10, color: 0x5c554e, ao: 1.04, rx: -0.32, ry: 0.28, rz: 0.28 },
  ];

  const runeBoxes = [];
  // 手首から甲を通ってナックル先端へ走る稲妻状の主亀裂
  appendCrackSegments(runeBoxes, [
    [0.02, 0.14, 0.16],
    [-0.03, 0.16, 0.08],
    [0.04, 0.16, -0.01],
    [-0.02, 0.15, -0.10],
    [0.03, 0.12, -0.21],
  ], 0.024, 0.024, 0xffffff, true);

  // 甲中央から左ナックル＆左側面へY字分岐する亀裂
  appendCrackSegments(runeBoxes, [
    [-0.03, 0.16, 0.08],
    [-0.10, 0.13, 0.01],
    [-0.17, 0.06, -0.06],
    [-0.12, 0.08, -0.18],
  ], 0.020, 0.020, 0xffffff, true);

  // 甲前方から右側面＆右ナックルへ分岐する亀裂
  appendCrackSegments(runeBoxes, [
    [0.04, 0.16, -0.01],
    [0.14, 0.11, -0.05],
    [0.19, 0.03, -0.11],
    [0.13, 0.06, -0.20],
  ], 0.020, 0.020, 0xffffff, true);

  // ナックル正面を斜めに裂く不規則亀裂
  appendCrackSegments(runeBoxes, [
    [-0.11, 0.02, -0.22],
    [-0.04, 0.09, -0.24],
    [0.03, 0.04, -0.24],
    [0.11, 0.08, -0.22],
  ], 0.019, 0.019, 0xffffff, false);

  return {
    stoneGeo: mergeOrientedBoxesToGeometry(stoneBoxes),
    runeGeo: mergeOrientedBoxesToGeometry(runeBoxes),
  };
}

const ROCK_GLOVE_GEOS = buildJaggedRockGloveGeometries();
const ROCK_GLOVE_STONE_GEO = ROCK_GLOVE_GEOS.stoneGeo;
const ROCK_GLOVE_RUNE_GEO = ROCK_GLOVE_GEOS.runeGeo;

function createRockGloveMesh(colorHex) {
  const group = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.06,
  });
  const stone = new THREE.Mesh(ROCK_GLOVE_STONE_GEO, stoneMat);
  const runeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
  });
  const rune = new THREE.Mesh(ROCK_GLOVE_RUNE_GEO, runeMat);
  group.add(stone, rune);
  group.userData.runeMat = runeMat;
  group.visible = false;
  return group;
}


// 森属性（FOREST）専用：大型ボクセル長弓（約28パーツ・独立ピボットでしなる上下リカーブ弓幹・ルーン発光・提案Aフルチャージ閃光）
function buildForestBowGeometries() {
  // 1. 中央グリップ＆アローレスト＆装飾（10パーツ）
  const gripBoxes = [
    // 革巻きの重厚グリップ本体
    { x: 0, y: 0, z: 0, w: 0.068, h: 0.24, d: 0.082, color: 0x4b2e19, ao: 0.92 },
    { x: 0, y: 0.055, z: -0.008, w: 0.078, h: 0.042, d: 0.092, color: 0x351f10, ao: 0.86 },
    { x: 0, y: -0.055, z: -0.008, w: 0.078, h: 0.042, d: 0.092, color: 0x351f10, ao: 0.86 },
    // 前方リカーブ木製ハンドルガード
    { x: 0, y: 0, z: -0.052, w: 0.056, h: 0.28, d: 0.048, color: 0x7c4d2b, ao: 1.0 },
    // 上下リム付け根の彫刻木製カラー
    { x: 0, y: 0.145, z: -0.01, w: 0.074, h: 0.075, d: 0.088, color: 0x6b4223, ao: 0.98, rx: 0.12 },
    { x: 0, y: -0.145, z: -0.01, w: 0.074, h: 0.075, d: 0.088, color: 0x6b4223, ao: 0.94, rx: -0.12 },
    // アローレスト（矢を支える枝突起）
    { x: -0.048, y: 0.03, z: -0.035, w: 0.055, h: 0.028, d: 0.065, color: 0x8f5b34, ao: 1.02, rz: 0.2 },
    // グリップ周りに巻き付く蔦＆葉アクセント
    { x: 0.044, y: 0.09, z: -0.025, w: 0.042, h: 0.085, d: 0.055, color: 0x22c55e, ao: 1.02, ry: -0.35, rz: -0.32 },
    { x: -0.044, y: -0.09, z: -0.015, w: 0.042, h: 0.085, d: 0.055, color: 0x16a34a, ao: 0.96, ry: 0.32, rz: 0.28 },
    { x: 0.036, y: -0.01, z: -0.062, w: 0.045, h: 0.095, d: 0.038, color: 0x4ade80, ao: 1.06, ry: -0.25, rx: 0.2 },
  ];

  // グリップ側面の発光ルーン彫刻
  const gripRuneBoxes = [
    { x: 0.042, y: 0.0, z: -0.018, w: 0.016, h: 0.16, d: 0.024, color: 0xffffff, ao: 1.0 },
    { x: -0.042, y: 0.0, z: -0.018, w: 0.016, h: 0.16, d: 0.024, color: 0xffffff, ao: 1.0 },
    { x: 0.0, y: 0.145, z: -0.056, w: 0.042, h: 0.026, d: 0.02, color: 0xffffff, ao: 1.0 },
    { x: 0.0, y: -0.145, z: -0.056, w: 0.042, h: 0.026, d: 0.02, color: 0xffffff, ao: 1.0 },
  ];

  // 2. 独立ピボット用リム生成ヘルパー（sign = +1 上リム / -1 下リム、各約9パーツ）
  const buildLimb = (sign) => {
    const wood = [
      // 第1節：太めの反り返り幹
      { x: 0, y: sign * 0.10, z: 0.018, w: 0.060, h: 0.21, d: 0.064, color: 0x7c4d2b, ao: 0.98, rx: sign * 0.22 },
      // 第2節：しなやかに弧を描く中節
      { x: 0, y: sign * 0.27, z: 0.088, w: 0.050, h: 0.22, d: 0.052, color: 0x8f5b34, ao: 1.02, rx: sign * 0.44 },
      // 第3節：細く研ぎ澄まされた先端リカーブ節
      { x: 0, y: sign * 0.42, z: 0.195, w: 0.038, h: 0.19, d: 0.040, color: 0x6b4223, ao: 1.04, rx: sign * 0.66 },
      // 先端の角装飾リカーブホーン（弦を掛ける返し）
      { x: 0, y: sign * 0.51, z: 0.255, w: 0.032, h: 0.09, d: 0.052, color: 0x4b2e19, ao: 1.05, rx: sign * 0.25 },
      // 幹に巻き付く森の葉・新芽（3層）
      { x: -0.042, y: sign * 0.14, z: 0.015, w: 0.068, h: 0.10, d: 0.072, color: 0x22c55e, ao: 1.02, ry: 0.35, rz: sign * 0.42 },
      { x: 0.044, y: sign * 0.26, z: 0.072, w: 0.074, h: 0.11, d: 0.072, color: 0x4ade80, ao: 1.06, ry: -0.32, rz: -sign * 0.36 },
      { x: -0.038, y: sign * 0.37, z: 0.145, w: 0.056, h: 0.095, d: 0.058, color: 0x16a34a, ao: 0.98, ry: 0.28, rz: sign * 0.32 },
      // 幹の前縁に添えた蔦装飾
      { x: 0.022, y: sign * 0.18, z: -0.015, w: 0.024, h: 0.18, d: 0.026, color: 0x15803d, ao: 0.94, rx: sign * 0.26, rz: -sign * 0.14 },
    ];
    const rune = [
      // リム内側を走る発光ルーン脈
      { x: 0, y: sign * 0.12, z: 0.052, w: 0.024, h: 0.15, d: 0.018, color: 0xffffff, ao: 1.0, rx: sign * 0.22 },
      { x: 0, y: sign * 0.28, z: 0.116, w: 0.020, h: 0.16, d: 0.016, color: 0xffffff, ao: 1.0, rx: sign * 0.44 },
      { x: 0, y: sign * 0.49, z: 0.275, w: 0.036, h: 0.036, d: 0.036, color: 0xffffff, ao: 1.0 },
    ];
    return {
      woodGeo: mergeOrientedBoxesToGeometry(wood),
      runeGeo: mergeOrientedBoxesToGeometry(rune),
    };
  };

  const upper = buildLimb(1);
  const lower = buildLimb(-1);

  // 3. 大弓に番える長いボクセル矢（矢柄＋4枚葉の矢羽＋鋭利な発光矢じり）
  const arrowBoxes = [
    { x: 0, y: 0, z: -0.08, w: 0.026, h: 0.026, d: 0.72, color: 0x6b4423, ao: 0.98 },
    { x: 0, y: 0, z: -0.34, w: 0.038, h: 0.038, d: 0.055, color: 0x3b6e35, ao: 1.0 },
    { x: 0.034, y: 0, z: 0.24, w: 0.054, h: 0.014, d: 0.14, color: 0x4ade80, ao: 1.04, ry: 0.22 },
    { x: -0.034, y: 0, z: 0.24, w: 0.054, h: 0.014, d: 0.14, color: 0x22c55e, ao: 0.98, ry: -0.22 },
    { x: 0, y: 0.034, z: 0.24, w: 0.014, h: 0.054, d: 0.14, color: 0x4ade80, ao: 1.04, rx: -0.22 },
    { x: 0, y: -0.034, z: 0.24, w: 0.014, h: 0.054, d: 0.14, color: 0x16a34a, ao: 0.94, rx: 0.22 },
  ];
  const tipBoxes = [
    { x: 0, y: 0, z: -0.45, w: 0.068, h: 0.068, d: 0.14, color: 0xffffff, ao: 1.0, rz: Math.PI * 0.25 },
    { x: 0, y: 0, z: -0.54, w: 0.036, h: 0.036, d: 0.09, color: 0xffffff, ao: 1.0, rz: Math.PI * 0.25 },
  ];

  return {
    gripGeo: mergeOrientedBoxesToGeometry(gripBoxes),
    gripRuneGeo: mergeOrientedBoxesToGeometry(gripRuneBoxes),
    upperWoodGeo: upper.woodGeo,
    upperRuneGeo: upper.runeGeo,
    lowerWoodGeo: lower.woodGeo,
    lowerRuneGeo: lower.runeGeo,
    arrowGeo: mergeOrientedBoxesToGeometry(arrowBoxes),
    tipGeo: mergeOrientedBoxesToGeometry(tipBoxes),
  };
}

const FOREST_BOW_GEOS = buildForestBowGeometries();
const BOW_STRING_SEG_GEO = new THREE.BoxGeometry(0.015, 1.0, 0.015);
const GLINT_ARM_GEO = new THREE.BoxGeometry(0.018, 0.28, 0.018);

function createForestBowRig(colorHex) {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.05,
  });
  const runeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.92,
  });

  // 中央グリップ
  group.add(
    new THREE.Mesh(FOREST_BOW_GEOS.gripGeo, woodMat),
    new THREE.Mesh(FOREST_BOW_GEOS.gripRuneGeo, runeMat)
  );

  // 上リム・下リム（独立ピボット：引き絞り量に応じて弓なりにしなる！）
  const limbPivotY = 0.14;
  const upperLimbPivot = new THREE.Group();
  upperLimbPivot.position.set(0, limbPivotY, 0);
  upperLimbPivot.add(
    new THREE.Mesh(FOREST_BOW_GEOS.upperWoodGeo, woodMat),
    new THREE.Mesh(FOREST_BOW_GEOS.upperRuneGeo, runeMat)
  );
  group.add(upperLimbPivot);

  const lowerLimbPivot = new THREE.Group();
  lowerLimbPivot.position.set(0, -limbPivotY, 0);
  lowerLimbPivot.add(
    new THREE.Mesh(FOREST_BOW_GEOS.lowerWoodGeo, woodMat),
    new THREE.Mesh(FOREST_BOW_GEOS.lowerRuneGeo, runeMat)
  );
  group.add(lowerLimbPivot);

  // 上下2分割の発光弓弦（しなり後の先端座標からノック位置まで隙間ゼロで接続）
  const stringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
  });
  const upperStr = new THREE.Mesh(BOW_STRING_SEG_GEO, stringMat);
  const lowerStr = new THREE.Mesh(BOW_STRING_SEG_GEO, stringMat);
  group.add(upperStr, lowerStr);

  // ノックアンカー（一人称で左手がこの座標へピタッと掴みに行って弦を引く！）
  const nockAnchor = new THREE.Object3D();
  nockAnchor.position.set(0, 0, 0.28);
  group.add(nockAnchor);

  // 番えた矢（中央1本＋Q強化時に左右へ展開する補助2本）
  const nockedGroup = new THREE.Group();
  const arrowShaftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.05,
  });
  const tipMat = new THREE.MeshBasicMaterial({ color: colorHex });
  const mainArrow = new THREE.Group();
  mainArrow.add(
    new THREE.Mesh(FOREST_BOW_GEOS.arrowGeo, arrowShaftMat),
    new THREE.Mesh(FOREST_BOW_GEOS.tipGeo, tipMat)
  );
  nockedGroup.add(mainArrow);

  const sideArrows = [];
  for (const side of [-1, 1]) {
    const sa = new THREE.Group();
    sa.add(
      new THREE.Mesh(FOREST_BOW_GEOS.arrowGeo, arrowShaftMat),
      new THREE.Mesh(FOREST_BOW_GEOS.tipGeo, tipMat)
    );
    sa.position.set(side * 0.068, 0, 0.02);
    sa.rotation.y = -side * 0.115;
    sa.visible = false;
    nockedGroup.add(sa);
    sideArrows.push(sa);
  }
  group.add(nockedGroup);

  // 提案A：フルチャージ到達時の矢じり十字閃光（「キラッ」と鋭く弾ける）
  const glintGroup = new THREE.Group();
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glintV = new THREE.Mesh(GLINT_ARM_GEO, glintMat);
  const glintH = new THREE.Mesh(GLINT_ARM_GEO, glintMat);
  glintH.rotation.z = Math.PI * 0.5;
  const glintCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), glintMat);
  glintGroup.add(glintV, glintH, glintCore);
  glintGroup.position.set(0, 0, -0.50);
  glintGroup.visible = false;
  nockedGroup.add(glintGroup);

  // リム先端の初期ローカル座標（ピボット基準）
  const tipLocalY = 0.50;
  const tipLocalZ = 0.275;

  const updateBowDraw = (drawRatio, isBuffed, coreHex, midHex, glintStrength = 0, arrowVisible = true) => {
    // バネ振動でわずかに負値（跳ね返り）にも振れるよう許容
    const bendDraw = THREE.MathUtils.clamp(drawRatio, -0.18, 1.08);
    const pullDraw = Math.max(0, bendDraw);
    const limbBend = bendDraw * 0.26;

    // 弓幹（上下リム）が引き絞りに合わせて後ろへギュッとしなる！
    upperLimbPivot.rotation.x = limbBend;
    lowerLimbPivot.rotation.x = -limbBend;

    // 回転後の上リム先端座標を正確に算出（右手系 X軸回転: y' = y*cos - z*sin, z' = y*sin + z*cos）
    const cosB = Math.cos(limbBend);
    const sinB = Math.sin(limbBend);
    const tipY = limbPivotY + (tipLocalY * cosB - tipLocalZ * sinB);
    const tipZ = tipLocalY * sinB + tipLocalZ * cosB;

    // 弦中央ノック位置（引き絞り最大で +0.34m 手前へ引く）
    const nockZ = tipZ + pullDraw * 0.34 + (bendDraw < 0 ? bendDraw * 0.14 : 0);
    nockAnchor.position.set(0, 0, nockZ);

    const dy = tipY;
    const dz = nockZ - tipZ;
    const segLen = Math.hypot(dy, dz);
    const tilt = Math.atan2(dz, dy);

    upperStr.position.set(0, tipY * 0.5, (tipZ + nockZ) * 0.5);
    upperStr.scale.set(1, segLen, 1);
    upperStr.rotation.x = -tilt;

    lowerStr.position.set(0, -tipY * 0.5, (tipZ + nockZ) * 0.5);
    lowerStr.scale.set(1, segLen, 1);
    lowerStr.rotation.x = tilt;

    nockedGroup.visible = Boolean(arrowVisible);
    nockedGroup.position.set(0, 0, nockZ - 0.28);
    sideArrows[0].visible = Boolean(isBuffed);
    sideArrows[1].visible = Boolean(isBuffed);

    const isFull = pullDraw >= 0.96;
    const activeHex = (isFull || isBuffed) ? coreHex : midHex;
    stringMat.color.setHex(activeHex);
    tipMat.color.setHex(isFull ? 0xffffff : activeHex);
    runeMat.color.setHex(activeHex);

    // 提案A：フルチャージ閃光演出
    if (glintStrength > 0.01 && arrowVisible) {
      glintGroup.visible = true;
      glintMat.opacity = Math.min(1, glintStrength);
      glintMat.color.setHex(glintStrength > 0.65 ? 0xffffff : coreHex);
      const s = 0.55 + glintStrength * 1.15;
      glintGroup.scale.set(s, s, s);
      glintGroup.rotation.z = glintStrength * 0.9;
    } else {
      glintGroup.visible = false;
      glintMat.opacity = 0;
    }
  };

  updateBowDraw(0, false, colorHex, colorHex, 0, true);
  group.userData = {
    stringMat,
    tipMat,
    runeMat,
    nockAnchor,
    updateBowDraw,
  };
  group.visible = false;
  return group;
}


// 風属性（WIND）専用：脱・固形物感＆高視認性の極薄気流リボン＆三日月チャージ曲面＆上昇渦ベール（v26 RGBA端フェード版）
function buildAirRibbonArcGeo(radius = 0.145, halfH = 0.052, arcSpan = Math.PI * 1.48, segs = 20) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = (t - 0.5) * arcSpan;
    const endFade = Math.sin(t * Math.PI);
    const midA = Math.pow(Math.max(0, endFade), 0.58);
    const x = Math.cos(ang) * radius;
    const y = Math.sin(ang) * radius;
    const h = halfH * (0.48 + endFade * 0.64);

    // RGBA 4成分（RGB=1, A=fade）により NormalBlending でも黒フチ一切ゼロで透過フェード
    const zOffs = [-h, 0, h];
    const aVals = [0, midA, 0];
    const uVals = [0, 0.5, 1];
    for (let r = 0; r < 3; r++) {
      positions.push(x, y, zOffs[r]);
      uvs.push(uVals[r], t * 1.8);
      colors.push(1.0, 1.0, 1.0, aVals[r]);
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

function buildChargeCrescentAirGeo(width = 0.56, chord = 0.28, curve = 0.16, segs = 22) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const cSegs = 5;

  for (let ic = 0; ic <= cSegs; ic++) {
    const v = ic / cSegs; // 0 = 後端（完全透明）, 1 = 前縁
    // 後方への減衰を緩めて三日月ボディ部分をしっかり視認させる
    const cFade = v > 0.85 ? 0.55 + 0.45 * (1 - (v - 0.85) / 0.15) : Math.pow(v / 0.85, 0.88);
    for (let ia = 0; ia <= segs; ia++) {
      const u = ia / segs;
      const s = u * 2 - 1;
      const tip = Math.max(0, 1 - s * s);
      const x = s * width * 0.5;
      // 一人称・三人称ともに前方が -Z
      const leadZ = -tip * curve;
      const z = leadZ + (1 - v) * chord * (0.34 + 0.66 * tip);
      const y = Math.sin(s * Math.PI) * (1 - v) * 0.022;
      const a = cFade * Math.pow(tip, 0.56);
      positions.push(x, y, z);
      uvs.push(u * 2.0, v * 1.25);
      colors.push(1.0, 1.0, 1.0, a);
    }
  }
  const row = segs + 1;
  for (let ic = 0; ic < cSegs; ic++) {
    for (let ia = 0; ia < segs; ia++) {
      const a = ic * row + ia;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

function buildBoostVortexShellGeo(rBot = 0.62, rTop = 1.05, height = 1.75, rSegs = 20, hSegs = 10) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let iy = 0; iy <= hSegs; iy++) {
    const v = iy / hSegs;
    const y = 0.12 + v * height;
    const r = THREE.MathUtils.lerp(rBot, rTop, Math.pow(v, 0.85));
    const a = Math.pow(Math.max(0, Math.sin(v * Math.PI)), 0.58);
    for (let ix = 0; ix <= rSegs; ix++) {
      const u = ix / rSegs;
      const ang = u * Math.PI * 2;
      positions.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
      uvs.push(u * 2.0, v * 1.4);
      colors.push(1.0, 1.0, 1.0, a);
    }
  }
  const row = rSegs + 1;
  for (let iy = 0; iy < hSegs; iy++) {
    for (let ix = 0; ix < rSegs; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

/**
 * 三日月風刃の先端に添える「自分の色に光るシャープな縁」用ジオメトリ（チャージ中用・前方は -Z・RGBA端フェード）
 */
function buildChargeCrescentLeadingEdgeGeo(width = 0.56, edgeChord = 0.064, curve = 0.16, segs = 28, tiltPitch = 0) {
  const positions = [];
  const colors = [];
  const indices = [];
  const rows = [
    { frac: 1.0,  a: 0.0 },
    { frac: 0.46, a: 0.62 },
    { frac: 0.12, a: 1.0 },
    { frac: 0.0,  a: 0.22 },
  ];
  const cosP = Math.cos(tiltPitch);
  const sinP = Math.sin(tiltPitch);

  for (let ir = 0; ir < rows.length; ir++) {
    const rf = rows[ir].frac;
    const ra = rows[ir].a;
    for (let ia = 0; ia <= segs; ia++) {
      const u = ia / segs;
      const s = u * 2 - 1;
      const tip = Math.max(0, 1 - s * s);
      const wingFade = Math.pow(tip, 0.52);
      const x = s * width * 0.5;
      const leadZ = -tip * curve;
      const localChord = edgeChord * (0.34 + 0.66 * tip);
      const dz = rf * localChord;
      const z = leadZ + dz * cosP;
      const y = dz * sinP;
      const alpha = ra * wingFade;
      positions.push(x, y, z);
      colors.push(1.0, 1.0, 1.0, alpha);
    }
  }

  const rowLen = segs + 1;
  for (let ir = 0; ir < rows.length - 1; ir++) {
    for (let ia = 0; ia < segs; ia++) {
      const a = ir * rowLen + ia;
      const b = a + 1;
      const c = a + rowLen;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

const WIND_WRIST_RIBBON_A_GEO = buildAirRibbonArcGeo(0.145, 0.052, Math.PI * 1.48, 18);
const WIND_WRIST_RIBBON_B_GEO = buildAirRibbonArcGeo(0.115, 0.040, Math.PI * 1.38, 16);
const WIND_CHARGE_CRESCENT_GEO = buildChargeCrescentAirGeo(0.56, 0.28, 0.16, 22);
const WIND_CHARGE_RIM_GEO = buildChargeCrescentLeadingEdgeGeo(0.57, 0.078, 0.165, 28, 0.0);
const WIND_CHARGE_RIM_TILT_GEO = buildChargeCrescentLeadingEdgeGeo(0.57, 0.064, 0.165, 26, 0.34);
const WIND_CHARGE_CORE_EDGE_GEO = buildChargeCrescentLeadingEdgeGeo(0.565, 0.026, 0.168, 28, 0.0);
const WIND_BOOST_SHELL_INNER_GEO = buildBoostVortexShellGeo(0.54, 0.86, 1.65, 18, 8);
const WIND_BOOST_SHELL_OUTER_GEO = buildBoostVortexShellGeo(0.76, 1.18, 1.80, 20, 8);

function createWindWristRing(colorHex) {
  const streakTex = getWindStreakTexture();
  const group = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x99f6e4,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  // 内側リボンに NormalBlending を採用し、明るい背景でも手首の気流がくっきり映える
  const innerMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.76,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const outer = new THREE.Mesh(WIND_WRIST_RIBBON_A_GEO, outerMat);
  const inner = new THREE.Mesh(WIND_WRIST_RIBBON_B_GEO, innerMat);
  inner.rotation.set(0.32, 0.25, Math.PI);
  group.add(outer, inner);
  group.userData = { outer, inner, outerMat, innerMat };
  group.visible = false;
  return group;
}

function createWindChargeArc(colorHex, coreHex = 0xe0f2fe, deepHex = 0x0284c7) {
  const streakTex = getWindStreakTexture();
  const group = new THREE.Group();

  // 裏打ちベース気流層（NormalBlending）：明るい空や灰石の上でも三日月の弧が消えずに鮮明発色！
  const baseMat = new THREE.MeshBasicMaterial({
    color: deepHex,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const baseArc = new THREE.Mesh(WIND_CHARGE_CRESCENT_GEO, baseMat);
  baseArc.scale.set(1.02, 1.0, 1.06);
  baseArc.position.z = 0.008;

  // 本体発光気流層（AdditiveBlending）：UVスクロールで後方へ流れる躍動感
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xecfdf5,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mainArc = new THREE.Mesh(WIND_CHARGE_CRESCENT_GEO, mat);
  const tiltArc = new THREE.Mesh(WIND_CHARGE_CRESCENT_GEO, coreMat);
  tiltArc.rotation.x = 0.24;
  tiltArc.scale.set(0.94, 1.0, 0.84);

  // 先端ベース縁（NormalBlending）：明るい背景でも自機色の縁ラインがくっきり残る
  const edgeBaseMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const edgeBaseMesh = new THREE.Mesh(WIND_CHARGE_RIM_GEO, edgeBaseMat);
  edgeBaseMesh.position.z = -0.003;

  // 先端発光縁①（AdditiveBlending）：自分の色で鮮やかに輝く極薄カーブ縁
  const edgeRimMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const edgeRimMesh = new THREE.Mesh(WIND_CHARGE_RIM_GEO, edgeRimMat);
  edgeRimMesh.position.z = -0.005;
  const edgeRimTilt = new THREE.Mesh(WIND_CHARGE_RIM_TILT_GEO, edgeRimMat);
  edgeRimTilt.position.z = -0.005;

  // 先端発光縁②（AdditiveBlending）：最先端を走る高輝度コアの極細刃先ライン
  const edgeCoreMat = new THREE.MeshBasicMaterial({
    color: coreHex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const edgeCoreMesh = new THREE.Mesh(WIND_CHARGE_CORE_EDGE_GEO, edgeCoreMat);
  edgeCoreMesh.position.z = -0.007;

  group.add(baseArc, mainArc, tiltArc, edgeBaseMesh, edgeRimMesh, edgeRimTilt, edgeCoreMesh);
  group.userData = {
    baseMat,
    mat,
    coreMat,
    edgeBaseMat,
    edgeRimMat,
    edgeCoreMat,
    baseArc,
    mainArc,
    tiltArc,
    edgeRimMesh,
    edgeCoreMesh,
  };
  group.visible = false;
  return group;
}


// =============================================================================
// 氷属性（ICE）v30：滑らかな反り・しなり＆発光刃文を持つ氷の日本刀＋黒漆忍者鞘＋左手氷鉤
// =============================================================================

/**
 * 16分割の滑らかな日本刀「反り（ソリ）曲線」＆ひし形鎬造り断面ジオメトリ生成
 * （従来のカクカクした直方体5段を完全撤廃し、しなやかで鋭い刀身を実現）
 * +Y = 刀先方向（0.05..1.16m）、-Z = 刃先（ハ）側、+Z = 峰（ムネ）側
 */
function katanaCurveZ(t) {
  // 根元から刀先に向かって優雅に反り返る日本刀の腰反り〜先反りカーブ
  return Math.pow(t, 2.05) * 0.115;
}

function buildSmoothKatanaBladeGeo({
  length = 1.10,
  yStart = 0.045,
  baseWidth = 0.058,
  baseHalfThick = 0.014,
  segs = 16,
  scaleW = 1.0,
  scaleT = 1.0,
  zOffset = 0.0,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  // 断面4点（閉ループ用に5頂点/リング）：刃先(-Z), 右鎬(+X), 峰(+Z), 左鎬(-X), 刃先(-Z)
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = yStart + t * length;
    const spineCurveZ = katanaCurveZ(t) + zOffset;

    // 切っ先（t > 0.80）に向かって美しく鋭角に絞り込む（横手〜切っ先シルエット）
    let widthFactor = 1.0 - t * 0.22;
    let thickFactor = 1.0 - t * 0.34;
    if (t > 0.80) {
      const tipT = (t - 0.80) / 0.20;
      widthFactor *= Math.max(0.02, 1.0 - Math.pow(tipT, 1.55));
      thickFactor *= Math.max(0.05, 1.0 - Math.pow(tipT, 1.4));
    }

    const bladeW = baseWidth * widthFactor * scaleW;
    const halfT = baseHalfThick * thickFactor * scaleT;

    // 刃先が -Z 側、峰が +Z 側（反りは峰側 +Z へ湾曲して優雅な日本刀の弧を描く）
    const edgeZ = spineCurveZ - bladeW * 0.56;
    const ridgeZ = spineCurveZ + bladeW * 0.14;
    const spineZ = spineCurveZ + bladeW * 0.44;

    const ringPts = [
      [0,      y, edgeZ,  t, 1.0],  // 0: 刃先（ハ）
      [halfT,  y, ridgeZ, t, 0.35], // 1: 右鎬（シノギ）
      [0,      y, spineZ, t, 0.0],  // 2: 峰（ムネ）
      [-halfT, y, ridgeZ, t, 0.35], // 3: 左鎬（シノギ）
      [0,      y, edgeZ,  t, 1.0],  // 4: 刃先（UV閉じ）
    ];

    for (let k = 0; k < 5; k++) {
      positions.push(ringPts[k][0], ringPts[k][1], ringPts[k][2]);
      uvs.push(ringPts[k][3], ringPts[k][4]);
    }
  }

  const stride = 5;
  for (let i = 0; i < segs; i++) {
    const r0 = i * stride;
    const r1 = (i + 1) * stride;
    for (let k = 0; k < 4; k++) {
      const a = r0 + k;
      const b = r0 + k + 1;
      const c = r1 + k;
      const d = r1 + k + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 刀の両面にピタッと沿って波打つ「自分の色の発光刃文（はもん）」専用リボンジオメトリ
 * getIceHamonTexture() の U=0..1（根元→切っ先）、V=0..1（峰→刃先：Canvasでは上が刃先）へ正確マップ
 */
function buildKatanaHamonGeo(length = 1.08, yStart = 0.055, baseWidth = 0.060, baseHalfThick = 0.0155, segs = 18) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (const side of [-1, 1]) {
    const baseVert = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const y = yStart + t * length;
      const spineCurveZ = katanaCurveZ(t);

      let widthFactor = 1.0 - t * 0.22;
      let thickFactor = 1.0 - t * 0.34;
      if (t > 0.80) {
        const tipT = (t - 0.80) / 0.20;
        widthFactor *= Math.max(0.02, 1.0 - Math.pow(tipT, 1.55));
        thickFactor *= Math.max(0.05, 1.0 - Math.pow(tipT, 1.4));
      }

      const bladeW = baseWidth * widthFactor;
      const halfT = baseHalfThick * thickFactor;
      const edgeZ = spineCurveZ - bladeW * 0.58;
      const midZ = spineCurveZ + bladeW * 0.22;

      // 外側へごくわずか（+0.0018）浮かせてZファイティングを防止
      // Canvas上端(v=1 in Three.js UV)が刃先、下端(v=0)が峰側
      positions.push(side * (halfT * 0.25 + 0.0016), y, edgeZ);
      uvs.push(t, 1.0);
      positions.push(side * (halfT + 0.0022), y, midZ);
      uvs.push(t, 0.0);
    }

    for (let i = 0; i < segs; i++) {
      const a = baseVert + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (side > 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * 刃先（-Z）最先端を鋭く走る極細白銀エッジラインジオメトリ
 */
function buildKatanaRazorEdgeGeo(length = 1.10, yStart = 0.048, baseWidth = 0.059, segs = 16) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = yStart + t * length;
    const spineCurveZ = katanaCurveZ(t);
    let widthFactor = 1.0 - t * 0.22;
    if (t > 0.80) {
      const tipT = (t - 0.80) / 0.20;
      widthFactor *= Math.max(0.02, 1.0 - Math.pow(tipT, 1.55));
    }
    const edgeZ = spineCurveZ - baseWidth * widthFactor * 0.58;
    const backZ = edgeZ + 0.011 * (1 - t * 0.4);
    positions.push(0, y, edgeZ - 0.002);
    positions.push(0, y, backZ);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * 刀の反り曲線に完全一致する滑らかな黒漆忍者鞘（サヤ）ジオメトリ
 */
function buildCurvedSayaGeo(length = 1.12, yStart = 0.02, segs = 14) {
  const positions = [];
  const indices = [];
  const halfW = 0.022;
  const halfD = 0.040;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = yStart + t * length;
    const cz = katanaCurveZ(t);
    const taper = 1.0 - t * 0.14;
    const w = halfW * taper;
    const d = halfD * taper;

    // 8角断面の優雅な扁平楕円鞘（8点＋閉じ点）
    const ring = [
      [0,       y, cz - d],
      [w * 0.8, y, cz - d * 0.72],
      [w,       y, cz],
      [w * 0.8, y, cz + d * 0.72],
      [0,       y, cz + d],
      [-w * 0.8, y, cz + d * 0.72],
      [-w,      y, cz],
      [-w * 0.8, y, cz - d * 0.72],
      [0,       y, cz - d],
    ];
    for (let k = 0; k < 9; k++) {
      positions.push(ring[k][0], ring[k][1], ring[k][2]);
    }
  }
  const stride = 9;
  for (let i = 0; i < segs; i++) {
    const r0 = i * stride;
    const r1 = (i + 1) * stride;
    for (let k = 0; k < 8; k++) {
      const a = r0 + k;
      const b = r0 + k + 1;
      const c = r1 + k;
      const d = r1 + k + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildIceKatanaGeometries() {
  // 1. 両手で握れる長めの本格忍者柄（黒鮫皮＋斜め柄巻き＋鍔元フチ・柄頭カシラ）
  const hiltBoxes = [
    { x: 0, y: -0.17, z: 0.0, w: 0.036, h: 0.34, d: 0.050, color: 0x0b1220, ao: 0.90 },
    // 縁（フチ：鍔の直下）と頭（カシラ：柄尻）のメタリック金具
    { x: 0, y: -0.015, z: 0.0, w: 0.044, h: 0.032, d: 0.058, color: 0x334155, ao: 0.98 },
    { x: 0, y: -0.345, z: 0.0, w: 0.044, h: 0.036, d: 0.058, color: 0x334155, ao: 0.98 },
    // 斜めに交差する美しい黒紐柄巻き（ツカイト）の立体感
    { x: 0, y: -0.06, z: 0.0, w: 0.041, h: 0.022, d: 0.054, color: 0x1e293b, ao: 0.96, rx: 0.24 },
    { x: 0, y: -0.12, z: 0.0, w: 0.041, h: 0.022, d: 0.054, color: 0x1e293b, ao: 0.96, rx: -0.24 },
    { x: 0, y: -0.18, z: 0.0, w: 0.041, h: 0.022, d: 0.054, color: 0x1e293b, ao: 0.96, rx: 0.24 },
    { x: 0, y: -0.24, z: 0.0, w: 0.041, h: 0.022, d: 0.054, color: 0x1e293b, ao: 0.96, rx: -0.24 },
    { x: 0, y: -0.30, z: 0.0, w: 0.041, h: 0.022, d: 0.054, color: 0x1e293b, ao: 0.96, rx: 0.24 },
  ];

  // 柄側面の菱形発光アクセント（プレイヤー色に連動）
  const hiltAccentBoxes = [];
  for (const hy of [-0.06, -0.12, -0.18, -0.24, -0.30]) {
    hiltAccentBoxes.push(
      { x: 0.021, y: hy, z: 0, w: 0.008, h: 0.024, d: 0.022, color: 0xffffff, ao: 1.0, rx: Math.PI * 0.25 },
      { x: -0.021, y: hy, z: 0, w: 0.008, h: 0.024, d: 0.022, color: 0xffffff, ao: 1.0, rx: Math.PI * 0.25 }
    );
  }

  // 2. 雪結晶の六角透かし鍔（ツバ）＆ハバキ（氷結晶の鋭角シルエット）
  const tsubaBoxes = [
    { x: 0, y: 0.005, z: 0, w: 0.125, h: 0.020, d: 0.145, color: 0xd8f3ff, ao: 1.05 },
    { x: 0, y: 0.005, z: 0, w: 0.125, h: 0.020, d: 0.145, color: 0xe6f7ff, ao: 1.08, ry: Math.PI / 3 },
    { x: 0, y: 0.005, z: 0, w: 0.125, h: 0.020, d: 0.145, color: 0xbfeaff, ao: 1.04, ry: -Math.PI / 3 },
    // ハバキ（刀身の根元を包む斜め結晶カラー）
    { x: 0, y: 0.036, z: 0.0, w: 0.036, h: 0.052, d: 0.068, color: 0x7dd3fc, ao: 1.04 },
  ];

  // 3. 鞘の鯉口（コイグチ）氷結晶カラー・下げ緒バンド・鐺（コジリ）
  const sayaTrimBoxes = [
    // 鯉口（鞘口）の氷結晶リング
    { x: 0, y: 0.022, z: 0.0, w: 0.054, h: 0.044, d: 0.094, color: 0xbae6fd, ao: 1.06 },
    // 下げ緒（サゲオ）巻き帯
    { x: 0, y: 0.24, z: katanaCurveZ(0.20), w: 0.054, h: 0.12, d: 0.090, color: 0xffffff, ao: 1.0, rx: 0.06 },
    // 鐺（鞘尻）の氷キャップ
    { x: 0, y: 1.14, z: katanaCurveZ(1.0), w: 0.042, h: 0.055, d: 0.072, color: 0xbae6fd, ao: 1.05, rx: 0.16 },
  ];

  // 左手クナイ投擲用（小ぶりな手持ち結晶クナイ）
  const handKunaiCore = [
    { x: 0, y: 0, z: -0.11, w: 0.045, h: 0.020, d: 0.22, color: 0x38bdf8, ao: 1.0 },
  ];
  const handKunaiShell = [
    { x: 0, y: 0, z: -0.11, w: 0.088, h: 0.032, d: 0.26, color: 0xe0f7ff, ao: 1.06 },
    { x: 0, y: 0, z: -0.26, w: 0.048, h: 0.020, d: 0.12, color: 0xffffff, ao: 1.1 },
    { x: 0, y: 0, z: 0.08, w: 0.032, h: 0.032, d: 0.16, color: 0x1e293b, ao: 0.92 },
  ];

  return {
    hiltGeo: mergeOrientedBoxesToGeometry(hiltBoxes),
    hiltAccentGeo: mergeOrientedBoxesToGeometry(hiltAccentBoxes),
    tsubaGeo: mergeOrientedBoxesToGeometry(tsubaBoxes),
    // 16分割の滑らかな反り刀身（コア・外側透明クリスタル・発光刃文・白銀刃先）
    coreGeo: buildSmoothKatanaBladeGeo({ length: 1.08, yStart: 0.05, baseWidth: 0.056, baseHalfThick: 0.013, segs: 16, scaleW: 0.62, scaleT: 0.56, zOffset: 0.005 }),
    shellGeo: buildSmoothKatanaBladeGeo({ length: 1.11, yStart: 0.045, baseWidth: 0.060, baseHalfThick: 0.015, segs: 16, scaleW: 1.0, scaleT: 1.0, zOffset: 0.0 }),
    hamonGeo: buildKatanaHamonGeo(1.09, 0.052, 0.061, 0.0155, 18),
    edgeGeo: buildKatanaRazorEdgeGeo(1.11, 0.048, 0.060, 16),
    // 滑らかな反り黒漆鞘
    sayaBodyGeo: buildCurvedSayaGeo(1.12, 0.02, 14),
    sayaTrimGeo: mergeOrientedBoxesToGeometry(sayaTrimBoxes),
    handKunaiCoreGeo: mergeOrientedBoxesToGeometry(handKunaiCore),
    handKunaiShellGeo: mergeOrientedBoxesToGeometry(handKunaiShell),
  };
}

const ICE_KATANA_GEOS = buildIceKatanaGeometries();
const ICE_MOTE_GEO = new THREE.OctahedronGeometry(0.016, 0);
const ICE_DRAW_FLASH_GEO = new THREE.OctahedronGeometry(0.085, 0);

function createIceKatanaRig(midHex, coreHex, deepHex) {
  const crystalTex = getIceCrystalTexture();
  const hamonTex = getIceHamonTexture();
  const group = new THREE.Group();

  const hiltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.14,
    transparent: true,
    opacity: 1.0,
  });
  const hiltAccentMat = new THREE.MeshBasicMaterial({
    color: midHex,
    transparent: true,
    opacity: 0.92,
  });
  const tsubaMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8f3ff,
    map: crystalTex,
    emissive: midHex,
    emissiveIntensity: 0.42,
    roughness: 0.09,
    metalness: 0.22,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.88,
  });

  // 1. 内部の濃い氷河結晶コア（透き通った奥行き＆屈折感）
  const coreMat = new THREE.MeshBasicMaterial({
    color: deepHex,
    transparent: true,
    opacity: 0.72,
  });

  // 2. 外側の高光沢・半透明クリスタル刀身（16分割の滑らかな反り曲面）
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f8ff,
    map: crystalTex,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.28,
    roughness: 0.06,
    metalness: 0.10,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
  });

  // 3. 自分のテーマ色（青/赤/緑/黄）で波打ち発光する「刃文（はもん）」2層（彩度ベース＋加算発光）
  const hamonBaseMat = new THREE.MeshBasicMaterial({
    color: midHex,
    map: hamonTex,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const hamonGlowMat = new THREE.MeshBasicMaterial({
    color: midHex,
    map: hamonTex,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  // 4. 刃先最先端を走る白銀コア発光ライン
  const edgeMat = new THREE.MeshBasicMaterial({
    color: coreHex,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pommelMat = new THREE.MeshBasicMaterial({
    color: midHex,
    transparent: true,
    opacity: 0.96,
  });

  const hamonGlowMesh = new THREE.Mesh(ICE_KATANA_GEOS.hamonGeo, hamonGlowMat);
  hamonGlowMesh.scale.set(1.06, 1.0, 1.01);

  // 刀身＆刃文＆ダイヤモンドダストを専用グループ化（納刀時は非表示にして鞘からの貫通・白玉浮きを完全防止）
  const bladeGroup = new THREE.Group();
  bladeGroup.add(
    new THREE.Mesh(ICE_KATANA_GEOS.coreGeo, coreMat),
    new THREE.Mesh(ICE_KATANA_GEOS.shellGeo, shellMat),
    new THREE.Mesh(ICE_KATANA_GEOS.hamonGeo, hamonBaseMat),
    hamonGlowMesh,
    new THREE.Mesh(ICE_KATANA_GEOS.edgeGeo, edgeMat)
  );

  group.add(
    new THREE.Mesh(ICE_KATANA_GEOS.hiltGeo, hiltMat),
    new THREE.Mesh(ICE_KATANA_GEOS.hiltAccentGeo, hiltAccentMat),
    new THREE.Mesh(ICE_KATANA_GEOS.tsubaGeo, tsubaMat),
    bladeGroup
  );

  // 柄頭の自機カラー結晶宝石
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), pommelMat);
  pommel.position.set(0, -0.375, 0);
  group.add(pommel);

  // 一人称両手握り用：左手がピタッと握り込む柄尻アンカー
  const leftHandGripAnchor = new THREE.Object3D();
  leftHandGripAnchor.position.set(-0.01, -0.24, 0.01);
  group.add(leftHandGripAnchor);

  // 居合抜刀時の鍔元閃光スター（抜刀の瞬間に「キラッ！」と光る）
  const drawFlashMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const drawFlash = new THREE.Mesh(ICE_DRAW_FLASH_GEO, drawFlashMat);
  drawFlash.position.set(0, 0.06, -0.02);
  drawFlash.visible = false;
  group.add(drawFlash);

  // 刀身の反りカーブに沿って舞う7粒のダイヤモンドダスト
  const motes = [];
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(ICE_MOTE_GEO, moteMat);
    bladeGroup.add(m);
    motes.push({
      mesh: m,
      tBase: i / 7,
      angOff: i * 1.25,
      rad: 0.044 + (i % 3) * 0.016,
    });
  }

  const updateKatanaVisual = (timeSec, stealthAlpha = 1.0, themePal = null, flashStrength = 0, showBlade = true) => {
    bladeGroup.visible = Boolean(showBlade);
    if (themePal) {
      hiltAccentMat.color.setHex(themePal.magicMid);
      tsubaMat.emissive.setHex(themePal.magicMid);
      coreMat.color.setHex(themePal.magicDeep);
      hamonBaseMat.color.setHex(themePal.magicMid);
      hamonGlowMat.color.setHex(themePal.magicMid);
      edgeMat.color.setHex(themePal.magicCore);
      pommelMat.color.setHex(themePal.magicMid);
    }
    const hamonPulse = 0.88 + 0.12 * Math.sin(timeSec * 6.5);
    hiltMat.opacity = stealthAlpha;
    hiltAccentMat.opacity = 0.92 * stealthAlpha;
    tsubaMat.opacity = 0.88 * stealthAlpha;
    coreMat.opacity = 0.72 * stealthAlpha;
    shellMat.opacity = 0.56 * stealthAlpha;
    hamonBaseMat.opacity = 0.86 * stealthAlpha;
    hamonGlowMat.opacity = 0.96 * hamonPulse * (0.45 + 0.55 * stealthAlpha);
    edgeMat.opacity = 0.96 * (0.45 + 0.55 * stealthAlpha);
    pommelMat.opacity = 0.96 * stealthAlpha;
    moteMat.opacity = (0.55 + 0.35 * Math.sin(timeSec * 8.0)) * (0.5 + 0.5 * stealthAlpha);

    if (flashStrength > 0.02) {
      drawFlash.visible = true;
      drawFlashMat.opacity = Math.min(1, flashStrength);
      drawFlash.scale.set(0.7 + flashStrength * 1.6, 0.7 + flashStrength * 2.4, 0.7 + flashStrength * 1.6);
      drawFlash.rotation.y = timeSec * 18.0;
    } else {
      drawFlash.visible = false;
      drawFlashMat.opacity = 0;
    }

    if (!showBlade) return;
    for (let i = 0; i < motes.length; i++) {
      const mt = motes[i];
      const a = timeSec * 2.6 + mt.angOff;
      const tSlide = (mt.tBase + timeSec * 0.18) % 0.96;
      const ySlide = 0.08 + tSlide * 1.04;
      const zCurve = katanaCurveZ(tSlide);
      mt.mesh.position.set(Math.cos(a) * mt.rad, ySlide, zCurve + Math.sin(a) * mt.rad);
      mt.mesh.rotation.y = a * 2.0;
      const sc = 0.55 + 0.55 * Math.sin(timeSec * 9.0 + mt.angOff * 2.0);
      mt.mesh.scale.setScalar(sc);
    }
  };

  group.userData = {
    hiltMat, hiltAccentMat, tsubaMat, coreMat, shellMat,
    hamonBaseMat, hamonGlowMat, edgeMat, pommelMat,
    leftHandGripAnchor, updateKatanaVisual,
  };
  group.visible = false;
  return group;
}

/**
 * 氷忍者専用の反り付き黒漆鞘（サヤ）：氷結晶の鯉口＋自機色の下げ緒バンド付き
 */
function createIceSayaRig(midHex) {
  const group = new THREE.Group();
  // ボクセル世界観（マット質感・パキッとした面）に馴染む落ち着いた深紺マット仕上げ（金属的なテカり撤廃）
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1b2432,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
    transparent: true,
    opacity: 1.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    vertexColors: true,
    emissive: midHex,
    emissiveIntensity: 0.14,
    roughness: 0.78,
    metalness: 0.05,
    flatShading: true,
    transparent: true,
    opacity: 0.96,
  });
  const bodyMesh = new THREE.Mesh(ICE_KATANA_GEOS.sayaBodyGeo, bodyMat);
  const trimMesh = new THREE.Mesh(ICE_KATANA_GEOS.sayaTrimGeo, trimMat);
  group.add(bodyMesh, trimMesh);

  const updateSayaVisual = (stealthAlpha = 1.0, themePal = null) => {
    if (themePal) trimMat.emissive.setHex(themePal.magicMid);
    bodyMat.opacity = stealthAlpha;
    trimMat.opacity = 0.96 * stealthAlpha;
  };

  group.userData = { bodyMat, trimMat, updateSayaVisual };
  group.visible = false;
  return group;
}

/**
 * E長押しフックショットエイム中に左手で構える透き通る氷の三叉鉤クロウ
 */
function createIceHookClawRig(midHex, coreHex) {
  const crystalTex = getIceCrystalTexture();
  const group = new THREE.Group();
  // v32軽量化：MeshPhysicalMaterial(clearcoat)による初回E長押しシェーダーコンパイル遅延を解消
  const clawMat = new THREE.MeshStandardMaterial({
    color: 0xdcf4ff,
    map: crystalTex,
    emissive: midHex,
    emissiveIntensity: 0.65,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.86,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: coreHex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spikeGeo = new THREE.ConeGeometry(0.042, 0.24, 4);
  spikeGeo.rotateX(-Math.PI * 0.5);
  group.add(new THREE.Mesh(spikeGeo, clawMat));
  const barbGeo = new THREE.ConeGeometry(0.024, 0.13, 4);
  barbGeo.rotateX(Math.PI * 0.35);
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI * 2;
    const barb = new THREE.Mesh(barbGeo, clawMat);
    barb.position.set(Math.cos(ang) * 0.045, Math.sin(ang) * 0.045, 0.04);
    barb.rotation.z = ang;
    group.add(barb);
  }
  const glow = new THREE.Mesh(spikeGeo, coreMat);
  glow.scale.set(1.25, 1.25, 1.1);
  group.add(glow);
  group.userData = { clawMat, coreMat };
  group.visible = false;
  return group;
}

function createIceKunaiHandRig(midHex) {
  const crystalTex = getIceCrystalTexture();
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color: midHex, transparent: true, opacity: 0.9 });
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: 0xe0f7ff,
    map: crystalTex,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.78,
  });
  group.add(
    new THREE.Mesh(ICE_KATANA_GEOS.handKunaiCoreGeo, coreMat),
    new THREE.Mesh(ICE_KATANA_GEOS.handKunaiShellGeo, shellMat)
  );
  group.userData = { coreMat, shellMat };
  group.visible = false;
  return group;
}


// =============================================================================
// 雷属性（LIGHTNING）v31：前後対称のビリビリ雷槍リグ（棒・穂先なし・動的ジグザグ放電）
// =============================================================================
function _buildLightningRibbonGeo(segs = 12) {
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

function _updateSymLightningRibbon(geo, segs, halfLen, halfWidth, jitterAmp, seedPhase) {
  const pos = geo.attributes.position.array;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = THREE.MathUtils.lerp(-halfLen, halfLen, t);
    const env = Math.sin(t * Math.PI);
    const jx = (Math.sin(i * 12.9898 + seedPhase * 7.3) * 0.65 + Math.cos(i * 4.1414 - seedPhase * 11.1) * 0.35) * jitterAmp * env;
    const jy = (Math.cos(i * 19.131 + seedPhase * 9.7) * 0.65 + Math.sin(i * 5.713 + seedPhase * 13.3) * 0.35) * jitterAmp * env;
    const w = halfWidth * (0.14 + Math.pow(env, 0.72) * 0.86);

    const r0 = (i * 2) * 3;
    pos[r0]     = jx - w; pos[r0 + 1] = jy;     pos[r0 + 2] = z;
    pos[r0 + 3] = jx + w; pos[r0 + 4] = jy;     pos[r0 + 5] = z;

    const r1 = ((segs + 1) * 2 + i * 2) * 3;
    pos[r1]     = jx;     pos[r1 + 1] = jy - w; pos[r1 + 2] = z;
    pos[r1 + 3] = jx;     pos[r1 + 4] = jy + w; pos[r1 + 5] = z;
  }
  geo.attributes.position.needsUpdate = true;
}

const LIGHTNING_SPARK_SHARD_GEO = new THREE.OctahedronGeometry(0.032, 0);
LIGHTNING_SPARK_SHARD_GEO.scale(0.45, 0.45, 2.2);

export function createDynamicLightningSpearRig(theme = 'blue', opts = {}) {
  const cols = getThemeColors(theme);
  const length = opts.length || 2.15;
  const halfLen = length * 0.5;
  const scaleW = opts.thicknessScale || 1.0;
  const segs = opts.segs || 12;

  const group = new THREE.Group();
  const geometries = [];
  const materials = [];

  // 1. 中心を貫く高輝度白金ジグザグ稲妻コア
  const coreGeo = _buildLightningRibbonGeo(segs);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.frustumCulled = false;
  group.add(coreMesh);
  geometries.push(coreGeo);
  materials.push(coreMat);

  // 2. 自機テーマ色の彩度裏打ち放電アークA（明るい空でもくっきり視認）
  const arcAGeo = _buildLightningRibbonGeo(segs);
  const arcAMat = new THREE.MeshBasicMaterial({
    color: cols.mid,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const arcAMesh = new THREE.Mesh(arcAGeo, arcAMat);
  arcAMesh.frustumCulled = false;
  group.add(arcAMesh);
  geometries.push(arcAGeo);
  materials.push(arcAMat);

  // 3. 周囲をうねり走る電撃ゴールドのサブアークB
  const arcBGeo = _buildLightningRibbonGeo(segs);
  const arcBMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.90,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const arcBMesh = new THREE.Mesh(arcBGeo, arcBMat);
  arcBMesh.frustumCulled = false;
  group.add(arcBMesh);
  geometries.push(arcBGeo);
  materials.push(arcBMat);

  // 4. 周囲でパチパチ弾ける小放電スパーク（6個・前後対称配置）
  const sparkMat = new THREE.MeshBasicMaterial({
    color: cols.core,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(sparkMat);
  const sparks = [];
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Mesh(LIGHTNING_SPARK_SHARD_GEO, sparkMat);
    group.add(sp);
    sparks.push({
      mesh: sp,
      zFrac: ((i + 0.5) / 6) * 2 - 1,
      angOff: i * 1.65,
    });
  }

  let jitterAccum = 999;
  let jitterPhase = Math.random() * 100;

  const updateSpearVisual = (dt, timeSec, intensity = 1.0, themePal = null) => {
    if (themePal) {
      arcAMat.color.setHex(themePal.magicMid);
      sparkMat.color.setHex(themePal.magicCore);
    }

    jitterAccum += dt;
    const interval = intensity > 1.3 ? 0.025 : 0.042;
    if (jitterAccum >= interval) {
      jitterAccum = 0;
      jitterPhase += 1.73 + Math.random() * 2.4;
      const ampBoost = intensity;
      _updateSymLightningRibbon(coreGeo, segs, halfLen, 0.024 * scaleW * Math.min(1.5, ampBoost), 0.045 * scaleW * ampBoost, jitterPhase);
      _updateSymLightningRibbon(arcAGeo, segs, halfLen * 0.98, 0.042 * scaleW * Math.min(1.6, ampBoost), 0.095 * scaleW * ampBoost, jitterPhase + 3.17);
      _updateSymLightningRibbon(arcBGeo, segs, halfLen * 0.95, 0.020 * scaleW * Math.min(1.7, ampBoost), 0.135 * scaleW * ampBoost, jitterPhase + 7.41);
    }

    const flicker = 0.84 + 0.16 * Math.sin(timeSec * 48.0);
    coreMat.opacity = Math.min(1, 0.96 * flicker);
    arcAMat.opacity = Math.min(0.95, 0.78 * (0.85 + 0.15 * intensity));
    arcBMat.opacity = Math.min(1, 0.88 * flicker * Math.min(1.3, intensity));

    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const ang = timeSec * 12.0 + s.angOff;
      const rad = (0.045 + 0.045 * Math.sin(timeSec * 22.0 + i * 2.1)) * scaleW * Math.min(2.2, intensity);
      const z = s.zFrac * halfLen * 0.78;
      s.mesh.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, z);
      s.mesh.rotation.set(ang * 0.7, ang * 1.3, ang);
      const sc = (0.65 + 0.55 * Math.sin(timeSec * 34.0 + i * 3.0)) * scaleW * Math.min(1.8, intensity);
      s.mesh.scale.setScalar(sc);
    }
  };

  updateSpearVisual(1.0, 0, 1.0, null);

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  group.userData = { updateSpearVisual, dispose, coreMat, arcAMat, arcBMat, sparkMat };
  return group;
}


// 闇属性 統一5色パレット（色の役割を厳密分離）
const DARK_C_VOID  = 0x080310; // 黒：闇の本体・空洞
const DARK_C_DEEP  = 0x2b0a52; // 濃紫：エネルギーの外殻
const DARK_C_MAIN  = 0x7e22ce; // 紫：発光・魔力
const DARK_C_LIGHT = 0xc084fc; // 薄紫：エネルギーの集中部分
const DARK_C_WHITE = 0xf5e8ff; // 白紫：最も強いエネルギー核
const DARK_UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

function darkHash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * 闇属性（DARK）左手：闇のピストル（v38 高密度マイクロボクセル＆斜め面取り＆半透明闇外殻）
 * - 銃身の斜め面取りエッジ・上部7連放熱リブ・細密ルーン・アンダーレールで情報量を大幅向上
 * - 不透明な芯を半透明の黒＆濃紫外殻で包み、20個の極小浮遊キューブが空間へ溶け込む闇感を演出
 */
function createDarkPistolRig(scale = 1.0) {
  const group = new THREE.Group();

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.80,
    metalness: 0.16,
  });
  const mistShellMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.94,
  });

  // 1. 下部フレーム＆細密傾斜グリップ（斜め面取り＆多層アンダーレール）
  const frameBoxes = [
    { x: 0, y: 0.006, z: -0.11, w: 0.066, h: 0.036, d: 0.34, color: DARK_C_VOID, ao: 0.94 },
    // アンダーレールの斜め面取りノッチ（5連）
    ...Array.from({ length: 5 }, (_, k) => ({
      x: 0, y: -0.014, z: -0.11 - k * 0.044, w: 0.048, h: 0.014, d: 0.026, color: k % 2 === 0 ? DARK_C_DEEP : DARK_C_VOID, ao: 0.98, rx: 0.18,
    })),
    // トリガーガード（斜め2段）
    { x: 0, y: -0.036, z: -0.088, w: 0.034, h: 0.014, d: 0.085, color: DARK_C_VOID, ao: 0.90 },
    { x: 0, y: -0.020, z: -0.125, w: 0.034, h: 0.042, d: 0.016, color: DARK_C_DEEP, ao: 0.95, rx: 0.38 },
    // トリガー
    { x: 0, y: -0.022, z: -0.068, w: 0.014, h: 0.032, d: 0.014, color: DARK_C_LIGHT, ao: 1.1, rx: -0.25 },
    // グリップ本体＆左右45°斜め面取りサイドパネル
    { x: 0, y: -0.092, z: 0.038, w: 0.066, h: 0.185, d: 0.096, color: DARK_C_VOID, ao: 0.96, rx: 0.24 },
    { x: -0.033, y: -0.092, z: 0.038, w: 0.016, h: 0.165, d: 0.072, color: DARK_C_DEEP, ao: 1.0, rx: 0.24, rz: 0.32 },
    { x:  0.033, y: -0.092, z: 0.038, w: 0.016, h: 0.165, d: 0.072, color: DARK_C_DEEP, ao: 1.0, rx: 0.24, rz: -0.32 },
    // マガジンベース（斜めカット）
    { x: 0, y: -0.182, z: 0.062, w: 0.078, h: 0.026, d: 0.108, color: DARK_C_DEEP, ao: 1.04, rx: 0.24 },
    { x: 0, y: -0.194, z: 0.066, w: 0.062, h: 0.014, d: 0.086, color: DARK_C_VOID, ao: 0.88, rx: 0.24 },
  ];
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(frameBoxes), armorMat));

  // 2. 可動ブローバックスライド（斜め面取り＋上部7連放熱リブ＋細密マズル）
  const slideGroup = new THREE.Group();
  const slideBoxes = [
    // コア装甲
    { x: 0, y: 0.056, z: -0.14, w: 0.082, h: 0.076, d: 0.43, color: DARK_C_VOID, ao: 0.96 },
    // 上部左右45°斜め面取りバー（カクカク感を消す精悍な多角形シルエット！）
    { x: -0.034, y: 0.092, z: -0.14, w: 0.024, h: 0.024, d: 0.41, color: DARK_C_DEEP, ao: 1.02, rz: Math.PI * 0.25 },
    { x:  0.034, y: 0.092, z: -0.14, w: 0.024, h: 0.024, d: 0.41, color: DARK_C_DEEP, ao: 1.02, rz: Math.PI * 0.25 },
    { x: 0, y: 0.099, z: -0.14, w: 0.048, h: 0.014, d: 0.40, color: DARK_C_VOID, ao: 0.95 },
    // 上部7連マイクロ放熱リブ（斜め角度）
    ...Array.from({ length: 7 }, (_, k) => ({
      x: 0, y: 0.106, z: -0.04 - k * 0.042, w: 0.044, h: 0.010, d: 0.016, color: k % 2 === 0 ? DARK_C_DEEP : DARK_C_MAIN, ao: 1.05, rx: -0.28,
    })),
    // 後端斜めセレーション（左右4本）
    ...Array.from({ length: 4 }, (_, k) => ([
      { x: -0.044, y: 0.056, z: 0.04 - k * 0.022, w: 0.008, h: 0.056, d: 0.010, color: DARK_C_DEEP, ao: 1.02, rx: 0.24 },
      { x:  0.044, y: 0.056, z: 0.04 - k * 0.022, w: 0.008, h: 0.056, d: 0.010, color: DARK_C_DEEP, ao: 1.02, rx: 0.24 },
    ])).flat(),
    // マズル周囲の二重白紫＆黒斜め枠
    { x: 0, y: 0.056, z: -0.362, w: 0.088, h: 0.084, d: 0.036, color: DARK_C_LIGHT, ao: 1.12 },
    { x: 0, y: 0.056, z: -0.368, w: 0.068, h: 0.068, d: 0.034, color: DARK_C_WHITE, ao: 1.15, rz: Math.PI * 0.25 },
    { x: 0, y: 0.056, z: -0.382, w: 0.040, h: 0.040, d: 0.022, color: DARK_C_VOID, ao: 0.65 },
    // 微細アイアンサイト
    { x: -0.024, y: 0.114, z: 0.042, w: 0.014, h: 0.020, d: 0.028, color: DARK_C_MAIN, ao: 1.08, rx: -0.22 },
    { x:  0.024, y: 0.114, z: 0.042, w: 0.014, h: 0.020, d: 0.028, color: DARK_C_MAIN, ao: 1.08, rx: -0.22 },
    { x:  0.000, y: 0.114, z: -0.33, w: 0.014, h: 0.020, d: 0.022, color: DARK_C_WHITE, ao: 1.15 },
  ];
  slideGroup.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(slideBoxes), armorMat));

  // 半透明の闇外殻（スライド＆フレームを薄く包む黒＆濃紫の斜め外殻）
  const pistolMistBoxes = [
    { x: 0, y: 0.056, z: -0.15, w: 0.106, h: 0.102, d: 0.45, color: DARK_C_VOID, ao: 1.0 },
    { x: 0, y: 0.056, z: -0.15, w: 0.094, h: 0.094, d: 0.42, color: DARK_C_DEEP, ao: 1.0, rz: Math.PI * 0.25 },
  ];
  slideGroup.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(pistolMistBoxes), mistShellMat));

  // 側面＆グリップの細密発光ライン（紫→薄紫→白紫の3層グラデ）
  const lineBoxes = [
    { x: -0.046, y: 0.056, z: -0.17, w: 0.010, h: 0.022, d: 0.25, color: DARK_C_MAIN, ao: 1.0 },
    { x:  0.046, y: 0.056, z: -0.17, w: 0.010, h: 0.022, d: 0.25, color: DARK_C_MAIN, ao: 1.0 },
    { x: -0.048, y: 0.056, z: -0.17, w: 0.006, h: 0.011, d: 0.18, color: DARK_C_WHITE, ao: 1.0 },
    { x:  0.048, y: 0.056, z: -0.17, w: 0.006, h: 0.011, d: 0.18, color: DARK_C_WHITE, ao: 1.0 },
    // スライド後端の斜めルーンアクセント
    { x: -0.045, y: 0.062, z: -0.005, w: 0.010, h: 0.042, d: 0.016, color: DARK_C_LIGHT, ao: 1.0, rx: 0.35 },
    { x:  0.045, y: 0.062, z: -0.005, w: 0.010, h: 0.042, d: 0.016, color: DARK_C_LIGHT, ao: 1.0, rx: 0.35 },
  ];
  slideGroup.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(lineBoxes), glowMat));
  group.add(slideGroup);

  // グリップ側の微細発光ルーン
  const gripGlowBoxes = [
    { x: -0.039, y: -0.068, z: 0.036, w: 0.009, h: 0.022, d: 0.022, color: DARK_C_LIGHT, ao: 1.0, rx: 0.24, rz: 0.35 },
    { x:  0.039, y: -0.068, z: 0.036, w: 0.009, h: 0.022, d: 0.022, color: DARK_C_LIGHT, ao: 1.0, rx: 0.24, rz: -0.35 },
    { x: -0.039, y: -0.118, z: 0.048, w: 0.009, h: 0.018, d: 0.018, color: DARK_C_WHITE, ao: 1.0, rx: 0.24, rz: 0.35 },
    { x:  0.039, y: -0.118, z: 0.048, w: 0.009, h: 0.018, d: 0.018, color: DARK_C_WHITE, ao: 1.0, rx: 0.24, rz: -0.35 },
  ];
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(gripGlowBoxes), glowMat));

  // 3. 銃身周囲を繊細に漂う半透明マイクロキューブ粒子（20個・半透明黒＆濃紫多め）
  const cubeMats = [
    new THREE.MeshBasicMaterial({ color: DARK_C_VOID, transparent: true, opacity: 0.56, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_DEEP, transparent: true, opacity: 0.52, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_MAIN, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_LIGHT, transparent: true, opacity: 0.80, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_WHITE, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false }),
  ];
  const floatCubes = [];
  for (let i = 0; i < 20; i++) {
    const tier = i % 5;
    const m = new THREE.Mesh(DARK_UNIT_BOX, cubeMats[tier]);
    group.add(m);
    floatCubes.push({
      mesh: m,
      phase: (i * 0.137) % 1.0,
      speed: 0.78 + (i % 5) * 0.22,
      xBase: (i % 2 === 0 ? 1 : -1) * (0.056 + (i % 4) * 0.022),
      yBase: -0.05 + (i % 5) * 0.036,
      zBase: 0.06 - (i / 20) * 0.44,
      baseScale: tier === 0 ? 0.028 : (tier === 1 ? 0.024 : (tier === 2 ? 0.019 : (tier === 3 ? 0.014 : 0.010))),
    });
  }

  // 4. ボクセルマズルフラッシュ（斜め交差する微細白紫＆紫キューブ）
  const muzzleGroup = new THREE.Group();
  muzzleGroup.position.set(0, 0.056, -0.43);
  muzzleGroup.visible = false;
  const mfCore = new THREE.Mesh(DARK_UNIT_BOX, new THREE.MeshBasicMaterial({ color: DARK_C_WHITE }));
  mfCore.scale.set(0.06, 0.06, 0.15);
  const mfCrossA = new THREE.Mesh(DARK_UNIT_BOX, new THREE.MeshBasicMaterial({ color: DARK_C_LIGHT, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }));
  mfCrossA.scale.set(0.20, 0.028, 0.04);
  const mfCrossB = new THREE.Mesh(DARK_UNIT_BOX, new THREE.MeshBasicMaterial({ color: DARK_C_MAIN, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  mfCrossB.scale.set(0.028, 0.20, 0.04);
  muzzleGroup.add(mfCore, mfCrossA, mfCrossB);
  group.add(muzzleGroup);

  // リロード演出用：グリップ底へ闇のエネルギーキューブが収束して弾倉を再装填する粒子群（10個）
  const reloadCubes = [];
  const reloadGroup = new THREE.Group();
  reloadGroup.visible = false;
  for (let i = 0; i < 10; i++) {
    const tier = i % 5;
    const rm = new THREE.Mesh(DARK_UNIT_BOX, cubeMats[tier]);
    reloadGroup.add(rm);
    const ang = (i / 10) * Math.PI * 2;
    reloadCubes.push({
      mesh: rm,
      dir: new THREE.Vector3(Math.cos(ang) * 0.24, -0.22 - (i % 3) * 0.06, Math.sin(ang) * 0.22),
      delay: (i / 10) * 0.25,
      baseSize: tier <= 1 ? 0.036 : 0.024,
    });
  }
  group.add(reloadGroup);

  group.scale.setScalar(scale);
  group.userData.slideGroup = slideGroup;
  group.userData.updatePistolVisual = (time, flashRatio = 0, recoilAmt = 0, reloadProg = 0) => {
    // リロード終盤（0.76..0.94）でスライドがガシャッと後退→前進して装填完了を演出！
    let slidePull = recoilAmt * 0.085;
    if (reloadProg > 0.74 && reloadProg < 0.96) {
      const sp = (reloadProg - 0.74) / 0.22;
      slidePull = Math.max(slidePull, Math.sin(sp * Math.PI) * 0.095);
    }
    slideGroup.position.z = slidePull;

    const showReloadFx = reloadProg > 0.14 && reloadProg < 0.80;
    reloadGroup.visible = showReloadFx;
    if (showReloadFx) {
      const rp = (reloadProg - 0.14) / 0.66;
      const gripBottom = new THREE.Vector3(0, -0.19, 0.065);
      for (let i = 0; i < reloadCubes.length; i++) {
        const rc = reloadCubes[i];
        const lp = THREE.MathUtils.clamp((rp - rc.delay) / Math.max(0.1, 1.0 - rc.delay), 0, 1);
        const inv = 1.0 - lp * lp;
        rc.mesh.position.copy(gripBottom).addScaledVector(rc.dir, inv);
        rc.mesh.rotation.set(time * 10 + i, time * 8, lp * 6);
        const sc = rc.baseSize * Math.sin(lp * Math.PI) * 1.35;
        rc.mesh.scale.set(Math.max(0.002, sc), Math.max(0.002, sc), Math.max(0.002, sc));
      }
    }
    muzzleGroup.visible = flashRatio > 0.05;
    if (muzzleGroup.visible) {
      const s = 0.65 + flashRatio * 0.95;
      muzzleGroup.scale.setScalar(s);
      muzzleGroup.rotation.z = time * 24.0;
    }
    for (let i = 0; i < floatCubes.length; i++) {
      const fc = floatCubes[i];
      const p = (time * fc.speed + fc.phase) % 1.0;
      const sc = fc.baseScale * (0.42 + Math.sin(p * Math.PI) * 1.12);
      fc.mesh.position.set(
        fc.xBase + Math.sin(time * 3.8 + i * 1.7) * 0.016,
        fc.yBase + p * 0.15,
        fc.zBase - p * 0.04
      );
      fc.mesh.rotation.set(time * 2.4 + i, time * 1.9 + i * 0.5, p * 2.5);
      fc.mesh.scale.set(sc, sc, sc);
    }
  };
  return group;
}

/**
 * 死神三日月フック中心線のサンプリング（v41：縦に大きく抱え込む死神比率 0.59幅 × 1.01高）
 * - 横長バナナ感を完全排除し、付け根から高く弧を描いて柄側へ鋭く巻き込む象徴的な死神シルエット
 */
function sampleReaperCrescentPoint(t, rootY, rootZ, scaleLen = 1.0, dirSign = -1) {
  const u = 1.0 - t;
  const p0y = rootY;
  const p0z = rootZ;
  const p1y = rootY + 0.34 * scaleLen;
  const p1z = rootZ + dirSign * 0.34 * scaleLen;
  const p2y = rootY - 0.14 * scaleLen;
  const p2z = rootZ + dirSign * 0.84 * scaleLen;
  const p3y = rootY - 0.90 * scaleLen;
  const p3z = rootZ + dirSign * 0.44 * scaleLen;

  const y = (u * u * u) * p0y + 3 * (u * u) * t * p1y + 3 * u * (t * t) * p2y + (t * t * t) * p3y;
  const z = (u * u * u) * p0z + 3 * (u * u) * t * p1z + 3 * u * (t * t) * p2z + (t * t * t) * p3z;
  return [y, z];
}

/**
 * ボクセル世界観統一・シャープ角面（flatShading）死神三日月ブレードを生成（v41）
 * - ツルツルCG板を廃止し、12〜14分割の硬質な多面カット＋斜め面取り黒・濃紫装甲プレートの二重構造
 * - 階段状のギザギザを消しつつ、周囲のボクセル建築・闇ピストルと完全に統一された面感を実現
 */
function buildFacetedReaperBladeLayers({
  segs = 12,
  rootY = 0.62,
  rootZ = -0.02,
  scaleLen = 1.0,
  maxWidth = 0.25,
  halfThick = 0.022,
  dirSign = -1,
  includeSpineArmor = true,
  crumbleAwaken = false,
} = {}) {
  const cVoid  = new THREE.Color(DARK_C_VOID);
  const cDeep  = new THREE.Color(DARK_C_DEEP);
  const cMain  = new THREE.Color(DARK_C_MAIN);
  const cLight = new THREE.Color(DARK_C_LIGHT);
  const cWhite = new THREE.Color(DARK_C_WHITE);

  const buildFacetedGeo = (isMistShell) => {
    const positions = [];
    const colors = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const [oy, oz] = sampleReaperCrescentPoint(t, rootY, rootZ, scaleLen, dirSign);
      const [ny, nz] = sampleReaperCrescentPoint(Math.min(1, t + 0.025), rootY, rootZ, scaleLen, dirSign);
      let ty = ny - oy;
      let tz = nz - oz;
      const tLen = Math.hypot(ty, tz) || 1;
      ty /= tLen;
      tz /= tLen;

      // 弧の内側（刃先側）法線
      let inY = -tz * (-dirSign);
      let inZ =  ty * (-dirSign);
      if (t < 0.55 && inY > 0) {
        inY = -inY;
        inZ = -inZ;
      }

      const widthProfile = t < 0.14
        ? THREE.MathUtils.lerp(0.62, 0.96, t / 0.14)
        : Math.sin(Math.pow(t, 0.68) * Math.PI);
      const w = maxWidth * Math.max(0.02, widthProfile) * (isMistShell ? 1.22 : 1.0);
      const th = halfThick * Math.max(0.10, widthProfile) * (isMistShell ? 2.15 : 1.0);

      // 覚醒時は外殻へ鋭角の揺らぎを入れて制御不能なエネルギー崩壊感を演出
      const jag = (crumbleAwaken && isMistShell)
        ? (darkHash(i, 7.1) - 0.35) * 0.055 * Math.sin(t * Math.PI)
        : 0;

      const backY = oy - inY * jag;
      const backZ = oz - inZ * jag;
      const midY  = oy + inY * (w * 0.42);
      const midZ  = oz + inZ * (w * 0.42);
      const inrY  = oy + inY * (w * 0.75);
      const inrZ  = oz + inZ * (w * 0.75);
      const edgeY = oy + inY * w;
      const edgeZ = oz + inZ * w;

      positions.push(
        0,          backY, backZ,
        -th,        midY,  midZ,
        -th * 0.45, inrY,  inrZ,
        0,          edgeY, edgeZ,
         th * 0.45, inrY,  inrZ,
         th,        midY,  midZ
      );

      const cMid = isMistShell ? cDeep : (t < 0.24 ? cDeep : cMain);
      const cIn  = isMistShell ? cMain : cLight;
      const cTip = isMistShell ? cLight : cWhite;
      colors.push(
        cVoid.r, cVoid.g, cVoid.b,
        cMid.r,  cMid.g,  cMid.b,
        cIn.r,   cIn.g,   cIn.b,
        cTip.r,  cTip.g,  cTip.b,
        cIn.r,   cIn.g,   cIn.b,
        cMid.r,  cMid.g,  cMid.b
      );
    }

    const stride = 6;
    for (let i = 0; i < segs; i++) {
      const a = i * stride;
      const b = (i + 1) * stride;
      for (let k = 0; k < stride; k++) {
        const kn = (k + 1) % stride;
        indices.push(a + k, b + k, b + kn);
        indices.push(a + k, b + kn, a + kn);
      }
    }

    // non-indexed 化して flatShading のシャープなクリスタル角面エッジをパキッと立たせる！
    const indexedGeo = new THREE.BufferGeometry();
    indexedGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    indexedGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    indexedGeo.setIndex(indices);
    const flatGeo = indexedGeo.toNonIndexed();
    indexedGeo.dispose();
    flatGeo.computeVertexNormals();
    return flatGeo;
  };

  // 外背を飾るピストル共通言語の斜め面取り黒・濃紫マイクロボクセル装甲プレート（所々に欠けを入れ不安定さを演出）
  const spineBoxes = [];
  if (includeSpineArmor) {
    const plateCount = crumbleAwaken ? 14 : 11;
    for (let i = 0; i < plateCount; i++) {
      const t0 = (i + 0.15) / (plateCount + 0.5);
      const t1 = (i + 0.92) / (plateCount + 0.5);
      const [y0, z0] = sampleReaperCrescentPoint(t0, rootY, rootZ, scaleLen, dirSign);
      const [y1, z1] = sampleReaperCrescentPoint(t1, rootY, rootZ, scaleLen, dirSign);
      const my = (y0 + y1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const segL = Math.hypot(dy, dz);
      const pitch = Math.atan2(dy, -dz);

      // 輪郭の不安定な欠けアクセント（覚醒時はより大胆に欠け＋外側へ剥離！）
      const h = darkHash(i, 3.7);
      if (crumbleAwaken && h > 0.72 && i > 1) continue;
      if (!crumbleAwaken && h > 0.86 && i > 2 && i < plateCount - 2) continue;

      const taper = Math.sin(Math.pow(t0, 0.65) * Math.PI);
      const plateH = Math.max(0.022, (crumbleAwaken ? 0.072 : 0.056) * (0.45 + 0.65 * taper));
      const plateW = (crumbleAwaken ? 0.056 : 0.044) * (0.55 + 0.55 * taper);

      spineBoxes.push({
        x: 0,
        y: my,
        z: mz,
        w: plateW,
        h: plateH,
        d: segL * 0.94,
        color: i % 3 === 0 ? DARK_C_DEEP : DARK_C_VOID,
        ao: 1.0,
        rx: pitch,
      });

      // ピストルの発光スリットと同じデザインの薄紫アクセント節を背に点在配置
      if (i % 2 === 0 && i < plateCount - 1) {
        spineBoxes.push({
          x: 0,
          y: my,
          z: mz,
          w: plateW * 1.16,
          h: plateH * 0.32,
          d: segL * 0.42,
          color: crumbleAwaken ? DARK_C_WHITE : DARK_C_LIGHT,
          ao: 1.0,
          rx: pitch,
        });
      }
    }
  }

  return {
    coreGeo: buildFacetedGeo(false),
    mistGeo: buildFacetedGeo(true),
    spineGeo: spineBoxes.length > 0 ? mergeOrientedBoxesToGeometry(spineBoxes) : null,
  };
}

/**
 * 闇属性（DARK）右手：死神の闇大鎌（v41：縦長フック三日月 × ボクセル世界観統一角面刃 × 提案Aカウンター刃）
 */
function createDarkScytheRig(scale = 1.0) {
  const group = new THREE.Group();
  const HEAD_Y = 0.62;

  // 1. 高密度マイクロボクセル長柄（1.34m）＆重厚ゴシックヘッド（ピストルと同じ黒・濃紫・薄紫装甲言語）
  const shaftSolidBoxes = [
    { x: 0, y: 0.0, z: 0, w: 0.038, h: 1.34, d: 0.038, color: DARK_C_VOID, ao: 0.94 },
    { x: 0, y: 0.0, z: 0, w: 0.036, h: 1.32, d: 0.036, color: DARK_C_DEEP, ao: 0.96, ry: Math.PI * 0.25 },
    ...Array.from({ length: 9 }, (_, k) => ({
      x: 0, y: -0.48 + k * 0.125, z: 0,
      w: 0.058, h: 0.024, d: 0.058,
      color: k % 3 === 0 ? DARK_C_MAIN : DARK_C_DEEP, ao: 1.04,
      rx: 0.24, ry: k * 0.6, rz: -0.18,
    })),
    // 柄尻の鋭利な死神スパイク
    { x: 0, y: -0.58, z: 0, w: 0.078, h: 0.070, d: 0.078, color: DARK_C_DEEP, ao: 1.02, ry: Math.PI * 0.25 },
    { x: 0, y: -0.66, z: 0, w: 0.050, h: 0.080, d: 0.050, color: DARK_C_VOID, ao: 0.90 },
    { x: 0, y: -0.73, z: 0, w: 0.028, h: 0.068, d: 0.028, color: DARK_C_LIGHT, ao: 1.12, ry: Math.PI * 0.25 },
    // 鎌付け根のゴシックヘッド（大刃＆背面カウンター刃の接合装甲）
    { x: 0, y: HEAD_Y, z: -0.02, w: 0.098, h: 0.17, d: 0.18, color: DARK_C_VOID, ao: 0.95 },
    { x: 0, y: HEAD_Y + 0.02, z: -0.04, w: 0.086, h: 0.145, d: 0.15, color: DARK_C_DEEP, ao: 1.0, rx: 0.32, ry: 0.22 },
    { x: 0, y: HEAD_Y + 0.14, z:  0.03, w: 0.046, h: 0.12, d: 0.085, color: DARK_C_VOID, ao: 0.96, rx: -0.48 },
    { x: 0, y: HEAD_Y + 0.22, z:  0.07, w: 0.026, h: 0.075, d: 0.050, color: DARK_C_DEEP, ao: 1.04, rx: -0.65 },
  ];
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.80, metalness: 0.16, flatShading: true,
  });
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(shaftSolidBoxes), shaftMat));

  // 柄を包む半透明の黒＆濃紫外殻
  const shaftMistBoxes = [
    { x: 0, y: 0.0, z: 0, w: 0.064, h: 1.38, d: 0.064, color: DARK_C_VOID, ao: 1.0, ry: Math.PI * 0.25 },
    { x: 0, y: HEAD_Y + 0.01, z: -0.02, w: 0.126, h: 0.20, d: 0.21, color: DARK_C_DEEP, ao: 1.0, rx: 0.2 },
  ];
  const darkMistMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.44, depthWrite: false,
  });
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(shaftMistBoxes), darkMistMat));

  // 付け根の白紫集中コア（斜め二重キューブ）
  const headCoreInner = new THREE.Mesh(DARK_UNIT_BOX, new THREE.MeshBasicMaterial({ color: DARK_C_WHITE }));
  headCoreInner.position.set(0, HEAD_Y + 0.01, -0.03);
  headCoreInner.scale.set(0.064, 0.064, 0.064);
  const headCoreOuter = new THREE.Mesh(
    DARK_UNIT_BOX,
    new THREE.MeshBasicMaterial({ color: DARK_C_LIGHT, transparent: true, opacity: 0.60, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  headCoreOuter.position.set(0, HEAD_Y + 0.01, -0.03);
  headCoreOuter.scale.set(0.12, 0.12, 0.12);
  group.add(headCoreInner, headCoreOuter);

  // 付け根コアから三日月刃の根元へ脈動して流れ込む「半透明の闇エネルギー脈」
  const veinMat = new THREE.MeshBasicMaterial({
    color: DARK_C_LIGHT,
    transparent: true,
    opacity: 0.64,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const veinNodes = [];
  for (let v = 0; v < 5; v++) {
    const t = v / 4;
    const [vy, vz] = sampleReaperCrescentPoint(t * 0.34, HEAD_Y, -0.02, 1.0, -1);
    const vm = new THREE.Mesh(DARK_UNIT_BOX, veinMat);
    vm.position.set(0, vy, vz);
    vm.rotation.set(t * 0.42, Math.PI * 0.25, 0);
    const s = 0.050 - t * 0.012;
    vm.scale.set(s * 0.85, s * 0.68, s * 2.0);
    group.add(vm);
    veinNodes.push({ mesh: vm, phase: v * 0.72, baseScale: s });
  }

  // 2. ボクセル世界観に完全統一した「角面クリスタル三日月刃＋斜め背装甲」
  const bladeCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.94, side: THREE.DoubleSide,
  });
  const normalMistMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
  });
  const awakenMistMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.54, depthWrite: false, side: THREE.DoubleSide,
  });

  // 背面・逆三日月カウンター刃（角面ボクセルスタイルへ統一）
  const counterBladeGroup = new THREE.Group();
  const counterLayers = buildFacetedReaperBladeLayers({
    segs: 7, rootY: HEAD_Y + 0.03, rootZ: 0.04, scaleLen: 0.30, maxWidth: 0.11, halfThick: 0.015,
    dirSign: 1, includeSpineArmor: false, crumbleAwaken: false,
  });
  // 背面カウンター刃は少し上向きへ反らせる
  counterBladeGroup.position.set(0, 0, 0);
  const counterMeshCore = new THREE.Mesh(counterLayers.coreGeo, bladeCoreMat);
  const counterMeshMist = new THREE.Mesh(counterLayers.mistGeo, normalMistMat);
  counterBladeGroup.add(counterMeshCore, counterMeshMist);
  group.add(counterBladeGroup);

  // 通常刃：縦横バランス抜群（0.59幅 × 1.01高）の深い死神フック三日月（12角面＋斜め背装甲）
  const normalGroup = new THREE.Group();
  const normLayers = buildFacetedReaperBladeLayers({
    segs: 12, rootY: HEAD_Y, rootZ: -0.02, scaleLen: 1.0, maxWidth: 0.25, halfThick: 0.020,
    dirSign: -1, includeSpineArmor: true, crumbleAwaken: false,
  });
  normalGroup.add(new THREE.Mesh(normLayers.coreGeo, bladeCoreMat));
  normalGroup.add(new THREE.Mesh(normLayers.mistGeo, normalMistMat));
  if (normLayers.spineGeo) normalGroup.add(new THREE.Mesh(normLayers.spineGeo, shaftMat));
  group.add(normalGroup);

  // Q覚醒刃：1.20倍の圧倒的死神フック大鎌（14角面＋崩壊背装甲＋うねる紫残像シェル）
  const awakenBladeGroup = new THREE.Group();
  awakenBladeGroup.visible = false;
  const awkLayers = buildFacetedReaperBladeLayers({
    segs: 14, rootY: HEAD_Y, rootZ: -0.02, scaleLen: 1.20, maxWidth: 0.31, halfThick: 0.025,
    dirSign: -1, includeSpineArmor: true, crumbleAwaken: true,
  });
  const awakenCoreMesh = new THREE.Mesh(awkLayers.coreGeo, bladeCoreMat);
  const awakenMistMesh = new THREE.Mesh(awkLayers.mistGeo, awakenMistMat);
  awakenBladeGroup.add(awakenCoreMesh, awakenMistMesh);
  if (awkLayers.spineGeo) awakenBladeGroup.add(new THREE.Mesh(awkLayers.spineGeo, shaftMat));

  const awakenGhostMat = new THREE.MeshBasicMaterial({
    color: DARK_C_MAIN,
    transparent: true,
    opacity: 0.30,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const awakenGhostMesh = new THREE.Mesh(awkLayers.mistGeo, awakenGhostMat);
  awakenGhostMesh.scale.set(1.24, 1.04, 1.04);
  awakenBladeGroup.add(awakenGhostMesh);
  group.add(awakenBladeGroup);

  // 3. 新しい縦長死神フック曲線へ完全同期した44個の半透明ボクセル崩壊粒子
  const pMats = [
    new THREE.MeshBasicMaterial({ color: DARK_C_VOID, transparent: true, opacity: 0.56, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_DEEP, transparent: true, opacity: 0.52, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_MAIN, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_LIGHT, transparent: true, opacity: 0.80, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: DARK_C_WHITE, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false }),
  ];

  const voxelParticles = [];
  for (let i = 0; i < 44; i++) {
    const awakenOnly = i >= 12;
    const tier = i % 5;
    const m = new THREE.Mesh(DARK_UNIT_BOX, pMats[tier]);
    m.visible = !awakenOnly;
    group.add(m);

    const onShaft = i >= 32;
    const tBlade = (i % 16) / 15;
    let bYNorm, bZNorm, bYAwk, bZAwk;
    if (onShaft) {
      bYNorm = -0.52 + ((i - 32) / 12) * 1.12;
      bZNorm = 0.0;
      bYAwk = bYNorm;
      bZAwk = 0.0;
    } else {
      [bYNorm, bZNorm] = sampleReaperCrescentPoint(tBlade, HEAD_Y, -0.02, 1.0, -1);
      [bYAwk, bZAwk] = sampleReaperCrescentPoint(tBlade, HEAD_Y, -0.02, 1.20, -1);
    }

    const baseSize = tier === 0 ? 0.064 : (tier === 1 ? 0.052 : (tier === 2 ? 0.038 : (tier === 3 ? 0.026 : 0.018)));

    voxelParticles.push({
      mesh: m,
      awakenOnly,
      onShaft,
      phase: (i * 0.139) % 1.0,
      speed: (awakenOnly ? 1.12 : 0.62) + (i % 5) * 0.22,
      bYNorm, bZNorm, bYAwk, bZAwk,
      outDirX: (i % 2 === 0 ? 1 : -1) * (0.034 + (i % 4) * 0.026),
      outDirZ: onShaft ? ((i % 2 === 0 ? 1 : -1) * 0.07) : (-0.068 - (i % 4) * 0.032),
      baseSize,
      elongate: (i % 3 === 0) ? 1.45 : 1.0,
    });
  }

  // 一人称両手構え用：左手が柄尻寄りへ自然に添えられるアンカー
  const leftGripAnchor = new THREE.Object3D();
  leftGripAnchor.position.set(0.0, -0.34, 0.02);
  group.add(leftGripAnchor);

  group.scale.setScalar(scale);
  group.userData.leftGripAnchor = leftGripAnchor;
  group.userData.updateScytheVisual = (time, isAwakened, chargeRatio = 0, absorbFlash = 0) => {
    normalGroup.visible = !isAwakened;
    awakenBladeGroup.visible = Boolean(isAwakened);
    counterBladeGroup.scale.setScalar(isAwakened ? 1.18 : 1.0);

    const coreSc = (isAwakened ? 1.45 : 1.0) + chargeRatio * 0.45 + absorbFlash * 1.4 + Math.sin(time * 10.0) * 0.12;
    headCoreInner.scale.setScalar(0.064 * coreSc);
    headCoreInner.rotation.set(time * 3.0, time * 4.5, 0);
    headCoreOuter.scale.setScalar(0.12 * coreSc);
    headCoreOuter.rotation.set(-time * 2.5, -time * 3.8, 0);

    veinMat.opacity = (isAwakened ? 0.82 : 0.52) + chargeRatio * 0.25 + absorbFlash * 0.35;
    for (let v = 0; v < veinNodes.length; v++) {
      const vn = veinNodes[v];
      const pulse = 0.78 + 0.38 * Math.sin(time * (isAwakened ? 14.0 : 7.5) - vn.phase);
      const s = vn.baseScale * pulse * (isAwakened ? 1.25 : 1.0);
      vn.mesh.scale.set(s * 0.85, s * 0.68, s * 2.0);
    }

    normalMistMat.opacity = 0.38 + 0.10 * Math.sin(time * 7.0) + chargeRatio * 0.18;

    if (isAwakened) {
      const jitX = Math.sin(time * 34.0) * 0.004;
      const jitY = Math.cos(time * 29.0) * 0.004;
      awakenCoreMesh.position.set(jitX, jitY, 0);
      awakenMistMesh.position.set(jitX * 1.4, jitY * 1.4, 0);
      awakenMistMat.opacity = 0.48 + 0.14 * Math.sin(time * 12.0) + absorbFlash * 0.25;
      awakenGhostMesh.position.set(
        Math.sin(time * 14.0) * 0.022,
        Math.cos(time * 11.0) * 0.018,
        -0.015
      );
      awakenGhostMat.opacity = 0.24 + 0.18 * Math.sin(time * 13.0) + absorbFlash * 0.42;
    }

    for (let i = 0; i < voxelParticles.length; i++) {
      const vp = voxelParticles[i];
      if (vp.awakenOnly && !isAwakened) {
        vp.mesh.visible = false;
        continue;
      }
      vp.mesh.visible = true;
      const spd = vp.speed * (isAwakened ? 1.35 : 1.0);
      const p = (time * spd + vp.phase) % 1.0;
      const scMul = (isAwakened ? 1.28 : 0.88) * Math.sin(p * Math.PI);
      const s = Math.max(0.003, vp.baseSize * (0.35 + scMul));
      const baseY = isAwakened ? vp.bYAwk : vp.bYNorm;
      const baseZ = isAwakened ? vp.bZAwk : vp.bZNorm;

      vp.mesh.position.set(
        vp.outDirX * (0.4 + p * (isAwakened ? 2.4 : 1.2)) + Math.sin(time * 4.4 + i) * 0.015,
        baseY + p * (isAwakened ? 0.34 : 0.16),
        baseZ + vp.outDirZ * p * (isAwakened ? 2.1 : 1.0)
      );
      vp.mesh.rotation.set(time * 3.2 + i, time * 2.5 + i * 0.7, p * 3.14);
      vp.mesh.scale.set(s, s * vp.elongate, s);
    }
  };
  return group;
}

// 提案A：炎属性 統一5色ボクセル炎パレット（白黄→明橙→朱赤→深紅→黒煙）
const FIRE_C_CORE    = 0xfffbeb; // 白黄：炎の核
const FIRE_C_ORANGE  = 0xfb923c; // 明橙：強い炎
const FIRE_C_RED     = 0xef4444; // 朱赤：燃え盛る炎
const FIRE_C_CRIMSON = 0x991b1b; // 深紅：外殻の紅蓮
const FIRE_C_SMOKE   = 0x1a0d0a; // 黒煙：燃えカス・煙
const FIRE_UNIT_BOX  = new THREE.BoxGeometry(1, 1, 1);

/**
 * 炎属性（FIRE）一人称専用：ボクセル脚＆炎ブーツリグ
 * - ローカル座標：膝が +Y、ブーツが原点付近、足裏が -Y 側、つま先が -Z 側
 * - 1段目は右下→左上へ大きく斜め蹴り上げ、2段目は靴底（足裏）をカメラ正面へドンと突き出す！
 * - RMBチャージ＆突撃時は26個の5色ボクセル炎キューブが足全体を激しく包む
 */
function createFireKickLegRig(pal) {
  const group = new THREE.Group();

  const legBoxes = [
    // 膝下タイツ
    { x: 0, y: 0.34, z: 0.02, w: 0.145, h: 0.34, d: 0.145, color: pal.tights, ao: 0.92 },
    // 折り返しブーツカフス（金〜橙アクセント付き）
    { x: 0, y: 0.17, z: 0.02, w: 0.175, h: 0.085, d: 0.175, color: pal.bootLight, ao: 1.02 },
    { x: 0, y: 0.125, z: 0.02, w: 0.182, h: 0.028, d: 0.182, color: FIRE_C_ORANGE, ao: 1.08 },
    // ブーツ筒＆足甲
    { x: 0, y: 0.04, z: 0.01, w: 0.165, h: 0.16, d: 0.175, color: pal.bootMain, ao: 0.96 },
    { x: 0, y: -0.02, z: -0.10, w: 0.155, h: 0.10, d: 0.16, color: pal.bootMain, ao: 1.0 },
    // 2段目押し蹴りで正面にドーンと見える厚底ボクセルソール（足裏）＋白黄の炎紋様
    { x: 0, y: -0.085, z: -0.055, w: 0.172, h: 0.042, d: 0.30, color: pal.bootSole, ao: 0.85 },
    { x: 0, y: -0.108, z: -0.055, w: 0.115, h: 0.016, d: 0.21, color: FIRE_C_ORANGE, ao: 1.1 },
    { x: 0, y: -0.114, z: -0.055, w: 0.068, h: 0.014, d: 0.13, color: FIRE_C_CORE, ao: 1.15 },
  ];
  const legMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.10,
  });
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(legBoxes), legMat));

  // 足先を包む半透明の炎外殻シェル（チャージ量＆突撃強度に応じて激しく脈動！）
  const flameShellBoxes = [
    { x: 0, y: -0.01, z: -0.06, w: 0.22, h: 0.18, d: 0.36, color: FIRE_C_RED, ao: 1.0 },
    { x: 0, y: -0.01, z: -0.08, w: 0.19, h: 0.16, d: 0.32, color: FIRE_C_ORANGE, ao: 1.0, rz: 0.28 },
  ];
  const flameShellMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const flameShell = new THREE.Mesh(mergeOrientedBoxesToGeometry(flameShellBoxes), flameShellMat);
  group.add(flameShell);

  // 提案A：5色ボクセル炎キューブ粒子群（26個：LMB時は12個、RMBチャージ＆突撃時は全26個が激しく噴出！）
  const fMats = [
    new THREE.MeshBasicMaterial({ color: FIRE_C_CORE, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_ORANGE, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_RED, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_CRIMSON, transparent: true, opacity: 0.68, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_SMOKE, transparent: true, opacity: 0.56, depthWrite: false }),
  ];
  const flameCubes = [];
  for (let i = 0; i < 26; i++) {
    const tier = i % 5;
    const m = new THREE.Mesh(FIRE_UNIT_BOX, fMats[tier]);
    group.add(m);
    flameCubes.push({
      mesh: m,
      heavyOnly: i >= 12,
      phase: (i * 0.143) % 1.0,
      speed: 1.35 + (i % 5) * 0.35,
      ang: (i / 26) * Math.PI * 2,
      rad: 0.08 + (i % 4) * 0.042,
      zOff: 0.04 - (i % 6) * 0.055,
      baseSize: tier === 4 ? 0.074 : (tier === 0 ? 0.036 : 0.054),
    });
  }

  // 提案A：一人称RMBチャージ時の収束炎キューブ＆フルチャージ白黄フラッシュリング
  const fpRingMat = new THREE.MeshBasicMaterial({
    color: FIRE_C_CORE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const fpFlashRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.23, 8), fpRingMat);
  fpFlashRing.position.set(0, -0.02, -0.08);
  fpFlashRing.visible = false;
  group.add(fpFlashRing);

  group.userData.updateFireLeg = (time, intensity = 1.0, isHeavy = false, fullFlash = 0, empowered = false) => {
    const pulse = 0.5 + 0.5 * Math.sin(time * (empowered ? 32.0 : 24.0));
    const empBoost = empowered ? 0.26 : 0;
    flameShellMat.color.setHex(empowered ? 0xfffbeb : 0xffffff);
    fMats[1].color.setHex(empowered ? 0xfef08a : FIRE_C_ORANGE);
    fMats[2].color.setHex(empowered ? 0xfb923c : FIRE_C_RED);
    flameShellMat.opacity = Math.min(0.96, (isHeavy ? 0.52 : 0.28) * intensity + pulse * 0.18 + fullFlash * 0.35 + empBoost);
    flameShell.scale.setScalar(0.95 + (isHeavy ? 0.25 : 0.08) * intensity + pulse * 0.08 + fullFlash * 0.25 + (empowered ? 0.22 : 0));

    if (fullFlash > 0.02) {
      fpFlashRing.visible = true;
      fpRingMat.opacity = Math.min(1, fullFlash * 1.15);
      const rs = 0.8 + (1.0 - fullFlash) * 2.1;
      fpFlashRing.scale.setScalar(rs);
      fpFlashRing.rotation.set(0.3, 0, time * 14.0);
    } else {
      fpFlashRing.visible = false;
    }

    for (let i = 0; i < flameCubes.length; i++) {
      const fc = flameCubes[i];
      if (fc.heavyOnly && !isHeavy) {
        fc.mesh.visible = false;
        continue;
      }
      fc.mesh.visible = true;
      const p = (time * fc.speed * (isHeavy ? 1.45 : 1.0) + fc.phase) % 1.0;
      const env = Math.sin(p * Math.PI);
      const sc = Math.max(0.004, fc.baseSize * (isHeavy ? 1.38 : 0.95) * (0.35 + env * 1.15));
      const a = fc.ang + time * 4.5;
      fc.mesh.position.set(
        Math.cos(a) * fc.rad * (0.8 + p * 0.8),
        -0.06 + p * (isHeavy ? 0.44 : 0.26),
        fc.zOff + Math.sin(a) * fc.rad * 0.6 + p * (isHeavy ? 0.24 : 0.08)
      );
      fc.mesh.rotation.set(time * 6 + i, time * 5, p * 4);
      fc.mesh.scale.set(sc, sc * 1.35, sc);
    }
  };
  return group;
}

/**
 * 提案A：三人称用の5色ボクセル炎オーラ（足ブーツ用＆Eスーパーマン飛行全身用）
 */
function createFireVoxelAuraGroup(cubeCount = 14, radius = 0.22, heightSpan = 0.45) {
  const group = new THREE.Group();
  const fMats = [
    new THREE.MeshBasicMaterial({ color: FIRE_C_CORE, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_ORANGE, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_RED, transparent: true, opacity: 0.80, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_CRIMSON, transparent: true, opacity: 0.62, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: FIRE_C_SMOKE, transparent: true, opacity: 0.50, depthWrite: false }),
  ];
  const cubes = [];
  for (let i = 0; i < cubeCount; i++) {
    const tier = i % 5;
    const m = new THREE.Mesh(FIRE_UNIT_BOX, fMats[tier]);
    group.add(m);
    cubes.push({
      mesh: m,
      phase: (i * 0.137) % 1.0,
      speed: 1.2 + (i % 5) * 0.34,
      ang: (i / cubeCount) * Math.PI * 2,
      rad: radius * (0.55 + (i % 4) * 0.22),
      baseSize: tier === 4 ? 0.11 : (tier === 0 ? 0.055 : 0.082),
    });
  }
  group.userData.updateAura = (time, scaleMul = 1.0, streamBackZ = 0.0, empowered = false) => {
    fMats[1].color.setHex(empowered ? 0xfffbeb : FIRE_C_ORANGE);
    fMats[2].color.setHex(empowered ? 0xfef08a : FIRE_C_RED);
    fMats[3].color.setHex(empowered ? 0xfb923c : FIRE_C_CRIMSON);
    const effScale = empowered ? scaleMul * 1.24 : scaleMul;
    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i];
      const p = (time * c.speed + c.phase) % 1.0;
      const env = Math.sin(p * Math.PI);
      const s = Math.max(0.005, c.baseSize * effScale * (0.3 + env * 1.15));
      const a = c.ang + time * (empowered ? 6.2 : 4.2);
      c.mesh.position.set(
        Math.cos(a) * c.rad * (0.75 + p * 0.65),
        (p - 0.35) * heightSpan * effScale,
        Math.sin(a) * c.rad * 0.75 + p * streamBackZ
      );
      c.mesh.rotation.set(time * 5 + i, time * 4, p * 3.5);
      c.mesh.scale.set(s, s * 1.3, s);
    }
  };
  group.visible = false;
  return group;
}

/**
 * 三人称・炎RMBチャージ専用エフェクト（v44＋提案A）
 * - 上げた蹴り足（右足）を包む多層5色ボクセル爆炎コア＋高速回転する炎キューブ輪
 * - 提案A：周囲から細かい5色ボクセル炎片が蹴り足へ吸い寄せられる収束演出
 * - 提案A：フルチャージ到達（95%以上）瞬間の白黄フラッシュ衝撃リング
 */
function createFireChargeFootAura() {
  const group = new THREE.Group();

  const matCore = new THREE.MeshBasicMaterial({
    color: FIRE_C_CORE, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const matOrange = new THREE.MeshBasicMaterial({
    color: FIRE_C_ORANGE, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const matRed = new THREE.MeshBasicMaterial({
    color: FIRE_C_RED, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const matCrimson = new THREE.MeshBasicMaterial({
    color: FIRE_C_CRIMSON, transparent: true, opacity: 0.62, depthWrite: false,
  });
  const matSmoke = new THREE.MeshBasicMaterial({
    color: FIRE_C_SMOKE, transparent: true, opacity: 0.50, depthWrite: false,
  });
  const paletteMats = [matCore, matOrange, matRed, matCrimson, matSmoke];

  // 1. 多層5色ボクセル爆炎コア（内白黄＋中明橙＋外朱赤の斜め交差キューブ）
  const coreInner = new THREE.Mesh(FIRE_UNIT_BOX, matCore);
  const coreMid = new THREE.Mesh(FIRE_UNIT_BOX, matOrange);
  const coreOuter = new THREE.Mesh(FIRE_UNIT_BOX, matRed);
  group.add(coreInner, coreMid, coreOuter);

  // 2. 蹴り足の周囲を高速回転する8連炎キューブ輪（遠目からもチャージが一目瞭然！）
  const ringGroup = new THREE.Group();
  const ringCubes = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const m = new THREE.Mesh(FIRE_UNIT_BOX, i % 2 === 0 ? matCore : matOrange);
    ringGroup.add(m);
    ringCubes.push({ mesh: m, ang: a });
  }
  group.add(ringGroup);

  // 3. 提案A：周囲から蹴り足へ勢いよく吸い寄せられる14個の5色ボクセル炎片
  const gatherCubes = [];
  for (let i = 0; i < 14; i++) {
    const tier = i % 5;
    const m = new THREE.Mesh(FIRE_UNIT_BOX, paletteMats[tier]);
    group.add(m);
    // フィボナッチ球面分布で全方向から蹴り足へ収束
    const u = ((i + 0.5) / 14) * 2 - 1;
    const th = i * 2.3999632;
    const sp = Math.sqrt(Math.max(0, 1 - u * u));
    gatherCubes.push({
      mesh: m,
      dir: new THREE.Vector3(Math.cos(th) * sp, u, Math.sin(th) * sp).normalize(),
      phase: (i * 0.137) % 1.0,
      speed: 1.45 + (i % 4) * 0.35,
      maxRad: 0.95 + (i % 3) * 0.24,
      baseSize: tier === 4 ? 0.095 : (tier === 0 ? 0.055 : 0.075),
    });
  }

  // 4. 提案A：フルチャージ到達時の白黄＆明橙フラッシュ衝撃リング
  const flashMatA = new THREE.MeshBasicMaterial({
    color: FIRE_C_CORE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const flashMatB = new THREE.MeshBasicMaterial({
    color: FIRE_C_ORANGE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const flashRingA = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.30, 8), flashMatA);
  const flashRingB = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.36, 8), flashMatB);
  flashRingB.rotation.x = Math.PI * 0.5;
  flashRingA.visible = false;
  flashRingB.visible = false;
  group.add(flashRingA, flashRingB);

  group.userData.updateChargeFoot = (time, ratio, fullFlash = 0, empowered = false) => {
    const ch = THREE.MathUtils.clamp(ratio, 0, 1);
    const isFull = ch >= 0.95;
    const pulse = 0.5 + 0.5 * Math.sin(time * ((isFull || empowered) ? 34.0 : 18.0));
    matOrange.color.setHex(empowered ? 0xfffbeb : FIRE_C_ORANGE);
    matRed.color.setHex(empowered ? 0xfef08a : FIRE_C_RED);

    // 多層爆炎コア膨張＆強烈脈動（Q強化中は一段と白熱膨張！）
    const sCore = (0.14 + ch * 0.18) * (1.0 + pulse * (isFull ? 0.32 : 0.16)) * (empowered ? 1.24 : 1.0) + fullFlash * 0.16;
    coreInner.scale.setScalar(sCore);
    coreInner.rotation.set(time * 5.0, time * 7.2, time * 3.5);
    coreMid.scale.setScalar(sCore * 1.45);
    coreMid.rotation.set(-time * 4.4, time * 5.8, -time * 4.0);
    coreOuter.scale.setScalar(sCore * 1.90);
    coreOuter.rotation.set(time * 3.2, -time * 4.6, time * 5.2);

    // 高速回転する炎キューブ輪（チャージが溜まるほど締まりつつ眩しく高速回転！）
    ringGroup.rotation.y = time * (5.5 + ch * 10.0);
    ringGroup.rotation.x = Math.PI * 0.28 + Math.sin(time * 4.5) * 0.2;
    const ringRad = THREE.MathUtils.lerp(0.46, 0.30, ch) + (isFull ? pulse * 0.06 : 0);
    const cubeSz = (0.045 + ch * 0.048) * (isFull ? (1.12 + pulse * 0.22) : 1.0);
    for (let i = 0; i < ringCubes.length; i++) {
      const rc = ringCubes[i];
      rc.mesh.position.set(Math.cos(rc.ang) * ringRad, Math.sin(rc.ang * 2 + time * 8) * 0.04, Math.sin(rc.ang) * ringRad);
      rc.mesh.rotation.set(time * 7 + i, time * 6, rc.ang);
      rc.mesh.scale.set(cubeSz, cubeSz * 1.35, cubeSz);
    }

    // 提案A：周囲からの5色ボクセル炎片収束
    const gSpeedMul = 1.0 + ch * 0.85;
    for (let i = 0; i < gatherCubes.length; i++) {
      const gc = gatherCubes[i];
      const p = (time * gc.speed * gSpeedMul + gc.phase) % 1.0;
      const r = THREE.MathUtils.lerp(gc.maxRad * (0.75 + ch * 0.45), 0.08, Math.pow(p, 1.35));
      const env = Math.sin(p * Math.PI);
      const sz = Math.max(0.005, gc.baseSize * (0.65 + ch * 0.65) * (0.3 + env * 1.15));
      gc.mesh.position.copy(gc.dir).multiplyScalar(r);
      gc.mesh.rotation.set(time * 8 + i, time * 6, p * 5);
      gc.mesh.scale.set(sz * 0.85, sz * 1.55, sz * 0.85);
    }

    // 提案A：フルチャージ到達時の衝撃リングフラッシュ
    if (fullFlash > 0.02) {
      flashRingA.visible = true;
      flashRingB.visible = true;
      const expand = 0.75 + (1.0 - fullFlash) * 3.1;
      flashRingA.scale.setScalar(expand);
      flashRingB.scale.setScalar(expand * 1.15);
      flashRingA.rotation.z = time * 12.0;
      flashRingB.rotation.z = -time * 10.0;
      flashMatA.opacity = Math.min(1, fullFlash * 1.2);
      flashMatB.opacity = Math.min(0.95, fullFlash * 1.05);
    } else {
      flashRingA.visible = false;
      flashRingB.visible = false;
    }
  };

  group.visible = false;
  return group;
}


function createCoiledNeckSnakeRig(themeHex) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.16,
    flatShading: true,
  });
  const boxes = [];
  // 首〜肩を滑らかに巻く16節の八角断面大蛇（45度重ね＆鱗段差・原色パーツなし）
  const ringSegs = 16;
  for (let i = 0; i < ringSegs; i++) {
    const a = (i / ringSegs) * Math.PI * 2;
    const r = 0.255 + Math.sin(a * 3) * 0.008;
    const bx = Math.sin(a) * r;
    const bz = Math.cos(a) * r;
    const by = Math.sin(a * 2) * 0.026;
    const isBand = i % 2 === 0;
    boxes.push({
      x: bx, y: by, z: bz,
      w: 0.095, h: 0.088, d: 0.12,
      color: isBand ? 0x164e2e : 0x1e3f28,
      ao: 0.96,
      ry: a,
    });
    boxes.push({
      x: bx, y: by, z: bz,
      w: 0.080, h: 0.080, d: 0.115,
      color: i % 3 === 0 ? 0x0d2818 : 0x2d6a42,
      ao: 0.92,
      ry: a,
      rz: Math.PI * 0.25,
    });
    boxes.push({
      x: bx * 1.05, y: by + 0.044, z: bz * 1.05,
      w: 0.048, h: 0.024, d: 0.07,
      color: isBand ? 0x4ade80 : 0x184b2c,
      ao: 1.10,
      ry: a,
    });
  }
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(boxes), mat));

  // 右肩の前へそっと鎌首をもたげる高密度リアル三角形蛇頭（眉鱗・縦瞳孔黄金眼・二股舌）
  const headPivot = new THREE.Group();
  headPivot.position.set(0.24, 0.06, -0.18);
  const headBoxes = [
    { x: -0.05, y: 0.02, z: -0.04, w: 0.09, h: 0.08, d: 0.14, color: 0x133822, ao: 0.96, ry: 0.24 },
    { x:  0.05, y: 0.02, z: -0.04, w: 0.09, h: 0.08, d: 0.14, color: 0x133822, ao: 0.96, ry: -0.24 },
    { x: 0, y: 0.03, z: -0.08, w: 0.12, h: 0.08, d: 0.18, color: 0x184b2c, ao: 1.02 },
    { x: 0, y: 0.02, z: -0.20, w: 0.09, h: 0.065, d: 0.12, color: 0x1f5f38, ao: 1.04 },
    { x: -0.06, y: 0.065, z: -0.13, w: 0.04, h: 0.025, d: 0.08, color: 0x0f2d1b, ao: 0.95 },
    { x:  0.06, y: 0.065, z: -0.13, w: 0.04, h: 0.025, d: 0.08, color: 0x0f2d1b, ao: 0.95 },
    { x: -0.062, y: 0.042, z: -0.14, w: 0.032, h: 0.034, d: 0.04, color: 0xfacc15, ao: 1.45 },
    { x:  0.062, y: 0.042, z: -0.14, w: 0.032, h: 0.034, d: 0.04, color: 0xfacc15, ao: 1.45 },
    { x: 0, y: -0.015, z: -0.28, w: 0.018, h: 0.012, d: 0.09, color: 0xdc2626, ao: 1.25 },
    { x: -0.016, y: -0.015, z: -0.34, w: 0.012, h: 0.010, d: 0.06, color: 0xef4444, ao: 1.3, ry: 0.26 },
    { x:  0.016, y: -0.015, z: -0.34, w: 0.012, h: 0.010, d: 0.06, color: 0xef4444, ao: 1.3, ry: -0.26 },
  ];
  headPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(headBoxes), mat));
  group.add(headPivot);

  group.userData.headPivot = headPivot;
  return group;
}

function createFpGorillaArmRig(side, themeHex) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.05,
    flatShading: true,
  });

  // 毛並み（暗黒〜銀灰）と皮膚（暗褐灰）の質感差＋前腕の筋肉隆起＋指節1本ずつ造形した超重量級ゴリラ拳
  const boxes = [
    // 極太の前腕（多層毛並み＋筋肉の張り出し）
    { x: 0, y: -0.06, z: 0.22, w: 0.29, h: 0.26, d: 0.48, color: 0x181b21, ao: 0.96 },
    { x: side * 0.08, y: 0.02, z: 0.24, w: 0.18, h: 0.22, d: 0.44, color: 0x262a33, ao: 1.0, rz: side * -0.16 },
    { x: -side * 0.06, y: -0.08, z: 0.20, w: 0.16, h: 0.18, d: 0.42, color: 0x13161b, ao: 0.90 },
    // シルバーバックの銀毛ハイライト（前腕外縁に自然なグラデーション）
    { x: side * 0.11, y: 0.07, z: 0.28, w: 0.12, h: 0.10, d: 0.36, color: 0x64748b, ao: 1.04 },
    { x: side * 0.06, y: 0.09, z: 0.16, w: 0.14, h: 0.08, d: 0.26, color: 0x475569, ao: 1.0 },
    // 手首の太い腱と剛毛カフス
    { x: 0, y: -0.04, z: -0.03, w: 0.27, h: 0.24, d: 0.14, color: 0x1e222a, ao: 0.96 },
    { x: 0, y: 0.05, z: -0.02, w: 0.22, h: 0.08, d: 0.12, color: 0x333945, ao: 1.02 },
    // 巨大なゴリラの拳（暗褐灰の分厚い皮膚質感：手甲・中手骨・手のひら）
    { x: 0, y: -0.02, z: -0.20, w: 0.32, h: 0.27, d: 0.26, color: 0x2a2727, ao: 1.0 },
    { x: 0, y: 0.07, z: -0.18, w: 0.28, h: 0.10, d: 0.24, color: 0x211e1e, ao: 0.96 },
    { x: 0, y: -0.12, z: -0.21, w: 0.26, h: 0.09, d: 0.22, color: 0x3d3635, ao: 0.94 },
    // 隆起した4つのナックル＆1本ずつ造形した極太指節（第1・第2関節の折り曲げ）
    ...[-0.105, -0.035, 0.035, 0.105].flatMap((fx, idx) => [
      { x: fx, y: 0.055, z: -0.34, w: 0.062, h: 0.12, d: 0.085, color: 0x3a3535, ao: 1.06 + (idx === 1 || idx === 2 ? 0.04 : 0) },
      { x: fx, y: -0.045, z: -0.37, w: 0.058, h: 0.11, d: 0.075, color: 0x2c2828, ao: 0.98, rx: 0.28 },
      { x: fx, y: -0.115, z: -0.32, w: 0.054, h: 0.07, d: 0.08, color: 0x221f1f, ao: 0.90, rx: 0.85 },
    ]),
    // 太く力強い親指（付け根＋末節＋爪）
    { x: -side * 0.17, y: 0.02, z: -0.19, w: 0.10, h: 0.12, d: 0.15, color: 0x363131, ao: 1.02, rz: side * 0.32 },
    { x: -side * 0.14, y: -0.05, z: -0.30, w: 0.085, h: 0.09, d: 0.12, color: 0x2a2626, ao: 0.96, ry: side * -0.45 },
  ];
  group.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(boxes), mat));
  group.scale.setScalar(1.22);
  group.visible = false;
  return group;
}

function createTpGorillaRig(themeHex) {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.05,
    flatShading: true,
  });

  // 全高約 4.44m（基準2.88m × 1.54倍）の超巨大シルバーバック・ゴリラ高密度造形（約140キューブ級）
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.15, 0);
  root.add(torsoPivot);

  const torsoBoxes = [
    // コア胴体＋広背筋の張り出し
    { x: 0, y: 0.56, z: -0.06, w: 1.48, h: 1.06, d: 0.94, color: 0x171a20, ao: 0.96 },
    { x: -0.66, y: 0.66, z: 0.02, w: 0.36, h: 0.86, d: 0.78, color: 0x1e222a, ao: 0.95, rz: 0.12 },
    { x:  0.66, y: 0.66, z: 0.02, w: 0.36, h: 0.86, d: 0.78, color: 0x1e222a, ao: 0.95, rz: -0.12 },
    // 盛り上がった左右の大胸筋プレート＆胸骨の谷間
    { x: -0.34, y: 0.68, z: -0.52, w: 0.58, h: 0.44, d: 0.22, color: 0x2b2829, ao: 1.04, ry: -0.12 },
    { x:  0.34, y: 0.68, z: -0.52, w: 0.58, h: 0.44, d: 0.22, color: 0x2b2829, ao: 1.04, ry:  0.12 },
    // 重厚な腹筋＆丸く厚い腹部
    { x: 0, y: 0.28, z: -0.48, w: 0.96, h: 0.46, d: 0.24, color: 0x252325, ao: 0.98 },
    { x: -0.22, y: 0.34, z: -0.57, w: 0.34, h: 0.18, d: 0.10, color: 0x332f30, ao: 1.02 },
    { x:  0.22, y: 0.34, z: -0.57, w: 0.34, h: 0.18, d: 0.10, color: 0x332f30, ao: 1.02 },
    { x: -0.20, y: 0.15, z: -0.55, w: 0.32, h: 0.16, d: 0.10, color: 0x2e2a2b, ao: 0.96 },
    { x:  0.20, y: 0.15, z: -0.55, w: 0.32, h: 0.16, d: 0.10, color: 0x2e2a2b, ao: 0.96 },
    // 僧帽筋の巨大な肩山＆首の太い筋肉
    { x: 0, y: 1.12, z: 0.04, w: 1.32, h: 0.36, d: 0.78, color: 0x232730, ao: 1.0, rx: 0.12 },
    { x: 0, y: 1.24, z: -0.06, w: 0.88, h: 0.24, d: 0.56, color: 0x1b1e25, ao: 0.98 },
    // 自然な多段階グラデーションのシルバーバック（肩〜背中〜腰の銀白毛並み）
    { x: 0, y: 0.96, z: 0.34, w: 1.24, h: 0.40, d: 0.28, color: 0x64748b, ao: 1.04 },
    { x: 0, y: 0.62, z: 0.40, w: 1.32, h: 0.54, d: 0.28, color: 0x94a3b8, ao: 1.08 },
    { x: 0, y: 0.24, z: 0.38, w: 1.20, h: 0.42, d: 0.26, color: 0x7c8b9e, ao: 1.02 },
    { x: -0.52, y: 0.58, z: 0.34, w: 0.34, h: 0.68, d: 0.24, color: 0x64748b, ao: 0.98, ry: -0.20 },
    { x:  0.52, y: 0.58, z: 0.34, w: 0.34, h: 0.68, d: 0.24, color: 0x64748b, ao: 0.98, ry:  0.20 },
    // 腰〜骨盤の毛並み
    { x: 0, y: -0.10, z: 0.04, w: 1.22, h: 0.46, d: 0.86, color: 0x14171c, ao: 0.90 },
    { x: 0, y: -0.04, z: 0.36, w: 0.96, h: 0.34, d: 0.24, color: 0x475569, ao: 0.96 },
  ];
  torsoPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(torsoBoxes), mat));

  // リアルなシルバーバック頭骨（隆起した矢状稜・深く窪んだ眼窩＆厚い眉庇・幅広鼻・大顎＆犬歯）
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.32, -0.36);
  const headBoxes = [
    { x: 0, y: 0.14, z: 0.02, w: 0.64, h: 0.60, d: 0.64, color: 0x181b21, ao: 0.98 },
    // 頭頂の矢状稜（ゴリラ特有の盛り上がった頭頂骨）
    { x: 0, y: 0.46, z: 0.08, w: 0.46, h: 0.20, d: 0.50, color: 0x1e222a, ao: 1.0 },
    { x: 0, y: 0.58, z: 0.12, w: 0.30, h: 0.12, d: 0.36, color: 0x292e38, ao: 1.02 },
    // 張り出した重厚な眉庇＆左右こめかみ毛束
    { x: 0, y: 0.24, z: -0.34, w: 0.62, h: 0.14, d: 0.22, color: 0x262426, ao: 1.04 },
    { x: -0.34, y: 0.06, z: -0.06, w: 0.14, h: 0.42, d: 0.40, color: 0x232730, ao: 0.96 },
    { x:  0.34, y: 0.06, z: -0.06, w: 0.14, h: 0.42, d: 0.40, color: 0x232730, ao: 0.96 },
    // 深く窪んだ眼窩＆鋭い野獣の眼光
    { x: -0.17, y: 0.14, z: -0.34, w: 0.16, h: 0.12, d: 0.10, color: 0x0b0c10, ao: 0.80 },
    { x:  0.17, y: 0.14, z: -0.34, w: 0.16, h: 0.12, d: 0.10, color: 0x0b0c10, ao: 0.80 },
    { x: -0.17, y: 0.14, z: -0.38, w: 0.095, h: 0.065, d: 0.05, color: 0xfef08a, ao: 1.55 },
    { x:  0.17, y: 0.14, z: -0.38, w: 0.095, h: 0.065, d: 0.05, color: 0xfef08a, ao: 1.55 },
    // 幅広の鼻＆鼻孔＆上唇の立体造形
    { x: 0, y: 0.02, z: -0.36, w: 0.42, h: 0.22, d: 0.24, color: 0x2e2a2b, ao: 1.02 },
    { x: 0, y: 0.04, z: -0.47, w: 0.26, h: 0.12, d: 0.08, color: 0x3a3536, ao: 1.05 },
    { x: -0.07, y: 0.02, z: -0.50, w: 0.06, h: 0.05, d: 0.04, color: 0x0d0e12, ao: 0.80 },
    { x:  0.07, y: 0.02, z: -0.50, w: 0.06, h: 0.05, d: 0.04, color: 0x0d0e12, ao: 0.80 },
    // 上顎の鋭い大犬歯×2
    { x: -0.14, y: -0.14, z: -0.42, w: 0.06, h: 0.12, d: 0.06, color: 0xf8fafc, ao: 1.30 },
    { x:  0.14, y: -0.14, z: -0.42, w: 0.06, h: 0.12, d: 0.06, color: 0xf8fafc, ao: 1.30 },
    // 小さな耳
    { x: -0.38, y: 0.14, z: 0.04, w: 0.09, h: 0.16, d: 0.12, color: 0x2e2a2b, ao: 0.94 },
    { x:  0.38, y: 0.14, z: 0.04, w: 0.09, h: 0.16, d: 0.12, color: 0x2e2a2b, ao: 0.94 },
  ];
  headPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(headBoxes), mat));

  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, -0.16, -0.18);
  const jawBoxes = [
    { x: 0, y: -0.07, z: -0.16, w: 0.44, h: 0.18, d: 0.36, color: 0x262426, ao: 0.95 },
    { x: 0, y: 0.01, z: -0.14, w: 0.32, h: 0.05, d: 0.28, color: 0x7f1d1d, ao: 1.02 },
    { x: -0.13, y: 0.06, z: -0.28, w: 0.06, h: 0.11, d: 0.06, color: 0xffffff, ao: 1.30 },
    { x:  0.13, y: 0.06, z: -0.28, w: 0.06, h: 0.11, d: 0.06, color: 0xffffff, ao: 1.30 },
  ];
  jawPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(jawBoxes), mat));
  headPivot.add(jawPivot);
  torsoPivot.add(headPivot);

  // 極太の多層2関節ゴリラ剛腕（三角筋・上腕二頭筋・極太前腕・巨大5指拳）
  const buildArm = (side) => {
    const shPivot = new THREE.Group();
    shPivot.position.set(side * 0.96, 0.94, -0.06);
    const upperBoxes = [
      { x: side * 0.08, y: -0.12, z: 0, w: 0.62, h: 0.50, d: 0.60, color: 0x1e222a, ao: 0.98 },
      { x: side * 0.16, y: -0.04, z: 0.12, w: 0.44, h: 0.36, d: 0.42, color: 0x64748b, ao: 1.04 },
      { x: side * 0.08, y: -0.46, z: -0.04, w: 0.54, h: 0.52, d: 0.54, color: 0x181b21, ao: 0.96 },
      { x: side * 0.06, y: -0.42, z: -0.22, w: 0.36, h: 0.36, d: 0.24, color: 0x262a33, ao: 1.02 },
    ];
    shPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(upperBoxes), mat));

    const elPivot = new THREE.Group();
    elPivot.position.set(side * 0.08, -0.74, 0);
    const foreBoxes = [
      { x: 0, y: -0.38, z: -0.06, w: 0.58, h: 0.82, d: 0.60, color: 0x1e222a, ao: 0.98 },
      { x: side * 0.14, y: -0.32, z: 0.04, w: 0.34, h: 0.64, d: 0.44, color: 0x475569, ao: 1.02 },
      // 巨大な拳（皮膚質感＋ナックル段差＋親指）
      { x: 0, y: -0.92, z: -0.10, w: 0.62, h: 0.44, d: 0.62, color: 0x2d292a, ao: 1.02 },
      { x: 0, y: -1.04, z: -0.34, w: 0.56, h: 0.24, d: 0.20, color: 0x3b3636, ao: 1.06 },
      { x: -side * 0.32, y: -0.88, z: -0.14, w: 0.18, h: 0.22, d: 0.28, color: 0x363131, ao: 1.0, rz: side * 0.30 },
    ];
    elPivot.add(new THREE.Mesh(mergeOrientedBoxesToGeometry(foreBoxes), mat));
    shPivot.add(elPivot);
    torsoPivot.add(shPivot);
    return { shPivot, elPivot };
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // どっしり力強いゴリラ脚（大腿＋膝＋下腿＋広い足裏）
  const legGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.24, z: 0.02, w: 0.58, h: 0.54, d: 0.62, color: 0x1a1e25, ao: 0.96 },
    { x: 0, y: -0.66, z: -0.02, w: 0.48, h: 0.48, d: 0.50, color: 0x15181e, ao: 0.92 },
    { x: 0, y: -0.98, z: -0.10, w: 0.54, h: 0.22, d: 0.72, color: 0x2e2a2b, ao: 0.98 },
  ]);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.44, -0.12, 0.08);
  leftLeg.add(new THREE.Mesh(legGeo, mat));
  torsoPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.44, -0.12, 0.08);
  rightLeg.add(new THREE.Mesh(legGeo, mat));
  torsoPivot.add(rightLeg);

  // 控えめな自色マイクロボクセル・ウィスプ（原色ベルト／タスキを撤廃し、淡いオーラで敵味方を識別！）
  const wispGeo = new THREE.BoxGeometry(1, 1, 1);
  const wispMat = new THREE.MeshBasicMaterial({
    color: themeHex,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const wispGroup = new THREE.Group();
  const wisps = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(wispGeo, wispMat);
    const sz = 0.075 + (i % 4) * 0.02;
    m.scale.setScalar(sz);
    wispGroup.add(m);
    wisps.push({ mesh: m, ang: (i / 12) * Math.PI * 2, sp: 0.85 + (i % 5) * 0.18, ph: i * 1.13, sz });
  }
  root.add(wispGroup);

  const updateWisps = (t) => {
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      const a = w.ang + t * w.sp;
      w.mesh.position.set(
        Math.cos(a) * (1.35 + (i % 3) * 0.20),
        1.45 + Math.sin(t * 1.8 + w.ph) * 0.95,
        Math.sin(a) * (1.15 + (i % 3) * 0.18)
      );
      w.mesh.rotation.set(t * 1.4 + w.ph, t * 1.9, w.ph);
    }
  };

  // 全高約 4.44m（通常キャラ1.74mの約2.55倍！）へ超巨大化！
  root.scale.setScalar(1.54);
  root.visible = false;
  return { root, torsoPivot, headPivot, jawPivot, leftArm, rightArm, leftLeg, rightLeg, mat, updateWisps };
}

export class FirstPersonMagicRig {
  constructor(camera, theme = 'blue') {
    this.root = new THREE.Group();
    camera.add(this.root);

    this.theme = MAGE_PALETTES[theme] ? theme : 'blue';
    this.pal = MAGE_PALETTES[this.theme];

    // 視認性改善：両手を少し外側かつ低めに構え、画面中央の視界を広く開ける
    this.leftPivot = new THREE.Group();
    this.leftPivot.position.set(-0.62, -0.50, -0.56);
    this.root.add(this.leftPivot);

    this.rightPivot = new THREE.Group();
    this.rightPivot.position.set(0.62, -0.50, -0.56);
    this.root.add(this.rightPivot);

    this.leftSleeveMesh = null;
    this.rightSleeveMesh = null;

    this.leftCastCircle = createMagicCircleGroup(this.pal.magicMid, 0.17);
    this.leftCastCircle.position.set(0.03, 0.05, -0.17);
    this.leftCastCircle.visible = false;
    this.leftPivot.add(this.leftCastCircle);

    this.leftFlameOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.055, 0),
      new THREE.MeshBasicMaterial({
        color: this.pal.magicCore,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.leftFlameOrb.position.set(0.03, 0.05, -0.16);
    this.leftPivot.add(this.leftFlameOrb);

    this.chargeCoreMat = new THREE.MeshBasicMaterial({
      color: this.pal.magicCore,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.chargeCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), this.chargeCoreMat);
    this.chargeCore.position.set(-0.04, 0.06, -0.2);
    this.rightPivot.add(this.chargeCore);

    // チャージ魔法陣をやや小ぶりにして照準周りの視認性を確保
    this.chargeCircle = createMagicCircleGroup(this.pal.magicMid, 0.19);
    this.chargeCircle.position.set(-0.02, 0.05, -0.24);
    this.chargeCircle.scale.setScalar(0.001);
    this.rightPivot.add(this.chargeCircle);

    this.chargeCircleOuter = createMagicCircleGroup(this.pal.sparkHex, 0.14);
    this.chargeCircleOuter.position.set(-0.02, 0.05, -0.30);
    this.chargeCircleOuter.scale.setScalar(0.001);
    this.rightPivot.add(this.chargeCircleOuter);

    this.barrierShield = createMagicCircleGroup(this.pal.magicMid, 0.44);
    this.barrierShield.position.set(0, -0.02, -0.62);
    this.barrierShield.visible = false;
    this.root.add(this.barrierShield);

    // 岩属性RMB用：右手に纏う巨大ボクセル岩グローブ（プレイヤー色ルーン発光付き）
    this.fpRockGlove = createRockGloveMesh(this.pal.magicMid);
    this.fpRockGlove.position.set(-0.04, 0.04, -0.14);
    this.rightPivot.add(this.fpRockGlove);

    // 森属性専用：右手に構える大型ボクセル長弓（案①斜めハンター構え28度・約1.45倍大型化）
    this.fpForestBow = createForestBowRig(this.pal.magicMid);
    this.fpForestBow.position.set(-0.04, 0.04, -0.14);
    this.fpForestBow.rotation.set(0.05, 0.14, -0.49);
    this.fpForestBow.scale.setScalar(1.22);
    this.rightPivot.add(this.fpForestBow);

    // 風属性専用（提案A）：両手首に纏う回転気流リング＆RMB横広三日月チャージ刃
    this.fpWindRingL = createWindWristRing(this.pal.magicMid);
    this.fpWindRingL.position.set(0, 0.01, -0.02);
    this.leftPivot.add(this.fpWindRingL);

    this.fpWindRingR = createWindWristRing(this.pal.magicMid);
    this.fpWindRingR.position.set(0, 0.01, -0.02);
    this.rightPivot.add(this.fpWindRingR);

    this.fpWindChargeArc = createWindChargeArc(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    this.fpWindChargeArc.position.set(-0.08, 0.06, -0.22);
    this.rightPivot.add(this.fpWindChargeArc);

    // 氷属性専用（v30）：持ち手までハッキリ見える反り氷日本刀＋左下黒漆鞘＋納刀時表示刀＋左手クナイ＆氷鉤クロウ
    this.fpIceKatana = createIceKatanaRig(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    // 右手が柄の鍔元をしっかり握り、持ち手（黒柄＆柄頭宝石）までカメラ内に映る位置
    this.fpIceKatana.position.set(-0.04, 0.14, -0.11);
    this.fpIceKatana.rotation.set(-0.22, 0.16, 0.34);
    this.fpIceKatana.scale.setScalar(0.76);
    this.rightPivot.add(this.fpIceKatana);

    // 画面左下隅の忍者鞘ピボット（長い鞘本体は左下後方へ逃がし、柄＆雪結晶鍔＆鞘口だけ控えめに覗く配置）
    this.fpIceSayaPivot = new THREE.Group();
    this.fpIceSayaPivot.position.set(-0.74, -0.43, -0.60);
    this.fpIceSayaPivot.rotation.set(-1.12, -0.18, 2.66);
    this.root.add(this.fpIceSayaPivot);

    this.fpIceSaya = createIceSayaRig(this.pal.magicMid);
    this.fpIceSaya.scale.setScalar(0.60);
    this.fpIceSayaPivot.add(this.fpIceSaya);

    // 納刀時に鞘口から柄と鍔だけが覗く氷刀（納刀中は刀身・白玉を非表示にして鞘貫通を完全防止）
    this.fpIceSheathedKatana = createIceKatanaRig(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    this.fpIceSheathedKatana.scale.setScalar(0.60);
    this.fpIceSheathedKatana.position.set(0, 0.0, 0);
    this.fpIceSayaPivot.add(this.fpIceSheathedKatana);

    this.fpIceKunai = createIceKunaiHandRig(this.pal.magicMid);
    this.fpIceKunai.position.set(0.02, 0.03, -0.16);
    this.leftPivot.add(this.fpIceKunai);

    this.fpIceHookClaw = createIceHookClawRig(this.pal.magicMid, this.pal.magicCore);
    this.fpIceHookClaw.position.set(0.02, 0.03, -0.20);
    this.leftPivot.add(this.fpIceHookClaw);

    // 雷属性専用（v32）：右手に持つ前後対称ロングビリビリ雷槍（通常1.54m・Qバフ時はショート1.08mへ動的切替）
    this.fpLightningSpear = createDynamicLightningSpearRig(this.theme, {
      length: 1.54,
      thicknessScale: 0.48,
      segs: 14,
    });
    this.fpLightningSpear.position.set(-0.02, 0.08, -0.14);
    // Z軸に沿った長い雷槍を右外側で縦〜斜め前に構え、槍感と中央視界の広さを両立
    this.fpLightningSpear.rotation.set(1.24, 0.06, 0.12);
    this.fpLightningSpear.visible = false;
    this.rightPivot.add(this.fpLightningSpear);

    // 闇属性専用（v38）：左手・闇のピストル＆右手・闇の大鎌（肘を軽く曲げた自然なFPS位置へ調整）
    this.fpDarkPistol = createDarkPistolRig(1.04);
    this.fpDarkPistol.position.set(0.01, 0.05, -0.06);
    this.fpDarkPistol.visible = false;
    this.leftPivot.add(this.fpDarkPistol);

    // 死神大鎌（v41大型化）：1.05スケールで画面右〜上部に巨大な三日月の全身が大迫力で映える！
    this.fpDarkScythe = createDarkScytheRig(1.05);
    this.fpDarkScythe.position.set(0.0, 0.04, -0.02);
    this.fpDarkScythe.rotation.set(0.0, 0.0, 0.0);
    this.fpDarkScythe.visible = false;
    this.rightPivot.add(this.fpDarkScythe);

    this.darkPistolFlashTimer = 0;
    this.darkSlashTimer = 0;
    this.darkSlashDuration = 0.28;
    this.darkSlashStep = 1;
    this.darkSlashIsCharge = false;

    // 提案A：Q覚醒発動時に左手ピストルが5色ボクセルへ分解し右手の大鎌へ吸い込まれる吸収演出
    this.darkAbsorbTimer = 0;
    this.darkAbsorbDuration = 0.44;
    this.darkAbsorbGroup = new THREE.Group();
    this.darkAbsorbGroup.visible = false;
    this.darkAbsorbCubes = [];
    const absColors = [DARK_C_VOID, DARK_C_DEEP, DARK_C_MAIN, DARK_C_LIGHT, DARK_C_WHITE];
    for (let i = 0; i < 18; i++) {
      const col = absColors[i % absColors.length];
      const isAdd = (i % 5) >= 2;
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: isAdd ? 0.94 : 0.90,
        blending: isAdd ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(DARK_UNIT_BOX, mat);
      this.darkAbsorbGroup.add(m);
      this.darkAbsorbCubes.push({
        mesh: m,
        delay: (i / 18) * 0.22,
        startOff: new THREE.Vector3((darkHash(i, 1) - 0.5) * 0.16, (darkHash(i, 2) - 0.5) * 0.14, (darkHash(i, 3) - 0.5) * 0.24),
        arcLift: 0.10 + darkHash(i, 4) * 0.24,
        arcDepth: -0.08 - darkHash(i, 5) * 0.18,
        baseSize: (i % 5) <= 1 ? 0.048 : 0.032,
      });
    }
    this.root.add(this.darkAbsorbGroup);

    // 提案A：武器切替時（ピストル⇔大鎌⇔ブラックホール）の「闇ボクセル霧散＆具現化」演出（0.15秒）
    this._prevDarkWeaponMode = 'none';
    this.darkSwitchTimer = 0;
    this.darkSwitchDuration = 0.16;
    this.darkSwitchFromPos = new THREE.Vector3(-0.34, -0.34, -0.40);
    this.darkSwitchToPos = new THREE.Vector3(0.64, -0.26, -0.84);
    this.darkSwitchHasFrom = false;
    this.darkSwitchHasTo = false;
    this.darkSwitchGroup = new THREE.Group();
    this.darkSwitchGroup.visible = false;
    this.darkSwitchCubes = [];
    for (let i = 0; i < 24; i++) {
      const col = absColors[i % absColors.length];
      const isAdd = (i % 5) >= 2;
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: isAdd ? 0.92 : 0.78,
        blending: isAdd ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(DARK_UNIT_BOX, mat);
      this.darkSwitchGroup.add(m);
      this.darkSwitchCubes.push({
        mesh: m,
        isConverge: i >= 12, // 0..11: 旧武器から外へ霧散 / 12..23: 新武器へ内向きに収束具現化
        dir: new THREE.Vector3(
          (darkHash(i, 11) - 0.5) * 2.0,
          (darkHash(i, 17) - 0.5) * 2.0,
          (darkHash(i, 23) - 0.5) * 2.0
        ).normalize(),
        radius: 0.14 + darkHash(i, 29) * 0.24,
        baseSize: (i % 5) <= 1 ? 0.042 : 0.028,
      });
    }
    this.root.add(this.darkSwitchGroup);

    // 炎属性専用（v39）：一人称キック脚リグ＆Eスーパーマン飛行用の両手炎ジェットオーラ
    this.fpFireLegPivot = new THREE.Group();
    this.fpFireLegPivot.position.set(0.32, -0.78, -0.52);
    this.fpFireLegPivot.visible = false;
    this.fpFireLeg = createFireKickLegRig(this.pal);
    this.fpFireLegPivot.add(this.fpFireLeg);
    this.root.add(this.fpFireLegPivot);

    this.fpFireHandAuraL = createFireVoxelAuraGroup(12, 0.14, 0.28);
    this.fpFireHandAuraL.position.set(0, 0.02, -0.14);
    this.leftPivot.add(this.fpFireHandAuraL);

    this.fpFireHandAuraR = createFireVoxelAuraGroup(12, 0.14, 0.28);
    this.fpFireHandAuraR.position.set(0, 0.02, -0.14);
    this.rightPivot.add(this.fpFireHandAuraR);

    this.fireKickTimer = 0;
    this.fireKickDuration = 0.36;
    this.fireKickStep = 1;
    this.fireFullFlashTimer = 0;
    this._wasFireFullChargeFp = false;

    // 爆裂属性専用：出した手だけに浮かぶ赤い二重回転魔法陣＋薄い自色アクセントリング（左手＝LMB/E、右手＝RMB）
    this.fpBlastCircleRInner = createMagicCircleGroup(0xff1e38, 0.17);
    this.fpBlastCircleRInner.position.set(-0.04, 0.05, -0.26);
    this.fpBlastCircleRInner.visible = false;
    this.rightPivot.add(this.fpBlastCircleRInner);

    this.fpBlastCircleROuter = createMagicCircleGroup(0xf97316, 0.23);
    this.fpBlastCircleROuter.position.set(-0.04, 0.05, -0.30);
    this.fpBlastCircleROuter.visible = false;
    this.rightPivot.add(this.fpBlastCircleROuter);

    this.fpBlastCircleRTheme = createMagicCircleGroup(this.pal.magicMid, 0.26);
    this.fpBlastCircleRTheme.position.set(-0.04, 0.05, -0.32);
    this.fpBlastCircleRTheme.visible = false;
    this.rightPivot.add(this.fpBlastCircleRTheme);

    this.fpBlastCircleLInner = createMagicCircleGroup(0xff1e38, 0.17);
    this.fpBlastCircleLInner.position.set(0.04, 0.05, -0.26);
    this.fpBlastCircleLInner.visible = false;
    this.leftPivot.add(this.fpBlastCircleLInner);

    this.fpBlastCircleLOuter = createMagicCircleGroup(0xf97316, 0.23);
    this.fpBlastCircleLOuter.position.set(0.04, 0.05, -0.30);
    this.fpBlastCircleLOuter.visible = false;
    this.leftPivot.add(this.fpBlastCircleLOuter);

    this.fpBlastCircleLTheme = createMagicCircleGroup(this.pal.magicMid, 0.26);
    this.fpBlastCircleLTheme.position.set(0.04, 0.05, -0.32);
    this.fpBlastCircleLTheme.visible = false;
    this.leftPivot.add(this.fpBlastCircleLTheme);

    this.blastCastFlashTimer = 0;
    this.blastCastFlashStrength = 1.0;
    this.blastCastFlashHand = 'left';

    this.fpNeckSnake = createCoiledNeckSnakeRig(this.pal.magicMid);
    this.fpNeckSnake.position.set(0.26, -0.44, -0.26);
    this.fpNeckSnake.rotation.set(0.18, -0.65, 0.08);
    this.fpNeckSnake.scale.setScalar(0.75);
    this.fpNeckSnake.visible = false;
    this.root.add(this.fpNeckSnake);

    this.fpGorillaArmL = createFpGorillaArmRig(-1, this.pal.magicMid);
    this.fpGorillaArmL.position.set(0.02, -0.02, -0.08);
    this.leftPivot.add(this.fpGorillaArmL);

    this.fpGorillaArmR = createFpGorillaArmRig(1, this.pal.magicMid);
    this.fpGorillaArmR.position.set(-0.02, -0.02, -0.08);
    this.rightPivot.add(this.fpGorillaArmR);

    this.beastPunchTimer = 0;
    this.beastPunchDuration = 0.36;
    this.beastPunchSide = 'left';
    this.beastGuardShakeTimer = 0;

    this._rebuildSleeves();

    this.bobPhase = 0;
    this.animTime = 0;
    this.leftRecoil = 0;
    this.rightRecoil = 0;
    this.slamRecoil = 0;
    // 森属性の弓アニメーション状態（速射スナップ引き・リリースバネ振動・提案Aフルチャージ閃光）
    this.bowSnapTimer = 0;
    this.bowSnapDuration = 0.22;
    this.bowReleaseTimer = 0;
    this.bowReleaseStrength = 0;
    this.bowGlintTimer = 0;
    this._wasForestFullCharge = false;
    this._tmpNockWorld = new THREE.Vector3();
    this._tmpNockRoot = new THREE.Vector3();
    // 氷属性アニメーション状態（3連斬コンボ・クナイ手首投げ・ドロンクリスタルゴースト）
    this.iceSlashTimer = 0;
    this.iceSlashDuration = 0.28;
    this.iceSlashStep = 1;
    this.iceSlashIsIai = false;
    this.iceDrawFlashTimer = 0;
    this.iceSheatheTimer = 0;
    this.iceSheatheDuration = 0.26;
    this.kunaiThrowTimer = 0;
    this.kunaiThrowDuration = 0.19;
    this._fpStealthAlpha = 1.0;
    this._tmpGripWorld = new THREE.Vector3();
    this._tmpGripRoot = new THREE.Vector3();
    // 雷属性アニメーション状態（通常／Q無限連投の振りかぶり投擲・キャッチ閃光・ガード放電スパーク）
    this.lightningThrowTimer = 0;
    this.lightningThrowDuration = 0.26;
    this.lightningThrowIsBuff = false;
    this.lightningThrowAlt = 1;
    this.lightningCatchTimer = 0;
    this.lightningGuardSparkTimer = 0;
  }

  _rebuildSleeves() {
    const pal = this.pal;
    const tKey = this.theme;
    if (this.leftSleeveMesh) this.leftPivot.remove(this.leftSleeveMesh);
    if (this.rightSleeveMesh) this.rightPivot.remove(this.rightSleeveMesh);

    const buildSleeve = (sideTag, flipX) => getCachedVoxelMesh(`fp_sleeve_v18_${tKey}_${sideTag}`, () => {
      const gb = new VoxelGridBuilder(0.035);
      for (let z = -1; z <= 8; z++) {
        const isCuff = z === -1;
        const isSub = z === 0;
        const rx = z <= 1 ? 3 : 2;
        const ry = z <= 1 ? 3 : 2;
        for (let x = -rx; x <= rx; x++) {
          for (let y = -ry; y <= ry; y++) {
            if (Math.abs(x) === rx && Math.abs(y) === ry) continue;
            const isOuter = Math.abs(x) === rx || Math.abs(y) === ry || (Math.abs(x) === rx - 1 && Math.abs(y) === ry - 1);
            if (!isOuter && z <= 3) continue;
            let col;
            if (isCuff) col = pal.trimMain;
            else if (isSub) col = pal.trimSub;
            else col = y < 0 ? pal.robeDark : y === ry ? pal.robeHi : pal.robeMain;
            gb.set(x * flipX, y, z, col);
          }
        }
      }
      gb.fillBox(-1, -1, -3, 1, 1, 0, (x, y, z) => {
        if (Math.abs(x) === 1 && y === 1 && z === -3) return null;
        return y === -1 ? pal.skinShadow : pal.skin;
      });
      gb.set(2 * -flipX, 0, -2, pal.skin);
      return gb;
    }, 0.8, 0.03);

    this.leftSleeveMesh = buildSleeve('L', 1);
    this.rightSleeveMesh = buildSleeve('R', -1);
    this.leftPivot.add(this.leftSleeveMesh);
    this.rightPivot.add(this.rightSleeveMesh);

    this.leftCastCircle.userData.mat.color.setHex(pal.magicMid);
    this.leftFlameOrb.material.color.setHex(pal.magicCore);
    this.chargeCoreMat.color.setHex(pal.magicCore);
    this.chargeCircle.userData.mat.color.setHex(pal.magicMid);
    this.chargeCircleOuter.userData.mat.color.setHex(pal.sparkHex);
    this.barrierShield.userData.mat.color.setHex(pal.magicMid);
    if (this.fpRockGlove) this.fpRockGlove.userData.runeMat.color.setHex(pal.magicMid);
    if (this.fpForestBow) { this.fpForestBow.userData.stringMat.color.setHex(pal.magicMid); this.fpForestBow.userData.tipMat.color.setHex(pal.magicMid); this.fpForestBow.userData.runeMat.color.setHex(pal.magicMid); }
    if (this.fpWindRingL) this.fpWindRingL.userData.innerMat.color.setHex(pal.magicMid);
    if (this.fpWindRingR) this.fpWindRingR.userData.innerMat.color.setHex(pal.magicMid);
    if (this.fpWindChargeArc) { const ud = this.fpWindChargeArc.userData; ud.baseMat.color.setHex(pal.magicDeep); ud.mat.color.setHex(pal.magicMid); ud.edgeBaseMat.color.setHex(pal.magicMid); ud.edgeRimMat.color.setHex(pal.magicMid); ud.edgeCoreMat.color.setHex(pal.magicCore); }
    if (this.fpIceKatana) this.fpIceKatana.userData.updateKatanaVisual(this.animTime || 0, this._fpStealthAlpha || 1.0, pal);
    if (this.fpIceSheathedKatana) this.fpIceSheathedKatana.userData.updateKatanaVisual(this.animTime || 0, this._fpStealthAlpha || 1.0, pal, 0, false);
    if (this.fpIceSaya) this.fpIceSaya.userData.updateSayaVisual(this._fpStealthAlpha || 1.0, pal);
    if (this.fpIceKunai) this.fpIceKunai.userData.coreMat.color.setHex(pal.magicMid);
    if (this.fpIceHookClaw) { this.fpIceHookClaw.userData.clawMat.emissive.setHex(pal.magicMid); this.fpIceHookClaw.userData.coreMat.color.setHex(pal.magicCore); }
    if (this.fpLightningSpear) this.fpLightningSpear.userData.updateSpearVisual(0, this.animTime || 0, 1.0, pal);
  }

  setTheme(theme) {
    const safeTheme = MAGE_PALETTES[theme] ? theme : 'blue';
    if (safeTheme === this.theme) return;
    this.theme = safeTheme;
    this.pal = MAGE_PALETTES[safeTheme];
    this._rebuildSleeves();
  }

  triggerLeftRecoil() {
    this.leftRecoil = 1.0;
  }

  triggerRightRecoil() {
    this.rightRecoil = 1.0;
  }

  triggerBlastCastFlash(strength = 1.0, hand = 'left') {
    this.blastCastFlashTimer = 0.38;
    this.blastCastFlashStrength = strength;
    this.blastCastFlashHand = hand;
  }

  triggerBeastPunch(side = 'left') {
    this.beastPunchSide = side;
    this.beastPunchDuration = 0.48;
    this.beastPunchTimer = 0.48;
  }

  triggerBeastGuardImpact() {
    this.beastGuardShakeTimer = 0.22;
  }

  // 岩属性 Q / E 地上発動用：両腕を地面へ強く叩きつける重厚リコイル
  triggerGroundSlamRecoil(intensity = 1.0) {
    this.slamRecoil = Math.max(this.slamRecoil, intensity);
  }

  // 森属性 LMB速射 / E毒矢用：左手で素早く弦を弾くスナップ射撃アニメ
  triggerBowSnapShot(isPoison = false) {
    this.bowSnapDuration = isPoison ? 0.24 : 0.20;
    this.bowSnapTimer = this.bowSnapDuration;
    this.bowReleaseTimer = 0.24;
    this.bowReleaseStrength = isPoison ? 0.72 : 0.58;
  }

  // 森属性 RMB強弓狙撃リリース用：左手が後方へ弾け飛び弓リムがバネのように跳ね返るアニメ
  triggerBowRelease(ratio = 1.0) {
    this.bowReleaseTimer = 0.34;
    this.bowReleaseStrength = 0.7 + ratio * 0.65;
    this.rightRecoil = Math.max(this.rightRecoil, 0.55 + ratio * 0.45);
  }

  // 氷属性 LMB三連斬用（1:居合/右袈裟 / 2:左逆袈裟 / 3:大横薙ぎ＆残心）
  triggerIceSlash(comboStep = 1, isIaiDraw = false) {
    this.iceSlashStep = comboStep;
    this.iceSlashIsIai = Boolean(isIaiDraw);
    this.iceSheatheTimer = 0;
    this.iceSlashDuration = comboStep === 3 ? 0.42 : 0.28;
    this.iceSlashTimer = this.iceSlashDuration;
    if (isIaiDraw) {
      this.iceDrawFlashTimer = 0.26;
    }
  }

  // 氷属性：未使用時の自動納刀スライド演出トリガー
  triggerIceSheathe() {
    this.iceSheatheDuration = 0.26;
    this.iceSheatheTimer = this.iceSheatheDuration;
  }

  // 氷属性 RMBクナイ投擲用（左手の鋭い忍者スナップ投げ）
  triggerKunaiThrow() {
    this.kunaiThrowDuration = 0.19;
    this.kunaiThrowTimer = this.kunaiThrowDuration;
  }

  // 雷属性 LMB投擲振り抜き演出（isOvercharge=true でQ無限連投専用の豪快な連続投擲モーション）
  triggerLightningThrow(isOvercharge = false) {
    this.lightningThrowIsBuff = Boolean(isOvercharge);
    this.lightningThrowDuration = isOvercharge ? 0.23 : 0.26;
    this.lightningThrowTimer = this.lightningThrowDuration;
    if (isOvercharge) {
      this.lightningThrowAlt *= -1;
    }
    this.rightRecoil = Math.max(this.rightRecoil, isOvercharge ? 0.52 : 0.76);
  }

  // 雷属性 槍キャッチ／新槍生成時のパチッと閃光演出
  triggerLightningCatch() {
    this.lightningCatchTimer = 0.24;
  }

  // 提案B：雷RMB槍ガード成功時の激しい高圧放電スパーク演出
  triggerLightningGuardSpark() {
    this.lightningGuardSparkTimer = 0.28;
  }

  triggerDarkPistolRecoil() {
    this.leftRecoil = Math.max(this.leftRecoil, 0.85);
    this.darkPistolFlashTimer = 0.085;
  }

  triggerDarkScytheSlash(step = 1, isAwakened = false, isCharge = false) {
    this.darkSlashStep = step;
    this.darkSlashIsCharge = Boolean(isCharge);
    this.darkSlashDuration = isCharge ? 0.34 : (step === 3 ? 0.36 : 0.26);
    this.darkSlashTimer = this.darkSlashDuration;
    this.rightRecoil = Math.max(this.rightRecoil, isCharge || step === 3 ? 0.72 : 0.48);
  }

  // 提案A：Q深淵解放発動時に左手ピストルがボクセル分解し右手大鎌へ吸収される演出を起動
  triggerDarkAwakenAbsorb() {
    this.darkAbsorbTimer = this.darkAbsorbDuration;
  }

  // 炎属性LMB：1段目（右下→左上斜め蹴り上げ）/ 2段目（中央で足裏押し出し蹴り）
  triggerFireKick(step = 1) {
    this.fireKickStep = step;
    this.fireKickDuration = step === 2 ? 0.42 : 0.36;
    this.fireKickTimer = this.fireKickDuration;
  }

  update(fighter, dt) {
    this.animTime += dt;
    const horizSpeed = Math.hypot(fighter.velocity.x, fighter.velocity.z);
    if ((fighter.onGround || fighter.isWallRunning) && horizSpeed > 1.2 && !fighter.isSliding) {
      this.bobPhase += dt * (fighter.isWallRunning ? 15 : 11);
    }
    const bobX = Math.cos(this.bobPhase) * 0.015;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.018;

    this.leftRecoil = Math.max(0, this.leftRecoil - dt * 6.8);
    this.rightRecoil = Math.max(0, this.rightRecoil - dt * 4.4);
    this.slamRecoil = Math.max(0, this.slamRecoil - dt * 4.8);
    if (this.bowSnapTimer > 0) this.bowSnapTimer = Math.max(0, this.bowSnapTimer - dt);
    if (this.bowReleaseTimer > 0) this.bowReleaseTimer = Math.max(0, this.bowReleaseTimer - dt);
    if (this.bowGlintTimer > 0) this.bowGlintTimer = Math.max(0, this.bowGlintTimer - dt);
    if (this.iceSlashTimer > 0) this.iceSlashTimer = Math.max(0, this.iceSlashTimer - dt);
    if (this.iceDrawFlashTimer > 0) this.iceDrawFlashTimer = Math.max(0, this.iceDrawFlashTimer - dt);
    if (this.iceSheatheTimer > 0) this.iceSheatheTimer = Math.max(0, this.iceSheatheTimer - dt);
    if (this.kunaiThrowTimer > 0) this.kunaiThrowTimer = Math.max(0, this.kunaiThrowTimer - dt);
    if (this.lightningThrowTimer > 0) this.lightningThrowTimer = Math.max(0, this.lightningThrowTimer - dt);
    if (this.darkPistolFlashTimer > 0) this.darkPistolFlashTimer = Math.max(0, this.darkPistolFlashTimer - dt);
    if (this.darkSlashTimer > 0) this.darkSlashTimer = Math.max(0, this.darkSlashTimer - dt);
    if (this.darkAbsorbTimer > 0) this.darkAbsorbTimer = Math.max(0, this.darkAbsorbTimer - dt);
    if (this.darkSwitchTimer > 0) this.darkSwitchTimer = Math.max(0, this.darkSwitchTimer - dt);
    if (this.fireKickTimer > 0) this.fireKickTimer = Math.max(0, this.fireKickTimer - dt);
    if (this.fireFullFlashTimer > 0) this.fireFullFlashTimer = Math.max(0, this.fireFullFlashTimer - dt);
    if (this.lightningCatchTimer > 0) this.lightningCatchTimer = Math.max(0, this.lightningCatchTimer - dt);
    if (this.lightningGuardSparkTimer > 0) this.lightningGuardSparkTimer = Math.max(0, this.lightningGuardSparkTimer - dt);

    const ch = fighter.chargeRatio;
    const isEarth = fighter.elementId === 'earth';
    const isForest = fighter.elementId === 'forest';
    const isWind = fighter.elementId === 'wind';
    const isIce = fighter.elementId === 'ice';
    const isLightning = fighter.elementId === 'lightning';
    const isDark = fighter.elementId === 'dark';
    const isDarkAwakened = isDark && (fighter.darkBuffTimer || 0) > 0;
    // 闇属性の武器完全切り替え判定：RMBチャージ／斬撃／余韻(0.85s)／Q覚醒中は「大鎌モード」、それ以外は「ピストルモード」
    const isDarkScytheMode = isDark && (
      isDarkAwakened ||
      Boolean(fighter.isCharging) ||
      this.darkSlashTimer > 0 ||
      (fighter.darkScytheHoldTimer || 0) > 0
    );
    const isDarkBlackHoleMode = isDark && (fighter.darkBlackHoleTimer || 0) > 0;
    const curDarkMode = !isDark
      ? 'none'
      : (isDarkScytheMode ? 'scythe' : (isDarkBlackHoleMode ? 'blackhole' : 'pistol'));
    if (curDarkMode !== this._prevDarkWeaponMode) {
      if (isDark && this._prevDarkWeaponMode !== 'none') {
        const modePos = (m) => {
          if (m === 'pistol') return new THREE.Vector3(-0.34, -0.34, -0.44);
          if (m === 'scythe') return new THREE.Vector3(0.46, -0.10, -0.82);
          if (m === 'blackhole') return new THREE.Vector3(-0.34, -0.22, -0.72);
          return new THREE.Vector3(0, -0.3, -0.5);
        };
        this.darkSwitchFromPos.copy(modePos(this._prevDarkWeaponMode));
        this.darkSwitchToPos.copy(modePos(curDarkMode));
        this.darkSwitchHasFrom = this._prevDarkWeaponMode === 'pistol' || this._prevDarkWeaponMode === 'scythe';
        this.darkSwitchHasTo = curDarkMode === 'pistol' || curDarkMode === 'scythe';
        this.darkSwitchTimer = this.darkSwitchDuration;
      }
      this._prevDarkWeaponMode = curDarkMode;
    }
    const isFire = fighter.elementId === 'fire';
    const isBlast = fighter.elementId === 'blast';
    const isBeast = fighter.elementId === 'beast';
    const isBeastMode = isBeast && Boolean(fighter.isBeastMode);
    if (this.blastCastFlashTimer > 0) this.blastCastFlashTimer = Math.max(0, this.blastCastFlashTimer - dt);
    if (this.beastPunchTimer > 0) this.beastPunchTimer = Math.max(0, this.beastPunchTimer - dt);
    if (this.beastGuardShakeTimer > 0) this.beastGuardShakeTimer = Math.max(0, this.beastGuardShakeTimer - dt);

    if (this.leftSleeveMesh) this.leftSleeveMesh.visible = !isBeastMode;
    if (this.rightSleeveMesh) this.rightSleeveMesh.visible = !isBeastMode;
    if (this.fpGorillaArmL) this.fpGorillaArmL.visible = isBeastMode;
    if (this.fpGorillaArmR) this.fpGorillaArmR.visible = isBeastMode;
    if (this.fpNeckSnake) {
      const showFpSnake = isBeast && !isBeastMode && (fighter.beastSnakeTimer || 0) <= 0;
      this.fpNeckSnake.visible = showFpSnake;
      if (showFpSnake && this.fpNeckSnake.userData.headPivot) {
        this.fpNeckSnake.userData.headPivot.rotation.y = Math.sin(this.animTime * 2.8) * 0.18;
        this.fpNeckSnake.userData.headPivot.rotation.x = Math.cos(this.animTime * 2.2) * 0.10;
      }
    }
    const slam = this.slamRecoil;

    // 提案A：森RMBフルチャージ到達瞬間に矢じり十字閃光トリガー＆張り詰め微震え計算
    const isForestFull = isForest && fighter.isCharging && ch >= 0.98;
    if (isForestFull && !this._wasForestFullCharge) {
      this.bowGlintTimer = 0.34;
    }
    this._wasForestFullCharge = isForestFull;

    // 森属性の引き絞り量（RMBチャージ / LMB速射スナップ / リリース後のバネ跳ね返り振動）
    let forestDrawVal = 0;
    let forestSnapPhase = 0; // 0:待機, >0:スナップ動作中
    let bowSpringKick = 0;
    if (isForest) {
      if (fighter.isCharging) {
        forestDrawVal = ch;
      } else if (this.bowSnapTimer > 0) {
        const prog = 1 - this.bowSnapTimer / this.bowSnapDuration;
        forestSnapPhase = 1 - prog;
        if (prog < 0.32) {
          // 最初の32%で左手が素早く弦を引く
          forestDrawVal = (prog / 0.32) * 0.52;
        } else {
          // リリース直後のバネ振動
          const relT = (prog - 0.32) / 0.68;
          forestDrawVal = -Math.sin(relT * Math.PI * 2.5) * Math.exp(-relT * 3.8) * 0.14;
        }
      } else if (this.bowReleaseTimer > 0) {
        const relProg = 1 - this.bowReleaseTimer / 0.34;
        bowSpringKick = Math.sin(relProg * Math.PI * 3.0) * Math.exp(-relProg * 4.2) * this.bowReleaseStrength;
        forestDrawVal = -bowSpringKick * 0.16;
      }
    }

    const fullTrembleX = isForestFull ? Math.sin(this.animTime * 68.0) * 0.0042 : 0;
    const fullTrembleY = isForestFull ? Math.cos(this.animTime * 57.0) * 0.0038 : 0;

    // --- 1. 右手ピボット更新（森属性では大型長弓を右手で構えるため先に位置確定） ---
    let rTarget;
    let rRotX;
    let rRotY = 0;
    let rRotZ;
    if (slam > 0.04) {
      rTarget = new THREE.Vector3(0.48, -0.50 - slam * 0.22, -0.60 - slam * 0.12);
      rRotX = -0.52 * slam;
      rRotZ = 0.14 * slam;
    } else if (fighter.isRockRushing) {
      rTarget = new THREE.Vector3(0.30, -0.28, -0.76);
      rRotX = 0.28;
      rRotZ = -0.14;
    } else if (fighter.isSlamDiving) {
      rTarget = new THREE.Vector3(0.46, -0.56, -0.64);
      rRotX = -0.45;
      rRotZ = -0.2;
    } else if (isIce && this.iceSlashTimer > 0) {
      // 氷刀・両手三連斬アニメーション（1:居合抜刀 or 両手右袈裟 / 2:両手左逆袈裟 / 3:大横薙ぎ＆残心）
      const p = 1 - this.iceSlashTimer / this.iceSlashDuration; // 0 → 1
      const step = this.iceSlashStep;
      if (step === 1 && this.iceSlashIsIai) {
        // 居合抜刀・右袈裟：左下の鞘口から閃光とともに一気に右上→左下へ斬り抜く！
        if (p < 0.14) {
          const w = p / 0.14;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.46, 0.56, w), THREE.MathUtils.lerp(-0.42, -0.08, w), THREE.MathUtils.lerp(-0.56, -0.58, w));
          rRotX = THREE.MathUtils.lerp(-0.35, 0.55, w);
          rRotY = THREE.MathUtils.lerp(0.65, -0.55, w);
          rRotZ = THREE.MathUtils.lerp(0.95, -0.72, w);
        } else if (p < 0.50) {
          const s = (p - 0.14) / 0.36;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.56, -0.26, ease),
            THREE.MathUtils.lerp(-0.08, -0.46, ease),
            THREE.MathUtils.lerp(-0.58, -0.74, Math.sin(ease * Math.PI))
          );
          rRotX = THREE.MathUtils.lerp(0.55, -0.82, ease);
          rRotY = THREE.MathUtils.lerp(-0.55, 0.96, ease);
          rRotZ = THREE.MathUtils.lerp(-0.72, 1.16, ease);
        } else {
          const r2 = (p - 0.50) / 0.50;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.26, 0.30, r2), THREE.MathUtils.lerp(-0.46, -0.32, r2), THREE.MathUtils.lerp(-0.56, -0.52, r2));
          rRotX = THREE.MathUtils.lerp(-0.82, 0.08, r2);
          rRotY = THREE.MathUtils.lerp(0.96, 0.18, r2);
          rRotZ = THREE.MathUtils.lerp(1.16, 0.12, r2);
        }
      } else if (step === 1) {
        // 1段目：両手・右袈裟斬り（右上に構え直し→左下へ鋭角斬り下ろし）
        if (p < 0.18) {
          const w = p / 0.18;
          rTarget = new THREE.Vector3(0.38 + w * 0.20, -0.24 + w * 0.18, -0.48);
          rRotX = 0.18 + w * 0.44;
          rRotY = -0.10 - w * 0.42;
          rRotZ = -0.18 - w * 0.55;
        } else if (p < 0.52) {
          const s = (p - 0.18) / 0.34;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.58, -0.24, ease),
            THREE.MathUtils.lerp(-0.06, -0.48, ease),
            THREE.MathUtils.lerp(-0.48, -0.74, Math.sin(ease * Math.PI))
          );
          rRotX = THREE.MathUtils.lerp(0.62, -0.82, ease);
          rRotY = THREE.MathUtils.lerp(-0.52, 0.92, ease);
          rRotZ = THREE.MathUtils.lerp(-0.73, 1.10, ease);
        } else {
          const r2 = (p - 0.52) / 0.48;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.24, 0.30, r2), THREE.MathUtils.lerp(-0.48, -0.32, r2), -0.52);
          rRotX = THREE.MathUtils.lerp(-0.82, 0.08, r2);
          rRotY = THREE.MathUtils.lerp(0.92, 0.18, r2);
          rRotZ = THREE.MathUtils.lerp(1.10, 0.12, r2);
        }
      } else if (step === 2) {
        // 2段目：両手・左逆袈裟斬り上げ（左下から刃を返して右上へ豪快に斬り上げる）
        if (p < 0.16) {
          const w = p / 0.16;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(0.22, -0.28, w), -0.48, -0.52);
          rRotX = -0.64;
          rRotY = 0.88;
          rRotZ = 1.24;
        } else if (p < 0.50) {
          const s = (p - 0.16) / 0.34;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(-0.28, 0.56, ease),
            THREE.MathUtils.lerp(-0.48, -0.06, ease),
            THREE.MathUtils.lerp(-0.52, -0.74, Math.sin(ease * Math.PI))
          );
          rRotX = THREE.MathUtils.lerp(-0.64, 0.68, ease);
          rRotY = THREE.MathUtils.lerp(0.88, -0.70, ease);
          rRotZ = THREE.MathUtils.lerp(1.24, -1.04, ease);
        } else {
          const r2 = (p - 0.50) / 0.50;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(0.56, 0.30, r2), THREE.MathUtils.lerp(-0.06, -0.32, r2), -0.52);
          rRotX = THREE.MathUtils.lerp(0.68, 0.08, r2);
          rRotY = THREE.MathUtils.lerp(-0.70, 0.18, r2);
          rRotZ = THREE.MathUtils.lerp(-1.04, 0.12, r2);
        }
      } else {
        // 3段目：両手・大横薙ぎ払い＋一瞬の「残心（ザンシン）」キメ止め！
        if (p < 0.20) {
          const w = p / 0.20;
          rTarget = new THREE.Vector3(0.42 + w * 0.24, -0.28, -0.44 + w * 0.06);
          rRotX = -0.14;
          rRotY = -0.28 - w * 0.78;
          rRotZ = -1.26;
        } else if (p < 0.50) {
          const s = (p - 0.20) / 0.30;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.66, -0.38, ease),
            -0.30,
            THREE.MathUtils.lerp(-0.38, -0.78, Math.sin(ease * Math.PI))
          );
          rRotX = -0.18;
          rRotY = THREE.MathUtils.lerp(-1.06, 1.32, ease);
          rRotZ = THREE.MathUtils.lerp(-1.26, 1.34, ease);
        } else if (p < 0.72) {
          // 残心ホールド：振り切った姿勢で一瞬だけ刃がピタッと止まり、氷の余韻を見せる
          rTarget = new THREE.Vector3(-0.38, -0.30, -0.56);
          rRotX = -0.16;
          rRotY = 1.30;
          rRotZ = 1.32;
        } else {
          const r2 = (p - 0.72) / 0.28;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.38, 0.30, r2), THREE.MathUtils.lerp(-0.30, -0.32, r2), -0.52);
          rRotX = THREE.MathUtils.lerp(-0.16, 0.08, r2);
          rRotY = THREE.MathUtils.lerp(1.30, 0.18, r2);
          rRotZ = THREE.MathUtils.lerp(1.32, 0.12, r2);
        }
      }
    } else if (isIce && this.iceSheatheTimer > 0) {
      // 自動納刀モーション：刀を左下鞘口へ向かってスッと収める！
      const sp = 1 - this.iceSheatheTimer / this.iceSheatheDuration;
      const ease = 1 - Math.pow(1 - sp, 2);
      rTarget = new THREE.Vector3(
        THREE.MathUtils.lerp(0.30, -0.48, ease),
        THREE.MathUtils.lerp(-0.32, -0.42, ease),
        THREE.MathUtils.lerp(-0.52, -0.56, ease)
      );
      rRotX = THREE.MathUtils.lerp(0.08, -0.32, ease);
      rRotY = THREE.MathUtils.lerp(0.18, 0.56, ease);
      rRotZ = THREE.MathUtils.lerp(0.12, 0.78, ease);
    } else if (isIce && fighter.iceKatanaDrawn) {
      // 抜刀時の両手構え：持ち手（柄＆柄頭宝石＆雪結晶鍔）から刃文までしっかり見える凛とした中段構え！
      rTarget = new THREE.Vector3(0.30 + bobX * 0.8, -0.32 - bobY * 0.8, -0.52);
      rRotX = 0.08;
      rRotY = 0.18;
      rRotZ = 0.12;
    } else if (isIce) {
      // 納刀時の右手：いつでも居合抜きできる低い忍者待機姿勢
      rTarget = new THREE.Vector3(0.56 + bobX, -0.50 - bobY, -0.54);
      rRotX = 0.02;
      rRotY = 0.08;
      rRotZ = -0.14;
    } else if (isLightning && fighter.isLightningGuarding) {
      // 雷RMBガード：画面中央やや下へ横向き（やや斜め）に雷槍を構えて受け止める！
      const gSpark = this.lightningGuardSparkTimer > 0 ? Math.sin(this.animTime * 95.0) * 0.022 : 0;
      rTarget = new THREE.Vector3(0.08 + gSpark, -0.22 + gSpark * 0.5, -0.46 + (this.lightningGuardSparkTimer > 0 ? 0.05 : 0));
      rRotX = -0.18;
      rRotY = 0.22;
      rRotZ = 1.24; // 横向き＋やや斜め！
    } else if (isLightning && fighter.isLightningAiming) {
      // 雷LMB長押しエイム：右肩後方へグッと引き絞って投擲の狙いをつける！
      const vib = Math.sin(this.animTime * 54.0) * 0.005;
      rTarget = new THREE.Vector3(0.56 + vib, -0.18 + vib, -0.34);
      rRotX = 0.42;
      rRotY = -0.16;
      rRotZ = -0.18;
    } else if (isLightning && this.lightningThrowTimer > 0) {
      const tp = 1 - this.lightningThrowTimer / Math.max(0.01, this.lightningThrowDuration);
      if (this.lightningThrowIsBuff) {
        // Q無限連投専用：右肩後ろへ引く振りかぶり → 画面中央前方へ鋭く腕を振り抜くスロー → 次弾引き戻し！
        const alt = this.lightningThrowAlt;
        if (tp < 0.24) {
          const w = tp / 0.24;
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.54, 0.68, w),
            THREE.MathUtils.lerp(-0.34, -0.10, w),
            THREE.MathUtils.lerp(-0.48, -0.24, w)
          );
          rRotX = THREE.MathUtils.lerp(0.12, 0.62, w);
          rRotY = THREE.MathUtils.lerp(-0.08, -0.26, w);
          rRotZ = THREE.MathUtils.lerp(-0.10, -0.26 + alt * 0.16, w);
        } else if (tp < 0.60) {
          const s = (tp - 0.24) / 0.36;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.68, 0.16, ease),
            THREE.MathUtils.lerp(-0.10, -0.36, ease),
            THREE.MathUtils.lerp(-0.24, -0.90, ease)
          );
          rRotX = THREE.MathUtils.lerp(0.62, -0.92, ease);
          rRotY = THREE.MathUtils.lerp(-0.26, 0.44, ease);
          rRotZ = THREE.MathUtils.lerp(-0.26 + alt * 0.16, 0.34 + alt * 0.24, ease);
        } else {
          const r2 = (tp - 0.60) / 0.40;
          const ease = 1 - Math.pow(1 - r2, 2);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.16, 0.56, ease),
            THREE.MathUtils.lerp(-0.36, -0.36, ease),
            THREE.MathUtils.lerp(-0.90, -0.48, ease)
          );
          rRotX = THREE.MathUtils.lerp(-0.92, 0.12, ease);
          rRotY = THREE.MathUtils.lerp(0.44, -0.08, ease);
          rRotZ = THREE.MathUtils.lerp(0.34 + alt * 0.24, -0.12, ease);
        }
      } else {
        // 通常投擲：鋭い前方振り抜きスロー＆フォロースルー
        if (tp < 0.38) {
          const s = tp / 0.38;
          const ease = 1 - Math.pow(1 - s, 3);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.56, 0.22, ease),
            THREE.MathUtils.lerp(-0.18, -0.38, ease),
            THREE.MathUtils.lerp(-0.34, -0.88, ease)
          );
          rRotX = THREE.MathUtils.lerp(0.42, -0.86, ease);
          rRotY = THREE.MathUtils.lerp(-0.16, 0.38, ease);
          rRotZ = THREE.MathUtils.lerp(-0.18, 0.28, ease);
        } else {
          const r2 = (tp - 0.38) / 0.62;
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(0.22, 0.58, r2),
            THREE.MathUtils.lerp(-0.38, -0.44, r2),
            THREE.MathUtils.lerp(-0.88, -0.52, r2)
          );
          rRotX = THREE.MathUtils.lerp(-0.86, 0.06, r2);
          rRotY = THREE.MathUtils.lerp(0.38, -0.06, r2);
          rRotZ = THREE.MathUtils.lerp(0.28, -0.10, r2);
        }
      }
    } else if (isFire && fighter.isFireFlying) {
      // 炎E：両腕を後ろへ流す高速飛行ポーズ（画面中央を完全開放＆左右下端から後方ジェット炎！）
      const vib = Math.sin(this.animTime * 64.0) * 0.012;
      rTarget = new THREE.Vector3(0.76 + vib, -0.78 + vib * 0.5, -0.20);
      rRotX = -0.68;
      rRotY = -0.24;
      rRotZ = -0.36;
    } else if (isFire && (fighter.isFireRushing || fighter.isCharging || this.fireKickTimer > 0)) {
      // キック・飛び蹴り中は両手を軽く外側へ引いて足元の視界をしっかり開ける！
      rTarget = new THREE.Vector3(0.76, -0.58, -0.44);
      rRotX = -0.25;
      rRotY = -0.22;
      rRotZ = -0.28;
    } else if (isFire) {
      // 炎待機：格闘家らしいコンパクトな構え
      rTarget = new THREE.Vector3(0.56 + bobX, -0.46 - bobY, -0.52);
      rRotX = 0.18;
      rRotY = 0.12;
      rRotZ = -0.14;
    } else if (isDark && this.darkSlashTimer > 0) {
      // 3段階キネティック曲線：一瞬の引き絞り(0..0.14) → 2〜3フレーム超高速スナップ振り抜き(0.14..0.38) → 重い残心(0.38..1.0)
      const p = 1 - this.darkSlashTimer / Math.max(0.01, this.darkSlashDuration);
      let whip;
      if (p < 0.14) {
        whip = -0.14 * (p / 0.14); // 振り抜く直前に一瞬グッと引き込むタメ
      } else if (p < 0.38) {
        const t = (p - 0.14) / 0.24;
        whip = THREE.MathUtils.lerp(-0.14, 1.08, 1 - Math.pow(1 - t, 3)); // 空間を裂く超高速スナップ！
      } else {
        const t = (p - 0.38) / 0.62;
        whip = THREE.MathUtils.lerp(1.08, 0.94, t * t); // 重みのあるフォロースルー
      }
      const thrustZ = (p >= 0.14 && p < 0.45) ? Math.sin(((p - 0.14) / 0.31) * Math.PI) * 0.32 : 0;

      if (this.darkSlashIsCharge || this.darkSlashStep === 1) {
        // 左下から右前方へ大鎌の三日月刃を水平〜やや斜めに叩き切る！
        rTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(-0.56, 0.88, whip),
          THREE.MathUtils.lerp(-0.54, -0.14, whip),
          -0.60 - thrustZ
        );
        rRotX = THREE.MathUtils.lerp(0.34, -0.36, whip);
        rRotY = THREE.MathUtils.lerp(1.48, -1.36, whip);
        rRotZ = THREE.MathUtils.lerp(1.22, -1.16, whip);
      } else if (this.darkSlashStep === 2) {
        // 2段目：右上から左下へ鋭く引き切る逆薙ぎ！
        rTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(0.84, -0.54, whip),
          THREE.MathUtils.lerp(-0.16, -0.48, whip),
          -0.62 - thrustZ
        );
        rRotX = THREE.MathUtils.lerp(-0.28, 0.42, whip);
        rRotY = THREE.MathUtils.lerp(-1.32, 1.42, whip);
        rRotZ = THREE.MathUtils.lerp(-1.12, 1.18, whip);
      } else {
        // 3段目：深く沈み込んで左下から右上へ空間ごと刈り上げるフィニッシュ大回転斬り！
        rTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(-0.62, 0.92, whip),
          THREE.MathUtils.lerp(-0.64, 0.04, whip),
          -0.56 - thrustZ * 1.25
        );
        rRotX = THREE.MathUtils.lerp(0.56, -0.72, whip);
        rRotY = THREE.MathUtils.lerp(1.58, -1.48, whip);
        rRotZ = THREE.MathUtils.lerp(1.36, -1.32, whip);
      }
    } else if (isDark && fighter.isCharging) {
      // 闇RMBチャージ（1.05大型大鎌）：巨大な三日月が画面左側に大迫力で映りながら左→右へ引き絞る構え（照準クリア）
      const tremble = ch >= 0.88 ? (Math.random() - 0.5) * 0.016 : 0;
      const zEnd = isDarkAwakened ? -1.16 : -1.06;
      rTarget = new THREE.Vector3(
        THREE.MathUtils.lerp(0.78, isDarkAwakened ? -0.42 : -0.36, ch) + tremble,
        THREE.MathUtils.lerp(-0.26, isDarkAwakened ? -0.44 : -0.42, ch) + tremble,
        THREE.MathUtils.lerp(-0.98, zEnd, ch)
      );
      rRotX = THREE.MathUtils.lerp(0.04, 0.14, ch);
      rRotY = THREE.MathUtils.lerp(0.68, 1.10, ch);
      rRotZ = THREE.MathUtils.lerp(0.16, 0.80, ch);
    } else if (isDark && isDarkScytheMode) {
      // 大鎌モード（1.05大型大鎌）：中央照準を塞がず画面右〜上部に死神三日月の全身を圧倒的迫力で映す！
      const xPos = isDarkAwakened ? 0.94 : 0.82;
      const yPos = isDarkAwakened ? -0.24 : -0.26;
      const zPos = isDarkAwakened ? -1.08 : -0.98;
      rTarget = new THREE.Vector3(xPos + bobX, yPos - bobY, zPos);
      rRotX = 0.04;
      rRotY = isDarkAwakened ? 0.65 : 0.68;
      rRotZ = 0.16;
    } else if (isDark) {
      // ピストルモード（通常待機・LMB・E）：大鎌は収納済み、右手は視界を塞がない右下へ自然に下ろす
      rTarget = new THREE.Vector3(0.72 + bobX, -0.68 - bobY, -0.42);
      rRotX = -0.28;
      rRotY = -0.14;
      rRotZ = -0.22;
    } else if (isLightning) {
      // 雷待機時：右手側低めに構え、長い雷槍でも画面中央の視認性を一切邪魔しない！
      const catchKick = this.lightningCatchTimer > 0 ? Math.sin((this.lightningCatchTimer / 0.24) * Math.PI) * 0.06 : 0;
      const buffReadyY = (fighter.lightningBuffTimer || 0) > 0 ? -0.38 : -0.44;
      rTarget = new THREE.Vector3(0.58 + bobX, buffReadyY - bobY + catchKick, -0.52);
      rRotX = 0.06;
      rRotY = -0.06;
      rRotZ = -0.10;
    } else if (isForest && fighter.isCharging) {
      // 森RMB強弓狙撃：右手の大型長弓を中央視界を塞がない右前方でピタッと安定構え（フルチャージで張り詰め微震え）
      rTarget = new THREE.Vector3(
        0.42 + fullTrembleX,
        -0.33 + fullTrembleY,
        -0.66 - ch * 0.04
      );
      rRotX = 0.05 + ch * 0.04;
      rRotY = 0.08;
      rRotZ = -0.04;
    } else if (isForest) {
      // 森待機＆速射：右手で大型長弓を構え、発射時にキレのある跳ね返り反動
      const releaseKick = this.bowReleaseTimer > 0 ? (this.bowReleaseTimer / 0.34) * this.bowReleaseStrength : 0;
      rTarget = new THREE.Vector3(
        0.54 + bobX - forestSnapPhase * 0.05,
        -0.43 - bobY + releaseKick * 0.045,
        -0.58 - forestSnapPhase * 0.05 + releaseKick * 0.07
      );
      rRotX = 0.04 + releaseKick * 0.14;
      rRotY = 0.06;
      rRotZ = -0.06 - releaseKick * 0.08;
    } else if (isBeastMode) {
      const isDrumming = (fighter.beastDrummingTimer || 0) > 0;
      if (isDrumming) {
        const beat = Math.sin(this.animTime * 42.0);
        rTarget = new THREE.Vector3(0.28 - beat * 0.12, -0.34 + Math.abs(beat) * 0.08, -0.44 - beat * 0.10);
        rRotX = 0.55;
        rRotY = 0.85;
        rRotZ = 0.45;
      } else if (fighter.isBeastGuarding) {
        const shk = this.beastGuardShakeTimer > 0 ? Math.sin(this.animTime * 85.0) * 0.032 * (this.beastGuardShakeTimer / 0.22) : 0;
        rTarget = new THREE.Vector3(0.14 + shk, -0.22 + shk * 0.6, -0.52 + shk);
        rRotX = 0.28;
        rRotY = 1.25;
        rRotZ = 0.65;
      } else if (this.beastPunchTimer > 0 && this.beastPunchSide === 'right') {
        // 剛腕薙ぎ払い（右腕）：右外へ大きく引き絞り → 画面を大きく横切って左斜め前へ豪快に薙ぎ払う！
        const pp = 1 - this.beastPunchTimer / Math.max(0.01, this.beastPunchDuration);
        if (pp < 0.22) {
          const w = pp / 0.22;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(0.70, 1.06, w), THREE.MathUtils.lerp(-0.48, -0.30, w), THREE.MathUtils.lerp(-0.58, -0.40, w));
          rRotX = THREE.MathUtils.lerp(0.08, 0.26, w);
          rRotY = THREE.MathUtils.lerp(0.0, -0.72, w);
          rRotZ = THREE.MathUtils.lerp(-0.14, -0.58, w);
        } else if (pp < 0.54) {
          const sw = 1 - Math.pow(1 - (pp - 0.22) / 0.32, 3);
          const arcOut = Math.sin(sw * Math.PI);
          rTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(1.06, -0.52, sw),
            THREE.MathUtils.lerp(-0.30, -0.22, sw) + arcOut * 0.10,
            -0.44 - arcOut * 0.44 - sw * 0.24
          );
          rRotX = 0.26 + arcOut * 0.18;
          rRotY = THREE.MathUtils.lerp(-0.72, 1.38, sw);
          rRotZ = THREE.MathUtils.lerp(-0.58, 0.72, sw);
        } else {
          const rec = (pp - 0.54) / 0.46;
          const easeR = rec * rec;
          rTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.52, 0.70, easeR), THREE.MathUtils.lerp(-0.22, -0.48, easeR), THREE.MathUtils.lerp(-0.68, -0.58, easeR));
          rRotX = THREE.MathUtils.lerp(0.26, 0.08, easeR);
          rRotY = THREE.MathUtils.lerp(1.38, 0.0, easeR);
          rRotZ = THREE.MathUtils.lerp(0.72, -0.14, easeR);
        }
      } else if (fighter.isBeastLeaping) {
        rTarget = new THREE.Vector3(0.56, -0.14, -0.66);
        rRotX = 0.62;
        rRotZ = -0.24;
      } else {
        rTarget = new THREE.Vector3(0.70 + bobX * 1.6, -0.48 - bobY * 1.8, -0.58);
        rRotX = 0.08;
        rRotZ = -0.14;
      }
    } else if (isBeast && (fighter.beastSnakeTimer || 0) > 0) {
      const sp = 1 - (fighter.beastSnakeTimer / Math.max(0.01, CONFIG.BEAST_SNAKE_DURATION));
      const snap = sp < 0.26 ? -0.45 * (sp / 0.26) : (sp < 0.56 ? THREE.MathUtils.lerp(-0.45, 1.0, (sp - 0.26) / 0.30) : THREE.MathUtils.lerp(1.0, 0.15, (sp - 0.56) / 0.44));
      rTarget = new THREE.Vector3(0.46 - snap * 0.18, -0.36 + snap * 0.10, -0.52 - snap * 0.28);
      rRotX = 0.15 + snap * 0.38;
      rRotY = snap * 0.35;
      rRotZ = -0.28 + snap * 0.42;
    } else if (isBlast && (fighter.isBlastAccelAiming || (this.blastCastFlashTimer > 0 && this.blastCastFlashHand === 'right'))) {
      // 爆裂RMB（加速爆裂弾）：右手を前方へ堂々と突き出して狙い＆発射！
      const aimingR = Boolean(fighter.isBlastAccelAiming);
      const vibR = aimingR ? Math.sin(this.animTime * 46.0) * 0.006 : 0;
      rTarget = new THREE.Vector3(
        0.34 + vibR,
        -0.30 + this.rightRecoil * 0.08,
        -0.74 + this.rightRecoil * 0.16
      );
      rRotX = 0.20 - this.rightRecoil * 0.24;
      rRotY = 0.14;
      rRotZ = -0.14;
    } else if (fighter.isCharging && isEarth) {
      rTarget = new THREE.Vector3(
        0.50 + (Math.random() - 0.5) * ch * 0.012,
        -0.44 + (Math.random() - 0.5) * ch * 0.012,
        -0.50 + ch * 0.07
      );
      rRotX = 0.16 + ch * 0.14;
      rRotZ = -0.22;
    } else if (fighter.isCharging) {
      rTarget = new THREE.Vector3(
        0.44 + (Math.random() - 0.5) * ch * 0.008,
        -0.38 + (Math.random() - 0.5) * ch * 0.008,
        -0.60 - ch * 0.05
      );
      rRotX = 0.22 + ch * 0.14;
      rRotZ = -0.26;
    } else {
      rTarget = new THREE.Vector3(
        0.62 + bobX,
        -0.50 - bobY + this.rightRecoil * 0.10,
        -0.56 + this.rightRecoil * 0.20
      );
      rRotX = -this.rightRecoil * 0.32;
      rRotZ = -0.10 + this.rightRecoil * 0.18;
    }
    const rLerp = Math.min(1, ((isDark && this.darkSlashTimer > 0) ? 58 : ((isBeastMode && this.beastPunchTimer > 0) ? 44 : ((isIce && this.iceSlashTimer > 0) || (isLightning && this.lightningThrowTimer > 0) ? 36 : (isForest ? 22 : 18)))) * dt);
    this.rightPivot.position.lerp(rTarget, rLerp);
    this.rightPivot.rotation.x = THREE.MathUtils.lerp(this.rightPivot.rotation.x, rRotX, rLerp);
    this.rightPivot.rotation.y = THREE.MathUtils.lerp(this.rightPivot.rotation.y, rRotY, rLerp);
    this.rightPivot.rotation.z = THREE.MathUtils.lerp(this.rightPivot.rotation.z, rRotZ, rLerp);

    // 森属性の大型長弓リグ更新（リムのしなり・弦追従・提案Aフルチャージ閃光）
    if (this.fpForestBow) {
      if (isForest) {
        this.fpForestBow.visible = true;
        // 提案A：到達直後の強い閃光＋フルチャージ維持中の微光パルス
        let glintVal = 0;
        if (this.bowGlintTimer > 0) {
          glintVal = Math.sin((this.bowGlintTimer / 0.34) * Math.PI) * 1.15;
        } else if (isForestFull) {
          glintVal = 0.28 + 0.18 * Math.sin(this.animTime * 20.0);
        }
        // リリース直後の0.10秒だけ矢を一瞬非表示にして「射ち放った感」を強調
        const arrowVis = fighter.isCharging || this.bowReleaseTimer < 0.22;
        this.fpForestBow.userData.updateBowDraw(
          forestDrawVal,
          (fighter.forestBuffTimer || 0) > 0,
          this.pal.magicCore,
          this.pal.magicMid,
          glintVal,
          arrowVis
        );
      } else {
        this.fpForestBow.visible = false;
      }
    }

    // --- 2. 左手ピボット更新（森属性では弓の実際のノック位置を掴んで両手で引き絞る！） ---
    let lTarget;
    let lRotX = 0;
    let lRotY = 0;
    let lRotZ = 0.1;
    let lLerpSpeed = 20;

    if (slam > 0.04) {
      lTarget = new THREE.Vector3(-0.48, -0.50 - slam * 0.22, -0.60 - slam * 0.12);
      lRotX = -0.52 * slam;
      lRotZ = -0.14 * slam;
    } else if (fighter.isSlamDiving) {
      lTarget = new THREE.Vector3(-0.46, -0.56, -0.64);
      lRotX = -0.45;
      lRotZ = 0.2;
    } else if (fighter.isBarrierActive) {
      lTarget = new THREE.Vector3(-0.38, -0.34, -0.54);
      lRotX = 0.34;
      lRotZ = -0.16;
    } else if (isIce && fighter.isHookReeling) {
      // 氷Eフックショット牽引中：左腕を前へ突き出し鎖の張力で微震え！
      const vib = Math.sin(this.animTime * 62.0) * 0.012;
      lTarget = new THREE.Vector3(-0.34 + vib, -0.26 + vib * 0.6, -0.74);
      lRotX = 0.14;
      lRotY = -0.12;
      lRotZ = -0.18;
      lLerpSpeed = 30;
    } else if (isIce && fighter.isHookAiming) {
      // 氷Eフック長押しエイム中：左手に氷鉤クロウを構えて照準先へビシッと狙い澄ます！
      const breathe = Math.sin(this.animTime * 9.0) * 0.008;
      lTarget = new THREE.Vector3(-0.34, -0.28 + breathe, -0.68);
      lRotX = 0.16;
      lRotY = -0.26;
      lRotZ = -0.10;
      lLerpSpeed = 26;
    } else if (isIce && this.kunaiThrowTimer > 0) {
      // 氷RMBクナイ投擲：左手を胸前へ素早く引き→手首を返して前方へ鋭く弾き投げる忍者モーション！
      const kp = 1 - this.kunaiThrowTimer / this.kunaiThrowDuration;
      if (kp < 0.28) {
        const pull = kp / 0.28;
        lTarget = new THREE.Vector3(-0.42 + pull * 0.10, -0.34 + pull * 0.08, -0.42 + pull * 0.10);
        lRotX = 0.35 + pull * 0.45;
        lRotY = -0.25;
        lRotZ = -0.42;
      } else {
        const snap = (kp - 0.28) / 0.72;
        const ease = 1 - Math.pow(1 - snap, 3);
        lTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(-0.32, -0.54, ease),
          THREE.MathUtils.lerp(-0.26, -0.48, ease),
          THREE.MathUtils.lerp(-0.76, -0.56, ease)
        );
        lRotX = THREE.MathUtils.lerp(-0.48, 0.06, ease);
        lRotY = THREE.MathUtils.lerp(-0.38, -0.12, ease);
        lRotZ = THREE.MathUtils.lerp(0.32, 0.12, ease);
      }
      lLerpSpeed = 34;
    } else if (isIce && (fighter.iceKatanaDrawn || this.iceSlashTimer > 0) && this.iceSheatheTimer <= 0 && this.fpIceKatana) {
      // 抜刀＆斬撃中：左手が氷刀の柄尻（leftHandGripAnchor）を実際に握り込んで両手剣撃を実現！
      this.root.updateMatrixWorld(true);
      this.fpIceKatana.userData.leftHandGripAnchor.getWorldPosition(this._tmpGripWorld);
      this._tmpGripRoot.copy(this._tmpGripWorld);
      this.root.worldToLocal(this._tmpGripRoot);
      lTarget = new THREE.Vector3(
        this._tmpGripRoot.x - 0.06,
        this._tmpGripRoot.y - 0.05,
        this._tmpGripRoot.z + 0.09
      );
      lRotX = this.rightPivot.rotation.x * 0.65 + 0.16;
      lRotY = -0.52 + this.rightPivot.rotation.y * 0.45;
      lRotZ = -0.26 + this.rightPivot.rotation.z * 0.55;
      lLerpSpeed = 38;
    } else if (isIce) {
      // 納刀時の左手：左下隅の鞘口付近に控えめに構える（視界中央を広く確保）
      lTarget = new THREE.Vector3(-0.58 - bobX * 0.6, -0.50 - bobY * 0.6, -0.54);
      lRotX = 0.08;
      lRotY = -0.24;
      lRotZ = 0.18;
    } else if (isLightning && fighter.isLightningGuarding) {
      // 雷RMBガード：左手を画面中央やや左へ添えて横構えの槍を安定支持
      const gSpark = this.lightningGuardSparkTimer > 0 ? Math.sin(this.animTime * 95.0) * 0.018 : 0;
      lTarget = new THREE.Vector3(-0.32 + gSpark, -0.28, -0.48 + (this.lightningGuardSparkTimer > 0 ? 0.04 : 0));
      lRotX = 0.22;
      lRotY = -0.45;
      lRotZ = -0.24;
      lLerpSpeed = 28;
    } else if (isLightning && fighter.isLightningAiming) {
      // 雷LMBエイム中：左手を少し前へ伸ばして照準方向を指す投槍フォーム
      lTarget = new THREE.Vector3(-0.46, -0.42, -0.62);
      lRotX = 0.16;
      lRotY = -0.18;
      lRotZ = 0.10;
      lLerpSpeed = 22;
    } else if (isLightning && this.lightningThrowTimer > 0 && this.lightningThrowIsBuff) {
      // Q無限連投時の左手：右手の振り抜きと連動して手前へ引くカウンターバランスで投擲感を強調
      const tp = 1 - this.lightningThrowTimer / Math.max(0.01, this.lightningThrowDuration);
      const kick = Math.sin(Math.min(1, tp / 0.65) * Math.PI);
      lTarget = new THREE.Vector3(-0.56 - kick * 0.08, -0.48 - kick * 0.05, -0.58 + kick * 0.14);
      lRotX = 0.10 - kick * 0.26;
      lRotY = -0.14 + kick * 0.16;
      lRotZ = 0.12 + kick * 0.18;
      lLerpSpeed = 30;
    } else if (isFire && fighter.isFireFlying) {
      // 炎E：左腕も後ろへ流す高速飛行ポーズ
      const vib = Math.cos(this.animTime * 64.0) * 0.012;
      lTarget = new THREE.Vector3(-0.76 + vib, -0.78 - vib * 0.5, -0.20);
      lRotX = -0.68;
      lRotY = 0.24;
      lRotZ = 0.36;
      lLerpSpeed = 30;
    } else if (isFire && (fighter.isFireRushing || fighter.isCharging || this.fireKickTimer > 0)) {
      lTarget = new THREE.Vector3(-0.76, -0.58, -0.44);
      lRotX = -0.25;
      lRotY = 0.22;
      lRotZ = 0.28;
    } else if (isFire) {
      lTarget = new THREE.Vector3(-0.56 - bobX, -0.46 - bobY, -0.52);
      lRotX = 0.18;
      lRotY = -0.12;
      lRotZ = 0.14;
    } else if (isDark && (fighter.darkBlackHoleTimer || 0) > 0) {
      lTarget = new THREE.Vector3(-0.34 + bobX * 0.4, -0.22 - bobY * 0.4, -0.74);
      lRotX = 0.42;
      lRotY = 0.22;
      lRotZ = 0.18;
    } else if (isDark && isDarkScytheMode) {
      // 大鎌モード（RMB／Q覚醒）：ピストル収納中・左手を下方へ軽く添えて大鎌を主役に際立たせる
      lTarget = new THREE.Vector3(-0.62 - bobX, -0.66 - bobY, -0.42);
      lRotX = -0.16;
      lRotY = 0.32;
      lRotZ = -0.18;
    } else if (isDark && (fighter.darkReloadTimer || 0) > 0) {
      // 闇ピストルRリロードアニメ：斜め手前へ傾けて闇エネルギー装填 → 終盤にグッと引き戻しスライド完了！
      const rDur = 1.25;
      const rp = 1 - Math.min(1, fighter.darkReloadTimer / rDur);
      if (rp < 0.18) {
        // Phase 1: 銃を斜め内側・やや下へ傾ける
        const t = rp / 0.18;
        const ease = 1 - Math.pow(1 - t, 2);
        lTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(-0.34, -0.24, ease),
          THREE.MathUtils.lerp(-0.34, -0.44, ease),
          THREE.MathUtils.lerp(-0.40, -0.34, ease)
        );
        lRotX = THREE.MathUtils.lerp(0.0, 0.52, ease);
        lRotY = THREE.MathUtils.lerp(0.04, -0.58, ease);
        lRotZ = THREE.MathUtils.lerp(0.0, -0.64, ease);
      } else if (rp < 0.76) {
        // Phase 2: 闇ボクセル弾倉をグリップ底へ収束吸収しながら軽く脈動ホールド
        const pulse = Math.sin((rp - 0.18) * 28.0) * 0.010;
        lTarget = new THREE.Vector3(-0.24 + pulse, -0.44 + Math.abs(pulse), -0.34);
        lRotX = 0.52 + pulse * 1.5;
        lRotY = -0.58;
        lRotZ = -0.64;
      } else {
        // Phase 3: スライドをガシャッと戻して即座に照準構えへ復帰！
        const t = (rp - 0.76) / 0.24;
        const ease = 1 - Math.pow(1 - t, 3);
        const snapKick = Math.sin(t * Math.PI) * 0.045;
        lTarget = new THREE.Vector3(
          THREE.MathUtils.lerp(-0.24, -0.34, ease),
          THREE.MathUtils.lerp(-0.44, -0.34, ease) + snapKick,
          THREE.MathUtils.lerp(-0.34, -0.40, ease) + snapKick * 0.6
        );
        lRotX = THREE.MathUtils.lerp(0.52, 0.0, ease) + snapKick * 2.4;
        lRotY = THREE.MathUtils.lerp(-0.58, 0.04, ease);
        lRotZ = THREE.MathUtils.lerp(-0.64, 0.0, ease);
      }
      lLerpSpeed = 28;
    } else if (isDark) {
      // 闇ピストル：手前寄りの自然なFPS構え（突き出し解消）＋撃った瞬間の鋭い後方キック＆跳ね上がり！
      const pRec = Math.pow(this.leftRecoil, 1.35);
      lTarget = new THREE.Vector3(-0.34 - bobX, -0.34 - bobY + pRec * 0.068, -0.40 + pRec * 0.11);
      lRotX = pRec * 0.46;
      lRotY = 0.04;
      lRotZ = -pRec * 0.10;
      if (this.leftRecoil > 0.05) lLerpSpeed = 54;
    } else if (isLightning) {
      lTarget = new THREE.Vector3(-0.62 - bobX, -0.52 - bobY, -0.56);
      lRotX = 0.04;
      lRotY = 0;
      lRotZ = 0.12;
    } else if (isForest && (fighter.isCharging || (this.bowSnapTimer > 0 && forestDrawVal > 0.04))) {
      // 右手の大型長弓のノック（矢尻）座標を root 空間へ変換し、左手の指先が弦を確実に掴んで引き絞る！
      this.root.updateMatrixWorld(true);
      this.fpForestBow.userData.nockAnchor.getWorldPosition(this._tmpNockWorld);
      this._tmpNockRoot.copy(this._tmpNockWorld);
      this.root.worldToLocal(this._tmpNockRoot);

      // 左手モデルの手先オフセットを補正して弦のノックにピタッと吸着＋フルチャージ微震え
      lTarget = new THREE.Vector3(
        this._tmpNockRoot.x - 0.09 + fullTrembleX * 1.15,
        this._tmpNockRoot.y - 0.06 + fullTrembleY * 1.15,
        this._tmpNockRoot.z + 0.10
      );
      lRotX = 0.16 + forestDrawVal * 0.12;
      lRotY = -0.62 - forestDrawVal * 0.18;
      lRotZ = -0.32 - forestDrawVal * 0.16;
      lLerpSpeed = 28;
    } else if (isForest && this.bowReleaseTimer > 0.06) {
      // 矢を放った直後のフォロースルー：左手が弦から勢いよく手前左下へ弾け飛ぶ！
      const ft = this.bowReleaseTimer / 0.34;
      lTarget = new THREE.Vector3(-0.34 - (1 - ft) * 0.22, -0.46 - ft * 0.06, -0.24 - (1 - ft) * 0.26);
      lRotX = -0.18 * ft;
      lRotY = -0.35 * ft;
      lRotZ = 0.28 * ft;
      lLerpSpeed = 24;
    } else if (isForest) {
      // 森待機時：左手は左下に軽く添え、いつでも弦へ伸ばせるハンター構え
      lTarget = new THREE.Vector3(-0.56 - bobX, -0.52 - bobY, -0.54);
      lRotX = 0.06;
      lRotY = -0.22;
      lRotZ = 0.14;
    } else if (isBeastMode) {
      const isDrumming = (fighter.beastDrummingTimer || 0) > 0;
      if (isDrumming) {
        const beat = Math.sin(this.animTime * 42.0 + Math.PI);
        lTarget = new THREE.Vector3(-0.28 + beat * 0.12, -0.34 + Math.abs(beat) * 0.08, -0.44 - beat * 0.10);
        lRotX = 0.55;
        lRotY = -0.85;
        lRotZ = -0.45;
        lLerpSpeed = 32;
      } else if (this.beastPunchTimer > 0 && this.beastPunchSide === 'left') {
        // 剛腕薙ぎ払い（左腕）：左外へ大きく引き絞り → 画面を大きく横切って右斜め前へ豪快に薙ぎ払う！
        const pp = 1 - this.beastPunchTimer / Math.max(0.01, this.beastPunchDuration);
        if (pp < 0.22) {
          const w = pp / 0.22;
          lTarget = new THREE.Vector3(THREE.MathUtils.lerp(-0.70, -1.06, w), THREE.MathUtils.lerp(-0.48, -0.30, w), THREE.MathUtils.lerp(-0.58, -0.40, w));
          lRotX = THREE.MathUtils.lerp(0.08, 0.26, w);
          lRotY = THREE.MathUtils.lerp(0.0, 0.72, w);
          lRotZ = THREE.MathUtils.lerp(0.14, 0.58, w);
        } else if (pp < 0.54) {
          const sw = 1 - Math.pow(1 - (pp - 0.22) / 0.32, 3);
          const arcOut = Math.sin(sw * Math.PI);
          lTarget = new THREE.Vector3(
            THREE.MathUtils.lerp(-1.06, 0.52, sw),
            THREE.MathUtils.lerp(-0.30, -0.22, sw) + arcOut * 0.10,
            -0.44 - arcOut * 0.44 - sw * 0.24
          );
          lRotX = 0.26 + arcOut * 0.18;
          lRotY = THREE.MathUtils.lerp(0.72, -1.38, sw);
          lRotZ = THREE.MathUtils.lerp(0.58, -0.72, sw);
        } else {
          const rec = (pp - 0.54) / 0.46;
          const easeR = rec * rec;
          lTarget = new THREE.Vector3(THREE.MathUtils.lerp(0.52, -0.70, easeR), THREE.MathUtils.lerp(-0.22, -0.48, easeR), THREE.MathUtils.lerp(-0.68, -0.58, easeR));
          lRotX = THREE.MathUtils.lerp(0.26, 0.08, easeR);
          lRotY = THREE.MathUtils.lerp(-1.38, 0.0, easeR);
          lRotZ = THREE.MathUtils.lerp(-0.72, 0.14, easeR);
        }
        lLerpSpeed = 44;
      } else if (fighter.isBeastGuarding) {
        lTarget = new THREE.Vector3(-0.66, -0.58, -0.46);
        lRotX = -0.18;
        lRotZ = 0.22;
      } else if (fighter.isBeastLeaping) {
        lTarget = new THREE.Vector3(-0.56, -0.14, -0.66);
        lRotX = 0.62;
        lRotZ = 0.24;
      } else {
        lTarget = new THREE.Vector3(-0.70 - bobX * 1.6, -0.48 - bobY * 1.8, -0.58);
        lRotX = 0.08;
        lRotZ = 0.14;
      }
    } else if (isBeast && (fighter.beastBirdFiring || fighter.isBeastSummonCharging)) {
      const chB = fighter.beastSummonChargeRatio || 0;
      const vibB = fighter.isBeastSummonCharging ? Math.sin(this.animTime * 42.0) * 0.008 * chB : 0;
      lTarget = new THREE.Vector3(
        -0.34 + vibB,
        -0.30 + this.leftRecoil * 0.06 + chB * 0.08,
        -0.74 - this.leftRecoil * 0.08
      );
      lRotX = 0.24 + this.leftRecoil * 0.18;
      lRotY = -0.14;
      lRotZ = 0.12;
      lLerpSpeed = 28;
    } else if (isBlast && (fighter.isBlastAiming || fighter.isBlastScatterAiming || (this.blastCastFlashTimer > 0 && this.blastCastFlashHand === 'left'))) {
      // 爆裂LMB（時限爆弾）＆E（5連拡散・案2）：左手だけを前方へ堂々と突き出して狙い＆発射！
      const aimingL = Boolean(fighter.isBlastAiming || fighter.isBlastScatterAiming);
      const vibL = aimingL ? Math.sin(this.animTime * 46.0) * 0.006 : 0;
      lTarget = new THREE.Vector3(
        -0.34 + vibL,
        -0.30 + this.leftRecoil * 0.08,
        -0.74 + this.leftRecoil * 0.16
      );
      lRotX = 0.20 - this.leftRecoil * 0.24;
      lRotY = -0.14;
      lRotZ = 0.14;
      lLerpSpeed = 26;
    } else if (fighter.isCharging) {
      lTarget = new THREE.Vector3(-0.70, -0.62, -0.50);
      lRotX = -0.22;
      lRotZ = 0.22;
    } else {
      lTarget = new THREE.Vector3(
        -0.62 - bobX + this.leftRecoil * 0.05,
        -0.50 - bobY + this.leftRecoil * 0.07,
        -0.56 - this.leftRecoil * 0.13
      );
      lRotX = this.leftRecoil * 0.26;
      lRotZ = 0.10 - this.leftRecoil * 0.12;
    }
    const lLerp = Math.min(1, lLerpSpeed * dt);
    this.leftPivot.position.lerp(lTarget, lLerp);
    this.leftPivot.rotation.x = THREE.MathUtils.lerp(this.leftPivot.rotation.x, lRotX, lLerp);
    this.leftPivot.rotation.y = THREE.MathUtils.lerp(this.leftPivot.rotation.y, lRotY, lLerp);
    this.leftPivot.rotation.z = THREE.MathUtils.lerp(this.leftPivot.rotation.z, lRotZ, lLerp);

    if (this.leftRecoil > 0.06 && !isEarth && !isForest && !isWind && !isIce && !isLightning && !isDark && !isFire && !isBlast && !isBeast) {
      this.leftCastCircle.visible = true;
      this.leftCastCircle.scale.setScalar(0.5 + this.leftRecoil * 0.55);
      this.leftCastCircle.rotation.z += dt * 12.0;
      this.leftCastCircle.userData.mat.opacity = this.leftRecoil * 0.72;
      this.leftFlameOrb.material.opacity = this.leftRecoil * 0.85;
      this.leftFlameOrb.scale.setScalar(0.55 + this.leftRecoil * 0.8);
      this.leftFlameOrb.rotation.y += dt * 16.0;
    } else {
      this.leftCastCircle.visible = false;
      this.leftFlameOrb.material.opacity = 0;
    }

    if (this.fpRockGlove) {
      if (isEarth && (ch > 0.02 || fighter.isRockRushing)) {
        this.fpRockGlove.visible = true;
        const gloveScale = fighter.isRockRushing ? 1.42 : (0.58 + ch * 0.82);
        this.fpRockGlove.scale.setScalar(gloveScale);
        this.fpRockGlove.userData.runeMat.color.setHex(
          (ch >= 0.95 || fighter.isRockRushing) ? this.pal.magicCore : this.pal.magicMid
        );
      } else {
        this.fpRockGlove.visible = false;
      }
    }

    // 風属性専用（提案A）：両手首の回転気流リング＆RMB三日月チャージ刃の更新
    if (this.fpWindRingL && this.fpWindRingR) {
      if (isWind) {
        const windBoosted = (fighter.windBuffTimer || 0) > 0;
        const spin = windBoosted ? 12.5 : 4.8;
        const pulse = windBoosted ? (1.14 + Math.sin(this.animTime * 18.0) * 0.08) : 1.0;
        this.fpWindRingL.visible = true;
        this.fpWindRingR.visible = true;
        this.fpWindRingL.userData.outer.rotation.z += dt * spin;
        this.fpWindRingL.userData.inner.rotation.z -= dt * spin * 1.4;
        this.fpWindRingL.scale.setScalar(pulse);
        this.fpWindRingR.userData.outer.rotation.z -= dt * spin;
        this.fpWindRingR.userData.inner.rotation.z += dt * spin * 1.4;
        this.fpWindRingR.scale.setScalar(pulse);
        this.fpWindRingL.userData.outerMat.opacity = windBoosted ? 0.96 : 0.68;
        this.fpWindRingR.userData.outerMat.opacity = windBoosted ? 0.96 : 0.68;
      } else {
        this.fpWindRingL.visible = false;
        this.fpWindRingR.visible = false;
      }
    }
    if (this.fpWindChargeArc) {
      if (isWind && fighter.isCharging && ch > 0.02) {
        const ud = this.fpWindChargeArc.userData;
        const isFull = ch >= 0.95;
        const fullPulse = isFull ? (0.86 + 0.14 * Math.sin(this.animTime * 26.0)) : 1.0;
        const edgeSharp = Math.pow(ch, 0.72);

        this.fpWindChargeArc.visible = true;
        this.fpWindChargeArc.scale.set(
          (0.65 + ch * 1.15) * (isFull ? (1.0 + 0.025 * Math.sin(this.animTime * 26.0)) : 1.0),
          0.7 + ch * 0.4,
          0.65 + ch * 0.85
        );
        // NormalBlending の彩度裏打ち気流＋Additive 発光気流で明るい背景でもはっきり見える
        ud.baseMat.color.setHex(this.pal.magicDeep);
        ud.baseMat.opacity = 0.42 + ch * 0.42;
        ud.mat.color.setHex(this.pal.magicMid);
        ud.mat.opacity = 0.56 + ch * 0.42;
        ud.coreMat.opacity = 0.52 + ch * 0.38;

        // 先端発光縁（NormalBlending 縁＋Additive 発光縁＋高輝度コア）
        ud.edgeBaseMat.color.setHex(this.pal.magicMid);
        ud.edgeBaseMat.opacity = (0.42 + edgeSharp * 0.54) * fullPulse;
        ud.edgeRimMat.color.setHex(this.pal.magicMid);
        ud.edgeRimMat.opacity = (0.46 + edgeSharp * 0.54) * fullPulse;
        ud.edgeCoreMat.color.setHex(isFull ? 0xffffff : this.pal.magicCore);
        ud.edgeCoreMat.opacity = (0.28 + edgeSharp * 0.70) * fullPulse;
      } else {
        this.fpWindChargeArc.visible = false;
      }
    }

    // 提案B：Qドロン中の一人称クリスタル・ゴースト化（両袖＆氷刀が透き通る氷の残像に）
    const targetStealthAlpha = fighter.isStealthed ? 0.30 : 1.0;
    this._fpStealthAlpha = THREE.MathUtils.lerp(this._fpStealthAlpha, targetStealthAlpha, Math.min(1, 12 * dt));
    const applySleeveGhost = (sleeveMesh) => {
      if (!sleeveMesh || !sleeveMesh.material) return;
      const isGhost = this._fpStealthAlpha < 0.97;
      sleeveMesh.material.transparent = isGhost;
      sleeveMesh.material.opacity = this._fpStealthAlpha;
      if (sleeveMesh.material.emissive) {
        sleeveMesh.material.emissive.setHex(isGhost ? 0x38bdf8 : 0x000000);
        sleeveMesh.material.emissiveIntensity = isGhost ? 0.55 : 0;
      }
    };
    applySleeveGhost(this.leftSleeveMesh);
    applySleeveGhost(this.rightSleeveMesh);

    const fpKatanaActive = isIce && (fighter.iceKatanaDrawn || this.iceSlashTimer > 0 || this.iceSheatheTimer > 0);
    const drawFlashVal = this.iceDrawFlashTimer > 0 ? Math.sin((this.iceDrawFlashTimer / 0.26) * Math.PI) * 1.15 : 0;

    if (this.fpIceKatana) {
      this.fpIceKatana.visible = fpKatanaActive;
      if (fpKatanaActive) {
        this.fpIceKatana.userData.updateKatanaVisual(this.animTime, this._fpStealthAlpha, this.pal, drawFlashVal);
      }
    }
    if (this.fpIceSayaPivot && this.fpIceSaya && this.fpIceSheathedKatana) {
      if (isIce) {
        this.fpIceSayaPivot.visible = true;
        this.fpIceSaya.visible = true;
        this.fpIceSaya.userData.updateSayaVisual(this._fpStealthAlpha, this.pal);
        // 納刀中は鞘の中に刀（柄＆雪結晶鍔）が収まって見え、抜刀中は空の鞘が左下へわずかに下がる
        const showInSaya = !fpKatanaActive;
        this.fpIceSheathedKatana.visible = showInSaya;
        if (showInSaya) {
          this.fpIceSheathedKatana.userData.updateKatanaVisual(this.animTime, this._fpStealthAlpha, this.pal, 0, false);
        }
        // 納刀時は左下隅に柄と鞘口が控えめに覗き、抜刀時はさらに画面左下外へ退避して視界を完全確保
        const targetSayaX = showInSaya ? -0.74 : -0.86;
        const targetSayaY = showInSaya ? -0.43 : -0.58;
        const targetSayaZ = showInSaya ? -0.60 : -0.55;
        this.fpIceSayaPivot.position.x = THREE.MathUtils.lerp(this.fpIceSayaPivot.position.x, targetSayaX, Math.min(1, 14 * dt));
        this.fpIceSayaPivot.position.y = THREE.MathUtils.lerp(this.fpIceSayaPivot.position.y, targetSayaY, Math.min(1, 14 * dt));
        this.fpIceSayaPivot.position.z = THREE.MathUtils.lerp(this.fpIceSayaPivot.position.z, targetSayaZ, Math.min(1, 14 * dt));
      } else {
        this.fpIceSayaPivot.visible = false;
      }
    }
    if (this.fpIceKunai) {
      const showKunai = isIce && this.kunaiThrowTimer > this.kunaiThrowDuration * 0.45;
      this.fpIceKunai.visible = showKunai;
      if (showKunai) {
        const kp = 1 - this.kunaiThrowTimer / this.kunaiThrowDuration;
        this.fpIceKunai.scale.setScalar(0.75 + kp * 0.55);
      }
    }
    if (this.fpIceHookClaw) {
      const showHookClaw = isIce && Boolean(fighter.isHookAiming);
      this.fpIceHookClaw.visible = showHookClaw;
      if (showHookClaw) {
        this.fpIceHookClaw.rotation.z += dt * 4.2;
      }
    }

    if (this.fpLightningSpear) {
      const isQBuff = (fighter.lightningBuffTimer || 0) > 0;
      const throwProg = this.lightningThrowTimer > 0
        ? (1 - this.lightningThrowTimer / Math.max(0.01, this.lightningThrowDuration))
        : 0;
      const hasSpearVisual = isLightning && Boolean(fighter.lightningHasSpear);
      this.fpLightningSpear.visible = hasSpearVisual;

      if (hasSpearVisual) {
        // Q帯電装填中も堂々たるロング槍サイズを維持し、白黄の高圧放電で強化状態を明確表示
        this.fpLightningSpear.scale.set(isQBuff ? 1.12 : 1.0, isQBuff ? 1.12 : 1.0, 1.0);

        // ガード時は横向き（やや斜め）、エイム＆Q振りかぶり時は前向き水平、待機時は視界を遮らない斜め縦構え
        const isThrowingForward = this.lightningThrowTimer > 0 && throwProg < 0.36;
        const targetSpearRotX = fighter.isLightningGuarding
          ? 1.56
          : (fighter.isLightningAiming || isThrowingForward ? 0.14 : 1.24);
        const targetSpearRotY = fighter.isLightningGuarding ? 0.0 : (fighter.isLightningAiming ? 0.0 : 0.06);
        const targetSpearRotZ = fighter.isLightningGuarding ? 0.0 : 0.12;
        const sRate = Math.min(1, 28 * dt);
        this.fpLightningSpear.rotation.x = THREE.MathUtils.lerp(this.fpLightningSpear.rotation.x, targetSpearRotX, sRate);
        this.fpLightningSpear.rotation.y = THREE.MathUtils.lerp(this.fpLightningSpear.rotation.y, targetSpearRotY, sRate);
        this.fpLightningSpear.rotation.z = THREE.MathUtils.lerp(this.fpLightningSpear.rotation.z, targetSpearRotZ, sRate);

        let intensity = 1.0;
        if (isQBuff) intensity = 2.35;
        if (this.lightningThrowIsBuff && this.lightningThrowTimer > 0 && throwProg >= 0.78) intensity = 2.25;
        if (fighter.isLightningAiming) intensity = Math.max(intensity, 1.35);
        if (fighter.isLightningGuarding) intensity = Math.max(intensity, 1.65);
        if (this.lightningCatchTimer > 0) intensity = Math.max(intensity, 1.9);
        if (this.lightningGuardSparkTimer > 0) intensity = 2.85;
        this.fpLightningSpear.userData.updateSpearVisual(dt, this.animTime, intensity, this.pal);
      }
    }

    const switchProg = this.darkSwitchTimer > 0
      ? (1 - this.darkSwitchTimer / Math.max(0.01, this.darkSwitchDuration))
      : 1.0;
    const matPop = this.darkSwitchTimer > 0
      ? THREE.MathUtils.lerp(0.62, 1.0, 1 - Math.pow(1 - Math.min(1, switchProg * 1.25), 3))
      : 1.0;

    if (this.fpDarkPistol) {
      // 武器完全切替：大鎌モード＆ブラックホール展開中はピストルを完全非表示
      const showPistol = isDark && !isDarkScytheMode && !isDarkBlackHoleMode;
      this.fpDarkPistol.visible = showPistol;
      if (showPistol) {
        this.fpDarkPistol.scale.setScalar(1.04 * (curDarkMode === 'pistol' ? matPop : 1.0));
        if (this.fpDarkPistol.userData.updatePistolVisual) {
          const fProg = this.darkPistolFlashTimer / 0.085;
          const rProg = (fighter.darkReloadTimer || 0) > 0 ? (1 - fighter.darkReloadTimer / 1.25) : 0;
          this.fpDarkPistol.userData.updatePistolVisual(this.animTime, fProg, this.leftRecoil, rProg);
        }
      }
    }

    // 提案A：武器切替時の「闇ボクセル霧散＆具現化」0.16秒アニメーション
    if (this.darkSwitchGroup) {
      const switching = isDark && this.darkSwitchTimer > 0;
      this.darkSwitchGroup.visible = switching;
      if (switching) {
        const p = switchProg;
        const env = Math.sin(p * Math.PI);
        for (let i = 0; i < this.darkSwitchCubes.length; i++) {
          const sc = this.darkSwitchCubes[i];
          if (!sc.isConverge) {
            // 旧武器位置から外側へ霧散して消える
            sc.mesh.visible = this.darkSwitchHasFrom;
            if (!sc.mesh.visible) continue;
            const r = sc.radius * (0.15 + p * 1.25);
            sc.mesh.position.copy(this.darkSwitchFromPos).addScaledVector(sc.dir, r);
            const sz = Math.max(0.002, sc.baseSize * (1 - p) * 1.35);
            sc.mesh.scale.set(sz, sz, sz);
          } else {
            // 新武器位置へ向かって外から収束し具現化する
            sc.mesh.visible = this.darkSwitchHasTo;
            if (!sc.mesh.visible) continue;
            const r = sc.radius * (1.25 * (1 - p));
            sc.mesh.position.copy(this.darkSwitchToPos).addScaledVector(sc.dir, r);
            const sz = Math.max(0.002, sc.baseSize * env * 1.45);
            sc.mesh.scale.set(sz, sz, sz);
          }
          sc.mesh.rotation.set(this.animTime * 12 + i, this.animTime * 9, p * 5);
        }
      }
    }
    // 提案A：ピストル分解 → 大鎌吸収アニメーション更新
    let absorbFlash = 0;
    if (this.darkAbsorbGroup) {
      const absorbing = isDark && this.darkAbsorbTimer > 0;
      this.darkAbsorbGroup.visible = absorbing;
      if (absorbing) {
        const globalP = 1 - this.darkAbsorbTimer / Math.max(0.01, this.darkAbsorbDuration);
        const startBase = new THREE.Vector3(-0.34, -0.34, -0.40);
        const endBase = this.rightPivot.position.clone().add(new THREE.Vector3(0.0, 0.16, -0.14));
        for (let i = 0; i < this.darkAbsorbCubes.length; i++) {
          const ac = this.darkAbsorbCubes[i];
          const localP = THREE.MathUtils.clamp((globalP - ac.delay) / Math.max(0.05, 1.0 - ac.delay), 0, 1);
          const ease = localP * localP * (3 - 2 * localP);
          const pos = startBase.clone().add(ac.startOff).lerp(endBase, ease);
          const arc = Math.sin(localP * Math.PI);
          pos.y += arc * ac.arcLift;
          pos.z += arc * ac.arcDepth;
          ac.mesh.position.copy(pos);
          ac.mesh.rotation.set(this.animTime * 9 + i, this.animTime * 7, localP * 6);
          const sc = ac.baseSize * (0.25 + arc * 1.25);
          ac.mesh.scale.set(sc, sc, sc);
        }
        // 吸収完了の後半で大鎌が強く閃光
        if (globalP > 0.55) {
          absorbFlash = Math.sin(((globalP - 0.55) / 0.45) * Math.PI);
        }
      }
    }

    if (this.fpDarkScythe) {
      // 武器完全切替：使わないときは大鎌をしまい、RMB／Q覚醒中だけ堂々と具現化！
      this.fpDarkScythe.visible = isDarkScytheMode;
      if (isDarkScytheMode) {
        this.fpDarkScythe.scale.setScalar(1.05 * (curDarkMode === 'scythe' ? matPop : 1.0));
        if (this.fpDarkScythe.userData.updateScytheVisual) {
          this.fpDarkScythe.userData.updateScytheVisual(this.animTime, isDarkAwakened, ch, absorbFlash);
        }
      }
    }

    // 提案A：一人称炎RMBフルチャージ到達フラッシュ検知
    const isFireFullFp = isFire && fighter.isCharging && ch >= 0.95;
    if (isFireFullFp && !this._wasFireFullChargeFp) {
      this.fireFullFlashTimer = 0.30;
    }
    this._wasFireFullChargeFp = isFireFullFp;

    // 炎属性の一人称キック脚リグ＆E飛行両手ジェットオーラ更新
    if (this.fpFireLegPivot && this.fpFireLeg) {
      const showKickLeg = isFire && !fighter.isFireFlying && (this.fireKickTimer > 0 || fighter.isCharging || fighter.isFireRushing);
      this.fpFireLegPivot.visible = showKickLeg;
      if (showKickLeg) {
        let legTargetPos;
        let legRotX = 0;
        let legRotY = 0;
        let legRotZ = 0;
        let isHeavyFire = false;
        let fireIntensity = 1.0;

        if (fighter.isFireRushing) {
          // RMB突撃蹴り中：燃え盛る飛び蹴りブーツを画面前方へ突き出し高速微振動！
          const vib = Math.sin(this.animTime * 72.0) * 0.015;
          legTargetPos = new THREE.Vector3(0.08 + vib, -0.24 + vib * 0.6, -0.78);
          legRotX = 1.38;
          legRotY = -0.12;
          legRotZ = 0.14;
          isHeavyFire = true;
          fireIntensity = 1.45;
        } else if (fighter.isCharging) {
          // RMBチャージ中：右下に足をグッと引き絞り、LMB以上に激しい炎を纏う！
          const tremble = ch >= 0.85 ? (Math.random() - 0.5) * 0.016 : 0;
          legTargetPos = new THREE.Vector3(
            THREE.MathUtils.lerp(0.36, 0.24, ch) + tremble,
            THREE.MathUtils.lerp(-0.52, -0.44, ch) + tremble,
            THREE.MathUtils.lerp(-0.46, -0.58, ch)
          );
          legRotX = 0.65 + ch * 0.55;
          legRotY = -0.18;
          legRotZ = 0.24;
          isHeavyFire = true;
          fireIntensity = 0.75 + ch * 0.75;
        } else {
          // LMB二段蹴りアニメーション（3段階キネティック曲線：タメ→超高速スナップ→重い余韻）
          const p = 1 - this.fireKickTimer / Math.max(0.01, this.fireKickDuration);
          let snap;
          if (p < 0.16) {
            snap = -0.14 * (p / 0.16);
          } else if (p < 0.42) {
            const t = (p - 0.16) / 0.26;
            snap = THREE.MathUtils.lerp(-0.14, 1.08, 1 - Math.pow(1 - t, 3));
          } else {
            const t = (p - 0.42) / 0.58;
            snap = THREE.MathUtils.lerp(1.08, 0.92, t * t);
          }

          if (this.fireKickStep === 1) {
            // 1段目：右下 → 左上へ大きく斜めに蹴り上げる！
            const fwdPop = (p >= 0.16 && p < 0.48) ? Math.sin(((p - 0.16) / 0.32) * Math.PI) * 0.28 : 0;
            legTargetPos = new THREE.Vector3(
              THREE.MathUtils.lerp(0.66, -0.42, snap),
              THREE.MathUtils.lerp(-0.68, 0.12, snap),
              -0.52 - fwdPop
            );
            legRotX = THREE.MathUtils.lerp(0.45, 1.25, snap);
            legRotY = THREE.MathUtils.lerp(-0.55, 0.45, snap);
            legRotZ = THREE.MathUtils.lerp(-0.45, 0.92, snap);
          } else {
            // 2段目：中央で足裏（厚底ソール）を正面ど真ん中へドンと突き出す押し蹴り！
            const thrust = (p >= 0.16 && p < 0.52) ? Math.sin(((p - 0.16) / 0.36) * Math.PI) : Math.max(0, 1 - p);
            legTargetPos = new THREE.Vector3(
              0.02,
              THREE.MathUtils.lerp(-0.56, -0.18, Math.max(0, snap)),
              -0.36 - Math.max(0, snap) * 0.52
            );
            // 足裏(-Y面)がカメラ正面(-Z方向)へしっかり向く前蹴り角度！
            legRotX = THREE.MathUtils.lerp(0.75, 1.56, Math.max(0, snap));
            legRotY = 0.0;
            legRotZ = 0.04;
            fireIntensity = 1.15 + thrust * 0.35;
          }
        }

        const legLerp = Math.min(1, (this.fireKickTimer > 0 ? 55 : 26) * dt);
        this.fpFireLegPivot.position.lerp(legTargetPos, legLerp);
        this.fpFireLegPivot.rotation.x = THREE.MathUtils.lerp(this.fpFireLegPivot.rotation.x, legRotX, legLerp);
        this.fpFireLegPivot.rotation.y = THREE.MathUtils.lerp(this.fpFireLegPivot.rotation.y, legRotY, legLerp);
        this.fpFireLegPivot.rotation.z = THREE.MathUtils.lerp(this.fpFireLegPivot.rotation.z, legRotZ, legLerp);
        const isFireEmpFp = Boolean((fighter.fireRushBuffTimer || 0) > 0 || (fighter.isFireRushing && fighter.fireRushEmpowered));
        const fpFlashVal = this.fireFullFlashTimer > 0 ? (this.fireFullFlashTimer / 0.30) : 0;
        this.fpFireLeg.userData.updateFireLeg(this.animTime, fireIntensity * (isFireEmpFp ? 1.18 : 1.0), isHeavyFire || isFireEmpFp, fpFlashVal, isFireEmpFp);
      }
    }

    if (this.fpFireHandAuraL && this.fpFireHandAuraR) {
      const isFlightHands = isFire && Boolean(fighter.isFireFlying);
      const isEmpBuffHands = isFire && !fighter.isFireFlying && (fighter.fireRushBuffTimer || 0) > 0;
      this.fpFireHandAuraL.visible = isFlightHands || isEmpBuffHands;
      this.fpFireHandAuraR.visible = isFlightHands || isEmpBuffHands;
      if (isFlightHands) {
        this.fpFireHandAuraL.position.set(0.06, 0.24, -0.22);
        this.fpFireHandAuraR.position.set(-0.06, 0.24, -0.22);
        this.fpFireHandAuraL.userData.updateAura(this.animTime, 1.25, 0.95, false);
        this.fpFireHandAuraR.userData.updateAura(this.animTime, 1.25, 0.95, false);
      } else if (isEmpBuffHands) {
        // 提案A：Q強化バフ有効中（2.5秒）、一人称手元にも白黄の炎オーラを宿して強化状態を直感伝達！
        this.fpFireHandAuraL.position.set(0.0, 0.03, -0.15);
        this.fpFireHandAuraR.position.set(0.0, 0.03, -0.15);
        this.fpFireHandAuraL.userData.updateAura(this.animTime, 0.62, 0.08, true);
        this.fpFireHandAuraR.userData.updateAura(this.animTime, 0.68, 0.08, true);
      }
    }

    // 爆裂属性：出した手だけ（左手＝LMB/E、右手＝RMB）に赤い二重魔法陣＋薄い自色リングを展開！
    const blastLeftAiming = isBlast && Boolean(fighter.isBlastAiming || fighter.isBlastScatterAiming);
    const blastRightAiming = isBlast && Boolean(fighter.isBlastAccelAiming);
    const flashRatio = this.blastCastFlashTimer / 0.38;
    const blastLeftFlash = isBlast && flashRatio > 0 && this.blastCastFlashHand === 'left';
    const blastRightFlash = isBlast && flashRatio > 0 && this.blastCastFlashHand === 'right';
    const pulseB = 1.0 + Math.sin(this.animTime * 20.0) * 0.08;

    const updateBlastHandCircles = (active, aiming, flashing, inner, outer, themeC) => {
      if (!inner) return;
      if (!active) {
        inner.visible = false;
        outer.visible = false;
        themeC.visible = false;
        return;
      }
      const fR = flashing ? flashRatio : 0;
      const scMain = aiming
        ? (0.94 * pulseB + fR * 0.42)
        : (0.42 + Math.sin(fR * Math.PI * 0.85) * 0.88 * (this.blastCastFlashStrength || 1.0));
      const opMain = aiming ? (0.76 + Math.sin(this.animTime * 18.0) * 0.12) : (fR * 0.92);

      inner.visible = true;
      inner.scale.setScalar(scMain);
      inner.rotation.z += dt * (aiming ? 7.5 : 14.0);
      inner.userData.mat.color.setHex(fR > 0.55 ? 0xfef08a : 0xff1e38);
      inner.userData.mat.opacity = Math.min(0.95, opMain);

      outer.visible = true;
      outer.scale.setScalar(scMain * 1.08);
      outer.rotation.z -= dt * (aiming ? 9.5 : 17.5);
      outer.userData.mat.color.setHex(fR > 0.55 ? 0xff4500 : 0xdc2626);
      outer.userData.mat.opacity = Math.min(0.88, opMain * 0.85);

      themeC.visible = true;
      themeC.scale.setScalar(scMain * 1.14);
      themeC.rotation.z += dt * (aiming ? 5.2 : 10.0);
      themeC.userData.mat.color.setHex(this.pal.magicMid);
      themeC.userData.mat.opacity = Math.min(0.36, opMain * 0.36);
    };

    updateBlastHandCircles(
      blastLeftAiming || blastLeftFlash,
      blastLeftAiming,
      blastLeftFlash,
      this.fpBlastCircleLInner,
      this.fpBlastCircleLOuter,
      this.fpBlastCircleLTheme
    );
    updateBlastHandCircles(
      blastRightAiming || blastRightFlash,
      blastRightAiming,
      blastRightFlash,
      this.fpBlastCircleRInner,
      this.fpBlastCircleROuter,
      this.fpBlastCircleRTheme
    );

    if (!isEarth && !isForest && !isWind && !isIce && !isLightning && !isDark && !isFire && !isBlast && !isBeast && ch > 0.02) {
      this.chargeCoreMat.opacity = 0.35 + ch * 0.45;
      this.chargeCoreMat.color.setHex(ch >= 0.98 ? 0xffffff : this.pal.magicCore);
      this.chargeCore.scale.setScalar(0.45 + ch * 0.72);
      this.chargeCore.rotation.y -= dt * (6.0 + ch * 16.0);
      this.chargeCore.rotation.x += dt * 7.0;

      // 魔法陣の最大サイズ＆不透明度を抑え、照準周りの視認性をクリアに保つ
      this.chargeCircle.visible = true;
      this.chargeCircle.scale.setScalar(0.30 + ch * 0.78);
      this.chargeCircle.rotation.z += dt * (4.0 + ch * 12.0);
      this.chargeCircle.userData.mat.color.setHex(ch >= 0.98 ? 0xffffff : this.pal.magicMid);
      this.chargeCircle.userData.mat.opacity = 0.28 + ch * 0.42;

      this.chargeCircleOuter.visible = true;
      this.chargeCircleOuter.scale.setScalar(0.24 + ch * 0.86);
      this.chargeCircleOuter.rotation.z -= dt * (5.5 + ch * 15.0);
      this.chargeCircleOuter.userData.mat.color.setHex(this.pal.sparkHex);
      this.chargeCircleOuter.userData.mat.opacity = 0.22 + ch * 0.38;
    } else {
      this.chargeCoreMat.opacity = 0;
      this.chargeCircle.visible = false;
      this.chargeCircleOuter.visible = false;
    }

    if (fighter.isBarrierActive) {
      this.barrierShield.visible = true;
      this.barrierShield.rotation.z -= dt * 3.0;
      this.barrierShield.scale.setScalar(1.0);
      this.barrierShield.userData.mat.color.setHex(this.pal.magicMid);
      this.barrierShield.userData.mat.opacity = 0.52;
    } else {
      this.barrierShield.visible = false;
    }
  }

  dispose(camera) {
    camera.remove(this.root);
  }
}

export class ThirdPersonFighterMesh {
  constructor(scene, themeOrTexFactory = 'red') {
    this.scene = scene;
    this.theme = (typeof themeOrTexFactory === 'string' && MAGE_PALETTES[themeOrTexFactory]) ? themeOrTexFactory : 'red';
    this.pal = MAGE_PALETTES[this.theme];
    this.root = new THREE.Group();

    const p = this.pal;
    const t = this.theme;

    // 1. 骨盤ルート（全高 1.74m に対して地面から 0.70m）
    this.pelvisGroup = new THREE.Group();
    this.pelvisGroup.position.set(0, 0.70, 0);
    this.root.add(this.pelvisGroup);
    this.pelvisGroup.add(this._buildPelvisMesh(t, p));

    // 氷属性専用（v30）：三人称の左腰帯刀用・黒漆忍者鞘＆納刀中氷刀
    this.tpIceSayaPivot = new THREE.Group();
    this.tpIceSayaPivot.position.set(-0.28, -0.02, 0.08);
    this.tpIceSayaPivot.rotation.set(1.18, 0.16, 0.24);
    this.pelvisGroup.add(this.tpIceSayaPivot);

    this.tpIceSaya = createIceSayaRig(this.pal.magicMid);
    this.tpIceSaya.scale.setScalar(1.22);
    this.tpIceSayaPivot.add(this.tpIceSaya);

    this.tpIceSheathedKatana = createIceKatanaRig(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    this.tpIceSheathedKatana.scale.setScalar(1.22);
    this.tpIceSayaPivot.add(this.tpIceSheathedKatana);

    // 2. 上半身グループ（骨盤と2マス重なりで完全接続：ワールド Y = 0.76m）
    this.upperBody = new THREE.Group();
    this.upperBody.position.set(0, 0.06, 0);
    this.pelvisGroup.add(this.upperBody);
    this.upperBody.add(this._buildTorsoMesh(t, p));

    this.tpNeckSnake = createCoiledNeckSnakeRig(p.magicMid);
    this.tpNeckSnake.position.set(0, 0.44, 0);
    this.tpNeckSnake.visible = false;
    this.upperBody.add(this.tpNeckSnake);

    // 3. 1枚主体のたっぷり広がるAライン背面大マント（肩ケープの内側へ食い込ませて隙間ゼロ）
    this.capePivot = new THREE.Group();
    this.capePivot.position.set(0, 0.42, 0.08);
    this.capePivot.add(this._buildUnifiedCapeMesh(t, p));
    this.upperBody.add(this.capePivot);

    // 4. 頭部＋内巻きボブヘア＋すっぽり深く被る大フード（胴体上端へ食い込み配置：首浮きゼロ！）
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.43, 0);
    this.headGroup.add(this._buildHeadAndHoodMesh(t, p));
    this.upperBody.add(this.headGroup);

    // 5. 二関節の太めローブ袖＆手（胴体側面へしっかり差し込み配置：腕分離ゼロ！）
    const leftArm = this._buildTwoJointArm(t, p, -1);
    this.leftShoulder = leftArm.shoulder;
    this.leftElbow = leftArm.elbow;
    this.leftShoulder.position.set(-0.24, 0.37, 0);
    this.upperBody.add(this.leftShoulder);

    const rightArm = this._buildTwoJointArm(t, p, 1);
    this.rightShoulder = rightArm.shoulder;
    this.rightElbow = rightArm.elbow;
    this.rightShoulder.position.set(0.24, 0.37, 0);
    this.upperBody.add(this.rightShoulder);

    // 右手先の発光チャージコア（片手スタイリッシュ詠唱の視覚的強調）
    this.handChargeOrbMat = new THREE.MeshBasicMaterial({
      color: p.magicCore,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.handChargeOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.handChargeOrbMat);
    this.handChargeOrb.position.set(0, -0.34, -0.05);
    this.rightElbow.add(this.handChargeOrb);

    // 岩属性RMB用：三人称の右手巨大ボクセル岩グローブ
    this.tpRockGlove = createRockGloveMesh(this.pal.magicMid);
    this.tpRockGlove.position.set(0, -0.36, -0.05);
    this.tpRockGlove.rotation.x = Math.PI * 0.5;
    this.rightElbow.add(this.tpRockGlove);

    // 森属性専用：三人称の右手大型ボクセル長弓（正しい正面向き -PI/2・案①斜めハンター構え・約1.45倍大型化）
    this.tpForestBow = createForestBowRig(this.pal.magicMid);
    this.tpForestBow.position.set(0, -0.36, -0.03);
    this.tpForestBow.rotation.set(-Math.PI * 0.5, 0, -0.45);
    this.tpForestBow.scale.setScalar(1.96);
    this.rightElbow.add(this.tpForestBow);
    this._tpBowGlintTimer = 0;
    this._tpWasFullBow = false;

    // 風属性専用（提案A）：両手首の回転気流リング＆Qバフ上昇気流リング＆RMB三日月チャージ刃
    this.tpWindRingL = createWindWristRing(this.pal.magicMid);
    this.tpWindRingL.position.set(0, -0.30, 0);
    this.tpWindRingL.rotation.x = Math.PI * 0.5;
    this.tpWindRingL.scale.setScalar(1.22);
    this.leftElbow.add(this.tpWindRingL);

    this.tpWindRingR = createWindWristRing(this.pal.magicMid);
    this.tpWindRingR.position.set(0, -0.30, 0);
    this.tpWindRingR.rotation.x = Math.PI * 0.5;
    this.tpWindRingR.scale.setScalar(1.22);
    this.rightElbow.add(this.tpWindRingR);

    // 氷属性専用：三人称の右手大型氷刀＆左手クナイ
    this.tpIceKatana = createIceKatanaRig(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    this.tpIceKatana.position.set(0, -0.34, -0.04);
    this.tpIceKatana.rotation.set(-Math.PI * 0.5, 0, 0);
    this.tpIceKatana.scale.setScalar(1.38);
    this.rightElbow.add(this.tpIceKatana);

    this.tpIceKunai = createIceKunaiHandRig(this.pal.magicMid);
    this.tpIceKunai.position.set(0, -0.34, -0.06);
    this.tpIceKunai.rotation.set(-Math.PI * 0.5, 0, 0);
    this.tpIceKunai.scale.setScalar(1.35);
    this.leftElbow.add(this.tpIceKunai);

    // 雷属性専用（v32）：三人称の右手ロングビリビリ雷槍（通常3.10m・Qバフ時ショート2.05mへ切替）
    this.tpLightningSpear = createDynamicLightningSpearRig(this.theme, {
      length: 3.10,
      thicknessScale: 0.96,
      segs: 14,
    });
    this.tpLightningSpear.position.set(0, -0.34, -0.06);
    this.tpLightningSpear.visible = false;
    this.rightElbow.add(this.tpLightningSpear);

    // 三人称・左手ピストル：左腕を前へ構えた際に銃口が真っ直ぐ正面(-Z)を向くよう -PI/2 補正！
    this.tpDarkPistol = createDarkPistolRig(1.18);
    this.tpDarkPistol.position.set(0.0, -0.38, -0.02);
    this.tpDarkPistol.rotation.set(-Math.PI * 0.5, 0, 0);
    this.tpDarkPistol.visible = false;
    this.leftElbow.add(this.tpDarkPistol);

    // 三人称・右手大鎌（v41大型化）：1.82スケールで敵から見ても圧倒的な死神の巨大三日月シルエット！
    this.tpDarkScythe = createDarkScytheRig(1.82);
    this.tpDarkScythe.position.set(0.10, -0.24, -0.06);
    this.tpDarkScythe.rotation.set(-0.52, -0.18, -0.22);
    this.tpDarkScythe.visible = false;
    this.rightElbow.add(this.tpDarkScythe);

    this.tpWindChargeArc = createWindChargeArc(this.pal.magicMid, this.pal.magicCore, this.pal.magicDeep);
    this.tpWindChargeArc.position.set(0, 1.24, -1.05);
    this.tpWindChargeArc.rotation.order = 'YXZ';
    this.root.add(this.tpWindChargeArc);

    this.tpWindBoostAura = new THREE.Group();
    const vortexTexTp = getWindVortexTexture();
    const auraMat1 = new THREE.MeshBasicMaterial({
      color: p.magicMid,
      map: vortexTexTp,
      vertexColors: true,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const auraMat2 = new THREE.MeshBasicMaterial({
      color: 0xa7f3d0,
      map: vortexTexTp,
      vertexColors: true,
      transparent: true,
      opacity: 0.54,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.tpWindAuraRing1 = new THREE.Mesh(WIND_BOOST_SHELL_INNER_GEO, auraMat1);
    this.tpWindAuraRing2 = new THREE.Mesh(WIND_BOOST_SHELL_OUTER_GEO, auraMat2);
    this.tpWindBoostAura.add(this.tpWindAuraRing1, this.tpWindAuraRing2);
    this.tpWindBoostAura.visible = false;
    this.root.add(this.tpWindBoostAura);

    // 6. 二関節の両脚＋立体丸みブーツ（骨盤内部へ差し込み配置）
    const leftLeg = this._buildTwoJointLeg(t, p);
    this.leftHip = leftLeg.hip;
    this.leftKnee = leftLeg.knee;
    this.leftHip.position.set(-0.115, -0.02, 0);
    this.pelvisGroup.add(this.leftHip);

    const rightLeg = this._buildTwoJointLeg(t, p);
    this.rightHip = rightLeg.hip;
    this.rightKnee = rightLeg.knee;
    this.rightHip.position.set(0.115, -0.02, 0);
    this.pelvisGroup.add(this.rightHip);

    // 炎属性専用（v39）：三人称の両足5色ボクセル炎オーラ＆Eスーパーマン飛行全身炎彗星オーラ
    this.tpFireBootL = createFireVoxelAuraGroup(12, 0.18, 0.34);
    this.tpFireBootL.position.set(0, -0.28, -0.04);
    this.leftKnee.add(this.tpFireBootL);

    this.tpFireBootR = createFireVoxelAuraGroup(16, 0.22, 0.42);
    this.tpFireBootR.position.set(0, -0.28, -0.04);
    this.rightKnee.add(this.tpFireBootR);

    // 炎RMBチャージ専用の多層爆炎コア＋回転炎輪＋提案A収束＆フルチャージフラッシュ
    this.tpFireChargeAura = createFireChargeFootAura();
    this.tpFireChargeAura.position.set(0, -0.28, -0.04);
    this.rightKnee.add(this.tpFireChargeAura);
    this._tpFireFullFlashTimer = 0;
    this._tpWasFireFullCharge = false;

    this.tpFireBodyAura = createFireVoxelAuraGroup(28, 0.56, 1.35);
    this.tpFireBodyAura.position.set(0, 0.25, 0.15);
    this.pelvisGroup.add(this.tpFireBodyAura);

    // 7. チャージ砲予兆用の巨大3D魔法陣（遠目でも視認しやすい現行サイズを維持）＆360度Qバリアドーム
    this.chargeCircle = createMagicCircleGroup(p.magicMid, 1.65);
    this.chargeCircle.position.set(0.24, 1.32, -1.14);
    this.chargeCircle.rotation.order = 'YXZ';
    this.chargeCircle.visible = false;
    this._chargeCircleSpin = 0;
    this.root.add(this.chargeCircle);

    // 爆裂属性の三人称手元赤い二重魔法陣（狙い中＆発射フラッシュ）
    this.tpBlastCircle = createMagicCircleGroup(0xff1e38, 0.96);
    this.tpBlastCircle.rotation.order = 'YXZ';
    this.tpBlastCircle.visible = false;
    this.root.add(this.tpBlastCircle);

    this.tpBlastCircleOuter = createMagicCircleGroup(0xf97316, 1.24);
    this.tpBlastCircleOuter.rotation.order = 'YXZ';
    this.tpBlastCircleOuter.visible = false;
    this.root.add(this.tpBlastCircleOuter);

    this.tpBlastCircleTheme = createMagicCircleGroup(p.magicMid, 1.42);
    this.tpBlastCircleTheme.rotation.order = 'YXZ';
    this.tpBlastCircleTheme.visible = false;
    this.root.add(this.tpBlastCircleTheme);

    this.barrierDomeMat = new THREE.MeshBasicMaterial({
      color: p.magicMid,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    this.barrierDome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.42, 1), this.barrierDomeMat);
    this.barrierDome.position.set(0, 0.98, 0);
    this.barrierDome.visible = false;
    this.root.add(this.barrierDome);

    // 雷Q麻痺状態専用：プレイヤーの全身をバチバチと包む立体ビリビリ電撃アーク（6本のジグザグ稲妻線＋淡電撃シェル）
    this.tpParalyzeGroup = new THREE.Group();
    this.tpParalyzeGroup.visible = false;
    this.tpParalyzeArcs = [];
    this._tpParalyzeJitterTimer = 0;
    const paraShellMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.tpParalyzeShell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), paraShellMat);
    this.tpParalyzeShell.position.set(0, 0.98, 0);
    this.tpParalyzeShell.scale.set(0.82, 1.18, 0.82);
    this.tpParalyzeGroup.add(this.tpParalyzeShell);
    this.tpParalyzeShellMat = paraShellMat;

    for (let aIdx = 0; aIdx < 6; aIdx++) {
      const segs = 7;
      const positions = new Float32Array((segs + 1) * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: aIdx % 2 === 0 ? 0xfef08a : 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      this.tpParalyzeGroup.add(line);
      this.tpParalyzeArcs.push({ line, geo, mat, segs });
    }
    this.root.add(this.tpParalyzeGroup);

    this.tpGorilla = createTpGorillaRig(p.magicMid);
    this.root.add(this.tpGorilla.root);
    this._tpLastBeastPunchSeq = 0;
    this._tpBeastPunchTimer = 0;

    // 8. 浮遊ピクセルオーラ粒子（写真のような控えめで可愛い発光ドット）
    this.ambientPixels = [];
    this._buildAmbientAuraPixels(p);

    // アニメーション補間状態
    this.runPhase = 0;
    this.idleTime = 0;
    this.hurtFlashTimer = 0;
    this._wasOnGround = true;
    this._prevYaw = 0;
    this._yawVelSmooth = 0;
    this._landingSquash = 0;
    this._pelvisYawCurrent = 0;
    this._capeLagPitch = 0;
    this._capeLagSide = 0;

    this.scene.add(this.root);
  }

  _buildAmbientAuraPixels(p) {
    const coreGeo = new THREE.BoxGeometry(0.056, 0.056, 0.056);
    const haloGeo = new THREE.BoxGeometry(0.095, 0.095, 0.095);

    for (let i = 0; i < 8; i++) {
      const grp = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? p.magicCore : p.sparkHex,
        transparent: true,
        opacity: 0.9,
      });
      const haloMat = new THREE.MeshBasicMaterial({
        color: p.magicMid,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      grp.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(haloGeo, haloMat));
      this.root.add(grp);

      this.ambientPixels.push({
        group: grp,
        coreMat,
        haloMat,
        baseAngle: (i / 8) * Math.PI * 2,
        radius: 0.68 + (i % 3) * 0.16,
        baseY: 0.38 + (i / 8) * 1.24,
        speed: 0.5 + (i % 4) * 0.2,
        bobAmp: 0.1 + (i % 3) * 0.05,
        phase: i * 1.41,
      });
    }
  }

  /**
   * 粗めで可愛いボクセル顔＋立体ボブヘア＋すっぽり深く被る大フード（深い中空影で布感を再現）
   */
  _buildHeadAndHoodMesh(themeKey, p) {
    return getCachedVoxelMesh(`v15_head_hood_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);

      // 1. 首（y = -1 .. +1：胴体上端へしっかり差し込んで首浮きを完全防止）
      gb.fillBox(-1, -1, -1, 1, 1, 1, p.skinShadow);

      // 2. 可愛い丸みボクセル顔（幅7マス x=-3..3、高さ5マス y=1..5、奥行6マス z=-3..2）
      gb.fillBox(-3, 1, -3, 3, 5, 2, (x, y, z) => {
        // 下顎の奥・上角を1マス削って柔らかな輪郭
        if (Math.abs(x) === 3 && y === 1 && z === -3) return p.skinShadow;
        if (Math.abs(x) === 3 && z === 2) return null;
        return p.skin;
      });

      // シンプルで可愛い瞳（1×2マス：上濃色・下明色）＆ほっぺチーク
      gb.setSym(2, 3, -3, p.eyeTop);
      gb.setSym(2, 2, -3, p.eyeBot);
      gb.setSym(3, 2, -3, p.blush);

      // 3. ふんわりボブヘア（前髪の段差＋頬を包む内巻きサイド髪＋頭頂＆後頭部）
      // 頭頂・後頭部
      gb.fillBox(-3, 6, -3, 3, 6, 2, p.hairHi);
      gb.fillBox(-3, 2, 2, 3, 6, 3, p.hairDark);
      // 内巻きサイド髪（頬の両脇 x=±4 をふんわり覆う）
      for (const sx of [-1, 1]) {
        gb.fillBox(sx * 4, 2, -3, sx * 4, 6, 2, (x, y, z) => (y >= 5 ? p.hairHi : z >= 1 ? p.hairDark : p.hairMain));
        gb.set(sx * 3, 1, -2, p.hairDark);
      }
      // 立体的な前髪房（額 z=-4 に1マス浮かせて可愛く段差づけ）
      const bangs = [
        [-3, 4, p.hairDark], [-2, 5, p.hairMain], [-1, 4, p.hairHi],
        [ 0, 5, p.hairHi],   [ 1, 4, p.hairMain], [ 2, 5, p.hairMain], [ 3, 4, p.hairDark],
      ];
      bangs.forEach(([bx, yBot, col]) => {
        for (let y = yBot; y <= 6; y++) {
          gb.set(bx, y, -4, y === 6 ? p.hairHi : col);
        }
      });

      // 4. ★すっぽり深く被る大フード（顔・髪の周囲に1〜2マスの空間と深い内側影を確保！）
      // 謎の後頭部突起は一切作らず、丸い布フードがそのまま首・肩ケープへ落ちるシルエット
      for (let y = 0; y <= 9; y++) {
        // 高さごとのフード外径（上が丸くすぼみ、中腹〜下はたっぷり広がる布シルエット）
        const halfX = y === 9 ? 3 : y === 8 ? 5 : y === 7 ? 6 : 6;
        const zFront = y >= 8 ? -4 : -5; // 顔(z=-3)より2マス前へ深くせり出して布のひさしを作る！
        const zBack = y === 9 ? 3 : y === 8 ? 4 : y <= 2 ? 4 : 5;

        for (let x = -halfX; x <= halfX; x++) {
          for (let z = zFront; z <= zBack; z++) {
            // 四隅を丸く面取りして「長方形の箱」感を消す
            const cornerX = Math.abs(x) === halfX;
            const cornerBack = z === zBack;
            const cornerFront = z === zFront;
            if (cornerX && cornerBack && (y >= 7 || y === 0)) continue;
            if (cornerX && cornerFront && y >= 7) continue;

            // 内側空間（x=-4..4, y=0..6, z=-5..3）は中空にくり抜いて「すっぽり被ってる感」を出す！
            const inCavity = Math.abs(x) <= 4 && y <= 6 && z <= 3;
            if (inCavity) continue;

            // さらにフードの「内壁（中空に接する1マス層）」を濃い影色（hoodInner）にして深い陰影を演出
            const isInnerLining =
              (y === 7 && Math.abs(x) <= 4 && z <= 3) ||
              (Math.abs(x) === 5 && y <= 6 && z <= 3) ||
              (z === 4 && Math.abs(x) <= 4 && y <= 6);

            // 前面ひさし縁（z === zFront のアーチ一周）＝白水色（青）／黄金（赤）の可愛いトリム！
            const isFrontTrim =
              (z === zFront && y >= 1 && y <= 8 && (Math.abs(x) >= 5 || y >= 7)) ||
              (z === zFront + 1 && y === 8 && Math.abs(x) <= 4);

            // 底面（y === 0）の前側中央は顔の下を空けつつ、左右と後ろを肩ケープへ綺麗に繋げる
            if (y === 0 && z <= -3 && Math.abs(x) <= 3) continue;

            let col;
            if (isFrontTrim) {
              col = (y >= 6 || Math.abs(x) <= 2) ? p.trimMain : p.trimSub;
            } else if (isInnerLining) {
              col = p.hoodInner;
            } else if (y >= 8) {
              col = p.robeHi;
            } else if (y <= 1 || z === zBack) {
              col = p.robeDark;
            } else {
              col = (z % 2 === 0) ? p.robeMain : p.robeMid;
            }
            gb.set(x, y, z, col);
          }
        }
      }

      // 首元を包むフードの折り返し布襟（頭と胴体の境界を自然に一体化）
      for (let x = -4; x <= 4; x++) {
        gb.set(x, 0, -4, Math.abs(x) <= 2 ? p.trimMain : p.robeMain);
      }

      return gb;
    }, 0.8, 0.03);
  }

  /**
   * 胴体＋ふんわり広がる肩ケープ（首コアを上に伸ばし、肩付け根も内包してパーツ分離を根絶）
   */
  _buildTorsoMesh(themeKey, p) {
    return getCachedVoxelMesh(`v15_torso_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);

      // 1. 胴体インナー（y = 0 .. 6, 幅7マス x=-3..3, 奥行5マス z=-2..2）
      gb.fillBox(-3, 0, -2, 3, 6, 2, (x, y, z) => {
        if (Math.abs(x) === 3 && Math.abs(z) === 2) return null;
        if (z === -2) return Math.abs(x) % 2 === 0 ? p.innerLight : p.innerMain;
        return p.innerDark;
      });

      // 首付け根コア（y = 6 .. 8：headGroup の首と重なって絶対に隙間が見えない）
      gb.fillBox(-2, 6, -1, 2, 8, 1, p.robeDark);

      // 2. 前開きの外ローブ左右（布の厚みを出してV字に開く）
      for (let y = 0; y <= 5; y++) {
        const openHalf = y >= 4 ? 1 : 2;
        for (const sx of [-1, 1]) {
          // 前面左右の布端＋トリム
          for (let ax = openHalf; ax <= 3; ax++) {
            gb.set(sx * ax, y, -3, ax === openHalf ? p.trimMain : p.robeMain);
          }
          // 脇〜背面を包む布シェル
          for (let z = -2; z <= 2; z++) {
            gb.set(sx * 4, y, z, y <= 1 ? p.robeDark : p.robeMain);
          }
        }
        gb.fillBox(-3, y, 3, 3, y, 3, y <= 1 ? p.robeDark : p.robeMid);
      }

      // 3. ★ふんわり広がる丸み肩ケープ（y = 4 .. 7：首元から肩へたっぷり広がる布シルエット）
      const capeRings = [
        { y: 7, rx: 4, rz: 3, isHem: false },
        { y: 6, rx: 5, rz: 3, isHem: false },
        { y: 5, rx: 5, rz: 4, isHem: false },
        { y: 4, rx: 6, rz: 4, isHem: true },
      ];
      capeRings.forEach((rg) => {
        for (let x = -rg.rx; x <= rg.rx; x++) {
          for (let z = -rg.rz; z <= rg.rz; z++) {
            // 四隅を丸く落として柔らかいケープ輪郭にする
            const norm = (x * x) / ((rg.rx + 0.35) ** 2) + (z * z) / ((rg.rz + 0.35) ** 2);
            if (norm > 1.0) continue;
            // 裾段(y=4)は中空の布シェルにして「体からふわっと浮いた布感」を出す！
            if (rg.isHem && norm < 0.56) continue;
            // 前中央の下部はV字に少し開けて胸飾りを見せる
            if (rg.y <= 5 && z <= -3 && Math.abs(x) <= 1) continue;

            const col = rg.isHem
              ? p.trimMain
              : rg.y === 7
                ? p.robeHi
                : z >= 2
                  ? p.robeDark
                  : p.robeMain;
            gb.set(x, rg.y, z, col);
          }
        }
      });

      // 胸元の留め具リボン＆魔法ブローチ
      gb.fillBox(-1, 6, -4, 1, 6, -4, p.trimMain);
      gb.set(0, 6, -4, p.magicMid);
      gb.setSym(1, 5, -4, p.robeHi);

      return gb;
    }, 0.8, 0.04);
  }

  /**
   * 骨盤＋レザーベルト＋たっぷり広がるプリーツ＆サイドローブ裾
   */
  _buildPelvisMesh(themeKey, p) {
    return getCachedVoxelMesh(`v15_pelvis_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);

      // 腰コア（y = -1 .. +2：胴体下端と重なり結合）
      gb.fillBox(-3, -1, -2, 3, 2, 2, (x, y, z) => {
        if (Math.abs(x) === 3 && Math.abs(z) === 2) return null;
        return p.innerDark;
      });
      // レザーベルト一周＆金属バックル
      for (let x = -3; x <= 3; x++) {
        for (let z = -3; z <= 3; z++) {
          if (Math.abs(x) === 3 && Math.abs(z) === 3) continue;
          if (Math.abs(x) < 3 && Math.abs(z) < 3) continue;
          gb.set(x, 1, z, p.belt);
        }
      }
      gb.fillBox(-1, 1, -3, 1, 1, -3, p.buckle);
      gb.set(0, 1, -3, p.belt);

      // 体からふわっと外へ広がるAラインローブ裾（y = -5 .. -1：中空シェルで布感！）
      for (let y = -5; y <= -1; y++) {
        const t = (-1 - y) / 4; // 0=腰, 1=裾
        const rx = 4 + Math.round(t * 1.3);
        const rz = 3 + Math.round(t * 0.8);
        for (let x = -rx; x <= rx; x++) {
          for (let z = -rz; z <= 2; z++) {
            const norm = (x * x) / ((rx + 0.4) ** 2) + (z * z) / ((rz + 0.4) ** 2);
            if (norm > 1.0 || norm < 0.54) continue;
            // 前面中央はプリーツインナースカート、左右は外ローブ＋トリム
            if (z <= -2 && Math.abs(x) <= 1) {
              gb.set(x, y, z, y === -5 ? p.trimSub : (x === 0 ? p.innerLight : p.innerMain));
            } else if (Math.abs(x) >= 2) {
              const isHem = y === -5;
              const isFrontEdge = z <= -2 && Math.abs(x) === 2;
              gb.set(x, y, z, (isHem || isFrontEdge) ? p.trimMain : (y <= -4 ? p.robeMid : p.robeMain));
            }
          }
        }
      }

      return gb;
    }, 0.8, 0.04);
  }

  /**
   * ★1枚主体のたっぷりAライン背面大マント（背中割れゼロ＆ふわっと広がる布ドレープ）
   */
  _buildUnifiedCapeMesh(themeKey, p) {
    return getCachedVoxelMesh(`v15_unified_cape_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);
      const len = 16; // 約 0.93m（足首付近までたっぷり広がる丈）

      for (let iy = 0; iy <= len; iy++) {
        const t = iy / len; // 0=肩, 1=裾
        const y = -iy;
        // 肩から裾へAラインに大きく広がる半径（体からしっかり離れて布感が出る！）
        const rx = 4.6 + t * 3.8;
        const rz = 2.6 + t * 3.4;

        // 背面〜両脇の約200°を切れ目ない1枚アーチで彫刻（背中割れを構造的に根絶）
        const steps = 24;
        for (let s = 0; s <= steps; s++) {
          const ang = -1.72 + (s / steps) * 3.44; // -98° 〜 +98°（背面+Zが0°）
          const pleat = Math.cos(ang * 4.0) * (0.25 + t * 0.55); // ふんわり波打つ布ひだ
          const x = Math.round(Math.sin(ang) * (rx + pleat));
          const z = Math.round(Math.cos(ang) * (rz + pleat) - 0.8 + t * 1.4);

          const isHem = iy === len;
          const isSubTrim = iy === len - 1;
          const isSideTrim = s === 0 || s === steps;

          let col;
          if (isHem || isSideTrim) {
            col = p.trimMain;
          } else if (isSubTrim) {
            col = p.trimSub;
          } else if (pleat > 0.25) {
            col = p.robeHi;
          } else if (pleat < -0.2) {
            col = p.robeDark;
          } else {
            col = p.robeMain;
          }
          gb.set(x, y, z, col);
        }
      }
      return gb;
    }, 0.82, 0.03);
  }

  /**
   * 二関節の太めローブ袖＆ボクセル手（肩付け根を丸く作って肩ケープ内へ完全差し込み）
   */
  _buildTwoJointArm(themeKey, p, side) {
    const shoulder = new THREE.Group();
    const upperMesh = getCachedVoxelMesh(`v15_arm_upper_${themeKey}_${side}`, () => {
      const gb = new VoxelGridBuilder(U);
      // 肩関節の丸みキャップ（y = +1 .. -4：肩ケープ内側へしっかり食い込む）
      gb.fillBox(-1, -4, -1, 1, 1, 1, (x, y, z) => {
        if (y === 1 && (Math.abs(x) === 1 && Math.abs(z) === 1)) return null;
        if (y === -1) return p.trimMain;
        return y >= 0 ? p.robeHi : p.robeMain;
      });
      return gb;
    }, 0.8, 0.04);
    shoulder.add(upperMesh);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.22, 0);
    shoulder.add(elbow);

    const lowerMesh = getCachedVoxelMesh(`v15_arm_lower_${themeKey}_${side}`, () => {
      const gb = new VoxelGridBuilder(U);
      // 肘から手首へふんわり広がる太めの魔導士袖（中空袖口で布感！）
      gb.fillBox(-1, -1, -1, 1, 0, 1, p.robeMain);
      for (let y = -4; y <= -2; y++) {
        const isCuff = y === -4;
        for (let x = -2; x <= 2; x++) {
          for (let z = -2; z <= 2; z++) {
            if (Math.abs(x) === 2 && Math.abs(z) === 2) continue;
            // 袖口の奥を中空にして手を中から出す
            if (y <= -3 && Math.abs(x) <= 1 && Math.abs(z) <= 1) continue;
            gb.set(x, y, z, isCuff ? p.trimMain : p.robeDark);
          }
        }
      }
      // 袖口から覗く小さなボクセル手（2×2相当の丸み）
      gb.fillBox(-1, -5, -1, 1, -3, 1, (x, y, z) => {
        if (y === -5 && (Math.abs(x) === 1 && Math.abs(z) === 1)) return null;
        return y === -5 ? p.skin : p.skinShadow;
      });
      return gb;
    }, 0.8, 0.04);
    elbow.add(lowerMesh);

    return { shoulder, elbow };
  }

  /**
   * 二関節の脚＋丸みブーツ（膝で1マス重なりを持たせて曲げても割れない構造）
   */
  _buildTwoJointLeg(themeKey, p) {
    const hip = new THREE.Group();
    const thighMesh = getCachedVoxelMesh(`v15_leg_thigh_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);
      gb.fillBox(-1, -5, -1, 1, 0, 1, p.tights);
      return gb;
    }, 0.84, 0.03);
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.29, 0);
    hip.add(knee);

    const shinMesh = getCachedVoxelMesh(`v15_leg_shin_${themeKey}`, () => {
      const gb = new VoxelGridBuilder(U);
      // 膝下タイツ
      gb.fillBox(-1, -1, -1, 1, 0, 1, p.tights);
      // 折り返しカフス付きブーツ
      gb.fillBox(-1, -2, -1, 1, -2, 1, p.bootLight);
      gb.fillBox(-1, -5, -1, 1, -3, 1, p.bootMain);
      // 丸く突き出たつま先＆厚底ソール
      gb.fillBox(-1, -5, -2, 1, -4, -2, (x, y) => (y === -4 && Math.abs(x) === 1 ? null : p.bootMain));
      gb.fillBox(-1, -6, -2, 1, -6, 1, p.bootSole);
      return gb;
    }, 0.82, 0.06);
    knee.add(shinMesh);

    return { hip, knee };
  }

  triggerHurtFlash() {
    this.hurtFlashTimer = 0.14;
  }

  _lerpRot(obj, rx, ry, rz, rate) {
    obj.rotation.x = THREE.MathUtils.lerp(obj.rotation.x, rx, rate);
    obj.rotation.y = THREE.MathUtils.lerp(obj.rotation.y, ry, rate);
    obj.rotation.z = THREE.MathUtils.lerp(obj.rotation.z, rz, rate);
  }

  _angleDiff(a, b) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  /**
   * 素手魔導士モーション＆進行方向×視線方向の8方向シームレスブレンド
   * - 左手：通常攻撃（炎弾発射時に前へ押し出す）
   * - 右手：スタイリッシュ片手チャージ（半身を作って右手だけを鋭く前へ突き出す）
   */
  update(fighter, dt, cameraPos) {
    this.root.position.copy(fighter.position);
    this.root.rotation.y = fighter.yaw;

    this.idleTime += dt;

    const yawDelta = this._angleDiff(this._prevYaw, fighter.yaw);
    this._prevYaw = fighter.yaw;
    const rawYawVel = dt > 0.0001 ? THREE.MathUtils.clamp(yawDelta / dt, -8, 8) : 0;
    this._yawVelSmooth = THREE.MathUtils.lerp(this._yawVelSmooth, rawYawVel, Math.min(1, 10 * dt));

    if (!this._wasOnGround && fighter.onGround) {
      this._landingSquash = Math.min(1.0, Math.abs(fighter.velocity.y) * 0.055 + 0.38);
    }
    this._wasOnGround = fighter.onGround;
    this._landingSquash = Math.max(0, this._landingSquash - dt * 4.6);

    const forward = fighter.getForwardHorizontal();
    const right = fighter.getRightVector();
    const localFwd = fighter.velocity.x * forward.x + fighter.velocity.z * forward.z;
    const localRight = fighter.velocity.x * right.x + fighter.velocity.z * right.z;
    const horizSpeed = Math.hypot(localFwd, localRight);
    const totalSpeed = fighter.velocity.length();
    const moveBlend = THREE.MathUtils.clamp((horizSpeed - 0.8) / 6.0, 0, 1);

    const dirSign = localFwd < -1.2 ? -1 : 1;
    this.runPhase += dt * (4.0 + horizSpeed * 0.78) * dirSign;

    const isBeastTp = fighter.elementId === 'beast';
    const isBeastModeTp = isBeastTp && Boolean(fighter.isBeastMode);

    if (this.tpGorilla) {
      this.pelvisGroup.visible = !isBeastModeTp;
      this.tpGorilla.root.visible = isBeastModeTp;
      if (isBeastModeTp) {
        if ((fighter.beastPunchSeq || 0) > this._tpLastBeastPunchSeq) {
          this._tpLastBeastPunchSeq = fighter.beastPunchSeq;
          this._tpBeastPunchTimer = 0.48;
        }
        if (this._tpBeastPunchTimer > 0) this._tpBeastPunchTimer = Math.max(0, this._tpBeastPunchTimer - dt);

        const g = this.tpGorilla;
        if (g.updateWisps) g.updateWisps(this.idleTime);
        const walkSwing = Math.sin(this.runPhase * 0.85) * moveBlend;
        const isDrumTp = (fighter.beastDrummingTimer || 0) > 0;
        const isGuardTp = Boolean(fighter.isBeastGuarding);
        const isLeapTp = Boolean(fighter.isBeastLeaping);

        g.torsoPivot.position.y = 1.15 + Math.abs(walkSwing) * 0.14 - this._landingSquash * 0.25;
        g.torsoPivot.rotation.set(isLeapTp ? 0.42 : (0.14 + moveBlend * 0.14), 0, walkSwing * 0.08);
        g.headPivot.rotation.set(THREE.MathUtils.clamp(-(fighter.pitch || 0) * 0.5, -0.5, 0.4), 0, 0);
        g.jawPivot.rotation.x = isDrumTp ? (0.48 + Math.sin(this.idleTime * 28) * 0.14) : (this._tpBeastPunchTimer > 0 ? 0.38 : 0.08);

        g.leftLeg.rotation.x = walkSwing * 0.65;
        g.rightLeg.rotation.x = -walkSwing * 0.65;

        if (isDrumTp) {
          const bL = Math.sin(this.idleTime * 42.0);
          const bR = Math.sin(this.idleTime * 42.0 + Math.PI);
          g.leftArm.shPivot.rotation.set(-0.95, 0, 0.55 - bL * 0.28);
          g.leftArm.elPivot.rotation.set(-1.35 + bL * 0.35, 0, 0);
          g.rightArm.shPivot.rotation.set(-0.95, 0, -0.55 + bR * 0.28);
          g.rightArm.elPivot.rotation.set(-1.35 + bR * 0.35, 0, 0);
        } else if (isGuardTp) {
          g.rightArm.shPivot.rotation.set(-1.35, 0.55, -0.45);
          g.rightArm.elPivot.rotation.set(-1.25, 0, 0);
          g.leftArm.shPivot.rotation.set(-0.35, 0, 0.25);
          g.leftArm.elPivot.rotation.set(-0.45, 0, 0);
        } else if (this._tpBeastPunchTimer > 0) {
          // 三人称ゴリラ剛腕薙ぎ払い：胴体を逆捻りして肩を水平に開き、大腕を前方160°へブンッと振り抜く！
          const pp = 1 - this._tpBeastPunchTimer / 0.48;
          let twist;
          let armSweep;
          if (pp < 0.24) {
            const w = pp / 0.24;
            twist = -0.58 * w;
            armSweep = -0.85 * w;
          } else if (pp < 0.58) {
            const s = 1 - Math.pow(1 - (pp - 0.24) / 0.34, 3);
            twist = THREE.MathUtils.lerp(-0.58, 0.72, s);
            armSweep = THREE.MathUtils.lerp(-0.85, 1.42, s);
          } else {
            const r = (pp - 0.58) / 0.42;
            twist = THREE.MathUtils.lerp(0.72, 0.0, r * r);
            armSweep = THREE.MathUtils.lerp(1.42, 0.0, r * r);
          }
          const rightSide = (fighter.beastPunchStep || 0) % 2 === 1;
          if (rightSide) {
            // 右腕で右→左へ薙ぎ払い
            g.torsoPivot.rotation.y = twist;
            g.rightArm.shPivot.rotation.set(-1.32, armSweep * 0.95, -1.08 + Math.max(0, armSweep) * 0.45);
            g.rightArm.elPivot.rotation.set(-0.22, 0, 0);
            g.leftArm.shPivot.rotation.set(0.28, 0, 0.35);
            g.leftArm.elPivot.rotation.set(-0.55, 0, 0);
          } else {
            // 左腕で左→右へ薙ぎ払い
            g.torsoPivot.rotation.y = -twist;
            g.leftArm.shPivot.rotation.set(-1.32, -armSweep * 0.95, 1.08 - Math.max(0, armSweep) * 0.45);
            g.leftArm.elPivot.rotation.set(-0.22, 0, 0);
            g.rightArm.shPivot.rotation.set(0.28, 0, -0.35);
            g.rightArm.elPivot.rotation.set(-0.55, 0, 0);
          }
        } else if (isLeapTp) {
          g.leftArm.shPivot.rotation.set(-2.25, 0, 0.35);
          g.leftArm.elPivot.rotation.set(-0.35, 0, 0);
          g.rightArm.shPivot.rotation.set(-2.25, 0, -0.35);
          g.rightArm.elPivot.rotation.set(-0.35, 0, 0);
        } else {
          g.leftArm.shPivot.rotation.set(-0.25 - walkSwing * 0.72, 0, 0.16);
          g.leftArm.elPivot.rotation.set(-0.28, 0, 0);
          g.rightArm.shPivot.rotation.set(-0.25 + walkSwing * 0.72, 0, -0.16);
          g.rightArm.elPivot.rotation.set(-0.28, 0, 0);
        }

        if (this.hurtFlashTimer > 0) {
          g.mat.emissive.setHex(0xef4444);
          g.mat.emissiveIntensity = 0.65;
        } else {
          g.mat.emissive.setHex(0x000000);
          g.mat.emissiveIntensity = 0;
        }
      }
    }

    if (this.tpNeckSnake) {
      const showTpSnake = isBeastTp && !isBeastModeTp && (fighter.beastSnakeTimer || 0) <= 0;
      this.tpNeckSnake.visible = showTpSnake;
      if (showTpSnake && this.tpNeckSnake.userData.headPivot) {
        this.tpNeckSnake.userData.headPivot.rotation.y = Math.sin(this.idleTime * 2.8) * 0.22;
        this.tpNeckSnake.userData.headPivot.rotation.x = Math.cos(this.idleTime * 2.1) * 0.12;
      }
    }

    const isFireKickingTp = fighter.elementId === 'fire' && (fighter.fireKickAnimTimer || 0) > 0;
    const isFireChargingTp = fighter.elementId === 'fire' && Boolean(fighter.isCharging);
    const r = Math.min(1, (isFireKickingTp ? 36 : (isFireChargingTp ? 18 : 13)) * dt);

    // 下半身の進行方向デカップリング（前進・斜め・横ストレイフ・後退をシームレスに遷移）
    let targetPelvisYaw = 0;
    if (horizSpeed > 1.2 && !fighter.isSliding) {
      if (localFwd >= -1.2) {
        const moveAngle = Math.atan2(localRight, Math.max(0.2, localFwd));
        targetPelvisYaw = THREE.MathUtils.clamp(-moveAngle * 0.7, -0.88, 0.88);
      } else {
        const backAngle = Math.atan2(localRight, -localFwd);
        targetPelvisYaw = THREE.MathUtils.clamp(backAngle * 0.45, -0.52, 0.52);
      }
    }
    this._pelvisYawCurrent = THREE.MathUtils.lerp(this._pelvisYawCurrent, targetPelvisYaw, Math.min(1, 11 * dt));

    let pelvisY = 0.70 - this._landingSquash * 0.12;
    let pelvisRx = 0, pelvisRz = 0;
    let torsoRx = 0;
    let torsoRy = -this._pelvisYawCurrent;
    let headRx = THREE.MathUtils.clamp(fighter.pitch * 0.48, -0.32, 0.32);
    let headRy = 0;

    // 素手魔導士の自然な基本構え（太めのローブ袖が体と干渉しない柔らかな開き）
    let lShX = 0.24, lShZ = -0.22, lElX = 0.45;
    let rShX = 0.28, rShZ =  0.22, rElX = 0.42;
    let lHipX = 0, lHipZ = 0, lKneeX = -this._landingSquash * 0.48;
    let rHipX = 0, rHipZ = 0, rKneeX = -this._landingSquash * 0.48;

    if (fighter.elementId === 'blast' && fighter.isBlastUltChanneling) {
      const p = fighter.blastUltProgress || 0;
      const vib = Math.sin(this.idleTime * 44.0) * 0.04 * p;
      pelvisY = 1.06 + Math.sin(this.idleTime * 8.0) * 0.06;
      torsoRx = -0.18 - p * 0.14;
      headRx = -0.28 - p * 0.18;
      lShX = 0.25 + vib; lShZ = -1.28 - p * 0.18; lElX = 0.15;
      rShX = 0.25 - vib; rShZ =  1.28 + p * 0.18; rElX = 0.15;
      lHipX = -0.08; lHipZ = -0.16; lKneeX = -0.10;
      rHipX = -0.08; rHipZ =  0.16; rKneeX = -0.10;
    } else if (fighter.elementId === 'fire' && fighter.isFireFlying) {
      // 【炎E：紅蓮彗星飛行】体を水平に前傾させ、両腕を体側〜後方へ格好良く流して袖と大マントが風になびく高速飛行！
      pelvisY = 0.86;
      pelvisRx = -1.28 + THREE.MathUtils.clamp((fighter.pitch || 0) * 0.65, -0.55, 0.55);
      pelvisRz = THREE.MathUtils.clamp(-this._yawVelSmooth * 0.16, -0.45, 0.45);
      torsoRx = -0.16;
      headRx = 0.92;
      lShX = -0.78; lShZ = -0.34; lElX = 0.18;
      rShX = -0.78; rShZ =  0.34; rElX = 0.18;
      lHipX = -0.14; lKneeX = -0.12;
      rHipX = -0.20; rKneeX = -0.14;
    } else if (fighter.elementId === 'fire' && fighter.isFireRushing) {
      // 【炎RMB：爆炎突撃蹴り】右脚を前方へ真っ直ぐ伸ばし左脚を畳む豪快な飛び蹴り姿勢！
      pelvisY = 0.80;
      pelvisRx = 0.48;
      torsoRx = 0.18;
      torsoRy += 0.34;
      headRy = -0.34;
      lShX = -0.55; lShZ = -0.52; lElX = 0.35;
      rShX = -0.35; rShZ =  0.58; rElX = 0.42;
      rHipX = 1.68; rKneeX = -0.06; // 突き出した爆炎飛び蹴り脚！
      lHipX = -0.38; lKneeX = -1.35;
    } else if (fighter.elementId === 'fire' && (fighter.fireKickAnimTimer || 0) > 0) {
      // 【炎LMB：烈火二連蹴り（v40大迫力版）】1段目:頭上近くまで一直線に跳ね上げるハイキック / 2段目:溜め→足裏正面突き抜き！
      const step = fighter.fireKickAnimStep || 1;
      const kDur = step === 2 ? 0.42 : 0.36;
      const kp = 1 - Math.min(1, fighter.fireKickAnimTimer / kDur);
      if (step === 1) {
        let snap;
        if (kp < 0.16) snap = -0.15 * (kp / 0.16);
        else if (kp < 0.44) snap = THREE.MathUtils.lerp(-0.15, 1.0, 1 - Math.pow(1 - (kp - 0.16) / 0.28, 3));
        else snap = THREE.MathUtils.lerp(1.0, 0.72, (kp - 0.44) / 0.56);

        pelvisY = 0.74 + Math.max(0, snap) * 0.14;
        pelvisRx = 0.56 * Math.max(0, snap);
        pelvisRz = 0.40 * Math.max(0, snap);
        torsoRx = 0.18 * Math.max(0, snap);
        torsoRy += THREE.MathUtils.lerp(0.62, -0.82, Math.max(0, snap));
        headRy = -torsoRy * 0.72;
        // 頭上近くまで一直線に蹴り上げるダイナミックハイキック！
        rHipX = THREE.MathUtils.lerp(-0.30, 2.48, Math.max(0, snap));
        rHipZ = THREE.MathUtils.lerp(0.55, -0.42, Math.max(0, snap));
        rKneeX = -0.08;
        lHipX = -0.28; lKneeX = -0.36;
        lShX = -0.48; lShZ = -0.78; lElX = 0.24;
        rShX = -0.52; rShZ =  0.76; rElX = 0.24;
      } else {
        // 2段目：0..0.22で膝を胸まで深く抱え込み → 0.22..0.52で体を反らして足裏を正面やや上へドーンと突き抜く！
        let thrust;
        if (kp < 0.22) thrust = 0;
        else if (kp < 0.50) thrust = 1 - Math.pow(1 - (kp - 0.22) / 0.28, 3);
        else thrust = THREE.MathUtils.lerp(1.0, 0.78, (kp - 0.50) / 0.50);

        pelvisY = 0.74 + thrust * 0.08;
        pelvisRx = 0.52 * thrust;
        torsoRx = 0.24 * thrust;
        rHipX = THREE.MathUtils.lerp(0.65, 2.02, thrust);
        rHipZ = 0.0;
        rKneeX = THREE.MathUtils.lerp(-1.65, -0.04, thrust);
        lHipX = -0.38; lKneeX = -0.46;
        lShX = -0.58; lShZ = -0.68; lElX = 0.26;
        rShX = -0.58; rShZ =  0.68; rElX = 0.26;
      }
    } else if (fighter.elementId === 'fire' && fighter.isCharging) {
      // 【炎RMBチャージ（地上・空中共通）】両腕はバランス取りに横〜後方へ引き、右脚（蹴り脚）を折り畳んで高く構え溜める！
      const ch = fighter.chargeRatio || 0;
      const fullVib = ch >= 0.95 ? Math.sin(this.idleTime * 52.0) * 0.035 : 0;
      pelvisY = (fighter.onGround ? 0.72 : (0.80 + Math.sin(this.idleTime * 4.2) * 0.07)) + ch * 0.06;
      pelvisRx = 0.14 + ch * 0.24;
      pelvisRz = 0.08 + ch * 0.14;
      torsoRx = 0.06 + ch * 0.12;
      torsoRy += 0.34 + ch * 0.28;
      headRy = -(0.34 + ch * 0.28);
      // 両手は前に出さず横〜後方へ広げて格闘家らしくバランスを取る！
      lShX = -0.35 - ch * 0.28; lShZ = -0.56 - ch * 0.22; lElX = 0.58;
      rShX = -0.42 - ch * 0.32; rShZ =  0.54 + ch * 0.24; rElX = 0.65;
      // 蹴り脚（右脚）を膝を深く折り畳みながら胸〜腰高までグッと引き上げて溜める！
      rHipX = THREE.MathUtils.lerp(1.12, 1.74, ch) + fullVib;
      rHipZ = 0.14 + ch * 0.12;
      rKneeX = THREE.MathUtils.lerp(-1.32, -1.58, ch);
      // 軸足（左脚）：地上は踏ん張り、空中は軽く曲げて浮遊
      lHipX = fighter.onGround ? (-0.10 - ch * 0.12) : (0.22 + Math.sin(this.idleTime * 4.5) * 0.08);
      lKneeX = fighter.onGround ? (-0.28 - ch * 0.18) : -0.58;
    } else if (fighter.elementId === 'fire' && (fighter.fireBackstepTimer || 0) > 0) {
      // 【炎Q：焔跳びバックステップ】上方向メインで炎を噴いて高く跳び上がるポーズ
      pelvisY = 0.82;
      pelvisRx = 0.28;
      torsoRx = 0.12;
      lShX = 0.45; lShZ = -0.58; rShX = 0.45; rShZ = 0.58;
      lHipX = 0.62; lKneeX = -1.12; rHipX = 0.38; rKneeX = -0.92;
    } else if (fighter.dashTimer > 0) {
      // 【エアダッシュ】：進行方向へ流線型に傾き、両袖を風へ流す疾走ポーズ
      pelvisY = 0.75;
      pelvisRx = -0.36 * Math.sign(localFwd || 1);
      pelvisRz = THREE.MathUtils.clamp(-localRight * 0.022, -0.4, 0.4);
      torsoRx = -0.18;
      headRx = THREE.MathUtils.clamp(headRx + 0.22, -0.32, 0.32);
      lShX = -0.65; lShZ = -0.42; lElX = 0.22;
      rShX = -0.65; rShZ =  0.42; rElX = 0.22;
      lHipX = 0.38;  lKneeX = -0.88;
      rHipX = -0.46; rKneeX = -0.34;
    } else if (fighter.isHovering || (!fighter.onGround && fighter.isCharging)) {
      // 【空中ホバリング・片手スタイリッシュチャージ】：左手を軽く引いて半身を作り、右手だけを鋭く前へ！
      pelvisY = 0.8 + Math.sin(this.idleTime * 3.8) * 0.09;
      pelvisRx = 0.09;
      torsoRx = 0.04;
      torsoRy += 0.24; // 右肩を前へ出すスタイリッシュな半身
      headRy = -0.24;  // 顔はまっすぐ相手を睨み続ける
      lShX = -0.28; lShZ = -0.36; lElX = 0.55;
      rShX =  1.52; rShZ =  0.12; rElX = 0.08;
      const dL = Math.sin(this.idleTime * 4.2);
      const dR = Math.sin(this.idleTime * 4.2 + Math.PI * 0.85);
      lHipX = 0.3 + dL * 0.14;
      lKneeX = -0.5 - (dL * 0.5 + 0.5) * 0.44;
      rHipX = 0.18 + dR * 0.14;
      rKneeX = -0.38 - (dR * 0.5 + 0.5) * 0.46;
    } else if (fighter.isWallRunning && fighter.wallNormal) {
      const wallSide = Math.sign(fighter.wallNormal.dot(right)) || 1;
      pelvisY = 0.68;
      pelvisRx = -0.18;
      pelvisRz = wallSide * 0.38;
      torsoRx = -0.12;
      const runS = Math.sin(this.runPhase * 1.25);
      lShX = -0.45; lShZ = -0.5; lElX = 0.32;
      rShX = -0.45; rShZ =  0.5; rElX = 0.32;
      lHipX = runS * 0.82;  lKneeX = runS > 0 ? -0.3 : -1.12;
      rHipX = -runS * 0.82; rKneeX = -runS > 0 ? -0.3 : -1.12;
    } else if (fighter.isSliding) {
      pelvisY = 0.36;
      pelvisRx = 0.44;
      torsoRx = -0.12;
      lShX = -0.2; lShZ = -0.68; lElX = 0.36;
      rShX =  0.6; rShZ =  0.42; rElX = 0.28;
      lHipX = 1.02;  lKneeX = -0.18;
      rHipX = -0.22; rKneeX = -1.28;
    } else if (!fighter.onGround) {
      // 【ジャンプ／空中滑空】：両袖と大マントを大きく広げて舞うシルエット
      pelvisY = 0.74;
      const rising = fighter.velocity.y > 0.6;
      pelvisRx = THREE.MathUtils.clamp(-localFwd * 0.014, -0.2, 0.2) + (rising ? -0.07 : 0.07);
      pelvisRz = THREE.MathUtils.clamp(-localRight * 0.016, -0.24, 0.24);
      const wave = Math.sin(this.idleTime * 6.0) * 0.08;
      lShX = 0.22; lShZ = -(0.72 + wave); lElX = 0.34;
      rShX = 0.22; rShZ =  (0.72 + wave); rElX = 0.34;
      if (rising) {
        lHipX = 0.8;   lKneeX = -1.06;
        rHipX = -0.24; rKneeX = -0.42;
      } else {
        lHipX = 0.28;  lKneeX = -0.5;
        rHipX = -0.14; rKneeX = -0.34;
      }
    } else {
      // 【地上：待機 ⇄ 8方向シームレス走行ブレンド】
      const breath = Math.sin(this.idleTime * 2.8);
      const stride = Math.sin(this.runPhase);
      const strideOpp = Math.sin(this.runPhase + Math.PI);
      const runBounce = Math.abs(Math.cos(this.runPhase)) * 0.06 * moveBlend;

      const bankFwd = THREE.MathUtils.clamp(-localFwd * 0.018, -0.24, 0.14);
      const bankSide = THREE.MathUtils.clamp(-localRight * 0.015, -0.2, 0.2);

      pelvisY = (0.70 - moveBlend * 0.05 + runBounce + breath * 0.014 * (1 - moveBlend)) - this._landingSquash * 0.12;
      pelvisRx = bankFwd * 0.5;
      pelvisRz = bankSide;
      torsoRx = bankFwd * 0.56 - 0.03;
      torsoRy += stride * 0.09 * moveBlend;

      const strafeRatio = horizSpeed > 0.5 ? Math.abs(localRight) / horizSpeed : 0;
      const legSwingAmp = 0.84 * moveBlend;
      lHipX = stride * legSwingAmp + 0.04 * (1 - moveBlend);
      rHipX = strideOpp * legSwingAmp - 0.04 * (1 - moveBlend);
      lHipZ = -strafeRatio * Math.max(0, stride) * 0.2 * moveBlend;
      rHipZ =  strafeRatio * Math.max(0, strideOpp) * 0.2 * moveBlend;

      const kneeBendL = stride * dirSign > 0 ? -0.18 - Math.abs(stride) * 0.26 : -1.12 * Math.abs(stride);
      const kneeBendR = strideOpp * dirSign > 0 ? -0.18 - Math.abs(strideOpp) * 0.26 : -1.12 * Math.abs(strideOpp);
      lKneeX = THREE.MathUtils.lerp(-0.08, kneeBendL, moveBlend) - this._landingSquash * 0.42;
      rKneeX = THREE.MathUtils.lerp(-0.06, kneeBendR, moveBlend) - this._landingSquash * 0.42;

      // 素手の軽やかな腕振り（太めの袖が綺麗に揺れる）
      lShX = 0.18 + strideOpp * 0.58 * moveBlend;
      lShZ = -0.22 - moveBlend * 0.14;
      lElX = 0.42 + breath * 0.04 + Math.max(0, strideOpp) * 0.25 * moveBlend;

      rShX = 0.18 + stride * 0.58 * moveBlend;
      rShZ = 0.22 + moveBlend * 0.14;
      rElX = 0.42 + breath * 0.04 + Math.max(0, stride) * 0.25 * moveBlend;
    }

    // --- 攻撃・詠唱による上半身オーバーライド ---
    if (isBeastTp && !isBeastModeTp && ((fighter.beastSnakeTimer || 0) > 0 || fighter.beastBirdFiring)) {
      const aimPitchB = THREE.MathUtils.clamp(fighter.pitch || 0, -0.9, 0.9);
      if ((fighter.beastSnakeTimer || 0) > 0) {
        rShX = 1.62 + aimPitchB * 0.85; rShZ = 0.16; rElX = 0.12;
      } else {
        lShX = 1.54 + aimPitchB * 0.85; lShZ = -0.06; lElX = 0.08;
      }
    } else if (fighter.elementId === 'blast' && !fighter.isBlastUltChanneling && (fighter.isBlastAiming || fighter.isBlastAccelAiming || fighter.isBlastScatterAiming || (fighter.blastCastFlashTimer || 0) > 0.02)) {
      const useRight = Boolean(fighter.isBlastAccelAiming || ((fighter.blastCastFlashTimer || 0) > 0.02 && fighter.blastCastHand === 'right' && !fighter.isBlastAiming && !fighter.isBlastScatterAiming));
      const aimPitch = THREE.MathUtils.clamp(fighter.pitch || 0, -0.9, 0.9);
      if (useRight) {
        rShX = 1.52 + aimPitch * 0.85; rShZ = 0.06; rElX = 0.08;
      } else {
        lShX = 1.52 + aimPitch * 0.85; lShZ = -0.06; lElX = 0.08;
      }
    } else if (fighter.isRockRushing) {
      torsoRx = 0.34;
      torsoRy += 0.42;
      headRy = -0.35;
      lShX = -0.55; lShZ = -0.45; lElX = 0.65;
      rShX =  1.72; rShZ =  0.04; rElX = 0.05;
    } else if (fighter.isSlamDiving || (fighter.groundSlamAnimTimer && fighter.groundSlamAnimTimer > 0)) {
      torsoRx = 0.44;
      lShX = 1.68; lShZ = -0.22; lElX = 0.32;
      rShX = 1.68; rShZ =  0.22; rElX = 0.32;
    } else if (fighter.elementId === 'ice' && (fighter.iceSlashAnimTimer || 0) > 0) {
      // 氷属性LMB両手三連斬（三人称殺陣：両腕を揃えて右袈裟→左逆袈裟→大回転横薙ぎ払い！）
      const sDur = (fighter.iceSlashAnimStep || 1) === 3 ? 0.42 : 0.28;
      const sProg = 1 - Math.min(1, (fighter.iceSlashAnimTimer || 0) / sDur);
      const step = fighter.iceSlashAnimStep || 1;
      if (step === 1) {
        torsoRx = 0.22;
        torsoRy += THREE.MathUtils.lerp(0.68, -0.78, sProg);
        headRy = -torsoRy * 0.65;
        rShX = THREE.MathUtils.lerp(2.35, 0.48, sProg);
        rShZ = THREE.MathUtils.lerp(0.55, -0.72, sProg);
        rElX = 0.24;
        // 左手も柄尻を追って両手で斬り下ろす
        lShX = THREE.MathUtils.lerp(2.15, 0.58, sProg);
        lShZ = THREE.MathUtils.lerp(0.75, -0.25, sProg);
        lElX = 0.48;
      } else if (step === 2) {
        torsoRx = 0.16;
        torsoRy += THREE.MathUtils.lerp(-0.74, 0.72, sProg);
        headRy = -torsoRy * 0.65;
        rShX = THREE.MathUtils.lerp(0.45, 2.25, sProg);
        rShZ = THREE.MathUtils.lerp(-0.72, 0.68, sProg);
        rElX = 0.28;
        lShX = THREE.MathUtils.lerp(0.55, 2.05, sProg);
        lShZ = THREE.MathUtils.lerp(-0.22, 0.78, sProg);
        lElX = 0.52;
      } else {
        torsoRx = 0.28;
        torsoRy += THREE.MathUtils.lerp(1.08, -1.16, Math.min(1, sProg * 1.35));
        headRy = -torsoRy * 0.55;
        rShX = 1.48;
        rShZ = THREE.MathUtils.lerp(1.18, -1.08, Math.min(1, sProg * 1.35));
        rElX = 0.14;
        lShX = 1.42;
        lShZ = THREE.MathUtils.lerp(0.85, -0.58, Math.min(1, sProg * 1.35));
        lElX = 0.45;
      }
    } else if (fighter.elementId === 'ice' && (fighter.isHookReeling || fighter.isHookAiming)) {
      // 氷属性Eフックショットエイム＆牽引中：左腕を照準方向へ突き出す忍者構え
      torsoRx = fighter.isHookReeling ? 0.34 : 0.12;
      torsoRy -= 0.32;
      headRy = 0.32;
      lShX = 1.58 + THREE.MathUtils.clamp((fighter.pitch || 0) * 0.7, -0.5, 0.5);
      lShZ = -0.06;
      lElX = 0.08;
      rShX = -0.42; rShZ = 0.42; rElX = 0.38;
    } else if (fighter.elementId === 'ice' && (fighter.kunaiThrowAnimTimer || 0) > 0) {
      // 氷属性RMBクナイ投げ：左腕を鋭く前へ振り抜く忍者投擲フォーム
      torsoRy -= 0.26;
      headRy = 0.26;
      lShX = 1.56; lShZ = 0.08; lElX = 0.10;
      rShX = -0.18; rShZ = 0.44; rElX = 0.58;
    } else if (fighter.elementId === 'dark' && (fighter.darkSlashAnimTimer || 0) > 0) {
      // 闇属性：三人称の大鎌スイング（左→右のダイナミックな体幹ひねり＆腕振り抜き）
      const sProg = 1 - Math.min(1, fighter.darkSlashAnimTimer / 0.34);
      const step = fighter.darkSlashAnimStep || 1;
      const dirSign = step === 2 ? -1 : 1;
      torsoRy += THREE.MathUtils.lerp(-0.62 * dirSign, 0.72 * dirSign, sProg);
      headRy = -torsoRy * 0.75;
      rShX = 1.48;
      rShZ = THREE.MathUtils.lerp(-0.78 * dirSign, 0.88 * dirSign, sProg);
      rElX = 0.16;
      lShX = (fighter.darkBuffTimer || 0) > 0 ? 0.55 : 1.15;
      lElX = 0.28;
    } else if (fighter.elementId === 'dark' && fighter.isCharging) {
      // 闇属性RMBチャージ：右腕を左胸前へ低く引き絞り、左手のピストルを脇へ添える
      const ch = fighter.chargeRatio || 0;
      torsoRy -= 0.42 * ch;
      headRy = 0.42 * ch;
      rShX = 1.18;
      rShZ = -0.68 * ch;
      rElX = 0.55;
      lShX = 0.85; lShZ = -0.24; lElX = 0.32;
    } else if (fighter.elementId === 'dark' && (fighter.darkBlackHoleTimer || 0) > 0) {
      // 闇属性Eブラックホール：左腕をまっすぐ前へ掲げて空間を吸い込む
      torsoRy -= 0.28;
      headRy = 0.28;
      lShX = 1.56; lShZ = -0.06; lElX = 0.10;
      rShX = 0.28; rShZ = 0.26; rElX = 0.36;
    } else if (fighter.elementId === 'dark') {
      // 闇属性：武器切替連動（大鎌モード中は死神の構え、ピストルモード中は左手で狙うガンナー構え）
      const isScytheStance = (fighter.darkBuffTimer || 0) > 0 || (fighter.darkScytheHoldTimer || 0) > 0;
      const fireKick = fighter.boltCooldown > 0.08 ? 0.22 : 0;
      if (isScytheStance) {
        torsoRy += 0.22;
        headRy = -0.22;
        lShX = 0.52; lShZ = -0.20; lElX = 0.44;
        rShX = 0.64; rShZ =  0.26; rElX = 0.32;
      } else if ((fighter.darkReloadTimer || 0) > 0) {
        // 闇ピストルリロード中（三人称）：左腕を胸前へ引き寄せて再装填するモーション
        lShX = 0.85; lShZ = 0.32; lElX = 1.15;
        rShX = 0.72; rShZ = -0.28; rElX = 0.95;
      } else {
        lShX = 1.26 + fireKick; lShZ = -0.06; lElX = 0.26;
        rShX = 0.14; rShZ = 0.24; rElX = 0.36;
      }
    } else if (fighter.elementId === 'lightning' && fighter.isLightningGuarding) {
      // 雷属性RMBガード（三人称：横斜めに雷槍を構えて防御するフォーム）
      torsoRx = 0.08;
      torsoRy += 0.16;
      headRy = -0.16;
      rShX = 1.28; rShZ = -0.58; rElX = 0.72;
      lShX = 1.20; lShZ = 0.54; lElX = 0.78;
    } else if (fighter.elementId === 'lightning' && fighter.isLightningAiming) {
      // 雷属性LMB長押し投擲エイム（三人称：右腕を大きく後ろへ引き絞る投槍ポーズ）
      torsoRy += 0.45;
      headRy = -0.45;
      rShX = 2.48; rShZ = 0.25; rElX = 0.55;
      lShX = 1.38; lShZ = -0.12; lElX = 0.18;
    } else if (fighter.elementId === 'forest' && (fighter.isCharging || fighter.boltCooldown > 0.08 || fighter.homingCooldown > 6.15)) {
      // 森属性：右手で大型長弓を敵の狙い角（yaw+pitch）へまっすぐ突き出し、左手で弦を胸前〜頬横まで引き絞る両手アーチャー姿勢！
      const tpDraw = fighter.isCharging ? fighter.chargeRatio : 0.62;
      const pitchAdd = THREE.MathUtils.clamp((fighter.pitch || 0) * 0.78, -0.58, 0.58);
      // 右肩を正面へ突き出し左半身を後ろへ引く（半身の弓道・アーチャー構え）
      torsoRy += 0.48;
      headRy = -0.48;
      // 右腕（弓を持つ腕）：まっすぐ前へ伸ばし狙い角へ追従
      rShX = 1.56 + pitchAdd;
      rShZ = -0.14;
      rElX = 0.08;
      // 左腕（弦を引く腕）：引き絞り量に応じて肘を鋭く曲げて後方＆外側へグッと引く
      lShX = THREE.MathUtils.lerp(1.26, 1.48, tpDraw) + pitchAdd * 0.65;
      lShZ = THREE.MathUtils.lerp(0.42, -0.34, tpDraw);
      lElX = THREE.MathUtils.lerp(0.55, 1.62, tpDraw);
    } else if (fighter.isCharging && fighter.onGround && fighter.elementId !== 'fire') {
      // スタイリッシュな片手（右手）チャージ構え（炎属性は専用の足上げチャージ姿勢を維持）
      torsoRy += 0.26;
      headRy = -0.26;
      lShX = -0.28; lShZ = -0.34; lElX = 0.55;
      rShX =  1.54; rShZ =  0.12; rElX = 0.08;
    } else if (fighter.isBarrierActive) {
      // Qバリア：左手を前へかざして展開
      lShX = 1.38; lShZ =  0.18; lElX = 0.24;
      rShX = 0.18; rShZ =  0.34; rElX = 0.5;
    } else if (
      fighter.elementId !== 'forest' &&
      fighter.elementId !== 'ice' &&
      fighter.elementId !== 'lightning' &&
      fighter.elementId !== 'fire' &&
      fighter.elementId !== 'dark' &&
      (fighter.boltCooldown > 0.07 || (fighter.elementId === 'aether' && fighter.homingCooldown > CONFIG.HOMING_COOLDOWN - 0.35))
    ) {
      // 左クリック通常攻撃＆E追尾弾幕：左手を鋭く前へ押し出す！
      torsoRy -= 0.16;
      headRy = 0.16;
      lShX = 1.42; lShZ = -0.06; lElX = 0.14;
    }

    this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, pelvisY, r);
    this._lerpRot(this.pelvisGroup, pelvisRx, this._pelvisYawCurrent, pelvisRz, r);
    this._lerpRot(this.upperBody, torsoRx, torsoRy, 0, r);
    this._lerpRot(this.headGroup, headRx, headRy, 0, r);

    this._lerpRot(this.leftShoulder, lShX, 0, lShZ, r);
    this._lerpRot(this.leftElbow, lElX, 0, 0, r);
    this._lerpRot(this.rightShoulder, rShX, 0, rShZ, r);
    this._lerpRot(this.rightElbow, rElX, 0, 0, r);

    this._lerpRot(this.leftHip, lHipX, 0, lHipZ, r);
    this._lerpRot(this.leftKnee, lKneeX, 0, 0, r);
    this._lerpRot(this.rightHip, rHipX, 0, rHipZ, r);
    this._lerpRot(this.rightKnee, rKneeX, 0, 0, r);

    // 1枚大マントの滑らかな風・移動・旋回慣性ラグ（背中割れゼロでふわっと翻る）
    const airHoverLift = (fighter.isHovering || !fighter.onGround) ? 0.24 : 0;
    const fallLift = !fighter.onGround && fighter.velocity.y < -2.0 ? Math.min(0.42, -fighter.velocity.y * 0.022) : 0;
    const targetCapePitch =
      0.06 +
      Math.min(0.58, Math.max(0, localFwd) * 0.032 + totalSpeed * 0.013) +
      airHoverLift +
      fallLift;
    const targetCapeSide = THREE.MathUtils.clamp(-localRight * 0.024 - this._yawVelSmooth * 0.055, -0.34, 0.34);

    this._capeLagPitch = THREE.MathUtils.lerp(this._capeLagPitch, targetCapePitch, Math.min(1, 7.5 * dt));
    this._capeLagSide = THREE.MathUtils.lerp(this._capeLagSide, targetCapeSide, Math.min(1, 7.5 * dt));

    const flutter = Math.sin(this.idleTime * (5.0 + horizSpeed * 0.32)) * (0.035 + moveBlend * 0.055);
    this.capePivot.rotation.set(this._capeLagPitch + flutter, 0, this._capeLagSide);

    // 岩属性の三人称岩グローブ演出
    const isEarthTp = fighter.elementId === 'earth';
    if (this.tpRockGlove) {
      if (isEarthTp && (fighter.isCharging || fighter.isRockRushing)) {
        this.tpRockGlove.visible = true;
        const gs = fighter.isRockRushing ? 2.15 : (1.05 + fighter.chargeRatio * 1.15);
        this.tpRockGlove.scale.setScalar(gs);
        this.tpRockGlove.userData.runeMat.color.setHex(
          (fighter.chargeRatio >= 0.95 || fighter.isRockRushing) ? this.pal.magicCore : this.pal.magicMid
        );
      } else {
        this.tpRockGlove.visible = false;
      }
    }

    // 森属性の三人称大型ボクセル長弓＆しなり＆引き絞り更新
    const isForestTp = fighter.elementId === 'forest';
    if (this._tpBowGlintTimer > 0) this._tpBowGlintTimer = Math.max(0, this._tpBowGlintTimer - dt);
    if (this.tpForestBow) {
      if (isForestTp) {
        this.tpForestBow.visible = true;
        const tpFull = fighter.isCharging && fighter.chargeRatio >= 0.98;
        if (tpFull && !this._tpWasFullBow) this._tpBowGlintTimer = 0.32;
        this._tpWasFullBow = tpFull;

        const tpDrawVal = fighter.isCharging
          ? fighter.chargeRatio
          : (fighter.boltCooldown > 0.12 || fighter.homingCooldown > 6.2 ? 0.48 : 0);
        const tpGlint = this._tpBowGlintTimer > 0
          ? Math.sin((this._tpBowGlintTimer / 0.32) * Math.PI) * 1.1
          : (tpFull ? 0.32 : 0);

        this.tpForestBow.userData.updateBowDraw(
          tpDrawVal,
          (fighter.forestBuffTimer || 0) > 0,
          this.pal.magicCore,
          this.pal.magicMid,
          tpGlint,
          true
        );
      } else {
        this.tpForestBow.visible = false;
        this._tpWasFullBow = false;
      }
    }

    // 風属性の三人称気流リング・Qバフ上昇オーラ・RMB三日月チャージ刃演出
    const isWindTp = fighter.elementId === 'wind';
    const tpWindBoosted = (fighter.windBuffTimer || 0) > 0;
    if (this.tpWindRingL && this.tpWindRingR) {
      if (isWindTp) {
        const sp = tpWindBoosted ? 12.0 : 4.5;
        this.tpWindRingL.visible = true;
        this.tpWindRingR.visible = true;
        this.tpWindRingL.userData.outer.rotation.z += dt * sp;
        this.tpWindRingL.userData.inner.rotation.z -= dt * sp * 1.3;
        this.tpWindRingR.userData.outer.rotation.z -= dt * sp;
        this.tpWindRingR.userData.inner.rotation.z += dt * sp * 1.3;
      } else {
        this.tpWindRingL.visible = false;
        this.tpWindRingR.visible = false;
      }
    }
    if (this.tpWindBoostAura) {
      if (tpWindBoosted) {
        this.tpWindBoostAura.visible = true;
        this.tpWindAuraRing1.rotation.y += dt * 7.2;
        this.tpWindAuraRing2.rotation.y -= dt * 5.1;
        const breath = 1.0 + Math.sin(this.idleTime * 12.0) * 0.06;
        this.tpWindAuraRing1.scale.set(breath, 1.0, breath);
        this.tpWindAuraRing2.scale.set(1.0 + (1.0 - breath), 1.0, 1.0 + (1.0 - breath));
      } else {
        this.tpWindBoostAura.visible = false;
      }
    }
    if (this.tpWindChargeArc) {
      if (isWindTp && fighter.isCharging) {
        const ud = this.tpWindChargeArc.userData;
        const chW = fighter.chargeRatio;
        const aimP = fighter.pitch || 0;
        const isFullW = chW >= 0.95;
        const fullPulseW = isFullW ? (0.86 + 0.14 * Math.sin(this.idleTime * 26.0)) : 1.0;
        const edgeSharpW = Math.pow(chW, 0.72);

        this.tpWindChargeArc.visible = true;
        this.tpWindChargeArc.position.set(0, 1.28 + Math.sin(aimP) * 0.8, -0.25 - Math.cos(aimP) * 0.8);
        this.tpWindChargeArc.rotation.set(aimP, 0, 0);
        this.tpWindChargeArc.scale.set(1.6 + chW * 2.2, 1.0 + chW * 0.5, 1.4 + chW * 1.2);
        ud.baseMat.color.setHex(this.pal.magicDeep);
        ud.baseMat.opacity = 0.46 + chW * 0.40;
        ud.mat.color.setHex(this.pal.magicMid);
        ud.mat.opacity = 0.58 + chW * 0.40;
        ud.coreMat.opacity = 0.54 + chW * 0.36;
        ud.edgeBaseMat.color.setHex(this.pal.magicMid);
        ud.edgeBaseMat.opacity = (0.46 + edgeSharpW * 0.52) * fullPulseW;
        ud.edgeRimMat.color.setHex(this.pal.magicMid);
        ud.edgeRimMat.opacity = (0.48 + edgeSharpW * 0.52) * fullPulseW;
        ud.edgeCoreMat.color.setHex(isFullW ? 0xffffff : this.pal.magicCore);
        ud.edgeCoreMat.opacity = (0.30 + edgeSharpW * 0.68) * fullPulseW;
      } else {
        this.tpWindChargeArc.visible = false;
      }
    }

    // 氷属性の三人称氷刀・左腰黒漆鞘（抜刀／納刀連動）・クナイ表示更新
    const isIceTp = fighter.elementId === 'ice';
    const tpKatanaDrawn = isIceTp && (Boolean(fighter.iceKatanaDrawn) || (fighter.iceSlashAnimTimer || 0) > 0);
    if (this.tpIceKatana) {
      this.tpIceKatana.visible = tpKatanaDrawn;
      if (tpKatanaDrawn) {
        this.tpIceKatana.userData.updateKatanaVisual(this.idleTime, 1.0, this.pal, 0);
      }
    }
    if (this.tpIceSayaPivot && this.tpIceSaya && this.tpIceSheathedKatana) {
      this.tpIceSayaPivot.visible = isIceTp;
      if (isIceTp) {
        this.tpIceSaya.visible = true;
        this.tpIceSaya.userData.updateSayaVisual(1.0, this.pal);
        this.tpIceSheathedKatana.visible = !tpKatanaDrawn;
        if (!tpKatanaDrawn) {
          this.tpIceSheathedKatana.userData.updateKatanaVisual(this.idleTime, 1.0, this.pal, 0, false);
        }
      }
    }
    if (this.tpIceKunai) {
      this.tpIceKunai.visible = isIceTp && (fighter.kunaiThrowAnimTimer || 0) > 0.06;
    }

    // 雷属性の三人称ビリビリ雷槍表示更新
    const isLightningTp = fighter.elementId === 'lightning';
    const tpHasLightningSpear = isLightningTp && Boolean(fighter.lightningHasSpear);
    if (this.tpLightningSpear) {
      this.tpLightningSpear.visible = tpHasLightningSpear;
      if (tpHasLightningSpear) {
        const isQBuffTp = (fighter.lightningBuffTimer || 0) > 0;
        this.tpLightningSpear.scale.set(isQBuffTp ? 1.15 : 1.0, isQBuffTp ? 1.15 : 1.0, 1.0);
        const tRotY = fighter.isLightningGuarding ? Math.PI * 0.42 : 0;
        const tRotX = fighter.isLightningGuarding ? 0.35 : 0;
        this.tpLightningSpear.rotation.set(tRotX, tRotY, 0);
        const tpInt = isQBuffTp ? 2.35 : (fighter.isLightningGuarding ? 1.65 : 1.05);
        this.tpLightningSpear.userData.updateSpearVisual(dt, this.idleTime, tpInt, this.pal);
      }
    }

    const isDarkTp = fighter.elementId === 'dark';
    const isDarkAwkTp = isDarkTp && (fighter.darkBuffTimer || 0) > 0;
    const isDarkScytheTp = isDarkTp && (
      isDarkAwkTp ||
      Boolean(fighter.isCharging) ||
      (fighter.darkSlashAnimTimer || 0) > 0 ||
      (fighter.darkScytheHoldTimer || 0) > 0
    );
    if (this.tpDarkPistol) {
      const showTpPistol = isDarkTp && !isDarkScytheTp && (fighter.darkBlackHoleTimer || 0) <= 0;
      this.tpDarkPistol.visible = showTpPistol;
      if (showTpPistol && this.tpDarkPistol.userData.updatePistolVisual) {
        const tpFlash = fighter.boltCooldown > 0.11 ? 0.85 : 0;
        const tpReloadProg = (fighter.darkReloadTimer || 0) > 0 ? (1 - fighter.darkReloadTimer / 1.25) : 0;
        this.tpDarkPistol.userData.updatePistolVisual(this.idleTime, tpFlash, tpFlash * 0.65, tpReloadProg);
      }
    }
    if (this.tpDarkScythe) {
      this.tpDarkScythe.visible = isDarkScytheTp;
      if (isDarkScytheTp && this.tpDarkScythe.userData.updateScytheVisual) {
        this.tpDarkScythe.userData.updateScytheVisual(this.idleTime, isDarkAwkTp, fighter.chargeRatio || 0);
      }
    }

    // 炎属性の三人称5色ボクセル炎ブーツ＆スーパーマン飛行全身オーラ更新（提案A：Q強化時は白黄発光へシフト）
    const isFireTp = fighter.elementId === 'fire';
    const isFireEmpTp = isFireTp && Boolean((fighter.fireRushBuffTimer || 0) > 0 || (fighter.isFireRushing && fighter.fireRushEmpowered));
    if (this.tpFireBootL && this.tpFireBootR) {
      this.tpFireBootL.visible = isFireTp;
      this.tpFireBootR.visible = isFireTp;
      if (isFireTp) {
        const rScale = fighter.isFireFlying ? 1.55 : (fighter.isFireRushing ? (isFireEmpTp ? 2.15 : 1.75) : (fighter.isCharging ? (1.0 + fighter.chargeRatio * 0.65) : ((fighter.fireKickAnimTimer || 0) > 0 ? 2.10 : (isFireEmpTp ? 1.25 : 0.78))));
        const lScale = fighter.isFireFlying ? 1.55 : (isFireEmpTp ? 1.05 : 0.72);
        const streamZ = fighter.isFireFlying ? 0.85 : (fighter.isFireRushing ? 0.55 : 0.0);
        this.tpFireBootL.userData.updateAura(this.idleTime, lScale, streamZ, isFireEmpTp);
        this.tpFireBootR.userData.updateAura(this.idleTime, rScale, streamZ, isFireEmpTp);
      }
    }
    if (this._tpFireFullFlashTimer > 0) {
      this._tpFireFullFlashTimer = Math.max(0, this._tpFireFullFlashTimer - dt);
    }
    if (this.tpFireChargeAura) {
      const showChargeFoot = isFireTp && Boolean(fighter.isCharging);
      const isTpFull = showChargeFoot && (fighter.chargeRatio || 0) >= 0.95;
      if (isTpFull && !this._tpWasFireFullCharge) {
        this._tpFireFullFlashTimer = 0.34;
      }
      this._tpWasFireFullCharge = isTpFull;

      this.tpFireChargeAura.visible = showChargeFoot;
      if (showChargeFoot) {
        const tpFlashVal = this._tpFireFullFlashTimer > 0 ? (this._tpFireFullFlashTimer / 0.34) : 0;
        this.tpFireChargeAura.userData.updateChargeFoot(this.idleTime, fighter.chargeRatio || 0, tpFlashVal, isFireEmpTp);
      }
    }
    if (this.tpFireBodyAura) {
      const showBodyFire = isFireTp && Boolean(fighter.isFireFlying || fighter.isFireRushing);
      this.tpFireBodyAura.visible = showBodyFire;
      if (showBodyFire) {
        this.tpFireBodyAura.userData.updateAura(this.idleTime, fighter.isFireFlying ? 1.35 : (isFireEmpTp ? 1.22 : 0.95), fighter.isFireFlying ? 1.45 : 0.75, isFireEmpTp && !fighter.isFireFlying);
      }
    }

    // 右手先の発光チャージコア演出（蒼穹属性のみ）
    // 爆裂属性の三人称：出した手側（左＝LMB/E、右＝RMB）だけに赤い二重魔法陣＋薄い自色リングを表示
    const isBlastTp = fighter.elementId === 'blast';
    const blastTpLeftAiming = isBlastTp && Boolean(fighter.isBlastAiming || fighter.isBlastScatterAiming);
    const blastTpRightAiming = isBlastTp && Boolean(fighter.isBlastAccelAiming);
    const blastTpAiming = blastTpLeftAiming || blastTpRightAiming;
    const blastTpFlash = isBlastTp ? Math.min(1, (fighter.blastCastFlashTimer || 0) / 0.38) : 0;
    if (this.tpBlastCircle && (blastTpAiming || blastTpFlash > 0.02)) {
      const useRight = blastTpRightAiming || (!blastTpLeftAiming && fighter.blastCastHand === 'right');
      const handX = useRight ? 0.34 : -0.34;
      const aimPitch = fighter.pitch || 0;
      const sc = blastTpAiming ? (0.88 + Math.sin(this.idleTime * 18) * 0.08 + blastTpFlash * 0.35) : (0.45 + blastTpFlash * 0.85);
      const op = blastTpAiming ? 0.85 : blastTpFlash * 0.95;
      this._chargeCircleSpin += dt * (blastTpAiming ? 8.0 : 14.0);

      this.tpBlastCircle.visible = true;
      this.tpBlastCircle.position.set(handX, 1.34 + Math.sin(aimPitch) * 0.96, -0.22 - Math.cos(aimPitch) * 0.96);
      this.tpBlastCircle.rotation.set(aimPitch, 0, this._chargeCircleSpin);
      this.tpBlastCircle.scale.setScalar(sc);
      this.tpBlastCircle.userData.mat.color.setHex(blastTpFlash > 0.5 ? 0xfef08a : 0xff1e38);
      this.tpBlastCircle.userData.mat.opacity = op;

      this.tpBlastCircleOuter.visible = true;
      this.tpBlastCircleOuter.position.set(handX, 1.34 + Math.sin(aimPitch) * 1.06, -0.22 - Math.cos(aimPitch) * 1.06);
      this.tpBlastCircleOuter.rotation.set(aimPitch, 0, -this._chargeCircleSpin * 1.2);
      this.tpBlastCircleOuter.scale.setScalar(sc * 1.05);
      this.tpBlastCircleOuter.userData.mat.opacity = op * 0.80;

      if (this.tpBlastCircleTheme) {
        this.tpBlastCircleTheme.visible = true;
        this.tpBlastCircleTheme.position.set(handX, 1.34 + Math.sin(aimPitch) * 1.12, -0.22 - Math.cos(aimPitch) * 1.12);
        this.tpBlastCircleTheme.rotation.set(aimPitch, 0, this._chargeCircleSpin * 0.85);
        this.tpBlastCircleTheme.scale.setScalar(sc * 1.08);
        this.tpBlastCircleTheme.userData.mat.color.setHex(this.pal.magicMid);
        this.tpBlastCircleTheme.userData.mat.opacity = op * 0.34;
      }
    } else if (this.tpBlastCircle) {
      this.tpBlastCircle.visible = false;
      this.tpBlastCircleOuter.visible = false;
      if (this.tpBlastCircleTheme) this.tpBlastCircleTheme.visible = false;
    }

    if (!isEarthTp && !isForestTp && !isWindTp && !isIceTp && !isLightningTp && !isDarkTp && !isFireTp && !isBlastTp && !isBeastTp && fighter.isCharging) {
      const ch = fighter.chargeRatio;
      this.handChargeOrbMat.opacity = 0.5 + ch * 0.5;
      this.handChargeOrbMat.color.setHex(ch >= 0.9 ? 0xfef08a : this.pal.magicCore);
      this.handChargeOrb.scale.setScalar(0.65 + ch * 1.15);
      this.handChargeOrb.rotation.y += dt * 12.0;

      // 敵のチャージ魔法陣はカメラ向けビルボードを撤廃し、敵が向いている方向（yaw + pitch）が正面になるよう配置・回転する
      const aimPitch = fighter.pitch || 0;
      this._chargeCircleSpin += dt * (4.0 + ch * 13.0);
      this.chargeCircle.visible = true;
      this.chargeCircle.position.set(
        0.24,
        1.32 + Math.sin(aimPitch) * 0.92,
        -0.22 - Math.cos(aimPitch) * 0.92
      );
      this.chargeCircle.rotation.set(aimPitch, 0, this._chargeCircleSpin);
      this.chargeCircle.scale.setScalar(0.4 + ch * 1.25);
      this.chargeCircle.userData.mat.color.setHex(ch >= 0.92 ? 0xffffff : this.pal.magicMid);
      this.chargeCircle.userData.mat.opacity = 0.45 + ch * 0.55;
    } else {
      this.handChargeOrbMat.opacity = 0;
      this.chargeCircle.visible = false;
    }

    // 雷Q麻痺状態：全身を走る立体ビリビリ電撃アークを高速ランダム更新（敵味方・観戦から一目で判別可能）
    if (this.tpParalyzeGroup) {
      const isPara = (fighter.paralyzeTimer || 0) > 0 && fighter.hp > 0;
      this.tpParalyzeGroup.visible = isPara;
      if (isPara) {
        this._tpParalyzeJitterTimer -= dt;
        const pulseP = 0.65 + 0.35 * Math.sin(this.idleTime * 36.0);
        this.tpParalyzeShell.rotation.y += dt * 7.5;
        this.tpParalyzeShellMat.opacity = 0.20 + pulseP * 0.18;
        if (this._tpParalyzeJitterTimer <= 0) {
          this._tpParalyzeJitterTimer = 0.045;
          for (let aIdx = 0; aIdx < this.tpParalyzeArcs.length; aIdx++) {
            const arc = this.tpParalyzeArcs[aIdx];
            const posArr = arc.geo.attributes.position.array;
            const ang0 = Math.random() * Math.PI * 2;
            const ang1 = ang0 + (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.8);
            const r0 = 0.52 + Math.random() * 0.35;
            const r1 = 0.52 + Math.random() * 0.35;
            const y0 = 0.18 + Math.random() * 0.75;
            const y1 = 0.95 + Math.random() * 0.85;
            const sx = Math.cos(ang0) * r0, sz = Math.sin(ang0) * r0;
            const ex = Math.cos(ang1) * r1, ez = Math.sin(ang1) * r1;
            for (let s = 0; s <= arc.segs; s++) {
              const t = s / arc.segs;
              const env = Math.sin(t * Math.PI);
              const jx = (Math.random() - 0.5) * 0.42 * env;
              const jy = (Math.random() - 0.5) * 0.34 * env;
              const jz = (Math.random() - 0.5) * 0.42 * env;
              posArr[s * 3] = sx + (ex - sx) * t + jx;
              posArr[s * 3 + 1] = y0 + (y1 - y0) * t + jy;
              posArr[s * 3 + 2] = sz + (ez - sz) * t + jz;
            }
            arc.geo.attributes.position.needsUpdate = true;
            arc.mat.opacity = 0.78 + Math.random() * 0.22;
          }
        }
      }
    }

    // 浮遊ピクセルオーラ粒子
    for (let i = 0; i < this.ambientPixels.length; i++) {
      const ap = this.ambientPixels[i];
      const ang = ap.baseAngle + this.idleTime * ap.speed;
      const rad = ap.radius + (fighter.isCharging ? 0.16 : 0);
      ap.group.position.set(
        Math.cos(ang) * rad,
        ap.baseY + Math.sin(this.idleTime * 2.2 + ap.phase) * ap.bobAmp,
        Math.sin(ang) * rad
      );
      ap.group.rotation.y = this.idleTime * 2.0 + ap.phase;
      const blink = 0.65 + 0.35 * Math.sin(this.idleTime * 4.5 + ap.phase);
      ap.coreMat.opacity = blink;
      ap.haloMat.opacity = blink * 0.42;
      ap.group.scale.setScalar(0.8 + blink * 0.32);
    }

    if (fighter.isBarrierActive) {
      this.barrierDome.visible = true;
      this.barrierDome.rotation.y += dt * 3.2;
      this.barrierDome.rotation.x += dt * 1.8;
      this.barrierDomeMat.color.setHex(this.pal.magicMid);
      this.barrierDomeMat.opacity = 0.46;
    } else {
      this.barrierDome.visible = false;
    }

    if (fighter.elementId === 'blast' && fighter.isBlastUltChanneling) {
      const glow = 0.18 + (fighter.blastUltProgress || 0) * 0.82;
      this.root.traverse((obj) => {
        if (obj.isMesh && obj.material && obj.material.emissive) {
          obj.material.emissive.setHex(glow > 0.72 ? 0xfffbeb : 0xf97316);
          obj.material.emissiveIntensity = glow * 1.45;
        }
      });
      this._wasBlastUltGlowing = true;
    } else if (this._wasBlastUltGlowing) {
      this._wasBlastUltGlowing = false;
      this.root.traverse((obj) => {
        if (obj.isMesh && obj.material && obj.material.emissive) {
          obj.material.emissive.setHex(0x000000);
          obj.material.emissiveIntensity = 0;
        }
      });
    }

    if (this.hurtFlashTimer > 0) {
      this.hurtFlashTimer -= dt;
      const on = this.hurtFlashTimer > 0;
      this.pelvisGroup.traverse((obj) => {
        if (obj.isMesh && obj.material && obj.material.isMeshStandardMaterial && obj.material.emissive) {
          obj.material.emissive.setHex(on ? 0xffffff : 0x000000);
          obj.material.emissiveIntensity = on ? 0.75 : 0;
        }
      });
    }
  }

  dispose() {
    this.scene.remove(this.root);
  }
}
