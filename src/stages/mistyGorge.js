import * as THREE from 'three';
import { StageBase } from './StageBase.js';
import { VoxelBatch, fbm2, hash3, valueNoise3 } from './VoxelSculptor.js';

const ROCK_PALETTE = [0x343d42, 0x3e484e, 0x2c3439, 0x49545b, 0x374147];
const MOSS_PALETTE = [0x2a4829, 0x355a32, 0x223b22, 0x416b3b, 0x2f502d];
const STONE_PALETTE = [0x4b555a, 0x566166, 0x414a4e, 0x606b70];
const PEAK_PALETTE = [0x4b5a63, 0x566670, 0x425059, 0x62737e];
const BARK_PALETTE = [0x3b2a1f, 0x483426, 0x2e2017];
const PINE_PALETTE = [0x1f3624, 0x28452d, 0x1a2d1e, 0x315236];

function pick(palette, seed) {
  const idx = Math.abs(Math.floor(seed * palette.length * 17.3)) % palette.length;
  return palette[idx];
}

/**
 * ステージ：霧峡の古代聖域（v11：開放型パノラマ高層4方向対称）
 * - 外周の14m囲い城壁と中央1層の圧迫内壁・密集階段を完全撤廃し、360度空と渓谷が抜ける開放設計へ刷新
 * - 中央：36m四方の広大な開放広場（Y=6.5m）＋天井高11.5mの大吹き抜け空中回廊（Y=18.0m）＋天空祭壇（Y=28.0m）
 * - 壁キック動線：視界を塞がない「羽根型ウォールラン独立壁（間隔21m・千鳥配置）」と4隅岩塔群を配置
 *   （縦に積まれた同壁ブロック群に同一 wallGroupId を割り当て、3秒制限＆他壁リセットを厳密に機能させる）
 */
export class MistyGorgeStage extends StageBase {
  constructor() {
    super(
      'misty_gorge',
      '霧峡の古代聖域（開放高層・四方対称）',
      '囲いのない360度パノラマ渓谷と大吹き抜け天空神殿。羽根型ウォールラン壁を飛び移りながら戦う開放型1v1アリーナ。'
    );
    this.waterfallMesh = null;
    this.waterfallParticles = [];
    this.cloudMesh = null;
    this.cloudBlocks = [];
    this.godRayMaterials = [];
    this.godRayMeshes = [];
    this.sunMotes = null;
    this.skyLight = null;
    this._quality = 'high';
    this._animDummy = new THREE.Object3D();
  }

