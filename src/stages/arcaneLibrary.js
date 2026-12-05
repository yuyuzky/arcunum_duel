import * as THREE from 'three';
import { StageBase } from './StageBase.js';
import { VoxelBatch, fbm2, hash3 } from './VoxelSculptor.js';

// ピンク＆紫の幻想光が映えるダークバイオレット・スレート石材・深古木・古金パレット
const STONE_DEEP = 0x221b33;
const STONE_DARK = 0x2f2645;
const STONE_MID  = 0x41355c;
const STONE_HI   = 0x574878;

const WOOD_DEEP  = 0x25171c;
const WOOD_DARK  = 0x382226;
const WOOD_MID   = 0x4f3033;
const WOOD_HI    = 0x694244;

const GOLD_DARK  = 0x997336;
const GOLD_MID   = 0xc79b4b;
const GOLD_HI    = 0xf2cb74;

const FLOOR_LIGHT = 0x4e4270;
const FLOOR_MID   = 0x3a3056;
const FLOOR_DARK  = 0x28203d;

const TAPESTRY_CRIMSON = 0x7c1d3d;
const TAPESTRY_VIOLET  = 0x4c1d73;

const ANTIQUE_BOOKS = [
  0x7a2b3f, 0x323b6e, 0x2c524a, 0x916a38,
  0x5c3078, 0xc2b6a3, 0x61322e, 0x3c4366,
  0x852e5c, 0x473869, 0x7a5c46, 0x3b2c5c,
];

function pickBook(seed) {
  return ANTIQUE_BOOKS[Math.abs(Math.floor(seed * 97.31)) % ANTIQUE_BOOKS.length];
}

// 提案A：床面光溜まり用のピンク＆紫ステンドグラス投影テクスチャ
let _cachedPinkFloorPoolTex = null;
function getArcaneFloorPoolTexture() {
  if (_cachedPinkFloorPoolTex) return _cachedPinkFloorPoolTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0.0, 'rgba(248, 175, 255, 0.54)');
  grad.addColorStop(0.42, 'rgba(198, 118, 255, 0.28)');
  grad.addColorStop(0.76, 'rgba(130, 82, 220, 0.08)');
  grad.addColorStop(1.0, 'rgba(90, 50, 180, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  for (let i = 1; i <= 3; i++) {
    ctx.fillRect(size * (i * 0.25) - 2, 0, 4, size);
    ctx.fillRect(0, size * (i * 0.25) - 2, size, 4);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  _cachedPinkFloorPoolTex = tex;
  return tex;
}

// 提案B：中央大ホール床に淡く脈動する「紫金の発光魔導星図サークル」テクスチャ
let _cachedFloorCircleTex = null;
function getCenterMagicFloorTexture() {
  if (_cachedFloorCircleTex) return _cachedFloorCircleTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // 淡い紫ピンクの背景グロー
  const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, 240);
  bg.addColorStop(0.0, 'rgba(244, 114, 182, 0.24)');
  bg.addColorStop(0.55, 'rgba(168, 85, 247, 0.14)');
  bg.addColorStop(1.0, 'rgba(126, 34, 206, 0.0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();

  // 同心魔導リング
  const drawRing = (r, w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  drawRing(232, 4.5, 'rgba(242, 203, 116, 0.85)');
  drawRing(218, 2.5, 'rgba(244, 114, 182, 0.78)');
  drawRing(168, 3.0, 'rgba(192, 132, 252, 0.82)');
  drawRing(116, 2.5, 'rgba(242, 203, 116, 0.75)');
  drawRing(64,  2.5, 'rgba(244, 114, 182, 0.85)');

  // 正六角星（ヘキサグラム）二重描画
  const drawHex = (r, rot, w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    for (let tri = 0; tri < 2; tri++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = rot + tri * Math.PI + (i / 3) * Math.PI * 2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  };
  drawHex(216, 0, 3.2, 'rgba(216, 180, 254, 0.78)');
  drawHex(166, Math.PI / 6, 2.6, 'rgba(242, 203, 116, 0.76)');

  // 12方向の星図目盛り線
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.55)';
  ctx.lineWidth = 2.0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 68, cy + Math.sin(a) * 68);
    ctx.lineTo(cx + Math.cos(a) * 230, cy + Math.sin(a) * 230);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  _cachedFloorCircleTex = tex;
  return tex;
}

/**
 * ステージ：星詠みの大書庫（v33 正六角形リメイク）
 * - 正六角形（内接半径 40m・対面幅 80m・天井高 74m・奈落なし）
 * - 6面すべてが完全フラットな斜め壁（Physics.js の水平OBB対応で斜め壁走り・壁キック完全対応）
 * - 外周6面を5層の細密大本棚＆3層奥行きゴシック大窓が囲み、中央は開放的な大吹き抜けホール
 * - ピンク＆紫ベースの幻想ライティング＋提案A（垂れ幕タペストリー＆光る禁書）＋提案B（中央床の発光魔導星図）
 * - 追加ギミック①：動く空中浮遊床（上下昇降3基＋吹き抜け周回3基・乗っているプレイヤー自動追従）
 * - 追加ギミック②：天井中央「黄金天球儀」の吊り下げ鎖コアを破壊すると天球儀が重力落下→床激突でバラバラ粉砕！
 */
export class ArcaneLibraryStage extends StageBase {
  constructor() {
    super(
      'arcane_library',
      '星詠みの大書庫（正六角形・壁破壊・奈落なし）',
      'ピンクと紫の幻想光が降り注ぐ高さ74mの正六角形大書庫。平らな斜め壁の壁走り、動く空中浮遊床、落下粉砕する巨大天球儀を駆使する立体アリーナ。'
    );
    this.skyLight = null;
    this.godRayMaterials = [];
    this.godRayMeshes = [];
    this.floorLightPools = [];
    this.centerMagicCircleMat = null;
    this.floatingBooksCoverMesh = null;
    this.floatingBooksPageMesh = null;
    this.floatingBooksData = [];
    this.arcaneMotes = null;
    this._quality = 'high';
    this._animDummy = new THREE.Object3D();

    // 追加ギミック①：動く空中浮遊床＆動く浮遊魔導壁（壁キック用）
    this.movingPlatforms = [];
    this.movingWalls = [];

    // 追加ギミック②：落下＆バラバラ粉砕する巨大黄金天球儀
    this.armillaryGroup = null;
    this.armillaryRings = [];
    this.armillaryCore = null;
    this.armillaryColliders = [];
    this.armillaryAnchorBlocks = [];
    this.armillaryGlowRings = [];
    this.armillaryState = 'hanging'; // 'hanging' | 'falling' | 'shattered'
    this.armillaryBaseY = 38.0;
    this.armillaryVelY = 0;
    this.armillaryHitFighters = new Set();
  }

  build(scene, physics, texFactory) {
    this.group = new THREE.Group();
    this.animatedLights = [];
    this.animatedMeshes = [];
    this.destructibles = [];
    this.destructibleMap.clear();
    this.collapseQueue = [];
    this.godRayMaterials = [];
    this.godRayMeshes = [];
    this.floorLightPools = [];
    this.centerMagicCircleMat = null;
    this.floatingBooksData = [];
    this.floatingBooksCoverMesh = null;
    this.floatingBooksPageMesh = null;
    this.arcaneMotes = null;
    this.movingPlatforms = [];
    this.movingWalls = [];
    this.armillaryGroup = null;
    this.armillaryRings = [];
    this.armillaryCore = null;
    this.armillaryColliders = [];
    this.armillaryAnchorBlocks = [];
    this.armillaryGlowRings = [];
    this.armillaryState = 'hanging';
    this.armillaryVelY = 0;
    this.armillaryHitFighters.clear();

    // 怪しく美しいロイヤルバイオレット＆アメジスト紫の幻想空間
    scene.background = new THREE.Color(0x1f1333);
    scene.fog = new THREE.FogExp2(0x2d1b47, 0.0038);

    this._buildAtmosphereAndLighting();

    const floorBatch = new VoxelBatch();
    const archBatch = new VoxelBatch();
    const woodBatch = new VoxelBatch();
    const lanternCoreBatch = new VoxelBatch();
    const pinkGlowBatch = new VoxelBatch();
    const windowBackBatch = new VoxelBatch();
    const tapestryBatch = new VoxelBatch();

    const hexR = 40.0; // 正六角形の内接半径（対面幅 80m・1辺の長さ 46.19m）
    const ceilingH = 74.0;

    // =========================================================================
    // 1. 全面床（Y=0・奈落なし）＋提案B：中央発光魔導星図サークル
    // =========================================================================
    // オンライン高速落下でも絶対すり抜けない厚肉8m基盤床（上面Y=0.0は不変）
    this.addPhysicsOnlyBox(physics, 0, -4.0, 0, 108, 8.0, 108, false, 'lib_ground_floor');
    this._buildHexStoneFloor(floorBatch, hexR);
    this._buildCenterMagicFloorCircle();

    // =========================================================================
    // 2. 正六角形の外周6面（完全フラット斜め壁・5層大本棚・3層奥行きゴシック窓・提案Aタペストリー）
    // =========================================================================
    this._buildHexOuterCathedralWalls(physics, archBatch, woodBatch, lanternCoreBatch, pinkGlowBatch, windowBackBatch, tapestryBatch, hexR, ceilingH);

    // 6角ドーム天井（Y=74m）＋細密ボクセル組シャンデリア6基
    this.addPhysicsOnlyBox(physics, 0, ceilingH + 0.5, 0, 96, 1.0, 96, false, 'lib_ceiling');
    this._buildHexVaultedCeiling(archBatch, lanternCoreBatch, pinkGlowBatch, hexR, ceilingH);

    // =========================================================================
    // 3. 2F(Y=12m) / 3F(Y=24m) / 4F(Y=36m) / 5F(Y=48m) 外周六角回廊＆こだわり折り返し大階段
    // =========================================================================
    this._buildHexGallery(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, hexR, 12.0, 5.8, 'lib_hex_gal_2f', true);
    this._buildHexGallery(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, hexR, 24.0, 5.2, 'lib_hex_gal_3f', true);
    this._buildHexGallery(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, hexR, 36.0, 4.6, 'lib_hex_gal_4f', true);
    this._buildHexGallery(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, hexR, 48.0, 4.0, 'lib_hex_gal_5f', false);

    // こだわりの「踊り場付き180°折り返しゴシック大階段」（1F→最上階5Fまで全階層シームレス接続！）
    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const yaw = (fIdx * Math.PI) / 3;
      if (fIdx % 2 === 0) {
        // 偶数面：1F→2F（0→12m）＆ 3F→4F（24→36m）
        this._buildSwitchbackHexStairs(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, pinkGlowBatch, 5.8, 0.0, 12.0, yaw, `lib_stairs_1to2_${fIdx}`);
        this._buildSwitchbackHexStairs(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, pinkGlowBatch, 4.6, 24.0, 36.0, yaw, `lib_stairs_3to4_${fIdx}`);
      } else {
        // 奇数面：2F→3F（12→24m）＆ 4F→5F（36→48m 最上階！）
        this._buildSwitchbackHexStairs(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, pinkGlowBatch, 5.2, 12.0, 24.0, yaw, `lib_stairs_2to3_${fIdx}`);
        this._buildSwitchbackHexStairs(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, pinkGlowBatch, 4.0, 36.0, 48.0, yaw, `lib_stairs_4to5_${fIdx}`);
      }
    }

