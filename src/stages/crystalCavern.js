import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { StageBase } from './StageBase.js';
import { VoxelBatch, hash3, fbm2, valueNoise3, shadeHex, getMicroStoneNormalMap } from './VoxelSculptor.js';

// 自然洞窟×古代遺跡の落ち着いた多色パレット（低彩度リアル寒色トーン）
const CAVERN_ROCK_PALETTE = [0x22303c, 0x2a3947, 0x1b2630, 0x334454, 0x263440, 0x3c4f60, 0x1f2b36];
const WET_ROCK_PALETTE    = [0x111b25, 0x172430, 0x0d151e, 0x1d2d3b];
const CAVERN_MOSS_PALETTE = [0x1d3b2c, 0x264b38, 0x162e22, 0x315e45, 0x224536, 0x3c6f51];
const RUIN_STONE_PALETTE  = [0x45535d, 0x51606b, 0x3a464f, 0x5d6d79, 0x4a5963];
const CANOPY_PALETTE      = [0x1c3a2a, 0x264d36, 0x316244, 0x3e7852];

function pick(palette, seedVal) {
  const idx = Math.abs(Math.floor(seedVal * palette.length * 17.3)) % palette.length;
  return palette[idx];
}

/**
 * ステージ「天窓の蒼晶洞（てんまどのそうしょうどう）」v48
 * - ガラスのように透き通る地下湖（ブルーム白飛びゼロ）＋提案A：水底コースティクス光の網目オーバーレイ
 * - 輪郭フェード付き極薄螺旋の透明上昇気流（高度62m到達）＆白飛びしない宝石質感クリスタル
 * - 外周岩壁の見た目と不壊コライダーを同一計算で完全一致（壁貫通ゼロ・空漏れゼロ・天窓バリア付き）
 * - 中央上空で上下に斜め立体交差する大傾斜アーチ橋×2＋高空交差スカイ橋×2＋破壊可能水平連絡橋群
 * - 自然の岩塊・石筍・苔・蔦が石橋や古代石門へ物理的に食い込み融合した一体造形
 * - 上層天空遺跡回廊＆提案B：撃ち落とすと砕け散る破壊可能な天空石梁（6本・直撃30ダメ）
 */
export class CrystalCavernStage extends StageBase {
  constructor() {
    super(
      'crystal_cavern',
      '天窓の蒼晶洞（透明湖・立体交差橋・天空遺跡＆天井粉砕）',
      '透き通る地下湖と丸い青空天窓、中央上空で斜めに交差する大石橋、自然融合の古代遺跡、上空の天空回廊と砕け散る鍾乳石＆石梁を備えた大洞窟。'
    );
    this.maxBound = 88.0;
    this.skyLight = null;
    this.godRayMaterials = [];
    this.godRayMeshes = [];
    this.waterfallMesh = null;
    this.waterfallParticles = [];
    this.sparkleMesh = null;
    this.sparkleParticles = [];
    this.updraftZones = [];
    this.updraftMeshes = [];
    this.updraftMaterials = [];
    this.updraftMoteMesh = null;
    this.updraftMotes = [];
    this.waterMat = null;
    this.causticsMat = null;
    this.causticsMesh = null;
    this.cloudMesh = null;
    this.cloudBlocks = [];
    this._animDummy = new THREE.Object3D();
    this._splashTimers = new Map();
    this._updraftSoundTimers = new Map();
    this._quality = 'high';
  }

  build(scene, physics, texFactory) {
    this.group = new THREE.Group();
    this.destructibles = [];
    this.destructibleMap.clear();
    this.animatedLights = [];
    this.animatedMeshes = [];
    this.godRayMaterials = [];
    this.godRayMeshes = [];
    this.waterfallParticles = [];
    this.sparkleParticles = [];
    this.updraftZones = [];
    this.updraftMeshes = [];
    this.updraftMaterials = [];
    this.updraftMotes = [];
    this.cloudBlocks = [];
    this._splashTimers.clear();
    this._updraftSoundTimers.clear();

    // 天窓から抜ける澄んだ青空＆洞窟の奥行きを保つ深紺寒色フォグ
    scene.background = new THREE.Color(0x6ecaf5);
    scene.fog = new THREE.FogExp2(0x0f2134, 0.00225);

    this._buildAtmosphereAndLighting();

    const rockBatch = new VoxelBatch();
    const ruinBatch = new VoxelBatch();
    const vineBatch = new VoxelBatch();
    const cyanCrystalBatch = new VoxelBatch();
    const violetCrystalBatch = new VoxelBatch();
    const bgBatch = new VoxelBatch();

    // 1. 継ぎ目ゼロの裏打ちドーム外殻＋外周岩壁の見た目＆当たり判定完全一致ビルド＋天井＆天窓バリア
    this._buildMatchedCavernWallsAndCeiling(physics, rockBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch, bgBatch);

    // 2. 水深約2mの透き通った地下湖底＆自然と遺跡が融合した中央聖域島＆湖面岩礁群
    this._buildLakeBedAndCentralSanctuary(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch);

    // 3. 4方向スポーン自然岩崖（滑らかスロープ石段付き）＆自然の岩スロープ坂道（遺跡石畳が一部埋没融合）
    this._buildSpawnCliffsAndNaturalRamps(physics, rockBatch, ruinBatch, cyanCrystalBatch);

    // 4. 4隅の有機的自然岩山（貫通洞窟トンネル4箇所）＋最下層外周の裏道回廊・石筍林・古代石門（自然と融合）
    this._buildOrganicMountainsTunnelsAndGates(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch);

    // 5. 中央上空で上下に斜め立体交差する大傾斜アーチ橋×2＋破壊可能水平連結橋群＋空中浮遊足場
    this._buildCrossingDiagonalAndHorizontalBridges(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch);

    // 6. 上層空間（y=44〜66m）：天空遺跡テラス×4＋高空交差スカイ橋×2＋天空古代石環アーチ＋提案B破壊可能天空石梁×6
    this._buildUpperSkyRuinsAndBeams(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch);

    // 7. 巨大吊り下げ鍾乳石（16本）＆破壊可能天井岩盤（10塊）→ 直撃30ダメ＆着地粉砕＋大水柱！
    this._buildDroppableStalactitesAndCeiling(physics);

    // 8. 滝源流の岩壁吐水口（6箇所）＆水底に馴染む苔石輪の独立上昇気流噴気孔（4箇所・到達62m）
    const waterfallSources = this._buildWaterfallSpoutsAndUpdraftPads(physics, rockBatch, ruinBatch, cyanCrystalBatch);

    // 9. 静的バッチを一括 InstancedMesh 化（石目法線マップ付き・クリスタルは白飛びしない宝石質感！）
    const rockMesh = rockBatch.buildMesh({
      castShadow: true,
      receiveShadow: true,
      roughness: 0.86,
      metalness: 0.05,
      useNormalMap: true,
    });
    if (rockMesh) this.group.add(rockMesh);

    const ruinMesh = ruinBatch.buildMesh({
      castShadow: true,
      receiveShadow: true,
      roughness: 0.78,
      metalness: 0.08,
      useNormalMap: true,
    });
    if (ruinMesh) this.group.add(ruinMesh);

    const vineMesh = vineBatch.buildMesh({
      castShadow: false,
      receiveShadow: false,
      roughness: 0.90,
      metalness: 0.0,
      useNormalMap: false,
    });
    if (vineMesh) this.group.add(vineMesh);

    // 高透明・2層結晶（透明ガラス外殻＋内部の淡い結晶芯）＋提案B：角度依存フレネルリム光（白飛びゼロ）
    const cyanMesh = this._buildGemCrystalMesh(cyanCrystalBatch, 0x0ea5e9, 0.42, 0x8be9fd);
    if (cyanMesh) this.group.add(cyanMesh);

    const violetMesh = this._buildGemCrystalMesh(violetCrystalBatch, 0x9333ea, 0.38, 0xd8b4fe);
    if (violetMesh) this.group.add(violetMesh);

    const bgMesh = bgBatch.buildMesh({
      castShadow: false,
      receiveShadow: false,
      roughness: 0.92,
      metalness: 0.03,
      useNormalMap: false,
    });
    if (bgMesh) this.group.add(bgMesh);

    // 10. 動的ビジュアル（提案A水底コースティクス・ガラス透明湖面・6大滝・輪郭フェード透明上昇気流・天窓雲・ゴッドレイ・光粒）
    this._buildLakeBedCausticsOverlay();
    this._buildTransparentCrystalWaterSurface();
    this._buildColossalWaterfalls(waterfallSources);
    this._buildDelicateUpdraftVisuals();
    this._buildSkylightClouds();
    this._buildSkylightGodRays();
    this._buildSparkleMotes();

    // 11. 4方向対称スポーン（中央の斜め交差大石橋・透明湖・天空回廊・丸い青空天窓を一望）
    this.spawns = [
      { position: new THREE.Vector3(0, 5.8,  41.5), yaw: 0 },
      { position: new THREE.Vector3(0, 5.8, -41.5), yaw: Math.PI },
      { position: new THREE.Vector3(-41.5, 5.8, 0), yaw: -Math.PI * 0.5 },
      { position: new THREE.Vector3( 41.5, 5.8, 0), yaw:  Math.PI * 0.5 },
    ];

    this.recoveryPoints = [
      new THREE.Vector3(0, 3.0, 0),
      new THREE.Vector3(0, 6.0,  41.5),
      new THREE.Vector3(0, 6.0, -41.5),
      new THREE.Vector3(-41.5, 6.0, 0),
      new THREE.Vector3( 41.5, 6.0, 0),
      new THREE.Vector3(0, 19.2, 0),
      new THREE.Vector3(0, 29.8, 0),
    ];

    this.aiWaypoints = [
      new THREE.Vector3(0, 3.0, 0),
      new THREE.Vector3( 24.0, 0.5,   0.0),
      new THREE.Vector3(-24.0, 0.5,   0.0),
      new THREE.Vector3(  0.0, 0.5,  24.0),
      new THREE.Vector3(  0.0, 0.5, -24.0),
      new THREE.Vector3(  0.0, 19.2,  0.0),
      new THREE.Vector3(  0.0, 29.8,  0.0),
      new THREE.Vector3(-22.0, 14.5,  22.0),
      new THREE.Vector3( 22.0, 23.5, -22.0),
      new THREE.Vector3(-22.0, 22.5, -22.0),
      new THREE.Vector3( 22.0, 36.5,  22.0),
      new THREE.Vector3( 46.0, 14.6,  46.0),
      new THREE.Vector3(-46.0, 14.6, -46.0),
      new THREE.Vector3( 52.0, 28.6, -52.0),
      new THREE.Vector3(-52.0, 44.6,  20.0),
      new THREE.Vector3(  0.0, 48.8,  0.0),
      new THREE.Vector3(  0.0, 58.8,  0.0),
    ];

    scene.add(this.group);
    this.setQuality(this._quality);
    return this.group;
  }

  _buildAtmosphereAndLighting() {
    const hemi = new THREE.HemisphereLight(0xb2e2fa, 0x0d2133, 0.94);
    this.group.add(hemi);

    const skyLight = new THREE.DirectionalLight(0xf0faff, 2.65);
    skyLight.position.set(24, 138, -22);
    skyLight.castShadow = true;
    skyLight.shadow.mapSize.set(2048, 2048);
    skyLight.shadow.camera.near = 14;
    skyLight.shadow.camera.far = 280;
    const d = 96;
    skyLight.shadow.camera.left = -d;
    skyLight.shadow.camera.right = d;
    skyLight.shadow.camera.top = d;
    skyLight.shadow.camera.bottom = -d;
    skyLight.shadow.bias = -0.0006;
    this.skyLight = skyLight;
    this.group.add(skyLight);

    const aquaRim = new THREE.DirectionalLight(0x38bdf8, 0.88);
    aquaRim.position.set(-88, 42, 60);
    this.group.add(aquaRim);

    const violetRim = new THREE.DirectionalLight(0xc084fc, 0.56);
    violetRim.position.set(88, 36, -56);
    this.group.add(violetRim);
  }

  /**
   * 1. 継ぎ目ゼロの裏打ちドーム外殻 ＋ 見た目と当たり判定が完全一致する外周洞窟壁（貫通ゼロ！）＋ 天井＆天窓バリア
   */
  _buildMatchedCavernWallsAndCeiling(physics, rockBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch, bgBatch) {
    // 1-A. 丸い天窓（半径 32m）のみ開口した継ぎ目ゼロの暗黒岩盤ドーム裏打ちシェル（空漏れ100%封鎖）
    const profile = [
      new THREE.Vector2(98.0, -4.0),
      new THREE.Vector2(97.0, 20.0),
      new THREE.Vector2(92.0, 44.0),
      new THREE.Vector2(80.0, 64.0),
      new THREE.Vector2(62.0, 79.0),
      new THREE.Vector2(43.0, 88.0),
      new THREE.Vector2(32.5, 91.5),
      new THREE.Vector2(32.5, 99.0),
    ];
    const shellGeo = new THREE.LatheGeometry(profile, 32);
    const posAttr = shellGeo.attributes.position;
    const cols = new Float32Array(posAttr.count * 3);
    const tmpC = new THREE.Color();
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const n = valueNoise3(x * 0.05, y * 0.05, z * 0.05);
      const yFrac = THREE.MathUtils.clamp(y / 94.0, 0, 1);
      tmpC.setHex(y < 4 ? 0x0c1620 : (yFrac > 0.72 ? 0x24384a : 0x15222f));
      tmpC.multiplyScalar(0.76 + n * 0.34);
      cols[i * 3] = tmpC.r;
      cols[i * 3 + 1] = tmpC.g;
      cols[i * 3 + 2] = tmpC.b;
    }
    shellGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.BackSide,
      normalMap: getMicroStoneNormalMap(),
      normalScale: new THREE.Vector2(0.75, 0.75),
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    shellMesh.receiveShadow = false;
    this.group.add(shellMesh);