  build(scene, physics, texFactory) {
    this.group = new THREE.Group();
    this.animatedLights = [];
    this.animatedMeshes = [];
    this.destructibles = [];
    this.collapseQueue = [];
    this.waterfallParticles = [];
    this.cloudBlocks = [];
    this.godRayMaterials = [];
    this.sunMotes = null;

    // 開放感と遠景パノラマが映える澄んだ高地曇天フォグ
    scene.background = new THREE.Color(0x738899);
    scene.fog = new THREE.FogExp2(0x8297a6, 0.0031);

    this._buildAtmosphereAndLighting();

    const mainBatch = new VoxelBatch();
    const bgBatch = new VoxelBatch();

    // =========================================================================
    // 1. 中央エリア：大開放広場（Y=6.5m）＋大吹き抜け空中回廊（Y=18.0m）＋天空祭壇（Y=28.0m）
    // =========================================================================
    // 1-A. 中央神殿の広大な開放広場（36m × 36m、内壁や密集階段を撤去して走り抜け自在に！）
    this._sculptCliffMass(physics, mainBatch, {
      x: 0, yTop: 6.08, yBottom: -22, z: 0, w: 36, d: 36,
      wallRunnable: true, topMoss: false, exposedFaces: ['+x', '-x', '+z', '-z'],
      wallGroupId: 'center_base_cliff',
    });
    this.addDestructibleFloorGrid(physics, 0, 6.08, 0, 32, 32, 6, 6, 0x566165);

    // 1-B. 四隅にそびえる4本の超重厚4段円柱（Y = 6.5 -> 18.0m、高さ11.5mの大開放吹き抜け！）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * 14.2;
        const cz = sz * 14.2;
        const colGroup = `center_corner_col_${sx}_${sz}`;
        this.addSculptedDestructible(physics, cx, 6.5 + 11.45 * 0.5, cz, 2.85, 11.45, 2.85, 'column', {
          wallRunnable: true, hp: 120, debrisColor: 0x505a5e, canCollapse: true, wallGroupId: colGroup,
        });
      }
    }

    // 1-C. 2層空中回廊（Y = 18.0m：中央に22m×22mの巨大な青空・光柱吹き抜けを残す開放リング！）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addSculptedDestructible(physics, sx * 14.2, 18.0, sz * 14.2, 6.4, 1.1, 6.4, 'ledge', {
          wallRunnable: false, hp: 115, debrisColor: 0x555f63, canCollapse: false,
        });
      }
    }
    // 2層外周の細身スカイウォーク（4辺：開放感を損なわず高所移動できる）
    for (const side of [-1, 1]) {
      for (const seg of [-5.5, 5.5]) {
        this.addSculptedDestructible(physics, seg, 18.0, side * 14.2, 10.6, 1.0, 4.4, 'bridge', {
          wallRunnable: false, hp: 90, debrisColor: 0x566165, canCollapse: false,
        });
        this.addSculptedDestructible(physics, side * 14.2, 18.0, seg, 4.4, 1.0, 10.6, 'bridge', {
          wallRunnable: false, hp: 90, debrisColor: 0x566165, canCollapse: false,
        });
      }
    }

    // 2層四隅の外側に立つ壁キック補助の空中羽根柱（4本：Y = 18.5 -> 28.0m、2層から3層へ軽快に登れる）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * 14.2;
        const cz = sz * 14.2;
        const upperColGroup = `center_upper_corner_${sx}_${sz}`;
        this.addSculptedDestructible(physics, cx, 18.55 + 9.45 * 0.5, cz, 2.35, 9.45, 2.35, 'column', {
          wallRunnable: true, hp: 95, debrisColor: 0x525d62, canCollapse: true, wallGroupId: upperColGroup,
        });
      }
    }

    // 1-D. 3層・天空祭壇（Y = 28.0m）＆頂上大円柱＋歯飾り石梁（頂点 Y = 36.8m）
    // 中央天空祭壇（10.4m × 10.4m、2×2分割）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addSculptedDestructible(physics, sx * 2.65, 28.0, sz * 2.65, 5.2, 1.05, 5.2, 'ledge', {
          wallRunnable: false, hp: 110, debrisColor: 0x5b666b, canCollapse: false,
        });
      }
    }
    // 2層外周四隅と天空祭壇を斜めではなく十字に結ぶ開放スカイブリッジ（Y = 28.0m、4本）
    for (const side of [-1, 1]) {
      this.addSculptedDestructible(physics, 0, 28.0, side * 9.8, 4.2, 0.95, 8.8, 'bridge', {
        wallRunnable: false, hp: 85, debrisColor: 0x586368, canCollapse: false,
      });
      this.addSculptedDestructible(physics, side * 9.8, 28.0, 0, 8.8, 0.95, 4.2, 'bridge', {
        wallRunnable: false, hp: 85, debrisColor: 0x586368, canCollapse: false,
      });
    }

    // 2層→3層十字ブリッジ端を支える4本の細身大円柱（Y = 18.55 -> 27.55）
    const crossCols2F = [[0, -14.2], [0, 14.2], [-14.2, 0], [14.2, 0]];
    crossCols2F.forEach(([cx, cz], i) => {
      const grp = `center_cross_col_${i}`;
      this.addSculptedDestructible(physics, cx, 18.55 + 8.95 * 0.5, cz, 2.25, 8.95, 2.25, 'column', {
        wallRunnable: true, hp: 95, debrisColor: 0x515b5f, canCollapse: true, wallGroupId: grp,
      });
    });

    // 天空祭壇の四隅を飾る4本の3段円柱＋頂上歯飾り石梁（Y = 36.8m）
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * 4.5;
        const cz = sz * 4.5;
        const crownGrp = `sky_altar_col_${sx}_${sz}`;
        this.addSculptedDestructible(physics, cx, 28.52 + 7.8 * 0.5, cz, 2.05, 7.8, 2.05, 'column', {
          wallRunnable: true, hp: 90, debrisColor: 0x545f64, canCollapse: true, wallGroupId: crownGrp,
        });
      }
    }
    this.addSculptedDestructible(physics, 0, 37.05, -4.5, 10.8, 1.45, 2.05, 'beam', { hp: 85, debrisColor: 0x5d696e, canCollapse: true });
    this.addSculptedDestructible(physics, 0, 37.05,  4.5, 10.8, 1.45, 2.05, 'beam', { hp: 85, debrisColor: 0x5d696e, canCollapse: true });
    this.addSculptedDestructible(physics, -4.5, 37.05, 0, 2.05, 1.45, 6.8, 'beam', { hp: 85, debrisColor: 0x5d696e, canCollapse: true });
    this.addSculptedDestructible(physics,  4.5, 37.05, 0, 2.05, 1.45, 6.8, 'beam', { hp: 85, debrisColor: 0x5d696e, canCollapse: true });

    // 1層・3層の古代篝火
    this.addColdBrazier(-10.8, 6.5,  10.8, 0x38bdf8);
    this.addColdBrazier( 10.8, 6.5,  10.8, 0x38bdf8);
    this.addColdBrazier(-10.8, 6.5, -10.8, 0xef4444);
    this.addColdBrazier( 10.8, 6.5, -10.8, 0xef4444);
    this.addColdBrazier(0, 28.55, 0, 0x7dd3fc);

    // =========================================================================
    // 2. 四方完全対称（南・北・西・東）：開放バルコニー＋羽根型ウォールラン壁（囲いゼロ！）
    // =========================================================================
    const cardinalDirs = [
      { dx: 0, dz: 1, name: 'south', yawToCenter: 0, flameCol: 0x38bdf8 },
      { dx: 0, dz: -1, name: 'north', yawToCenter: Math.PI, flameCol: 0xef4444 },
      { dx: -1, dz: 0, name: 'west', yawToCenter: -Math.PI * 0.5, flameCol: 0x38bdf8 },
      { dx: 1, dz: 0, name: 'east', yawToCenter: Math.PI * 0.5, flameCol: 0xef4444 },
    ];

    cardinalDirs.forEach((dir, dIdx) => {
      const { dx, dz, name, flameCol } = dir;
      const lx = -dz;
      const lz = dx;
      const alongZ = dz !== 0;

      const toWorld = (fwd, lat) => ({
        x: dx * fwd + lx * lat,
        z: dz * fwd + lz * lat,
      });

      // --- 2-A. 中央神殿への開放大階段＆橋頭堡（距離 21.5、Y = 4.0 -> 6.5） ---
      const bh = toWorld(21.5, 0);
      this._sculptCliffMass(physics, mainBatch, {
        x: bh.x, yTop: 4.0, yBottom: -22, z: bh.z,
        w: alongZ ? 12.0 : 7.0,
        d: alongZ ? 7.0 : 12.0,
        wallRunnable: true, topMoss: true,
        exposedFaces: ['+x', '-x', '+z', '-z'],
        wallGroupId: `bridgehead_${name}`,
      });
      const stStart = toWorld(23.5, 0);
      this.addSculptedStairs(physics, mainBatch, stStart.x, 4.0, stStart.z, 7.6, 2.5, 5.6, -dx, -dz);

      // --- 2-B. 広々とした渓谷を渡る中央石橋（距離 25m -> 46m、Y = 4.0m）＋開放中継島 ---
      const midIsl = toWorld(35.5, 0);
      this._sculptCliffMass(physics, mainBatch, {
        x: midIsl.x, yTop: 4.0, yBottom: -22, z: midIsl.z,
        w: alongZ ? 10.6 : 8.4,
        d: alongZ ? 8.4 : 10.6,
        wallRunnable: true, topMoss: true,
        exposedFaces: ['+x', '-x', '+z', '-z'],
        wallGroupId: `mid_island_${name}`,
      });
      // 中継島は中央を完全に開け、両脇に細身の破壊可能円柱2本だけ立てて視界を阻害しない
      for (const side of [-1, 1]) {
        const mc = toWorld(35.5, side * 4.2);
        const mcGrp = `mid_col_${name}_${side}`;
        this.addSculptedDestructible(physics, mc.x, 4.0 + 3.0, mc.z, 1.9, 6.0, 1.9, 'column', {
          wallRunnable: true, hp: 90, debrisColor: 0x505a5e, canCollapse: true, wallGroupId: mcGrp,
        });
      }

      for (const bDist of [27.0, 30.4, 40.6, 44.0]) {
        const bp = toWorld(bDist, 0);
        this.addSculptedDestructible(
          physics, bp.x, 3.5, bp.z,
          alongZ ? 6.0 : 3.5, 1.0, alongZ ? 3.5 : 6.0,
          'bridge', { wallRunnable: false, hp: 90, debrisColor: 0x555f63, canCollapse: false }
        );
      }

      // --- 2-C. ★視線を一切塞がない「千鳥配置・羽根型ウォールラン独立壁」（左右幅21mの大開放空間！） ---
      // 進行方向と平行に開いた独立壁（幅11m・高さ13.6m）を左右±11.5mに千鳥配置：
      // S字に壁キックで飛び移れば3.0秒タイマーが連続リセットされ、開放空間のまま一気に中央2層(Y=18m)へ飛べる！
      const wingSpecs = [
        { fwd: 27.5, lat: -11.5, tag: 'inner_L' },
        { fwd: 38.0, lat:  11.5, tag: 'outer_R' },
      ];
      wingSpecs.forEach((ws) => {
        const wp = toWorld(ws.fwd, ws.lat);
        const wingGrp = `wing_wall_${name}_${ws.tag}`;
        // 小さな岩盤基礎（不壊）
        this._sculptCliffMass(physics, mainBatch, {
          x: wp.x, yTop: 2.8, yBottom: -22, z: wp.z,
          w: alongZ ? 2.2 : 11.2,
          d: alongZ ? 11.2 : 2.2,
          wallRunnable: true, topMoss: false,
          exposedFaces: ['+x', '-x', '+z', '-z'],
          wallGroupId: wingGrp,
        });
        // 継ぎ目のない1枚の穿孔対応ウォールラン高壁（Y = 2.8 -> 16.4m、レーザーで当たった箇所だけ丸く穴が開く）
        this.addSculptedDestructible(
          physics, wp.x, 2.8 + 13.6 * 0.5, wp.z,
          alongZ ? 1.75 : 10.8, 13.6, alongZ ? 10.8 : 1.75,
          'wall', { wallRunnable: true, hp: 95, debrisColor: 0x4d575b, canCollapse: true, wallGroupId: wingGrp }
        );
      });

      // v18: スポーン〜中央正面の上空浮遊足場（Y=16.2m・8本）を撤去し、開幕視界と空の開放感を向上

      // --- 2-D. 360度パノラマが抜ける開放外周バルコニー（距離 46m -> 64m、背後の14m城壁を完全撤去！） ---
      const bal = toWorld(55.0, 0);
      this._sculptCliffMass(physics, mainBatch, {
        x: bal.x, yTop: 3.58, yBottom: -22, z: bal.z,
        w: alongZ ? 34.0 : 18.0,
        d: alongZ ? 18.0 : 34.0,
        wallRunnable: true, topMoss: false,
        exposedFaces: ['+x', '-x', '+z', '-z'],
        wallGroupId: `balcony_base_${name}`,
      });
      const floorCenter = toWorld(54.5, 0);
      this.addDestructibleFloorGrid(
        physics, floorCenter.x, 3.58, floorCenter.z,
        alongZ ? 28.0 : 14.0, alongZ ? 14.0 : 28.0,
        alongZ ? 4 : 3, alongZ ? 3 : 4, 0x525d61
      );

      // 谷側張り出し岩棚＆ツタ
      for (const lat of [-10.5, 10.5]) {
        const lp = toWorld(45.5, lat);
        this.addSculptedDestructible(
          physics, lp.x, 3.5, lp.z,
          alongZ ? 5.0 : 3.2, 1.0, alongZ ? 3.2 : 5.0,
          'ledge', { hp: 90, debrisColor: 0x4c5559, canCollapse: false }
        );
        this._sculptCorbelSupportRadial(mainBatch, lp.x, 2.8, lp.z, dx, dz);
      }
      const vineBase = toWorld(46.2, 0);
      this._sculptHangingVinesDir(mainBatch, vineBase.x, 3.5, vineBase.z, lx, lz, -14, 14, 14);

      // バルコニー入口左右の開放ゲート円柱（中央の遮蔽壁を撤去し、視界と移動を一直線に解放！）
      for (const side of [-1, 1]) {
        const gCol = toWorld(48.5, side * 6.4);
        const gGrp = `gate_col_${name}_${side}`;
        this.addSculptedDestructible(
          physics, gCol.x, 4.0 + 4.5, gCol.z,
          2.25, 9.0, 2.25, 'column', { wallRunnable: true, hp: 95, debrisColor: 0x505a5e, canCollapse: true, wallGroupId: gGrp }
        );
      }

      // バルコニー左右端に「低めの開放見張り台（Y = 8.4m）」を配置（背後の水平線は完全に開けたまま！）
      for (const side of [-1, 1]) {
        const lookP = toWorld(58.5, side * 14.5);
        this._sculptCliffMass(physics, mainBatch, {
          x: lookP.x, yTop: 8.4, yBottom: -22, z: lookP.z,
          w: 7.0, d: 7.0, wallRunnable: true, topMoss: true,
          exposedFaces: ['+x', '-x', '+z', '-z'],
          wallGroupId: `lookout_${name}_${side}`,
        });
        // バルコニー(Y=4.0)→開放見張り台(Y=8.4)への開放石段
        const lsStart = toWorld(58.5, side * 7.5);
        this.addSculptedStairs(physics, mainBatch, lsStart.x, 4.0, lsStart.z, 3.6, 4.4, 3.6, lx * side, lz * side);

        // 見張り台上の1本の破壊可能古代柱（遮蔽＆壁キック足掛かり）
        const lcGrp = `lookout_col_${name}_${side}`;
        this.addSculptedDestructible(
          physics, lookP.x, 8.4 + 3.0, lookP.z,
          2.0, 6.0, 2.0, 'column', { wallRunnable: true, hp: 90, debrisColor: 0x525d62, canCollapse: true, wallGroupId: lcGrp }
        );
      }

      // バルコニー篝火＆古木の根＆見張り台脇の針葉樹
      const bp1 = toWorld(51.5, 11.2);
      const bp2 = toWorld(51.5, -11.2);
      this.addColdBrazier(bp1.x, 4.0, bp1.z, flameCol);
      this.addColdBrazier(bp2.x, 4.0, bp2.z, flameCol);

      const rootPos = toWorld(61.5, -11.5);
      this._sculptAncientRoots(mainBatch, rootPos.x, 4.0, rootPos.z, dIdx % 2 === 0 ? 1 : -1);
      const treeL = toWorld(61.0, -16.5);
      const treeR = toWorld(61.0,  16.5);
      this._sculptVoxelPine(mainBatch, treeL.x, 8.4, treeL.z, 1.1, dIdx * 7 + 1);
      this._sculptVoxelPine(mainBatch, treeR.x, 8.4, treeR.z, 1.15, dIdx * 7 + 2);
    });

    // =========================================================================
    // 3. 斜め4隅の開放スカイパルクール渓谷（岩塔＋羽根型高壁＋高空ビームで360度周回可能）
    // =========================================================================
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const seed = (sx + 2) * 5 + (sz + 2);
        const sp1Grp = `diag_spire1_${sx}_${sz}`;
        const sp2Grp = `diag_spire2_${sx}_${sz}`;

        // 2本の独立した高層天然岩塔（壁キック飛び移りで3秒リセットしながら一気にY=22mへ！）
        const p1x = sx * 29.0, p1z = sz * 41.0;
        const p2x = sx * 41.0, p2z = sz * 29.0;
        this._sculptRockSpire(physics, mainBatch, p1x, p1z, -20.0, 14.5, 4.2, seed, sp1Grp);
        this._sculptRockSpire(physics, mainBatch, p2x, p2z, -20.0, 19.5, 4.4, seed + 1, sp2Grp);
        this.addSculptedDestructible(physics, p1x, 15.8, p1z, 4.0, 2.6, 4.0, 'rock', {
          wallRunnable: true, hp: 95, debrisColor: 0x545f64, canCollapse: false, wallGroupId: sp1Grp,
        });
        this.addSculptedDestructible(physics, p2x, 20.8, p2z, 4.2, 2.6, 4.2, 'rock', {
          wallRunnable: true, hp: 95, debrisColor: 0x545f64, canCollapse: false, wallGroupId: sp2Grp,
        });

        // 外周同士を空中で繋ぐ独立ウォールラン高壁（Y = 4.0 -> 17.2m、すべて同一 wallGroupId）
        const midX = sx * 36.0;
        const midZ = sz * 36.0;
        const diagWallGrp = `diag_wall_${sx}_${sz}`;
        this._sculptCliffMass(physics, mainBatch, {
          x: midX, yTop: 4.0, yBottom: -22, z: midZ,
          w: 10.6, d: 2.6, wallRunnable: true, topMoss: false,
          exposedFaces: ['+x', '-x', '+z', '-z'],
          wallGroupId: diagWallGrp,
        });
        // 継ぎ目のない1枚の穿孔対応ウォールラン高壁（Y = 4.0 -> 17.2m）
        this.addSculptedDestructible(
          physics, midX, 4.0 + 13.2 * 0.5, midZ,
          10.2, 13.2, 1.9, 'wall', { wallRunnable: true, hp: 95, debrisColor: 0x4d575b, canCollapse: true, wallGroupId: diagWallGrp }
        );

        // 中央神殿2層(Y=18m)と斜め4隅を結ぶ高空石梁（Y = 20.5m：独立浮遊アンカー、分断時は切り離された側が落下）
        this.addSculptedDestructible(
          physics, sx * 24.5, 20.5, sz * 24.5,
          7.2, 1.15, 3.6, 'beam', { wallRunnable: false, hp: 85, debrisColor: 0x586368, canCollapse: false, isFloatingAnchor: true }
        );
      }
    }

    // =========================================================================
    // 4. 360度ボクセル背景世界（開放バルコニーから全周を見渡せる壮大な渓谷世界）
    // =========================================================================
    this._buildVoxelMountainRanges(bgBatch);
    this._buildDistantAqueduct(bgBatch, -148);
    this._buildDistantAqueduct(bgBatch,  148);
    this._buildDistantWatchtowers(bgBatch);
    this._buildVoxelRiver(bgBatch);
    this._buildSkyGlow();

    const mainMesh = mainBatch.buildMesh({
      castShadow: true,
      receiveShadow: true,
      roughness: 0.82,
      metalness: 0.06,
      useNormalMap: true,
    });
    if (mainMesh) this.group.add(mainMesh);

    const bgMesh = bgBatch.buildMesh({
      castShadow: false,
      receiveShadow: false,
      roughness: 0.92,
      metalness: 0.03,
      useNormalMap: false,
    });
    if (bgMesh) this.group.add(bgMesh);

    this._buildAnimatedWaterfalls();
    this._buildVolumetricVoxelClouds();
    this._buildGodRays();
    this._buildMistyParticles();

    // =========================================================================
    // 5. 4方向対称スポーン（1v1は南 vs 北の開放バルコニーから正面視界クリアに開幕！）
    // =========================================================================
    this.spawns = [
      { position: new THREE.Vector3(0, 4.6, 52.5), yaw: 0 },
      { position: new THREE.Vector3(0, 4.6, -52.5), yaw: Math.PI },
      { position: new THREE.Vector3(-52.5, 4.6, 0), yaw: -Math.PI * 0.5 },
      { position: new THREE.Vector3(52.5, 4.6, 0), yaw: Math.PI * 0.5 },
    ];

    this.recoveryPoints = [
      new THREE.Vector3(0, 7.0, 0),
      new THREE.Vector3(14.2, 18.8, 14.2),
      new THREE.Vector3(-14.2, 18.8, -14.2),
      new THREE.Vector3(0, 4.6, 52.0),
      new THREE.Vector3(0, 4.6, -52.0),
      new THREE.Vector3(-52.0, 4.6, 0),
      new THREE.Vector3(52.0, 4.6, 0),
      new THREE.Vector3(0, 4.6, 35.5),
      new THREE.Vector3(0, 4.6, -35.5),
      new THREE.Vector3(-35.5, 4.6, 0),
      new THREE.Vector3(35.5, 4.6, 0),
    ];

    this.aiWaypoints = [
      new THREE.Vector3(0, 7.0, 0),
      new THREE.Vector3(0, 28.8, 0),
      new THREE.Vector3(14.2, 18.8, 0),
      new THREE.Vector3(-14.2, 18.8, 0),
      new THREE.Vector3(0, 18.8, 14.2),
      new THREE.Vector3(0, 18.8, -14.2),
      new THREE.Vector3(0, 4.6, 52.0),
      new THREE.Vector3(0, 4.6, -52.0),
      new THREE.Vector3(-52.0, 4.6, 0),
      new THREE.Vector3(52.0, 4.6, 0),
    ];

    scene.add(this.group);
  }

  _buildAtmosphereAndLighting() {
    const hemi = new THREE.HemisphereLight(0xdcebf7, 0x25353c, 1.22);
    this.group.add(hemi);

    const skyLight = new THREE.DirectionalLight(0xfff6e3, 2.2);
    skyLight.position.set(34, 96, -32);
    skyLight.castShadow = true;
    skyLight.shadow.mapSize.set(2048, 2048);
    skyLight.shadow.camera.near = 12;
    skyLight.shadow.camera.far = 270;
    const d = 88;
    skyLight.shadow.camera.left = -d;
    skyLight.shadow.camera.right = d;
    skyLight.shadow.camera.top = d;
    skyLight.shadow.camera.bottom = -d;
    skyLight.shadow.bias = -0.0005;
    this.skyLight = skyLight;
    this.group.add(skyLight);

    const gorgeRim = new THREE.DirectionalLight(0x63a9cc, 0.85);
    gorgeRim.position.set(-55, 28, 60);
    this.group.add(gorgeRim);
  }

  /**
   * 空から差し込む光「ゴッドレイ（天使の梯子）」カスタムGLSLシェーダー
   * 中央の22m×22m大吹き抜けを通して広場全体へ荘厳な光柱が降り注ぐ
   */
  _buildGodRays() {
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
        float edgeFade = pow(ndotv, 2.15);

        float bottomFade = smoothstep(0.0, 0.28, vUv.y);
        float topFade = smoothstep(1.0, 0.14, vUv.y);
        float verticalFade = bottomFade * topFade;

        float angle = vUv.x * 6.2831853;
        float s1 = 0.5 + 0.5 * sin(angle * 3.0 + uTime * 0.24 + uSeed);
        float s2 = 0.5 + 0.5 * sin(angle * 7.0 - uTime * 0.19 + uSeed * 2.1);
        float s3 = 0.5 + 0.5 * sin(angle * 11.0 + vUv.y * 2.5 + uTime * 0.15);
        float streaks = 0.52 + 0.30 * s1 + 0.12 * s2 + 0.06 * s3;

        float pulse = 0.86 + 0.14 * sin(uTime * 0.45 + uSeed * 1.7);

        float alpha = edgeFade * verticalFade * streaks * pulse * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `;

    const lightDir = new THREE.Vector3(-34, -96, 32).normalize();
    const upAxis = new THREE.Vector3(0, -1, 0);
    const tiltQuat = new THREE.Quaternion().setFromUnitVectors(upAxis, lightDir);

    const raySpecs = [
      { x: 4,   y: 52, z: -4,   topR: 6.2, botR: 16.5, len: 112, intensity: 0.24, color: 0xfef8e6, seed: 1.0 },
      { x: -3,  y: 55, z: 3,    topR: 3.5, botR: 10.0, len: 106, intensity: 0.20, color: 0xe6f4ff, seed: 2.4 },
      { x: 26,  y: 56, z: 34,   topR: 4.0, botR: 12.5, len: 112, intensity: 0.16, color: 0xf2f8ff, seed: 3.7 },
      { x: -30, y: 58, z: -32,  topR: 4.5, botR: 13.5, len: 116, intensity: 0.16, color: 0xfef6e4, seed: 5.1 },
      { x: 38,  y: 54, z: -36,  topR: 3.8, botR: 11.0, len: 110, intensity: 0.15, color: 0xe8f5ff, seed: 6.3 },
      { x: -36, y: 54, z: 38,   topR: 3.8, botR: 11.5, len: 110, intensity: 0.15, color: 0xfef6e4, seed: 7.9 },
      { x: 0,   y: 68, z: -118, topR: 8.5, botR: 22.0, len: 140, intensity: 0.15, color: 0xf7fbff, seed: 9.2 },
    ];

    raySpecs.forEach((sp) => {
      const geo = new THREE.CylinderGeometry(sp.topR, sp.botR, sp.len, 24, 1, true);
      const mat = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(sp.color) },
          uIntensity: { value: sp.intensity },
          uSeed: { value: sp.seed },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(sp.x, sp.y, sp.z);
      mesh.quaternion.copy(tiltQuat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.godRayMeshes.push(mesh);
      this.godRayMaterials.push(mat);
    });

    const moteCount = 160;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * 14.5;
      motePos[i * 3] = Math.cos(ang) * rad;
      motePos[i * 3 + 1] = 7.0 + Math.random() * 34.0;
      motePos[i * 3 + 2] = Math.sin(ang) * rad;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xfff5cc,
      size: 0.28,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sunMotes = new THREE.Points(moteGeo, moteMat);
    this.group.add(this.sunMotes);
  }

  _sculptCliffMass(physics, batch, cfg) {
    const {
      x, yTop, yBottom, z, w, d,
      wallRunnable = true,
      topMoss = true,
      exposedFaces = ['+x', '-x', '+z', '-z'],
      wallGroupId = null,
    } = cfg;
    const h = yTop - yBottom;
    const cy = (yTop + yBottom) * 0.5;

    this.addPhysicsOnlyBox(physics, x, cy, z, w, h, d, wallRunnable, wallGroupId);

    const inset = 0.7;
    batch.add(x, cy - 0.25, z, Math.max(0.5, w - inset * 2), Math.max(0.5, h - 0.5), Math.max(0.5, d - inset * 2), 0x232b2f, 0.72);

    const stepXZ = 2.4;
    const nx = Math.max(2, Math.round(w / stepXZ));
    const nz = Math.max(2, Math.round(d / stepXZ));
    const cellW = w / nx;
    const cellD = d / nz;

    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const px = x - w * 0.5 + cellW * (ix + 0.5);
        const pz = z - d * 0.5 + cellD * (iz + 0.5);
        const isEdge = ix === 0 || ix === nx - 1 || iz === 0 || iz === nz - 1;
        if (!topMoss && !isEdge) continue;

        const n = fbm2(px * 0.14, pz * 0.14, 2);
        const topCol = topMoss ? pick(MOSS_PALETTE, n) : pick(ROCK_PALETTE, n);
        const thick = topMoss ? 0.45 + n * 0.3 : 0.6;
        const py = yTop - thick * 0.5 + (isEdge ? (n - 0.5) * 0.18 : 0);
        batch.add(px, py, pz, cellW * 1.06, thick, cellD * 1.06, topCol, 0.9 + n * 0.18);

        if (topMoss && hash3(px, yTop, pz) > 0.76) {
          batch.add(px + (n - 0.5) * 0.5, yTop + 0.14, pz, 0.45, 0.28, 0.45, pick(MOSS_PALETTE, n + 0.3), 1.06);
        }
      }
    }

    const stepY = 2.6;
    const stepLat = 2.5;
    const ny = Math.max(2, Math.round(h / stepY));

    const sculptFace = (face) => {
      const alongZ = face === '+x' || face === '-x';
      const sign = face === '+x' || face === '+z' ? 1 : -1;
      const faceSpan = alongZ ? d : w;
      const nLat = Math.max(2, Math.round(faceSpan / stepLat));
      const latW = faceSpan / nLat;

      for (let iy = 0; iy < ny; iy++) {
        const py = yBottom + (iy + 0.5) * (h / ny);
        const yNorm = iy / Math.max(1, ny - 1);
        const overhang = (yNorm - 0.45) * 0.9;

        for (let il = 0; il < nLat; il++) {
          const offset = -faceSpan * 0.5 + (il + 0.5) * latW;
          const wx = alongZ ? x + sign * (w * 0.5) : x + offset;
          const wz = alongZ ? z + offset : z + sign * (d * 0.5);

          const n3 = valueNoise3(wx * 0.15, py * 0.18, wz * 0.15);
          const strata = Math.sin(py * 0.52 + n3 * 2.2) * 0.52;
          const protrude = (n3 - 0.45) * 1.55 + overhang + strata;

          const thick = Math.max(0.7, 1.3 + protrude * 0.62);
          const shiftOut = protrude * 0.4;

          const bx = alongZ ? wx + sign * (shiftOut - 0.25) : wx;
          const bz = alongZ ? wz : wz + sign * (shiftOut - 0.25);
          const bw = alongZ ? thick : latW * (0.95 + n3 * 0.2);
          const bd = alongZ ? latW * (0.95 + n3 * 0.2) : thick;
          const bh = (h / ny) * (0.96 + n3 * 0.24);

          const ao = THREE.MathUtils.clamp(0.58 + yNorm * 0.28 + protrude * 0.14, 0.45, 1.12);
          const isMossLedge = yNorm > 0.72 && n3 > 0.58;
          const col = isMossLedge ? pick(MOSS_PALETTE, n3) : pick(ROCK_PALETTE, n3);

          batch.add(bx, py, bz, bw, bh, bd, col, ao);

          if (protrude > 0.6 && yNorm > 0.35 && hash3(wx, py, wz) > 0.64) {
            batch.add(bx, py + bh * 0.5 + 0.12, bz, bw * 0.7, 0.24, bd * 0.7, pick(MOSS_PALETTE, n3 + 0.2), ao * 1.08);
          }
        }
      }
    };

    exposedFaces.forEach(sculptFace);
  }

  _sculptCorbelSupportRadial(batch, x, topY, z, dx, dz) {
    const tiers = [
      { dy: -0.45, shift: 0.25, s: 2.3, h: 0.9, ao: 0.88 },
      { dy: -1.3,  shift: 0.7,  s: 1.8, h: 0.9, ao: 0.78 },
      { dy: -2.15, shift: 1.1,  s: 1.3, h: 0.95, ao: 0.68 },
      { dy: -3.0,  shift: 1.45, s: 0.9, h: 0.9, ao: 0.58 },
    ];
    tiers.forEach((t, i) => {
      const n = hash3(x, z, i * 2.1);
      batch.add(x + dx * t.shift, topY + t.dy, z + dz * t.shift, t.s, t.h, t.s, pick(ROCK_PALETTE, n), t.ao);
    });
  }

  _sculptRockSpire(physics, batch, x, z, yBottom, yTop, baseW, seed, wallGroupId = null) {
    const h = yTop - yBottom;
    this.addPhysicsOnlyBox(physics, x, (yTop + yBottom) * 0.5, z, baseW, h, baseW, true, wallGroupId);

    const stepY = 2.0;
    const layers = Math.max(4, Math.round(h / stepY));
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1);
      const py = yBottom + (i + 0.5) * (h / layers);
      const n = valueNoise3(x * 0.2, py * 0.25, z * 0.2 + seed);
      const taper = 1.18 - Math.sin(t * Math.PI) * 0.22 + (n - 0.5) * 0.24;
      const sw = baseW * taper;
      const sd = baseW * (taper + (hash3(seed, i, 3) - 0.5) * 0.22);
      const ox = (hash3(seed, i, 1) - 0.5) * 0.45;
      const oz = (hash3(seed, i, 2) - 0.5) * 0.45;
      const ao = 0.56 + t * 0.46;
      batch.add(x + ox, py, z + oz, sw, (h / layers) * 1.08, sd, pick(ROCK_PALETTE, n), ao);

      if (t > 0.45 && n > 0.56) {
        batch.add(x + ox + sw * 0.35, py + 0.45, z + oz, 0.8, 0.3, 0.95, pick(MOSS_PALETTE, n), ao * 1.1);
      }
    }
  }

  _sculptAncientRoots(batch, x, baseY, z, dirSign) {
    for (let i = 0; i < 15; i++) {
      const t = i / 14;
      const py = baseY + 6.4 - t * 6.5;
      const px = x + Math.sin(t * 4.0) * 0.65;
      const pz = z + Math.cos(t * 3.1) * 0.65 * dirSign;
      const thick = 0.56 - t * 0.14;
      batch.add(px, py, pz, thick, 0.5, thick, pick(BARK_PALETTE, t), 0.78 + (1 - t) * 0.2);

      if (i % 4 === 2) {
        for (let b = 1; b <= 5; b++) {
          const bt = b / 5;
          const bx = px + (i % 8 === 2 ? 1 : -1) * bt * 1.8;
          const by = Math.max(baseY + 0.16, py - bt * 1.6);
          const bz = pz + dirSign * bt * 1.5;
          const bThick = Math.max(0.18, 0.34 - bt * 0.14);
          batch.add(bx, by, bz, bThick, bThick, bThick, pick(BARK_PALETTE, bt + i), 0.82);
        }
      }
      if (i % 3 === 0) {
        batch.add(px + 0.26, py + 0.14, pz, 0.26, 0.22, 0.26, pick(MOSS_PALETTE, t), 0.95);
      }
    }
  }

  _sculptHangingVinesDir(batch, cx, topY, cz, lx, lz, minLat, maxLat, strands = 14) {
    for (let i = 0; i < strands; i++) {
      const t = (i + 0.5) / strands;
      const lat = minLat + (maxLat - minLat) * t + (hash3(cx, i, cz) - 0.5) * 0.5;
      const len = 5 + Math.floor(hash3(i, topY, cx + cz) * 12);
      for (let k = 0; k < len; k++) {
        const py = topY - k * 0.34;
        const sway = Math.sin(k * 0.6 + i) * 0.14;
        const vx = cx + lx * lat + sway;
        const vz = cz + lz * lat + sway * 0.5;
        const sz = k === len - 1 ? 0.16 : 0.22 + (k % 2) * 0.08;
        batch.add(vx, py, vz, sz, 0.32, sz, pick(MOSS_PALETTE, k * 0.17 + i), 0.85 + (1 - k / len) * 0.22);
      }
    }
  }

  _sculptVoxelPine(batch, x, baseY, z, scale = 1.0, seed = 1) {
    const trunkH = 3.2 * scale;
    batch.add(x, baseY + trunkH * 0.5, z, 0.7 * scale, trunkH, 0.7 * scale, pick(BARK_PALETTE, seed), 0.75);

    const tiers = [
      { dy: 2.8, w: 4.4, h: 1.5, ao: 0.76 },
      { dy: 4.2, w: 3.5, h: 1.5, ao: 0.86 },
      { dy: 5.5, w: 2.5, h: 1.4, ao: 0.96 },
      { dy: 6.7, w: 1.5, h: 1.3, ao: 1.05 },
      { dy: 7.7, w: 0.7, h: 1.0, ao: 1.12 },
    ];
    tiers.forEach((tr, idx) => {
      const ox = (hash3(seed, idx, 1) - 0.5) * 0.3 * scale;
      const oz = (hash3(seed, idx, 2) - 0.5) * 0.3 * scale;
      const col = pick(PINE_PALETTE, seed + idx * 0.23);
      batch.add(x + ox, baseY + tr.dy * scale, z + oz, tr.w * scale, tr.h * scale, tr.w * scale, col, tr.ao);
      if (idx < 3) {
        const subW = tr.w * 0.42 * scale;
        batch.add(x + tr.w * 0.35 * scale, baseY + (tr.dy - 0.2) * scale, z, subW, tr.h * 0.65 * scale, subW, col, tr.ao * 0.92);
        batch.add(x - tr.w * 0.35 * scale, baseY + (tr.dy - 0.1) * scale, z + 0.2 * scale, subW, tr.h * 0.65 * scale, subW, col, tr.ao * 0.9);
      }
    });
  }

  _buildVoxelMountainRanges(bgBatch) {
    const mountainRanges = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const s = (sx + 2) * 3.1 + (sz + 2) * 1.7;
        mountainRanges.push(
          { cx: sx * 108, cz: sz * 108, rx: 40, rz: 40, peakH: 82,  seed: s + 1.1 },
          { cx: sx * 88,  cz: sz * 184, rx: 46, rz: 42, peakH: 108, seed: s + 2.3 },
          { cx: sx * 184, cz: sz * 88,  rx: 42, rz: 46, peakH: 105, seed: s + 3.7 },
          { cx: sx * 165, cz: sz * 165, rx: 56, rz: 56, peakH: 128, seed: s + 4.9 }
        );
      }
    }
    mountainRanges.push(
      { cx: 0,    cz: -278, rx: 70, rz: 46, peakH: 138, seed: 21.4 },
      { cx: 0,    cz:  278, rx: 70, rz: 46, peakH: 138, seed: 22.8 },
      { cx: -278, cz: 0,    rx: 46, rz: 70, peakH: 134, seed: 23.5 },
      { cx:  278, cz: 0,    rx: 46, rz: 70, peakH: 134, seed: 24.9 }
    );

    const baseFloorY = -38;

    mountainRanges.forEach((m) => {
      const distFromOrigin = Math.hypot(m.cx, m.cz);
      const cell = distFromOrigin < 165 ? 6.8 : distFromOrigin < 230 ? 8.4 : 10.2;
      const stepsX = Math.floor((m.rx * 2) / cell);
      const stepsZ = Math.floor((m.rz * 2) / cell);

      for (let ix = -Math.floor(stepsX * 0.5); ix <= Math.floor(stepsX * 0.5); ix++) {
        for (let iz = -Math.floor(stepsZ * 0.5); iz <= Math.floor(stepsZ * 0.5); iz++) {
          const wx = m.cx + ix * cell;
          const wz = m.cz + iz * cell;

          if (Math.abs(wx) < 84 && Math.abs(wz) < 84) continue;
          if (Math.abs(wx) < 19 && Math.abs(wz) < 235) continue;
          if (Math.abs(wz) < 19 && Math.abs(wx) < 235) continue;

          const dx = (wx - m.cx) / m.rx;
          const dz = (wz - m.cz) / m.rz;
          const radial = Math.hypot(dx, dz);
          if (radial > 1.05) continue;

          const ridge = 1.0 - Math.abs(fbm2(wx * 0.018 + m.seed, wz * 0.018, 3) * 2.0 - 1.0);
          const detail = fbm2(wx * 0.05, wz * 0.05, 2);
          const falloff = Math.pow(Math.max(0, 1.0 - radial), 1.25);

          const rawHeight = falloff * m.peakH * (0.55 + ridge * 0.55) + detail * 10.0;
          const topY = Math.round((baseFloorY + rawHeight + 28) / 3.0) * 3.0;
          if (topY < -20) continue;

          const colH = topY - baseFloorY;
          const elevNorm = THREE.MathUtils.clamp((topY + 20) / 130, 0, 1);

          const sunDot = THREE.MathUtils.clamp(0.76 + (-dx * 0.2 + dz * 0.18), 0.54, 1.12);
          const ao = sunDot * (0.68 + elevNorm * 0.36) * (0.88 + detail * 0.24);

          let colHex;
          if (topY > 74) {
            colHex = pick(PEAK_PALETTE, detail + m.seed);
          } else if (topY > 6 && topY < 56 && falloff < 0.72 && detail > 0.52) {
            colHex = pick(MOSS_PALETTE, detail);
          } else {
            colHex = pick(ROCK_PALETTE, detail + elevNorm);
          }

          bgBatch.add(wx, baseFloorY + colH * 0.5, wz, cell * 1.04, colH, cell * 1.04, colHex, ao);

          if (topY > 2 && topY < 58 && detail > 0.48) {
            bgBatch.add(wx, topY + 0.65, wz, cell * 0.94, 1.3, cell * 0.94, pick(MOSS_PALETTE, detail), ao * 1.08);
            if (distFromOrigin < 195 && hash3(wx, topY, wz) > 0.86) {
              this._sculptVoxelPine(bgBatch, wx, topY + 1.2, wz, 1.6 + detail * 0.9, wx + wz);
            }
          }
        }
      }
    });
  }

  _buildDistantAqueduct(bgBatch, z) {
    const deckY = 38;
    const baseY = -36;
    const pillarXs = [-82, -60, -38, 38, 60, 82];

    pillarXs.forEach((px, idx) => {
      const tiers = [
        { y0: baseY, y1: -4, w: 7.8, d: 8.4, ao: 0.65 },
        { y0: -4, y1: 18, w: 6.2, d: 6.8, ao: 0.82 },
        { y0: 18, y1: deckY, w: 5.0, d: 5.6, ao: 0.96 },
      ];
      tiers.forEach((tr) => {
        const h = tr.y1 - tr.y0;
        bgBatch.add(px, tr.y0 + h * 0.5, z, tr.w, h, tr.d, pick(STONE_PALETTE, idx + tr.y0), tr.ao);
      });
      bgBatch.add(px, 18.2, z, 7.2, 1.8, 7.8, 0x5c686e, 0.98);
      bgBatch.add(px, deckY - 1.4, z, 6.6, 2.0, 7.2, 0x566268, 1.02);
    });

    const archSpans = [[-82, -60], [-60, -38], [38, 60], [60, 82]];
    archSpans.forEach(([x1, x2], sIdx) => {
      const midX = (x1 + x2) * 0.5;
      const span = x2 - x1;
      bgBatch.add(midX, deckY + 1.6, z, span + 2.2, 3.2, 6.4, pick(STONE_PALETTE, sIdx), 1.0);
      for (let k = -2; k <= 2; k++) {
        if (hash3(sIdx, k, z) > 0.72) continue;
        bgBatch.add(midX + k * 3.8, deckY + 4.0, z + 2.6, 3.0, 1.8, 1.2, 0x58646a, 1.05);
        bgBatch.add(midX + k * 3.8, deckY + 4.0, z - 2.6, 3.0, 1.8, 1.2, 0x505b60, 0.95);
      }
      const steps = 7;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ang = t * Math.PI;
        const ax = x1 + t * span;
        const ay = 22.0 + Math.sin(ang) * 12.0;
        const fillH = deckY - ay;
        bgBatch.add(ax, ay + fillH * 0.5, z, span / steps + 0.6, Math.max(2.0, fillH), 5.0, pick(STONE_PALETTE, i + sIdx), 0.88);
      }
    });

    for (const side of [-1, 1]) {
      const startX = side * 35;
      bgBatch.add(startX - side * 4.5, deckY + 0.8, z, 8.0, 2.8, 6.0, 0x4f5a5f, 0.92);
      bgBatch.add(startX - side * 9.5, deckY - 1.0, z + 0.6, 4.4, 2.0, 4.2, 0x454f54, 0.84);
      bgBatch.add(startX - side * 6.0, deckY + 2.5, z - 0.4, 3.2, 1.2, 2.8, 0x345931, 0.98);
    }
  }

  _buildDistantWatchtowers(bgBatch) {
    const towers = [
      { x: -102, y: 48, z: -102, h: 34, w: 12.0, beacon: 0x38bdf8 },
      { x:  102, y: 48, z: -102, h: 34, w: 12.0, beacon: 0xef4444 },
      { x: -102, y: 48, z:  102, h: 34, w: 12.0, beacon: 0x38bdf8 },
      { x:  102, y: 48, z:  102, h: 34, w: 12.0, beacon: 0xef4444 },
    ];

    towers.forEach((tw, idx) => {
      bgBatch.add(tw.x, tw.y - 6, tw.z, tw.w * 1.35, 12, tw.w * 1.35, 0x3a4449, 0.72);
      bgBatch.add(tw.x, tw.y + tw.h * 0.3, tw.z, tw.w, tw.h * 0.6, tw.w, 0x485358, 0.86);
      bgBatch.add(tw.x, tw.y + tw.h * 0.72, tw.z, tw.w * 0.84, tw.h * 0.36, tw.w * 0.84, 0x525e64, 0.96);

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          if (sx === 1 && sz === 1 && idx % 2 === 0) continue;
          const ch = 4.2 + (sx + sz === 0 ? 2.6 : 0);
          bgBatch.add(
            tw.x + sx * tw.w * 0.38,
            tw.y + tw.h * 0.9 + ch * 0.5,
            tw.z + sz * tw.w * 0.38,
            2.8, ch, 2.8, 0x5a676e, 1.05
          );
        }
      }

      const beaconMesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 3.0, 2.4),
        new THREE.MeshBasicMaterial({ color: tw.beacon })
      );
      beaconMesh.position.set(tw.x, tw.y + tw.h * 0.96, tw.z);
      this.group.add(beaconMesh);
    });
  }

  _buildVoxelRiver(bgBatch) {
    const riverY = -32.5;
    for (let i = -42; i <= 42; i++) {
      const pos = i * 6.2;
      const wave = Math.sin(i * 0.16) * 8.0;
      bgBatch.add(wave, riverY, pos, 11.5, 1.2, 6.6, 0x5d8294, 0.95);
      bgBatch.add(pos, riverY, wave, 6.6, 1.2, 11.5, 0x5d8294, 0.95);
      if (i % 3 === 0) {
        bgBatch.add(wave, riverY + 0.65, pos, 2.4, 0.28, 3.0, 0xcce2ee, 1.08);
        bgBatch.add(pos, riverY + 0.65, wave, 3.0, 0.28, 2.4, 0xcce2ee, 1.08);
      }
    }
  }

  _buildSkyGlow() {
    const overheadBreak = new THREE.Mesh(
      new THREE.CircleGeometry(68, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfff8e6,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    overheadBreak.rotation.x = Math.PI * 0.5;
    overheadBreak.position.set(28, 128, -26);
    this.group.add(overheadBreak);

    for (const [x, z, ry] of [[0, -340, 0], [0, 340, Math.PI]]) {
      const cloudGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(320, 96),
        new THREE.MeshBasicMaterial({
          color: 0xdce9f2,
          transparent: true,
          opacity: 0.36,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      cloudGlow.position.set(x, 118, z);
      cloudGlow.rotation.y = ry;
      this.group.add(cloudGlow);
    }
  }

  _buildAnimatedWaterfalls() {
    const sources = [
      { x: -74, yTop: 38, yBot: -32, z: -112, width: 4.5, outX: 2.8,  outZ: 0 },
      { x:  74, yTop: 38, yBot: -32, z:  112, width: 4.5, outX: -2.8, outZ: 0 },
      { x:  112, yTop: 38, yBot: -32, z: -74, width: 4.5, outX: 0,    outZ: 2.8 },
      { x: -112, yTop: 38, yBot: -32, z:  74, width: 4.5, outX: 0,    outZ: -2.8 },
    ];

    const perFall = 90;
    const total = sources.length * perFall;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
    });

    this.waterfallMesh = new THREE.InstancedMesh(geo, mat, total);
    this.waterfallMesh.frustumCulled = false;

    const col = new THREE.Color();
    let idx = 0;

    sources.forEach((src) => {
      for (let i = 0; i < perFall; i++) {
        const isSpray = i >= perFall - 20;
        const item = {
          index: idx,
          src,
          isSpray,
          phase: Math.random(),
          speed: isSpray ? 0.45 + Math.random() * 0.55 : 0.22 + Math.random() * 0.16,
          offsetX: (Math.random() - 0.5) * src.width,
          offsetZ: (Math.random() - 0.5) * 1.6,
          size: isSpray ? 1.3 + Math.random() * 1.6 : 0.9 + Math.random() * 1.0,
        };
        this.waterfallParticles.push(item);
        col.setHex(isSpray ? 0xe8f4fa : i % 3 === 0 ? 0xe0f2fe : 0x9ecae1);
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
          p.src.x + p.offsetX * spread,
          p.src.yBot + t * 8.0,
          p.src.z + p.offsetZ * spread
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

      dummy.updateMatrix();
      this.waterfallMesh.setMatrixAt(p.index, dummy.matrix);
    }

    this.waterfallMesh.instanceMatrix.needsUpdate = true;
  }

  _buildVolumetricVoxelClouds() {
    const blocks = [];

    for (let i = 0; i < 185; i++) {
      const a = hash3(i, 1.3, 2.7) * Math.PI * 2;
      const r = Math.sqrt(hash3(i, 4.1, 5.9)) * 140;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const cy = -16.8 + hash3(i, 7.2, 1.1) * 3.2;
      blocks.push({
        baseX: cx, baseY: cy, baseZ: cz,
        w: 9.0 + hash3(i, 2.2, 8.1) * 14.0,
        h: 1.8 + hash3(i, 3.3, 9.4) * 2.5,
        d: 9.0 + hash3(i, 5.5, 2.9) * 14.0,
        speedX: 0.7 + hash3(i, 8, 1) * 0.9,
        speedZ: 0.35 + hash3(i, 9, 2) * 0.5,
        phase: hash3(i, 6, 3) * 6.28,
        col: i % 3 === 0 ? 0xddeaf2 : 0xb8cbd6,
      });
    }

    const bands = [
      { cx: 0,   cy: 34, cz: -162, spreadX: 74, spreadZ: 28, count: 30 },
      { cx: 0,   cy: 34, cz:  162, spreadX: 74, spreadZ: 28, count: 30 },
      { cx: -162, cy: 36, cz: 0,   spreadX: 28, spreadZ: 74, count: 30 },
      { cx:  162, cy: 36, cz: 0,   spreadX: 28, spreadZ: 74, count: 30 },
    ];

    bands.forEach((b, bIdx) => {
      for (let i = 0; i < b.count; i++) {
        const seed = bIdx * 100 + i;
        blocks.push({
          baseX: b.cx + (hash3(seed, 1, 2) - 0.5) * b.spreadX * 2,
          baseY: b.cy + (hash3(seed, 3, 4) - 0.5) * 12.0,
          baseZ: b.cz + (hash3(seed, 5, 6) - 0.5) * b.spreadZ * 2,
          w: 12.0 + hash3(seed, 7, 8) * 18.0,
          h: 3.0 + hash3(seed, 9, 10) * 4.5,
          d: 10.0 + hash3(seed, 11, 12) * 16.0,
          speedX: (bIdx % 2 === 0 ? 1 : -1) * (0.9 + hash3(seed, 2, 9) * 0.9),
          speedZ: 0.25,
          phase: hash3(seed, 4, 7) * 6.28,
          col: i % 2 === 0 ? 0xe4eff6 : 0xc6d8e3,
        });
      }
    });

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.34,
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
    this._updateVolumetricClouds(0);
  }

  _updateVolumetricClouds(elapsed) {
    if (!this.cloudMesh) return;
    const dummy = this._animDummy;

    for (let i = 0; i < this.cloudBlocks.length; i++) {
      const b = this.cloudBlocks[i];
      dummy.position.set(
        b.baseX + Math.sin(elapsed * 0.08 * b.speedX + b.phase) * 11.0,
        b.baseY + Math.sin(elapsed * 0.22 + b.phase) * 0.85,
        b.baseZ + Math.cos(elapsed * 0.06 * b.speedZ + b.phase) * 6.0
      );
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  addColdBrazier(x, y, z, colorHex = 0x38bdf8) {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3f494d, roughness: 0.85 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.32, 1.2), stoneMat);
    plinth.position.y = 0.16;
    plinth.castShadow = true;
    g.add(plinth);

    const bowl = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.92), stoneMat);
    bowl.position.y = 0.6;
    bowl.castShadow = true;
    g.add(bowl);

    const flame = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.55, 0.42),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    flame.position.y = 1.12;
    g.add(flame);

    const outer = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.72, 0.66),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.58 })
    );
    outer.position.y = 1.14;
    g.add(outer);

    this.group.add(g);
    this.animatedMeshes.push({ mesh: flame, outer, phase: Math.random() * 6.28 });

    const light = new THREE.PointLight(colorHex, 20, 26, 1.4);
    light.position.set(x, y + 1.45, z);
    this.group.add(light);
    this.animatedLights.push({ light, baseIntensity: 20, phase: Math.random() * 6.28 });
  }

  _buildMistyParticles() {
    const count = 300;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 155;
      positions[i * 3 + 1] = -8.0 + Math.random() * 52;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 155;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xd8e8f2,
      size: 0.26,
      transparent: true,
      opacity: 0.5,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.group.add(this.dustPoints);
  }

  /**
   * 3段階画質プリセットに応じて影解像度・ゴッドレイ・大気パーティクルを動的に切り替え
   */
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
    if (this.sunMotes) {
      this.sunMotes.visible = level === 'high';
    }
    if (this.dustPoints) {
      this.dustPoints.visible = !isLow;
    }
  }

  update(dt, elapsed, physics = null, fighters = [], vfx = null, sound = null) {
    super.update(dt, elapsed, physics, fighters, vfx, sound);
    this._updateWaterfalls(dt);
    this._updateVolumetricClouds(elapsed);

    if (this._quality !== 'low') {
      for (let i = 0; i < this.godRayMaterials.length; i++) {
        this.godRayMaterials[i].uniforms.uTime.value = elapsed;
      }
    }
    if (this.sunMotes && this.sunMotes.visible) {
      this.sunMotes.rotation.y = elapsed * 0.04;
      this.sunMotes.position.y = Math.sin(elapsed * 0.55) * 0.9;
    }
  }
}