    // =========================================================================
    // 4. 中央開放大ホール：低い破壊可能「積み本カバー」群（6方向対称・視界は完全開放！）
    // =========================================================================
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 + Math.PI / 6;
      const rInner = 11.2;
      this.addSculptedDestructible(physics, Math.cos(ang) * rInner, 1.0, Math.sin(ang) * rInner, 2.6, 2.0, 2.4, 'bookStack', {
        wallRunnable: false, hp: 65, debrisColor: 0x5c3242, canCollapse: false, wallGroupId: `lib_stack_in_${i}`,
      });
      const rMid = 18.8;
      const ang2 = (i * Math.PI) / 3;
      this.addSculptedDestructible(physics, Math.cos(ang2) * rMid, 1.25, Math.sin(ang2) * rMid, 2.8, 2.5, 2.6, 'bookStack', {
        wallRunnable: false, hp: 75, debrisColor: 0x4b325c, canCollapse: false, wallGroupId: `lib_stack_mid_${i}`,
      });
    }

    // =========================================================================
    // 5. 外周回廊沿いの壁破壊＆壁キック主戦場（破壊可能本棚ウォール・書庫柱・突き出しバルコニー）
    //    ※中央ホール（半径約25m内）は広く開放したまま、外周寄りで壁破壊と壁キックが活きる配置！
    // =========================================================================
    // 床(Y=0)から天井(Y=74m)まで真っ直ぐ貫通する6本の巨大破壊可能「大書庫柱」（階段と非干渉な半径25.0mへ調整）
    // - 途中の飛び出しデッキを撤去し、天井固定（anchoredToCeiling: true）により攻撃箇所へ綺麗な穴が開く！
    // - 床側・天井側にくっついている間は落下せず、上下2箇所を完全に切断した中間部だけが崩落する
    const pillarSegs = 6;
    const pillarSegH = ceilingH / pillarSegs; // 12.333m × 6段 = 74.0m（床0.0〜天井74.0に完全密着）
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 + Math.PI / 6; // 六角形の6頂点方向
      const px = Math.cos(ang) * 25.0;
      const pz = Math.sin(ang) * 25.0;
      const colGid = `lib_hex_col_${i}`;
      for (let seg = 0; seg < pillarSegs; seg++) {
        const cy = pillarSegH * (seg + 0.5);
        this.addSculptedDestructible(physics, px, cy, pz, 2.75, pillarSegH, 2.75, 'libPillar', {
          wallRunnable: true,
          hp: 125,
          debrisColor: 0x41355c,
          canCollapse: true,
          anchoredToCeiling: true,
          wallGroupId: colGid,
        });
      }
    }

    // 外周回廊のすぐ内側（半径27.5m）に配置する破壊可能な「間仕切り本棚ウォール」（4方向対称・壁キック＆ぶち抜き用）
    const shelfWalls = [
      { x: -10.5, z:  27.5, w: 9.2, d: 1.9, gid: 'lib_bs_s_l' },
      { x:  10.5, z:  27.5, w: 9.2, d: 1.9, gid: 'lib_bs_s_r' },
      { x: -10.5, z: -27.5, w: 9.2, d: 1.9, gid: 'lib_bs_n_l' },
      { x:  10.5, z: -27.5, w: 9.2, d: 1.9, gid: 'lib_bs_n_r' },
      { x: -27.5, z:  0.0,  w: 1.9, d: 10.0, gid: 'lib_bs_w' },
      { x:  27.5, z:  0.0,  w: 1.9, d: 10.0, gid: 'lib_bs_e' },
    ];
    shelfWalls.forEach((sw) => {
      this.addSculptedDestructible(physics, sw.x, 5.4, sw.z, sw.w, 10.8, sw.d, 'bookshelf', {
        wallRunnable: true, hp: 105, debrisColor: 0x4f3033, canCollapse: true, wallGroupId: sw.gid,
      });
    });

    // =========================================================================
    // 6. 追加ギミック①：動く空中浮遊床（上下昇降エレベーター3基＋吹き抜け周回3基）
    // =========================================================================
    this._buildMovingArcanePlatforms(physics);
    this._buildMovingArcaneWalls(physics);

    // =========================================================================
    // 7. 追加ギミック②：天井中央「黄金天球儀」（吊り下げ鎖コアを破壊すると落下＆床激突でバラバラ粉砕！）
    // =========================================================================
    this._buildDestructibleArmillarySphere(physics);

    // =========================================================================
    // 8. 高密度マイクロボクセル統合メッシュ登録＆ピンク・紫ゴッドレイ・浮遊開本・星屑
    // =========================================================================
    const floorMesh = floorBatch.buildMesh({
      castShadow: false, receiveShadow: true, roughness: 0.42, metalness: 0.16, useNormalMap: true,
    });
    if (floorMesh) this.group.add(floorMesh);

    const archMesh = archBatch.buildMesh({
      castShadow: true, receiveShadow: true, roughness: 0.80, metalness: 0.08, useNormalMap: true,
    });
    if (archMesh) this.group.add(archMesh);

    const woodMesh = woodBatch.buildMesh({
      castShadow: true, receiveShadow: true, roughness: 0.84, metalness: 0.05, useNormalMap: true,
    });
    if (woodMesh) this.group.add(woodMesh);

    const tapestryMesh = tapestryBatch.buildMesh({
      castShadow: false, receiveShadow: true, roughness: 0.90, metalness: 0.04, useNormalMap: false,
    });
    if (tapestryMesh) this.group.add(tapestryMesh);

    const lanternMesh = this._buildEmissiveBatchMesh(lanternCoreBatch, 0xffbe5c, 1.45);
    if (lanternMesh) this.group.add(lanternMesh);

    const pinkGlowMesh = this._buildEmissiveBatchMesh(pinkGlowBatch, 0xf472b6, 1.55);
    if (pinkGlowMesh) this.group.add(pinkGlowMesh);

    const winBackMesh = this._buildEmissiveBatchMesh(windowBackBatch, 0xd8a8ff, 1.15);
    if (winBackMesh) this.group.add(winBackMesh);

    this._buildHexPinkPurpleGodRays(hexR);
    this._buildFloatingSpellbooks();
    this._buildArcaneMotes();

    // =========================================================================
    // 9. 4方向対称スポーン・リカバリー・AIウェイポイント（中央大ホールが一望！）
    // =========================================================================
    this.spawns = [
      { position: new THREE.Vector3(0, 0.2,  32.0), yaw: 0 },
      { position: new THREE.Vector3(0, 0.2, -32.0), yaw: Math.PI },
      { position: new THREE.Vector3(-32.0, 0.2, 0), yaw: -Math.PI * 0.5 },
      { position: new THREE.Vector3( 32.0, 0.2, 0), yaw:  Math.PI * 0.5 },
    ];

    this.recoveryPoints = [
      new THREE.Vector3(0, 0.5, 0),
      new THREE.Vector3(0, 0.5,  30.0),
      new THREE.Vector3(0, 0.5, -30.0),
      new THREE.Vector3( 30.0, 0.5, 0),
      new THREE.Vector3(-30.0, 0.5, 0),
      new THREE.Vector3( 24.5, 13.0,  14.0),
      new THREE.Vector3(-24.5, 13.0, -14.0),
    ];

    this.aiWaypoints = [
      new THREE.Vector3(0, 0.5, 0),
      new THREE.Vector3( 15, 0.5,  0),
      new THREE.Vector3(-15, 0.5,  0),
      new THREE.Vector3(  0, 0.5,  15),
      new THREE.Vector3(  0, 0.5, -15),
      new THREE.Vector3( 24, 13.0,  14),
      new THREE.Vector3(-24, 13.0, -14),
      new THREE.Vector3( 24, 25.0, -14),
      new THREE.Vector3(-24, 25.0,  14),
      new THREE.Vector3(  0, 13.0,  36),
      new THREE.Vector3(  0, 13.0, -36),
    ];

    scene.add(this.group);
    this.setQuality(this._quality);
    return this.group;
  }

  _buildEmissiveBatchMesh(batch, emissiveHex, emissiveIntensity) {
    const count = batch.items.length;
    if (count === 0) return null;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: emissiveHex,
      emissiveIntensity,
      roughness: 0.35,
      metalness: 0.05,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const it = batch.items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.setRGB(it.r, it.g, it.b);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  _buildAtmosphereAndLighting() {
    // ピンク・ラベンダーの上方幻想光＋深い紫檀＆暖色ランタンの床バウンス
    const hemi = new THREE.HemisphereLight(0xe5b8ff, 0x3b2242, 1.36);
    this.group.add(hemi);

    const skyLight = new THREE.DirectionalLight(0xf6d4ff, 2.0);
    skyLight.position.set(28, 86, -28);
    skyLight.castShadow = true;
    skyLight.shadow.mapSize.set(2048, 2048);
    skyLight.shadow.camera.near = 10;
    skyLight.shadow.camera.far = 210;
    const d = 54;
    skyLight.shadow.camera.left = -d;
    skyLight.shadow.camera.right = d;
    skyLight.shadow.camera.top = d;
    skyLight.shadow.camera.bottom = -d;
    skyLight.shadow.bias = -0.0005;
    this.skyLight = skyLight;
    this.group.add(skyLight);

    // 妖艶なマゼンタピンク＆暖色の対角フィル光（敵のシルエットが綺麗に浮き立つ）
    const pinkRim = new THREE.DirectionalLight(0xf472b6, 0.92);
    pinkRim.position.set(-42, 34, 38);
    this.group.add(pinkRim);
  }

  /**
   * 正六角形アリーナ内を覆う細密ダークバイオレット石目モザイク床
   */
  _buildHexStoneFloor(floorBatch, hexR) {
    const tile = 2.0;
    const maxR = hexR + 6.5;
    const halfN = Math.ceil(maxR / tile);
    floorBatch.add(0, -0.34, 0, 100, 0.28, 100, 0x181126, 0.9);

    for (let ix = -halfN; ix <= halfN; ix++) {
      for (let iz = -halfN; iz <= halfN; iz++) {
        const cx = (ix + 0.5) * tile;
        const cz = (iz + 0.5) * tile;
        // 正六角形の内接半径より大きく外れたタイルは省いてインスタンス数を節約
        if (Math.hypot(cx, cz) > maxR) continue;
        const n = fbm2(cx * 0.09, cz * 0.09, 2);
        const hVar = (hash3(ix * 2.7, iz * 4.1, 1.9) - 0.5) * 0.032;
        const checker = (ix + iz) & 1;
        const dist = Math.hypot(cx, cz);
        let col;
        if (dist < 17.0) {
          col = checker === 0 ? FLOOR_LIGHT : FLOOR_MID;
        } else {
          col = checker === 0 ? FLOOR_MID : (n > 0.45 ? FLOOR_DARK : STONE_DEEP);
        }
        floorBatch.add(cx, -0.14 + hVar, cz, tile - 0.07, 0.28, tile - 0.07, col, 0.88 + n * 0.16);
      }
    }
  }

  /**
   * 提案B：中央大ホール床に淡く脈動する「紫金の魔導星図サークル」
   */
  _buildCenterMagicFloorCircle() {
    const geo = new THREE.PlaneGeometry(32.0, 32.0);
    geo.rotateX(-Math.PI * 0.5);
    const mat = new THREE.MeshBasicMaterial({
      map: getCenterMagicFloorTexture(),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.03, 0);
    this.group.add(mesh);
    this.centerMagicCircleMat = mat;
  }

  /**
   * 正六角形のローカル座標 (along, y, inset) を面 fIdx(0..5) のワールド座標＆回転へ変換するヘルパー
   * - along: 辺に沿った位置（-sideLen/2 .. +sideLen/2）
   * - inset: 0 = 外周壁面（半径 hexR）、正の値でアリーナ内側へ、負の値で壁の奥（外側）へ
   */
  _hexFaceTransform(fIdx, hexR, along, y, inset) {
    const yaw = (fIdx * Math.PI) / 3;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    // ローカル +Z が外向き法線、+X が辺に沿う方向
    // Three.js の rotation.y = yaw では (lx, lz) -> (lx*cosY + lz*sinY, -lx*sinY + lz*cosY)
    const lz = hexR - inset;
    const lx = along;
    const wx = lx * cosY + lz * sinY;
    const wz = -lx * sinY + lz * cosY;
    return { x: wx, y, z: wz, yaw };
  }

  /**
   * 正六角形の外周6面：完全フラットな斜め壁＋5層高密度大本棚＋3層奥行きゴシック窓＋提案Aタペストリー＆光る禁書
   */
  _buildHexOuterCathedralWalls(physics, archBatch, woodBatch, lanternCoreBatch, pinkGlowBatch, windowBackBatch, tapestryBatch, hexR, wallH) {
    const sideLen = 2 * hexR / Math.sqrt(3); // 約 46.19m
    const wallT = 2.0;

    const place = (batch, fIdx, along, y, inset, wAlong, h, dIn, col, bright = 1.0) => {
      const tr = this._hexFaceTransform(fIdx, hexR, along, y, inset);
      batch.addOriented(tr.x, tr.y, tr.z, wAlong, h, dIn, col, bright, 0, tr.yaw, 0);
    };

    // 3層奥行きゴシック窓（ピンク＆紫の幻想光を放つステンドグラス＋細密マリオン＋薔薇窓）
    const sculptHexGothicWindow = (fIdx, cx, yBot, winW, winH) => {
      const halfW = winW * 0.5;
      const archBaseY = yBot + winH * 0.68;
      const archH = winH * 0.32;

      // 奥層（inset = -2.2m）：ピンク〜ラベンダーに輝くステンドグラス採光面
      place(windowBackBatch, fIdx, cx, yBot + winH * 0.36, -2.2, winW * 0.96, winH * 0.72, 0.25, 0xf0c4ff, 0.95);
      const archSteps = 7;
      for (let s = 0; s < archSteps; s++) {
        const frac = (s + 0.5) / archSteps;
        const sw = winW * Math.pow(1 - frac, 0.72);
        const sy = archBaseY + frac * archH;
        const sh = archH / archSteps + 0.18;
        place(windowBackBatch, fIdx, cx, sy, -2.2, Math.max(0.8, sw), sh, 0.25, 0xf9d8ff, 1.0 + frac * 0.08);
      }

      // 窓枠リビール＆尖頭石アーチ
      for (const side of [-1, 1]) {
        place(archBatch, fIdx, cx + side * (halfW + 0.45), yBot + winH * 0.36, -0.9, 0.9, winH * 0.74, 2.5, STONE_DARK, 0.88);
        place(archBatch, fIdx, cx + side * (halfW + 0.85), yBot + winH * 0.50, 0.25, 0.75, winH * 1.02, 1.2, STONE_MID, 0.96);
      }
      place(archBatch, fIdx, cx, yBot - 0.35, -0.7, winW + 2.2, 0.75, 2.6, STONE_HI, 0.98);
      for (let s = 0; s < archSteps; s++) {
        const frac = (s + 0.5) / archSteps;
        const curHalf = halfW * Math.pow(1 - frac, 0.72);
        const sy = archBaseY + frac * archH;
        const sh = archH / archSteps + 0.25;
        for (const side of [-1, 1]) {
          place(archBatch, fIdx, cx + side * (curHalf + 0.45), sy, -0.6, 0.92, sh, 2.3, STONE_MID, 0.92);
          place(archBatch, fIdx, cx + side * (curHalf + 0.85), sy, 0.35, 0.62, sh, 1.0, STONE_HI, 1.0);
        }
      }
      place(archBatch, fIdx, cx, yBot + winH + 0.45, 0.2, 1.35, 1.1, 1.7, STONE_HI, 1.04);

      // 中層マリオン＆薔薇窓トレーサリー
      for (let m = 1; m < 5; m++) {
        const mx = cx - halfW + (m / 5) * winW;
        const rel = Math.abs(mx - cx) / halfW;
        const mh = winH * (0.72 + (1 - rel) * 0.24);
        place(archBatch, fIdx, mx, yBot + mh * 0.5, -1.25, 0.32, mh, 0.55, STONE_DARK, 0.88);
      }
      for (let t = 1; t <= 6; t++) {
        const ty = yBot + (t / 7) * (winH * 0.78);
        place(archBatch, fIdx, cx, ty, -1.25, winW * 0.98, 0.26, 0.50, STONE_DARK, 0.90);
      }
      const roseY = archBaseY + archH * 0.36;
      const roseR = winW * 0.22;
      for (let r = 0; r < 12; r++) {
        const ang = (r / 12) * Math.PI * 2;
        place(archBatch, fIdx, cx + Math.cos(ang) * roseR, roseY + Math.sin(ang) * roseR, -1.2, 0.34, 0.34, 0.52, STONE_MID, 0.96);
      }
      place(archBatch, fIdx, cx, roseY, -1.2, 0.62, 0.62, 0.55, STONE_HI, 1.0);
    };

    // 細密吊りランタン（琥珀ランタン＆マゼンタ魔法灯を交互に配置）
    const sculptLantern = (fIdx, lx, ly, inset, isPink) => {
      place(archBatch, fIdx, lx, ly + 0.75, inset * 0.5, 0.14, 0.14, inset + 0.25, STONE_DEEP, 0.9);
      place(archBatch, fIdx, lx, ly + 0.50, inset, 0.10, 0.40, 0.10, GOLD_DARK, 0.95);
      place(archBatch, fIdx, lx, ly + 0.26, inset, 0.50, 0.12, 0.50, GOLD_MID, 1.02);
      place(archBatch, fIdx, lx, ly - 0.32, inset, 0.42, 0.10, 0.42, GOLD_DARK, 0.92);
      place(isPink ? pinkGlowBatch : lanternCoreBatch, fIdx, lx, ly - 0.03, inset, 0.26, 0.44, 0.26, isPink ? 0xf472b6 : 0xffd27a, 1.12);
    };

    for (let fIdx = 0; fIdx < 6; fIdx++) {
      // 1. 完全フラットな斜め物理壁（本棚・木柱の前面ライン inset=1.15m へピタッと合わせ、壁走り時の本めり込みを完全解消！）
      const trWall = this._hexFaceTransform(fIdx, hexR, 0, wallH * 0.5, 1.15 - wallT * 0.5);
      this.addPhysicsOnlyOrientedBox(physics, trWall.x, trWall.y, trWall.z, sideLen + 4.0, wallH, wallT, trWall.yaw, true, `lib_hex_outer_${fIdx}`);

      // 六角コーナーの重厚な大聖堂隅石柱（6本の垂直ランドマーク）
      place(archBatch, fIdx, -sideLen * 0.5, wallH * 0.5, 0.5, 2.8, wallH, 2.8, STONE_MID, 0.94);
      place(archBatch, fIdx, -sideLen * 0.5, 12.0, 0.6, 3.2, 0.8, 3.2, GOLD_MID, 1.02);
      place(archBatch, fIdx, -sideLen * 0.5, 24.0, 0.6, 3.2, 0.8, 3.2, GOLD_MID, 1.02);
      place(archBatch, fIdx, -sideLen * 0.5, 36.0, 0.6, 3.2, 0.8, 3.2, GOLD_MID, 1.02);
      place(archBatch, fIdx, -sideLen * 0.5, 48.0, 0.6, 3.2, 0.8, 3.2, GOLD_MID, 1.02);

      // 背面石壁（1F腰部 Y=0..12m、上部帯 Y=62..74m）
      place(archBatch, fIdx, 0, 6.0, -0.8, sideLen + 2.0, 12.0, 1.2, STONE_DEEP, 0.86);
      place(archBatch, fIdx, 0, 68.0, -0.8, sideLen + 2.0, 12.0, 1.2, STONE_DEEP, 0.82);

      // 中央の超縦長ゴシック大窓（Y = 14.0 .. 62.0m、高さ48mの圧巻スケール！）
      sculptHexGothicWindow(fIdx, 0, 14.0, 12.6, 48.0);

      // 窓の左右（along = ±14.8m）を床から高さ62mまで埋め尽くす5層・高密度大本棚ベイ！
      for (const side of [-1, 1]) {
        const bayCx = side * 14.8;
        const bayW = 14.6;
        place(archBatch, fIdx, bayCx, 37.0, -0.8, bayW + 1.4, 50.0, 1.2, STONE_DARK, 0.86);

        const floors = [
          { y0: 0.0,  h: 11.4, shelves: 6 },
          { y0: 12.0, h: 11.4, shelves: 6 },
          { y0: 24.0, h: 11.4, shelves: 6 },
          { y0: 36.0, h: 11.4, shelves: 6 },
          { y0: 48.0, h: 13.6, shelves: 7 },
        ];
        floors.forEach((fl, flIdx) => {
          // 左右ピラスター＆中間細柱
          for (const ps of [-1, 1]) {
            place(woodBatch, fIdx, bayCx + ps * (bayW * 0.5), fl.y0 + fl.h * 0.5, 0.55, 0.72, fl.h, 1.15, WOOD_DARK, 0.92);
          }
          for (const div of [-bayW * 0.17, bayW * 0.17]) {
            place(woodBatch, fIdx, bayCx + div, fl.y0 + fl.h * 0.5, 0.42, 0.24, fl.h * 0.94, 0.92, WOOD_DEEP, 0.9);
          }
          // 棚板＆細かい古書群＋ところどころ光るピンク／紫の禁書（提案A）
          const rowH = fl.h / fl.shelves;
          const cols = 14;
          const colW = (bayW * 0.92) / cols;
          for (let s = 0; s < fl.shelves; s++) {
            const sy = fl.y0 + 0.3 + s * rowH;
            place(woodBatch, fIdx, bayCx, sy, 0.42, bayW * 0.96, 0.13, 0.94, WOOD_MID, 0.90);
            for (let c = 0; c < cols; c++) {
              const bx = bayCx - bayW * 0.46 + colW * (c + 0.5);
              const n = hash3(fIdx * 17 + side * 7 + flIdx * 5, s * 3.1, c * 4.7);
              if (n < 0.06) continue;
              const bh = rowH * (0.54 + n * 0.32);
              const isGlowTome = n > 0.935;
              if (isGlowTome) {
                place(pinkGlowBatch, fIdx, bx, sy + 0.08 + bh * 0.5, 0.46, colW * 0.80, bh, 0.72, c % 2 === 0 ? 0xf472b6 : 0xc084fc, 1.05);
              } else {
                place(woodBatch, fIdx, bx, sy + 0.08 + bh * 0.5, 0.36, colW * 0.84, bh, 0.66, pickBook(fIdx * 41 + flIdx * 13 + s * 7 + c + side * 3), 0.90 + n * 0.16);
              }
            }
          }
        });
      }

      // 中央大窓の下（1F腰部 Y=0..11.4m）の本棚
      const underW = 12.2;
      const uRowH = 11.2 / 6;
      for (let s = 0; s < 6; s++) {
        const sy = 0.3 + s * uRowH;
        place(woodBatch, fIdx, 0, sy, 0.42, underW, 0.13, 0.94, WOOD_MID, 0.92);
        for (let c = 0; c < 11; c++) {
          const bx = -underW * 0.46 + (underW * 0.92 / 11) * (c + 0.5);
          const n = hash3(fIdx * 23 + s * 5, c * 3.7, 1.3);
          const bh = uRowH * (0.56 + n * 0.30);
          place(woodBatch, fIdx, bx, sy + 0.08 + bh * 0.5, 0.36, 0.84, bh, 0.68, pickBook(fIdx * 19 + s * 9 + c * 3), 0.92 + n * 0.14);
        }
      }

      // 壁面ランタン（1F〜4F）
      for (const ly of [7.2, 19.2, 31.2, 43.2]) {
        sculptLantern(fIdx, -7.8, ly, 1.35, false);
        sculptLantern(fIdx,  7.8, ly, 1.35, false);
        sculptLantern(fIdx, -20.5, ly, 1.35, true);
        sculptLantern(fIdx,  20.5, ly, 1.35, true);
      }
    }
  }

  /**
   * 正六角形の外周回廊（2F/3F/4F/5F）＋細密ゴシック石柱アーケード＋提案A：垂れ幕タペストリー
   */
  _buildHexGallery(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, hexR, yTop, width, groupPrefix, buildArcade) {
    const sideLen = 2 * hexR / Math.sqrt(3);
    const thick = 0.95;
    const yMid = yTop - thick * 0.5;
    const innerR = hexR - width;
    const innerLen = 2 * innerR / Math.sqrt(3);

    const place = (batch, fIdx, along, y, inset, wA, h, dIn, col, bright = 1.0) => {
      const tr = this._hexFaceTransform(fIdx, hexR, along, y, inset);
      batch.addOriented(tr.x, tr.y, tr.z, wA, h, dIn, col, bright, 0, tr.yaw, 0);
    };

    for (let fIdx = 0; fIdx < 6; fIdx++) {
      // 斜めOBB回廊床（コーナーの隙間ゼロで6面シームレス接続！）
      const trFloor = this._hexFaceTransform(fIdx, hexR, 0, yMid, width * 0.5);
      this.addPhysicsOnlyOrientedBox(physics, trFloor.x, trFloor.y, trFloor.z, sideLen + 1.5, thick, width, trFloor.yaw, false, `${groupPrefix}_${fIdx}`);

      place(archBatch, fIdx, 0, yMid - 0.16, width * 0.5, sideLen + 1.2, thick * 0.65, width, STONE_DARK, 0.88);
      place(woodBatch, fIdx, 0, yTop - 0.18, width * 0.5, sideLen + 1.0, 0.36, width, WOOD_MID, 0.96);

      // 内縁の古金モールディング＆細密バラスター欄干（階段接続口は開口）
      place(archBatch, fIdx, 0, yTop - 0.20, width - 0.12, innerLen + 0.6, 0.36, 0.42, STONE_HI, 0.98);
      place(archBatch, fIdx, 0, yTop - 0.04, width - 0.06, innerLen + 0.6, 0.12, 0.22, GOLD_MID, 1.06);

      // 180°折り返し大階段の昇降口は2F〜5F全階とも石柱(-14.0, -4.6)のど真ん中 along = -9.3（幅5.0m開口）へ統一！
      const hasStairOpening =
        (yTop >= 11.0 && yTop <= 37.0) ||
        (Math.abs(yTop - 48.0) < 1.0 && fIdx % 2 === 1);

      for (let a = -innerLen * 0.46; a <= innerLen * 0.46; a += 0.95) {
        if (hasStairOpening && a > -11.9 && a < -6.7) continue;
        place(woodBatch, fIdx, a, yTop + 0.46, width - 0.22, 0.14, 0.86, 0.14, WOOD_MID, 0.96);
      }
      if (hasStairOpening) {
        // -11.9 .. -6.7 の開口部を避けて左右2区間へ手すりバーを分割配置
        const leftStart = -innerLen * 0.47;
        const leftEnd = -11.9;
        if (leftEnd - leftStart > 0.5) {
          place(woodBatch, fIdx, (leftStart + leftEnd) * 0.5, yTop + 0.92, width - 0.22, leftEnd - leftStart, 0.14, 0.24, WOOD_HI, 1.02);
        }
        const rightStart = -6.7;
        const rightEnd = innerLen * 0.47;
        place(woodBatch, fIdx, (rightStart + rightEnd) * 0.5, yTop + 0.92, width - 0.22, rightEnd - rightStart, 0.14, 0.24, WOOD_HI, 1.02);
      } else {
        place(woodBatch, fIdx, 0, yTop + 0.92, width - 0.22, innerLen * 0.94, 0.14, 0.24, WOOD_HI, 1.02);
      }

      // 提案A：回廊から長く垂れ下がる「深紅＆紫金の魔導タペストリー（垂れ幕）」
      if (yTop >= 20.0 && yTop <= 40.0) {
        for (const tx of [-9.5, 9.5]) {
          const tCol = (fIdx + (tx > 0 ? 1 : 0)) % 2 === 0 ? TAPESTRY_CRIMSON : TAPESTRY_VIOLET;
          place(tapestryBatch, fIdx, tx, yTop - 3.6, width - 0.02, 2.2, 6.4, 0.12, tCol, 1.0);
          place(tapestryBatch, fIdx, tx, yTop - 7.1, width - 0.02, 1.3, 1.2, 0.12, tCol, 0.96);
          // 金刺繍ライン＆上棒
          place(archBatch, fIdx, tx, yTop - 0.35, width - 0.06, 2.5, 0.18, 0.18, GOLD_HI, 1.06);
          place(tapestryBatch, fIdx, tx, yTop - 3.6, width + 0.04, 0.24, 5.8, 0.06, GOLD_HI, 1.08);
        }
      }

      // 下階から支えるゴシック石柱アーケード＆階段状アーチ＆吊りランタン
      if (buildArcade) {
        const floorBelow = yTop - 12.0;
        const pillarH = 11.2;
        const bayPositions = [-14.0, -4.6, 4.6, 14.0];
        bayPositions.forEach((a, idx) => {
          place(archBatch, fIdx, a, floorBelow + pillarH * 0.5, width - 0.45, 0.92, pillarH, 0.92, STONE_MID, 0.94);
          place(archBatch, fIdx, a, floorBelow + 0.35, width - 0.45, 1.24, 0.70, 1.24, STONE_DARK, 0.86);
          place(archBatch, fIdx, a, yTop - 1.15, width - 0.45, 1.28, 0.55, 1.28, STONE_HI, 1.0);
          place(archBatch, fIdx, a, yTop - 1.48, width - 0.45, 1.06, 0.16, 1.06, GOLD_MID, 1.04);

          if (idx < bayPositions.length - 1) {
            const nextA = bayPositions[idx + 1];
            const midA = (a + nextA) * 0.5;
            const halfSpan = (nextA - a) * 0.5;
            for (let s = 0; s < 4; s++) {
              const frac = (s + 0.5) / 4;
              const off = halfSpan * (1 - frac * 0.85);
              const ay = yTop - 0.95 - (1 - frac) * 2.1;
              place(archBatch, fIdx, midA - off, ay, width - 0.45, 0.88, 0.52, 0.62, STONE_DARK, 0.90);
              place(archBatch, fIdx, midA + off, ay, width - 0.45, 0.88, 0.52, 0.62, STONE_DARK, 0.90);
            }
            // アーチ頂点の吊りランタン
            const ly = yTop - 2.35;
            place(archBatch, fIdx, midA, yTop - 1.35, width - 0.45, 0.10, 1.2, 0.10, GOLD_DARK, 0.95);
            place(archBatch, fIdx, midA, ly + 0.26, width - 0.45, 0.46, 0.12, 0.46, GOLD_MID, 1.02);
            place(lanternCoreBatch, fIdx, midA, ly, width - 0.45, 0.24, 0.42, 0.24, 0xffd27a, 1.10);
          }
        });
      }
    }
  }

  /**
   * こだわりの「踊り場付き折り返し大書庫階段」（OBB回転で六角形の6辺へ完全平行配置！）
   * - 下段フライト（y0 -> yMid）：外周寄り、踊り場（yMid）で折り返し、上段フライト（yMid -> y1）で上階回廊へ接続
   * - 段鼻古金トリム＋下側石アーチ支え＋両側細手すり付き
   */
  _buildSwitchbackHexStairs(physics, archBatch, woodBatch, lanternCoreBatch, tapestryBatch, pinkGlowBatch, insetBase, y0, y1, yaw, groupId) {
    const hexR = 40.0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toWorld = (lx, y, inset) => {
      const lz = hexR - inset;
      return { x: lx * cosY + lz * sinY, y, z: -lx * sinY + lz * cosY };
    };

    const yMid = (y0 + y1) * 0.5;
    const halfH = (y1 - y0) * 0.5; // 6.0m
    const steps = 15;
    const stepH = halfH / steps;
    const flightLen = 11.0;
    const stepD = flightLen / steps;
    const stairW = 3.0;
    const slopeAngle = Math.atan2(halfH, flightLen); // 約28.6°の美しい傾斜

    // 彫刻親柱（ニューエルポスト）＋上部ランタン装飾ヘルパー（当たり判定なし）
    const addNewelPost = (lx, baseY, inset, withLantern = true) => {
      const p = toWorld(lx, baseY + 0.72, inset);
      woodBatch.addOriented(p.x, p.y, p.z, 0.34, 1.44, 0.34, WOOD_DARK, 0.95, 0, yaw, 0);
      archBatch.addOriented(p.x, baseY + 1.48, p.z, 0.44, 0.16, 0.44, GOLD_MID, 1.05, 0, yaw, 0);
      if (withLantern) {
        lanternCoreBatch.addOriented(p.x, baseY + 1.76, p.z, 0.24, 0.38, 0.24, 0xffd57a, 1.12, 0, yaw, 0);
        archBatch.addOriented(p.x, baseY + 1.98, p.z, 0.36, 0.10, 0.36, GOLD_HI, 1.06, 0, yaw, 0);
      }
    };

    // 1フライト分のゴシック階段（滑らかスロープ物理＋15段カーペット＆段鼻金トリム＋両側斜め手すり＆バラスター＆側板）
    const buildGothicFlight = (xStart, baseY, insetCenter, dirSign) => {
      const xCenter = xStart + dirSign * (flightLen * 0.5);
      // 物理：前後0.35mの重なりを持たせた1本の滑らかスロープ（引っかかり・カクつきゼロ！）
      const pRamp = toWorld(xCenter, baseY, insetCenter);
      this.addPhysicsOnlyRamp(physics, pRamp.x, baseY, pRamp.z, flightLen + 0.70, halfH, stairW, yaw, dirSign, 1.15);

      // 見た目：15段のステップ＋中央深紅カーペット＋段鼻古金ライン＋両側バラスター柱
      for (let i = 0; i < steps; i++) {
        const curH = stepH * (i + 1);
        const ax = xStart + dirSign * stepD * (i + 0.5);
        const topY = baseY + curH;
        const underT = Math.min(curH, 1.08);
        const p = toWorld(ax, topY - underT * 0.5, insetCenter);

        // 古木踏板＆石下支え
        woodBatch.addOriented(p.x, topY - stepH * 0.5, p.z, stepD + 0.08, stepH, stairW, i % 2 === 0 ? WOOD_HI : WOOD_MID, 0.98, 0, yaw, 0);
        if (underT > stepH * 1.05) {
          const subH = underT - stepH;
          archBatch.addOriented(p.x, topY - stepH - subH * 0.5, p.z, stepD + 0.04, subH, stairW * 0.92, STONE_DARK, 0.86, 0, yaw, 0);
        }
        // 中央の深紅ロイヤルカーペットランナー＆段鼻古金トリム
        tapestryBatch.addOriented(p.x, topY + 0.025, p.z, stepD + 0.05, 0.05, stairW * 0.54, TAPESTRY_CRIMSON, 1.02, 0, yaw, 0);
        const pNose = toWorld(ax - dirSign * (stepD * 0.44), topY + 0.02, insetCenter);
        archBatch.addOriented(pNose.x, pNose.y, pNose.z, 0.09, 0.07, stairW * 0.58, GOLD_HI, 1.06, 0, yaw, 0);

        // 両側の細密バラスター柱（1段おきに立体配置）
        if (i % 2 === 0 || i === steps - 1) {
          for (const side of [-1, 1]) {
            const pBal = toWorld(ax, topY + 0.54, insetCenter + side * (stairW * 0.5 - 0.14));
            woodBatch.addOriented(pBal.x, pBal.y, pBal.z, 0.12, 1.02, 0.12, WOOD_MID, 0.96, 0, yaw, 0);
          }
        }
      }

      // 両側の傾斜に沿った連続ハンドレール（手すり）＆古金ライン＆斜め側板（ささら桁）
      // Three.js の rotation order 'XYZ' で Y回転後にZ傾斜を綺麗に出すため、小セグメント群ではなく
      // 階段の傾きに沿った連続傾斜ビームを配置（段差なしの流麗な手すり！）
      const railSegs = 6;
      const segLen = Math.hypot(flightLen, halfH) / railSegs;
      for (let r = 0; r < railSegs; r++) {
        const frac = (r + 0.5) / railSegs;
        const ax = xStart + dirSign * (frac * flightLen);
        const sy = baseY + frac * halfH;
        for (const side of [-1, 1]) {
          const rInset = insetCenter + side * (stairW * 0.5 - 0.14);
          // 親柱と繋ぐ滑らかな手すりバー（細かい段差を6分割で繋いで斜め感を出す）
          const pRail = toWorld(ax, sy + 1.08, rInset);
          woodBatch.addOriented(pRail.x, pRail.y, pRail.z, segLen * 1.06, 0.15, 0.22, WOOD_HI, 1.04, 0, yaw, dirSign * slopeAngle);
          // 手すり下の古金装飾レール
          const pGold = toWorld(ax, sy + 0.94, rInset);
          archBatch.addOriented(pGold.x, pGold.y, pGold.z, segLen * 1.04, 0.07, 0.12, GOLD_MID, 1.05, 0, yaw, dirSign * slopeAngle);
          // 階段側面の重厚な石木ささら桁（斜め側板）
          const pStringer = toWorld(ax, sy - 0.24, insetCenter + side * (stairW * 0.5 + 0.04));
          archBatch.addOriented(pStringer.x, pStringer.y, pStringer.z, segLen * 1.06, 0.58, 0.22, STONE_MID, 0.94, 0, yaw, dirSign * slopeAngle);
        }
      }
    };

    // -------------------------------------------------------------------------
    // 配置設計（石柱 bayPositions = -14.0, -4.6, 4.6, 14.0 と100%非干渉！）
    // - 昇降口（1F/2F/3Fすべて）: along = -9.3（石柱 -14.0 と -4.6 のど真ん中）
    // - 下段フライト: inset = insetBase + 4.4, along = -7.8 -> +3.2 (dirSign = +1)
    // - 中間踊り場:   inset = insetBase + 2.7, along = +5.0 (幅 4.2m × 奥行 6.8m)
    // - 上段フライト: inset = insetBase + 1.0, along = +3.2 -> -7.8 (dirSign = -1・180°折り返し！)
    // - 上端踊り場:   inset = insetBase + 1.0, along = -9.3 → 上階回廊の開口部へ一歩で合流！
    // -------------------------------------------------------------------------
    const lowerInset = insetBase + 4.4;
    const upperInset = insetBase + 1.0;

    // 2F->3F階段の場合：2F回廊の開口部（along=-9.3）から下段入口へ繋ぐゆったり入口踊り場
    if (y0 > 1.0) {
      const pEntry = toWorld(-9.5, y0 - 0.45, insetBase + 2.9);
      this.addPhysicsOnlyOrientedBox(physics, pEntry.x, pEntry.y, pEntry.z, 4.0, 0.9, 6.2, yaw, false, null);
      woodBatch.addOriented(pEntry.x, y0 - 0.18, pEntry.z, 4.0, 0.36, 6.2, WOOD_HI, 0.98, 0, yaw, 0);
      archBatch.addOriented(pEntry.x, y0 - 0.58, pEntry.z, 3.8, 0.52, 6.0, STONE_MID, 0.90, 0, yaw, 0);
      addNewelPost(-11.2, y0, lowerInset + 1.4, true);
      addNewelPost(-11.2, y0, upperInset - 0.4, false);
    } else {
      // 1F入口の両側親柱ランタン
      addNewelPost(-7.9, y0, lowerInset - 1.38, true);
      addNewelPost(-7.9, y0, lowerInset + 1.38, true);
    }

    // 1. 下段フライト（along: -7.8 -> +3.2, dirSign = +1）
    buildGothicFlight(-7.8, y0, lowerInset, 1);

    // 2. 中間踊り場（along: +5.0, inset: insetBase + 2.7, y: yMid）＋外周手すり＋下部石柱＆アーチ支え
    const pLand = toWorld(5.0, yMid - 0.45, insetBase + 2.7);
    this.addPhysicsOnlyOrientedBox(physics, pLand.x, pLand.y, pLand.z, 4.2, 0.9, 6.8, yaw, false, null);
    woodBatch.addOriented(pLand.x, yMid - 0.18, pLand.z, 4.2, 0.36, 6.8, WOOD_HI, 0.98, 0, yaw, 0);
    archBatch.addOriented(pLand.x, yMid - 0.58, pLand.z, 4.0, 0.52, 6.6, STONE_MID, 0.92, 0, yaw, 0);
    tapestryBatch.addOriented(pLand.x, yMid + 0.02, pLand.z, 2.8, 0.05, 5.2, TAPESTRY_CRIMSON, 1.0, 0, yaw, 0);

    // 中間踊り場の外周手すり（右側端 along=+6.9 ＆ アリーナ内側端 inset=lowerInset+1.4）
    const pLandRailR = toWorld(6.95, yMid + 1.04, insetBase + 2.7);
    woodBatch.addOriented(pLandRailR.x, pLandRailR.y, pLandRailR.z, 0.22, 0.16, 6.6, WOOD_HI, 1.04, 0, yaw, 0);
    for (let zOff = -2.6; zOff <= 2.61; zOff += 1.04) {
      const pLb = toWorld(6.95, yMid + 0.52, insetBase + 2.7 + zOff);
      woodBatch.addOriented(pLb.x, pLb.y, pLb.z, 0.12, 1.0, 0.12, WOOD_MID, 0.96, 0, yaw, 0);
    }
    const pLandRailIn = toWorld(5.0, yMid + 1.04, lowerInset + 1.4);
    woodBatch.addOriented(pLandRailIn.x, pLandRailIn.y, pLandRailIn.z, 3.8, 0.16, 0.22, WOOD_HI, 1.04, 0, yaw, 0);
    addNewelPost(6.9, yMid, lowerInset + 1.4, true);
    addNewelPost(6.9, yMid, upperInset - 1.35, true);

    // 提案A：途切れた石柱を廃止し、踊り場底面へ「紫金の魔導浮遊クリスタル」を添えて魔法浮遊階段として美しく統一！
    for (const zOff of [-1.8, 1.8]) {
      const pBase = toWorld(5.0, yMid - 0.92, insetBase + 2.7 + zOff);
      archBatch.addOriented(pBase.x, pBase.y, pBase.z, 0.92, 0.24, 0.92, GOLD_MID, 1.04, 0, yaw, 0);
      const pCrys = toWorld(5.0, yMid - 1.48, insetBase + 2.7 + zOff);
      pinkGlowBatch.addOriented(pCrys.x, pCrys.y, pCrys.z, 0.52, 0.88, 0.52, zOff < 0 ? 0xc084fc : 0xf472b6, 1.15, Math.PI * 0.14, yaw + Math.PI * 0.25, Math.PI * 0.14);
    }

    // 3. 上段フライト（180°折り返し along: +3.2 -> -7.8, dirSign = -1）
    buildGothicFlight(3.2, yMid, upperInset, -1);

    // 4. 上端到着踊り場（along: -9.5, inset: upperInset → 上階回廊の開口部 along=-9.3 へ段差ゼロ合流！）
    const pTop = toWorld(-9.5, y1 - 0.45, upperInset - 0.45);
    this.addPhysicsOnlyOrientedBox(physics, pTop.x, pTop.y, pTop.z, 4.0, 0.9, 4.2, yaw, false, null);
    woodBatch.addOriented(pTop.x, y1 - 0.18, pTop.z, 4.0, 0.36, 4.2, WOOD_HI, 0.98, 0, yaw, 0);
    archBatch.addOriented(pTop.x, y1 - 0.58, pTop.z, 3.8, 0.52, 4.0, STONE_MID, 0.90, 0, yaw, 0);
    addNewelPost(-11.2, y1, upperInset + 1.4, true);
    addNewelPost(-7.8, y1, upperInset + 1.4, false);
  }

  /**
   * 6角ドーム天井（Y=74m）＋細密ボクセル組シャンデリア6基
   */
  _buildHexVaultedCeiling(archBatch, lanternCoreBatch, pinkGlowBatch, hexR, ceilingH) {
    archBatch.add(0, ceilingH - 0.2, 0, 96.0, 0.8, 96.0, STONE_DEEP, 0.82);

    // 6方向放射ゴシックリブアーチ（中央の天頂六角リングへ集束！）
    for (let i = 0; i < 6; i++) {
      const yaw = (i * Math.PI) / 3;
      const tr = this._hexFaceTransform(i, hexR * 0.52, 0, ceilingH - 1.8, 0);
      archBatch.addOriented(tr.x, tr.y, tr.z, 2.0, 2.6, hexR * 1.05, STONE_DARK, 0.90, 0, yaw, 0);
      archBatch.addOriented(tr.x, tr.y - 1.4, tr.z, 1.1, 0.5, hexR * 1.05, GOLD_DARK, 0.98, 0, yaw, 0);

      // 6箇所に吊る細密ボクセル組シャンデリア（Y = 56m）
      const ang = yaw + Math.PI / 6;
      const cx = Math.cos(ang) * 24.5;
      const cz = Math.sin(ang) * 24.5;
      const chanY = 56.0;
      archBatch.add(cx, (ceilingH + chanY) * 0.5, cz, 0.24, ceilingH - chanY, 0.24, GOLD_DARK, 0.95);
      archBatch.add(cx, chanY, cz, 0.8, 2.4, 0.8, GOLD_MID, 1.02);
      for (let k = 0; k < 6; k++) {
        const ka = (k / 6) * Math.PI * 2;
        const ax = cx + Math.cos(ka) * 2.6;
        const az = cz + Math.sin(ka) * 2.6;
        archBatch.add(ax, chanY - 0.15, az, 0.48, 0.16, 0.48, GOLD_HI, 1.04);
        const batch = k % 2 === 0 ? lanternCoreBatch : pinkGlowBatch;
        batch.add(ax, chanY + 0.18, az, 0.28, 0.48, 0.28, k % 2 === 0 ? 0xffd782 : 0xf472b6, 1.12);
      }
    }

    // 中央天頂の黄金六角クラウン
    for (let i = 0; i < 6; i++) {
      const yaw = (i * Math.PI) / 3;
      const tr = this._hexFaceTransform(i, 12.0, 0, ceilingH - 2.2, 0);
      archBatch.addOriented(tr.x, tr.y, tr.z, 14.2, 2.0, 1.4, STONE_MID, 0.96, 0, yaw, 0);
      archBatch.addOriented(tr.x, tr.y - 1.1, tr.z, 14.4, 0.32, 1.5, GOLD_MID, 1.04, 0, yaw, 0);
    }
  }

  /**
   * 追加ギミック①：動く空中浮遊床（上下昇降エレベーター3基＋吹き抜け周回デッキ3基）
   * - 決定論的サイン波軌道（オンライン対戦でも追加通信ゼロで全員の位置が一致）
   * - update() 内で上に乗っているファイターへ毎フレーム deltaPos を追従加算して滑り落ち防止
   */
  _buildMovingArcanePlatforms(physics) {
    const createPlatformMesh = (w, h, d, isOrbiter) => {
      const grp = new THREE.Group();
      const b = new VoxelBatch();
      b.add(0, 0, 0, w, h, d, STONE_MID, 0.96);
      b.add(0, h * 0.42, 0, w * 0.86, 0.14, d * 0.86, FLOOR_LIGHT, 1.04);
      b.add(0, -h * 0.42, 0, w * 0.72, 0.28, d * 0.72, GOLD_MID, 1.02);
      // 4隅の黄金装飾角
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          b.add(sx * (w * 0.46), 0.08, sz * (d * 0.46), 0.48, h * 1.15, 0.48, GOLD_HI, 1.04);
        }
      }
      const m = b.buildMesh({ castShadow: false, receiveShadow: true, roughness: 0.55, metalness: 0.25, useNormalMap: true });
      if (m) grp.add(m);

      // 底面の紫ピンク魔導浮遊クリスタル（下から見上げても美しい！）
      const glowMat = new THREE.MeshBasicMaterial({
        color: isOrbiter ? 0xf472b6 : 0xc084fc,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), glowMat);
      crystal.position.set(0, -h * 0.95, 0);
      grp.add(crystal);
      return grp;
    };

    // 1. 上下昇降エレベーター浮遊床（3基・120°間隔・柱30°/90°/150°の中間を通る0°/120°/240°配置で完全非干渉！）
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const rad = 22.0;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * rad;
      const by = 22.0;
      const w = 5.4, h = 0.85, d = 5.4;
      const mesh = createPlatformMesh(w, h, d, false);
      mesh.position.set(bx, by, bz);
      this.group.add(mesh);
      const collider = physics.addBox(bx, by, bz, w, h, d, false, null, `lib_elev_${i}`);
      this.movingPlatforms.push({
        kind: 'elevator',
        mesh,
        collider,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        ampY: 12.0,
        speed: 0.52,
        phase: (i * Math.PI * 2) / 3,
        prevPos: new THREE.Vector3(bx, by, bz),
      });
    }

    // 2. 吹き抜けをゆっくり周回する浮遊デッキ（3基・半径15.5m・Y=18m/26m/32m）
    const orbitHeights = [17.5, 25.5, 31.5];
    for (let i = 0; i < 3; i++) {
      const phase = (i * Math.PI * 2) / 3;
      const rad = 15.5;
      const bx = Math.cos(phase) * rad;
      const bz = Math.sin(phase) * rad;
      const by = orbitHeights[i];
      const w = 5.2, h = 0.85, d = 5.2;
      const mesh = createPlatformMesh(w, h, d, true);
      mesh.position.set(bx, by, bz);
      this.group.add(mesh);
      const collider = physics.addBox(bx, by, bz, w, h, d, false, null, `lib_orb_plat_${i}`);
      this.movingPlatforms.push({
        kind: 'orbit',
        mesh,
        collider,
        radius: rad,
        baseY: by,
        ampY: 1.6,
        speed: i % 2 === 0 ? 0.24 : -0.22,
        phase,
        prevPos: new THREE.Vector3(bx, by, bz),
      });
    }
  }

  /**
   * 追加ギミック②：天井中央の巨大回転「黄金天球儀」
   * - 天井から吊る中央の「黄金の吊り鎖コア」（破壊可能ブロック 1 基・HP 150）を壊すと、
   *   天球儀本体が重力で床へ落下し、着地瞬間に大轟音＆衝撃波＆バラバラの黄金破片チャンクへ粉砕！
   */
  /**
   * 追加ギミック③：中央吹き抜け中空の「動く浮遊魔導壁」3枚（壁キック＆壁走り特化！）
   * - 1F床から下端を最低 5.5m 以上浮かせて1Fの開放感と視界を守りつつ、
   *   中空（Y = 6m〜23m帯）をゆっくり周回＋上下して1F→2F→3F→天球儀への立体壁キック動線を作る
   * - 3枚それぞれに独立した wallGroupId を与え、飛び移るたびに壁キック3秒制限＆二段ジャンプを即リセット！
   */
  _buildMovingArcaneWalls(physics) {
    const createFloatingWallMesh = (w, h, d, idx) => {
      const grp = new THREE.Group();
      const b = new VoxelBatch();
      // 中央のダークバイオレット魔導石板コア
      b.add(0, 0, 0, w * 0.94, h * 0.92, d * 0.72, STONE_MID, 0.96);
      // 上下の重厚な古金＆石モールディング枠
      b.add(0,  h * 0.46, 0, w * 1.02, h * 0.08, d * 1.02, GOLD_MID, 1.04);
      b.add(0, -h * 0.46, 0, w * 1.02, h * 0.08, d * 1.02, GOLD_DARK, 0.96);
      // 左右端の彫刻ピラスター柱
      for (const sx of [-1, 1]) {
        b.add(sx * (w * 0.47), 0, 0, 0.56, h * 0.98, d * 1.04, STONE_HI, 1.0);
        b.add(sx * (w * 0.47), 0, 0, 0.64, 0.28, d * 1.12, GOLD_HI, 1.06);
      }
      // 両面の装飾縦リブ（壁走り面の視認性を高める）
      for (const rx of [-w * 0.22, 0, w * 0.22]) {
        b.add(rx, 0, 0, 0.26, h * 0.84, d * 0.96, STONE_DARK, 0.92);
      }
      const mesh = b.buildMesh({ castShadow: false, receiveShadow: true, roughness: 0.58, metalness: 0.24, useNormalMap: true });
      if (mesh) grp.add(mesh);

      // 両面の紫ピンク発光ルーン帯（壁キック対象として遠目からも一目で認識できる！）
      const runeMat = new THREE.MeshBasicMaterial({
        color: idx % 2 === 0 ? 0xc084fc : 0xf472b6,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const runeBarGeo = new THREE.BoxGeometry(w * 0.84, 0.16, d * 0.88);
      for (const ry of [-h * 0.26, 0, h * 0.26]) {
        const rb = new THREE.Mesh(runeBarGeo, runeMat);
        rb.position.set(0, ry, 0);
        grp.add(rb);
      }

      // 底面の浮遊クリスタル（動く床と統一された魔導デザイン）
      const crys = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), runeMat);
      crys.position.set(0, -h * 0.58, 0);
      grp.add(crys);
      return grp;
    };

    const wallW = 7.6;
    const wallH = 7.2;
    const wallD = 1.2;
    const radius = 11.5;

    for (let i = 0; i < 3; i++) {
      const phase = (i * Math.PI * 2) / 3;
      const bx = Math.cos(phase) * radius;
      const bz = Math.sin(phase) * radius;
      const by = 14.5;
      // 接線方向へ壁面が向く角度（法線が中心を向く）
      const yaw = Math.atan2(bx, bz);
      const mesh = createFloatingWallMesh(wallW, wallH, wallD, i);
      mesh.position.set(bx, by, bz);
      mesh.rotation.y = yaw;
      this.group.add(mesh);

      const collider = physics.addOrientedBox(bx, by, bz, wallW, wallH, wallD, yaw, true, null, `lib_moving_wall_${i}`);
      this.movingWalls.push({
        mesh,
        collider,
        radius,
        baseY: 14.5,
        ampY: 5.0,
        orbitSpeed: 0.18,
        bobSpeed: 0.55,
        phase,
      });
    }
  }

  _updateMovingWalls(elapsed, physics, fighters) {
    if (!this.movingWalls || this.movingWalls.length === 0) return;
    for (let i = 0; i < this.movingWalls.length; i++) {
      const mw = this.movingWalls[i];
      const ang = mw.phase + elapsed * mw.orbitSpeed;
      const nx = Math.cos(ang) * mw.radius;
      const nz = Math.sin(ang) * mw.radius;
      const ny = mw.baseY + Math.sin(elapsed * mw.bobSpeed + mw.phase) * mw.ampY;
      const yaw = Math.atan2(nx, nz);

      mw.mesh.position.set(nx, ny, nz);
      mw.mesh.rotation.y = yaw;

      if (physics && physics.moveBox) {
        physics.moveBox(mw.collider, nx, ny, nz, yaw);
        if (fighters && fighters.length > 0) {
          physics.pushFightersOutOfBox(mw.collider, fighters);
        }
      }
    }
  }

  _buildDestructibleArmillarySphere(physics) {
    const hubY = this.armillaryBaseY; // Y = 38.0m

    // 1. 天井(Y=74m)〜天球儀上端(Y=45.5m)のぶら下げ部分全体を破壊可能な上下2本の「黄金吊り鎖」で構成！
    //    どちらか1本でも1段切断または残存65%以下になった瞬間に鎖が弾け飛び、天球儀が床へ落下粉砕する
    const lowerAnchor = this.addSculptedDestructible(
      physics, 0, 51.0, 0, 2.6, 11.2, 2.6, 'libPillar',
      {
        wallRunnable: true,
        hp: 110,
        debrisColor: GOLD_MID,
        canCollapse: false,
        isFloatingAnchor: true,
        wallGroupId: 'lib_armillary_anchor_lo',
      }
    );
    const upperAnchor = this.addSculptedDestructible(
      physics, 0, 65.0, 0, 2.4, 17.2, 2.4, 'libPillar',
      {
        wallRunnable: true,
        hp: 110,
        debrisColor: GOLD_MID,
        canCollapse: false,
        isFloatingAnchor: true,
        wallGroupId: 'lib_armillary_anchor_hi',
      }
    );
    this.armillaryAnchorBlocks = [lowerAnchor, upperAnchor];

    // 提案A：吊り鎖の狙いどころを1Fから見上げても一目で認識できる「ピンク金・魔導発光リング」3段
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringGeo = new THREE.TorusGeometry(2.15, 0.16, 8, 24);
    ringGeo.rotateX(Math.PI * 0.5);
    for (const ry of [47.5, 53.5, 60.5]) {
      const rm = new THREE.Mesh(ringGeo, ringMat);
      rm.position.set(0, ry, 0);
      this.group.add(rm);
      this.armillaryGlowRings.push(rm);
    }

    // 2. 天球儀本体グループ（吊り鎖破壊時にこのグループごと重力落下する！）
    const group = new THREE.Group();
    group.position.set(0, hubY, 0);
    this.group.add(group);
    this.armillaryGroup = group;

    // 乗れる八角台座＋4方向スポーク＋中央スピア軸の物理コライダー（落下開始時に即解除）
    this.armillaryColliders = [
      this.addPhysicsOnlyBox(physics, 0, hubY - 0.38, 0, 6.8, 0.80, 6.8, false, 'lib_armillary_deck'),
      this.addPhysicsOnlyBox(physics, 0, hubY - 0.38, 0, 17.6, 0.68, 2.2, false, 'lib_armillary_spoke_x'),
      this.addPhysicsOnlyBox(physics, 0, hubY - 0.38, 0, 2.2, 0.68, 17.6, false, 'lib_armillary_spoke_z'),
      this.addPhysicsOnlyBox(physics, 0, hubY + 3.4, 0, 1.5, 7.2, 1.5, true, 'lib_armillary_core'),
    ];

    const staticBatch = new VoxelBatch();
    staticBatch.add(0, -0.58, 0, 7.2, 0.42, 7.2, GOLD_DARK, 0.92);
    staticBatch.add(0, -0.22, 0, 6.6, 0.36, 6.6, GOLD_MID, 1.02);
    staticBatch.add(0, -0.02, 0, 5.4, 0.14, 5.4, FLOOR_LIGHT, 1.06);
    staticBatch.add(0, -0.36, 0, 17.6, 0.56, 2.2, GOLD_MID, 0.98);
    staticBatch.add(0, -0.36, 0, 2.2, 0.56, 17.6, GOLD_MID, 0.98);
    staticBatch.add(0, 3.6, 0, 1.3, 8.2, 1.3, GOLD_MID, 1.04);
    staticBatch.add(0, -1.8, 0, 1.9, 2.2, 1.9, GOLD_DARK, 0.92);

    const staticMesh = staticBatch.buildMesh({
      castShadow: false, receiveShadow: true, roughness: 0.34, metalness: 0.58, useNormalMap: true,
    });
    if (staticMesh) group.add(staticMesh);

    const ringSpecs = [
      { radius: 11.8, segs: 36, thick: 0.44, tiltX: 0.38, tiltZ: 0.22, speedY:  0.20, speedX:  0.07, col: GOLD_HI },
      { radius:  9.8, segs: 32, thick: 0.40, tiltX: -0.54, tiltZ: 0.45, speedY: -0.28, speedX:  0.12, col: GOLD_MID },
      { radius:  7.8, segs: 28, thick: 0.34, tiltX: 0.82, tiltZ: -0.34, speedY:  0.36, speedX: -0.16, col: GOLD_HI },
      { radius:  5.8, segs: 24, thick: 0.28, tiltX: -0.25, tiltZ: -0.78, speedY: -0.46, speedX:  0.19, col: GOLD_DARK },
    ];
    ringSpecs.forEach((rs) => {
      const arcStep = (Math.PI * 2) / rs.segs;
      const segLen = rs.radius * arcStep * 1.05;
      const ringGrp = new THREE.Group();
      ringGrp.position.set(0, 3.2, 0);
      ringGrp.rotation.set(rs.tiltX, 0, rs.tiltZ);

      const mat = new THREE.MeshStandardMaterial({
        color: rs.col,
        emissive: 0x6b3e12,
        emissiveIntensity: 0.38,
        roughness: 0.32,
        metalness: 0.62,
      });
      const segGeo = new THREE.BoxGeometry(segLen, rs.thick, rs.thick);
      const im = new THREE.InstancedMesh(segGeo, mat, rs.segs);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < rs.segs; i++) {
        const ang = i * arcStep;
        dummy.position.set(Math.cos(ang) * rs.radius, 0, Math.sin(ang) * rs.radius);
        dummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
        const notch = i % 4 === 0 ? 1.45 : 1.0;
        dummy.scale.set(1.0, notch, notch);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      ringGrp.add(im);
      group.add(ringGrp);
      this.armillaryRings.push({ group: ringGrp, speedY: rs.speedY, speedX: rs.speedX });
    });

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 0), coreMat);
    coreMesh.position.set(0, 3.4, 0);
    group.add(coreMesh);
    this.armillaryCore = coreMesh;
  }

  /**
   * 6面の巨大ゴシック窓から降り注ぐピンク＆ラベンダー紫＆月白の多層ゴッドレイ＋床面光溜まり
   */
  _buildHexPinkPurpleGodRays(hexR) {
    const vertexShader = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `;

    const fragmentShader = /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
        float edgeFade = pow(ndotv, 2.0);

        float bottomFade = smoothstep(0.0, 0.28, vUv.y);
        float topFade = smoothstep(1.0, 0.14, vUv.y);
        float verticalFade = bottomFade * topFade;

        float angle = vUv.x * 6.2831853;
        float s1 = 0.5 + 0.5 * sin(angle * 3.0 + uTime * 0.22 + uSeed);
        float s2 = 0.5 + 0.5 * sin(angle * 7.0 - uTime * 0.16 + uSeed * 1.9);
        float streaks = 0.52 + 0.30 * s1 + 0.18 * s2;
        float pulse = 0.88 + 0.12 * sin(uTime * 0.45 + uSeed * 1.4);

        float alpha = edgeFade * verticalFade * streaks * pulse * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `;

    const upAxis = new THREE.Vector3(0, -1, 0);
    const poolTex = getArcaneFloorPoolTexture();
    const poolGeo = new THREE.PlaneGeometry(1, 1);
    poolGeo.rotateX(-Math.PI * 0.5);
    const rayColors = [0xf472b6, 0xc084fc, 0xe8b4ff, 0xf472b6, 0xa855f7, 0xd8b4fe];

    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const fromTr = this._hexFaceTransform(fIdx, hexR, 0, 44.0, -0.5);
      const toTr = this._hexFaceTransform(fIdx, hexR, 0, 0.2, 24.0);
      const from = new THREE.Vector3(fromTr.x, fromTr.y, fromTr.z);
      const to = new THREE.Vector3(toTr.x, toTr.y, toTr.z);

      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      dir.divideScalar(len);
      const mid = from.clone().addScaledVector(dir, len * 0.5);

      const geo = new THREE.CylinderGeometry(5.2, 12.5, len, 18, 1, true);
      const mat = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(rayColors[fIdx]) },
          uIntensity: { value: 0.16 },
          uSeed: { value: fIdx * 2.1 + 1.0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(mid);
      mesh.quaternion.setFromUnitVectors(upAxis, dir);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.godRayMaterials.push(mat);
      this.godRayMeshes.push(mesh);

      const pMat = new THREE.MeshBasicMaterial({
        map: poolTex,
        color: rayColors[fIdx],
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const pMesh = new THREE.Mesh(poolGeo, pMat);
      pMesh.position.set(to.x, 0.04, to.z);
      pMesh.scale.set(22, 1, 22);
      this.group.add(pMesh);
      this.floorLightPools.push(pMesh);
    }
  }

  _buildFloatingSpellbooks() {
    const count = 36;
    const coverGeo = new THREE.BoxGeometry(0.96, 0.08, 0.72);
    const pageGeo = new THREE.BoxGeometry(0.86, 0.12, 0.62);
    const coverMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74, metalness: 0.10 });
    const pageMat = new THREE.MeshStandardMaterial({
      color: 0xf7eefc,
      emissive: 0x7e3af2,
      emissiveIntensity: 0.28,
      roughness: 0.65,
    });

    const coverIm = new THREE.InstancedMesh(coverGeo, coverMat, count);
    const pageIm = new THREE.InstancedMesh(pageGeo, pageMat, count);
    coverIm.frustumCulled = false;
    pageIm.frustumCulled = false;

    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const rad = 10.0 + (i % 4) * 5.8;
      const baseY = 7.0 + (i % 7) * 7.8 + (hash3(i, 2.3, 7.1) - 0.5) * 2.4;
      this.floatingBooksData.push({
        baseAngle: ang,
        radius: rad,
        baseY,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.04 + (i % 3) * 0.016),
        bobPhase: i * 1.37,
        bobAmp: 0.55 + (i % 3) * 0.25,
        tiltX: (hash3(i, 5.1, 1.3) - 0.5) * 0.55,
        tiltZ: (hash3(i, 8.9, 3.7) - 0.5) * 0.45,
        scale: 0.85 + (i % 3) * 0.22,
      });
      col.setHex(pickBook(i * 3.7 + 0.5));
      coverIm.setColorAt(i, col);
    }
    if (coverIm.instanceColor) coverIm.instanceColor.needsUpdate = true;

    this.floatingBooksCoverMesh = coverIm;
    this.floatingBooksPageMesh = pageIm;
    this.group.add(coverIm, pageIm);
    this._updateFloatingSpellbooks(0);
  }

  _updateFloatingSpellbooks(elapsed) {
    if (!this.floatingBooksCoverMesh || !this.floatingBooksPageMesh || !this.floatingBooksCoverMesh.visible) return;
    const dummy = this._animDummy;
    for (let i = 0; i < this.floatingBooksData.length; i++) {
      const b = this.floatingBooksData[i];
      const ang = b.baseAngle + elapsed * b.orbitSpeed;
      const x = Math.cos(ang) * b.radius;
      const z = Math.sin(ang) * b.radius;
      const y = b.baseY + Math.sin(elapsed * 1.5 + b.bobPhase) * b.bobAmp;

      dummy.position.set(x, y, z);
      dummy.rotation.set(b.tiltX + Math.sin(elapsed * 1.1 + b.bobPhase) * 0.12, -ang, b.tiltZ);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      this.floatingBooksCoverMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.y = y + 0.045 * b.scale;
      dummy.updateMatrix();
      this.floatingBooksPageMesh.setMatrixAt(i, dummy.matrix);
    }
    this.floatingBooksCoverMesh.instanceMatrix.needsUpdate = true;
    this.floatingBooksPageMesh.instanceMatrix.needsUpdate = true;
  }

  _buildArcaneMotes() {
    const count = 300;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const cPink = new THREE.Color(0xf472b6);
    const cPurple = new THREE.Color(0xc084fc);
    const cGold = new THREE.Color(0xfde047);

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 36.0;
      positions[i * 3] = Math.cos(ang) * r;
      positions[i * 3 + 1] = 2.0 + Math.random() * 66.0;
      positions[i * 3 + 2] = Math.sin(ang) * r;
      const c = i % 3 === 0 ? cPink : (i % 3 === 1 ? cPurple : cGold);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.30,
      vertexColors: true,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.arcaneMotes = new THREE.Points(geo, mat);
    this.group.add(this.arcaneMotes);
  }

  /**
   * ラウンドリセット／トレーニングOキー時に天球儀も天井へ元通り復元！
   */
  resetDestructibles(physics = null) {
    super.resetDestructibles(physics);

    this.armillaryState = 'hanging';
    this.armillaryVelY = 0;
    this.armillaryHitFighters.clear();
    if (this.armillaryGroup) {
      this.armillaryGroup.visible = true;
      this.armillaryGroup.position.set(0, this.armillaryBaseY, 0);
      this.armillaryGroup.rotation.set(0, 0, 0);
    }
    if (this.armillaryGlowRings) {
      for (let i = 0; i < this.armillaryGlowRings.length; i++) {
        this.armillaryGlowRings[i].visible = true;
      }
    }
    if (physics && this.armillaryColliders) {
      for (let i = 0; i < this.armillaryColliders.length; i++) {
        const c = this.armillaryColliders[i];
        if (!c.active) {
          c.active = true;
          physics.moveBox(c, c.cx, c.cy, c.cz);
        }
      }
    }
  }

  setQuality(level = 'high') {
    this._quality = level;
    const isLow = level === 'low';
    const isMed = level === 'medium';

    if (this.skyLight) {
      this.skyLight.castShadow = !isLow;
      const targetSize = isMed ? 1024 : 2048;
      if (!isLow && this.skyLight.shadow.mapSize.x !== targetSize) {
        this.skyLight.shadow.mapSize.set(targetSize, targetSize);
        if (this.skyLight.shadow.map) {
          this.skyLight.shadow.map.dispose();
          this.skyLight.shadow.map = null;
        }
      }
    }

    for (let i = 0; i < this.godRayMeshes.length; i++) {
      this.godRayMeshes[i].visible = !isLow;
    }
    for (let i = 0; i < this.floorLightPools.length; i++) {
      this.floorLightPools[i].visible = !isLow;
    }
    if (this.floatingBooksCoverMesh) this.floatingBooksCoverMesh.visible = !isLow;
    if (this.floatingBooksPageMesh) this.floatingBooksPageMesh.visible = !isLow;
    if (this.arcaneMotes) this.arcaneMotes.visible = level === 'high';
  }

  _updateMovingPlatforms(elapsed, physics, fighters) {
    if (!this.movingPlatforms || this.movingPlatforms.length === 0) return;

    for (let i = 0; i < this.movingPlatforms.length; i++) {
      const mp = this.movingPlatforms[i];
      let nx, ny, nz;
      if (mp.kind === 'elevator') {
        nx = mp.baseX;
        ny = mp.baseY + Math.sin(elapsed * mp.speed + mp.phase) * mp.ampY;
        nz = mp.baseZ;
      } else {
        const ang = mp.phase + elapsed * mp.speed;
        nx = Math.cos(ang) * mp.radius;
        ny = mp.baseY + Math.sin(elapsed * 0.9 + mp.phase) * mp.ampY;
        nz = Math.sin(ang) * mp.radius;
      }

      const dx = nx - mp.prevPos.x;
      const dy = ny - mp.prevPos.y;
      const dz = nz - mp.prevPos.z;

      // 上に乗っているファイターへ床の移動量を追従加算（滑り落ち防止）
      if (fighters && fighters.length > 0 && (Math.abs(dx) > 1e-5 || Math.abs(dy) > 1e-5 || Math.abs(dz) > 1e-5)) {
        const c = mp.collider;
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f.hp <= 0) continue;
          if (
            f.position.x >= c.minX - 0.45 &&
            f.position.x <= c.maxX + 0.45 &&
            f.position.z >= c.minZ - 0.45 &&
            f.position.z <= c.maxZ + 0.45 &&
            Math.abs(f.position.y - c.maxY) <= 0.45 &&
            f.velocity.y <= 1.5
          ) {
            f.position.x += dx;
            f.position.y += dy;
            f.position.z += dz;
          }
        }
      }

      mp.mesh.position.set(nx, ny, nz);
      if (physics && physics.moveBox) {
        physics.moveBox(mp.collider, nx, ny, nz);
      }
      mp.prevPos.set(nx, ny, nz);
    }
  }

  /**
   * 吊り鎖ブロックが切断されたか判定（全壊、1段の断面が半分以下、または全体残存率65%以下で即切断！）
   */
  _isArmillaryChainSevered(block) {
    if (!block) return false;
    if (block.destroyed) return true;
    if (!block.expanded || !block.cells || !block.gridDims) return false;

    const { nx, ny, nz } = block.gridDims;
    const total = nx * ny * nz;
    const layerFull = nx * nz;
    let totalAlive = 0;

    for (let iy = 0; iy < ny; iy++) {
      let layerAlive = 0;
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          if (block.cells[(iy * nz + iz) * nx + ix].alive) {
            layerAlive += 1;
            totalAlive += 1;
          }
        }
      }
      // どこか1段でも断面が半分以下に削られたら鎖が耐えきれず即破断！
      if (layerAlive <= Math.floor(layerFull * 0.5)) {
        return true;
      }
    }
    return totalAlive <= Math.floor(total * 0.65);
  }

  _updateArmillaryDestruction(dt, elapsed, physics, fighters, vfx, sound) {
    if (!this.armillaryGroup) return;

    if (this.armillaryState === 'hanging') {
      // 提案A：発光鎖リングの脈動＆回転演出
      if (this.armillaryGlowRings && this.armillaryGlowRings.length > 0) {
        const pulse = 0.92 + 0.12 * Math.sin(elapsed * 4.5);
        for (let i = 0; i < this.armillaryGlowRings.length; i++) {
          const rm = this.armillaryGlowRings[i];
          rm.rotation.y = elapsed * (i % 2 === 0 ? 1.4 : -1.4);
          rm.scale.setScalar(pulse);
        }
      }

      // 吊り鎖ブロック（上下2本）のいずれかが切断（1段全壊 or 残存65%以下）された瞬間に即落下！
      let severed = false;
      for (let i = 0; i < this.armillaryAnchorBlocks.length; i++) {
        if (this._isArmillaryChainSevered(this.armillaryAnchorBlocks[i])) {
          severed = true;
          break;
        }
      }

      if (severed) {
        this.armillaryState = 'falling';
        this.armillaryVelY = -3.5;
        this.armillaryHitFighters.clear();

        // 残存している吊り鎖ブロック＆発光リングもすべてブチッと消去＆粉砕
        for (let i = 0; i < this.armillaryAnchorBlocks.length; i++) {
          const ab = this.armillaryAnchorBlocks[i];
          if (!ab || ab.destroyed) continue;
          ab.destroyed = true;
          ab.hp = 0;
          ab.mesh.visible = false;
          if (ab.collider) ab.collider.active = false;
          if (ab.cellColliders && physics) {
            for (let k = 0; k < ab.cellColliders.length; k++) physics.removeBox(ab.cellColliders[k]);
            ab.cellColliders.length = 0;
          }
        }
        if (this.armillaryGlowRings) {
          for (let i = 0; i < this.armillaryGlowRings.length; i++) {
            this.armillaryGlowRings[i].visible = false;
          }
        }

        // 天球儀の物理足場コライダーを即解除
        if (physics && this.armillaryColliders) {
          for (let i = 0; i < this.armillaryColliders.length; i++) {
            const c = this.armillaryColliders[i];
            c.active = false;
            physics._removeFromGrid(c);
          }
        }
        if (sound && sound.playWallShatter) sound.playWallShatter();
        if (vfx) {
          const snapPos = new THREE.Vector3(0, this.armillaryBaseY + 12, 0);
          vfx.spawnShockRing(snapPos, new THREE.Vector3(0, 1, 0), GOLD_HI, 0.8, 8.5, 0.42);
          vfx.spawnShockRing(snapPos, new THREE.Vector3(0, 1, 0), 0xf472b6, 0.6, 6.8, 0.36);
          vfx.spawnSparks(snapPos, GOLD_HI, 28, 15, 0.16, 12);
          vfx.spawnSparks(snapPos, 0xf472b6, 18, 12, 0.14, 10);
        }
      }
    } else if (this.armillaryState === 'falling') {
      this.armillaryVelY -= 32.0 * dt;
      this.armillaryGroup.position.y += this.armillaryVelY * dt;
      this.armillaryGroup.rotation.x += dt * 0.9;
      this.armillaryGroup.rotation.z += dt * 0.65;

      // 落下中の直撃ダメージ判定
      const curY = this.armillaryGroup.position.y;
      if (fighters && fighters.length > 0) {
        for (let i = 0; i < fighters.length; i++) {
          const f = fighters[i];
          if (!f || f.hp <= 0 || this.armillaryHitFighters.has(f.id)) continue;
          const distH = Math.hypot(f.position.x, f.position.z);
          if (distH < 9.5 && Math.abs(f.position.y - curY) < 6.0) {
            this.armillaryHitFighters.add(f.id);
            const push = new THREE.Vector3(f.position.x, 0, f.position.z);
            if (push.lengthSq() < 0.01) push.set(1, 0, 0);
            push.normalize().multiplyScalar(18.0);
            push.y = 9.0;
            f.receiveMagicDamage(null, 32, push, f.getCenterPosition(), vfx, sound, {}, true, { isEnvironmental: true });
          }
        }
      }

      // 床（Y=0）激突 → バラバラ粉砕！
      if (curY <= 3.6) {
        this.armillaryState = 'shattered';
        this.armillaryGroup.visible = false;
        const impactPos = new THREE.Vector3(0, 0.4, 0);
        if (sound && sound.playHeavyImpact) sound.playHeavyImpact(1.0);
        if (sound && sound.playWallShatter) sound.playWallShatter();
        if (vfx) {
          const up = new THREE.Vector3(0, 1, 0);
          vfx.spawnShockRing(impactPos, up, GOLD_HI, 1.2, 22.0, 0.55);
          vfx.spawnShockRing(impactPos, up, 0xf472b6, 0.9, 18.0, 0.48);
          vfx.spawnShockRing(impactPos, up, 0xc084fc, 0.7, 15.0, 0.42);
          vfx.spawnSparks(impactPos, GOLD_HI, 40, 24, 0.20, 14);
          vfx.spawnSparks(impactPos, 0xf472b6, 32, 20, 0.18, 12);
          vfx.spawnPersistentDebris(new THREE.Vector3(0, 2.2, 0), new THREE.Vector3(14, 3.5, 14), GOLD_MID, up, 36);
          if (vfx.spawnWallChunks) {
            vfx.spawnWallChunks(
              new THREE.Vector3(0, 2.6, 0),
              new THREE.Vector3(10.0, 3.0, 10.0),
              up,
              8,
              { debrisColor: GOLD_MID, hp: 45, canSplitFurther: false, seed: 777 },
              physics
            );
          }
        }
      }
    }

    if (this.armillaryGroup.visible) {
      for (let i = 0; i < this.armillaryRings.length; i++) {
        const r = this.armillaryRings[i];
        const mul = this.armillaryState === 'falling' ? 3.5 : 1.0;
        r.group.rotation.y += dt * r.speedY * mul;
        r.group.rotation.x += dt * r.speedX * mul;
      }
      if (this.armillaryCore) {
        this.armillaryCore.rotation.y = elapsed * 0.9;
        this.armillaryCore.rotation.x = Math.sin(elapsed * 0.7) * 0.4;
        const pulse = 0.92 + 0.14 * Math.sin(elapsed * 3.4);
        this.armillaryCore.scale.setScalar(pulse);
      }
    }
  }

  update(dt, elapsed, physics = null, fighters = [], vfx = null, sound = null) {
    super.update(dt, elapsed, physics, fighters, vfx, sound);

    // 奈落なし大書庫フェイルセーフ：オンラインラグ等で万一床下(Y<-1.2)や正六角形6面の外へ抜けた場合のみ壁際へ復帰
    // （円半径ではなく正六角形6辺の法線距離で判定し、六角形の角 r=44.86m 付近での誤ワープを防止）
    if (fighters && fighters.length > 0) {
      const maxSafeOutDist = 40.5;
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f || f.hp <= 0) continue;
        if (f.position.y < -1.2) {
          f.position.y = 0.25;
          if (f.velocity && f.velocity.y < 0) f.velocity.y = 0;
        }
        for (let fIdx = 0; fIdx < 6; fIdx++) {
          const yaw = (fIdx * Math.PI) / 3;
          const nx = Math.sin(yaw);
          const nz = Math.cos(yaw);
          const outDist = f.position.x * nx + f.position.z * nz;
          if (outDist > maxSafeOutDist) {
            const pushBack = outDist - 37.8;
            f.position.x -= nx * pushBack;
            f.position.z -= nz * pushBack;
            if (f.position.y < 0.2) f.position.y = 0.25;
          }
        }
      }
    }

    // ギミック①：動く空中浮遊床（乗っているファイター追従付き）＆中央の動く浮遊魔導壁
    this._updateMovingPlatforms(elapsed, physics, fighters);
    this._updateMovingWalls(elapsed, physics, fighters);

    // ギミック②：黄金天球儀の回転・吊り鎖破壊監視・落下＆床激突粉砕
    this._updateArmillaryDestruction(dt, elapsed, physics, fighters, vfx, sound);

    if (this.centerMagicCircleMat) {
      this.centerMagicCircleMat.opacity = 0.66 + 0.16 * Math.sin(elapsed * 2.1);
    }
    if (this._quality !== 'low') {
      for (let i = 0; i < this.godRayMaterials.length; i++) {
        this.godRayMaterials[i].uniforms.uTime.value = elapsed;
      }
      this._updateFloatingSpellbooks(elapsed);
    }
    if (this.arcaneMotes && this.arcaneMotes.visible) {
      this.arcaneMotes.rotation.y = elapsed * 0.022;
      this.arcaneMotes.position.y = Math.sin(elapsed * 0.45) * 0.85;
    }
  }
}