    // 1-B. 4高度帯の外周自然岩壁：各セクターの「最内周半径 rInner」を見た目とコライダーで完全共有！
    //      → 岩の中へ貫通したり、何もない空中で引っかかったりするズレを構造的に根絶
    const wallBands = [
      { y0: -2.0, y1: 22.0, rBase: 86.0, segs: 24, rows: 4, wet: true },
      { y0: 22.0, y1: 46.0, rBase: 82.0, segs: 24, rows: 4, wet: false },
      { y0: 46.0, y1: 68.0, rBase: 71.0, segs: 24, rows: 3, wet: false },
      { y0: 68.0, y1: 86.0, rBase: 55.0, segs: 24, rows: 2, wet: false },
    ];

    wallBands.forEach((bd, bi) => {
      const bandH = bd.y1 - bd.y0;
      const ch = bandH / bd.rows;
      const colThick = 14.0; // 外側へ十分に厚くして高速ダッシュ・飛行でも絶対貫通させない

      for (let ic = 0; ic < bd.segs; ic++) {
        const ang = (ic / bd.segs) * Math.PI * 2;
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        const tx = cosA;
        const tz = -sinA;

        // セクター固有の有機的な洞窟うねり半径（コライダーと見た目の基準面！）
        const wave = Math.sin(ang * 5.0 + bi * 0.9) * 2.6 + Math.cos(ang * 3.0 - bi * 0.5) * 1.8;
        const rInner = bd.rBase - wave;
        const segW = 2 * rInner * Math.tan(Math.PI / bd.segs) + 3.2;

        // ① 物理コライダー：内側面がちょうど rInner になるよう中心を rInner + colThick/2 に配置（壁走り不可）
        const rColCenter = rInner + colThick * 0.5;
        this.addPhysicsOnlyOrientedBox(
          physics,
          sinA * rColCenter,
          (bd.y0 + bd.y1) * 0.5,
          cosA * rColCenter,
          segW + 2.4,
          bandH + 1.2,
          colThick,
          ang,
          false,
          `cavern_matched_wall_${bi}_${ic}`
        );

        // ② 見た目岩壁：横2×縦rows のゴツゴツ岩塊を、内面が rInner ± 0.45m に揃うよう配置！
        const subCols = 2;
        const cw = segW / subCols;
        for (let sc = 0; sc < subCols; sc++) {
          const lat = -segW * 0.5 + (sc + 0.5) * cw;
          for (let ir = 0; ir < bd.rows; ir++) {
            const py = bd.y0 + (ir + 0.5) * ch;
            const wx = sinA * rInner + tx * lat;
            const wz = cosA * rInner + tz * lat;
            const n3 = valueNoise3(wx * 0.06, py * 0.08, wz * 0.06);
            // 内面を必ずコライダー面(rInner)より外側へ配置し、カメラや身体の岩壁貫通を完全ゼロ化！（壁走り不可は維持）
            const depthBlock = 9.0 + n3 * 5.0;
            const innerFaceR = rInner + 0.12 + n3 * 1.15; // rInner + 0.12 .. rInner + 1.27
            const rCenterVis = innerFaceR + depthBlock * 0.5;
            const bx = sinA * rCenterVis + tx * lat;
            const bz = cosA * rCenterVis + tz * lat;

            const isWet = bd.wet && py < 3.4;
            const yNorm = THREE.MathUtils.clamp(py / 88.0, 0, 1);
            const ao = THREE.MathUtils.clamp(0.42 + yNorm * 0.36 + n3 * 0.24, 0.36, 1.02);
            const isMoss = !isWet && bi <= 1 && ir === bd.rows - 1 && n3 > 0.52;
            const col = isWet
              ? pick(WET_ROCK_PALETTE, n3)
              : (isMoss ? pick(CAVERN_MOSS_PALETTE, n3) : pick(CAVERN_ROCK_PALETTE, n3));

            rockBatch.addOriented(
              bx, py, bz,
              cw * (1.08 + n3 * 0.14),
              ch * (1.10 + n3 * 0.18),
              depthBlock,
              col, ao, 0, ang, 0
            );
          }
        }

        // 外壁の宝石クリスタル鉱脈＆垂れ蔦
        if (bi === 0 && ic % 2 === 0) {
          const isEast = sinA > 0;
          this._addCrystalCluster(
            isEast ? violetCrystalBatch : cyanCrystalBatch,
            sinA * (rInner - 0.4), 7.5 + (ic % 4) * 8.5, cosA * (rInner - 0.4),
            3.0 + (ic % 2) * 1.0,
            isEast ? (ic % 4 === 0 ? 0xa855f7 : 0xc026d3) : (ic % 4 === 0 ? 0x0284c7 : 0x0ea5e9),
            1000 + ic * 29
          );
        }
        if (bi === 2 && ic % 2 === 1) {
          this._addHangingVines(vineBatch, sinA * (rInner - 0.8), 62.0 + (ic % 3) * 5.0, cosA * (rInner - 0.8), 16.0, 3, 1200 + ic * 17);
        }
      }
    });

    // 1-C. 丸い青空天窓（半径 32m）の縁を飾るゴツゴツ岩縁・緑の樹冠・垂れ蔦カーテン
    const rimSegs = 28;
    const rimR = 35.5;
    for (let i = 0; i < rimSegs; i++) {
      const ang = (i / rimSegs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const n = hash3(i, 2, 4.7);
      const n2 = hash3(i + 17, 2, 8.3);
      const jy = (n - 0.5) * 3.6;
      const rCur = rimR + (n2 - 0.5) * 2.8;

      this.addPhysicsOnlyOrientedBox(physics, sinA * rCur, 88.5 + jy, cosA * rCur, 10.4, 8.0, 11.5, ang, true, `cavern_skylight_rim_${i}`);
      rockBatch.addOriented(sinA * rCur, 88.5 + jy, cosA * rCur, 10.4, 8.0, 11.5, pick(CAVERN_ROCK_PALETTE, n), 0.78 + n * 0.18, 0, ang, 0);
      rockBatch.addOriented(sinA * (rCur - 3.8), 91.0 + jy, cosA * (rCur - 3.8), 9.0, 2.6, 6.0, pick(CAVERN_MOSS_PALETTE, n2), 0.98, 0, ang, 0);

      if (i % 2 === 0) {
        const tx = sinA * (rCur + 3.0);
        const tz = cosA * (rCur + 3.0);
        const th = 9.5 + n * 8.0;
        bgBatch.add(tx, 95.0 + th * 0.4, tz, 11.2, th, 11.2, pick(CANOPY_PALETTE, n), 1.06);
        bgBatch.add(tx * 0.90, 97.0 + th * 0.65, tz * 0.90, 8.6, th * 0.72, 8.6, 0x4b8f62, 1.14);
      }
      this._addHangingVines(vineBatch, sinA * (rCur - 4.0), 86.5 + jy, cosA * (rCur - 4.0), 14.0 + n * 10.0, 3, 1500 + i * 19);
    }

    // 1-D. ドーム天井リング＆天窓開口部を完全に封鎖する不壊透明天井バリア（y = 88m：外へ出られない！）
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      this.addPhysicsOnlyOrientedBox(
        physics, Math.sin(ang) * 56.0, 81.0, Math.cos(ang) * 56.0,
        28.0, 8.0, 34.0, ang, false, `cavern_dome_ceil_${i}`
      );
    }
    this.addPhysicsOnlyBox(physics, 0, 90.0, 0, 196.0, 5.0, 196.0, false, 'cavern_skylight_ceiling_barrier');
  }

  /**
   * 滑らかな自然岩スロープ坂道（引っかかりゼロ＋一部に古代石畳が埋没融合）
   */
  _addNaturalRockRamp(physics, rockBatch, ruinBatch, x0, y0, z0, x1, y1, z1, width, style = 'rock', seed = 1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const rise = y1 - y0;
    if (len < 0.5) return;

    const yaw = Math.atan2(-dz, dx);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    this.addPhysicsOnlyRamp(physics, cx, y0, cz, len + 1.0, rise, width, yaw, 1, 1.55);

    // 坂道・石段の真下に描かれる岩柱・土台壁すべてへ傾斜沿いの不壊 OBB コライダー（壁走り可能）を隙間なく配置！
    // 各区間の最低上面高さ(minTopY - 0.25)を上限にすることで、歩行時の引っかかりゼロ＆横・下からの貫通ゼロを両立
    const baseSegs = Math.max(3, Math.round(len / 4.4));
    const baseStepLen = len / baseSegs;
    const rampWallGroupId = `cavern_ramp_base_${seed}`;
    for (let bi = 0; bi < baseSegs; bi++) {
      const t0 = bi / baseSegs;
      const t1 = (bi + 1) / baseSegs;
      const tm = (t0 + t1) * 0.5;
      const bx = THREE.MathUtils.lerp(x0, x1, tm);
      const bz = THREE.MathUtils.lerp(z0, z1, tm);
      const minTopY = Math.min(y0 + t0 * rise, y0 + t1 * rise);
      const colTop = minTopY - 0.25;
      const colBot = -1.8;
      const colH = colTop - colBot;
      if (colH >= 0.85) {
        this.addPhysicsOnlyOrientedBox(
          physics,
          bx,
          colBot + colH * 0.5,
          bz,
          baseStepLen + 0.35,
          colH,
          width * 0.98,
          yaw,
          true,
          rampWallGroupId
        );
      }
    }

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const segs = Math.max(8, Math.round(len / 1.45));
    const stepLen = len / segs;

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const px = THREE.MathUtils.lerp(x0, x1, t);
      const pz = THREE.MathUtils.lerp(z0, z1, t);
      const topY = y0 + t * rise;
      const n = hash3(i * 3.1, seed, 5.7);

      if (style === 'stairs') {
        const cols = Math.max(4, Math.round(width / 1.6));
        const cw = width / cols;
        for (let c = 0; c < cols; c++) {
          const lat = -width * 0.5 + (c + 0.5) * cw;
          const sx = px + sinY * lat;
          const sz = pz + cosY * lat;
          const cn = hash3(i * 5 + c, seed, 2.3);
          const colH = Math.max(0.9, topY + 1.8);
          // 自然岩と古代石段が半々に混ざり合う遺跡融合デザイン
          const isRock = (c === 0 || c === cols - 1) && cn > 0.45;
          const target = isRock ? rockBatch : ruinBatch;
          target.addOriented(
            sx, topY - colH * 0.5, sz,
            stepLen * 1.14, colH, cw * 0.96,
            topY < 2.2 ? pick(WET_ROCK_PALETTE, cn) : (isRock ? pick(CAVERN_ROCK_PALETTE, cn) : pick(RUIN_STONE_PALETTE, cn)),
            0.78 + cn * 0.20, 0, yaw, 0
          );
          if (c === 0 || c === cols - 1 || cn > 0.72) {
            rockBatch.addOriented(sx, topY + 0.04, sz, stepLen * 0.75, 0.16, cw * 0.65, pick(CAVERN_MOSS_PALETTE, cn), 0.94, 0, yaw, 0);
          }
        }
      } else {
        const lanes = Math.max(3, Math.round(width / 1.8));
        const lw = width / lanes;
        for (let l = 0; l < lanes; l++) {
          const lat = -width * 0.5 + (l + 0.5) * lw;
          const sx = px + sinY * lat;
          const sz = pz + cosY * lat;
          const ln = hash3(i * 7 + l * 3, seed, 9.1);
          const isEdge = l === 0 || l === lanes - 1;
          const slabH = 1.6 + ln * 1.3 + (isEdge ? 0.6 : 0);
          const isWet = topY < 2.6;
          // 坂道の中央レーンに風化した古代敷石が部分的に埋没して覗く（自然×構造物の融合）
          const isBuriedRuin = !isWet && !isEdge && ln > 0.58;
          const isMoss = !isWet && !isBuriedRuin && (isEdge ? ln > 0.28 : ln > 0.50);
          const target = isBuriedRuin ? ruinBatch : rockBatch;
          target.addOriented(
            sx, topY - slabH * 0.5 + (isEdge ? (ln - 0.5) * 0.16 : 0), sz,
            stepLen * 1.24, slabH, lw * 1.06,
            isWet
              ? pick(WET_ROCK_PALETTE, ln)
              : (isBuriedRuin ? pick(RUIN_STONE_PALETTE, ln) : (isMoss ? pick(CAVERN_MOSS_PALETTE, ln) : pick(CAVERN_ROCK_PALETTE, ln))),
            0.72 + ln * 0.24, 0, yaw, 0
          );
        }
        if (i % 2 === 0 && topY > 2.2) {
          const legH = topY + 1.8;
          rockBatch.addOriented(
            px, topY - legH * 0.5 - 0.8, pz,
            stepLen * 2.05, legH, width * (0.78 + n * 0.14),
            pick(CAVERN_ROCK_PALETTE, n), 0.56 + n * 0.18, 0, yaw, 0
          );
        }
      }
    }
  }

  /**
   * 破壊可能な斜め・上下傾斜大アーチ橋ビルダー（v48：幅10.6m級・スパン分割・橋脚連動崩落対応）
   * - 歩行時は滑らかなスロープ判定（引っかかりゼロ）のまま、攻撃でキューブ塊ごとに穿孔＆崩壊進行で丸ごと落下！
   * - 下の破壊可能石橋脚を折ると、その橋脚が支えていた橋スパンが連動して崩落＆湖面で大水柱スプラッシュ！
   */
  _addDestructibleSlopedBridge(physics, rockBatch, vineBatch, opts) {
    const {
      x0, y0, z0, x1, y1, z1,
      width = 10.6,
      archDepth = 3.4,
      spans = 4,
      crystalHex = 0x0ea5e9,
      withPiers = true,
      chainId = 'sloped_chain',
      seed = 1,
    } = opts;

    const spanBlocks = [];
    for (let s = 0; s < spans; s++) {
      const t0 = s / spans;
      const t1 = (s + 1) / spans;
      const sx0 = THREE.MathUtils.lerp(x0, x1, t0);
      const sy0 = THREE.MathUtils.lerp(y0, y1, t0);
      const sz0 = THREE.MathUtils.lerp(z0, z1, t0);
      const sx1 = THREE.MathUtils.lerp(x0, x1, t1);
      const sy1 = THREE.MathUtils.lerp(y0, y1, t1);
      const sz1 = THREE.MathUtils.lerp(z0, z1, t1);

      const blk = this.addSlopedDestructibleBridgeSpan(physics, {
        x0: sx0, y0: sy0, z0: sz0,
        x1: sx1, y1: sy1, z1: sz1,
        width,
        archDepth,
        crystalHex,
        hp: 165,
        collapseRatio: 0.24,
        shatterToRubble: true,
        rubbleCount: 7,
        debrisColor: 0x465764,
        crushDamage: 24,
        wallGroupId: `cavern_sloped_br_${seed}_${s}`,
        bridgeChainId: chainId,
        chainIndex: s,
        anchorLeftEnd: s === 0,
        anchorRightEnd: s === spans - 1,
        seed: seed * 17 + s * 5 + 3,
      });
      spanBlocks.push(blk);

      const mx = (sx0 + sx1) * 0.5;
      const my = (sy0 + sy1) * 0.5 - archDepth * 0.85;
      const mz = (sz0 + sz1) * 0.5;
      this._addHangingVines(vineBatch, mx, my, mz, 6.5, 2, seed * 31 + s * 7);
    }

    // 破壊可能な高耐久古代石橋脚（hp:220・壁走り可能・チェーン支持へ厳密リンク！）
    if (withPiers) {
      for (let p = 1; p < spans; p++) {
        const tPier = p / spans;
        const px = THREE.MathUtils.lerp(x0, x1, tPier);
        const pz = THREE.MathUtils.lerp(z0, z1, tPier);
        if (Math.hypot(px, pz) < 14.0) continue;
        const topY = THREE.MathUtils.lerp(y0, y1, tPier) - archDepth * 0.60;
        if (topY < 5.5) continue;

        const pierBlock = this.addSculptedDestructible(physics, px, topY * 0.5, pz, 4.4, topY, 4.4, 'column', {
          hp: 220,
          wallRunnable: true,
          debrisColor: 0x455562,
          shatterOnImpact: true,
          shatterToRubble: true,
          rubbleCount: 5,
          wallGroupId: `cavern_sloped_pier_${seed}_${p}`,
        });
        // 橋脚足元の自然岩根（当たり判定も完全一致＆壁走り可能！）
        this.addPhysicsOnlyBox(physics, px, 1.4, pz, 6.0, 3.8, 6.0, true, `cavern_pier_root_${seed}_${p}`);
        rockBatch.add(px, 1.0, pz, 6.0, 3.6, 6.0, pick(WET_ROCK_PALETTE, seed + p), 0.64);
        rockBatch.add(px, 3.1, pz, 5.2, 1.0, 5.2, pick(CAVERN_MOSS_PALETTE, seed + p), 0.90);

        const leftSpan = spanBlocks[p - 1];
        const rightSpan = spanBlocks[p];
        if (leftSpan) {
          leftSpan.rightPier = pierBlock;
          leftSpan.origRightPier = pierBlock;
          pierBlock.dependentBlocks.push(leftSpan);
        }
        if (rightSpan) {
          rightSpan.leftPier = pierBlock;
          rightSpan.origLeftPier = pierBlock;
          pierBlock.dependentBlocks.push(rightSpan);
        }
      }
    }
  }

  /**
   * 有機的な自然岩塊彫刻（構造物感を抑えた丸み＆地層段差）
   */
  _sculptOrganicRockMass(physics, rockBatch, cfg) {
    const {
      x, yTop, yBottom, z, w, d,
      wallRunnable = true,
      topMoss = true,
      wetBase = true,
      wallGroupId = null,
      seed = 1,
    } = cfg;
    const h = yTop - yBottom;
    const cy = (yTop + yBottom) * 0.5;

    // 見た目と完全一致する不壊コライダー（w, d をそのまま使い、側面岩塊の外縁をコライダー面±0.35m以内へ厳密整合！）
    if (physics) {
      this.addPhysicsOnlyBox(physics, x, cy, z, w, h, d, wallRunnable, wallGroupId);
    }

    rockBatch.add(x, cy - 0.25, z, Math.max(1, w * 0.88), Math.max(1, h - 0.5), Math.max(1, d * 0.88), 0x131c25, 0.64);

    // 上面：コライダー上面内（±0.5*w, ±0.5*d）に収まる自然な苔＆露出岩盤パッチ
    const stepXZ = 2.6;
    const nx = Math.max(3, Math.round(w / stepXZ));
    const nz = Math.max(3, Math.round(d / stepXZ));
    const cellW = w / nx;
    const cellD = d / nz;
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const px = x - w * 0.5 + (ix + 0.5) * cellW;
        const pz = z - d * 0.5 + (iz + 0.5) * cellD;
        const n = fbm2(px * 0.11 + seed, pz * 0.11, 3);
        const useMoss = topMoss && n > 0.26;
        const thick = useMoss ? 0.52 + n * 0.30 : 0.66;
        rockBatch.add(px, yTop - thick * 0.5 + (n - 0.5) * 0.10, pz, cellW * 1.04, thick, cellD * 1.04, useMoss ? pick(CAVERN_MOSS_PALETTE, n) : pick(CAVERN_ROCK_PALETTE, n), 0.80 + n * 0.24);
      }
    }

    // 4側面：コライダー面から外側へのはみ出しを最大0.35m以内に収めたゴツゴツ地層彫刻（めり込み・貫通ゼロ！）
    const ny = Math.max(2, Math.round(h / 2.6));
    const faces = [
      { alongZ: true,  sign:  1, span: d, halfOff: w * 0.5 },
      { alongZ: true,  sign: -1, span: d, halfOff: w * 0.5 },
      { alongZ: false, sign:  1, span: w, halfOff: d * 0.5 },
      { alongZ: false, sign: -1, span: w, halfOff: d * 0.5 },
    ];
    faces.forEach((fc) => {
      const nLat = Math.max(3, Math.round(fc.span / 3.0));
      const latW = fc.span / nLat;
      for (let iy = 0; iy < ny; iy++) {
        const py = yBottom + (iy + 0.5) * (h / ny);
        const yNorm = iy / Math.max(1, ny - 1);
        const isWet = wetBase && py < 2.8;
        for (let il = 0; il < nLat; il++) {
          const offset = -fc.span * 0.5 + (il + 0.5) * latW;
          const wx = fc.alongZ ? x + fc.sign * fc.halfOff : x + offset;
          const wz = fc.alongZ ? z + offset : z + fc.sign * fc.halfOff;
          const n3 = valueNoise3(wx * 0.14 + seed, py * 0.16, wz * 0.14);
          const strata = Math.sin(py * 0.48 + n3 * 2.2) * 0.22;
          // コライダー面からの突出を -0.52m .. +0.02m に厳密収束させ、密着めり込みを完全ゼロ化！
          const outerEdgeOff = THREE.MathUtils.clamp((n3 - 0.5) * 0.55 + strata - 0.18, -0.52, 0.02);
          const thick = 1.65;
          const centerOff = fc.halfOff + outerEdgeOff - thick * 0.5;
          const bx = fc.alongZ ? x + fc.sign * centerOff : x + offset;
          const bz = fc.alongZ ? z + offset : z + fc.sign * centerOff;
          const bw = fc.alongZ ? thick : latW * 1.04;
          const bd = fc.alongZ ? latW * 1.04 : thick;
          const bh = (h / ny) * 1.04;
          const ao = THREE.MathUtils.clamp((isWet ? 0.50 : 0.58) + yNorm * 0.30 + n3 * 0.16, 0.40, 1.08);
          const col = isWet
            ? pick(WET_ROCK_PALETTE, n3)
            : ((yNorm > 0.78 && n3 > 0.52) ? pick(CAVERN_MOSS_PALETTE, n3) : pick(CAVERN_ROCK_PALETTE, n3));
          rockBatch.add(bx, py, bz, bw, bh, bd, col, ao);
        }
      }
    });
  }

  /**
   * 2. 水深約2mの透き通った地下湖底＆自然と古代祭壇が融合した中央聖域島＆湖面岩礁群
   */
  _buildLakeBedAndCentralSanctuary(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch) {
    this.addPhysicsOnlyBox(physics, 0, -2.0, 0, 200, 4.0, 200, false, 'cavern_lake_floor');

    // 透き通る水面越しにはっきり見える、起伏＆色彩豊かな水底岩盤と沈み岩・古代石片
    const step = 6.5;
    for (let gx = -86; gx <= 86; gx += step) {
      for (let gz = -86; gz <= 86; gz += step) {
        const dist = Math.hypot(gx, gz);
        if (dist > 90.0) continue;
        const n = fbm2(gx * 0.052, gz * 0.052, 3);
        const bedY = -1.90 + n * 0.68 + Math.max(0, (dist - 70) * 0.045);
        const col = dist < 34
          ? shadeHex(0x1b5c74, 0.84 + n * 0.30)
          : (dist < 62 ? shadeHex(0x143c52, 0.80 + n * 0.28) : shadeHex(0x0f2536, 0.76 + n * 0.24));
        rockBatch.add(gx, bedY - 0.4, gz, step + 0.16, 0.95, step + 0.16, col, 1.0);

        // 水底に沈む苔岩・丸石・古代遺跡の沈み石柱片（透明水面からクッキリ透けて美しい！）
        if (dist > 9 && dist < 84 && hash3(gx, 2.3, gz) > 0.30) {
          const rx = gx + (hash3(gx, 4.1, gz) - 0.5) * 4.4;
          const rz = gz + (hash3(gx, 6.7, gz) - 0.5) * 4.4;
          const rw = 1.0 + hash3(gx, 8.9, gz) * 2.2;
          const rh = 0.42 + hash3(gx, 1.9, gz) * 0.68;
          const isRuinPiece = hash3(gx, 9.5, gz) > 0.78;
          const isWaterMoss = !isRuinPiece && hash3(gx, 5.1, gz) > 0.60;
          const target = isRuinPiece ? ruinBatch : rockBatch;
          target.addOriented(
            rx, bedY + rh * 0.38, rz,
            rw, rh, rw * (isRuinPiece ? 0.55 : 0.85),
            isRuinPiece ? pick(RUIN_STONE_PALETTE, n) : (isWaterMoss ? pick(CAVERN_MOSS_PALETTE, n) : pick(WET_ROCK_PALETTE, n)),
            0.92, 0, hash3(gx, 7.2, gz) * 3.14, 0
          );
        }
      }
    }

    // 中央の古代聖域島（自然の苔岩と半埋まりの古代円形神殿祭壇が融合！）
    this._sculptOrganicRockMass(physics, rockBatch, {
      x: 0, yTop: 2.5, yBottom: -1.8, z: 0, w: 18.0, d: 18.0,
      wallRunnable: true, topMoss: true, wetBase: true, wallGroupId: 'cavern_center_island', seed: 13,
    });
    const cRamps = [
      [0, 0, 14.5, 0, 2.5, 8.2],
      [0, 0, -14.5, 0, 2.5, -8.2],
      [14.5, 0, 0, 8.2, 2.5, 0],
      [-14.5, 0, 0, -8.2, 2.5, 0],
    ];
    cRamps.forEach((cr, idx) => {
      this._addNaturalRockRamp(physics, rockBatch, ruinBatch, cr[0], cr[1], cr[2], cr[3], cr[4], cr[5], 5.6, 'rock', 20 + idx);
    });

    // 中央島の古代祭壇リング＋苔岩に半分飲み込まれた破壊可能石柱4本
    for (let ix = -3; ix <= 3; ix++) {
      for (let iz = -3; iz <= 3; iz++) {
        if (Math.hypot(ix, iz) > 3.2) continue;
        const n = hash3(ix, iz, 13.7);
        if (n < 0.22) continue;
        ruinBatch.add(ix * 2.0, 2.56, iz * 2.0, 1.86, 0.22, 1.86, pick(RUIN_STONE_PALETTE, n), 0.86 + n * 0.18);
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addSculptedDestructible(physics, sx * 6.6, 2.5 + 4.8, sz * 6.6, 2.3, 9.6, 2.3, 'column', {
          hp: 95, debrisColor: 0x4b5b67, wallGroupId: `cavern_center_col_${sx > 0 ? 'p' : 'm'}_${sz > 0 ? 'p' : 'm'}`,
        });
        // 石柱の足元へ這い上がる自然岩＆苔（当たり判定一致＆壁走り可能）
        this.addPhysicsOnlyBox(physics, sx * 7.4, 3.3, sz * 7.4, 2.4, 1.8, 2.4, true, `cavern_center_root_${sx > 0 ? 'p' : 'm'}_${sz > 0 ? 'p' : 'm'}`);
        rockBatch.add(sx * 7.4, 3.3, sz * 7.4, 2.4, 1.8, 2.4, pick(CAVERN_ROCK_PALETTE, sx + sz), 0.78);
      }
    }

    // 湖面に顔を出す不規則な破壊可能苔岩礁（8基）
    const lakeReefs = [
      { x:  16.0, z:  16.0, w: 6.2, h: 3.4, d: 6.0 },
      { x: -16.0, z:  16.0, w: 6.0, h: 3.8, d: 6.2 },
      { x:  16.0, z: -16.0, w: 6.2, h: 3.6, d: 5.8 },
      { x: -16.0, z: -16.0, w: 5.8, h: 3.4, d: 6.2 },
      { x:  29.0, z:  14.5, w: 5.6, h: 3.2, d: 5.4 },
      { x: -29.0, z: -14.5, w: 5.6, h: 3.2, d: 5.4 },
      { x: -14.5, z:  29.0, w: 5.4, h: 3.4, d: 5.6 },
      { x:  14.5, z: -29.0, w: 5.4, h: 3.4, d: 5.6 },
    ];
    lakeReefs.forEach((m, idx) => {
      this.addSculptedDestructible(physics, m.x, m.h * 0.5 - 0.3, m.z, m.w, m.h, m.d, 'cavernRock', {
        hp: 70, debrisColor: 0x354959, shatterOnImpact: true, wallGroupId: `cavern_reef_${idx}`,
      });
    });

    this._addCrystalCluster(cyanCrystalBatch,  -8.4, 2.4,  8.0, 2.0, 0x0ea5e9, 1);
    this._addCrystalCluster(violetCrystalBatch, 8.4, 2.4, -8.0, 2.0, 0x9333ea, 2);
    this._addCrystalCluster(cyanCrystalBatch,  -8.0, 2.4, -8.2, 1.7, 0x0284c7, 3);
    this._addCrystalCluster(violetCrystalBatch, 8.0, 2.4,  8.2, 1.7, 0xa855f7, 4);
  }

  /**
   * 3. 4方向スポーン自然岩崖＆滑らかスロープ石段＆自然岩の坂道
   */
  _buildSpawnCliffsAndNaturalRamps(physics, rockBatch, ruinBatch, cyanCrystalBatch) {
    const spawnsCfg = [
      { x:  0, z:  41.5, w: 16.5, d: 13.0, dx:  0, dz: -1 },
      { x:  0, z: -41.5, w: 16.5, d: 13.0, dx:  0, dz:  1 },
      { x: -41.5, z:  0, w: 13.0, d: 16.5, dx:  1, dz:  0 },
      { x:  41.5, z:  0, w: 13.0, d: 16.5, dx: -1, dz:  0 },
    ];

    spawnsCfg.forEach((t, idx) => {
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: t.x, yTop: 5.5, yBottom: -1.8, z: t.z, w: t.w, d: t.d,
        wallRunnable: true, topMoss: true, wetBase: true, wallGroupId: `cavern_spawn_${idx}`, seed: 40 + idx * 17,
      });

      const footX = t.x + t.dx * 15.0;
      const footZ = t.z + t.dz * 15.0;
      const topX  = t.x + t.dx * 5.8;
      const topZ  = t.z + t.dz * 5.8;
      this._addNaturalRockRamp(physics, rockBatch, ruinBatch, footX, 0.0, footZ, topX, 5.5, topZ, 8.4, 'stairs', 100 + idx * 7);

      const perpX = t.dz !== 0 ? 7.0 : 0;
      const perpZ = t.dx !== 0 ? 7.0 : 0;
      this._addCrystalCluster(cyanCrystalBatch, t.x + perpX, 5.5, t.z + perpZ, 1.9, 0x0ea5e9, idx * 7 + 5);
      this._addCrystalCluster(cyanCrystalBatch, t.x - perpX, 5.5, t.z - perpZ, 1.7, 0x38bdf8, idx * 7 + 9);
    });

    // スポーン崖（y=5.5）→ 4隅の岩山＆大傾斜アーチ橋の起点（y=9.5〜15.0）へ繋がる自然の岩坂道！
    const lowRamps = [
      [ 7.5, 5.5,  42.5,  36.0, 14.0,  44.5], // 南 → 南東下層
      [-7.5, 5.5, -42.5, -36.0, 15.0, -44.5], // 北 → 北西（橋B起点）
      [42.5, 5.5,  -7.5,  44.5, 14.0, -36.0], // 東 → 北東下層
      [-42.5, 5.5,  7.5, -44.5,  9.5,  36.0], // 西 → 南西（橋A起点）
    ];
    lowRamps.forEach((rm, idx) => {
      this._addNaturalRockRamp(physics, rockBatch, ruinBatch, rm[0], rm[1], rm[2], rm[3], rm[4], rm[5], 7.0, 'rock', 200 + idx * 13);
      this._addCrystalCluster(cyanCrystalBatch, rm[0], rm[1] + 0.1, rm[2], 1.4, 0x38bdf8, 250 + idx);
    });

    // 下層（y=14m）→ 中層（y=27.5m）へ外周沿いに登れる自然岩坂道（2本）
    const midRamps = [
      [ 52.0, 14.0,  36.0,  56.0, 27.5,  14.0],
      [-52.0, 14.0, -36.0, -56.0, 27.5, -14.0],
    ];
    midRamps.forEach((rm, idx) => {
      this._addNaturalRockRamp(physics, rockBatch, ruinBatch, rm[0], rm[1], rm[2], rm[3], rm[4], rm[5], 6.6, 'rock', 300 + idx * 17);
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: rm[3], yTop: 27.5, yBottom: 18.0, z: rm[5], w: 12.0, d: 12.0,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_ramp_land_${idx}`, seed: 340 + idx,
      });
    });
  }

  /**
   * 4. 4隅の有機的自然岩山（貫通洞窟トンネル4箇所）＋外周裏道・石筍林・古代石門（自然と融合）
   */
  _buildOrganicMountainsTunnelsAndGates(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch) {
    const corners = [
      { sx:  1, sz:  1, t1Y: 14.0, t2Y: 28.0, t3Y: 43.0 }, // 南東（橋B高層着地 43m）
      { sx: -1, sz:  1, t1Y:  9.5, t2Y: 26.0, t3Y: 44.0 }, // 南西（橋A起点 9.5m）
      { sx:  1, sz: -1, t1Y: 14.0, t2Y: 27.5, t3Y: 44.0 }, // 北東（橋A着地 27.5m）
      { sx: -1, sz: -1, t1Y: 15.0, t2Y: 28.0, t3Y: 44.0 }, // 北西（橋B起点 15.0m）
    ];

    corners.forEach((c, idx) => {
      const cx = c.sx * 45.0;
      const cz = c.sz * 45.0;
      const deckBot = Math.max(6.2, c.t1Y - 4.8);

      // 足元を貫通する洞窟トンネル（2本の自然岩脚＋上を覆う岩山デッキ）
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: cx + c.sx * 7.2, yTop: deckBot + 2.2, yBottom: -1.8, z: cz - c.sz * 7.2, w: 10.0, d: 10.0,
        wallRunnable: true, topMoss: false, wetBase: true, wallGroupId: `cavern_tun_legA_${idx}`, seed: 410 + idx * 11,
      });
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: cx - c.sx * 7.2, yTop: deckBot + 2.2, yBottom: -1.8, z: cz + c.sz * 7.2, w: 10.0, d: 10.0,
        wallRunnable: true, topMoss: false, wetBase: true, wallGroupId: `cavern_tun_legB_${idx}`, seed: 430 + idx * 11,
      });
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: cx, yTop: c.t1Y, yBottom: deckBot, z: cz, w: 22.0, d: 22.0,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_t1_deck_${idx}`, seed: 450 + idx * 13,
      });

      // 提案B：トンネル入口の宝石クリスタル道標
      const isEastViolet = c.sx > 0;
      const guideBatch = isEastViolet ? violetCrystalBatch : cyanCrystalBatch;
      const guideHex = isEastViolet ? 0x9333ea : 0x0ea5e9;
      this._addCrystalCluster(guideBatch, cx - c.sx * 8.2, 0.2, cz - c.sz * 8.2, 2.0, guideHex, 460 + idx * 5);
      this._addCrystalCluster(guideBatch, cx + c.sx * 9.0, 0.2, cz + c.sz * 9.0, 2.0, guideHex, 470 + idx * 5);

      // 中層＆上層の段々岩山（斜め大アーチ橋の受け皿＆自然岩の融合！）
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: c.sx * 54.0, yTop: c.t2Y, yBottom: c.t1Y - 0.5, z: c.sz * 54.0, w: 21.0, d: 21.0,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_t2_mtn_${idx}`, seed: 510 + idx * 17,
      });
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: c.sx * 58.0, yTop: c.t3Y, yBottom: c.t2Y - 0.5, z: c.sz * 58.0, w: 20.0, d: 20.0,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_t3_mtn_${idx}`, seed: 540 + idx * 19,
      });

      // 岩山に半分埋まった古代石柱・垂れ蔦・クリスタル鉱脈
      this._addCrystalCluster(guideBatch, c.sx * 40.0, c.t1Y, c.sz * 50.0, 2.4, guideHex, 570 + idx * 11);
      this._addCrystalCluster(guideBatch, c.sx * 48.0, c.t2Y, c.sz * 57.0, 2.6, isEastViolet ? 0xc026d3 : 0x0284c7, 590 + idx * 13);
      this._addHangingVines(vineBatch, c.sx * 36.0, c.t1Y - 0.4, c.sz * 43.0, 8.0, 4, 610 + idx * 7);
      this._addHangingVines(vineBatch, c.sx * 45.0, c.t2Y - 0.4, c.sz * 52.0, 12.0, 4, 630 + idx * 9);

      // 最下層外周の入り組んだ裏道アーチ＆石筍林
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: c.sx * 64.0, yTop: 11.5, yBottom: -1.8, z: c.sz * 22.0, w: 10.5, d: 9.5,
        wallRunnable: true, topMoss: true, wetBase: true, wallGroupId: `cavern_backrockA_${idx}`, seed: 700 + idx * 7,
      });
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: c.sx * 22.0, yTop: 10.5, yBottom: -1.8, z: c.sz * 64.0, w: 9.5, d: 10.5,
        wallRunnable: true, topMoss: true, wetBase: true, wallGroupId: `cavern_backrockB_${idx}`, seed: 720 + idx * 7,
      });
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: c.sx * 70.0, yTop: 14.5, yBottom: 8.6, z: c.sz * 34.0, w: 12.0, d: 15.0,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_backarch_${idx}`, seed: 740 + idx * 13,
      });
      this._addCrystalCluster(guideBatch, c.sx * 66.0, 0.2, c.sz * 34.0, 1.9, guideHex, 760 + idx * 9);

      const stalagmites = [
        { x: c.sx * 73.0, z: c.sz * 13.0, h: 11.5, r: 3.4 },
        { x: c.sx * 13.0, z: c.sz * 73.0, h: 12.5, r: 3.6 },
        { x: c.sx * 60.0, z: c.sz * 40.0, h: 9.5,  r: 3.2 },
        { x: c.sx * 40.0, z: c.sz * 60.0, h: 10.5, r: 3.4 },
      ];
      stalagmites.forEach((sg, si) => {
        this._addNaturalStalagmite(physics, rockBatch, sg.x, sg.z, sg.h, sg.r, 800 + idx * 20 + si);
      });
    });

    // 4方向の巨大古代石門（r = 68m：自然の岩塊が門柱の足元・肩へ食い込み融合！）
    const gates = [
      { x:  0, z:  68, yaw: 0 },
      { x:  0, z: -68, yaw: Math.PI },
      { x: -68, z:  0, yaw: Math.PI * 0.5 },
      { x:  68, z:  0, yaw: -Math.PI * 0.5 },
    ];
    gates.forEach((g, idx) => {
      const cosY = Math.cos(g.yaw);
      const sinY = Math.sin(g.yaw);
      const toWorld = (lx, ly, lz) => [g.x + lx * cosY + lz * sinY, ly, g.z - lx * sinY + lz * cosY];

      for (const side of [-1, 1]) {
        const [px, py, pz] = toWorld(side * 9.2, 13.5, 0);
        this.addPhysicsOnlyOrientedBox(physics, px, py, pz, 6.2, 27.0, 6.0, g.yaw, true, `cavern_gate_${idx}_${side > 0 ? 'r' : 'l'}`);
        for (let iy = 0; iy < 10; iy++) {
          const yC = 0.8 + iy * 2.7;
          const n = hash3(iy, idx, side + 5);
          const col = yC < 2.8 ? pick(WET_ROCK_PALETTE, n) : pick(RUIN_STONE_PALETTE, n);
          const wBlk = (iy === 0 || iy === 9) ? 6.6 : (5.5 + (n - 0.5) * 0.7);
          const [bx, by, bz] = toWorld(side * 9.2 + (n - 0.5) * 0.25, yC, (n - 0.5) * 0.25);
          ruinBatch.addOriented(bx, by, bz, wBlk, 2.7, 5.6 + (n - 0.5) * 0.6, col, 0.70 + (iy / 10) * 0.26, 0, g.yaw, 0);
        }
        // 自然岩が門柱の外側へ這い上がり一体化（当たり判定完全一致＆壁走り可能！）
        const [rx, ry, rz] = toWorld(side * 12.6, 4.8, 0.6);
        this.addPhysicsOnlyOrientedBox(physics, rx, ry, rz, 5.4, 11.8, 6.4, g.yaw, true, `cavern_gate_rock_${idx}_${side > 0 ? 'r' : 'l'}`);
        rockBatch.addOriented(rx, ry, rz, 5.4, 11.5, 6.4, pick(CAVERN_ROCK_PALETTE, idx + side), 0.66, 0, g.yaw, 0);
        rockBatch.addOriented(rx, 10.8, rz, 4.8, 1.0, 5.6, pick(CAVERN_MOSS_PALETTE, idx), 0.94, 0, g.yaw, 0);

        const [cx, cy, cz] = toWorld(side * 9.2, 13.0, -3.0);
        this._addCrystalCluster(idx % 2 === 0 ? cyanCrystalBatch : violetCrystalBatch, cx, cy, cz, 2.0, idx % 2 === 0 ? 0x0ea5e9 : 0x9333ea, 820 + idx * 10 + side);
      }

      const [ax, ay, az] = toWorld(0, 29.0, 0);
      this.addPhysicsOnlyOrientedBox(physics, ax, ay, az, 24.5, 6.4, 6.4, g.yaw, true, `cavern_gate_top_${idx}`);
      for (let ix = -4; ix <= 4; ix++) {
        const n = hash3(ix, idx, 19.3);
        const archLift = Math.cos((ix / 4) * Math.PI * 0.45) * 2.1;
        const hSeg = 4.8 + archLift - (Math.abs(ix) === 2 && n > 0.55 ? 1.5 : 0);
        const [bx, by, bz] = toWorld(ix * 2.65, 28.4 + archLift * 0.4, 0);
        ruinBatch.addOriented(bx, by, bz, 2.75, hSeg, 6.2 + (n - 0.5) * 0.6, pick(RUIN_STONE_PALETTE, n), 0.78 + n * 0.16, 0, g.yaw, 0);
        if (n > 0.32) {
          const [mx, my, mz] = toWorld(ix * 2.65, 28.4 + archLift * 0.4 + hSeg * 0.5, 0);
          rockBatch.addOriented(mx, my, mz, 2.6, 0.9, 5.2, pick(CAVERN_MOSS_PALETTE, n), 0.96, 0, g.yaw, 0);
        }
      }
      for (let v = -2; v <= 2; v++) {
        const [vx, vy, vz] = toWorld(v * 3.4, 26.0, -2.4);
        this._addHangingVines(vineBatch, vx, vy, vz, 10.0, 2, 920 + idx * 23 + v);
      }
    });
  }

  _addNaturalStalagmite(physics, rockBatch, x, z, height, baseRad, seed) {
    // 見た目と一致する2段コライダー（太い下段＋細い上段・壁走り可能！）
    const lowH = height * 0.52;
    const highH = height * 0.48;
    const gid = `cavern_stalagmite_${seed}`;
    this.addPhysicsOnlyBox(physics, x, lowH * 0.5, z, baseRad * 1.88, lowH, baseRad * 1.88, true, gid);
    this.addPhysicsOnlyBox(physics, x, lowH + highH * 0.5, z, baseRad * 1.15, highH, baseRad * 1.15, true, gid);

    const tiers = Math.max(5, Math.round(height / 1.8));
    const th = (height + 1.8) / tiers;
    for (let i = 0; i < tiers; i++) {
      const t = i / Math.max(1, tiers - 1);
      const py = -1.8 + (i + 0.5) * th;
      const w = Math.max(0.8, baseRad * 1.92 * (1.0 - Math.pow(t, 1.2) * 0.68));
      const n = hash3(i, seed, 3.7);
      rockBatch.add(
        x + (n - 0.5) * 0.22, py, z + (hash3(i, seed, 8.1) - 0.5) * 0.22,
        w, th * 1.06, w * (0.90 + n * 0.16),
        py < 2.6 ? pick(WET_ROCK_PALETTE, n) : pick(CAVERN_ROCK_PALETTE, n),
        0.54 + t * 0.34
      );
    }
  }

  /**
   * 5. 中央上空を斜め・上下に立体交差する大傾斜アーチ橋×2 ＋ 破壊可能水平連絡橋群 ＋ 飛び出し岩岬＆浮遊足場
   */
  _buildCrossingDiagonalAndHorizontalBridges(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch) {
    // 5-A. ★破壊可能な中央大傾斜アーチ橋 A（縦3層・幅10.6m・両端を岩山の奥まで密着！ 南西9.5m → 中央18.5m → 北東27.5m）
    this._addDestructibleSlopedBridge(physics, rockBatch, vineBatch, {
      x0: -44.0, y0: 9.5, z0: 44.0,
      x1:  50.0, y1: 27.5, z1: -50.0,
      width: 10.6, archDepth: 3.4, spans: 4, crystalHex: 0x0ea5e9, withPiers: true, chainId: 'cavern_diag_A', seed: 101,
    });

    // 5-B. ★破壊可能な中央大傾斜アーチ橋 B（縦3層・幅10.6m・両端を岩山の奥まで密着！ 北西15.0m → 中央29.0m → 南東43.0m）
    this._addDestructibleSlopedBridge(physics, rockBatch, vineBatch, {
      x0: -45.0, y0: 15.0, z0: -45.0,
      x1:  54.0, y1: 43.0, z1:  54.0,
      width: 10.6, archDepth: 3.4, spans: 4, crystalHex: 0xa855f7, withPiers: true, chainId: 'cavern_diag_B', seed: 202,
    });

    // 5-C. 4隅の飛び出し破壊可能苔岩岬（壁走り可能＋キューブ部分破壊 → 崩壊進行で落下粉砕！）
    const corners = [
      { sx:  1, sz:  1, y1: 12.6, y2: 26.4 },
      { sx: -1, sz:  1, y1:  8.2, y2: 24.6 },
      { sx:  1, sz: -1, y1: 12.6, y2: 26.0 },
      { sx: -1, sz: -1, y1: 13.6, y2: 26.4 },
    ];
    corners.forEach((c, idx) => {
      this.addSculptedDestructible(physics, c.sx * 33.0, c.y1, c.sz * 33.0, 9.2, 3.2, 9.2, 'cavernRock', {
        hp: 80, wallRunnable: true, debrisColor: 0x354857, collapseRatio: 0.50, shatterOnImpact: true, wallGroupId: `cavern_prom_t1_${idx}`,
      });
      this.addSculptedDestructible(physics, c.sx * 43.0, c.y2, c.sz * 43.0, 9.0, 3.4, 9.0, 'cavernRock', {
        hp: 74, wallRunnable: true, debrisColor: 0x3a4f60, collapseRatio: 0.50, shatterOnImpact: true, wallGroupId: `cavern_prom_t2_${idx}`,
      });
    });

    // 5-D. 空中浮遊苔岩足場 × 4基（壁走り可能！キューブ単位で削れ、残存率50%以下で落下＆大水柱粉砕！）
    const floatIslands = [
      { x:  19.0, y: 18.0, z:  19.0, w: 7.4, h: 4.2, d: 7.4 },
      { x: -19.0, y: 34.0, z:  19.0, w: 7.4, h: 4.2, d: 7.4 },
      { x:  19.0, y: 34.0, z: -19.0, w: 7.0, h: 4.0, d: 7.0 },
      { x: -19.0, y: 20.0, z: -19.0, w: 7.0, h: 4.0, d: 7.0 },
    ];
    floatIslands.forEach((fi, idx) => {
      this.addSculptedDestructible(physics, fi.x, fi.y, fi.z, fi.w, fi.h, fi.d, 'cavernRock', {
        hp: 62,
        wallRunnable: true,
        debrisColor: 0x3b5060,
        isFloatingAnchor: true,
        instantDropOnBreak: false,
        collapseRatio: 0.50,
        shatterOnImpact: true,
        dropStraight: true,
        crushDamage: CONFIG.CAVERN_DROP_DAMAGE,
        wallGroupId: `cavern_float_${idx}`,
      });
      this._addHangingVines(vineBatch, fi.x, fi.y - fi.h * 0.5, fi.z, 8.5, 4, 680 + idx * 17);
    });
  }

  /**
   * 6. 上層空間（y=44〜66m）の構造物拡充：
   *    - 外周洞窟壁から張り出す天空遺跡テラス×4（自然岩×古代石造り融合）
   *    - 天窓の光柱を貫き立体交差する高空スカイアーチ橋×2（y=44→52m / y=53→63m）
   *    - 天窓直下を半周以上取り囲む「崩れかけた天空の古代石環アーチ回廊（y=58〜66m）」
   *    - 提案B：撃ち落とすと下の交差橋や湖へ降り注いで砕け散る破壊可能な天空石梁×6本（直撃30ダメ）
   */
  _buildUpperSkyRuinsAndBeams(physics, rockBatch, ruinBatch, vineBatch, cyanCrystalBatch, violetCrystalBatch) {
    // 6-A. 天空の遺跡テラス × 4箇所（高空スカイ橋の両端を受け止め、洞窟壁と自然岩で一体化！）
    const skyTerraces = [
      { x: -50.0, y: 44.0, z:  20.0, w: 16.0, d: 16.0, hex: 0x0ea5e9 },
      { x:  50.0, y: 52.0, z: -20.0, w: 16.0, d: 16.0, hex: 0xa855f7 },
      { x: -18.0, y: 53.0, z: -50.0, w: 16.0, d: 16.0, hex: 0x0ea5e9 },
      { x:  18.0, y: 63.0, z:  50.0, w: 16.0, d: 16.0, hex: 0xa855f7 },
    ];
    skyTerraces.forEach((st, idx) => {
      // 自然岩のせり出し土台（洞窟壁から突き出す）
      this._sculptOrganicRockMass(physics, rockBatch, {
        x: st.x, yTop: st.y, yBottom: st.y - 6.8, z: st.z, w: st.w, d: st.d,
        wallRunnable: true, topMoss: true, wetBase: false, wallGroupId: `cavern_sky_terrace_${idx}`, seed: 1300 + idx * 17,
      });
      // 上面に埋まった古代石造りテラス床＆崩れた装飾石柱（2本）
      for (let ix = -2; ix <= 2; ix++) {
        for (let iz = -2; iz <= 2; iz++) {
          if (hash3(ix, iz, idx + 4) < 0.25) continue;
          ruinBatch.add(st.x + ix * 2.2, st.y + 0.08, st.z + iz * 2.2, 2.05, 0.24, 2.05, pick(RUIN_STONE_PALETTE, ix + iz), 0.90);
        }
      }
      for (const s of [-1, 1]) {
        const px = st.x + s * 5.2;
        const pz = st.z - s * 4.2;
        const ph = 5.5 + (s > 0 ? 2.5 : 0);
        this.addPhysicsOnlyBox(physics, px, st.y + ph * 0.5, pz, 1.9, ph + 0.5, 1.9, true, `cavern_sky_col_${idx}_${s > 0 ? 'p' : 'm'}`);
        ruinBatch.add(px, st.y + ph * 0.5, pz, 1.8, ph, 1.8, pick(RUIN_STONE_PALETTE, idx + s), 0.88);
        ruinBatch.add(px, st.y + ph + 0.25, pz, 2.3, 0.5, 2.3, 0x5d6d79, 0.96);
      }
      this._addCrystalCluster(idx % 2 === 0 ? cyanCrystalBatch : violetCrystalBatch, st.x, st.y + 0.2, st.z, 2.0, st.hex, 1340 + idx * 9);
      this._addHangingVines(vineBatch, st.x * 0.88, st.y - 6.4, st.z * 0.88, 12.0, 4, 1380 + idx * 11);
    });

    // 6-B. 高空スカイアーチ橋 × 1本（密度整理で2本→1本へ・幅9.2m・3スパン破壊可能！）
    this._addDestructibleSlopedBridge(physics, rockBatch, vineBatch, {
      x0: -50.0, y0: 44.0, z0:  20.0,
      x1:  50.0, y1: 52.0, z1: -20.0,
      width: 9.2, archDepth: 3.0, spans: 3, crystalHex: 0x0ea5e9, withPiers: false, chainId: 'cavern_sky_C', seed: 303,
    });

    // 6-C. 案①：天窓直下を1周ぐるっと繋ぐ「天空の古代石環アーチ回廊」（切れ目ゼロ・全セグメント＆岩腕にコライダー＆壁走り可能！）
    const ringSegs = 16;
    const ringR = 41.0;
    for (let i = 0; i < ringSegs; i++) {
      const ang = (i / ringSegs) * Math.PI * 2;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const yRing = 60.0;
      const segW = (2 * Math.PI * ringR) / ringSegs * 1.05;
      const bx = sinA * ringR;
      const bz = cosA * ringR;

      this.addPhysicsOnlyOrientedBox(physics, bx, yRing, bz, segW, 2.6, 5.8, ang, true, `cavern_sky_ring_${i}`);
      ruinBatch.addOriented(bx, yRing, bz, segW, 2.4, 5.6, pick(RUIN_STONE_PALETTE, i), 0.86, 0, ang, 0);
      rockBatch.addOriented(bx, yRing + 1.32, bz, segW * 0.92, 0.45, 4.6, pick(CAVERN_MOSS_PALETTE, i), 0.96, 0, ang, 0);
      if (i % 4 === 0) {
        const armR = ringR + 13.0;
        this.addPhysicsOnlyOrientedBox(physics, sinA * armR, yRing - 0.8, cosA * armR, 6.8, 5.2, 22.0, ang, true, `cavern_sky_arm_${i}`);
        rockBatch.addOriented(sinA * armR, yRing - 0.8, cosA * armR, 6.8, 5.2, 22.0, pick(CAVERN_ROCK_PALETTE, i), 0.72, 0, ang, 0);
        this._addHangingVines(vineBatch, bx * 0.94, yRing - 1.2, bz * 0.94, 11.0, 3, 1450 + i * 7);
      }
    }

    // 6-D. 提案B：撃ち落とすと下の交差橋や湖へ降り注いで粉砕する「破壊可能な天空石梁（6本・直撃30ダメ）」
    const skyBeams = [
      { x:  16.0, y: 63.0, z:  16.0, w: 12.5, h: 2.2, d: 2.6 },
      { x: -16.0, y: 63.0, z: -16.0, w: 12.5, h: 2.2, d: 2.6 },
      { x: -16.0, y: 60.0, z:  16.0, w: 2.6,  h: 2.2, d: 12.5 },
      { x:  16.0, y: 60.0, z: -16.0, w: 2.6,  h: 2.2, d: 12.5 },
      { x:   0.0, y: 66.0, z:  28.0, w: 13.0, h: 2.4, d: 2.8 },
      { x:   0.0, y: 66.0, z: -28.0, w: 13.0, h: 2.4, d: 2.8 },
    ];
    skyBeams.forEach((bm, idx) => {
      this.addSculptedDestructible(physics, bm.x, bm.y, bm.z, bm.w, bm.h, bm.d, 'beam', {
        hp: 36,
        debrisColor: 0x4b5c69,
        isFloatingAnchor: true,
        anchoredToCeiling: true,
        instantDropOnBreak: false,
        collapseRatio: 0.55,
        shatterOnImpact: true,
        dropStraight: true,
        crushDamage: CONFIG.CAVERN_DROP_DAMAGE,
        wallRunnable: false,
        wallGroupId: `cavern_sky_beam_${idx}`,
      });
    });
  }

  /**
   * 7. 巨大吊り下げ鍾乳石（16本）＆破壊可能天井岩盤（10塊）→ 直撃30ダメ＆着地粉砕＋大水柱！
   */
  _buildDroppableStalactitesAndCeiling(physics) {
    const stalactites = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 29.0;
      const h = 12.5 + (i % 2) * 2.4;
      stalactites.push({ x: Math.sin(ang) * r, y: 74.0 - h * 0.5, z: Math.cos(ang) * r, w: 3.8, h, d: 3.8 });
    }
    const tactical = [
      { x:   0.0, y: 38.0, z:  22.0, w: 3.4, h: 11.0, d: 3.4 },
      { x:   0.0, y: 38.0, z: -22.0, w: 3.4, h: 11.0, d: 3.4 },
      { x:  22.0, y: 38.0, z:   0.0, w: 3.4, h: 11.0, d: 3.4 },
      { x: -22.0, y: 38.0, z:   0.0, w: 3.4, h: 11.0, d: 3.4 },
      { x:  16.0, y: 44.0, z:  16.0, w: 3.5, h: 11.5, d: 3.5 },
      { x: -16.0, y: 44.0, z:  16.0, w: 3.5, h: 11.5, d: 3.5 },
      { x:  16.0, y: 44.0, z: -16.0, w: 3.5, h: 11.5, d: 3.5 },
      { x: -16.0, y: 44.0, z: -16.0, w: 3.5, h: 11.5, d: 3.5 },
    ];
    stalactites.push(...tactical);

    stalactites.forEach((st, idx) => {
      this.addSculptedDestructible(physics, st.x, st.y, st.z, st.w, st.h, st.d, 'stalactite', {
        hp: CONFIG.CAVERN_STALACTITE_HP,
        debrisColor: 0x35495a,
        isFloatingAnchor: true,
        anchoredToCeiling: true,
        instantDropOnBreak: false,
        collapseOnTopSevered: true,
        collapseRatio: 0.55,
        shatterOnImpact: true,
        dropStraight: true,
        crushDamage: CONFIG.CAVERN_DROP_DAMAGE,
        wallRunnable: true,
        wallGroupId: `cavern_stalactite_${idx}`,
      });
    });

    const ceilingChunks = [
      { x:   0.0, y: 48.0, z:  36.0, w: 8.6, h: 4.2, d: 8.2 },
      { x:   0.0, y: 48.0, z: -36.0, w: 8.6, h: 4.2, d: 8.2 },
      { x:  36.0, y: 48.0, z:   0.0, w: 8.2, h: 4.2, d: 8.6 },
      { x: -36.0, y: 48.0, z:   0.0, w: 8.2, h: 4.2, d: 8.6 },
      { x:  32.0, y: 55.0, z:  32.0, w: 8.4, h: 4.4, d: 8.4 },
      { x: -32.0, y: 55.0, z:  32.0, w: 8.4, h: 4.4, d: 8.4 },
      { x:  32.0, y: 55.0, z: -32.0, w: 8.4, h: 4.4, d: 8.4 },
      { x: -32.0, y: 55.0, z: -32.0, w: 8.4, h: 4.4, d: 8.4 },
      { x:  11.0, y: 72.0, z:   0.0, w: 8.2, h: 4.0, d: 8.2 },
      { x: -11.0, y: 72.0, z:   0.0, w: 8.2, h: 4.0, d: 8.2 },
    ];
    ceilingChunks.forEach((cc, idx) => {
      this.addSculptedDestructible(physics, cc.x, cc.y, cc.z, cc.w, cc.h, cc.d, 'cavernCeiling', {
        hp: CONFIG.CAVERN_CEILING_HP,
        debrisColor: 0x2d3f4f,
        isFloatingAnchor: true,
        anchoredToCeiling: true,
        instantDropOnBreak: false,
        collapseRatio: 0.55,
        shatterOnImpact: true,
        dropStraight: true,
        crushDamage: CONFIG.CAVERN_DROP_DAMAGE,
        wallRunnable: false,
        wallGroupId: `cavern_ceiling_${idx}`,
      });
    });
  }

  /**
   * 8. 滝源流の吐水口（6箇所）＆水底に馴染む苔石輪の独立上昇気流噴気孔（4箇所・高度62m到達）
   */
  _buildWaterfallSpoutsAndUpdraftPads(physics, rockBatch, ruinBatch, cyanCrystalBatch) {
    const waterfallSources = [
      { x:  25.0, yTop: 62.0, yBot: 0.45, z: -72.0, width: 6.2, outX: -1.6, outZ:  5.8, yaw: 0 },
      { x: -25.0, yTop: 62.0, yBot: 0.45, z:  72.0, width: 6.2, outX:  1.6, outZ: -5.8, yaw: Math.PI },
      { x: -72.0, yTop: 62.0, yBot: 0.45, z: -25.0, width: 6.2, outX:  5.8, outZ:  1.6, yaw: Math.PI * 0.5 },
      { x:  72.0, yTop: 62.0, yBot: 0.45, z:  25.0, width: 6.2, outX: -5.8, outZ: -1.6, yaw: -Math.PI * 0.5 },
      { x:  48.0, yTop: 26.8, yBot: 0.45, z: -48.0, width: 4.2, outX: -3.0, outZ:  3.0, yaw: -Math.PI * 0.25 },
      { x: -48.0, yTop: 26.8, yBot: 0.45, z:  48.0, width: 4.2, outX:  3.0, outZ: -3.0, yaw:  Math.PI * 0.75 },
    ];

    waterfallSources.forEach((src, idx) => {
      const backX = src.x - src.outX * 0.85;
      const backZ = src.z - src.outZ * 0.85;
      this.addPhysicsOnlyOrientedBox(physics, backX, src.yTop - 1.4, backZ, src.width + 5.0, 4.6, 8.5, src.yaw, true, `cavern_spout_rock_${idx}`);
      this.addPhysicsOnlyOrientedBox(physics, src.x, src.yTop - 0.6, src.z, src.width + 2.4, 1.5, 5.0, src.yaw, true, `cavern_spout_lip_${idx}`);
      this.addPhysicsOnlyOrientedBox(physics, src.x, src.yTop + 3.6, src.z, src.width + 3.2, 2.8, 4.8, src.yaw, true, `cavern_spout_arch_${idx}`);
      rockBatch.addOriented(backX, src.yTop - 1.4, backZ, src.width + 5.0, 4.6, 8.5, pick(CAVERN_ROCK_PALETTE, idx), 0.72, 0, src.yaw, 0);
      ruinBatch.addOriented(src.x, src.yTop - 0.6, src.z, src.width + 2.4, 1.4, 5.0, pick(RUIN_STONE_PALETTE, idx), 0.88, 0, src.yaw, 0);
      ruinBatch.addOriented(src.x, src.yTop + 3.2, src.z, src.width + 3.0, 2.0, 4.6, pick(RUIN_STONE_PALETTE, idx + 2), 0.90, 0, src.yaw, 0);
      rockBatch.addOriented(src.x, src.yTop + 4.4, src.z, src.width + 3.4, 1.2, 4.4, pick(CAVERN_MOSS_PALETTE, idx), 0.96, 0, src.yaw, 0);
    });

    // 独立した4箇所の古代クリスタル上昇気流（到達高度 62m：上層天空回廊まで一気に上がれる！）
    const padCoords = [
      { x:  24.0, z:   0.0 },
      { x: -24.0, z:   0.0 },
      { x:   0.0, z:  24.0 },
      { x:   0.0, z: -24.0 },
    ];
    padCoords.forEach((pt, idx) => {
      this.updraftZones.push({
        x: pt.x,
        z: pt.z,
        radius: 5.2,
        maxY: 33.0,
        liftSpeed: 19.5,
      });

      // 水底に自然に沈み込んだ苔むした石輪台座（浮いた板感を解消！）＋宝石クリスタル4基
      for (let s = 0; s < 8; s++) {
        const a = (s / 8) * Math.PI * 2;
        const rx = pt.x + Math.cos(a) * 4.2;
        const rz = pt.z + Math.sin(a) * 4.2;
        const n = hash3(s, idx, 6.1);
        ruinBatch.addOriented(rx, -0.55, rz, 2.8, 1.8, 1.1, pick(RUIN_STONE_PALETTE, s + idx), 0.80, 0, -a, 0);
        if (n > 0.35) {
          rockBatch.addOriented(rx, 0.36, rz, 2.2, 0.24, 0.95, pick(CAVERN_MOSS_PALETTE, n), 0.92, 0, -a, 0);
        }
        if (s % 2 === 0) {
          this._addCrystalCluster(cyanCrystalBatch, rx, 0.25, rz, 0.95, 0x0ea5e9, 1700 + idx * 10 + s);
        }
      }
    });

    return waterfallSources;
  }

  /**
   * 提案A：水底の岩盤そのものに揺らぐ淡い光の網目（コースティクス）専用オーバーレイ（白飛びゼロ低輝度設計）
   */
  _buildLakeBedCausticsOverlay() {
    const vShader = /* glsl */ `
      varying vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `;
    const fShader = /* glsl */ `
      uniform float uTime;
      varying vec2 vXZ;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        float dist = length(vXZ);
        if (dist > 87.5) discard;

        // 2方向の波紋が干渉して水底に落ちる繊細なコースティクス網目
        float c1 = 1.0 - abs(noise2(vXZ * 0.34 + vec2(uTime * 0.36, -uTime * 0.28)) * 2.0 - 1.0);
        float c2 = 1.0 - abs(noise2(vXZ * 0.48 - vec2(uTime * 0.26,  uTime * 0.38)) * 2.0 - 1.0);
        float net = pow(max(0.0, c1 * c2), 2.8);
        float skyPool = exp(-dist * dist * 0.00072);

        // ブルームを絶対に誘発しない控えめで美しい淡青網目
        vec3 col = vec3(0.18, 0.56, 0.70);
        float alpha = net * (0.10 + skyPool * 0.24);
        gl_FragColor = vec4(col, alpha);
      }
    `;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: vShader,
      fragmentShader: fShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const geo = new THREE.PlaneGeometry(180, 180);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -0.95;
    this.causticsMat = mat;
    this.causticsMesh = mesh;
    this.group.add(mesh);
  }

  /**
   * ガラスのように透き通る地下湖水面シェーダー（v48：白濁・ブルーム白飛びを完全根絶！）
   * - 真下を見下ろしたときの不透明度は 0.14〜0.24 の極高透明 → 水底の苔石・沈み岩・コースティクスがくっきり透ける！
   * - 浅い視線角度だけフレネル反射で澄んだ青空とクリスタル色を映す
   */
  _buildTransparentCrystalWaterSurface() {
    const vertexShader = /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `;
    const fragmentShader = /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        float dist = length(xz);
        if (dist > 89.5) discard;

        // 細かいさざ波の法線揺らぎ（光のキラメキ＆繊細な波紋用）
        float n1 = noise2(xz * 0.32 + vec2(uTime * 0.42, -uTime * 0.30));
        float n2 = noise2(xz * 0.72 + vec2(-uTime * 0.52, uTime * 0.44));
        float n3 = noise2(xz * 1.45 + vec2(uTime * 0.78, uTime * 0.62));
        float ripple = n1 * 0.50 + n2 * 0.35 + n3 * 0.15;

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // 波の凹凸でフレネル角をわずかに揺らし、本物の揺らぐ水面反射を再現
        float ndv = clamp(viewDir.y + (ripple - 0.5) * 0.12, 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 3.6);

        float skySpot = exp(-dist * dist * 0.00075);
        float sideMix = smoothstep(-45.0, 45.0, xz.x);

        // 透明な泉の深いティール＆澄んだ青空フレネル反射（RGBを0.72以下に抑えてブルーム白飛び0%！）
        vec3 waterTint = mix(vec3(0.05, 0.24, 0.34), vec3(0.08, 0.38, 0.48), skySpot * 0.8 + ripple * 0.2);
        vec3 skyRefl   = mix(vec3(0.32, 0.64, 0.78), vec3(0.50, 0.46, 0.74), sideMix * 0.32);

        // 中央島の岸際・4噴気孔・滝壺の繊細な白波リング（控えめに縁取る）
        float islandFoam = smoothstep(1.9, 0.0, abs(length(xz) - 9.4)) * (0.35 + 0.65 * n3);
        float padDist = min(
          min(length(xz - vec2( 24.0, 0.0)), length(xz - vec2(-24.0, 0.0))),
          min(length(xz - vec2(0.0,  24.0)), length(xz - vec2(0.0, -24.0)))
        );
        float padRing = smoothstep(5.6, 3.6, padDist) * (0.25 + 0.45 * (sin(padDist * 2.2 - uTime * 4.8) * 0.5 + 0.5));
        float fallDist = min(
          min(length(xz - vec2( 23.4, -66.2)), length(xz - vec2(-23.4,  66.2))),
          min(length(xz - vec2(-66.2, -23.4)), length(xz - vec2( 66.2,  23.4)))
        );
        float fallFoam = smoothstep(8.5, 1.8, fallDist) * (0.35 + 0.65 * n2);
        float foam = clamp(islandFoam * 0.52 + padRing * 0.36 + fallFoam * 0.72, 0.0, 0.85);

        // さざ波の細かな煌めきハイライト
        float glint = smoothstep(0.76, 0.95, ripple) * (0.14 + skySpot * 0.22);

        vec3 col = mix(waterTint, skyRefl, fresnel * 0.82);
        col += vec3(0.34, 0.58, 0.68) * glint;
        col = mix(col, vec3(0.64, 0.78, 0.84), foam * 0.68);
        col = clamp(col, vec3(0.0), vec3(0.72));

        // 透き通る高透明アルファ：見下ろし 0.14〜0.22 / 遠景フレネル最大 0.58！
        float alpha = clamp(0.14 + (1.0 - skySpot) * 0.08 + fresnel * 0.42 + foam * 0.30 + glint * 0.12, 0.14, 0.64);
        gl_FragColor = vec4(col, alpha);
      }
    `;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(184, 184);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.45;
    this.waterMat = mat;
    this.group.add(mesh);
  }

  _buildColossalWaterfalls(sources) {
    const perFall = 72;
    const total = sources.length * perFall;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.waterfallMesh = new THREE.InstancedMesh(geo, mat, total);
    this.waterfallMesh.frustumCulled = false;

    const col = new THREE.Color();
    let idx = 0;

    sources.forEach((src) => {
      for (let i = 0; i < perFall; i++) {
        const isSpray = i >= perFall - 18;
        this.waterfallParticles.push({
          index: idx,
          src,
          isSpray,
          phase: Math.random(),
          speed: isSpray ? 0.50 + Math.random() * 0.45 : 0.22 + Math.random() * 0.14,
          offsetX: (Math.random() - 0.5) * src.width,
          offsetZ: (Math.random() - 0.5) * 1.8,
          size: isSpray ? 1.3 + Math.random() * 1.5 : 0.85 + Math.random() * 0.9,
        });
        col.setHex(isSpray ? 0xbce8f7 : (i % 3 === 0 ? 0xa5e3f7 : 0x5ab8db));
        this.waterfallMesh.setColorAt(idx, col);
        idx++;
      }
    });

    if (this.waterfallMesh.instanceColor) this.waterfallMesh.instanceColor.needsUpdate = true;
    this.group.add(this.waterfallMesh);
    this._updateWaterfalls(0);
  }

  _updateWaterfalls(dt) {
    if (!this.waterfallMesh) return;
    const dummy = this._animDummy;
    for (let i = 0; i < this.waterfallParticles.length; i++) {
      const p = this.waterfallParticles[i];
      p.phase = (p.phase + p.speed * dt) % 1.0;

      if (p.isSpray) {
        const t = p.phase;
        const spread = 1.0 + t * 3.0;
        dummy.position.set(
          p.src.x + p.src.outX + p.offsetX * spread,
          p.src.yBot + t * 6.2,
          p.src.z + p.src.outZ + p.offsetZ * spread
        );
        const s = p.size * Math.sin(t * Math.PI);
        dummy.scale.set(s, s, s);
      } else {
        const t = p.phase;
        const fallT = t * t * 0.55 + t * 0.45;
        const py = THREE.MathUtils.lerp(p.src.yTop, p.src.yBot, fallT);
        const arc = Math.sin(t * Math.PI * 0.5);
        dummy.position.set(
          p.src.x + p.offsetX + p.src.outX * arc,
          py,
          p.src.z + p.offsetZ + p.src.outZ * arc
        );
        dummy.scale.set(p.size, p.size * (2.4 + t * 2.8), p.size);
      }
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.waterfallMesh.setMatrixAt(p.index, dummy.matrix);
    }
    this.waterfallMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * 透明感のある繊細な上昇気流ビジュアル（v48：輪郭フレネルフェードで「硬い筒のエッジ」を100%消去！）
   */
  _buildDelicateUpdraftVisuals() {
    const vShader = /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `;
    const fShader = /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        // 強い視線輪郭フェード：円柱の左右の境界エッジが完全に空気へ溶け込む！
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rimFade = pow(abs(dot(normalize(vWorldNormal), viewDir)), 2.6);

        // 細く繊細な2重の螺旋風筋のみ浮かび上がらせ、残りは完全透明に！
        float s1 = sin(vUv.x * 18.8495 - vUv.y * 22.0 - uTime * 7.2 + uSeed) * 0.5 + 0.5;
        float s2 = sin(vUv.x * 12.5663 - vUv.y * 14.0 - uTime * 5.0 - uSeed * 1.4) * 0.5 + 0.5;
        float ribbon = smoothstep(0.76, 0.98, s1) * 0.72 + smoothstep(0.80, 0.98, s2) * 0.48;
        float vFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.25, vUv.y);

        vec3 col = mix(vec3(0.24, 0.68, 0.84), vec3(0.62, 0.86, 0.94), ribbon);
        float alpha = (0.015 + ribbon * 0.18) * rimFade * vFade;
        gl_FragColor = vec4(col, alpha);
      }
    `;

    this.updraftZones.forEach((z, idx) => {
      const cylGeo = new THREE.CylinderGeometry(2.8, 3.8, 34.0, 24, 1, true);
      const cylMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSeed: { value: idx * 2.17 } },
        vertexShader: vShader,
        fragmentShader: fShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const cylMesh = new THREE.Mesh(cylGeo, cylMat);
      cylMesh.position.set(z.x, 17.5, z.z);
      this.updraftMaterials.push(cylMat);
      this.updraftMeshes.push(cylMesh);
      this.group.add(cylMesh);
    });

    // 繊細な水霧・風粒（サイズを小さく透明感を高めて上品に！）
    const perZone = 28;
    const total = this.updraftZones.length * perZone;
    const mGeo = new THREE.BoxGeometry(1, 1, 1);
    const mMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.updraftMoteMesh = new THREE.InstancedMesh(mGeo, mMat, total);
    this.updraftMoteMesh.frustumCulled = false;

    const col = new THREE.Color();
    let idx = 0;
    this.updraftZones.forEach((z) => {
      for (let i = 0; i < perZone; i++) {
        this.updraftMotes.push({
          index: idx,
          cx: z.x,
          cz: z.z,
          phase: Math.random(),
          speed: 0.38 + Math.random() * 0.28,
          angOff: Math.random() * Math.PI * 2,
          rad: 1.2 + Math.random() * 2.6,
          size: 0.10 + Math.random() * 0.14,
        });
        col.setHex(i % 2 === 0 ? 0xa5e8f8 : 0x38bdf8);
        this.updraftMoteMesh.setColorAt(idx, col);
        idx++;
      }
    });
    if (this.updraftMoteMesh.instanceColor) this.updraftMoteMesh.instanceColor.needsUpdate = true;
    this.group.add(this.updraftMoteMesh);
    this._updateUpdraftMotes(0);
  }

  _updateUpdraftMotes(dt) {
    if (!this.updraftMoteMesh || !this.updraftMoteMesh.visible) return;
    const dummy = this._animDummy;
    for (let i = 0; i < this.updraftMotes.length; i++) {
      const m = this.updraftMotes[i];
      m.phase = (m.phase + m.speed * dt) % 1.0;
      const t = m.phase;
      const ang = m.angOff + t * 11.5;
      const rad = m.rad * (1.0 - t * 0.22);
      const y = 0.6 + t * 34.0;
      const sc = m.size * Math.sin(t * Math.PI);
      dummy.position.set(m.cx + Math.cos(ang) * rad, y, m.cz + Math.sin(ang) * rad);
      dummy.rotation.set(t * 4, ang, 0);
      dummy.scale.set(sc, sc * 3.4, sc);
      dummy.updateMatrix();
      this.updraftMoteMesh.setMatrixAt(m.index, dummy.matrix);
    }
    this.updraftMoteMesh.instanceMatrix.needsUpdate = true;
  }

  _buildSkylightClouds() {
    const blocks = [];
    for (let i = 0; i < 28; i++) {
      const a = hash3(i, 2.3, 6.1) * Math.PI * 2;
      const r = hash3(i, 5.1, 3.7) * 64.0;
      blocks.push({
        baseX: Math.cos(a) * r,
        baseY: 122.0 + hash3(i, 7.7, 1.9) * 16.0,
        baseZ: Math.sin(a) * r,
        w: 13.0 + hash3(i, 1.4, 8.2) * 16.0,
        h: 2.6 + hash3(i, 4.4, 2.8) * 3.0,
        d: 11.0 + hash3(i, 3.9, 5.5) * 14.0,
        speed: 0.35 + hash3(i, 8.2, 4.1) * 0.55,
        phase: hash3(i, 9.1, 2.2) * 6.28,
        col: i % 2 === 0 ? 0xe8f6ff : 0xccecfc,
      });
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.cloudMesh = new THREE.InstancedMesh(geo, mat, blocks.length);
    this.cloudMesh.frustumCulled = false;
    const col = new THREE.Color();
    blocks.forEach((b, i) => {
      col.setHex(b.col);
      this.cloudMesh.setColorAt(i, col);
    });
    if (this.cloudMesh.instanceColor) this.cloudMesh.instanceColor.needsUpdate = true;
    this.cloudBlocks = blocks;
    this.group.add(this.cloudMesh);
    this._updateSkylightClouds(0);
  }

  _updateSkylightClouds(elapsed) {
    if (!this.cloudMesh) return;
    const dummy = this._animDummy;
    for (let i = 0; i < this.cloudBlocks.length; i++) {
      const b = this.cloudBlocks[i];
      dummy.position.set(
        b.baseX + Math.sin(elapsed * 0.045 * b.speed + b.phase) * 16.0,
        b.baseY,
        b.baseZ + Math.cos(elapsed * 0.04 * b.speed + b.phase) * 9.0
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  _buildSkylightGodRays() {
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
      uniform float uSeed;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(abs(dot(normalize(vWorldNormal), viewDir)), 1.75);
        float vFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        float streak = 0.66 + 0.34 * sin(vUv.x * 26.0 + uSeed + uTime * 0.50);
        float shimmer = 0.88 + 0.12 * sin(uTime * 1.1 + uSeed * 2.1);
        float alpha = fresnel * vFade * streak * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `;

    const rays = [
      { x:   0.0, z:   0.0, rTop: 13.0, rBot: 23.5, h: 98, op: 0.13, col: 0xbfefff },
      { x:  12.0, z:  -9.0, rTop:  7.8, rBot: 14.0, h: 98, op: 0.11, col: 0x99e0fc },
      { x: -12.5, z:   9.5, rTop:  7.8, rBot: 14.0, h: 98, op: 0.11, col: 0xc2f1ff },
      { x:  -9.5, z: -12.0, rTop:  6.2, rBot: 11.8, h: 96, op: 0.10, col: 0x8be9f7 },
      { x:   9.8, z:  11.5, rTop:  6.2, rBot: 11.8, h: 96, op: 0.10, col: 0x99e0fc },
      { x:  19.5, z:   2.5, rTop:  4.8, rBot:  9.4, h: 94, op: 0.08, col: 0xb2eff8 },
      { x: -19.5, z:  -3.0, rTop:  4.8, rBot:  9.4, h: 94, op: 0.08, col: 0xbfe9fc },
    ];

    rays.forEach((rc, idx) => {
      const geo = new THREE.CylinderGeometry(rc.rTop, rc.rBot, rc.h, 18, 1, true);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: idx * 2.31 },
          uOpacity: { value: rc.op },
          uColor: { value: new THREE.Color(rc.col) },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(rc.x, 47.0, rc.z);
      mesh.rotation.set(0.10, 0, -0.14);
      this.godRayMaterials.push(mat);
      this.godRayMeshes.push(mesh);
      this.group.add(mesh);
    });
  }

  _buildSparkleMotes() {
    const count = 280;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparkleMesh = new THREE.InstancedMesh(geo, mat, count);
    this.sparkleMesh.frustumCulled = false;

    const palette = [0xd8f5ff, 0x99e8fc, 0x67e8f9, 0x38bdf8, 0xd8b4fe];
    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const ang = hash3(i, 1.1, 3.3) * Math.PI * 2;
      const rad = Math.sqrt(hash3(i, 4.7, 2.9)) * 78.0;
      const yBase = 2.0 + hash3(i, 7.1, 5.5) * 70.0;
      this.sparkleParticles.push({
        x: Math.cos(ang) * rad,
        y: yBase,
        z: Math.sin(ang) * rad,
        phase: hash3(i, 9.3, 1.7) * 6.28,
        speed: 0.55 + hash3(i, 2.5, 8.1) * 1.25,
        driftR: 1.0 + hash3(i, 6.2, 4.4) * 1.8,
        baseSize: 0.11 + hash3(i, 3.8, 7.9) * 0.18,
      });
      col.setHex(palette[i % palette.length]);
      this.sparkleMesh.setColorAt(i, col);
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    this.group.add(this.sparkleMesh);
    this._updateSparkleMotes(0);
  }

  _updateSparkleMotes(elapsed) {
    if (!this.sparkleMesh || !this.sparkleMesh.visible) return;
    const dummy = this._animDummy;
    for (let i = 0; i < this.sparkleParticles.length; i++) {
      const sp = this.sparkleParticles[i];
      const twinkle = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * sp.speed * 2.3 + sp.phase), 2.0);
      const s = sp.baseSize * twinkle;
      dummy.position.set(
        sp.x + Math.sin(elapsed * 0.42 * sp.speed + sp.phase) * sp.driftR,
        sp.y + Math.sin(elapsed * 0.60 * sp.speed + sp.phase * 1.4) * 1.5,
        sp.z + Math.cos(elapsed * 0.40 * sp.speed + sp.phase) * sp.driftR
      );
      dummy.rotation.set(elapsed * sp.speed, elapsed * sp.speed * 1.3, sp.phase);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      this.sparkleMesh.setMatrixAt(i, dummy.matrix);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
  }

  _addCrystalCluster(batch, x, y, z, scale = 1.0, hexColor = 0x0ea5e9, seed = 1) {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + hash3(seed, i, 1.7) * 0.9;
      const tilt = 0.18 + (i % 3) * 0.20;
      const len = (1.1 + hash3(seed, i, 4.2) * 1.2) * scale;
      const thick = (0.24 + hash3(seed, i, 7.5) * 0.16) * scale;
      const offR = i === 0 ? 0 : 0.32 * scale;
      const px = x + Math.cos(ang) * offR;
      const pz = z + Math.sin(ang) * offR;
      const py = y + len * 0.42;
      // 白飛びを防ぐ深めの宝石グラデーション配色
      batch.addOriented(
        px, py, pz,
        thick, len, thick,
        hexColor,
        i === 0 ? 1.04 : (0.76 + (i % 3) * 0.08),
        Math.sin(ang) * tilt,
        ang,
        -Math.cos(ang) * tilt
      );
    }
  }

  _addHangingVines(vineBatch, x, topY, z, maxLen, count, seed) {
    for (let i = 0; i < count; i++) {
      const ox = (hash3(seed, i, 1.3) - 0.5) * 4.0;
      const oz = (hash3(seed, i, 2.9) - 0.5) * 4.0;
      const len = maxLen * (0.55 + hash3(seed, i, 5.1) * 0.55);
      const segs = Math.max(3, Math.round(len / 2.4));
      const segH = len / segs;
      for (let s = 0; s < segs; s++) {
        const py = topY - (s + 0.5) * segH;
        const w = Math.max(0.20, 0.38 - s * 0.032);
        vineBatch.add(
          x + ox + Math.sin(s + seed) * 0.20,
          py,
          z + oz + Math.cos(s + seed) * 0.20,
          w,
          segH + 0.08,
          w,
          pick(CAVERN_MOSS_PALETTE, s * 0.4 + seed),
          0.82 + (1 - s / segs) * 0.18
        );
      }
    }
  }

  /**
   * 高透明・2層クリスタル結晶＋提案B「角度依存フレネルリム光（ガラス縁のキラメキ）」
   * - 描画負荷の重い transmission パスを使わず、極透明ガラス外殻(opacity 0.34)＋内部の細い結晶芯(opacity 0.56)＋フレネル縁光で
   *   背後の岩肌や水面が透けつつ宝石らしい立体感と輪郭のキラメキを60fpsで両立！
   */
  _buildGemCrystalMesh(batch, emissiveHex, emissiveIntensity, rimHex = 0x8be9fd) {
    const count = batch.items.length;
    if (count === 0) return null;

    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);

    // 1. 内部の淡い結晶コア（太さ0.38倍・高さ0.78倍：透明外殻の奥に柔らかな光が宿る！）
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: emissiveHex,
      emissiveIntensity: emissiveIntensity * 0.92,
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const coreMesh = new THREE.InstancedMesh(geo, coreMat, count);
    coreMesh.castShadow = false;
    coreMesh.receiveShadow = false;
    coreMesh.frustumCulled = false;
    coreMesh.renderOrder = 1;

    // 2. 外殻（極透明ガラス結晶層：clearcoat光沢＋opacity 0.34で背景がくっきり透ける！）
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: emissiveHex,
      emissiveIntensity: emissiveIntensity * 0.24,
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shellMesh = new THREE.InstancedMesh(geo, shellMat, count);
    shellMesh.castShadow = false;
    shellMesh.receiveShadow = false;
    shellMesh.frustumCulled = false;
    shellMesh.renderOrder = 2;

    // 3. 提案B：視線角度依存のフレネルリム光（透明度が高くても結晶のエッジと多面カットが美しく際立つ！）
    const rimColor = new THREE.Color(rimHex).multiplyScalar(0.76);
    const rimMat = new THREE.ShaderMaterial({
      uniforms: {
        uRimColor: { value: rimColor },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 localPos = vec4(position, 1.0);
          vec3 localNormal = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            localNormal = mat3(instanceMatrix) * localNormal;
          #endif
          vec4 worldPos = modelMatrix * localPos;
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uRimColor;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float ndv = abs(dot(normalize(vWorldNormal), viewDir));
          float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.7);
          float alpha = fresnel * 0.56;
          gl_FragColor = vec4(uRimColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const rimMesh = new THREE.InstancedMesh(geo, rimMat, count);
    rimMesh.castShadow = false;
    rimMesh.receiveShadow = false;
    rimMesh.frustumCulled = false;
    rimMesh.renderOrder = 3;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const it = batch.items[i];
      col.setRGB(it.r, it.g, it.b);

      // 外殻
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      shellMesh.setMatrixAt(i, dummy.matrix);
      shellMesh.setColorAt(i, col);

      // 提案B：わずかに外側のリムシェル
      dummy.scale.set(it.sx * 1.02, it.sy * 1.01, it.sz * 1.02);
      dummy.updateMatrix();
      rimMesh.setMatrixAt(i, dummy.matrix);

      // 内部結晶コア
      dummy.scale.set(it.sx * 0.38, it.sy * 0.78, it.sz * 0.38);
      dummy.updateMatrix();
      coreMesh.setMatrixAt(i, dummy.matrix);
      coreMesh.setColorAt(i, col);
    }

    coreMesh.instanceMatrix.needsUpdate = true;
    shellMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    if (coreMesh.instanceColor) coreMesh.instanceColor.needsUpdate = true;
    if (shellMesh.instanceColor) shellMesh.instanceColor.needsUpdate = true;

    group.add(coreMesh, shellMesh, rimMesh);
    return group;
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
    if (this.sparkleMesh) this.sparkleMesh.visible = !isLow;
    if (this.updraftMoteMesh) this.updraftMoteMesh.visible = !isLow;
    if (this.causticsMesh) this.causticsMesh.visible = !isLow;
  }

  update(dt, elapsed, physics = null, fighters = [], vfx = null, sound = null) {
    super.update(dt, elapsed, physics, fighters, vfx, sound);

    if (this.waterMat) this.waterMat.uniforms.uTime.value = elapsed;
    if (this.causticsMat) this.causticsMat.uniforms.uTime.value = elapsed;
    this._updateWaterfalls(dt);
    this._updateSkylightClouds(elapsed);

    for (let i = 0; i < this.updraftMaterials.length; i++) {
      this.updraftMaterials[i].uniforms.uTime.value = elapsed;
    }
    if (this._quality !== 'low') {
      this._updateUpdraftMotes(dt);
      for (let i = 0; i < this.godRayMaterials.length; i++) {
        this.godRayMaterials[i].uniforms.uTime.value = elapsed;
      }
      this._updateSparkleMotes(elapsed);
    }

    if (fighters && fighters.length > 0) {
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f || f.hp <= 0) continue;

        // 4箇所の独立クリスタル上昇気流（案①：高度約34mでふわりと頂点・天井には絶対届かない＋しゃがみ途中離脱対応）
        if (!f.isSlamDiving && !f.isFireFlying && !f.isHookReeling && !f.isCrouchHeld) {
          let inUpdraft = false;
          for (let uz = 0; uz < this.updraftZones.length; uz++) {
            const z = this.updraftZones[uz];
            if (f.position.y > z.maxY) continue;
            const dx = f.position.x - z.x;
            const dz = f.position.z - z.z;
            if (dx * dx + dz * dz <= z.radius * z.radius) {
              inUpdraft = true;
              f.onGround = false;
              f.isSliding = false;
              f.doubleJumpAvailable = true;
              f.hoverTimer = 0;
              // 頂点（maxY=33m）に近づくほど上昇速度を滑らかに減衰（上限付きで天井衝突バグを根絶！）
              const hFrac = THREE.MathUtils.clamp((z.maxY - f.position.y) / 10.0, 0.0, 1.0);
              const targetVy = z.liftSpeed * (0.38 + 0.62 * hFrac);
              if (f.velocity.y < targetVy) {
                f.velocity.y = Math.min(targetVy, f.velocity.y + 46.0 * dt);
              } else {
                f.velocity.y = Math.max(targetVy, f.velocity.y - 24.0 * dt);
              }
              break;
            }
          }

          const prevSoundCd = this._updraftSoundTimers.get(f.id) || 0;
          if (inUpdraft) {
            if (prevSoundCd <= 0) {
              this._updraftSoundTimers.set(f.id, 0.85);
              if (f.isLocalPlayer && sound && sound.playUpdraft) sound.playUpdraft();
              if (vfx) {
                vfx.spawnShockRing(f.position.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3(0, 1, 0), 0x67e8f9, 0.4, 3.6, 0.28);
                vfx.spawnSparks(f.position.clone().add(new THREE.Vector3(0, 0.7, 0)), 0xdff8ff, 7, 8.5, 0.10, 9.5);
              }
            } else {
              this._updraftSoundTimers.set(f.id, prevSoundCd - dt);
            }
          } else if (prevSoundCd > 0) {
            this._updraftSoundTimers.set(f.id, Math.max(0, prevSoundCd - dt));
          }
        }

        // 足首水位（y=0.45）の地下湖を走行中の水しぶき
        if (vfx && this._quality !== 'low' && f.onGround && f.position.y <= 0.75) {
          const hSpd = Math.hypot(f.velocity.x, f.velocity.z);
          if (hSpd >= 3.0) {
            const prevT = this._splashTimers.get(f.id) || 0;
            const nextT = prevT - dt;
            if (nextT <= 0) {
              this._splashTimers.set(f.id, 0.12);
              const splashPos = new THREE.Vector3(f.position.x, 0.48, f.position.z);
              vfx.spawnSparks(splashPos, 0xdff8ff, 4, 5.2, 0.09, 9.0);
              vfx.spawnSparks(splashPos, 0x38bdf8, 3, 4.2, 0.08, 8.0);
            } else {
              this._splashTimers.set(f.id, nextT);
            }
          }
        }
      }
    }
  }
}
